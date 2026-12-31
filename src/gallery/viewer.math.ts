// The arithmetic behind the photo viewer's gestures, kept apart from the pointers and the DOM
// so it can be tested. Distances are pixels and speeds are pixels per millisecond.

export interface Size {
    width: number;
    height: number;
}

export interface Point {
    x: number;
    y: number;
}

/** How a photo is drawn: scaled about the centre of the screen, then moved. */
export interface Zoom {
    scale: number;
    x: number;
    y: number;
}

export const DOUBLE_TAP_SCALE = 2.5;
const MAX_SCALE = 4;

// A flick this fast turns the page or closes the photo however short it is.
const FLICK_SPEED = 0.3;
// Except that a tap can be fast for an instant without going anywhere.
const FLICK_DISTANCE = 12;

// UIScrollView's constant, so pulling past an edge resists as it does elsewhere on iOS.
const RESISTANCE = 0.55;

/** How far something moves when pulled `distance` past where it can go. */
export const rubberBand = (distance: number, dimension: number) => {
    const size = Math.abs(distance);
    return Math.sign(distance) * (1 - 1 / ((size * RESISTANCE) / dimension + 1)) * dimension;
};

/** Holds a value within ±limit, giving a little beyond it. */
export const softClamp = (value: number, limit: number, dimension: number) => {
    if (value > limit) return limit + rubberBand(value - limit, dimension);
    if (value < -limit) return -limit + rubberBand(value + limit, dimension);
    return value;
};

const hardClamp = (value: number, limit: number) => {
    // Adding zero turns the -0 that a zero limit produces into a plain 0.
    return Math.min(limit, Math.max(-limit, value)) + 0;
};

/** The size a photo is drawn at when it is fitted to the screen, unzoomed. */
export const fitWithin = (photo: Size, screen: Size): Size => {
    if (photo.width === 0 || photo.height === 0) return screen;
    const ratio = Math.min(screen.width / photo.width, screen.height / photo.height);
    return { width: photo.width * ratio, height: photo.height * ratio };
};

const fillScale = (fitted: Size, screen: Size) =>
    Math.max(screen.width / fitted.width, screen.height / fitted.height);

// A panorama needs more than the usual maximum before it fills the screen.
export const maxScale = (fitted: Size, screen: Size) => Math.max(MAX_SCALE, fillScale(fitted, screen));

export const doubleTapScale = (fitted: Size, screen: Size) =>
    Math.min(maxScale(fitted, screen), Math.max(DOUBLE_TAP_SCALE, fillScale(fitted, screen)));

/** How far a zoomed photo can move each way before its edge comes in from the screen's. */
export const panLimits = (scale: number, fitted: Size, screen: Size): Point => ({
    x: Math.max(0, (fitted.width * scale - screen.width) / 2),
    y: Math.max(0, (fitted.height * scale - screen.height) / 2)
});

/**
 * The zoom that puts whatever is under `from` at `to`, at a new scale. Points are measured
 * from the centre of the screen.
 */
export const zoomAround = (zoom: Zoom, scale: number, from: Point, to: Point = from): Zoom => ({
    scale,
    x: to.x - (from.x - zoom.x) * (scale / zoom.scale),
    y: to.y - (from.y - zoom.y) * (scale / zoom.scale)
});

/** The nearest zoom a photo can rest at. */
export const settleZoom = (zoom: Zoom, fitted: Size, screen: Size): Zoom => {
    const scale = Math.min(maxScale(fitted, screen), Math.max(1, zoom.scale));
    if (scale === 1) return { scale: 1, x: 0, y: 0 };

    // Too far in shrinks about the middle of the screen, which is where the eye is.
    const { x, y } = scale === zoom.scale ? zoom : zoomAround(zoom, scale, { x: 0, y: 0 });
    const limits = panLimits(scale, fitted, screen);
    return { scale, x: hardClamp(x, limits.x), y: hardClamp(y, limits.y) };
};

/**
 * Which way to turn after a sideways drag: 1 for the next photo, -1 for the previous, 0 to stay.
 *
 * A flick is judged by the finger alone: how far it `moved`, and its speed as it lifted. So
 * flicking back mid-swipe changes your mind, and a second flick counts in full while the photos
 * are still sliding from the first. A slow drag is judged by where it left the row, which is
 * how far the current photo is from the centre.
 */
export const pageAfterDrag = (row: number, moved: number, speed: number, width: number): -1 | 0 | 1 => {
    if (Math.abs(speed) > FLICK_SPEED && Math.abs(moved) > FLICK_DISTANCE) {
        if (Math.sign(speed) !== Math.sign(moved)) return 0;
        return speed < 0 ? 1 : -1;
    }
    if (Math.abs(row) > width / 2) return row < 0 ? 1 : -1;
    return 0;
};

/** Whether an up or down drag was far or fast enough to close the photo. */
export const closesAfterDrag = (distance: number, speed: number, height: number) => {
    if (Math.abs(speed) > FLICK_SPEED && Math.abs(distance) > FLICK_DISTANCE) {
        return Math.sign(speed) === Math.sign(distance);
    }
    return Math.abs(distance) > height / 4;
};

/**
 * Whether pinching a photo smaller than the screen was far or fast enough to close it.
 * `speed` is how fast its scale was changing, per millisecond.
 */
export const closesAfterPinch = (scale: number, speed: number) =>
    speed < 0.0004 && (scale < 0.75 || (scale < 0.95 && speed < -0.0008));

export interface Box extends Size {
    left: number;
    top: number;
}

/**
 * The zoom that lays a photo over its tile in the grid. `photo` is where it is drawn unzoomed
 * and both are measured from the top left of the screen. A tile shows the middle square of its
 * photo, so the photo's shorter side is what has to match it.
 */
export const zoomOntoTile = (photo: Box, tile: Box, screen: Size): Zoom => {
    const scale = tile.width / Math.min(photo.width, photo.height);
    const offset = {
        x: photo.left + photo.width / 2 - screen.width / 2,
        y: photo.top + photo.height / 2 - screen.height / 2
    };
    return {
        scale,
        x: tile.left + tile.width / 2 - screen.width / 2 - offset.x * scale,
        y: tile.top + tile.height / 2 - screen.height / 2 - offset.y * scale
    };
};

/** The clip that crops a photo towards its middle square: 0 is all of it, 1 is just the square. */
export const cropInset = (photo: Box, screen: Size, crop: number) => {
    const side = Math.min(photo.width, photo.height);
    const x = crop * (photo.width - side) / 2;
    const y = crop * (photo.height - side) / 2;
    const edges = [
        photo.top + y,
        screen.width - photo.left - photo.width + x,
        screen.height - photo.top - photo.height + y,
        photo.left + x
    ];
    return `inset(${edges.map(edge => `${edge}px`).join(' ')})`;
};

// Only the end of a drag says how fast it was let go.
const SPEED_WINDOW_MS = 80;

export interface Sample extends Point {
    time: number;
}

/** How fast the finger was moving when it lifted, which is nothing if it had stopped first. */
export const releaseSpeed = (samples: Sample[], now: number): Point => {
    const recent = samples.filter(sample => now - sample.time <= SPEED_WINDOW_MS);
    if (recent.length < 2) return { x: 0, y: 0 };

    const first = recent[0];
    const last = recent[recent.length - 1];
    const elapsed = Math.max(1, last.time - first.time);
    return { x: (last.x - first.x) / elapsed, y: (last.y - first.y) / elapsed };
};
