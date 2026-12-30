import { useState, useEffect, useMemo } from 'react';
import { Item } from '../types';
import { MediaImage } from '../common/media.image';

interface Props {
    items: Item[];
    onClick?: (currentIndex: number) => void;
    width?: string | number;
    fullWidth?: boolean;
    animate?: boolean;
    // Describes the photo on show, in the corner opposite the count.
    labelFor?: (item: Item) => string;
}

export const ItemStack = ({ items, onClick, width = '300px', fullWidth = false, animate = false, labelFor }: Props) => {
    const randomItemIndex = useMemo(() => {
        if (items.length === 0) {
            return 0;
        }

        const favoritedItems = items.filter(item => item.isFavorite);

        if (favoritedItems.length > 0) {
            const firstFavorite = favoritedItems[0];
            return items.findIndex(item => item.itemId === firstFavorite.itemId);
        }

        return Math.floor(Math.random() * items.length);
    }, [items]);

    const [currentImageIndex, setCurrentImageIndex] = useState(!animate ? randomItemIndex : 0);

    // Update random index when items change in static mode
    useEffect(() => {
        if (!animate && items.length > 0) {
            const favoritedItems = items.filter(item => item.isFavorite);

            let newRandomIndex: number;
            if (favoritedItems.length > 0) {
                const firstFavorite = favoritedItems[0];
                newRandomIndex = items.findIndex(item => item.itemId === firstFavorite.itemId);
            } else {
                newRandomIndex = Math.floor(Math.random() * items.length);
            }

            setCurrentImageIndex(newRandomIndex);
        }
    }, [animate, items]);

    // Auto-rotate images every second (only if animate is true)
    useEffect(() => {
        if (!animate || items.length <= 1) return;

        const interval = setInterval(() => {
            setCurrentImageIndex((prevIndex) => 
                (prevIndex + 1) % items.length
            );
        }, 2000);

        return () => clearInterval(interval);
    }, [animate, items.length]);

    if (items.length === 0) {
        return null;
    }

    // The list can shrink while this is on screen, when a photo in it is deleted.
    const activeIndex = currentImageIndex % items.length;

    // Render three images: previous, current, and next (for smooth transitions)
    // Use stable React keys (itemId) so React reuses DOM elements
    const getIndex = (offset: number) => {
        if (items.length === 1) return 0;
        return (activeIndex + offset + items.length) % items.length;
    };

    const prevIndex = getIndex(-1);
    const nextIndex = getIndex(1);
    const indicesToRender = !animate || items.length === 1
        ? [activeIndex]
        : [...new Set([prevIndex, activeIndex, nextIndex])]; // With two photos, previous and next are the same one

    return (
        <div 
            className={`relative hover:opacity-90 ${fullWidth ? '' : 'flex-shrink-0'}`}
            onClick={() => onClick?.(activeIndex)}
        >
            <div className="relative w-full max-w-200 rounded-2xl overflow-hidden bg-black" style={{ aspectRatio: '16/9', width: fullWidth ? '100%' : width }}>
                {indicesToRender.map((index) => {
                    const item = items[index];
                    const isActive = index === activeIndex;
                    const imageFile = item.files.find(_ => _.contentType.startsWith('image'));

                    return (
                        <div key={item.itemId} className="absolute inset-0 w-full h-full">
                            <MediaImage
                                source={item.primaryFile.tileImageSource}
                                alt=""
                                className="w-full h-full object-cover"
                                style={{
                                    position: 'absolute',
                                    inset: 0,
                                    zIndex: 1,
                                    opacity: isActive ? 1 : 0,
                                    transition: !animate ? 'none' : 'opacity 0.5s ease-in-out',
                                }}
                            />
                            <MediaImage
                                source={imageFile?.previewSource}
                                alt=""
                                className="w-full h-full object-cover"
                                style={{
                                    position: 'absolute',
                                    inset: 0,
                                    zIndex: 2,
                                    opacity: isActive ? 1 : 0,
                                    transition: !animate ? 'none' : 'opacity 0.5s ease-in-out',
                                }}
                            />
                            {/* Fades with its own photo, so it never describes the other one. */}
                            {labelFor && (
                                <div
                                    className="absolute bottom-4 left-4 bg-black/50 text-white px-3 py-1 rounded-full text-sm font-medium"
                                    style={{
                                        zIndex: 3,
                                        opacity: isActive ? 1 : 0,
                                        transition: !animate ? 'none' : 'opacity 0.5s ease-in-out',
                                    }}
                                >
                                    {labelFor(item)}
                                </div>
                            )}
                        </div>
                    );
                })}
                <div
                    className="absolute bottom-4 right-4 bg-black/50 text-white px-3 py-1 rounded-full text-sm font-medium"
                    style={{ zIndex: 3 }}
                >
                    {items.length} {items.length === 1 ? 'photo' : 'photos'}
                </div>
            </div>
        </div>
    );
};

