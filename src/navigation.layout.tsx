import { useRouter, useRouterState } from '@tanstack/react-router';
import { Map, Menu, ViewGrid, Flower, Search } from 'iconoir-react';
import { IS_STANDALONE } from './common/browser.utils';
import { InstallPrompt } from './common/install.prompt';
import { SyncBanner } from './common/sync.banner';
import { isConfigured } from './storage/config';
import { flushGridAnchor } from './gallery/use.grid.anchor';
import { hrefFor, keepScroll, rememberHref, scrollToTop } from './common/tab.places';
import { ReactNode, useEffect, useLayoutEffect, useRef } from 'react';

export const options = [
    {
        name: 'Gallery',
        route: '/gallery',
        icon: ViewGrid
    },
    {
        name: 'Search',
        route: '/search',
        icon: Search
    },
    {
        name: 'Map',
        route: '/map',
        icon: Map
    },
    {
        name: 'Memories',
        route: '/memories',
        icon: Flower
    },
    {
        name: 'Menu',
        route: '/menu',
        icon: Menu
    }
];

const isTab = (pathname: string) => options.some(option => option.route === pathname);

// Tabs whose address says where they were left. The map's only ever names a photo it was
// opened to show, and it keeps its own camera.
const addressedTabs = ['/gallery', '/search'];

export const NavigationLayout = ({ children }: { children: ReactNode }) => {
    const routerState = useRouterState();
    const router = useRouter();

    const safeAreaPadding = IS_STANDALONE ? 'pb-10 md:pb-2' : '';

    const pageRef = useRef<HTMLDivElement>(null);
    const { pathname, searchStr } = routerState.location;

    useLayoutEffect(() => {
        if (isTab(pathname)) {
            return keepScroll(pathname, pageRef.current!);
        }
    }, [pathname]);

    // Followed as it changes rather than read on the way out, because a tab is also left
    // through links inside it.
    useEffect(() => {
        if (addressedTabs.includes(pathname)) {
            rememberHref(pathname, searchStr);
        }
    }, [pathname, searchStr]);

    const openTab = (route: string) => {
        if (route === pathname) {
            scrollToTop(pageRef.current!);
            return;
        }

        flushGridAnchor();
        if (addressedTabs.includes(pathname)) {
            rememberHref(pathname, window.location.search);
        }
        router.history.push(hrefFor(route));
    };

    useEffect(() => {
        if (!isConfigured()) {
            router.navigate({ to: '/connect' });
        }
    }, []);

    return (
        <div className="flex flex-auto flex-col md:flex-row max-w-full">
            {/* Desktop: Vertical sidebar */}
            <div className='hidden md:flex flex-none flex-col bg-slate-50 border-r border-slate-200 p-2 w-24 transition-all'>
                {options.map(option => (
                    <div
                        key={option.route}
                        onClick={() => openTab(option.route)}
                        className={`flex flex-col w-full transition-all hover:bg-slate-100 active:bg-slate-300 rounded-md mb-2 last:mb-0 items-center justify-center ${routerState.location.pathname === option.route && 'bg-slate-200 font-bold text-sky-500'}`}
                    >
                        <div className='p-3 flex flex-col items-center text-xs'>
                            <option.icon className='mb-1 h-5' />
                            {option.name}
                        </div>
                    </div>
                ))}
            </div>
            <div ref={pageRef} className='flex flex-auto flex-col' style={{ overflow: 'auto' }}>
                <InstallPrompt />
                <SyncBanner />
                {children}
            </div>
            {/* Mobile: Horizontal bottom bar */}
            <div className={'md:hidden flex-none flex bg-slate-50 border-t border-slate-200 p-2 transition-all ' + safeAreaPadding}>
                {options.map(option => (
                    <div
                        key={option.route}
                        onClick={() => openTab(option.route)}
                        className={`flex-1 basis-0 flex transition-all hover:bg-slate-100 active:bg-slate-300 rounded-md mr-2 last:mr-0 justify-center ${routerState.location.pathname === option.route && 'bg-slate-200 font-bold text-sky-500'}`}
                    >
                        <div className='p-3 flex flex-col items-center text-xs'>
                            <option.icon className='mb-1 h-5' />
                            {option.name}
                        </div>
                    </div>
                ))}
            </div>
        </div>
    );
};

