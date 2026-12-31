import { useEffect, useLayoutEffect, useRef } from 'react';
import { Item } from '../types';
import { GridLayout } from './use.grid.layout';
import { clamp, rowOf } from './grid.math';

// Scrolling is only ever restored by item, never by pixel offset: the column count, and so
// every row offset, differs between devices, zoom levels and orientations.
export interface GridAnchor {
    itemIndex: number;
    // How far into the anchor item's row the anchor point sits, as a fraction of a tile.
    rowFraction: number;
    // Where the anchor point sat, measured down from the top of the viewport.
    offsetY: number;
}

// The item in the middle of the viewport, plus enough detail to put it back there afterwards.
const centreAnchor = (layout: GridLayout, itemCount: number): GridAnchor => {
    const { tileSize, columns, blanks, rowCount } = layout;

    const offsetY = layout.containerHeight / 2;
    const contentY = layout.scrollTop + offsetY;
    const row = clamp(Math.floor(contentY / tileSize), 0, rowCount - 1);
    const itemIndex = clamp(row * columns + Math.floor(columns / 2) - blanks, 0, itemCount - 1);

    return {
        itemIndex,
        rowFraction: contentY / tileSize - rowOf(itemIndex, columns, blanks),
        offsetY
    };
};

const anchorScrollTop = (anchor: GridAnchor, tileSize: number, columns: number, blanks: number) =>
    (rowOf(anchor.itemIndex, columns, blanks) + anchor.rowFraction) * tileSize - anchor.offsetY;

const ANCHOR_PARAM = 'anchorItemId';

// Where in its row the anchor sat and how the rows were wrapped, for coming back to a page
// within the session. The URL only says which item, which would leave the grid up to half a
// tile from where it was.
const places = new Map<string, { itemId: number; rowFraction: number; columns: number; blanks: number }>();

// Writing the anchor to the URL is delayed until scrolling settles: Safari rate-limits
// history updates, and where the user pauses is the only position worth remembering.
const URL_WRITE_DELAY_MS = 300;

let pendingWrite: (() => void) | null = null;

/** Saves the position now, for when the page is about to be left mid-wait. */
export const flushGridAnchor = () => pendingWrite?.();

interface Options {
    items: Item[];
    layout: GridLayout;
    // Used as the anchor when a shared preview link is opened cold, so closing the preview
    // leaves the grid on that photo rather than back at the top.
    fallbackItemId: number | null;
    enableUrlPersistence: boolean;
    // Opening a photo adds a history entry and closing it goes back to the one before, whose
    // address still says where the grid was then. It may have moved since.
    isPreviewing: boolean;
}

export const useGridAnchor = ({ items, layout, fallbackItemId, enableUrlPersistence, isPreviewing }: Options) => {
    const centreAnchorRef = useRef<GridAnchor | null>(null);
    const didRestoreRef = useRef(false);
    const appliedWidthRef = useRef(layout.containerWidth);

    // Scroll straight to the item the URL names, once the grid has been measured and the
    // items have loaded. Runs before the browser paints, so the grid doesn't flash at the top.
    useLayoutEffect(() => {
        if (didRestoreRef.current || !enableUrlPersistence) return;
        if (layout.tileSize === 0 || items.length === 0) return;

        didRestoreRef.current = true;

        const storedItemId = new URLSearchParams(window.location.search).get(ANCHOR_PARAM);
        const itemId = storedItemId === null ? fallbackItemId : parseInt(storedItemId, 10);
        if (itemId === null) return;

        // The stored item can be missing after a filter change or a deletion, in which case
        // the grid just opens at the top.
        const itemIndex = items.findIndex(item => item.itemId === itemId);
        if (itemIndex === -1) return;

        const { tileSize, columns } = layout;
        const place = places.get(window.location.pathname);
        const remembered = place?.itemId === itemId ? place : undefined;
        const blanks = remembered?.columns === columns ? remembered.blanks : 0;
        const anchor = { itemIndex, rowFraction: remembered?.rowFraction ?? 0.5, offsetY: layout.containerHeight / 2 };
        layout.arrange({ columns, blanks, scrollTop: anchorScrollTop(anchor, tileSize, columns, blanks) });
    });

    // After a container resize (rotation, sidebar), put whatever was in the middle of the
    // viewport back there before the browser paints. Zoom changes don't come through here —
    // arrange takes the corrected scroll position in the same update.
    useLayoutEffect(() => {
        if (appliedWidthRef.current === layout.containerWidth) return;
        appliedWidthRef.current = layout.containerWidth;

        const centre = centreAnchorRef.current;
        if (centre === null || layout.tileSize === 0) return;

        layout.scrollTo(anchorScrollTop({ ...centre, offsetY: layout.containerHeight / 2 }, layout.tileSize, layout.columns, layout.blanks));
    });

    useEffect(() => {
        if (layout.tileSize === 0 || items.length === 0) return;

        const anchor = centreAnchor(layout, items.length);
        centreAnchorRef.current = anchor;

        if (!enableUrlPersistence) return;

        const write = () => {
            clearTimeout(timer);
            pendingWrite = null;

            const { itemId } = items[anchor.itemIndex];
            const url = new URL(window.location.href);
            places.set(url.pathname, { itemId, rowFraction: anchor.rowFraction, columns: layout.columns, blanks: layout.blanks });
            url.searchParams.set(ANCHOR_PARAM, itemId.toString());
            window.history.replaceState(window.history.state, '', url.toString());
        };
        const timer = setTimeout(write, URL_WRITE_DELAY_MS);
        pendingWrite = write;

        return () => {
            clearTimeout(timer);
            if (pendingWrite === write) pendingWrite = null;
        };
    }, [
        items,
        enableUrlPersistence,
        isPreviewing,
        layout.scrollTop,
        layout.tileSize,
        layout.columns,
        layout.blanks,
        layout.containerWidth,
        layout.containerHeight
    ]);
};
