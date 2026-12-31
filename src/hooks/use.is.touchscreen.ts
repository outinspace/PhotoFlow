import { useSyncExternalStore } from 'react';

// Goes by what is doing the pointing rather than by screen size, so a tablet counts and a
// small window on a computer does not. A touchscreen laptop goes by its trackpad.
const query = window.matchMedia('(pointer: coarse)');

// It can change while the app is open, when a tablet is docked to a trackpad.
const subscribe = (onChange: () => void) => {
    query.addEventListener('change', onChange);
    return () => query.removeEventListener('change', onChange);
};

export const useIsTouchscreen = () => useSyncExternalStore(subscribe, () => query.matches);
