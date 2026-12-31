import { useMemo } from 'react';
import { useItems } from '../api/useItems';
import ItemGrid from '../gallery/item.grid';
import { TopBar } from '../common/top.bar';
import { matchThisDay } from './match.this.day';

export const OnThisDayLayout = () => {
    const { data: libraryItems } = useItems();

    const match = useMemo(() => matchThisDay(libraryItems, new Date()), [libraryItems]);
    const items = useMemo(() => match?.years.flatMap(year => year.items) ?? [], [match]);

    return (
        <div className='flex flex-auto flex-col overflow-hidden'>
            <TopBar
                title={match?.title ?? 'On This Day'}
            />
            <ItemGrid items={items} albumId={null} enableUrlPersistence />
        </div>
    );
};
