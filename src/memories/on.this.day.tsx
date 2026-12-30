import { useMemo, useRef } from 'react';
import { useItems } from '../api/useItems';
import { pluralize } from '../common/format.helpers';
import ItemPreview from '../gallery/item.preview';
import { itemIdAfterRemoval, usePreviewItem } from '../gallery/use.preview.item';
import { ItemStack } from './item.stack';
import { interleave, matchThisDay } from './match.this.day';

export const OnThisDay = () => {
    const { data: libraryItems } = useItems();
    const { previewItemId, setPreviewItemId } = usePreviewItem(false);

    // Each photo keeps its random place for as long as the page is open. The library is
    // rebuilt after every favorite and delete, and a fresh shuffle each time would make
    // the slideshow jump.
    const shuffleOrder = useRef(new Map<number, number>());

    const match = useMemo(() => matchThisDay(libraryItems, new Date()), [libraryItems]);

    // The slideshow goes around the years, and the viewer goes through them: opening a
    // photo leads on to the rest of that day, then to the same day in the year before.
    const { slideshowItems, viewerItems, yearsAgoById } = useMemo(() => {
        const years = match?.years ?? [];
        const order = shuffleOrder.current;
        const yearsAgoById = new Map<number, number>();

        for (const { yearsAgo, items } of years) {
            for (const item of items) {
                yearsAgoById.set(item.itemId, yearsAgo);
                if (!order.has(item.itemId)) {
                    order.set(item.itemId, Math.random());
                }
            }
        }

        const shuffled = years.map(({ items }) =>
            [...items].sort((a, b) => order.get(a.itemId)! - order.get(b.itemId)!));

        return {
            slideshowItems: interleave(shuffled),
            viewerItems: years.flatMap(year => year.items),
            yearsAgoById
        };
    }, [match]);

    if (!match) {
        return null;
    }

    const previewItemIndex = viewerItems.findIndex(item => item.itemId === previewItemId);
    const showItemAt = (index: number) => setPreviewItemId(viewerItems[index].itemId);

    return (
        <>
            <div className="p-2 mb-6">
                <h2 className="text-2xl font-bold mb-4 px-4">{match.title}</h2>
                <div className="px-4">
                    <ItemStack
                        items={slideshowItems}
                        onClick={index => setPreviewItemId(slideshowItems[index].itemId)}
                        labelFor={item => `${pluralize(yearsAgoById.get(item.itemId)!, 'year')} ago`}
                        fullWidth
                        animate
                    />
                </div>
            </div>
            {previewItemIndex >= 0 && (
                <ItemPreview
                    items={viewerItems}
                    itemIndex={previewItemIndex}
                    albumId={null}
                    onMoveNext={() => showItemAt((previewItemIndex + 1) % viewerItems.length)}
                    onMovePrevious={() => showItemAt((previewItemIndex || viewerItems.length) - 1)}
                    onClose={() => setPreviewItemId(null)}
                    onItemRemoved={() => setPreviewItemId(itemIdAfterRemoval(viewerItems, previewItemIndex))}
                />
            )}
        </>
    );
};
