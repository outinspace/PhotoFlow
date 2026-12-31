import { useCallback, useEffect, useState } from 'react';
import { Item } from '../types';

const PREVIEW_PARAM = 'previewItemId';

export const readPreviewItemId = () => {
    const previewItemId = new URLSearchParams(window.location.search).get(PREVIEW_PARAM);
    return previewItemId === null ? null : parseInt(previewItemId, 10);
};

// Which photo to show once the one being looked at leaves the list: the next one, so
// going through photos and deleting some keeps moving forward, or the previous one at
// the end. Null when nothing is left to show.
export const itemIdAfterRemoval = (items: Pick<Item, 'itemId'>[], index: number): number | null =>
    (items[index + 1] ?? items[index - 1])?.itemId ?? null;

// Set on the history entry that opening a photo adds, so closing it knows whether there is
// an entry of its own to go back over. Kept in the entry rather than in memory so that it
// survives a refresh, and coming back from the map with a photo still open.
const OPENED_HERE = 'photoOpenedHere';

/**
 * Goes to a page of photos with one of them already open. The page gets an entry of its own
 * underneath, so closing the photo leaves its grid and Back from there returns here.
 */
export const openPhotoOnPage = (path: string, itemId: number) => {
    // Straight to the browser, which the router follows. Two pushes through the router in a
    // row are merged into one entry.
    window.history.pushState({}, '', path);
    window.history.pushState({ [OPENED_HERE]: true }, '', `${path}?${PREVIEW_PARAM}=${itemId}`);
};

// Keeps the open photo in the URL so it can be shared and survives a refresh. Opening a photo
// pushes a history entry and closing it goes back over that entry, so however a photo is
// closed, the next Back leaves the page. Moving between photos replaces the entry, keeping the
// whole visit to one.
export const usePreviewItem = (enableUrlPersistence: boolean) => {
    const [previewItemId, setLocalPreviewItemId] = useState<number | null>(() =>
        enableUrlPersistence ? readPreviewItemId() : null
    );

    const setPreviewItemId = useCallback((itemId: number | null) => {
        setLocalPreviewItemId(itemId);

        if (!enableUrlPersistence) return;

        const url = new URL(window.location.href);
        if (itemId !== null) {
            url.searchParams.set(PREVIEW_PARAM, itemId.toString());

            if (readPreviewItemId() === null) {
                window.history.pushState({ [OPENED_HERE]: true }, '', url.toString());
            } else {
                window.history.replaceState(window.history.state, '', url.toString());
            }
        } else if (readPreviewItemId() !== null) {
            if (window.history.state?.[OPENED_HERE]) {
                window.history.back();
            } else {
                // Opened straight from a link, so what is behind it is not this page.
                url.searchParams.delete(PREVIEW_PARAM);
                window.history.replaceState(window.history.state, '', url.toString());
            }
        }
    }, [enableUrlPersistence]);

    // Listen for URL changes (back/forward navigation) only when URL persistence is enabled
    useEffect(() => {
        if (!enableUrlPersistence) return;

        const handlePopState = () => setLocalPreviewItemId(readPreviewItemId());

        window.addEventListener('popstate', handlePopState);
        return () => window.removeEventListener('popstate', handlePopState);
    }, [enableUrlPersistence]);

    return { previewItemId, setPreviewItemId };
};
