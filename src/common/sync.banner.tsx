import { useEffect, useSyncExternalStore } from 'react';
import { QueryClient, useIsRestoring, useQueryClient } from '@tanstack/react-query';
import { useRouter } from '@tanstack/react-router';
import { useCatalog } from '../api/useItems';
import { useMutationState } from '../api/useMutationState';
import { AccessRejected } from '../storage/bucket';
import { isConfigured } from '../storage/config';
import { useHeartbeat } from '../storage/heartbeat';
import { syncStatus } from '../storage/sync.status';

const OPENED_AT = Date.now();

const subscribeToConnection = (listener: () => void) => {
    window.addEventListener('online', listener);
    window.addEventListener('offline', listener);
    return () => {
        window.removeEventListener('online', listener);
        window.removeEventListener('offline', listener);
    };
};

// Asks the cache rather than the hooks' results, which are only as recent as the last
// render: with no connection nothing re-renders the banner when a refresh fails.
const retryFailed = (queryClient: QueryClient) =>
    queryClient.refetchQueries(
        { type: 'active', predicate: query => query.state.status === 'error' },
        { cancelRefetch: false }
    );

const BASE_CLASS = 'flex-none text-sm text-center px-4 py-2 border-b';

// With no server there is nothing to alert on a worker that quietly stopped, so
// the app itself says so once the last recorded run is more than three days old.
export const SyncBanner = () => {
    const router = useRouter();
    const queryClient = useQueryClient();
    const catalog = useCatalog();
    const mutations = useMutationState();
    const heartbeat = useHeartbeat();
    const isRestoring = useIsRestoring();
    const isOnline = useSyncExternalStore(subscribeToConnection, () => navigator.onLine);

    // React Query assumes it starts online, so an app launched with no connection
    // sees no change when one arrives and would never try again by itself.
    useEffect(() => {
        const retry = () => retryFailed(queryClient);
        window.addEventListener('online', retry);
        return () => window.removeEventListener('online', retry);
    }, [queryClient]);

    if (isRestoring || !isConfigured()) {
        return null;
    }

    // Everything the gallery loads at launch, so a warning never appears while the
    // loading bar is still running.
    const sources = [catalog, mutations, heartbeat];
    const status = syncStatus({
        sources,
        isOnline,
        openedAt: OPENED_AT,
        lastProcessedAt: heartbeat.data?.finishedAt,
        now: Date.now()
    });

    if (status.kind === 'offline') {
        // A refused key fails every time, so retrying is no help and calling it a
        // connection problem would send someone looking in the wrong place.
        const isRefused = isOnline && sources.some(source => source.error instanceof AccessRejected);

        return (
            <div
                role='status'
                className={`${BASE_CLASS} bg-slate-200 text-slate-700 border-slate-300 cursor-pointer`}
                onClick={isRefused ? () => router.navigate({ to: '/storage-settings' }) : () => retryFailed(queryClient)}
            >
                {isRefused
                    ? 'Your storage refused access. Tap to check settings.'
                    : `Offline mode. ${catalog.data ? 'Showing your last synced photos.' : 'Connect to load your photos.'}`}
            </div>
        );
    }

    if (status.kind === 'stale') {
        return (
            <div
                role='status'
                className={`${BASE_CLASS} bg-amber-100 text-amber-900 border-amber-200 cursor-pointer`}
                onClick={() => router.navigate({ to: '/storage-settings' })}
            >
                New photos have not been processed in {status.days} days.
            </div>
        );
    }

    // Nothing while syncing: the loading bar at the top of the page already shows it.
    return null;
};
