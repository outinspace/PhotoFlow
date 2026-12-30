import { useMemo, useRef, useCallback } from 'react';
import { useItems } from '../api/useItems';
import { subYears, subDays, addDays, subMonths, addMonths, isWithinInterval, startOfDay, endOfDay, parseISO } from 'date-fns';
import ItemPreview from '../gallery/item.preview';
import { itemIdAfterRemoval, usePreviewItem } from '../gallery/use.preview.item';
import { ItemStack } from './item.stack';

export const OneYearAgoToday = () => {
    const { data: libraryItems } = useItems();
    const { previewItemId, setPreviewItemId } = usePreviewItem(false);

    // Each photo keeps its random place for as long as the page is open. The library is
    // rebuilt after every favorite and delete, and a fresh shuffle each time would swap
    // the photo being looked at for another.
    const shuffleOrder = useRef(new Map<number, number>());

    const matchingItems = useMemo(() => {
        if (!libraryItems) return [];

        const today = new Date();
        const oneYearAgo = subYears(today, 1);
        const oneYearAgoStart = startOfDay(oneYearAgo);
        const oneYearAgoEnd = endOfDay(oneYearAgo);

        // First try: exact date (one year ago today)
        let items = libraryItems.filter(item => {
            const captureDate = parseISO(item.captureTime);
            return isWithinInterval(captureDate, { start: oneYearAgoStart, end: oneYearAgoEnd });
        });

        // Second try: ±7 days if no matches
        if (items.length === 0) {
            const sevenDaysBefore = startOfDay(subDays(oneYearAgo, 7));
            const sevenDaysAfter = endOfDay(addDays(oneYearAgo, 7));
            items = libraryItems.filter(item => {
                const captureDate = parseISO(item.captureTime);
                return isWithinInterval(captureDate, { start: sevenDaysBefore, end: sevenDaysAfter });
            });
        }

        // Third try: ±1 month if still no matches
        if (items.length === 0) {
            const oneMonthBefore = startOfDay(subMonths(oneYearAgo, 1));
            const oneMonthAfter = endOfDay(addMonths(oneYearAgo, 1));
            items = libraryItems.filter(item => {
                const captureDate = parseISO(item.captureTime);
                return isWithinInterval(captureDate, { start: oneMonthBefore, end: oneMonthAfter });
            });
        }

        // Randomize order
        const order = shuffleOrder.current;
        for (const item of items) {
            if (!order.has(item.itemId)) {
                order.set(item.itemId, Math.random());
            }
        }
        return [...items].sort((a, b) => order.get(a.itemId)! - order.get(b.itemId)!);
    }, [libraryItems]);

    const previewItemIndex = matchingItems.findIndex(item => item.itemId === previewItemId);

    const showItemAt = useCallback((index: number) => {
        setPreviewItemId(matchingItems[index]?.itemId ?? null);
    }, [matchingItems, setPreviewItemId]);

    if (matchingItems.length === 0) {
        return null;
    }

    return (
        <>
            <div className="p-2 mb-6">
                <h2 className="text-2xl font-bold mb-4 px-4">One Year Ago</h2>
                <div className="px-4">
                    <ItemStack
                        items={matchingItems} 
                        onClick={showItemAt} 
                        fullWidth
                        animate
                    />
                </div>
            </div>
            {previewItemIndex >= 0 && (
                <ItemPreview
                    items={matchingItems}
                    itemIndex={previewItemIndex}
                    albumId={null}
                    onMoveNext={() => showItemAt((previewItemIndex + 1) % matchingItems.length)}
                    onMovePrevious={() => showItemAt((previewItemIndex || matchingItems.length) - 1)}
                    onClose={() => setPreviewItemId(null)}
                    onItemRemoved={() => setPreviewItemId(itemIdAfterRemoval(matchingItems, previewItemIndex))}
                />
            )}
        </>
    );
};

