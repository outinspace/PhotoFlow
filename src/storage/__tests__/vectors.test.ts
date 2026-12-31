import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AccessRejected, readBinary } from '../bucket';
import { clearCachedCatalog, fetchVectors, Manifest, ShardEntry } from '../catalog';

const store = vi.hoisted(() => new Map<string, unknown>());
const failSet = vi.hoisted(() => ({ on: false }));

vi.mock('idb-keyval', () => ({
    get: async (key: string) => store.get(key),
    set: async (key: string, value: unknown) => {
        if (failSet.on) throw new Error('QuotaExceededError');
        store.set(key, value);
    },
    del: async (key: string) => void store.delete(key),
    keys: async () => [...store.keys()]
}));

vi.mock('../bucket', () => ({
    AccessRejected: class extends Error {},
    readBinary: vi.fn(),
    readJson: vi.fn()
}));

const read = vi.mocked(readBinary);
const bytes = (value: number) => new Uint8Array([value]).buffer;
const firstBytes = (buffers: ArrayBuffer[]) => buffers.map(buffer => new Uint8Array(buffer)[0]);

const shard = (month: string, updatedAt: string, part = 1): ShardEntry => ({ month, part, items: 1, updatedAt });

const manifest = (...shards: ShardEntry[]): Manifest => ({
    manifestVersion: 1,
    generatedAt: '2026-12-31T00:00:00Z',
    shards,
    embeddings: { dim: 512, dtype: 'int8', modelRepo: '', months: [...new Set(shards.map(entry => entry.month))] },
    counts: { items: 0, files: 0 }
});

describe('fetchVectors', () => {
    beforeEach(() => {
        store.clear();
        failSet.on = false;
        read.mockReset();
        read.mockResolvedValue(bytes(1));
    });

    it('downloads nothing when no month has changed', async () => {
        const library = manifest(shard('2026-11', 'a'), shard('2026-12', 'a'));
        await fetchVectors(library);
        expect(read).toHaveBeenCalledTimes(2);

        read.mockClear();
        expect(await fetchVectors({ ...library, generatedAt: 'later' })).toHaveLength(2);
        expect(read).not.toHaveBeenCalled();
    });

    it('downloads only the month that changed', async () => {
        await fetchVectors(manifest(shard('2026-11', 'a'), shard('2026-12', 'a')));

        read.mockClear();
        read.mockResolvedValue(bytes(2));
        const vectors = await fetchVectors(manifest(shard('2026-11', 'a'), shard('2026-12', 'b')));

        expect(read.mock.calls).toEqual([['catalog/embeddings/2026-12.bin']]);
        expect(firstBytes(vectors)).toEqual([1, 2]);
    });

    it('notices a change in any part of a split month', async () => {
        await fetchVectors(manifest(shard('2026-12', 'a'), shard('2026-12', 'a', 2)));
        await fetchVectors(manifest(shard('2026-12', 'a'), shard('2026-12', 'b', 2)));

        expect(read).toHaveBeenCalledTimes(2);
    });

    it('uses the older copy with no connection, and tries again next time', async () => {
        await fetchVectors(manifest(shard('2026-12', 'a')));
        const changed = manifest(shard('2026-12', 'b'));

        read.mockRejectedValueOnce(new TypeError('Failed to fetch'));
        expect(firstBytes(await fetchVectors(changed))).toEqual([1]);

        read.mockResolvedValue(bytes(2));
        expect(firstBytes(await fetchVectors(changed))).toEqual([2]);
    });

    it('reports a refused key rather than hiding it behind the older copy', async () => {
        await fetchVectors(manifest(shard('2026-12', 'a')));

        read.mockRejectedValue(new AccessRejected('refused'));
        await expect(fetchVectors(manifest(shard('2026-12', 'b')))).rejects.toThrow('refused');
    });

    it('still searches when there is no room to keep a copy', async () => {
        failSet.on = true;
        expect(await fetchVectors(manifest(shard('2026-12', 'a')))).toHaveLength(1);
    });

    it('is forgotten along with the rest of the library', async () => {
        await fetchVectors(manifest(shard('2026-12', 'a')));
        store.set('something-else', true);

        await clearCachedCatalog();
        expect([...store.keys()]).toEqual(['something-else']);
    });
});
