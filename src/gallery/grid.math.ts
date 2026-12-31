// The arithmetic behind the grid's wrapping and zooming, kept apart from React and the DOM so
// it can be tested.
//
// The first row may begin with some blank places. Changing how many there are shifts where
// every row wraps, which is what lets any photo be put in any column: a zoom keeps the photo
// under the fingers in the column it is already in, and the rest wraps around it.

export const clamp = (value: number, min: number, max: number) => Math.min(Math.max(value, min), max);

const mod = (value: number, divisor: number) => ((value % divisor) + divisor) % divisor;

// Leaves room below the last row for the floating buttons.
const PADDING_END = 100;

export const rowOf = (index: number, columns: number, blanks: number) => Math.floor((index + blanks) / columns);
export const columnOf = (index: number, columns: number, blanks: number) => (index + blanks) % columns;

export const contentHeightOf = (itemCount: number, columns: number, blanks: number, tileSize: number) =>
    Math.ceil((itemCount + blanks) / columns) * tileSize + PADDING_END;

/** The blank places the first row needs for a photo to land in a given column. */
export const blanksFor = (index: number, column: number, columns: number) => mod(column - index, columns);

/**
 * The column whose tile lies nearest to where the photo is being held. `x` is where the
 * fingers are, and `fractionX` how far across the photo they are.
 */
export const nearestColumn = (x: number, fractionX: number, columns: number, tileSize: number) =>
    clamp(Math.round(x / tileSize - fractionX), 0, columns - 1);

// Each step of the zoom changes the column count by about this much. On a phone that is every
// odd number. On a wide screen it skips some, which would be too alike to tell apart.
const ZOOM_STEP = 1.4;

const nearestOdd = (value: number) => 2 * Math.round((value - 1) / 2) + 1;

/** The column counts a zoom can rest at, fewest first. Always includes the current one. */
export const zoomLevels = (min: number, max: number, current: number): number[] => {
    const levels = [min];
    while (levels[levels.length - 1] < max) {
        const last = levels[levels.length - 1];
        levels.push(Math.min(max, Math.max(last + 2, nearestOdd(last * ZOOM_STEP))));
    }
    if (!levels.includes(current)) {
        levels.push(current);
        levels.sort((a, b) => a - b);
    }
    return levels;
};

/** The level closest to a column count, by ratio, since that is how a zoom looks. */
export const nearestLevel = (levels: number[], columns: number) =>
    levels.reduce((best, level) =>
        Math.abs(Math.log(level / columns)) < Math.abs(Math.log(best / columns)) ? level : best);

export interface Blend {
    // Drawn underneath and in full.
    under: number;
    // Drawn on top, fading out as the zoom nears the one underneath.
    over: number;
    overAlpha: number;
}

/**
 * Which two arrangements to show between levels. `columns` is how many tiles of the current
 * size fit across. Near a level only that level shows; the change happens in the middle.
 */
export const blendAt = (levels: number[], columns: number): Blend => {
    const next = levels.findIndex(level => level > columns);
    if (next === 0) return { under: levels[0], over: levels[0], overAlpha: 0 };
    if (next === -1) {
        const last = levels[levels.length - 1];
        return { under: last, over: last, overAlpha: 0 };
    }

    const over = levels[next - 1];
    const under = levels[next];
    const progress = Math.log(columns / over) / Math.log(under / over);
    const eased = clamp((progress - 0.2) / 0.6, 0, 1);
    return { under, over, overAlpha: 1 - eased * eased * (3 - 2 * eased) };
};

export interface Hold {
    // The photo being held, and how far across and down it the fingers are, in tiles.
    index: number;
    fractionX: number;
    fractionY: number;
    // Where the fingers are, from the top left of the viewport.
    x: number;
    y: number;
}

export interface Rest {
    columns: number;
    blanks: number;
    tileSize: number;
    scrollTop: number;
}

/** The arrangement and scroll position that leave the held photo where it is. */
export const restAround = (hold: Hold, column: number, columns: number, itemCount: number, width: number, height: number): Rest => {
    const tileSize = width / columns;
    const blanks = blanksFor(hold.index, column, columns);
    const y = (rowOf(hold.index, columns, blanks) + hold.fractionY) * tileSize;
    const limit = Math.max(0, contentHeightOf(itemCount, columns, blanks, tileSize) - height);
    // Whole pixels, since a scroll position may be rounded to them.
    return { columns, blanks, tileSize, scrollTop: clamp(Math.round(y - hold.y), 0, Math.floor(limit)) };
};

/** Photos that all fit on screen have nothing to scroll, so they simply start at the top left. */
export const fitsOnScreen = (itemCount: number, columns: number, width: number, height: number) =>
    contentHeightOf(itemCount, columns, 0, width / columns) <= height;

// UIScrollView's resistance. The range is how far past a limit the tiles can stretch, as a
// fraction of the limit.
const RESISTANCE = 0.55;
const STRETCH = 0.5;

/** Pinching past the largest or smallest tiles gives less and less, rather than stopping. */
export const stretchTileSize = (value: number, min: number, max: number) => {
    const give = (excess: number, limit: number) => {
        const range = limit * STRETCH;
        return (1 - 1 / ((excess * RESISTANCE) / range + 1)) * range;
    };
    if (value > max) return max + give(value - max, max);
    if (value < min) return min - give(min - value, min);
    return value;
};
