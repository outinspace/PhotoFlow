// Where each tab was left, so that coming back to one picks up where it was. Only within the
// session: a fresh launch starts every tab from its beginning, the way an app does.

interface Place {
    // The full address, which is where the gallery keeps its position and filters and
    // where search keeps what was searched for.
    href?: string;
    scroll: Record<string, { top: number; left: number }>;
}

interface MapCamera {
    center: [number, number];
    zoom: number;
}

const places = new Map<string, Place>();
let mapCamera: MapCamera | null = null;

const placeFor = (route: string) => {
    let place = places.get(route);
    if (!place) {
        place = { scroll: {} };
        places.set(route, place);
    }
    return place;
};

export const rememberHref = (route: string, search: string) => {
    // A photo that was open belongs to the visit, not to the tab.
    const params = new URLSearchParams(search);
    params.delete('previewItemId');
    const query = params.toString();
    placeFor(route).href = query ? `${route}?${query}` : route;
};

export const hrefFor = (route: string) => places.get(route)?.href ?? route;

export const rememberMapCamera = (camera: MapCamera) => { mapCamera = camera; };
export const rememberedMapCamera = () => mapCamera;

/** Everything here describes one person's library, so it goes when they log out. */
export const forgetPlaces = () => {
    places.clear();
    mapCamera = null;
};

// Scrolling elements are told apart by this attribute, and the page itself goes without one.
const scrollKey = (element: Element) => element.getAttribute('data-keep-scroll') ?? 'page';

/**
 * Puts a tab's scrolling elements back where they were and keeps track of them from there.
 * `page` is the element the whole page scrolls in.
 */
export const keepScroll = (route: string, page: HTMLElement) => {
    const { scroll } = placeFor(route);

    for (const element of [page, ...page.querySelectorAll('[data-keep-scroll]')]) {
        const saved = scroll[scrollKey(element)];
        if (saved) {
            element.scrollTop = saved.top;
            element.scrollLeft = saved.left;
        }
    }

    const save = (event: Event) => {
        const element = event.target as Element;
        if (element === page || element.hasAttribute('data-keep-scroll')) {
            scroll[scrollKey(element)] = { top: element.scrollTop, left: element.scrollLeft };
        }
    };

    // Scroll events do not bubble, but they can be caught on the way down.
    page.addEventListener('scroll', save, { capture: true, passive: true });
    return () => page.removeEventListener('scroll', save, { capture: true });
};

export const scrollToTop = (page: HTMLElement) => {
    for (const element of [page, ...page.querySelectorAll('[data-scrolls-to-top]')]) {
        element.scrollTo({ top: 0, behavior: 'smooth' });
    }
};
