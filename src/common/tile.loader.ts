import { mediaUrl } from '../storage/bucket';

// Every thumbnail the gallery renders is admitted through here rather than being
// handed straight to the browser.
//
// A bucket endpoint speaks HTTP/1.1, where browsers allow about six connections per
// hostname. Given hundreds of tiles at once the browser accepts all of them, queues
// them internally in the order they were requested, and will neither reorder that
// queue nor drop anything from it. Scrolling past a few screens therefore leaves
// the tiles actually on screen waiting behind hundreds already scrolled past.
//
// So requests wait here instead, where a tile that scrolls away before it started
// is simply removed. That is also why nothing here tries to cancel a request that
// has already begun: an <img> cannot reliably be aborted — WebKit ignores clearing
// src — and the fix is to not start it in the first place.

// Two hostnames serve the bucket, at roughly six connections each.
//
// ponytail: one number for every setup. A bucket with no second hostname gets six
// lanes rather than twelve, so half of these queue inside the browser where they
// can no longer be taken back — six stuck requests against the hundreds this
// exists to prevent. Make it depend on the connection if that ever shows up.
const MAX_IN_FLIGHT = 12;

// Left for reading ahead, once nothing on screen is waiting. Half the lanes, so a
// tile that appears while all of these are busy still finds one free at once.
const MAX_PREFETCHING = 6;

// How long one read-ahead may hold its lane. A tile is a few kilobytes, so one that
// takes this long has stalled, and it would otherwise keep a lane from the screen.
const PREFETCH_TIMEOUT_MS = 15_000;

// How many items either side of the viewport are prefetched. A ceiling rather than
// the whole library, so a slow scroll through a large one does not download all of it.
export const PREFETCH_AHEAD_ITEMS = 1000;
const PREFETCH_BEHIND_ITEMS = 250;

// Ahead is where the gallery is usually going, so it gets most of the turns.
const AHEAD_PER_BEHIND = 3;

// Above this the grid is moving faster than anyone can look at it, so nothing new
// starts until it slows or stops.
const FAST_SCROLL_PIXELS_PER_MS = 2;

// How long after the last scroll event the grid counts as stopped. A flick that
// ends abruptly reports its final velocity while still fast, so without this the
// queue would stay shut for good.
const SETTLE_MS = 120;

interface Job {
    start: () => void;
    onScreen: () => boolean;
    source: string | undefined;
    started: boolean;
    done: boolean;
}

const waiting: Job[] = [];
let inFlight = 0;

let scrollingFast = false;
let settleTimer: ReturnType<typeof setTimeout> | undefined;

let prefetchSources: string[] = [];
let prefetchNext = 0;
const prefetching = new Set<string>();
const prefetched = new Set<string>();

/**
 * Asks for a slot to load one thumbnail.
 *
 * `start` is called when the network has room, which may be immediately or never.
 * The returned function both cancels — before `start` has run — and releases the
 * slot afterwards, so a caller can hand it to an unmount and to the image's own
 * load and error handlers without tracking which came first.
 *
 * The grid asks for the rows just off screen too, so they are ready when scrolled
 * to. `onScreen` lets a tile the user can already see go ahead of those: after a
 * fling downwards, the rows left just above the screen were asked for first.
 *
 * `source` lets a tile already being read ahead wait for that download rather than
 * start a second one for the same picture.
 */
// ponytail: a slot is held until the caller gives it back, and an image that never
// fires load or error holds one until the browser's own network timeout. Twelve of
// those would stall the gallery. Add a timeout here if that is ever seen.
export const loadTile = (
    start: () => void,
    onScreen: () => boolean = () => true,
    source?: string
): (() => void) => {
    const job: Job = { start, onScreen, source, started: false, done: false };
    waiting.push(job);
    pump();

    return () => finish(job);
};

const finish = (job: Job) => {
    if (job.done) {
        return;
    }
    job.done = true;

    if (job.started) {
        inFlight--;
    } else {
        const at = waiting.indexOf(job);
        if (at >= 0) {
            waiting.splice(at, 1);
        }
    }

    pump();
};

/**
 * Which items to read ahead, nearest first, given the first one on screen.
 *
 * Mostly the ones after it, with some from before mixed in: jumping into the middle
 * of the library and scrolling back up would otherwise find nothing ready.
 */
export const prefetchOrder = (firstVisibleIndex: number, itemCount: number): number[] => {
    const order: number[] = [];
    const end = Math.min(itemCount, firstVisibleIndex + PREFETCH_AHEAD_ITEMS);
    const start = Math.max(0, firstVisibleIndex - PREFETCH_BEHIND_ITEMS);

    let ahead = firstVisibleIndex;
    let behind = firstVisibleIndex - 1;
    while (ahead < end || behind >= start) {
        for (let turn = 0; turn < AHEAD_PER_BEHIND && ahead < end; turn++) {
            order.push(ahead++);
        }
        if (behind >= start) {
            order.push(behind--);
        }
    }

    return order;
};

/**
 * The items to read ahead, in the order they should be fetched.
 *
 * Passing an empty list turns reading ahead off. What is already on its way is left
 * to finish.
 */
export const setTilesToPrefetch = (sources: string[]) => {
    prefetchSources = sources;
    prefetchNext = 0;
    pump();
};

/**
 * How fast the grid is scrolling, in pixels per millisecond.
 *
 * Called from the grid's own scroll handler. A slow scroll means the user is
 * looking and tiles load as they appear; a fast one holds them back, because most
 * will have gone by before they arrive.
 */
export const reportGridScroll = (pixelsPerMs: number) => {
    clearTimeout(settleTimer);
    settleTimer = setTimeout(settle, SETTLE_MS);

    if (pixelsPerMs <= FAST_SCROLL_PIXELS_PER_MS) {
        settle();
        return;
    }

    scrollingFast = true;
};

const settle = () => {
    if (!scrollingFast) {
        return;
    }

    scrollingFast = false;
    pump();
};

const pump = () => {
    // Read-ahead counts against the same lanes. Starting more than there are would
    // only queue the rest inside the browser, where they cannot be taken back.
    while (!scrollingFast && inFlight + prefetching.size < MAX_IN_FLIGHT) {
        const next = nextWaiting();
        if (next < 0) {
            break;
        }
        const [job] = waiting.splice(next, 1);
        job.started = true;
        inFlight++;
        if (job.source) {
            // The grid is fetching it, so reading ahead has no need to.
            prefetched.add(job.source);
        }

        try {
            job.start();
        } catch {
            // Nothing here should throw, but a slot never given back would wedge
            // the queue and leave the gallery blank rather than merely slow.
            job.done = true;
            inFlight--;
        }
    }

    // Reading ahead only once the screen itself is settled and served.
    if (scrollingFast || waiting.length > 0 || inFlight > 0) {
        return;
    }

    while (prefetching.size < MAX_PREFETCHING) {
        const source = nextToPrefetch();
        if (!source) {
            return;
        }
        prefetch(source);
    }
};

// One on screen if there is one, otherwise whichever was asked for first.
const nextWaiting = (): number => {
    const ready = (job: Job) => job.source === undefined || !prefetching.has(job.source);

    const onScreen = waiting.findIndex(job => ready(job) && job.onScreen());
    return onScreen >= 0 ? onScreen : waiting.findIndex(ready);
};

const nextToPrefetch = (): string | null => {
    while (prefetchNext < prefetchSources.length) {
        const source = prefetchSources[prefetchNext++];
        if (source && !prefetched.has(source)) {
            return source;
        }
    }

    return null;
};

// Never cancelled to make way for a tile on screen. These are small enough to be
// over in a moment, while cancelling one over HTTP/1.1 closes its connection, and
// the tile it was cancelled for then waits for a new one to be opened.
const prefetch = (source: string) => {
    prefetched.add(source);
    prefetching.add(source);

    const request = new AbortController();
    const timeout = setTimeout(() => request.abort(), PREFETCH_TIMEOUT_MS);

    mediaUrl(source)
        // Low priority so the browser puts anything the page is actually showing
        // first. Ignored where unsupported, which costs nothing.
        .then(url => fetch(url, { signal: request.signal, priority: 'low' } as RequestInit))
        // The body is read and dropped. The point is the service worker's copy,
        // made as it passed through; leaving it unread holds the connection open.
        .then(res => res.arrayBuffer())
        .catch(() => {
            // One that stalled may do better later, so let the next list have it.
            // Anything else failed for a reason that will not change, and the tile
            // will fetch it for itself when it is reached.
            if (request.signal.aborted) {
                prefetched.delete(source);
            }
        })
        .finally(() => {
            clearTimeout(timeout);
            prefetching.delete(source);
            pump();
        });
};
