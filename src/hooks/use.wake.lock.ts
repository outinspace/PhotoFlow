import { useEffect } from 'react';

// Keeps the screen on while enabled. A browser that can't, or won't on low battery,
// leaves the screen to sleep as usual.
export const useWakeLock = (enabled: boolean) => {
    useEffect(() => {
        if (!enabled || !('wakeLock' in navigator)) return;

        let isActive = true;
        let lock: WakeLockSentinel | null = null;

        const acquire = async () => {
            if (document.visibilityState !== 'visible') return;

            try {
                const acquired = await navigator.wakeLock.request('screen');
                if (isActive) {
                    lock = acquired;
                } else {
                    acquired.release();
                }
            } catch {
                // Refused
            }
        };

        acquire();

        // The browser drops the lock whenever the page is hidden and does not give it back.
        document.addEventListener('visibilitychange', acquire);

        return () => {
            isActive = false;
            document.removeEventListener('visibilitychange', acquire);
            lock?.release();
        };
    }, [enabled]);
};
