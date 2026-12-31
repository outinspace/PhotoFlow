import { describe, expect, it } from 'vitest';
import {
    blanksFor, blendAt, columnOf, contentHeightOf, fitsOnScreen, Hold, nearestColumn, nearestLevel,
    restAround, rowOf, stretchTileSize, zoomLevels
} from '../grid.math';

const WIDTH = 390;
const HEIGHT = 700;
const ITEMS = 2000;

// Where the held point of the photo is on screen once the grid is at rest.
const heldAt = (hold: Hold, columns: number) => {
    const column = nearestColumn(hold.x, hold.fractionX, columns, WIDTH / columns);
    const rest = restAround(hold, column, columns, ITEMS, WIDTH, HEIGHT);
    return {
        rest,
        x: (columnOf(hold.index, columns, rest.blanks) + hold.fractionX) * rest.tileSize,
        y: (rowOf(hold.index, columns, rest.blanks) + hold.fractionY) * rest.tileSize - rest.scrollTop
    };
};

describe('wrapping the grid', () => {
    it('can put any photo in any column', () => {
        for (const columns of [1, 3, 5, 7]) {
            for (let index = 0; index < 20; index++) {
                for (let column = 0; column < columns; column++) {
                    const blanks = blanksFor(index, column, columns);
                    expect(blanks).toBeGreaterThanOrEqual(0);
                    expect(blanks).toBeLessThan(columns);
                    expect(columnOf(index, columns, blanks)).toBe(column);
                }
            }
        }
    });

    it('makes room for the blank places', () => {
        expect(contentHeightOf(9, 3, 1, 100) - contentHeightOf(9, 3, 0, 100)).toBe(100);
    });
});

describe('zooming around a photo', () => {
    it('leaves the photo under the fingers, to within half a tile sideways', () => {
        for (const columns of [1, 3, 5, 7, 9]) {
            for (const x of [5, 100, 200, 300, 385]) {
                const hold: Hold = { index: 1003, fractionX: 0.3, fractionY: 0.6, x, y: 420 };
                const { rest, ...point } = heldAt(hold, columns);
                expect(Math.abs(point.y - hold.y)).toBeLessThanOrEqual(0.5);
                // At the sides the photo cannot go past the edge of the grid.
                const reach = Math.max(0.5, hold.fractionX, 1 - hold.fractionX) * rest.tileSize;
                expect(Math.abs(point.x - hold.x)).toBeLessThanOrEqual(reach);
            }
        }
    });

    it('stops at the top and the bottom of the library', () => {
        const first = heldAt({ index: 1, fractionX: 0.5, fractionY: 0.5, x: 200, y: 600 }, 3);
        expect(first.rest.scrollTop).toBe(0);

        const last = heldAt({ index: ITEMS - 1, fractionX: 0.5, fractionY: 0.5, x: 200, y: 10 }, 3);
        const { columns, blanks, tileSize } = last.rest;
        expect(last.rest.scrollTop).toBe(Math.floor(contentHeightOf(ITEMS, columns, blanks, tileSize) - HEIGHT));
    });

    it('has nothing to scroll when everything fits', () => {
        expect(fitsOnScreen(6, 3, WIDTH, HEIGHT)).toBe(true);
        expect(fitsOnScreen(60, 3, WIDTH, HEIGHT)).toBe(false);
    });
});

describe('zoom levels', () => {
    it('are every odd number on a phone', () => {
        expect(zoomLevels(1, 9, 3)).toEqual([1, 3, 5, 7, 9]);
    });

    it('spread out on a wide screen, and end at the maximum', () => {
        const levels = zoomLevels(3, 31, 3);
        expect(levels[0]).toBe(3);
        expect(levels[levels.length - 1]).toBe(31);
        expect(levels.length).toBeLessThan(10);
    });

    it('include the current one even if it is not a usual stop', () => {
        expect(zoomLevels(1, 9, 4)).toEqual([1, 3, 4, 5, 7, 9]);
    });

    it('are chosen by ratio', () => {
        // 1.8 is nearer to 1 by subtraction, but closer to 3 in how it looks.
        expect(nearestLevel([1, 3, 5], 1.8)).toBe(3);
        expect(nearestLevel([1, 3, 5], 1.6)).toBe(1);
    });
});

describe('dissolving between arrangements', () => {
    const levels = [1, 3, 5];

    it('shows one alone at and around each level', () => {
        expect(blendAt(levels, 3)).toEqual({ under: 5, over: 3, overAlpha: 1 });
        expect(blendAt(levels, 3.1).overAlpha).toBe(1);
        expect(blendAt(levels, 4.9)).toEqual({ under: 5, over: 3, overAlpha: 0 });
    });

    it('never jumps on the way', () => {
        let last = 1;
        for (let columns = 3; columns < 5; columns += 0.01) {
            const { overAlpha } = blendAt(levels, columns);
            expect(overAlpha).toBeLessThanOrEqual(last);
            expect(last - overAlpha).toBeLessThan(0.05);
            last = overAlpha;
        }
    });

    it('shows the end arrangement when stretched past it', () => {
        expect(blendAt(levels, 0.8)).toEqual({ under: 1, over: 1, overAlpha: 0 });
        expect(blendAt(levels, 6)).toEqual({ under: 5, over: 5, overAlpha: 0 });
    });
});

describe('pinching past the limits', () => {
    it('follows the fingers within them and resists beyond', () => {
        expect(stretchTileSize(80, 40, 130)).toBe(80);

        const past = stretchTileSize(200, 40, 130);
        expect(past).toBeGreaterThan(130);
        expect(past).toBeLessThan(200);

        const under = stretchTileSize(10, 40, 130);
        expect(under).toBeLessThan(40);
        expect(under).toBeGreaterThan(10);
    });
});
