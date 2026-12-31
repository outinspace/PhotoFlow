import { describe, expect, it } from 'vitest';
import {
    closesAfterDrag, closesAfterPinch, cropInset, doubleTapScale, fitWithin, pageAfterDrag, panLimits,
    releaseSpeed, rubberBand, settleZoom, softClamp, zoomAround, zoomOntoTile
} from '../viewer.math';

const screen = { width: 400, height: 800 };
const fitted = fitWithin({ width: 3000, height: 4000 }, screen);

describe('swiping between photos', () => {
    it('turns on a quick flick, however short', () => {
        expect(pageAfterDrag(-30, -30, -0.8, 400)).toBe(1);
        expect(pageAfterDrag(30, 30, 0.8, 400)).toBe(-1);
    });

    it('turns on a slow drag past half way, and not before', () => {
        expect(pageAfterDrag(-220, -220, 0, 400)).toBe(1);
        expect(pageAfterDrag(-150, -150, 0, 400)).toBe(0);
    });

    it('stays when the finger flicks back the way it came', () => {
        expect(pageAfterDrag(-250, -250, 0.8, 400)).toBe(0);
    });

    it('turns again on a second flick while still sliding from the first', () => {
        expect(pageAfterDrag(300, -30, -0.8, 400)).toBe(1);
    });

    it('goes back to the photo that was sliding away if it is held and dragged back', () => {
        expect(pageAfterDrag(250, 40, 0, 400)).toBe(-1);
    });

    it('ignores the jitter of a tap', () => {
        expect(pageAfterDrag(-5, -5, -2, 400)).toBe(0);
    });
});

describe('dragging a photo away', () => {
    it('closes on a flick or a long drag, up or down', () => {
        expect(closesAfterDrag(40, 0.8, 800)).toBe(true);
        expect(closesAfterDrag(-40, -0.8, 800)).toBe(true);
        expect(closesAfterDrag(250, 0, 800)).toBe(true);
    });

    it('stays after a short drag or one that was pushed back', () => {
        expect(closesAfterDrag(100, 0, 800)).toBe(false);
        expect(closesAfterDrag(250, -0.8, 800)).toBe(false);
    });
});

describe('zooming', () => {
    it('keeps what is under the fingers where it is', () => {
        const zoom = zoomAround({ scale: 1, x: 0, y: 0 }, 2, { x: 100, y: -50 });
        // A point drawn at p from the centre lands at x + p * scale.
        expect(zoom.x + 100 * 2).toBe(100);
        expect(zoom.y - 50 * 2).toBe(-50);
    });

    it('comes to rest unzoomed and centred when pinched too small', () => {
        expect(settleZoom({ scale: 0.6, x: 30, y: 40 }, fitted, screen)).toEqual({ scale: 1, x: 0, y: 0 });
    });

    it('never rests with an edge pulled in from the side of the screen', () => {
        const limits = panLimits(2, fitted, screen);
        expect(settleZoom({ scale: 2, x: 999, y: -999 }, fitted, screen)).toEqual({ scale: 2, x: limits.x, y: -limits.y });
    });

    it('double-taps a panorama far enough to fill the screen', () => {
        const panorama = fitWithin({ width: 8000, height: 1000 }, screen);
        expect(doubleTapScale(panorama, screen) * panorama.height).toBeCloseTo(screen.height);
    });
});

describe('resistance past an edge', () => {
    it('gives less the further it is pulled, and never a whole screen', () => {
        expect(rubberBand(100, 400)).toBeLessThan(100);
        expect(rubberBand(1e9, 400)).toBeLessThanOrEqual(400);
        expect(rubberBand(-100, 400)).toBe(-rubberBand(100, 400));
    });

    it('leaves movement within the limits alone', () => {
        expect(softClamp(50, 100, 400)).toBe(50);
        expect(softClamp(150, 100, 400)).toBeGreaterThan(100);
    });
});

describe('release speed', () => {
    it('is measured over the end of the drag', () => {
        const samples = [{ x: 0, y: 0, time: 0 }, { x: 0, y: 0, time: 950 }, { x: 50, y: 0, time: 1000 }];
        expect(releaseSpeed(samples, 1000)).toEqual({ x: 1, y: 0 });
    });

    it('is nothing when the finger stopped before lifting', () => {
        const samples = [{ x: 0, y: 0, time: 0 }, { x: 100, y: 0, time: 50 }];
        expect(releaseSpeed(samples, 400)).toEqual({ x: 0, y: 0 });
    });
});

describe('pinching a photo away', () => {
    it('closes when it is small, or shrinking fast', () => {
        expect(closesAfterPinch(0.7, 0)).toBe(true);
        expect(closesAfterPinch(0.9, -0.002)).toBe(true);
    });

    it('stays when barely pinched, or being opened out again', () => {
        expect(closesAfterPinch(0.9, 0)).toBe(false);
        expect(closesAfterPinch(0.98, -0.002)).toBe(false);
        expect(closesAfterPinch(0.6, 0.002)).toBe(false);
    });
});

describe('returning a photo to its tile', () => {
    // Drawn a little below the middle, as it is when the viewer leaves room above it.
    const photo = { left: 0, top: 140, width: 400, height: 600 };
    const tile = { left: 266, top: 90, width: 133, height: 133 };

    it('lands the middle square of the photo exactly on the tile', () => {
        const { scale, x, y } = zoomOntoTile(photo, tile, screen);
        const place = (value: number, middle: number, move: number) => middle + (value - middle) * scale + move;

        expect(place(0, 200, x)).toBeCloseTo(tile.left);
        expect(place(400, 200, x)).toBeCloseTo(tile.left + tile.width);
        // The square is 400 high, 100 in from the photo's top and bottom.
        expect(place(240, 400, y)).toBeCloseTo(tile.top);
        expect(place(640, 400, y)).toBeCloseTo(tile.top + tile.height);
    });

    it('crops from the whole photo to its middle square', () => {
        expect(cropInset(photo, screen, 0)).toBe('inset(140px 0px 60px 0px)');
        expect(cropInset(photo, screen, 1)).toBe('inset(240px 0px 160px 0px)');
    });
});
