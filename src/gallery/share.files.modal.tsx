import { useEffect, useState } from 'react';
import toast from 'react-hot-toast';
import { Modal } from '../common/modal';
import { downloadForSharing } from '../common/share.helpers';
import { pluralize } from '../common/format.helpers';
import { Item } from '../types';

interface Props {
    items: Item[];
    isOpen: boolean;
    onDismiss: () => void;
}

// iOS only opens its share sheet straight from a tap, and by the time an original has
// downloaded, the tap that asked for it no longer counts. So the files are fetched first, and
// the sheet is opened by a tap of its own once they are here.
export const ShareFilesModal = ({ items, isOpen, onDismiss }: Props) => {
    const [files, setFiles] = useState<globalThis.File[] | null>(null);
    const [progress, setProgress] = useState(0);
    const [failed, setFailed] = useState(false);
    const [attempt, setAttempt] = useState(0);

    useEffect(() => {
        if (!isOpen) return;

        const controller = new AbortController();
        setFiles(null);
        setProgress(0);
        setFailed(false);

        downloadForSharing(items, controller.signal, setProgress)
            .then(files => {
                if (!controller.signal.aborted) setFiles(files);
            })
            .catch(() => {
                if (controller.signal.aborted) return;
                // One failure is enough to stop, so the others need not run on.
                controller.abort();
                setFailed(true);
            });

        return () => controller.abort();
        // The list is rebuilt whenever the library syncs, which is no reason to start over.
    }, [isOpen, attempt]);

    // Originals can be large, so they are let go once the dialog has faded out.
    useEffect(() => {
        if (isOpen) return;
        const timer = setTimeout(() => setFiles(null), 500);
        return () => clearTimeout(timer);
    }, [isOpen]);

    const share = async () => {
        if (!files) return;

        if (!navigator.canShare?.({ files })) {
            toast.error(`This device can't share ${items.length === 1 ? 'this file' : 'these files'}.`);
            return;
        }

        try {
            // Nothing may be awaited before this, or the tap is lost again.
            await navigator.share({ files });
        } catch (error) {
            // Closing the share sheet without choosing anything also lands here.
            if ((error as Error).name !== 'AbortError') {
                toast.error('Could not open the share sheet. Try again.');
                return;
            }
        }
        onDismiss();
    };

    const count = pluralize(items.length, 'file');
    const percent = Math.round(progress * 100);

    const description = failed
        ? 'The download did not finish. Check your connection and try again.'
        : files ? `${count} ready to share.` : `Downloading ${count}… ${percent}%`;

    return (
        <Modal
            isOpen={isOpen}
            title={failed ? 'Download Failed' : files ? 'Ready to Share' : 'Preparing to Share'}
            description={description}
            actions={[
                { text: 'Cancel', color: 'neutral', onClick: onDismiss },
                failed
                    ? { text: 'Try Again', color: 'primary', onClick: () => setAttempt(attempt + 1) }
                    : { text: 'Share', color: 'primary', onClick: share, disabled: !files }
            ]}
        >
            {!failed && (
                <div
                    className='h-1.5 w-full min-w-48 overflow-hidden rounded-full bg-slate-200'
                    role='progressbar'
                    aria-valuemin={0}
                    aria-valuemax={100}
                    aria-valuenow={percent}
                >
                    <div className='h-full rounded-full bg-sky-500' style={{ width: `${percent}%` }} />
                </div>
            )}
        </Modal>
    );
};
