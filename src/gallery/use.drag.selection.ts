import { RefObject, useCallback, useEffect, useRef, useState } from 'react';
import { GridLayout } from './use.grid.layout';
import { clamp } from './grid.math';

const LONG_PRESS_MS = 400;

// A finger that drifts further than this before the press lands is scrolling.
const PRESS_SLOP = 10;

// Dragging this close to the top or bottom edge scrolls the grid, faster nearer the edge.
const EDGE_PIXELS = 80;
const EDGE_MAX_SPEED = 14; // px per frame

// How far to scroll this frame, given where the finger is in the viewport.
export const edgeScrollSpeed = (y: number, height: number) => {
    if (y < EDGE_PIXELS) return -EDGE_MAX_SPEED * clamp((EDGE_PIXELS - y) / EDGE_PIXELS, 0, 1);
    if (y > height - EDGE_PIXELS) return EDGE_MAX_SPEED * clamp((y - (height - EDGE_PIXELS)) / EDGE_PIXELS, 0, 1);
    return 0;
};

interface Options {
    scrollContainerRef: RefObject<HTMLDivElement>;
    layout: GridLayout;
    itemCount: number;
    onStart: (index: number) => void;
    // The drag now covers every item between these two, whichever comes first.
    onRange: (startIndex: number, endIndex: number) => void;
}

// Long-press a photo to start selecting, then keep the finger down and drag to take in
// everything on the way.
export const useDragSelection = ({ scrollContainerRef, layout, itemCount, onStart, onRange }: Options) => {
    const [isDragging, setIsDragging] = useState(false);
    // Lifting the finger can still produce a click, which would undo the selection.
    const swallowClickRef = useRef(false);

    // Lets the listeners below stay bound for the lifetime of the grid.
    const latest = useRef({ layout, itemCount, onStart, onRange });
    latest.current = { layout, itemCount, onStart, onRange };

    useEffect(() => {
        const element = scrollContainerRef.current!;

        let pressTimer: number | undefined;
        let frame: number | null = null;
        let active = false;
        let pointers = 0;
        let origin = { x: 0, y: 0 };
        let point = { x: 0, y: 0 };
        let startIndex = 0;
        let endIndex = 0;

        const indexAt = ({ x, y }: { x: number; y: number }, exact: boolean) => {
            const { layout: { tileSize, columns, blanks }, itemCount } = latest.current;
            if (tileSize === 0 || itemCount === 0) return null;

            const bounds = element.getBoundingClientRect();
            const row = Math.floor((element.scrollTop + y - bounds.top) / tileSize);
            const column = clamp(Math.floor((x - bounds.left) / tileSize), 0, columns - 1);
            const index = row * columns + column - blanks;
            if (exact && (index < 0 || index >= itemCount)) return null;
            return clamp(index, 0, itemCount - 1);
        };

        const extend = () => {
            const index = indexAt(point, false);
            if (index === null || index === endIndex) return;
            endIndex = index;
            latest.current.onRange(startIndex, endIndex);
        };

        const scrollAtEdge = () => {
            const bounds = element.getBoundingClientRect();
            const speed = edgeScrollSpeed(point.y - bounds.top, bounds.height);
            if (speed !== 0) {
                element.scrollTop += speed;
                extend();
            }
            frame = requestAnimationFrame(scrollAtEdge);
        };

        const stop = () => {
            clearTimeout(pressTimer);
            if (frame !== null) cancelAnimationFrame(frame);
            frame = null;
            if (active) setIsDragging(false);
            active = false;
        };

        const handleDown = (event: PointerEvent) => {
            pointers++;
            swallowClickRef.current = false;
            // A second finger means a pinch.
            if (!event.isPrimary || pointers > 1 || event.button !== 0) {
                clearTimeout(pressTimer);
                return;
            }
            // The floating buttons sit inside the scroller but are not photos.
            if ((event.target as Element).closest('button')) return;

            origin = point = { x: event.clientX, y: event.clientY };
            pressTimer = window.setTimeout(() => {
                const index = indexAt(point, true);
                if (index === null) return;

                active = true;
                swallowClickRef.current = true;
                startIndex = endIndex = index;
                setIsDragging(true);
                latest.current.onStart(index);
                frame = requestAnimationFrame(scrollAtEdge);
            }, LONG_PRESS_MS);
        };

        const handleMove = (event: PointerEvent) => {
            if (!event.isPrimary) return;
            point = { x: event.clientX, y: event.clientY };

            if (active) {
                // On the map the grid sits in a sheet that is itself dragged to close.
                event.stopPropagation();
                extend();
            } else if (Math.hypot(point.x - origin.x, point.y - origin.y) > PRESS_SLOP) {
                clearTimeout(pressTimer);
            }
        };

        const handleEnd = (event: PointerEvent) => {
            pointers = Math.max(0, pointers - 1);
            if (event.isPrimary) stop();
        };

        // The browser would otherwise take the drag as a scroll. It still asks here first,
        // because the finger has not moved by the time the press lands.
        const holdScroll = (event: TouchEvent) => {
            if (active && event.cancelable) event.preventDefault();
        };

        element.addEventListener('pointerdown', handleDown);
        element.addEventListener('pointermove', handleMove);
        element.addEventListener('touchmove', holdScroll, { passive: false });
        // On the window, since a mouse can be let go anywhere.
        window.addEventListener('pointerup', handleEnd);
        window.addEventListener('pointercancel', handleEnd);

        return () => {
            stop();
            element.removeEventListener('pointerdown', handleDown);
            element.removeEventListener('pointermove', handleMove);
            element.removeEventListener('touchmove', holdScroll);
            window.removeEventListener('pointerup', handleEnd);
            window.removeEventListener('pointercancel', handleEnd);
        };
    }, [scrollContainerRef]);

    const shouldIgnoreClick = useCallback(() => swallowClickRef.current, []);

    return { isDragging, shouldIgnoreClick };
};
