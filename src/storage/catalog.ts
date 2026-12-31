import { del, get, keys as idbKeys, set } from 'idb-keyval';
import { Item } from '../types';
import * as keys from './keys';
import { AccessRejected, readBinary, readJson } from './bucket';

// The catalog replaces what used to be a GET /items call. It is a manifest plus
// one JSON shard per upload month, written by the nightly worker.
//
// Sharding on upload month (not capture month) means a month stops changing once
// it is over, so the browser keeps it forever and each visit only fetches the
// manifest and whatever month is current.
//
// A month holding more than a few thousand items is split into parts, which is
// what stops an imported back catalogue becoming one enormous download that every
// client repeats whenever a single photo in that month changes.

export interface ShardEntry {
    month: string;
    // Present once a month is large enough to be split; absent in older catalogs.
    part?: number;
    items: number;
    updatedAt: string;
}

export interface Manifest {
    manifestVersion: number;
    generatedAt: string;
    shards: ShardEntry[];
    embeddings: { dim: number; dtype: string; modelRepo: string; months: string[] };
    counts: { items: number; files: number };
}

export interface Catalog {
    manifest: Manifest;
    items: Item[];
}

interface CachedShard {
    updatedAt: string;
    items: Item[];
}

interface CachedVectors {
    updatedAt: string;
    data: ArrayBuffer;
}

const SHARD_CACHE = 'photoflow.shard.';
const VECTOR_CACHE = 'photoflow.vectors.';

const shardCacheKey = (entry: ShardEntry) => `${SHARD_CACHE}${entry.month}.${entry.part ?? 1}`;

export const fetchCatalog = async (signal?: AbortSignal): Promise<Catalog> => {
    const manifest = await readJson<Manifest>(keys.CATALOG_MANIFEST, signal);

    if (!manifest) {
        // A bucket with no manifest yet is a valid empty library, not an error —
        // it is what every new install looks like until the first run finishes.
        return { manifest: emptyManifest(), items: [] };
    }

    const shards = await Promise.all(
        manifest.shards.map(entry => loadShard(entry, signal))
    );

    return { manifest, items: shards.flat() };
};

const loadShard = async (entry: ShardEntry, signal?: AbortSignal): Promise<Item[]> => {
    const cached = await get<CachedShard>(shardCacheKey(entry));
    if (cached?.updatedAt === entry.updatedAt) {
        return cached.items;
    }

    const shard = await readJson<{ items: Item[] }>(keys.shard(entry.month, entry.part), signal);
    const items = shard?.items ?? [];

    await set(shardCacheKey(entry), { updatedAt: entry.updatedAt, items } satisfies CachedShard);

    return items;
};

/** Every month's search vectors, downloading only the months that changed. */
export const fetchVectors = async (manifest: Manifest): Promise<ArrayBuffer[]> => {
    const months = await Promise.all(
        manifest.embeddings.months.map(month => loadMonthVectors(month, monthUpdatedAt(manifest, month)))
    );

    return months.filter((data): data is ArrayBuffer => !!data);
};

// The manifest does not date the vectors themselves, but giving a photo a vector is
// recorded on the photo, which rewrites its shard. So a month whose shards have not
// changed has no new vectors either.
const monthUpdatedAt = (manifest: Manifest, month: string) =>
    manifest.shards
        .filter(entry => entry.month === month)
        .map(entry => entry.updatedAt)
        .sort()
        .pop();

const loadMonthVectors = async (month: string, updatedAt?: string): Promise<ArrayBuffer | null> => {
    const cacheKey = `${VECTOR_CACHE}${month}`;
    const cached = await get<CachedVectors>(cacheKey);
    if (cached && cached.updatedAt === updatedAt) {
        return cached.data;
    }

    let data: ArrayBuffer | null;
    try {
        data = await readBinary(keys.embeddings(month));
    } catch (error) {
        // With no connection, search missing the newest photos beats no search. A
        // refused key is different: it has to be reported, not papered over.
        if (cached && !(error instanceof AccessRejected)) {
            return cached.data;
        }
        throw error;
    }

    if (data && updatedAt) {
        // Failing to keep a copy, for want of space say, only costs a download later.
        await set(cacheKey, { updatedAt, data } satisfies CachedVectors).catch(() => undefined);
    }

    return data;
};

// Cached months belong to one bucket. Pointing the app at a different bucket — or
// disconnecting entirely — has to drop them, or the gallery would go on showing a
// library that is no longer the one being read, and in the disconnect case one that
// the next person at this browser should not see.
export const clearCachedCatalog = async () => {
    const cached = await idbKeys();

    await Promise.all(
        cached
            .filter(key => [SHARD_CACHE, VECTOR_CACHE].some(prefix => String(key).startsWith(prefix)))
            .map(key => del(key))
    );
};

const emptyManifest = (): Manifest => ({
    manifestVersion: 1,
    generatedAt: new Date(0).toISOString(),
    shards: [],
    embeddings: { dim: 512, dtype: 'int8', modelRepo: '', months: [] },
    counts: { items: 0, files: 0 }
});
