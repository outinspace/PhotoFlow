import { beforeEach, expect, test, vi } from 'vitest';

const { toast } = vi.hoisted(() => {
    let nextId = 0;
    const show = () => vi.fn(() => `toast-${++nextId}`);
    return { toast: Object.assign(show(), { loading: show(), error: show(), dismiss: vi.fn() }) };
});
vi.mock('react-hot-toast', () => ({ default: toast }));
vi.mock('../share.helpers', () => ({ downloadForSharing: vi.fn() }));

import { isClosingShareSheet, shareWithToast } from '../share.toast';

const share = vi.fn();
const options = { loading: 'Loading', ready: 'Ready', failed: 'Failed' };
const refusal = (name: string) => Object.assign(new Error(name), { name });

beforeEach(() => {
    vi.clearAllMocks();
    share.mockReset().mockResolvedValue(undefined);
    vi.stubGlobal('navigator', { share });
});

test('opens the share sheet as soon as it is ready', async () => {
    await shareWithToast({ ...options, prepare: async () => ({ url: 'a' }) });

    expect(share).toHaveBeenCalledWith({ url: 'a' });
    expect(toast.dismiss).toHaveBeenLastCalledWith(toast.loading.mock.results[0].value);
    expect(toast).not.toHaveBeenCalled();
    expect(toast.dismiss).not.toHaveBeenCalledWith(undefined);
});

test('offers a button when the tap was too long ago', async () => {
    share.mockRejectedValue(refusal('NotAllowedError'));
    await shareWithToast({ ...options, prepare: async () => ({ url: 'a' }) });

    expect(toast).toHaveBeenCalledTimes(1);
    expect(toast.error).not.toHaveBeenCalled();
});

test('says nothing when the sheet is closed without sharing', async () => {
    share.mockRejectedValue(refusal('AbortError'));
    await shareWithToast({ ...options, prepare: async () => ({ url: 'a' }) });

    expect(toast).not.toHaveBeenCalled();
    expect(toast.error).not.toHaveBeenCalled();
});

test('reports a failure to prepare, and stops what is still running', async () => {
    let signal: AbortSignal | undefined;
    await shareWithToast({
        ...options,
        prepare: async given => {
            signal = given;
            throw new Error('offline');
        }
    });

    expect(toast.error).toHaveBeenCalledWith('Failed');
    expect(signal?.aborted).toBe(true);
    expect(share).not.toHaveBeenCalled();
});

test('a second share replaces the first', async () => {
    let finishFirst = (_: ShareData) => {};
    const first = shareWithToast({ ...options, prepare: () => new Promise(resolve => { finishFirst = resolve; }) });
    await shareWithToast({ ...options, prepare: async () => ({ url: 'second' }) });
    finishFirst({ url: 'first' });
    await first;

    expect(share.mock.calls).toEqual([[{ url: 'second' }]]);
});

test('knows one touch as the one closing the sheet, and only while it is open', async () => {
    let closeSheet = () => {};
    share.mockReturnValue(new Promise<void>(resolve => { closeSheet = resolve; }));
    const sharing = shareWithToast({ ...options, prepare: async () => ({ url: 'a' }) });
    expect(isClosingShareSheet()).toBe(false);

    await vi.waitFor(() => expect(share).toHaveBeenCalled());
    expect(isClosingShareSheet()).toBe(true);
    expect(isClosingShareSheet()).toBe(false);

    closeSheet();
    await sharing;
    expect(isClosingShareSheet()).toBe(false);
});
