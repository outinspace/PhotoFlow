import toast from "react-hot-toast";
import { File, Item } from "../types";
import pLimit from "p-limit";
import { downloadUrl, mediaUrl } from "../storage/bucket";
import { IS_STANDALONE } from "./browser.utils";

// Downloads point straight at the object in storage; there is no server to proxy
// them through. The URL is signed, since the bucket is private, and asks storage to
// answer as an attachment under the original filename — the `download` attribute
// below is ignored for a cross-origin URL, so storage has to say it instead.
export const downloadFile = async (file: File) => {
    const link = document.createElement("a");
    link.href = await downloadUrl(file.originalSource, file.originalFileName);
    link.download = file.originalFileName;
    link.target = "_blank";
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
};

export const downloadFiles = async (items: Item[]) => {
    const loadingToast = toast.loading(`Downloading ${items.length} file${items.length > 1 ? 's' : ''}...`);

    // Spaced out so the browser does not treat a burst of downloads as a popup.
    for (const [index, item] of items.entries()) {
        if (index > 0) {
            await new Promise(resolve => setTimeout(resolve, 100));
        }
        await downloadFile(item.primaryFile);
    }

    toast.dismiss(loadingToast);
    toast.success(`Downloaded ${items.length} file${items.length > 1 ? 's' : ''}`);
};

// Whether to offer the share sheet rather than a download.
export const CAN_SHARE_FILES = !!navigator.share && !!navigator.canShare && IS_STANDALONE;

// Originals can be large videos, so only a few come down at a time.
const MAX_CONCURRENT_DOWNLOADS = 4;

/**
 * Downloads the originals, in order, as files that can be handed to the share sheet. Reports
 * progress as a fraction, and rejects if any one of them fails.
 */
export const downloadForSharing = async (
    items: Item[],
    signal: AbortSignal,
    onProgress: (fraction: number) => void
): Promise<globalThis.File[]> => {
    const limit = pLimit(MAX_CONCURRENT_DOWNLOADS);
    const totalBytes = items.reduce((sum, item) => sum + item.primaryFile.sizeBytes, 0);
    let receivedBytes = 0;

    return await Promise.all(items.map(({ primaryFile }) => limit(async () => {
        signal.throwIfAborted();

        const response = await fetch(await mediaUrl(primaryFile.originalSource), { signal });
        if (!response.ok || !response.body) {
            throw new Error(`Could not download ${primaryFile.originalFileName}.`);
        }

        const chunks: BlobPart[] = [];
        const reader = response.body.getReader();
        for (;;) {
            const { done, value } = await reader.read();
            if (done) break;
            chunks.push(value);
            receivedBytes += value.byteLength;
            onProgress(totalBytes > 0 ? Math.min(1, receivedBytes / totalBytes) : 0);
        }

        const type = response.headers.get('content-type') ?? primaryFile.contentType;
        return new globalThis.File(chunks, primaryFile.originalFileName, { type });
    })));
};
