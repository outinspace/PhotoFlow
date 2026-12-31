import React, { useRef, useState, useCallback, useMemo, useEffect } from 'react';
import { flushSync } from 'react-dom';
import { ItemTile } from './item.tile';
import { Item } from '../types';
import ItemPreview from './item.preview';
import { format } from 'date-fns';
import { FilterMenu, useFilterBar, countActiveFilters } from './filter.bar';
import { Filter, CheckCircle, Xmark } from 'iconoir-react';
import { ItemActionMenu } from './item.action.menu';
import { ZoomButtons } from './zoom.buttons';
import { Ellipsis } from '../common/ellipsis';
import { formatBytes } from '../common/format.helpers';
import { useKeyBindings } from '../hooks/use.key.bindings';
import { DeleteItemsModal } from './delete.items.modal';
import { columnOf, rowOf } from './grid.math';
import { GridLayout, useGridLayout } from './use.grid.layout';
import { useGridAnchor, flushGridAnchor } from './use.grid.anchor';
import { useGridZoom } from './use.grid.zoom';
import { useDragSelection } from './use.drag.selection';
import { useItemSelection } from './use.item.selection';
import { itemIdAfterRemoval, readPreviewItemId, usePreviewItem } from './use.preview.item';
import { prefetchOrder, setTilesToPrefetch } from '../common/tile.loader';
import { usePrefetchThumbnails } from '../hooks/use.settings';

// How long a photo has to be looked at before the grid behind it moves to its tile. Moving on
// every swipe would slow the swipe down.
const FOLLOW_PREVIEW_MS = 350;

// The map page floats its own controls over the canvas and should look like these.
export const floatingButtonClasses = 'backdrop-blur-2xl bg-white/60 border border-white/20 rounded-full p-3 shadow-lg hover:bg-white/50 active:bg-white/50 ml-2 cursor-pointer';

interface Props {
    items: Item[];
    albumId: number | null;
    readonly?: boolean;
    disableFilteringSorting?: boolean;
    enableUrlPersistence?: boolean;
    disablePinch?: boolean;
}

const ItemGrid = ({ items: allItems, albumId, readonly, disableFilteringSorting, enableUrlPersistence = false, disablePinch }: Props) => {
    const [filterBarVisible, setFilterBarVisible] = useState(false);
    const [selectModeEnabled, setSelectModeEnabled] = useState(false);
    const [showDeleteModal, setShowDeleteModal] = useState(false);

    const { filterProps, filteredItems } = useFilterBar(allItems, enableUrlPersistence);
    const items = disableFilteringSorting ? allItems : filteredItems;

    const scrollContainerRef = useRef<HTMLDivElement>(null);
    const tilesRef = useRef<HTMLDivElement>(null);
    const canvasRef = useRef<HTMLCanvasElement>(null);

    const { previewItemId, setPreviewItemId } = usePreviewItem(enableUrlPersistence);

    const previewItemIndex = useMemo(() => {
        if (previewItemId === null) return null;
        const index = items.findIndex(item => item.itemId === previewItemId);
        return index >= 0 ? index : null;
    }, [previewItemId, items]);

    const layout = useGridLayout(scrollContainerRef, items.length, items[0]?.itemId);

    // What to read ahead once the screen itself is served: the photos around the ones
    // on show, nearest first.
    const [prefetchEnabled] = usePrefetchThumbnails();
    const firstVisibleIndex = firstVisibleItem(layout);

    // A video in the preview needs a sustained read from the same handful of
    // connections the thumbnails queue on, and unlike an <img> its request carries
    // no priority the page can lower. So reading ahead stands down for one. A photo
    // is a single request that is over in a moment, and reading ahead while one is
    // being looked at is exactly what should be happening.
    const previewingVideo = previewItemIndex !== null && items[previewItemIndex]?.type === 'video';

    useEffect(() => {
        if (!prefetchEnabled || previewingVideo) {
            setTilesToPrefetch([]);
            return;
        }

        const sources: string[] = [];
        for (const index of prefetchOrder(firstVisibleIndex, items.length)) {
            const source = items[index]?.primaryFile.tileImageSource;
            if (source) {
                sources.push(source);
            }
        }

        setTilesToPrefetch(sources);

        // Navigating away from the grid stops it too: the grid stays mounted behind
        // a preview, so nothing else would.
        return () => setTilesToPrefetch([]);
    }, [items, firstVisibleIndex, prefetchEnabled, previewingVideo]);

    useGridAnchor({
        items,
        layout,
        // Read straight from the URL, so a preview opened later in the session doesn't count.
        fallbackItemId: enableUrlPersistence ? readPreviewItemId() : null,
        enableUrlPersistence,
        isPreviewing: previewItemIndex !== null
    });

    // The grid follows along behind the photo being looked at, so that its tile is there, with
    // its image loaded, by the time it closes.
    const scrollToItem = (index: number) => {
        const { tileSize, scrollTop, containerHeight } = layout;
        const top = rowOf(index, layout.columns, layout.blanks) * tileSize;
        if (top >= scrollTop && top + tileSize <= scrollTop + containerHeight) return;

        const isPartlyVisible = top + tileSize > scrollTop && top < scrollTop + containerHeight;
        if (!isPartlyVisible) {
            layout.scrollTo(top + tileSize / 2 - containerHeight / 2);
        } else {
            layout.scrollTo(top < scrollTop ? top : top + tileSize - containerHeight);
        }
    };

    const findTile = (itemId: number) => {
        const index = items.findIndex(item => item.itemId === itemId);
        if (index === -1 || layout.tileSize === 0) return null;
        flushSync(() => scrollToItem(index));
        return tilesRef.current!.querySelector<HTMLElement>(`[data-item="${itemId}"]`);
    };

    useEffect(() => {
        if (previewItemIndex === null || layout.tileSize === 0) return;
        const timer = setTimeout(() => scrollToItem(previewItemIndex), FOLLOW_PREVIEW_MS);
        return () => clearTimeout(timer);
    }, [previewItemIndex, layout.tileSize]);

    const { selectedItems, selectedItemsById, toggleItemSelection, selectRange, resetSelection } = useItemSelection(items);

    // What was selected when the drag began, which the drag adds to.
    const selectionBeforeDragRef = useRef(selectedItemsById);
    const { isDragging, shouldIgnoreClick } = useDragSelection({
        scrollContainerRef,
        layout,
        itemCount: items.length,
        onStart: index => {
            selectionBeforeDragRef.current = selectedItemsById;
            setSelectModeEnabled(true);
            selectRange(selectedItemsById, index, index);
        },
        onRange: (startIndex, endIndex) => selectRange(selectionBeforeDragRef.current, startIndex, endIndex)
    });

    const { zoomIn, zoomOut } = useGridZoom({
        scrollContainerRef,
        tilesRef,
        canvasRef,
        layout,
        items,
        selectedItemsById,
        enabled: !disablePinch && !isDragging && previewItemIndex === null
    });

    const sort = disableFilteringSorting ? 'capture-date' : filterProps.filters.sort;
    const formattedRange = formatVisibleRange(items, layout, sort);

    const [showActionMenu, setShowActionMenu] = useState(false);

    const selectedBytes = useMemo(() => {
        return selectedItems.reduce((sum, item) => sum + item.totalBytes, 0);
    }, [selectedItems]);

    useKeyBindings([
        { cmd: ['d'], callback: () => selectedItems.length > 0 && setShowDeleteModal(true) },
        { cmd: ['Escape'], callback: () => {
            if (showDeleteModal) {
                setShowDeleteModal(false);
            } else if (selectModeEnabled) {
                closeSelectionMode();
            }
        }}
    ], [selectedItems, showDeleteModal, selectModeEnabled]);

    // Keep a ref so handleItemClick can stay referentially stable (it's passed to every
    // memoized tile) without going stale on the latest select-mode value.
    const selectModeEnabledRef = useRef(selectModeEnabled);
    selectModeEnabledRef.current = selectModeEnabled;

    const handleItemClick = useCallback((item: Item, isDoubleClick: boolean) => {
        if (shouldIgnoreClick()) return;

        if (selectModeEnabledRef.current) {
            toggleItemSelection(item, isDoubleClick);
        } else {
            // Before the photo adds its history entry, which is the one closing it leaves.
            flushGridAnchor();
            setPreviewItemId(item.itemId);
        }
    }, [shouldIgnoreClick, toggleItemSelection, setPreviewItemId]);

    const closeSelectionMode = () => {
        resetSelection();

        setShowActionMenu(false);
        setSelectModeEnabled(false);
    }

    const handleReturnToTopClick = (event: React.MouseEvent<HTMLDivElement>) => {
        const threshold = 30; // pixels from the top
        const clickPosition = event.clientY - scrollContainerRef.current!.getBoundingClientRect().top;
        if (clickPosition <= threshold) {
            scrollContainerRef.current!.scrollTo({ top: 0, behavior: 'smooth' });
            event.stopPropagation();
        }
    };

    // One flat list of tiles, positioned individually and keyed by item. Keeping the key stable
    // across layout changes makes React move each existing element — and its already-decoded
    // image — to its new spot when the column count changes, instead of remounting everything,
    // which flashes every tile's dark placeholder on iOS while the images decode again.
    const tiles = [];
    const firstRendered = Math.max(0, layout.firstRenderedRow * layout.columns - layout.blanks);
    const endRendered = Math.min(items.length, (layout.lastRenderedRow + 1) * layout.columns - layout.blanks);
    for (let index = firstRendered; index < endRendered; index++) {
        const item = items[index];
        const x = columnOf(index, layout.columns, layout.blanks) * layout.tileSize;
        const y = rowOf(index, layout.columns, layout.blanks) * layout.tileSize;
        tiles.push(
            <div
                key={item.itemId}
                data-item={item.itemId}
                style={{
                    position: 'absolute',
                    top: 0,
                    left: 0,
                    height: `${layout.tileSize}px`,
                    width: `${layout.tileSize}px`,
                    transform: `translate(${x}px, ${y}px)`,
                    contain: 'layout',
                }}
            >
                <ItemTile
                    item={item}
                    tileSize={layout.tileSize}
                    onClick={handleItemClick}
                    isSelected={!!selectedItemsById[item.itemId]}
                />
            </div>
        );
    }

    return (
        <div className='flex flex-auto flex-col overflow-hidden'>
            <div className='flex flex-auto overflow-hidden relative' onClickCapture={handleReturnToTopClick}>
                <div className='absolute bottom-2 right-2 z-10 flex'>
                    {!selectModeEnabled && (
                        <button
                            className={`${floatingButtonClasses} flex items-center gap-1.5`}
                            onClick={() => setSelectModeEnabled(true)}
                            title='Select photos'
                            aria-label='Select photos'
                        >
                            <CheckCircle
                                className='size-6 drop-shadow-sm'
                                style={{ marginTop: 2, marginBottom: -2 }}
                            />
                            <span className='text-sm font-medium pr-1'>Select</span>
                        </button>
                    )}
                    {selectModeEnabled && selectedItems.length > 0 && (
                        <>
                            <button
                                className={floatingButtonClasses}
                                onClick={() => setShowActionMenu(!showActionMenu)}
                                title='Actions'
                                aria-label='Actions'
                            >
                                <Ellipsis
                                    className='size-6 drop-shadow-sm'
                                    style={{ marginTop: 2, marginBottom: -2 }}
                                />
                            </button>
                            <ItemActionMenu
                                items={selectedItems}
                                albumId={albumId}
                                isOpen={showActionMenu}
                                onDismiss={() => setShowActionMenu(false)}
                                onActionCompleted={() => closeSelectionMode()}
                                position='top'
                                readonly={!!readonly}
                                showCommonActions
                            />
                        </>
                    )}
                    {selectModeEnabled && (
                        <button
                            className={floatingButtonClasses}
                            onClick={() => closeSelectionMode()}
                            title='Cancel selection'
                            aria-label='Cancel selection'
                        >
                            <Xmark
                                className='size-6 drop-shadow-sm'
                                style={{ marginTop: 2, marginBottom: -2 }}
                            />
                        </button>
                    )}
                </div>
                {/* touch-pan-y leaves one-finger panning to the browser while reserving
                    pinches for the grid's own zoom, so pinching here never zooms the page. */}
                <div ref={scrollContainerRef} data-scrolls-to-top className='flex-auto w-full overflow-y-scroll overflow-x-hidden touch-pan-y'>
                    <div
                        style={{
                            height: `${layout.contentHeight}px`,
                            width: '100%',
                            position: 'relative'
                        }}
                    >
                        <div ref={tilesRef} style={{ position: 'absolute', top: 0, left: 0, width: '100%' }}>
                            {tiles}
                        </div>
                        {/* Stands in for the tiles while the grid is zoomed. */}
                        <canvas ref={canvasRef} className='absolute left-0 pointer-events-none' style={{ display: 'none' }} />
                    </div>
                    <div className='flex absolute bottom-2 left-2'>
                        <ZoomButtons
                            onZoomOut={zoomOut}
                            onZoomIn={zoomIn}
                            zoomInDisabled={layout.columns === layout.minColumns}
                            zoomOutDisabled={layout.columns === layout.maxColumns}
                        />
                        {!disableFilteringSorting && (
                            <button
                                className={`${floatingButtonClasses} relative`}
                                onClick={() => setFilterBarVisible(true)}
                                title='Filter & sort'
                                aria-label='Filter & sort'
                            >
                                <Filter
                                    className='size-6 drop-shadow-sm'
                                    style={{ marginTop: 2, marginBottom: -2 }}
                                />
                                {countActiveFilters(filterProps.filters) > 0 && (
                                    <div className='absolute -top-1 -right-1 bg-sky-500 text-white text-xs font-bold rounded-full min-w-[16px] h-[16px] flex items-center justify-center px-1'>
                                        {countActiveFilters(filterProps.filters)}
                                    </div>
                                )}
                            </button>
                        )}
                        {!disableFilteringSorting && (
                            <FilterMenu
                                items={allItems}
                                filters={filterProps.filters}
                                setFilters={filterProps.setFilters}
                                isOpen={filterBarVisible}
                                onDismiss={() => setFilterBarVisible(false)}
                            />
                        )}
                    </div>

                    <div className='absolute top-4 left-4 text-shadow text-slate-50 drop-shadow select-none pointer-events-none'>
                        {!disableFilteringSorting && <div className='font-bold text-2xl'>{formattedRange}</div>}
                        {selectModeEnabled && (
                            <div className='font-bold text-l'>
                                {selectedItems.length} Items Selected • {formatBytes(selectedBytes)}
                            </div>
                        )}
                    </div>
                </div>
            </div>
            {previewItemIndex !== null && (
                <ItemPreview
                    readonly={readonly}
                    items={items}
                    itemIndex={previewItemIndex}
                    albumId={albumId}
                    onMovePrevious={() => {
                        const newIndex = previewItemIndex === 0 ? items.length - 1 : previewItemIndex - 1;
                        const newItem = items[newIndex];
                        if (newItem) {
                            setPreviewItemId(newItem.itemId);
                        }
                    }}
                    onMoveNext={() => {
                        const newIndex = previewItemIndex === items.length - 1 ? 0 : previewItemIndex + 1;
                        const newItem = items[newIndex];
                        if (newItem) {
                            setPreviewItemId(newItem.itemId);
                        }
                    }}
                    onClose={() => {
                        setPreviewItemId(null);
                    }}
                    findTile={findTile}
                    onItemRemoved={() => {
                        setPreviewItemId(itemIdAfterRemoval(items, previewItemIndex));
                    }}
                />
            )}
            <DeleteItemsModal
                isOpen={showDeleteModal}
                onCancel={() => setShowDeleteModal(false)}
                onDeleteComplete={() => {
                    setShowDeleteModal(false);
                    closeSelectionMode();
                }}
                items={selectedItems}
            />
        </div>
    );
}

export default ItemGrid;

// The first row can begin with blank places.
const firstVisibleItem = ({ firstVisibleRow, columns, blanks }: GridLayout) =>
    Math.max(0, firstVisibleRow * columns - blanks);

function formatVisibleRange(items: Item[], layout: GridLayout, sort: string) {
    const rangeStartItem: Item | undefined = items[firstVisibleItem(layout)];
    if (!rangeStartItem) return '';

    // Narrow tiles don't leave room for a day.
    const rangeDateFormat = layout.tileSize >= 50 ? 'MMM d yyyy' : 'MMMM yyyy';

    if (sort === 'upload-date') {
        return `Uploaded ${format(rangeStartItem.primaryFile.uploadTimeUtc, rangeDateFormat)}`;
    }

    // Its captureTime is the upload time standing in for the date it does not
    // have, and dating the row by that would be a lie about the photo.
    if (!rangeStartItem.hasCaptureDate) {
        return 'No date';
    }

    return format(rangeStartItem.captureTime, rangeDateFormat);
}
