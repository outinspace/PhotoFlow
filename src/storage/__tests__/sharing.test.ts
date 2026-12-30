import { beforeEach, describe, expect, it, vi } from 'vitest';

const caches = new Map<string, unknown>();
const written = new Map<string, any>();

vi.mock('../../app', () => ({
    queryClient: { getQueryData: ([key]: [string]) => caches.get(key) }
}));

vi.mock('../bucket', () => ({
    writeJson: async (key: string, value: unknown) => void written.set(key, value),
    mediaUrl: async (key: string) => `https://signed/${key}`,
    downloadUrl: async (key: string) => `https://signed/${key}?download`
}));

import { albumShareKey, publishAlbumShare } from '../sharing';
import { emptyState, mergedStateFrom, Operation, OperationInput } from '../mutations';

const item = (itemId: number) => ({
    itemId,
    isFavorite: false,
    deletedTimeUtc: null,
    files: [{ originalSource: `original/${itemId}`, originalFileName: `${itemId}.jpg`, tileImageSource: null, previewSource: null }]
});

const mutationsFrom = (...operations: OperationInput[]) => {
    const ops = operations.map((op, index) => ({
        ...op, seq: index + 1, ts: `2026-12-01T10:00:0${index}Z`
    })) as Operation[];

    return mergedStateFrom(emptyState(), [{ deviceId: 'phone', ops }]);
};

const album: OperationInput[] = [
    { op: 'album.create', albumId: 3, name: 'Trip' },
    { op: 'album.member', albumId: 3, itemId: 1, value: true },
    { op: 'album.member', albumId: 3, itemId: 2, value: true }
];

const sharedItemIds = async () => {
    await publishAlbumShare(3, 'secret');
    return written.get(albumShareKey('secret')).items.map((shared: { itemId: number }) => shared.itemId);
};

describe('what a shared album contains', () => {
    beforeEach(() => {
        caches.clear();
        written.clear();
        caches.set('catalog', { items: [item(1), item(2), item(9)] });
    });

    it('is the photos in the album', async () => {
        caches.set('mutations', mutationsFrom(...album));

        expect(await sharedItemIds()).toEqual([1, 2]);
    });

    it('leaves out a photo deleted from the library while still in the album', async () => {
        caches.set('mutations', mutationsFrom(...album, { op: 'item.deleted', itemId: 2, value: '2026-12-02T10:00:00Z' }));

        expect(await sharedItemIds()).toEqual([1]);
    });

    it('includes a photo that was deleted and then restored', async () => {
        caches.set('mutations', mutationsFrom(
            ...album,
            { op: 'item.deleted', itemId: 2, value: '2026-12-02T10:00:00Z' },
            { op: 'item.deleted', itemId: 2, value: null }
        ));

        expect(await sharedItemIds()).toEqual([1, 2]);
    });
});
