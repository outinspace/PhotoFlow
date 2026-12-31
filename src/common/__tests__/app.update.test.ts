import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const setUp = async (controller: object | null) => {
    // The module remembers that an update is ready, so each test needs its own.
    vi.resetModules();

    const update = vi.fn(async () => undefined);
    const serviceWorker = Object.assign(new EventTarget(), {
        controller,
        getRegistration: async () => ({ update })
    });
    const page = Object.assign(new EventTarget(), { visibilityState: 'visible' });
    vi.stubGlobal('navigator', { serviceWorker });
    vi.stubGlobal('document', page);

    const module = await import('../app.update');
    module.watchForUpdates();

    return {
        ...module,
        update,
        takeOver: () => serviceWorker.dispatchEvent(new Event('controllerchange')),
        show: (visibilityState: string) => {
            page.visibilityState = visibilityState;
            page.dispatchEvent(new Event('visibilitychange'));
        }
    };
};

describe('noticing a new version', () => {
    beforeEach(() => { vi.useFakeTimers(); });
    afterEach(() => {
        vi.useRealTimers();
        vi.unstubAllGlobals();
    });

    it('says so once a new version takes over', async () => {
        const app = await setUp({});
        const listener = vi.fn();
        app.subscribeToUpdate(listener);
        expect(app.isUpdateReady()).toBe(false);

        app.takeOver();
        expect(app.isUpdateReady()).toBe(true);
        expect(listener).toHaveBeenCalledOnce();
    });

    it('does not take the first install for an update, but does the one after', async () => {
        const app = await setUp(null);

        app.takeOver();
        expect(app.isUpdateReady()).toBe(false);

        app.takeOver();
        expect(app.isUpdateReady()).toBe(true);
    });

    it('checks on coming back to the app, and every hour it stays open', async () => {
        const app = await setUp({});

        app.show('hidden');
        await vi.advanceTimersByTimeAsync(0);
        expect(app.update).not.toHaveBeenCalled();

        app.show('visible');
        await vi.advanceTimersByTimeAsync(0);
        expect(app.update).toHaveBeenCalledTimes(1);

        await vi.advanceTimersByTimeAsync(60 * 60 * 1000);
        expect(app.update).toHaveBeenCalledTimes(2);
    });

    it('does nothing where service workers are unavailable', async () => {
        vi.resetModules();
        vi.stubGlobal('navigator', {});
        const { watchForUpdates } = await import('../app.update');
        expect(watchForUpdates).not.toThrow();
    });
});
