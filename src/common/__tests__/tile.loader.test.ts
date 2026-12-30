import { afterEach, describe, expect, it, vi } from 'vitest';
import { loadTile, prefetchOrder, reportGridScroll, setTilesToPrefetch } from '../tile.loader';

// What the loader exists to prevent: a browser handed more thumbnails than it can
// carry accepts every one of them, and will not afterwards reorder or drop any. The
// tiles on screen then arrive behind hundreds already scrolled past, and no amount
// of cancelling on the page can take them back.
//
// Every property below is invisible when it breaks — the gallery still works, only
// slowly — so none of it is safe to leave unchecked.

const tick = () => new Promise(resolve => setTimeout(resolve, 0));

afterEach(async () => {
    vi.useRealTimers();

    // The loader is one queue for the whole app, so anything this case left in it
    // would change what the next one sees. Draining it uses the same calls the
    // gallery does: an empty list, and one tile appearing to reclaim the rest.
    setTilesToPrefetch([]);
    loadTile(() => undefined)();
    await tick();

    reportGridScroll(0);
    vi.unstubAllGlobals();
});

describe('admitting thumbnails a few at a time', () => {
    it('starts no more at once than the connections can carry', () => {
        const started: number[] = [];
        const release = Array.from({ length: 20 }, (_, index) =>
            loadTile(() => started.push(index))
        );

        expect(started).toHaveLength(12);

        release.forEach(free => free());
    });

    it('starts a waiting tile as soon as one finishes', () => {
        const started: number[] = [];
        const release = Array.from({ length: 13 }, (_, index) =>
            loadTile(() => started.push(index))
        );

        expect(started).not.toContain(12);

        release[0]();
        expect(started).toContain(12);

        release.forEach(free => free());
    });

    it('drops a tile that scrolled away before its turn came', () => {
        // The whole point. These were requested and never started, so they are
        // still the page's to take back — which is what an <img> already dispatched
        // is not.
        const started: number[] = [];
        const release = Array.from({ length: 20 }, (_, index) =>
            loadTile(() => started.push(index))
        );

        for (let index = 12; index < 20; index++) {
            release[index]();
        }

        // Freeing a connection must not now spend it on a tile nobody is looking at.
        release[0]();
        expect(started).toHaveLength(12);

        release.forEach(free => free());
    });

    it('serves a tile on screen before the overscan asked for ahead of it', () => {
        // After a fling downwards, the rows left just above the screen were asked for
        // first. The ones the user is looking at must not wait behind them.
        const started: string[] = [];
        const busy = Array.from({ length: 12 }, () => loadTile(() => undefined));
        const above = loadTile(() => started.push('above'), () => false);
        const onScreen = loadTile(() => started.push('on screen'), () => true);

        busy[0]();
        expect(started).toEqual(['on screen']);

        busy[1]();
        expect(started).toEqual(['on screen', 'above']);

        [...busy, above, onScreen].forEach(free => free());
    });

    it('takes one call to cancel or to release, in either order', () => {
        // A tile hands the same function to its unmount and to the image's load
        // handler without knowing which will run first.
        const release = loadTile(() => undefined);

        release();
        release();

        const started: number[] = [];
        const second = Array.from({ length: 12 }, (_, index) => loadTile(() => started.push(index)));
        expect(started).toHaveLength(12);

        second.forEach(free => free());
    });
});

describe('holding back while the grid is moving', () => {
    it('waits out a flick, then loads once the grid stops', () => {
        vi.useFakeTimers();

        reportGridScroll(30);

        const started: string[] = [];
        const release = loadTile(() => started.push('tile'));
        expect(started).toEqual([]);

        // No further scroll events arrive, which is how a flick that ends abruptly
        // looks: its last reported velocity is still fast.
        vi.advanceTimersByTime(200);
        expect(started).toEqual(['tile']);

        release();
    });

    it('loads straight away while the grid is browsed slowly', () => {
        // Scrolling slowly means the user is looking at what goes past, so holding
        // tiles back would be the wrong thing to do.
        reportGridScroll(0.4);

        const started: string[] = [];
        const release = loadTile(() => started.push('tile'));

        expect(started).toEqual(['tile']);
        release();
    });
});

describe('reading ahead', () => {
    const config = {
        endpoint: 'https://s3.us-west-004.backblazeb2.com',
        bucket: 'my-photos',
        accessKeyId: 'AKIAIOSFODNN7EXAMPLE',
        secretAccessKey: 'wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY',
        region: 'us-west-004'
    };

    const installStorage = () => vi.stubGlobal('localStorage', {
        getItem: (key: string) => (key === 'photoflow.storage' ? JSON.stringify(config) : null),
        setItem: () => undefined,
        removeItem: () => undefined
    });

    /**
     * Records what was asked for and leaves each request outstanding until the case
     * answers it, or until it is aborted the way the real thing would be.
     */
    const installFetch = () => {
        const asked: string[] = [];
        const aborted: string[] = [];
        const answers = new Map<string, () => void>();
        const name = (url: string) => new URL(url).pathname.split('/').pop()!;

        vi.stubGlobal('fetch', (url: string, init: RequestInit) => new Promise((resolve, reject) => {
            if (caseOver) {
                resolve(new Response(''));
                return;
            }
            asked.push(name(url));
            answers.set(name(url), () => resolve(new Response('')));
            init.signal?.addEventListener('abort', () => {
                aborted.push(name(url));
                reject(new DOMException('Aborted', 'AbortError'));
            });
        }));

        const answer = (key: string) => {
            answers.get(key)!();
            answers.delete(key);
        };

        caseOver = false;
        finishAll = () => {
            caseOver = true;
            answers.forEach(finish => finish());
        };

        return { asked, aborted, answer };
    };

    let caseOver = false;
    let finishAll = () => {};

    // Whatever a case leaves outstanding would hold a lane in the next one, and so
    // would one still being signed, so this waits until every lane is seen to be free.
    afterEach(async () => {
        vi.useRealTimers();
        setTilesToPrefetch([]);
        finishAll();

        await vi.waitFor(() => {
            let started = 0;
            const release = Array.from({ length: 12 }, () => loadTile(() => started++));
            release.forEach(free => free());
            expect(started).toBe(12);
        });
    });

    // Named per case, because a picture read ahead once is not read again.
    const sourcesFor = (label: string, count: number) =>
        Array.from({ length: count }, (_, index) => `tile-image/${label}-${index}.jpeg`);

    it('starts only once nothing on screen is waiting', async () => {
        installStorage();
        const { asked } = installFetch();
        const signed: string[] = [];
        const stubbed = fetch;
        vi.stubGlobal('fetch', (url: string, init: RequestInit) => {
            signed.push(url);
            return stubbed(url, init);
        });

        const release = loadTile(() => undefined);
        setTilesToPrefetch(sourcesFor('idle', 8));

        await tick();
        expect(asked).toEqual([]);

        // The screen is served, so the spare connections may go to reading ahead.
        release();
        await vi.waitFor(() => expect(asked).toHaveLength(6));

        // Taken from the front of the list. Which is signed first is a race and does
        // not matter; that the seventh and eighth wait for a free slot does.
        expect([...asked].sort()).toEqual([0, 1, 2, 3, 4, 5].map(index => `idle-${index}.jpeg`));

        // Signed, because the bucket is private even for a picture nobody asked for.
        expect(signed[0]).toContain('X-Amz-Signature=');
    });

    it('lets a tile on screen start without cancelling what is under way', async () => {
        installStorage();
        const { asked, aborted } = installFetch();

        setTilesToPrefetch(sourcesFor('kept', 8));
        await vi.waitFor(() => expect(asked).toHaveLength(6));

        const started: string[] = [];
        const release = loadTile(() => started.push('tile'));

        expect(started).toEqual(['tile']);
        await tick();
        expect(aborted).toEqual([]);

        release();
    });

    it('shares the connections, and gives each one it frees to the screen', async () => {
        installStorage();
        const { asked, answer } = installFetch();

        setTilesToPrefetch(sourcesFor('shared', 8));
        await vi.waitFor(() => expect(asked).toHaveLength(6));

        const started: number[] = [];
        const release = Array.from({ length: 10 }, (_, index) => loadTile(() => started.push(index)));
        expect(started).toHaveLength(6);

        // The freed lane goes to a tile, not to the next picture to read ahead.
        answer('shared-0.jpeg');
        await vi.waitFor(() => expect(started).toHaveLength(7));
        expect(asked).toHaveLength(6);

        release.forEach(free => free());
    });

    it('waits for a picture already being read ahead rather than asking twice', async () => {
        installStorage();
        const { asked, answer } = installFetch();

        const sources = sourcesFor('twice', 6);
        setTilesToPrefetch(sources);
        await vi.waitFor(() => expect(asked).toHaveLength(6));

        const started: string[] = [];
        const held = loadTile(() => started.push('held'), () => true, sources[0]);
        const other = loadTile(() => started.push('other'), () => false, 'tile-image/elsewhere.jpeg');

        // The one being fetched does not block the queue behind it.
        expect(started).toEqual(['other']);

        answer('twice-0.jpeg');
        await vi.waitFor(() => expect(started).toEqual(['other', 'held']));

        held();
        other();
    });

    it('skips what the grid has already loaded for itself', async () => {
        installStorage();
        const { asked } = installFetch();

        const sources = sourcesFor('shown', 3);
        loadTile(() => undefined, () => true, sources[0])();

        setTilesToPrefetch(sources);
        await vi.waitFor(() => expect(asked).toHaveLength(2));
        await tick();
        expect([...asked].sort()).toEqual(['shown-1.jpeg', 'shown-2.jpeg']);
    });

    it('takes back the lane of a read-ahead that stalls', async () => {
        vi.useFakeTimers();
        installStorage();
        const { asked, aborted } = installFetch();

        setTilesToPrefetch(sourcesFor('stalled', 6));
        // Signing is real crypto and finishes outside the faked clock.
        await vi.waitFor(() => expect(asked).toHaveLength(6));

        await vi.advanceTimersByTimeAsync(15_000);
        expect(aborted).toHaveLength(6);
    });
});

describe('what to read ahead', () => {
    it('favours what comes next, and mixes in what came before', () => {
        expect(prefetchOrder(100, 10_000).slice(0, 8)).toEqual([100, 101, 102, 99, 103, 104, 105, 98]);
    });

    it('stays inside the library and covers it once', () => {
        const order = prefetchOrder(2, 6);
        expect([...order].sort((a, b) => a - b)).toEqual([0, 1, 2, 3, 4, 5]);
        expect(prefetchOrder(0, 0)).toEqual([]);
    });

    it('is bounded in both directions', () => {
        const order = prefetchOrder(5000, 100_000);
        expect(Math.max(...order)).toBe(5999);
        expect(Math.min(...order)).toBe(4750);
        expect(order).toHaveLength(1250);
    });
});
