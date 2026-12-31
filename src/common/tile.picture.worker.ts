/// <reference lib="webworker" />

// Decodes thumbnails away from the page, since a screenful of them would hold up a zoom.

export interface PictureRequest {
    id: number;
    url: string;
    maxSide: number;
}

export interface PictureResult {
    id: number;
    picture: ImageBitmap | null;
}

const ctx = self as unknown as DedicatedWorkerGlobalScope;

const decode = async (url: string, maxSide: number) => {
    const res = await fetch(url, { mode: 'cors', credentials: 'omit' });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const whole = await createImageBitmap(await res.blob());

    const crop = Math.min(whole.width, whole.height);
    const side = Math.min(crop, maxSide);
    const picture = await createImageBitmap(
        whole,
        Math.floor((whole.width - crop) / 2), Math.floor((whole.height - crop) / 2), crop, crop,
        { resizeWidth: side, resizeHeight: side, resizeQuality: 'high' }
    );
    whole.close();
    return picture;
};

ctx.onmessage = async ({ data: { id, url, maxSide } }: MessageEvent<PictureRequest>) => {
    let picture: ImageBitmap | null = null;
    try {
        picture = await decode(url, maxSide);
    } catch {
        // The page does without, or makes one from the image it already has.
    }
    ctx.postMessage({ id, picture } satisfies PictureResult, picture ? [picture] : []);
};
