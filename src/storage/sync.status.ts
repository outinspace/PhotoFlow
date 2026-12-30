import { differenceInCalendarDays } from 'date-fns';

// The library is restored from this device's own cache before anything is fetched,
// so what is on screen at launch is as old as the last visit. Judging its age before
// the refresh has finished would warn about a problem that is about to disappear.

export type SyncStatus =
    | { kind: 'current' }
    | { kind: 'syncing' }
    | { kind: 'offline' }
    | { kind: 'stale'; days: number };

/** The parts of a query result this depends on. */
export interface SyncSource {
    fetchStatus: 'fetching' | 'paused' | 'idle';
    isError: boolean;
    dataUpdatedAt: number;
}

interface SyncInputs {
    sources: SyncSource[];
    isOnline: boolean;
    // When this page was loaded. Data older than this came from the cache.
    openedAt: number;
    lastProcessedAt?: string;
    now: number;
}

const MAX_DAYS_WITHOUT_PROCESSING = 3;

export const syncStatus = ({ sources, isOnline, openedAt, lastProcessedAt, now }: SyncInputs): SyncStatus => {
    if (!isOnline || sources.some(source => source.fetchStatus === 'paused')) {
        return { kind: 'offline' };
    }

    // Only the first refresh after opening, or a retry of one that failed. Moving
    // between pages also refetches, and hiding a warning each time would shift the page.
    const isSyncing = sources.some(source =>
        source.fetchStatus === 'fetching' && (source.isError || source.dataUpdatedAt < openedAt)
    );
    if (isSyncing) {
        return { kind: 'syncing' };
    }

    if (sources.some(source => source.isError)) {
        return { kind: 'offline' };
    }

    const days = lastProcessedAt ? differenceInCalendarDays(now, new Date(lastProcessedAt)) : 0;
    return days > MAX_DAYS_WITHOUT_PROCESSING ? { kind: 'stale', days } : { kind: 'current' };
};
