import { useEffect, useRef, useState } from 'react';
import { Item } from '../types';
import { Download, InfoCircle, Heart, HeartSolid, Xmark, ShareIos, Trash } from 'iconoir-react';
import { useKeyBindings } from '../hooks/use.key.bindings';
import ItemInfoSheet from './item.info.sheet';
import { differenceInDays, format } from 'date-fns';
import { ItemActionMenu } from './item.action.menu';
import { Ellipsis } from '../common/ellipsis';
import { DeleteItemsModal } from './delete.items.modal';
import { CAN_SHARE_FILES, downloadFiles } from '../common/share.helpers';
import { shareFiles } from '../common/share.toast';
import { PAGE_GAP, useViewerGestures } from './use.viewer.gestures';
import ItemMedia from './item.media';
import { useSetFavorite } from '../api/useSetFavorite';
import { usePhotoAnimations, useSlideshowInterval } from '../hooks/use.settings';
import { IS_STANDALONE } from '../common/browser.utils';
import { useIsIdle } from '../hooks/use.is.idle';
import { useIsTouchscreen } from '../hooks/use.is.touchscreen';
import { useWakeLock } from '../hooks/use.wake.lock';

interface Props {
    items: Item[];
    itemIndex: number;
    albumId: number | null,
    onMoveNext?: Function;
    onMovePrevious?: Function;
    onClose?: Function;
    // The tile a photo came from, scrolled into view, which it goes back to when it is closed.
    findTile?: (itemId: number) => HTMLElement | null;
    // Fired when the photo on screen has been deleted, restored or taken out of the
    // album, so the caller can move on to another one.
    onItemRemoved?: () => void;
    readonly?: boolean;
}

const SLIDESHOW_VIDEO_MAX_SECONDS = 15;
const SLIDESHOW_CONTROLS_HIDE_MS = 2500;

const barClasses = 'absolute left-0 right-0 z-10 text-white pointer-events-none';
// Clear of the home indicator, as the tab bar is.
const bottomBarPadding = IS_STANDALONE ? 'pb-10 md:pb-3' : '';
const buttonClasses = 'flex-none pointer-events-auto cursor-pointer';

// Faded rather than made invisible: Safari repaints only the icons themselves when their
// visibility changes, leaving the edges of their shadows behind on the photo.
const fadeClasses = (isHidden: boolean) =>
    `will-change-[opacity] transition-opacity duration-300 ${isHidden ? 'opacity-0 [&_button]:pointer-events-none' : ''}`;

const ItemPreview = ({ items, itemIndex, albumId, onMovePrevious, onMoveNext, onClose, findTile, onItemRemoved, readonly }: Props) => {
    const [showInfoSheet, setShowInfoSheet] = useState(false);
    const [showActionMenu, setShowActionMenu] = useState(false);
    const [showDeleteModal, setShowDeleteModal] = useState(false);
    // Tapping the photo puts the controls away, and they stay away from one photo to the next.
    const [controlsDismissed, setControlsDismissed] = useState(false);
    const [isHeld, setIsHeld] = useState(false);
    // The last two photos seen. Turning twice in quick succession leaves the first of them
    // two places away but still on screen.
    const [trail, setTrail] = useState<number[]>([]);
    const [slideshow, setSlideshow] = useState(false);
    const containerRef = useRef<HTMLDivElement>(null);
    const stageRef = useRef<HTMLDivElement>(null);
    const rowRef = useRef<HTMLDivElement>(null);
    const setFavorite = useSetFavorite();
    const [photoAnimationsEnabled] = usePhotoAnimations();
    const [slideshowSeconds] = useSlideshowInterval();
    // A thumb reaches the bottom of a phone best. With a mouse, the same actions are in the menu.
    const isTouchscreen = useIsTouchscreen();

    useWakeLock(slideshow);

    const item: Item | undefined = items[itemIndex];

    // The menu lives among the controls, so they stay while it is open.
    const isDialogOpen = showInfoSheet || showActionMenu || showDeleteModal;
    const isIdle = useIsIdle(slideshow && !isDialogOpen, SLIDESHOW_CONTROLS_HIDE_MS);
    // A tap on a video goes to its player, so there would be no way to bring them back.
    const isDismissed = controlsDismissed && !slideshow && item?.type !== 'video';
    const controlsClasses = fadeClasses(isIdle || isDismissed);
    // When and where a photo was taken stays up through a slideshow.
    const captionClasses = fadeClasses(isDismissed);

    const hasSlideshow = items.length > 1;
    // On a touchscreen, a recipient of a single shared photo has nothing to choose from in it.
    const hasMenu = !readonly || hasSlideshow || !isTouchscreen;

    const hasPrevious = !!onMovePrevious && itemIndex > 0;
    const hasNext = !!onMoveNext && itemIndex < items.length - 1;
    const isLivePhoto = item?.type === 'live-photo';

    const { turn, close } = useViewerGestures({
        containerRef,
        stageRef,
        rowRef,
        itemId: item?.itemId,
        hasPrevious,
        hasNext,
        onNavigate: direction => {
            setTrail(([last]) => last === undefined ? [item.itemId] : [item.itemId, last]);
            direction === 1 ? onMoveNext?.() : onMovePrevious?.();
        },
        onClose: onClose ? () => onClose() : undefined,
        findTile: findTile && item ? () => findTile(item.itemId) : undefined,
        // A slideshow shows and hides them by itself.
        onTap: () => {
            if (!slideshow) setControlsDismissed(dismissed => !dismissed);
        },
        onHold: isLivePhoto ? setIsHeld : undefined
    });

    useKeyBindings([
        { cmd: ['ArrowLeft'], callback: () => turn(-1, photoAnimationsEnabled) },
        { cmd: ['ArrowRight'], callback: () => turn(1, photoAnimationsEnabled) },
        { cmd: ['Escape'], callback: () => close(photoAnimationsEnabled) }
    ], [onMovePrevious, onMoveNext, onClose, photoAnimationsEnabled]);

    const startSlideshow = async () => {
        try {
            await containerRef.current?.requestFullscreen();
        } catch {
            // Continue without fullscreen if denied
        }
        setSlideshow(true);
    };

    const stopSlideshow = () => {
        setSlideshow(false);
        if (document.fullscreenElement) {
            document.exitFullscreen().catch(() => {});
        }
    };

    useEffect(() => {
        // Moving on behind a dialog would change which photo it is about to act on.
        if (!slideshow || isDialogOpen) return;

        const isVideo = item?.type === 'video';
        const durationSeconds = isVideo
            ? Math.min(item.videoLength ?? SLIDESHOW_VIDEO_MAX_SECONDS, SLIDESHOW_VIDEO_MAX_SECONDS)
            : slideshowSeconds;

        const timeoutId = setTimeout(() => {
            onMoveNext?.();
        }, durationSeconds * 1000);

        return () => clearTimeout(timeoutId);
    }, [slideshow, isDialogOpen, itemIndex, slideshowSeconds]);

    useEffect(() => {
        const handleFullscreenChange = () => {
            if (!document.fullscreenElement) {
                setSlideshow(false);
            }
        };

        document.addEventListener('fullscreenchange', handleFullscreenChange);
        return () => document.removeEventListener('fullscreenchange', handleFullscreenChange);
    }, []);

    useEffect(() => {
        return () => {
            if (document.fullscreenElement) {
                document.exitFullscreen().catch(() => {});
            }
        };
    }, []);

    if (!item) {
        return;
    }

    const heading = formatRelativeOrLongDateTime(item.captureTime);
    const subheading = [
        item.type === 'live-photo' ? 'Live' : null,
        item.city && item.region ? `${item.city}, ${item.region}` : null
    ]
        .filter(_ => !!_)
        .join(' • ');


    const isDeleted = item.deletedTimeUtc !== null;

    const infoButton = (
        <button onClick={() => setShowInfoSheet(true)} className={buttonClasses} title='Info' aria-label='Info'>
            <InfoCircle height={30} width={30} className='text-shadow' />
        </button>
    );

    return (
        // The black fades as the photo is dragged away, showing the page behind it. Touches
        // are all handled here, so iOS never scrolls or zooms the page underneath.
        <div
            ref={containerRef}
            className={`fixed top-0 bottom-0 left-0 right-0 flex z-10 touch-none bg-[rgb(0_0_0/var(--backdrop,1))] ${isIdle ? 'cursor-none' : ''}`}
        >
            {/* An installed iOS app paints the status bar in the colour of a full-width
                fixed box at the top edge, but keeps the old colour for one that covers the
                whole screen, like this viewer. iOS only reads a box over 10px tall, and
                reads its colour from the style, so this band hands it black while the
                background, clipped to an empty content box, paints nothing. */}
            <div className='fixed top-0 left-0 right-0 z-20 pt-3 bg-black bg-clip-content pointer-events-none' />
            <div ref={stageRef} className='absolute inset-0 overflow-hidden'>
                <div ref={rowRef} className='absolute inset-0'>
                    {[itemIndex - 2, itemIndex - 1, itemIndex, itemIndex + 1, itemIndex + 2]
                        .filter((i) => i >= 0 && i < items.length)
                        .filter((i) => Math.abs(i - itemIndex) < 2 || trail.includes(items[i].itemId))
                        .map((i) => (
                            <div
                                // By photo, not position: removing one shifts every
                                // position after it, and the photo on screen would reload.
                                key={items[i].itemId}
                                data-photo={items[i].itemId}
                                className='absolute top-0 h-full w-full'
                                style={{ left: `calc(${i - itemIndex} * (100% + ${PAGE_GAP}px))` }}
                            >
                                <ItemMedia
                                    isPrimary={i === itemIndex}
                                    isHeld={isHeld && i === itemIndex}
                                    item={items[i]}
                                />
                            </div>
                        ))}
                </div>
            </div>
            {/* The bars let touches through to the photo, and only their buttons take them. The
                top one comes last so that its open menu covers the bottom one. */}
            {isTouchscreen && (
                <div className={`${barClasses} bottom-0`} style={{ opacity: 'var(--backdrop, 1)' }}>
                    <div className={`flex justify-between px-5 py-3 ${bottomBarPadding} ${controlsClasses}`}>
                        {CAN_SHARE_FILES ? (
                            <button onClick={() => shareFiles([item])} className={buttonClasses} title='Share' aria-label='Share'>
                                <ShareIos height={30} width={30} className='text-shadow' />
                            </button>
                        ) : (
                            <button onClick={() => downloadFiles([item])} className={buttonClasses} title='Download' aria-label='Download'>
                                <Download height={30} width={30} className='text-shadow' />
                            </button>
                        )}
                        {!readonly && !isDeleted && (
                            <button
                                onClick={() => setFavorite.mutate({ itemIds: [item.itemId], value: !item.isFavorite })}
                                className={buttonClasses}
                                title={item.isFavorite ? 'Remove favorite' : 'Favorite'}
                                aria-label={item.isFavorite ? 'Remove favorite' : 'Favorite'}
                            >
                                {/* Each heart is a layer of its own, since Safari would otherwise
                                    repaint only part of the other's shadow. */}
                                <span key={item.isFavorite ? 'solid' : 'outline'} className='block will-change-transform'>
                                    {item.isFavorite
                                        ? <HeartSolid height={30} width={30} className='text-shadow' />
                                        : <Heart height={30} width={30} className='text-shadow' />}
                                </span>
                            </button>
                        )}
                        {infoButton}
                        {!readonly && !isDeleted && (
                            <button onClick={() => setShowDeleteModal(true)} className={buttonClasses} title='Delete' aria-label='Delete'>
                                <Trash height={30} width={30} className='text-shadow' />
                            </button>
                        )}
                    </div>
                </div>
            )}
            <div className={`${barClasses} top-0`} style={{ opacity: 'var(--backdrop, 1)' }}>
                <div className='flex items-start gap-3 p-3'>
                    {onClose && (
                        <div className={`flex flex-none ${controlsClasses}`}>
                            <button onClick={() => close(photoAnimationsEnabled)} className={buttonClasses} title='Close' aria-label='Close'>
                                <Xmark height={30} width={30} className='text-shadow' />
                            </button>
                        </div>
                    )}
                    <div className={`flex-auto min-w-0 select-none text-shadow ${captionClasses}`}>
                        <div className='text-base pt-0.5 truncate'>
                            {heading}
                        </div>
                        <div className='text-sm truncate'>
                            {subheading}
                        </div>
                    </div>
                    <div className={`flex flex-none gap-3 ${controlsClasses}`}>
                        {!isTouchscreen && infoButton}
                        {hasMenu && (
                            <div className='relative flex flex-none'>
                                <button
                                    onClick={() => setShowActionMenu(!showActionMenu)}
                                    className={buttonClasses}
                                    title='More'
                                    aria-label='More'
                                >
                                    <Ellipsis height={30} width={30} className='text-shadow' />
                                </button>
                                <div className='pointer-events-auto'>
                                    <ItemActionMenu
                                        items={[item]}
                                        albumId={albumId}
                                        isOpen={showActionMenu}
                                        onDismiss={() => setShowActionMenu(false)}
                                        onItemsRemoved={() => {
                                            setShowActionMenu(false);
                                            onItemRemoved?.();
                                        }}
                                        onActionCompleted={() => setShowActionMenu(false)}
                                        position='bottom'
                                        readonly={!!readonly}
                                        showCommonActions={!isTouchscreen}
                                        slideshow={hasSlideshow ? { isPlaying: slideshow, onToggle: slideshow ? stopSlideshow : startSlideshow } : undefined}
                                    />
                                </div>
                            </div>
                        )}
                    </div>
                </div>
            </div>
            <DeleteItemsModal
                items={[item]}
                isOpen={showDeleteModal}
                onCancel={() => setShowDeleteModal(false)}
                onDeleteComplete={() => {
                    setShowDeleteModal(false);
                    onItemRemoved?.();
                }}
            />
            <ItemInfoSheet
                item={item}
                isOpen={showInfoSheet}
                onDismiss={() => setShowInfoSheet(false)}
                readonly={readonly}
            />
        </div>
    );
};

function formatRelativeOrLongDateTime(date: Date | string) {
    const daysDifference = differenceInDays(date, new Date());

    if (Math.abs(daysDifference) > 6) {
        return format(date, 'EEEE LLL d yyyy');
    } else {
        return format(date, 'EEEE h:mm a');
    }
}

export default ItemPreview;
