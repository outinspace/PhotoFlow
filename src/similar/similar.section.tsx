import { useNavigate } from '@tanstack/react-router';
import { format } from 'date-fns';
import { MediaImageList } from 'iconoir-react';
import { useRef } from 'react';
import { SimilarStatus, useSimilarItems } from '../api/useSimilarItems';
import { ItemTile } from '../gallery/item.tile';
import { Item } from '../types';

// Two rows of four.
const SHOWN = 8;
// Roughly what a tile comes out at on a phone, which sizes what is drawn over the photo.
const TILE_SIZE = 80;

export const similarMessages: Record<Exclude<SimilarStatus, 'loading'>, string> = {
    ready: 'No similar photos found.',
    unprocessed: 'This photo hasn’t been processed yet. Similar photos will show here once it has.',
    error: 'Similar photos couldn’t be loaded.'
};

interface Props {
    item: Item;
    isOpen: boolean;
}

export const SimilarSection = ({ item, isOpen }: Props) => {
    const navigate = useNavigate();

    // The sheet stays mounted behind every photo, so the work waits until it is opened.
    // From then on it is kept, or the grid would empty while the sheet slides away.
    const hasOpened = useRef(false);
    if (isOpen) hasOpened.current = true;

    const { status, sameDay, otherDays } = useSimilarItems(item, hasOpened.current);

    // Other days first: the rest of the same burst is a swipe away already.
    const matches = [...otherDays, ...sameDay].slice(0, SHOWN);

    const openAll = (previewItemId?: number) => navigate({
        to: '/similar/$itemId',
        params: { itemId: item.itemId.toString() },
        search: previewItemId === undefined ? {} : { previewItemId }
    });

    return (
        <div className='mb-6'>
            <div className='flex items-center gap-2 mb-2'>
                <MediaImageList className='size-5' />
                <span className='font-medium flex-auto'>More like this</span>
                {matches.length > 0 && (
                    <button className='text-sm font-medium text-sky-600 cursor-pointer px-2 -mx-2 py-2 -my-2' onClick={() => openAll()}>
                        See all
                    </button>
                )}
            </div>
            {status === 'loading' || matches.length > 0 ? (
                <div className='grid grid-cols-4 gap-0.5 overflow-hidden rounded'>
                    {status === 'loading' && Array.from({ length: SHOWN }, (_, i) => (
                        <div key={i} className='aspect-square bg-slate-200' />
                    ))}
                    {matches.map(match => (
                        <button
                            key={match.itemId}
                            className='relative aspect-square cursor-pointer'
                            onClick={() => openAll(match.itemId)}
                            aria-label={`Open similar photo from ${format(match.captureTime, 'MMMM d, yyyy')}`}
                        >
                            <div className='absolute inset-0'>
                                <ItemTile item={match} tileSize={TILE_SIZE} onClick={ignoreClick} isSelected={false} />
                            </div>
                        </button>
                    ))}
                </div>
            ) : (
                <div className='text-sm text-slate-600'>{similarMessages[status]}</div>
            )}
        </div>
    );
};

// The button around each tile takes the click, so that it can be reached from a keyboard.
const ignoreClick = () => undefined;
