import { useNavigate } from '@tanstack/react-router';
import { format } from 'date-fns';
import { MediaImageList } from 'iconoir-react';
import { useRef } from 'react';
import { SimilarStatus, useSimilarItems } from '../api/useSimilarItems';
import { ItemTile } from '../gallery/item.tile';
import { Item } from '../types';

const STRIP_LENGTH = 15;
const TILE_SIZE = 96;

export const similarMessages: Record<Exclude<SimilarStatus, 'loading'>, string> = {
    ready: 'No similar photos found.',
    unprocessed: 'This photo hasn’t been processed yet. Similar photos will show here once it has.',
    error: 'Similar photos couldn’t be loaded.'
};

interface Props {
    item: Item;
    isOpen: boolean;
}

export const SimilarStrip = ({ item, isOpen }: Props) => {
    const navigate = useNavigate();

    // The sheet stays mounted behind every photo, so the work waits until it is opened.
    // From then on it is kept, or the strip would empty while the sheet slides away.
    const hasOpened = useRef(false);
    if (isOpen) hasOpened.current = true;

    const { status, sameDay, otherDays } = useSimilarItems(item, hasOpened.current);

    // Other days first: the rest of the same burst is a swipe away already.
    const matches = [...otherDays, ...sameDay].slice(0, STRIP_LENGTH);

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
                // Out to the edges of the sheet, so photos run off it rather than stopping short.
                <div className='flex gap-0.5 overflow-x-auto -mx-7 px-7'>
                    {status === 'loading' && Array.from({ length: 5 }, (_, i) => (
                        <div key={i} className='flex-none bg-slate-200' style={{ width: TILE_SIZE, height: TILE_SIZE }} />
                    ))}
                    {matches.map(match => (
                        <button
                            key={match.itemId}
                            className='flex-none cursor-pointer'
                            style={{ width: TILE_SIZE, height: TILE_SIZE }}
                            onClick={() => openAll(match.itemId)}
                            aria-label={`Open similar photo from ${format(match.captureTime, 'MMMM d, yyyy')}`}
                        >
                            <ItemTile item={match} tileSize={TILE_SIZE} onClick={ignoreClick} isSelected={false} />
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
