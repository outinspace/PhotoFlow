import { useMemo, useState, useEffect } from 'react';
import { NavArrowDown, ViewGrid, List } from 'iconoir-react';
import { parseISO } from 'date-fns';
import { Item } from '../types';
import { TopBar } from './top.bar';
import { MediaImage } from './media.image';
import { OptionMenu } from './option.menu';

type SortOption = 'modified-recent' | 'name-asc';
type ViewMode = 'thumbnail' | 'list';

interface Collection {
    id: string;
    name: string;
    items: Item[];
}

interface Props {
    title: string;
    collections: Collection[];
    // What sorting by the most recent photo is called here.
    dateSortLabel: string;
    // Starts the names the sort and view are saved under, so each page keeps its own.
    storagePrefix: string;
    emptyMessage: string;
    onOpen: (id: string) => void;
}

/** Every album, or every trip: covers or a list, sorted by date or name. */
export const CollectionPage = ({ title, collections, dateSortLabel, storagePrefix, emptyMessage, onOpen }: Props) => {
    const sortKey = `${storagePrefix}_sort_option`;
    const viewKey = `${storagePrefix}_view_mode`;

    const sortOptions = [
        { value: 'modified-recent', label: dateSortLabel },
        { value: 'name-asc', label: 'Name' }
    ];

    const [sortOption, setSortOption] = useState<SortOption>(() => {
        const stored = localStorage.getItem(sortKey);
        return (stored === 'modified-recent' || stored === 'name-asc') ? stored : 'modified-recent';
    });

    const [sortMenuOpen, setSortMenuOpen] = useState(false);

    const [viewMode, setViewMode] = useState<ViewMode>(() => {
        const stored = localStorage.getItem(viewKey);
        return (stored === 'thumbnail' || stored === 'list') ? stored : 'thumbnail';
    });

    useEffect(() => {
        localStorage.setItem(sortKey, sortOption);
    }, [sortOption]);

    useEffect(() => {
        localStorage.setItem(viewKey, viewMode);
    }, [viewMode]);

    const sortedCollections = useMemo(() => {
        const collectionsCopy = [...collections];
        return collectionsCopy.sort((a, b) => {
            switch (sortOption) {
                case 'modified-recent': {
                    // Get the most recent photo from each collection
                    const getMostRecentPhotoTime = (collection: Collection) => {
                        if (collection.items.length === 0) return 0;
                        return Math.max(...collection.items.map(item => parseISO(item.captureTime).getTime()));
                    };

                    const aTime = getMostRecentPhotoTime(a);
                    const bTime = getMostRecentPhotoTime(b);

                    // Sort by most recent photo (descending)
                    return bTime - aTime;
                }
                case 'name-asc':
                    return a.name.localeCompare(b.name);
                default:
                    return 0;
            }
        });
    }, [collections, sortOption]);

    return (
        <div className='flex flex-auto flex-col overflow-hidden'>
            <TopBar
                title={title}
            />
            <div className='flex flex-col overflow-auto'>
                <div className='m-4 flex items-center gap-4 justify-between'>
                    <div className='relative'>
                        <button
                            className='flex items-center gap-1 bg-slate-100 hover:bg-slate-200 active:bg-slate-300 px-3 min-h-11 rounded-lg cursor-pointer'
                            onClick={() => setSortMenuOpen(true)}
                        >
                            Sort by {sortOptions.find(option => option.value === sortOption)?.label}
                            <NavArrowDown className='size-4 text-slate-500' />
                        </button>
                        <OptionMenu
                            isOpen={sortMenuOpen}
                            onDismiss={() => setSortMenuOpen(false)}
                            options={sortOptions}
                            value={sortOption}
                            onSelect={value => setSortOption(value as SortOption)}
                        />
                    </div>
                    <div className='flex border border-slate-100 rounded-lg overflow-hidden'>
                        <button
                            className={`px-3 min-h-11 flex items-center gap-1 cursor-pointer ${viewMode === 'thumbnail'
                                ? 'bg-slate-200 text-sky-500'
                                : 'bg-slate-100 hover:bg-slate-200'
                                }`}
                            onClick={() => setViewMode('thumbnail')}
                            title='Grid view'
                            aria-label='Grid view'
                        >
                            <ViewGrid className='size-5' />
                        </button>
                        <button
                            className={`px-3 min-h-11 flex items-center gap-1 border-l border-slate-200 cursor-pointer ${viewMode === 'list'
                                ? 'bg-slate-200 text-sky-500'
                                : 'bg-slate-100 hover:bg-slate-200'
                                }`}
                            onClick={() => setViewMode('list')}
                            title='List view'
                            aria-label='List view'
                        >
                            <List className='size-5' />
                        </button>
                    </div>
                </div>
                {sortedCollections.length === 0 ? (
                    <div className='p-4 text-sm text-slate-500'>
                        {emptyMessage}
                    </div>
                ) : viewMode === 'thumbnail' ? (
                    <div
                        className='w-full p-4 grid justify-items-center justify-around'
                        style={{
                            gridTemplateColumns: 'repeat(auto-fill, minmax(160px, 1fr))'
                        }}
                    >
                        {sortedCollections.map(collection => (
                            <CollectionCover key={collection.id} collection={collection} onClick={() => onOpen(collection.id)} />
                        ))}
                    </div>
                ) : (
                    <div className='w-full p-4'>
                        {sortedCollections.map(collection => (
                            <CollectionListItem key={collection.id} collection={collection} onClick={() => onOpen(collection.id)} />
                        ))}
                    </div>
                )}
            </div>
        </div>
    );
};

interface CollectionCoverProps {
    collection: Collection;
    onClick: Function;
}

const CollectionCover = ({ collection, onClick }: CollectionCoverProps) => {
    let gridCols = 1;
    if (collection.items.length >= 16) {
        gridCols = 4;
    } else if (collection.items.length >= 9) {
        gridCols = 3;
    } else if (collection.items.length >= 4) {
        gridCols = 2;
    }

    const gridTemplate = `repeat(${gridCols}, minmax(0, 1fr))`;
    const coverItems = collection.items.slice(0, gridCols * gridCols);

    return (
        <div className='flex-col m-1 p-2 rounded justify-items-center hover:bg-slate-100 active:bg-slate-200' onClick={() => onClick()}>
            <div className={'rounded border border-slate-200 size-36 overflow-hidden grid'}
                style={{
                    gridTemplateColumns: gridTemplate,
                    gridTemplateRows: gridTemplate
                }}
            >
                {coverItems.map(item => (
                    <MediaImage
                        key={item.itemId}
                        source={item.primaryFile.tileImageSource}
                        className='w-full h-full object-cover'
                    />
                ))}
            </div>
            <div className='mt-1 line-clamp-2 break-words w-36 text-sm text-center'>{collection.name}</div>
        </div>
    )
}

interface CollectionListItemProps {
    collection: Collection;
    onClick: Function;
}

const CollectionListItem = ({ collection, onClick }: CollectionListItemProps) => {
    const firstItem = collection.items[0];
    const thumbnailSource = firstItem?.primaryFile.tileImageSource;

    return (
        <div
            className='flex items-center justify-between p-3 border-b border-slate-200 last:border-0 hover:bg-slate-100 active:bg-slate-200'
            onClick={() => onClick()}
        >
            <div className='flex items-center gap-3 flex-1 min-w-0'>
                {thumbnailSource && (
                    <MediaImage
                        source={thumbnailSource}
                        className='w-12 h-12 rounded border border-slate-200 object-cover flex-shrink-0'
                        alt=''
                    />
                )}
                <div className='truncate text-ellipsis text-base'>{collection.name}</div>
            </div>
            <div className='text-sm text-slate-600 ml-4 flex-shrink-0'>
                {collection.items.length} {collection.items.length === 1 ? 'item' : 'items'}
            </div>
        </div>
    )
}
