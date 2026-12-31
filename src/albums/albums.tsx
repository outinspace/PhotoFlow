import { useMemo } from 'react';
import { useNavigate } from '@tanstack/react-router';
import { useAlbumsWithItems } from '../api/useAlbumsWithItems';
import { CollectionPage } from '../common/collection.page';

const Albums = () => {
    const navigate = useNavigate();
    const albums = useAlbumsWithItems();

    const collections = useMemo(
        () => (albums ?? []).map(({ albumId, name, items }) => ({ id: albumId.toString(), name, items })),
        [albums]
    );

    return (
        <CollectionPage
            title='Albums'
            collections={collections}
            dateSortLabel='Modified Date'
            storagePrefix='albums'
            // The only way to make an album is from a gallery selection, which
            // is not somewhere you would think to look, so the empty state says so.
            emptyMessage='No albums yet. Select photos in the gallery, then choose Create New Album.'
            onOpen={albumId => navigate({ to: '/album/$albumId', params: { albumId } })}
        />
    );
};

export default Albums;
