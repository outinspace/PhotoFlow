import { useParams } from '@tanstack/react-router';
import { format } from 'date-fns';
import { useItems } from '../api/useItems';
import { useSimilarItems } from '../api/useSimilarItems';
import { TopBar } from '../common/top.bar';
import ItemGrid from '../gallery/item.grid';
import ItemPreview from '../gallery/item.preview';
import { ItemTile } from '../gallery/item.tile';
import { itemIdAfterRemoval, usePreviewItem } from '../gallery/use.preview.item';
import { similarMessages } from './similar.section';

const TILE_SIZE = 80;

export const SimilarLayout = () => {
    const { itemId } = useParams({ from: '/similar/$itemId' });

    return (
        <div className='flex flex-auto flex-col overflow-hidden'>
            <TopBar title='More Like This' />
            {/* Going from one photo's matches to another's stays on this route, so without
                a key the new page would keep the old one's scroll and open photo. */}
            <SimilarPhotos key={itemId} itemId={Number(itemId)} />
        </div>
    );
};

const SimilarPhotos = ({ itemId }: { itemId: number }) => {
    const { data: libraryItems, isLoading } = useItems();
    const item = libraryItems.find(candidate => candidate.itemId === itemId);

    const { status, sameDay, otherDays } = useSimilarItems(item);
    const { previewItemId, setPreviewItemId } = usePreviewItem(true);

    if (!item) {
        return isLoading ? null : <Message>This photo is no longer in your library.</Message>;
    }

    // The grid below opens its own photos. These ones are not in it, so they are opened here.
    const dayItems = [item, ...sameDay];
    const previewIndex = dayItems.findIndex(candidate => candidate.itemId === previewItemId);
    const showItemAt = (index: number) => setPreviewItemId(dayItems[index].itemId);

    return (
        <>
            <div className='flex-none'>
                <Heading>{format(item.captureTime, 'EEEE LLL d yyyy')}</Heading>
                <div className='flex gap-0.5 overflow-x-auto px-4 pb-2'>
                    {dayItems.map((dayItem, index) => (
                        <button
                            key={dayItem.itemId}
                            className={`flex-none cursor-pointer ${index === 0 ? 'mr-2 rounded overflow-hidden' : ''}`}
                            style={{ width: TILE_SIZE, height: TILE_SIZE }}
                            onClick={() => showItemAt(index)}
                            aria-label={index === 0 ? 'Open the photo these are like' : 'Open photo from the same day'}
                        >
                            <ItemTile item={dayItem} tileSize={TILE_SIZE} onClick={ignoreClick} isSelected={false} />
                        </button>
                    ))}
                </div>
            </div>
            {status === 'loading' && <Message>Finding similar photos…</Message>}
            {status !== 'loading' && otherDays.length === 0 && (
                <Message>{sameDay.length > 0 ? 'No similar photos from other days.' : similarMessages[status]}</Message>
            )}
            {otherDays.length > 0 && (
                <>
                    <Heading>From other days</Heading>
                    <ItemGrid items={otherDays} albumId={null} disableFilteringSorting enableUrlPersistence />
                </>
            )}
            {previewIndex >= 0 && (
                <ItemPreview
                    items={dayItems}
                    itemIndex={previewIndex}
                    albumId={null}
                    onMovePrevious={() => showItemAt((previewIndex - 1 + dayItems.length) % dayItems.length)}
                    onMoveNext={() => showItemAt((previewIndex + 1) % dayItems.length)}
                    onClose={() => setPreviewItemId(null)}
                    onItemRemoved={() => setPreviewItemId(itemIdAfterRemoval(dayItems, previewIndex))}
                />
            )}
        </>
    );
};

const Heading = ({ children }: { children: string }) => (
    <h2 className='flex-none px-4 pt-3 pb-2 text-sm font-semibold text-slate-600'>{children}</h2>
);

const Message = ({ children }: { children: string }) => (
    <div className='px-4 py-3 text-sm text-slate-600'>{children}</div>
);

// The button around each tile takes the click, so that it can be reached from a keyboard.
const ignoreClick = () => undefined;
