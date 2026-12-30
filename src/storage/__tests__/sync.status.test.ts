import { describe, expect, it } from 'vitest';
import { SyncSource, syncStatus } from '../sync.status';

const now = new Date('2026-06-20T12:00:00Z').getTime();
const openedAt = now - 60_000;
const daysAgo = (days: number) => new Date(now - days * 24 * 60 * 60 * 1000).toISOString();

const cached: SyncSource = { fetchStatus: 'idle', isError: false, dataUpdatedAt: openedAt - 1 };
const fresh: SyncSource = { fetchStatus: 'idle', isError: false, dataUpdatedAt: openedAt + 1 };

const statusOf = (sources: SyncSource[], processedDaysAgo = 0, isOnline = true) =>
    syncStatus({ sources, isOnline, openedAt, lastProcessedAt: daysAgo(processedDaysAgo), now });

describe('sync status', () => {
    it('says syncing, not stale, while an old cached copy is being refreshed', () => {
        expect(statusOf([{ ...cached, fetchStatus: 'fetching' }, cached], 10)).toEqual({ kind: 'syncing' });
    });

    it('keeps syncing until every source has arrived', () => {
        expect(statusOf([fresh, { ...cached, fetchStatus: 'fetching' }], 10)).toEqual({ kind: 'syncing' });
    });

    it('warns only once the refreshed copy is still more than three days old', () => {
        expect(statusOf([fresh, fresh], 10)).toEqual({ kind: 'stale', days: 10 });
        expect(statusOf([fresh, fresh], 3)).toEqual({ kind: 'current' });
    });

    it('keeps its answer through later refreshes in the same session', () => {
        expect(statusOf([{ ...fresh, fetchStatus: 'fetching' }, fresh])).toEqual({ kind: 'current' });
        expect(statusOf([{ ...fresh, fetchStatus: 'fetching' }, fresh], 10)).toEqual({ kind: 'stale', days: 10 });
    });

    it('goes offline when a refresh fails, whatever the age of the cached copy', () => {
        expect(statusOf([{ ...cached, isError: true }, fresh], 10)).toEqual({ kind: 'offline' });
    });

    it('says syncing again while a failed refresh is retried', () => {
        expect(statusOf([{ ...cached, isError: true, fetchStatus: 'fetching' }, fresh])).toEqual({ kind: 'syncing' });
    });

    it('goes offline at once when there is no connection, without waiting for retries', () => {
        expect(statusOf([{ ...cached, fetchStatus: 'fetching' }, cached], 10, false)).toEqual({ kind: 'offline' });
        expect(statusOf([{ ...cached, fetchStatus: 'paused' }, cached], 10)).toEqual({ kind: 'offline' });
    });

    it('does not warn about a library that has never been processed', () => {
        expect(syncStatus({ sources: [fresh, fresh], isOnline: true, openedAt, now })).toEqual({ kind: 'current' });
    });
});
