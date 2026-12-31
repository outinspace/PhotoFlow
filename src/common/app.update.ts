// Notices when a new version has been installed, so the app can offer to reload into it.
//
// The new service worker takes over by itself as soon as it has downloaded, but a page
// that is already open goes on running the old code until it is loaded again.

const CHECK_INTERVAL_MS = 60 * 60 * 1000;

let updateReady = false;
const listeners = new Set<() => void>();

export const isUpdateReady = () => updateReady;

export const subscribeToUpdate = (listener: () => void) => {
    listeners.add(listener);
    return () => { listeners.delete(listener); };
};

export const watchForUpdates = () => {
    if (!('serviceWorker' in navigator)) return;

    // On a first visit nothing is in charge yet, and the worker taking over is this
    // same version being installed rather than a newer one.
    let hadController = !!navigator.serviceWorker.controller;

    navigator.serviceWorker.addEventListener('controllerchange', () => {
        if (hadController) {
            updateReady = true;
            listeners.forEach(listener => listener());
        }
        hadController = true;
    });

    // A browser only looks for a new version when a page loads. An installed app is mostly
    // brought back rather than loaded, and a desktop tab can stay open for days.
    const check = () => {
        navigator.serviceWorker.getRegistration()
            .then(registration => registration?.update())
            // No connection. The next check will do.
            .catch(() => undefined);
    };

    document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible') check();
    });
    setInterval(check, CHECK_INTERVAL_MS);
};
