import { Item } from '../types';
import { averageColour, pictureFor, requestPicture } from '../common/tile.pictures';
import { Blend, clamp } from './grid.math';
import { formatVideoSeconds } from './item.tile';

// Paints the grid at any size, part way between two arrangements of it. Used only while the
// grid is being zoomed: the tiles themselves would have to be mounted, moved and laid out
// again on the way, and there can be hundreds of them.

export interface Camera {
    // The photo being held. Every arrangement is drawn around it, so it is in the same place
    // and at the same size in all of them, and only the others change places.
    index: number;
    // Its top left corner, from the top left of the viewport.
    x: number;
    y: number;
    tileSize: number;
}

export interface Scene {
    items: Item[];
    selectedItemsById: Record<number, unknown>;
    // The grid's own tiles, which hold images at full size and placeholders not yet replaced.
    tiles: Map<number, HTMLElement>;
    background: string;
    // Which column the held photo is in, for each arrangement.
    columnFor: (columns: number) => number;
    onPictureReady: () => void;
}

const HEART = new Path2D('M11.9999 3.94228C13.1757 2.85872 14.7069 2.25 16.3053 2.25C18.0313 2.25 19.679 2.95977 20.8854 4.21074C22.0832 5.45181 22.75 7.1248 22.75 8.86222C22.75 10.5997 22.0831 12.2728 20.8854 13.5137C20.089 14.3393 19.2938 15.1836 18.4945 16.0323C16.871 17.7562 15.2301 19.4985 13.5256 21.14L13.5216 21.1438C12.6426 21.9779 11.2505 21.9476 10.409 21.0754L3.11399 13.5136C0.62867 10.9374 0.62867 6.78707 3.11399 4.21085C5.54605 1.68984 9.46239 1.60032 11.9999 3.94228Z');

// A bitmap stretched further than this looks soft, so the tile's own image is used instead.
const SOFT = 1.25;
// Painting an image for the first time may decode it. This much of a frame goes on that.
const DECODE_BUDGET_MS = 6;

const loadedImage = (tile: HTMLElement | undefined) => {
    const images = tile?.getElementsByTagName('img');
    for (let i = (images?.length ?? 0) - 1; i >= 0; i--) {
        const image = images![i];
        if (image.complete && image.naturalWidth > 0 && image.getAttribute('src')) return image;
    }
    return null;
};

export const createGridPainter = (canvas: HTMLCanvasElement, width: number, height: number, scene: Scene) => {
    const ratio = window.devicePixelRatio || 1;
    canvas.width = Math.round(width * ratio);
    canvas.height = Math.round(height * ratio);
    canvas.style.width = `${width}px`;
    canvas.style.height = `${height}px`;

    const context = canvas.getContext('2d', { alpha: false })!;
    context.scale(ratio, ratio);
    context.imageSmoothingQuality = 'medium';
    const font = getComputedStyle(document.body).fontFamily;

    // Images already painted once, which cost nothing to paint again.
    const decoded = new Set<HTMLImageElement>();
    let frameStart = 0;
    let firstFrame = true;

    const drawImage = (image: HTMLImageElement, x: number, y: number, size: number) => {
        const side = Math.min(image.naturalWidth, image.naturalHeight);
        context.drawImage(image, (image.naturalWidth - side) / 2, (image.naturalHeight - side) / 2, side, side, x, y, size, size);
        decoded.add(image);
    };

    const drawPhoto = (item: Item, x: number, y: number, size: number) => {
        const source = item.primaryFile.tileImageSource;
        const picture = source === null ? null : pictureFor(source);
        // Overlapping the next tile slightly, or the background would show as hairlines.
        const drawn = size + 0.5 / ratio;

        if (picture === null || size * ratio > picture.width * SOFT) {
            const image = loadedImage(scene.tiles.get(item.itemId));
            const affordable = firstFrame || performance.now() - frameStart < DECODE_BUDGET_MS;
            // One no wider than the bitmap is already as sharp as it gets.
            const better = image !== null && (picture === null || Math.min(image.naturalWidth, image.naturalHeight) > picture.width);
            if (better && (decoded.has(image) || affordable)) {
                drawImage(image, x, y, drawn);
                return;
            }
        }

        if (picture !== null) {
            context.drawImage(picture, x, y, drawn, drawn);
            return;
        }

        context.fillStyle = averageColour(item.primaryFile.thumbHash);
        context.fillRect(x, y, drawn, drawn);
        if (source !== null) requestPicture(source, size, scene.onPictureReady);
    };

    const drawBadges = (item: Item, x: number, y: number, size: number) => {
        if (item.isFavorite) {
            context.save();
            context.translate(x + 4, y + size - 4 - size / 6);
            context.scale(size / 144, size / 144);
            context.fillStyle = '#f1f5f9';
            context.fill(HEART);
            context.restore();
        }
        if (item.type === 'video') {
            context.font = `bold ${size / 8}px ${font}`;
            context.textAlign = 'right';
            context.textBaseline = 'bottom';
            context.fillStyle = '#f1f5f9';
            context.fillText(formatVideoSeconds(item.videoLength), x + size - 4, y + size - 4);
        }
        if (scene.selectedItemsById[item.itemId]) {
            context.fillStyle = 'rgb(14 165 233 / 0.5)';
            context.fillRect(x, y, size, size);
        }
    };

    // The rows are carried on past their own columns when `extend` is set, so there is never
    // an empty strip at the side. `covered` is the part another arrangement will hide.
    const drawArrangement = (camera: Camera, columns: number, alpha: number, extend: boolean, covered: { left: number; right: number } | null) => {
        const { items } = scene;
        const { index: held, x: heldX, y: heldY, tileSize } = camera;
        const column = scene.columnFor(columns);
        const left = heldX - column * tileSize;

        const firstRow = Math.floor(-heldY / tileSize);
        const lastRow = Math.floor((height - heldY) / tileSize);
        let firstColumn = Math.floor(-left / tileSize);
        let lastColumn = Math.floor((width - left) / tileSize);
        if (!extend) {
            firstColumn = Math.max(0, firstColumn);
            lastColumn = Math.min(columns - 1, lastColumn);
        }

        context.globalAlpha = alpha;
        for (let row = firstRow; row <= lastRow; row++) {
            const y = heldY + row * tileSize;
            for (let c = firstColumn; c <= lastColumn; c++) {
                const x = left + c * tileSize;
                if (covered !== null && x >= covered.left && x + tileSize <= covered.right) continue;

                const item = items[held + row * columns + c - column];
                if (item === undefined) {
                    context.fillStyle = scene.background;
                    context.fillRect(x, y, tileSize, tileSize);
                    continue;
                }
                drawPhoto(item, x, y, tileSize);
                drawBadges(item, x, y, tileSize);
            }
        }

        // Tiles have a white line between them until they are too small for one.
        const line = clamp((tileSize - 47) / 3, 0, 1);
        if (line === 0) return;
        context.globalAlpha = alpha * line;
        context.fillStyle = '#fff';
        const snap = (value: number) => Math.round(value * ratio) / ratio;
        const top = heldY + firstRow * tileSize;
        const bottom = heldY + (lastRow + 1) * tileSize;
        for (let c = firstColumn; c <= lastColumn + 1; c++) {
            const x = left + c * tileSize;
            if (covered !== null && x > covered.left && x < covered.right) continue;
            context.fillRect(snap(x - 1), top, 1, bottom - top);
        }
        for (let row = firstRow; row <= lastRow; row++) {
            const y = snap(heldY + row * tileSize - 1);
            const right = left + (lastColumn + 1) * tileSize;
            const start = left + firstColumn * tileSize;
            if (covered === null) {
                context.fillRect(start, y, right - start, 1);
            } else {
                context.fillRect(start, y, Math.max(0, covered.left - start), 1);
                context.fillRect(covered.right, y, Math.max(0, right - covered.right), 1);
            }
        }
    };

    return (camera: Camera, { under, over, overAlpha }: Blend) => {
        frameStart = performance.now();
        context.globalAlpha = 1;
        context.fillStyle = scene.background;
        context.fillRect(0, 0, width, height);

        const overLeft = camera.x - scene.columnFor(over) * camera.tileSize;
        const covered = overAlpha === 1
            // A hair of give, for the rounding.
            ? { left: overLeft - 0.01, right: overLeft + over * camera.tileSize + 0.01 }
            : null;
        drawArrangement(camera, under, 1, true, covered);
        if (overAlpha > 0) drawArrangement(camera, over, overAlpha, false, null);
        firstFrame = false;
    };
};
