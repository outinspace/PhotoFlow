import { useMemo, useRef } from 'react';
import { useItems } from '../api/useItems';
import { pluralize } from '../common/format.helpers';
import { openPhotoOnPage } from '../gallery/use.preview.item';
import { ItemStack } from './item.stack';
import { interleave, matchThisDay } from './match.this.day';

export const OnThisDay = () => {
    const { data: libraryItems } = useItems();

    // Each photo keeps its random place for as long as the page is open. The library is
    // rebuilt after every favorite and delete, and a fresh shuffle each time would make
    // the slideshow jump.
    const shuffleOrder = useRef(new Map<number, number>());

    const match = useMemo(() => matchThisDay(libraryItems, new Date()), [libraryItems]);

    const { slideshowItems, yearsAgoById } = useMemo(() => {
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

        return { slideshowItems: interleave(shuffled), yearsAgoById };
    }, [match]);

    if (!match) {
        return null;
    }

    return (
        <div className="p-2 mb-6">
            <h2 className="text-2xl font-bold mb-4 px-4">{match.title}</h2>
            <div className="px-4">
                <ItemStack
                    items={slideshowItems}
                    onClick={index => openPhotoOnPage('/on-this-day', slideshowItems[index].itemId)}
                    labelFor={item => `${pluralize(yearsAgoById.get(item.itemId)!, 'year')} ago`}
                    fullWidth
                    animate
                />
            </div>
        </div>
    );
};
