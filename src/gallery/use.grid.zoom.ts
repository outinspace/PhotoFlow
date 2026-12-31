import { RefObject, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { usePinch } from '@use-gesture/react';
import { Item } from '../types';
import { dropPictureRequests } from '../common/tile.pictures';
import { Camera, createGridPainter } from './grid.canvas';
import {
    blendAt, clamp, columnOf, fitsOnScreen, Hold, nearestColumn, nearestLevel, Rest, restAround,
    rowOf, stretchTileSize, zoomLevels
} from './grid.math';
import { GridLayout } from './use.grid.layout';

// A critically damped spring, seeded with the speed of the pinch, carries the grid to rest.
const STIFFNESS = 320;
const DAMPING = 2 * Math.sqrt(STIFFNESS);
const REST_DISTANCE = 0.25; // px
const REST_SPEED = 8;       // px/s
// If animation frames are starved, land on the end state rather than hanging mid-spring.
const SPRING_TIMEOUT_MS = 800;

// How far ahead a pinch is carried by its speed when choosing where to stop, so a quick one
// moves on a level without having to go half way there.
const CARRY_SECONDS = 0.12;

// The canvas stays up until the tiles underneath have their images, but not for longer than
// this, and then fades to hide any difference in sharpness.
const HANDOFF_WAIT_MS = 500;
const HANDOFF_FADE_MS = 120;

interface Options {
    scrollContainerRef: RefObject<HTMLDivElement>;
    // The layer holding the tiles, each with a data-item attribute holding its photo's id.
    tilesRef: RefObject<HTMLDivElement>;
    canvasRef: RefObject<HTMLCanvasElement>;
    layout: GridLayout;
    items: Item[];
    selectedItemsById: Record<number, unknown>;
    enabled: boolean;
}

interface Zoom {
    levels: number[];
    hold: Hold;
    tileSize: number;
    // The column the held photo is in, for each arrangement drawn so far.
    columns: Map<number, number>;
    paint: ReturnType<typeof createGridPainter>;
}

const tilesById = (layer: HTMLElement) => {
    const tiles = new Map<number, HTMLElement>();
    for (const tile of layer.children as HTMLCollectionOf<HTMLElement>) {
        tiles.set(Number(tile.dataset.item), tile);
    }
    return tiles;
};

const backgroundBehind = (element: HTMLElement) => {
    for (let at: HTMLElement | null = element; at; at = at.parentElement) {
        const colour = getComputedStyle(at).backgroundColor;
        if (colour !== 'transparent' && !colour.endsWith(', 0)')) return colour;
    }
    return '#fff';
};

// Zooms the grid around one photo. The photo under the fingers stays under them throughout,
// and everything else wraps around it: as the tiles shrink or grow, the grid dissolves from
// one arrangement to the next, both drawn with that photo in the same place. Letting go
// springs to the nearest arrangement and keeps the photo in the column it is over.
//
// While this goes on the grid is painted on a canvas and React does nothing at all. The tiles
// are laid out again once, at the end, behind a canvas that already shows the same thing.
//
// Must be used after useGridAnchor, so the scroll position is in place when a zoom lands.
export const useGridZoom = ({ scrollContainerRef, tilesRef, canvasRef, layout, items, selectedItemsById, enabled }: Options) => {
    const zoomRef = useRef<Zoom | null>(null);
    const pinchingRef = useRef(false);
    const pinchStartRef = useRef({ tileSize: 0, x: 0, y: 0, originX: 0, originY: 0 });
    const frameRef = useRef<number | null>(null);
    const settlingRef = useRef<{ columns: number; land: () => void; stop: () => void } | null>(null);
    // How fast the size is changing, as a fraction of itself per second.
    const speedRef = useRef(0);
    const sampleRef = useRef({ tileSize: 0, time: 0 });
    const cancelHandoffRef = useRef<(() => void) | null>(null);
    const landedRef = useRef(false);
    const [landings, setLandings] = useState(0);

    // The page itself can still end up zoomed, by iOS zooming in on a focused text field, so
    // multi-touch is left alone then — otherwise there'd be no way to zoom back out.
    const canZoom = () =>
        enabled &&
        layout.tileSize > 0 &&
        items.length > 0 &&
        !(window.visualViewport && window.visualViewport.scale > 1);

    const columnFor = (zoom: Zoom, columns: number) => {
        let column = zoom.columns.get(columns);
        if (column === undefined) {
            const { containerWidth, containerHeight } = layout;
            column = fitsOnScreen(items.length, columns, containerWidth, containerHeight)
                ? columnOf(zoom.hold.index, columns, 0)
                : nearestColumn(zoom.hold.x, zoom.hold.fractionX, columns, containerWidth / columns);
            zoom.columns.set(columns, column);
        }
        return column;
    };

    const cameraFor = ({ hold, tileSize }: Zoom): Camera => ({
        index: hold.index,
        x: hold.x - hold.fractionX * tileSize,
        y: hold.y - hold.fractionY * tileSize,
        tileSize
    });

    const draw = () => {
        frameRef.current = null;
        const zoom = zoomRef.current;
        if (zoom === null) return;
        zoom.paint(cameraFor(zoom), blendAt(zoom.levels, layout.containerWidth / zoom.tileSize));
    };

    const drawSoon = () => {
        frameRef.current ??= requestAnimationFrame(draw);
    };

    const placeCanvas = () => {
        canvasRef.current!.style.top = `${scrollContainerRef.current!.scrollTop}px`;
    };

    const hideCanvas = () => {
        const canvas = canvasRef.current;
        if (canvas === null) return;
        canvas.style.display = 'none';
        // Gives its memory back, which is tens of megabytes on a large screen.
        canvas.width = 0;
        canvas.height = 0;
    };

    // Starts holding whatever photo is at a point in the viewport.
    const begin = (x: number, y: number) => {
        const previous = zoomRef.current;
        settlingRef.current?.stop();
        cancelHandoffRef.current?.();

        const { containerWidth, containerHeight, columns, blanks } = layout;
        const scrollTop = scrollContainerRef.current!.scrollTop;

        // Where the grid is on screen now. If a zoom is still coming to rest, that is wherever
        // it has got to, in the arrangement that shows the most.
        let tileSize = layout.tileSize;
        let arrangement = columns;
        let left = 0;
        let index = 0;
        let column = blanks;
        let top = -scrollTop;
        if (previous !== null) {
            const camera = cameraFor(previous);
            const { under, over, overAlpha } = blendAt(previous.levels, containerWidth / previous.tileSize);
            tileSize = camera.tileSize;
            arrangement = overAlpha > 0.5 ? over : under;
            index = camera.index;
            column = columnFor(previous, arrangement);
            left = camera.x - column * tileSize;
            top = camera.y;
        }

        // `index` is at `column` of the row starting at `top`. Find the photo at the point.
        const wantedColumn = clamp(Math.floor((x - left) / tileSize), 0, arrangement - 1);
        const wantedRow = Math.floor((y - top) / tileSize);
        const held = clamp(index + wantedRow * arrangement + wantedColumn - column, 0, items.length - 1);
        const heldRow = Math.floor((held - index + column) / arrangement);
        const heldColumn = held - index + column - heldRow * arrangement;

        if (previous === null) {
            const canvas = canvasRef.current!;
            canvas.style.transition = '';
            canvas.style.opacity = '1';
            canvas.style.display = 'block';
            placeCanvas();
        }

        const zoom: Zoom = {
            levels: previous?.levels ?? zoomLevels(layout.minColumns, layout.maxColumns, columns),
            hold: {
                index: held,
                fractionX: (x - left) / tileSize - heldColumn,
                fractionY: (y - top) / tileSize - heldRow,
                x,
                y
            },
            tileSize,
            columns: new Map([[arrangement, heldColumn]]),
            paint: previous?.paint ?? createGridPainter(canvasRef.current!, containerWidth, containerHeight, {
                items,
                selectedItemsById,
                tiles: tilesById(tilesRef.current!),
                background: backgroundBehind(scrollContainerRef.current!),
                columnFor: columns => columnFor(zoomRef.current!, columns),
                onPictureReady: drawSoon
            })
        };
        zoomRef.current = zoom;
        speedRef.current = 0;
        sampleRef.current = { tileSize, time: performance.now() };
        draw();
        return zoom;
    };

    const land = (rest: Rest) => {
        settlingRef.current = null;
        if (frameRef.current !== null) cancelAnimationFrame(frameRef.current);
        frameRef.current = null;
        zoomRef.current = null;
        dropPictureRequests();

        landedRef.current = true;
        layout.arrange(rest);
        setLandings(count => count + 1);
    };

    // Runs once the tiles are laid out in their new places.
    useLayoutEffect(() => {
        if (!landedRef.current) return;
        landedRef.current = false;
        placeCanvas();

        let cancelled = false;
        let hideTimer: number | undefined;
        cancelHandoffRef.current = () => {
            cancelled = true;
            clearTimeout(waitTimer);
            clearTimeout(hideTimer);
            cancelHandoffRef.current = null;
        };

        const handOff = () => {
            if (cancelled) return;
            clearTimeout(waitTimer);
            const canvas = canvasRef.current!;
            canvas.style.transition = `opacity ${HANDOFF_FADE_MS}ms linear`;
            canvas.style.opacity = '0';
            hideTimer = window.setTimeout(() => {
                cancelHandoffRef.current = null;
                hideCanvas();
            }, HANDOFF_FADE_MS + 30);
            cancelled = true;
        };
        const waitTimer = window.setTimeout(handOff, HANDOFF_WAIT_MS);

        // Images that have just been mounted decode in their own time.
        const bounds = scrollContainerRef.current!.getBoundingClientRect();
        const decodes: Promise<void>[] = [];
        for (const tile of tilesRef.current!.children) {
            const { top, bottom } = tile.getBoundingClientRect();
            if (bottom < bounds.top || top > bounds.bottom) continue;
            for (const image of tile.getElementsByTagName('img')) {
                if (image.getAttribute('src')) decodes.push(image.decode().catch(() => undefined));
            }
        }
        void Promise.all(decodes).then(() => requestAnimationFrame(handOff));
    }, [landings]);

    const settle = (columns: number) => {
        const zoom = zoomRef.current!;
        const { containerWidth, containerHeight } = layout;
        const { hold } = zoom;
        const column = columnFor(zoom, columns);
        const rest = restAround(hold, column, columns, items.length, containerWidth, containerHeight);

        const springs = [
            { get: () => zoom.tileSize, set: (value: number) => { zoom.tileSize = value; }, target: rest.tileSize, speed: speedRef.current * zoom.tileSize },
            { get: () => hold.x, set: (value: number) => { hold.x = value; }, target: (column + hold.fractionX) * rest.tileSize, speed: 0 },
            { get: () => hold.y, set: (value: number) => { hold.y = value; }, target: (rowOf(hold.index, columns, rest.blanks) + hold.fractionY) * rest.tileSize - rest.scrollTop, speed: 0 }
        ];

        let lastTime = performance.now();
        let frame = 0;
        const stop = () => {
            cancelAnimationFrame(frame);
            clearTimeout(timeout);
            settlingRef.current = null;
        };
        const finish = () => {
            stop();
            for (const spring of springs) spring.set(spring.target);
            draw();
            land(rest);
        };

        const tick = () => {
            const now = performance.now();
            let remaining = Math.min((now - lastTime) / 1000, 0.05);
            lastTime = now;
            // In small steps, so a dropped frame doesn't destabilise the integration.
            while (remaining > 0) {
                const dt = Math.min(remaining, 0.008);
                remaining -= dt;
                for (const spring of springs) {
                    spring.speed += (-STIFFNESS * (spring.get() - spring.target) - DAMPING * spring.speed) * dt;
                    spring.set(spring.get() + spring.speed * dt);
                }
            }
            if (springs.every(spring => Math.abs(spring.get() - spring.target) < REST_DISTANCE && Math.abs(spring.speed) < REST_SPEED)) {
                finish();
                return;
            }
            draw();
            frame = requestAnimationFrame(tick);
        };

        const timeout = window.setTimeout(finish, SPRING_TIMEOUT_MS);
        settlingRef.current = {
            columns,
            stop,
            // Ends it now, for a finger that wants to scroll. The canvas fades from where it was.
            land: () => { stop(); land(rest); }
        };
        frame = requestAnimationFrame(tick);
    };

    usePinch(
        ({ first, last, movement, origin, event }) => {
            if (first) {
                pinchingRef.current = false;
                // The last zoom has landed but is not laid out yet, so there is nothing to hold.
                if (!canZoom() || landedRef.current) return;

                const bounds = scrollContainerRef.current!.getBoundingClientRect();
                const x = origin[0] - bounds.left;
                const y = origin[1] - bounds.top;
                const { tileSize } = begin(x, y);
                pinchStartRef.current = { tileSize, x, y, originX: origin[0], originY: origin[1] };
                pinchingRef.current = true;
            }
            if (!pinchingRef.current) return;
            if (event.cancelable) event.preventDefault();

            const zoom = zoomRef.current!;
            const start = pinchStartRef.current;
            const { containerWidth, minColumns, maxColumns } = layout;

            zoom.tileSize = stretchTileSize(start.tileSize * movement[0], containerWidth / maxColumns, containerWidth / minColumns);
            // Moving both fingers together carries the photo with them.
            zoom.hold.x = start.x + origin[0] - start.originX;
            zoom.hold.y = start.y + origin[1] - start.originY;

            // Sampled here rather than taken from the gesture library, so the units are the
            // same for fingers and for a trackpad's wheel events.
            const now = performance.now();
            const elapsed = (now - sampleRef.current.time) / 1000;
            if (elapsed >= 0.008) {
                const speed = Math.log(zoom.tileSize / sampleRef.current.tileSize) / elapsed;
                // Fingers that stopped before lifting leave no speed behind.
                speedRef.current = elapsed > 0.08 ? 0 : speedRef.current * 0.4 + speed * 0.6;
                sampleRef.current = { tileSize: zoom.tileSize, time: now };
            }

            if (last) {
                pinchingRef.current = false;
                const carried = zoom.tileSize * Math.exp(clamp(speedRef.current * CARRY_SECONDS, -0.4, 0.4));
                settle(nearestLevel(zoom.levels, containerWidth / carried));
                return;
            }
            drawSoon();
        },
        {
            target: scrollContainerRef,
            eventOptions: { passive: false },
            pointer: { touch: true },
            from: () => [1, 0],
            enabled
        }
    );

    /** Moves one level in or out, around the photo in the middle. */
    const step = (direction: 1 | -1) => {
        if (!canZoom() || landedRef.current || pinchingRef.current) return;
        // Tapping again before the last step has landed goes on from where that was heading.
        const from = settlingRef.current?.columns ?? layout.columns;
        const levels = zoomLevels(layout.minColumns, layout.maxColumns, layout.columns);
        const target = levels[levels.indexOf(from) + direction];
        if (target === undefined) return;

        begin(layout.containerWidth / 2, layout.containerHeight / 2);
        settle(target);
    };

    // Lets the native listeners below stay bound for the lifetime of the grid.
    const latest = useRef({ canZoom, placeCanvas });
    latest.current = { canZoom, placeCanvas };

    // iOS decides at the start of a gesture whether it will pan or zoom the page. The
    // container's `touch-action: pan-y` rules out the page zoom, and claiming multi-touch
    // here rules out the pan; the gesture events are Safari's own zoom, blocked for the
    // same reason. All of it is scoped to the grid, so the rest of the page still zooms.
    useEffect(() => {
        const element = scrollContainerRef.current!;

        const handleTouchStart = (event: TouchEvent) => {
            if (event.touches.length > 1) {
                if (event.cancelable && latest.current.canZoom()) event.preventDefault();
            } else {
                settlingRef.current?.land();
            }
        };

        const blockPageZoom = (event: Event) => {
            if (event.cancelable && latest.current.canZoom()) event.preventDefault();
        };

        // A flick may still be running when the fingers land. The canvas shows the viewport,
        // so it goes along until the zoom has landed, and from then on scrolls with the tiles.
        const handleScroll = () => {
            if (zoomRef.current !== null) latest.current.placeCanvas();
        };

        element.addEventListener('touchstart', handleTouchStart, { passive: false });
        element.addEventListener('gesturestart', blockPageZoom, { passive: false });
        element.addEventListener('gesturechange', blockPageZoom, { passive: false });
        element.addEventListener('scroll', handleScroll, { passive: true });

        return () => {
            element.removeEventListener('touchstart', handleTouchStart);
            element.removeEventListener('gesturestart', blockPageZoom);
            element.removeEventListener('gesturechange', blockPageZoom);
            element.removeEventListener('scroll', handleScroll);
        };
    }, [scrollContainerRef]);

    const abandon = () => {
        settlingRef.current?.stop();
        cancelHandoffRef.current?.();
        if (frameRef.current !== null) cancelAnimationFrame(frameRef.current);
        frameRef.current = null;
        zoomRef.current = null;
        pinchingRef.current = false;
        dropPictureRequests();
        hideCanvas();
    };

    // What was drawn no longer matches the screen, or the photos, so the tiles show through.
    useEffect(() => abandon, [items, layout.containerWidth, layout.containerHeight]);

    return { zoomIn: () => step(-1), zoomOut: () => step(1) };
};
