import { RefObject, useCallback, useLayoutEffect, useRef, useState } from 'react';
import { useGridColumns } from '../hooks/use.settings';
import { reportGridScroll } from '../common/tile.loader';
import { clamp, contentHeightOf } from './grid.math';

// Tiles are square and together fill the container width exactly, so the container size and
// a column count describe the whole layout, but for how many places are left blank before the
// first photo. Those shift where the rows wrap, which is how a zoom puts the photo it is
// centred on in the column it is already in.
const MIN_TILE_SIZE = 40;
const MAX_TILE_SIZE = 300;

// Rows rendered outside the viewport.
const OVERSCAN_PIXELS = 400;

export interface GridLayout {
    containerWidth: number;
    containerHeight: number;
    scrollTop: number;
    columns: number;
    minColumns: number;
    maxColumns: number;
    tileSize: number;
    // Places left empty before the first photo.
    blanks: number;
    rowCount: number;
    contentHeight: number;
    // Rows to render, including overscan.
    firstRenderedRow: number;
    lastRenderedRow: number;
    // Rows actually on screen, for the date overlay.
    firstVisibleRow: number;
    lastVisibleRow: number;
    // Changes the whole arrangement, with the scroll position for it in the same update.
    // Without that, the first render of the new layout would use the old scroll offset — a
    // different part of the list entirely — and React would tear down every tile just to
    // rebuild the right ones a frame later, flashing placeholders on iOS.
    arrange: (arrangement: { columns: number; blanks: number; scrollTop: number }) => void;
    scrollTo: (offset: number) => void;
}

// Screens that would show a huge number of tiles at the standard size start one step larger,
// so a big library doesn't open as a mosaic of specks.
const defaultColumns = (width: number, height: number) => {
    const standardColumns = Math.max(1, Math.floor(width / 70));
    const rows = Math.ceil(height / (width / standardColumns));
    return standardColumns * rows > 300 ? Math.max(1, Math.floor(width / 110)) : standardColumns;
};

// Windowing a uniform grid is plain arithmetic, so it's done here rather than with a
// virtualiser: row offsets and the total height then always match the current tile size
// within the same render, which is what zoom anchoring and the pinch gesture rely on.
export const useGridLayout = (
    scrollContainerRef: RefObject<HTMLDivElement>,
    itemCount: number,
    firstItemId: number | undefined
): GridLayout => {
    const [size, setSize] = useState({ width: 0, height: 0 });
    const [scrollTop, setScrollTop] = useState(0);
    const [preferredColumns, setPreferredColumns] = useGridColumns();
    // Kept with the photo it comes before, so that a different set of photos, filtered or sorted
    // another way, starts from the top left again.
    const [chosenBlanks, setChosenBlanks] = useState<{ count: number; before: number | undefined }>({ count: 0, before: undefined });
    // A scroll offset decided alongside a column change, waiting to be applied to the element.
    const pendingScrollRef = useRef<number | null>(null);

    useLayoutEffect(() => {
        const element = scrollContainerRef.current!;

        const measure = () => setSize({ width: element.clientWidth, height: element.clientHeight });
        measure();

        const observer = new ResizeObserver(measure);
        observer.observe(element);
        return () => observer.disconnect();
    }, [scrollContainerRef]);

    useLayoutEffect(() => {
        const element = scrollContainerRef.current!;

        // Thumbnails are held back while the grid is moving too fast to look at, so
        // the velocity is measured here — this is the only scroll handler there is,
        // and a second listener on the same element would only cost more.
        let lastTop = element.scrollTop;
        let lastAt = performance.now();

        const handleScroll = () => {
            const top = element.scrollTop;
            const at = performance.now();

            reportGridScroll(Math.abs(top - lastTop) / Math.max(1, at - lastAt));
            lastTop = top;
            lastAt = at;

            setScrollTop(top);
        };

        element.addEventListener('scroll', handleScroll, { passive: true });
        return () => element.removeEventListener('scroll', handleScroll);
    }, [scrollContainerRef]);

    const { width, height } = size;

    // Column counts stick to odd numbers, so there is always a single tile at the centre of the
    // view — easier to keep track of while zooming.
    const rawMin = Math.max(1, Math.floor(width / MAX_TILE_SIZE));
    const rawMax = Math.max(rawMin, Math.floor(width / MIN_TILE_SIZE));
    const minColumns = rawMin % 2 === 1 ? rawMin : Math.min(rawMin + 1, rawMax);
    const maxColumns = rawMax % 2 === 1 ? rawMax : Math.max(rawMax - 1, minColumns);

    const wantedColumns = preferredColumns ?? defaultColumns(width, height);
    const columns = clamp(2 * Math.round((wantedColumns - 1) / 2) + 1, minColumns, maxColumns);
    const tileSize = width === 0 ? 0 : width / columns;
    const blanks = chosenBlanks.before === firstItemId && chosenBlanks.count < columns ? chosenBlanks.count : 0;
    const rowCount = Math.ceil((itemCount + blanks) / columns);

    const lastRow = rowCount - 1;
    const overscanRows = tileSize === 0 ? 0 : Math.ceil(OVERSCAN_PIXELS / tileSize);
    const firstVisibleRow = tileSize === 0 ? 0 : clamp(Math.floor(scrollTop / tileSize), 0, lastRow);
    const lastVisibleRow = tileSize === 0 ? -1 : clamp(Math.floor((scrollTop + height) / tileSize), 0, lastRow);

    const arrange = useCallback((next: { columns: number; blanks: number; scrollTop: number }) => {
        if (next.columns !== columns) setPreferredColumns(next.columns);
        setChosenBlanks({ count: next.blanks, before: firstItemId });

        pendingScrollRef.current = next.scrollTop;
        // The state leads the element by one effect, so the very first render of the new
        // layout already windows the right rows. The element catches up below, before paint.
        setScrollTop(Math.max(0, next.scrollTop));
    }, [setPreferredColumns, columns, firstItemId]);

    useLayoutEffect(() => {
        if (pendingScrollRef.current === null) return;
        const element = scrollContainerRef.current!;
        element.scrollTop = pendingScrollRef.current;
        pendingScrollRef.current = null;
        // Read back, so the state matches whatever the browser clamped the offset to.
        setScrollTop(element.scrollTop);
    });

    const scrollTo = useCallback((offset: number) => {
        const element = scrollContainerRef.current!;
        element.scrollTop = offset;
        // Read back, so the state matches whatever the browser clamped the offset to.
        setScrollTop(element.scrollTop);
    }, [scrollContainerRef]);

    return {
        containerWidth: width,
        containerHeight: height,
        scrollTop,
        columns,
        minColumns,
        maxColumns,
        tileSize,
        blanks,
        rowCount,
        contentHeight: contentHeightOf(itemCount, columns, blanks, tileSize),
        firstRenderedRow: tileSize === 0 ? 0 : Math.max(0, Math.floor(scrollTop / tileSize) - overscanRows),
        lastRenderedRow: tileSize === 0 ? -1 : Math.min(lastRow, Math.floor((scrollTop + height) / tileSize) + overscanRows),
        firstVisibleRow,
        lastVisibleRow,
        arrange,
        scrollTo
    };
};
