import { thumbHashToAverageRGBA } from 'thumbhash';
import { mediaUrl } from '../storage/bucket';
import { loadTile } from './tile.loader';
import type { PictureRequest, PictureResult } from './tile.picture.worker';

// Thumbnails ready to be painted on a canvas, which is how the grid draws itself while it is
// being zoomed. Each is a small square bitmap, already decoded and cropped: decoding a screen
// of thumbnails on the first frame of a pinch would hold that frame up.

// Which tiles have loaded, so one that mounts again can show its image from the first frame
// instead of going back through its placeholder.
//
// Keyed by the bucket key rather than the signed URL. A signature is only good for a day, so
// keying on the URL would treat every tile as new each morning and fade the whole grid back in.
export const loadedTileSources = new Set<string>();

const MAX_BYTES = 80_000_000;
// The stored thumbnails are this wide, so a larger bitmap would hold nothing more.
const MAX_SIDE = 300;
// How long to wait before making bitmaps of tiles that have loaded, and how many to make at a
// time, so that it never competes with scrolling.
const IDLE_MS = 80;
const AT_ONCE = 4;

const pictures = new Map<string, ImageBitmap>();
// How large each was asked to be. Its image may have been smaller than that.
const askedSides = new Map<string, number>();
let totalBytes = 0;

const forget = (source: string) => {
    const picture = pictures.get(source);
    if (!picture) return;
    totalBytes -= picture.width * picture.height * 4;
    picture.close();
    pictures.delete(source);
    askedSides.delete(source);
};

const store = (source: string, picture: ImageBitmap, side: number) => {
    forget(source);
    pictures.set(source, picture);
    askedSides.set(source, side);
    totalBytes += picture.width * picture.height * 4;

    // The longest unused go first.
    for (const oldest of pictures.keys()) {
        if (totalBytes <= MAX_BYTES) break;
        forget(oldest);
    }
};

export const pictureFor = (source: string): ImageBitmap | null => pictures.get(source) ?? null;

const sideFor = (tileSize: number) => Math.min(MAX_SIDE, Math.ceil(tileSize * window.devicePixelRatio));

let worker: Worker | null = null;
let nextId = 0;
const answers = new Map<number, (picture: ImageBitmap | null) => void>();

const decodeInWorker = (url: string, maxSide: number) => new Promise<ImageBitmap | null>(resolve => {
    if (!worker) {
        worker = new Worker(new URL('./tile.picture.worker.ts', import.meta.url), { type: 'module' });
        worker.onmessage = ({ data }: MessageEvent<PictureResult>) => {
            answers.get(data.id)?.(data.picture);
            answers.delete(data.id);
        };
    }
    const id = nextId++;
    answers.set(id, resolve);
    worker.postMessage({ id, url, maxSide } satisfies PictureRequest);
});

const decodeHere = async (image: HTMLImageElement, maxSide: number) => {
    const crop = Math.min(image.naturalWidth, image.naturalHeight);
    const side = Math.min(crop, maxSide);
    try {
        // Decodes in the background where the browser can.
        await image.decode();
        return await createImageBitmap(
            image,
            Math.floor((image.naturalWidth - crop) / 2), Math.floor((image.naturalHeight - crop) / 2), crop, crop,
            { resizeWidth: side, resizeHeight: side, resizeQuality: 'high' }
        );
    } catch {
        return null;
    }
};

// The service worker keeps every thumbnail, so the picture worker can have its own copy for
// nothing. Before it is in charge, on a first visit, asking again would be a second download.
const isKept = () => !!navigator.serviceWorker?.controller;

const pending = new Map<string, { image: HTMLImageElement; side: number }>();
let timer: ReturnType<typeof setTimeout> | undefined;
let working = false;

const work = async () => {
    timer = undefined;
    if (working) return;
    working = true;
    while (pending.size > 0) {
        const batch = [...pending].slice(0, AT_ONCE);
        for (const [source] of batch) pending.delete(source);
        await Promise.all(batch.map(async ([source, { image, side }]) => {
            // Scrolled away and emptied since it was asked for.
            const url = image.getAttribute('src');
            if (!url || image.naturalWidth === 0) return;

            const picture = (isKept() ? await decodeInWorker(url, side) : null) ?? await decodeHere(image, side);
            if (picture) store(source, picture, side);
        }));
        await new Promise(resolve => setTimeout(resolve, 0));
    }
    working = false;
};

/** Keeps a bitmap of a loaded thumbnail, sharp enough for a tile of this size. */
export const rememberPicture = (source: string, image: HTMLImageElement, tileSize: number) => {
    const side = sideFor(tileSize);
    const existing = pictures.get(source);
    if (existing && askedSides.get(source)! >= side) {
        // Moved to the end, as the most recently used.
        pictures.delete(source);
        pictures.set(source, existing);
        return;
    }
    pending.set(source, { image, side });
    timer ??= setTimeout(work, IDLE_MS);
};

const requested = new Map<string, () => void>();
// Not asked for again until the next zoom, which would otherwise be on every frame.
const failed = new Set<string>();

const loadImage = (url: string) => new Promise<HTMLImageElement>((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = reject;
    image.src = url;
});

/** Loads a thumbnail no tile is showing yet. Asking again while it is on its way does nothing. */
export const requestPicture = (source: string, tileSize: number, onReady: () => void) => {
    if (requested.has(source) || failed.has(source)) return;

    const side = sideFor(tileSize);
    const load = async () => {
        const url = await mediaUrl(source);
        const picture = (isKept() ? await decodeInWorker(url, side) : null) ?? await decodeHere(await loadImage(url), side);
        if (!picture) throw new Error('No picture');
        store(source, picture, side);
        loadedTileSources.add(source);
    };

    const release = loadTile(() => {
        load()
            .then(onReady, () => failed.add(source))
            .finally(() => {
                release();
                requested.delete(source);
            });
    }, () => true, source);

    requested.set(source, release);
};

/** Gives up on whatever was asked for and has not arrived. */
export const dropPictureRequests = () => {
    const releases = [...requested.values()];
    requested.clear();
    failed.clear();
    for (const release of releases) release();
};

const colours = new Map<string, string>();

/** The average colour of a photo, for before its thumbnail arrives. */
export const averageColour = (thumbHash: string | null) => {
    if (!thumbHash) return '#1a1a1a';
    let colour = colours.get(thumbHash);
    if (!colour) {
        const { r, g, b } = thumbHashToAverageRGBA(Uint8Array.from(atob(thumbHash), c => c.charCodeAt(0)));
        colour = `rgb(${Math.round(r * 255)},${Math.round(g * 255)},${Math.round(b * 255)})`;
        colours.set(thumbHash, colour);
    }
    return colour;
};
