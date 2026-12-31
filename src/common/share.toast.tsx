import toast from 'react-hot-toast';
import { Xmark } from 'iconoir-react';
import { Item } from '../types';
import { pluralize } from './format.helpers';
import { downloadForSharing } from './share.helpers';

interface Options {
    loading: string;
    ready: string;
    failed: string;
    prepare: (signal: AbortSignal, onProgress: (fraction: number) => void) => Promise<ShareData>;
}

// Only one share is prepared at a time, so that a second tap, or a change of mind, cannot
// bring up a share sheet for something chosen earlier.
let controller: AbortController | null = null;
let toastId: string | undefined;

/**
 * Shows a loading toast while something is fetched, then opens the share sheet with it.
 *
 * iOS only opens the sheet within a few seconds of a tap. After a longer wait it refuses, and
 * the toast offers a button instead, since only a new tap will do.
 */
export const shareWithToast = async ({ loading, ready, failed, prepare }: Options) => {
    controller?.abort();
    // Dismissing without an id would clear every toast, uploads included.
    if (toastId) toast.dismiss(toastId);

    const { signal } = controller = new AbortController();
    const cancel = controller;
    const id = toastId = toast.loading(loading);

    let shownPercent = 0;
    const onProgress = (fraction: number) => {
        const percent = Math.floor(fraction * 100);
        if (signal.aborted || percent === shownPercent) return;
        shownPercent = percent;
        toast.loading(`${loading} ${percent}%`, { id });
    };

    try {
        const data = await prepare(signal, onProgress);
        if (signal.aborted) return;

        toast.dismiss(id);
        await openShareSheet(data, ready);
    } catch {
        if (signal.aborted) return;
        // One failure is enough to stop, so any other downloads need not run on.
        cancel.abort();
        toast.dismiss(id);
        toast.error(failed);
    }
};

let sheetIsOpen = false;

/**
 * Whether a touch is only the one closing the share sheet. iOS passes a tap outside the sheet
 * on to the page as a touch, though not as a click.
 *
 * Asking uses it up, so a sheet that never reports back costs one touch rather than all of them.
 */
export const isClosingShareSheet = () => {
    const wasOpen = sheetIsOpen;
    sheetIsOpen = false;
    return wasOpen;
};

const openShareSheet = async (data: ShareData, ready: string) => {
    try {
        sheetIsOpen = true;
        await navigator.share(data);
    } catch (error) {
        const { name } = error as Error;
        if (name === 'NotAllowedError') {
            offerShare(data, ready);
        } else if (name !== 'AbortError') {
            // An AbortError is only the sheet being closed without choosing anything.
            toast.error('Could not open the share sheet.');
        }
    } finally {
        sheetIsOpen = false;
    }
};

const offerShare = (data: ShareData, ready: string) => {
    toastId = toast(({ id }) => (
        <span className='flex items-center gap-3'>
            {ready}
            <button
                className='rounded bg-sky-100 px-3 py-2 font-medium text-sky-600 active:bg-sky-200'
                onClick={() => {
                    toast.dismiss(id);
                    // Nothing may be awaited before this, or the tap is lost again.
                    void openShareSheet(data, ready);
                }}
            >
                Share
            </button>
            <button className='-mr-2 p-2 text-slate-400' aria-label='Dismiss' onClick={() => toast.dismiss(id)}>
                <Xmark className='size-5' />
            </button>
        </span>
    ), { duration: Infinity });
};

export const shareFiles = (items: Item[]) => {
    const count = pluralize(items.length, 'file');

    return shareWithToast({
        loading: `Downloading ${count}…`,
        ready: `${count} ready`,
        failed: `Could not download ${items.length === 1 ? 'the file' : 'the files'}.`,
        prepare: async (signal, onProgress) => ({ files: await downloadForSharing(items, signal, onProgress) })
    });
};

export const shareLink = (getUrl: () => Promise<string>) => shareWithToast({
    loading: 'Preparing link…',
    ready: 'Link ready',
    failed: 'Could not prepare the link.',
    prepare: async () => ({ url: await getUrl() })
});
