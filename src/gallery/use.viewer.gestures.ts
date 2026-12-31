import { RefObject, useCallback, useEffect, useLayoutEffect, useRef } from 'react';
import { flushSync } from 'react-dom';
import {
    Box, closesAfterDrag, closesAfterPinch, cropInset, doubleTapScale, fitWithin, maxScale, pageAfterDrag,
    panLimits, Point, releaseSpeed, rubberBand, Sample, settleZoom, Size, softClamp, zoomAround, zoomOntoTile
} from './viewer.math';
import { isClosingShareSheet } from '../common/share.toast';

// The gap between one photo and the next while swiping.
export const PAGE_GAP = 20;

const DRAG_SLOP = 8;
const HOLD_MS = 400;
const DOUBLE_TAP_MS = 280;
const DOUBLE_TAP_DISTANCE = 40;

// How much further a flicked photo coasts, as a time at its release speed.
const COAST_MS = 180;

// A critically damped spring: quick, and it never swings past its target.
const STIFFNESS = 260;
// If animation frames are starved, land on the end state rather than hanging mid-spring.
const SPRING_TIMEOUT_MS = 900;
// Quicker for a photo going back to its tile, since nothing else can be done until it lands.
const RETURN_STIFFNESS = 420;

// A photo pinched smaller than the screen is on its way out, and never quite vanishes.
const MIN_PINCH_SCALE = 0.15;

// How long after the last wheel event a trackpad gesture counts as over.
const WHEEL_END_MS = 140;

// The strip along the bottom of a video that holds its scrubber. A drag there is a scrub.
const PLAYER_CONTROLS_HEIGHT = 70;

// Everything a gesture moves. Held outside React because it changes every frame.
interface View {
    // How far the row of photos is from having the current one centred.
    row: number;
    // The current photo's own zoom and position.
    scale: number;
    x: number;
    y: number;
    // The black behind the photo, and the controls: 1 is fully there.
    backdrop: number;
    // How far the photo is cropped towards the square its tile shows.
    crop: number;
}

const AT_REST: View = { row: 0, scale: 1, x: 0, y: 0, backdrop: 1, crop: 0 };

type Mode = 'undecided' | 'row' | 'pan' | 'dismiss' | 'pinch' | 'hold' | 'ignored';

interface Options {
    containerRef: RefObject<HTMLDivElement>;
    stageRef: RefObject<HTMLDivElement>;
    rowRef: RefObject<HTMLDivElement>;
    itemId: number | undefined;
    hasPrevious: boolean;
    hasNext: boolean;
    onNavigate: (direction: -1 | 1) => void;
    onClose?: () => void;
    // The photo's tile in the page behind, scrolled into view, for it to go back to.
    findTile?: () => HTMLElement | null;
    onTap: () => void;
    // Given only when there is something to play while a finger is held down.
    onHold?: (held: boolean) => void;
}

// Swiping between photos, dragging one away to close it, pinching and double-tapping to zoom,
// and tapping and holding. One hook owns them all because they compete for the same touches.
//
// Expects the photos as children of the row, each with a data-photo attribute holding its id.
export const useViewerGestures = (options: Options) => {
    const { stageRef, itemId } = options;

    // Lets the listeners stay bound for the lifetime of the viewer.
    const latest = useRef(options);
    latest.current = options;

    const view = useRef<View>({ ...AT_REST });
    const stopAnimation = useRef<(() => boolean) | null>(null);
    // The turn being made, from asking for the next photo until React has drawn it.
    const turning = useRef<{ direction: -1 | 1; speed: number } | null>(null);

    // The tile left empty while its photo is out of it.
    const vacated = useRef<HTMLElement | null>(null);
    const cropBox = useRef<Box | null>(null);
    const closing = useRef(false);

    const photoElement = () =>
        latest.current.rowRef.current?.querySelector<HTMLElement>(`[data-photo="${latest.current.itemId}"]`) ?? null;

    const draw = useCallback(() => {
        const { row, scale, x, y, backdrop, crop } = view.current;
        const { containerRef, stageRef, rowRef } = latest.current;

        if (rowRef.current) {
            rowRef.current.style.transform = row === 0 ? '' : `translate(${row}px, 0)`;
        }
        const photo = photoElement();
        if (photo) {
            photo.style.transform = scale === 1 && x === 0 && y === 0 ? '' : `translate(${x}px, ${y}px) scale(${scale})`;
            const stage = stageRef.current;
            photo.style.clipPath = crop > 0 && cropBox.current && stage
                ? cropInset(cropBox.current, { width: stage.clientWidth, height: stage.clientHeight }, Math.min(1, crop))
                : '';
        }
        containerRef.current?.style.setProperty('--backdrop', String(backdrop));
    }, []);

    // A photo swiped away while zoomed keeps its zoom until it is out of sight.
    const resetOtherPhotos = useCallback(() => {
        const current = photoElement();
        for (const photo of latest.current.rowRef.current?.children ?? []) {
            if (photo !== current) (photo as HTMLElement).style.transform = '';
        }
    }, []);

    /** Stops wherever it has got to. True if anything was moving. */
    const interrupt = useCallback(() => stopAnimation.current?.() ?? false, []);

    // Speeds are pixels per millisecond, as the gestures measure them.
    const animateTo = useCallback((target: Partial<View>, speeds: Partial<View> = {}, onDone?: () => void, stiffness = STIFFNESS) => {
        interrupt();

        const damping = 2 * Math.sqrt(stiffness);
        const springs = (Object.keys(target) as (keyof View)[]).map(key => ({
            key,
            target: target[key]!,
            speed: (speeds[key] ?? 0) * 1000,
            // Scale and backdrop are fractions, so they are done at a much finer distance.
            rest: key === 'scale' || key === 'backdrop' || key === 'crop' ? 0.001 : 0.3
        }));

        let lastTime = performance.now();
        let frame = 0;

        const end = () => {
            cancelAnimationFrame(frame);
            clearTimeout(timeout);
            stopAnimation.current = null;
        };

        const finish = () => {
            end();
            Object.assign(view.current, target);
            draw();
            resetOtherPhotos();
            onDone?.();
        };

        const tick = () => {
            const now = performance.now();
            let remaining = Math.min((now - lastTime) / 1000, 0.064);
            lastTime = now;

            // In small steps, so a dropped frame doesn't destabilise the integration.
            while (remaining > 0) {
                const dt = Math.min(remaining, 0.008);
                remaining -= dt;
                for (const spring of springs) {
                    const offset = view.current[spring.key] - spring.target;
                    spring.speed += (-stiffness * offset - damping * spring.speed) * dt;
                    view.current[spring.key] += spring.speed * dt;
                }
            }
            draw();

            const settled = springs.every(({ key, target, speed, rest }) =>
                Math.abs(view.current[key] - target) < rest && Math.abs(speed) < rest * 60);
            if (settled) {
                finish();
            } else {
                frame = requestAnimationFrame(tick);
            }
        };

        const timeout = setTimeout(finish, SPRING_TIMEOUT_MS);
        stopAnimation.current = () => { end(); return true; };
        frame = requestAnimationFrame(tick);
    }, [draw, interrupt, resetOtherPhotos]);

    const screen = (): Size => ({
        width: stageRef.current?.clientWidth ?? 0,
        height: stageRef.current?.clientHeight ?? 0
    });

    // Where the photo is drawn when it is not zoomed or moved.
    const photoBox = (): Box => {
        const photo = photoElement();
        const player = photo?.querySelector<HTMLVideoElement>('[data-player]');
        // A video is fitted into a smaller area, clear of the buttons.
        const area = player?.parentElement;
        const space = area
            ? { left: area.offsetLeft, top: area.offsetTop, width: area.offsetWidth, height: area.offsetHeight }
            : { left: 0, top: 0, ...screen() };

        // The preview is last, and the thumbnail under it stands in until it loads.
        const images = [...photo?.querySelectorAll('img') ?? []].filter(image => image.naturalWidth > 0);
        const image = images[images.length - 1];
        const natural = player
            ? { width: player.videoWidth, height: player.videoHeight }
            : { width: image?.naturalWidth ?? 0, height: image?.naturalHeight ?? 0 };

        const { width, height } = fitWithin(natural, space);
        return {
            left: space.left + (space.width - width) / 2,
            top: space.top + (space.height - height) / 2,
            width,
            height
        };
    };

    /** Finds the photo's tile and empties it, so that the photo is only ever in one place. */
    const vacateTile = useCallback(() => {
        const tile = latest.current.findTile?.() ?? null;
        if (vacated.current && vacated.current !== tile) vacated.current.style.visibility = '';
        if (tile) tile.style.visibility = 'hidden';
        vacated.current = tile;
        return tile;
    }, []);

    const refillTile = useCallback(() => {
        if (vacated.current) vacated.current.style.visibility = '';
        vacated.current = null;
    }, []);

    /** Closes the viewer, sending the photo back to its tile if it has one. */
    const close = useCallback((animated: boolean, speed: Point = { x: 0, y: 0 }) => {
        const { onClose } = latest.current;
        const stage = stageRef.current;
        if (closing.current || !onClose) return;

        const finish = () => {
            // Together, or the photo would be missing or doubled for a frame.
            flushSync(onClose);
            refillTile();
        };
        // Leaving full screen moves everything, so there is nowhere to aim for.
        if (!animated || !stage || document.fullscreenElement) {
            closing.current = true;
            finish();
            return;
        }

        const tile = vacateTile();
        closing.current = true;
        const player = photoElement()?.querySelector<HTMLVideoElement>('[data-player]');
        if (player) {
            player.pause();
            player.controls = false;
        }

        if (tile) {
            const bounds = tile.getBoundingClientRect();
            const origin = stage.getBoundingClientRect();
            cropBox.current = photoBox();
            const target = zoomOntoTile(cropBox.current, {
                left: bounds.left - origin.left,
                top: bounds.top - origin.top,
                width: bounds.width,
                height: bounds.height
            }, screen());
            animateTo({ row: 0, backdrop: 0, crop: 1, ...target }, speed, finish, RETURN_STIFFNESS);
            return;
        }

        const { y } = view.current;
        stage.style.opacity = 'var(--backdrop)';
        animateTo({ y: y + Math.sign(y) * screen().height / 4, scale: 0.4, backdrop: 0 }, speed, finish);
    }, [animateTo, refillTile, vacateTile]);

    // Closed some other way, by the browser's Back button say, with the photo on its way out.
    useEffect(() => refillTile, [refillTile]);

    const pageWidth = () => (stageRef.current?.clientWidth ?? 0) + PAGE_GAP;

    /** Shows the next or previous photo, sliding there if `slide` and there is one that way. */
    const turn = useCallback((direction: -1 | 1, slide: boolean, speed = 0) => {
        if (closing.current) return;
        const { hasNext, hasPrevious, onNavigate } = latest.current;
        const neighbour = direction === 1 ? hasNext : hasPrevious;

        interrupt();
        turning.current = slide && neighbour ? { direction, speed } : null;

        // Drawn at once, so the finger that let go and the photo it threw stay together.
        flushSync(() => onNavigate(direction));

        // Nothing changed, so there is nothing to slide to.
        if (turning.current) {
            turning.current = null;
            animateTo({ row: 0 });
        }
    }, [animateTo, interrupt]);

    // Runs as a new photo takes the middle, before it is painted. The photos have all moved a
    // place along, so the row is moved a page the other way to leave them where they were, and
    // slides on from there. The turn is then already made, and another can begin mid-slide.
    useLayoutEffect(() => {
        interrupt();
        closing.current = false;
        refillTile();
        const turned = turning.current;
        turning.current = null;

        const width = pageWidth();
        const row = turned ? view.current.row + turned.direction * width : 0;
        // Turning again mid-slide can leave the row over a page out, and no further than the
        // photos that are drawn.
        view.current = { ...AT_REST, row: Math.max(-2 * width, Math.min(2 * width, row)) };
        draw();

        if (turned) {
            animateTo({ row: 0 }, { row: turned.speed });
        } else {
            resetOtherPhotos();
        }
    }, [itemId]);

    useEffect(() => {
        const stage = stageRef.current;
        if (!stage) return;

        const pointers = new Map<number, Point>();
        let mode: Mode = 'ignored';
        // Where the finger and the view were when the current movement began.
        let from: Point = { x: 0, y: 0 };
        let base: View = { ...AT_REST };
        let samples: Sample[] = [];
        let pinch = { distance: 1, centre: { x: 0, y: 0 }, canClose: false };
        // The scale through the pinch, for how fast it was changing at the end.
        let scales: Sample[] = [];
        let holdTimer: number | undefined;
        let tapTimer: number | undefined;
        let lastTap: Sample | null = null;
        // A touch that caught something moving is there to stop it, not to tap.
        let caught = false;

        const fitted = (): Size => photoBox();

        const fromCentre = (point: Point): Point => {
            const bounds = stage.getBoundingClientRect();
            return {
                x: point.x - bounds.left - bounds.width / 2,
                y: point.y - bounds.top - bounds.height / 2
            };
        };

        const isZoomed = () => view.current.scale > 1.01;

        const settle = (speed: Point = { x: 0, y: 0 }) => {
            const { scale, x, y } = view.current;
            const coasted = { scale, x: x + speed.x * COAST_MS, y: y + speed.y * COAST_MS };
            animateTo({ row: 0, backdrop: 1, ...settleZoom(coasted, fitted(), screen()) }, speed, refillTile);
        };

        const zoomTo = (scale: number, at: Point) =>
            animateTo({ row: 0, backdrop: 1, ...settleZoom(zoomAround(view.current, scale, at), fitted(), screen()) });

        const startMove = (point: Point) => {
            from = point;
            base = { ...view.current };
            samples = [{ ...point, time: performance.now() }];
        };

        const startPinch = () => {
            const [a, b] = [...pointers.values()];
            mode = 'pinch';
            base = { ...view.current };
            pinch = {
                distance: Math.max(1, Math.hypot(a.x - b.x, a.y - b.y)),
                centre: fromCentre({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }),
                // Zooming all the way out of a zoomed photo only goes back to the whole of it.
                canClose: !isZoomed() && !!latest.current.onClose
            };
            scales = [];
        };

        // Shows a photo smaller than the screen, over the page it will go back to.
        const shrink = () => {
            if (!vacated.current) vacateTile();
            view.current.backdrop = Math.max(0, 1 - (1 - view.current.scale) * 1.8);
        };

        const isOnPlayerControls = (event: PointerEvent) => {
            const player = (event.target as Element).closest('[data-player]');
            return !!player && event.clientY > player.getBoundingClientRect().bottom - PLAYER_CONTROLS_HEIGHT;
        };

        const chooseMode = (dx: number, dy: number): Mode => {
            const sideways = Math.abs(dx) > Math.abs(dy);
            if (isZoomed()) {
                // From the edge of a zoomed photo, a swipe outward goes on to the next one.
                const { x } = panLimits(view.current.scale, fitted(), screen());
                const outward = dx > 0 ? view.current.x >= x - 1 : view.current.x <= -x + 1;
                return sideways && outward ? 'row' : 'pan';
            }
            if (sideways) return 'row';
            return latest.current.onClose ? 'dismiss' : 'ignored';
        };

        const handleDown = (event: PointerEvent) => {
            // On the map the viewer opens inside a sheet that is itself dragged to close.
            event.stopPropagation();
            if (closing.current || event.button !== 0 || isClosingShareSheet()) return;

            const point = { x: event.clientX, y: event.clientY };
            pointers.set(event.pointerId, point);

            if (pointers.size === 1) {
                if (isOnPlayerControls(event)) {
                    mode = 'ignored';
                    return;
                }

                caught = interrupt();
                resetOtherPhotos();
                startMove(point);
                // Mid-turn the row is already under the finger, with nothing left to decide.
                mode = view.current.row !== 0 ? 'row' : 'undecided';

                if (latest.current.onHold && !caught) {
                    holdTimer = window.setTimeout(() => {
                        mode = 'hold';
                        latest.current.onHold?.(true);
                    }, HOLD_MS);
                }
            } else if (pointers.size === 2 && (mode === 'undecided' || mode === 'pan' || mode === 'dismiss')) {
                clearTimeout(holdTimer);
                startPinch();
            }
        };

        const handleMove = (event: PointerEvent) => {
            if (!pointers.has(event.pointerId)) return;
            const point = { x: event.clientX, y: event.clientY };
            pointers.set(event.pointerId, point);

            if (mode === 'pinch') {
                if (pointers.size < 2) return;
                const [a, b] = [...pointers.values()];
                const centre = fromCentre({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
                const scale = base.scale * Math.hypot(a.x - b.x, a.y - b.y) / pinch.distance;
                const limit = maxScale(fitted(), screen());
                const eased = scale > limit
                    ? limit + rubberBand(scale - limit, limit)
                    : scale >= 1 ? scale
                        : pinch.canClose ? Math.max(MIN_PINCH_SCALE, scale) : 1 + rubberBand(scale - 1, 1);
                Object.assign(view.current, zoomAround(base, eased, pinch.centre, centre));
                scales.push({ x: eased, y: 0, time: performance.now() });
                if (pinch.canClose && eased < 1) {
                    shrink();
                } else {
                    view.current.backdrop = 1;
                }
                draw();
                return;
            }

            if (mode === 'ignored' || mode === 'hold') return;

            if (mode === 'undecided') {
                const dx = point.x - from.x;
                const dy = point.y - from.y;
                if (Math.hypot(dx, dy) < DRAG_SLOP) return;

                clearTimeout(holdTimer);
                mode = chooseMode(dx, dy);
                // Measured from here, so the photo doesn't jump by the distance it took to tell.
                startMove(point);
                if (mode === 'dismiss') vacateTile();
                stage.setPointerCapture(event.pointerId);
                return;
            }

            const now = performance.now();
            samples.push({ ...point, time: now });
            const dx = point.x - from.x;
            const dy = point.y - from.y;
            const { width, height } = screen();

            if (mode === 'row') {
                const row = base.row + dx;
                const { hasNext, hasPrevious } = latest.current;
                const pastEnd = (row < 0 && !hasNext) || (row > 0 && !hasPrevious);
                view.current.row = pastEnd ? rubberBand(row, width) : row;
            } else if (mode === 'pan') {
                const limits = panLimits(view.current.scale, fitted(), screen());
                view.current.x = softClamp(base.x + dx, limits.x, width);
                view.current.y = softClamp(base.y + dy, limits.y, height);
            } else if (mode === 'dismiss') {
                const progress = Math.min(1, Math.abs(dy) / height);
                view.current.x = base.x + dx;
                view.current.y = base.y + dy;
                view.current.scale = 1 - progress * 0.6;
                view.current.backdrop = Math.max(0, 1 - progress * 2);
            }
            draw();
        };

        const handleTap = (point: Point, onPlayer: boolean) => {
            const now = performance.now();
            const isDouble = lastTap !== null && now - lastTap.time < DOUBLE_TAP_MS &&
                Math.hypot(point.x - lastTap.x, point.y - lastTap.y) < DOUBLE_TAP_DISTANCE;

            clearTimeout(tapTimer);
            if (isDouble) {
                lastTap = null;
                zoomTo(isZoomed() ? 1 : doubleTapScale(fitted(), screen()), fromCentre(point));
                return;
            }

            // A tap on a video is for the player, which has controls of its own to show.
            if (onPlayer) return;
            lastTap = { ...point, time: now };
            tapTimer = window.setTimeout(() => latest.current.onTap(), DOUBLE_TAP_MS);
        };

        const handleEnd = (event: PointerEvent) => {
            if (!pointers.delete(event.pointerId)) return;
            clearTimeout(holdTimer);
            if (closing.current) return;

            const cancelled = event.type === 'pointercancel';
            const ended = mode;

            if (ended === 'pinch') {
                const [remaining] = pointers.values();
                const { scale } = view.current;
                if (!cancelled && pinch.canClose && closesAfterPinch(scale, releaseSpeed(scales, performance.now()).x)) {
                    mode = 'ignored';
                    close(true);
                } else if (remaining && scale > 1 && scale <= maxScale(fitted(), screen())) {
                    // The finger still down carries on moving the photo.
                    mode = 'pan';
                    startMove(remaining);
                } else {
                    mode = 'ignored';
                    settle();
                }
                return;
            }

            if (pointers.size > 0) return;
            mode = 'ignored';

            if (ended === 'hold') {
                latest.current.onHold?.(false);
                return;
            }

            const speed = cancelled ? { x: 0, y: 0 } : releaseSpeed(samples, performance.now());

            if (ended === 'row') {
                const { hasNext, hasPrevious } = latest.current;
                const direction = cancelled ? 0 : pageAfterDrag(view.current.row, event.clientX - from.x, speed.x, screen().width);
                if ((direction === 1 && hasNext) || (direction === -1 && hasPrevious)) {
                    turn(direction, true, speed.x);
                } else {
                    animateTo({ row: 0 }, { row: speed.x });
                }
            } else if (ended === 'pan') {
                settle(speed);
            } else if (ended === 'dismiss') {
                if (!cancelled && closesAfterDrag(view.current.y, speed.y, screen().height)) {
                    close(true, speed);
                } else {
                    settle();
                }
            } else if (ended === 'undecided') {
                if (caught) {
                    settle();
                } else if (!cancelled) {
                    handleTap({ x: event.clientX, y: event.clientY }, !!(event.target as Element).closest('[data-player]'));
                }
            }
        };

        // --- trackpads -------------------------------------------------------
        let wheelTimer: number | undefined;
        // Whether this pinch began with the whole photo on screen, as for fingers.
        let wheelCanClose: boolean | null = null;

        const endZoom = () => {
            wheelCanClose = null;
            const { scale } = view.current;
            if (scale >= 1) return;
            if (closesAfterPinch(scale, 0)) {
                close(true);
            } else {
                settle();
            }
        };

        const zoomBy = (factor: number, at: Point) => {
            if (closing.current) return;
            interrupt();
            wheelCanClose ??= !isZoomed() && !!latest.current.onClose;
            const limit = maxScale(fitted(), screen());
            const smallest = wheelCanClose ? MIN_PINCH_SCALE : 1;
            const scale = Math.min(limit, Math.max(smallest, view.current.scale * factor));
            const zoom = zoomAround(view.current, scale, at);
            if (scale < 1) {
                Object.assign(view.current, zoom);
                shrink();
            } else {
                Object.assign(view.current, settleZoom(zoom, fitted(), screen()), { backdrop: 1 });
            }
            draw();
            clearTimeout(wheelTimer);
            wheelTimer = window.setTimeout(endZoom, WHEEL_END_MS);
        };

        const handleWheel = (event: WheelEvent) => {
            // Browsers report a trackpad pinch as a wheel with ctrl held.
            if (event.ctrlKey) {
                event.preventDefault();
                zoomBy(Math.exp(-event.deltaY * 0.01), fromCentre({ x: event.clientX, y: event.clientY }));
                return;
            }
            if (!isZoomed() || closing.current) return;

            event.preventDefault();
            interrupt();
            const limits = panLimits(view.current.scale, fitted(), screen());
            view.current.x = softClamp(view.current.x - event.deltaX, limits.x, screen().width);
            view.current.y = softClamp(view.current.y - event.deltaY, limits.y, screen().height);
            draw();
            clearTimeout(wheelTimer);
            wheelTimer = window.setTimeout(() => settle(), WHEEL_END_MS);
        };

        // Safari's own zoom gesture. On a phone it is only turned off, since the pointers
        // above already say everything; on a Mac it is the only word of a trackpad pinch.
        let gestureScale = 1;
        const handleGesture = (event: Event) => {
            event.preventDefault();
            if (navigator.maxTouchPoints > 0) return;

            const { scale, clientX, clientY } = event as Event & { scale: number; clientX: number; clientY: number };
            if (event.type === 'gesturechange') {
                zoomBy(scale / gestureScale, fromCentre({ x: clientX, y: clientY }));
            }
            gestureScale = event.type === 'gesturechange' ? scale : 1;
        };

        // A turned phone fits the photo differently, so a zoom from before means nothing.
        let measured = screen();
        const observer = new ResizeObserver(() => {
            const { width, height } = screen();
            if (width === measured.width && height === measured.height) return;
            measured = { width, height };
            // It was heading for where the tile used to be.
            if (closing.current) {
                closing.current = false;
                close(false);
                return;
            }
            interrupt();
            view.current = { ...AT_REST };
            draw();
        });
        observer.observe(stage);

        stage.addEventListener('pointerdown', handleDown);
        stage.addEventListener('pointermove', handleMove);
        window.addEventListener('pointerup', handleEnd);
        window.addEventListener('pointercancel', handleEnd);
        stage.addEventListener('wheel', handleWheel, { passive: false });
        for (const type of ['gesturestart', 'gesturechange', 'gestureend']) {
            stage.addEventListener(type, handleGesture, { passive: false });
        }

        return () => {
            interrupt();
            clearTimeout(holdTimer);
            clearTimeout(tapTimer);
            clearTimeout(wheelTimer);
            observer.disconnect();
            stage.removeEventListener('pointerdown', handleDown);
            stage.removeEventListener('pointermove', handleMove);
            window.removeEventListener('pointerup', handleEnd);
            window.removeEventListener('pointercancel', handleEnd);
            stage.removeEventListener('wheel', handleWheel);
            for (const type of ['gesturestart', 'gesturechange', 'gestureend']) {
                stage.removeEventListener(type, handleGesture);
            }
        };
        // Bound again if the viewer went from having no photo to having one.
    }, [itemId === undefined]);

    return { turn, close };
};
