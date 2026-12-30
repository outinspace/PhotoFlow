import { useEffect, useState } from 'react';

// True once nobody has touched, moved the mouse or typed for the given time. Always
// false while disabled.
export const useIsIdle = (enabled: boolean, delayMs: number) => {
    const [isIdle, setIsIdle] = useState(false);

    useEffect(() => {
        if (!enabled) return;

        let timeoutId: number;

        const handleActivity = () => {
            setIsIdle(false);
            clearTimeout(timeoutId);
            timeoutId = window.setTimeout(() => setIsIdle(true), delayMs);
        };

        handleActivity();

        // Captured on the window, ahead of the key bindings, which stop the keys they handle.
        const events = ['pointermove', 'pointerdown', 'keydown'];
        events.forEach(event => window.addEventListener(event, handleActivity, { capture: true }));

        return () => {
            clearTimeout(timeoutId);
            events.forEach(event => window.removeEventListener(event, handleActivity, { capture: true }));
            setIsIdle(false);
        };
    }, [enabled, delayMs]);

    return isIdle;
};
