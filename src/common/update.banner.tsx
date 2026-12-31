import { useSyncExternalStore } from 'react';
import { isUpdateReady, subscribeToUpdate } from './app.update';

export const UpdateBanner = () => {
    const ready = useSyncExternalStore(subscribeToUpdate, isUpdateReady);

    if (!ready) {
        return null;
    }

    return (
        <div role='status' className='flex-none flex items-center justify-center gap-3 border-b border-sky-200 bg-sky-50 px-4 py-2 text-sm text-sky-900'>
            A new version of PhotoFlow is ready.
            <button
                type='button'
                onClick={() => window.location.reload()}
                className='flex-none cursor-pointer rounded-full bg-sky-700 px-4 py-2 font-medium text-white hover:bg-sky-800 active:bg-sky-800'
            >
                Reload
            </button>
        </div>
    );
};
