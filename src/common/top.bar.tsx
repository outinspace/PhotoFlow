import { useRouter } from '@tanstack/react-router';
import { ArrowLeft } from 'iconoir-react';
import { Fragment, ReactNode } from 'react';

interface TopBarButton {
    icon: any;
    label: string;
    className?: string;
    onClick: Function;
    children?: ReactNode;
}

interface Props {
    title: string;
    rightButtons?: TopBarButton[];
    onTitleClick?: Function;
    hideBack?: boolean;
}

export const TopBar = ({ title, rightButtons, onTitleClick, hideBack }: Props) => {
    const { history } = useRouter();

    return (
        // Sticky so a page that scrolls its whole body keeps the bar. Most pages put
        // it outside their scrolling element instead, where this is simply inert.
        //
        // The sides are equally wide whatever they hold, and never narrower than one
        // button, which is what keeps the title in the middle of the screen.
        <div className='sticky top-0 z-10 grid grid-cols-[1fr_minmax(0,auto)_1fr] gap-x-2 items-center bg-white px-2 py-1 min-h-14 border-b border-slate-200'>
            <div className='flex min-w-10'>
                {!hideBack && (
                    <button
                        className='hover:bg-slate-200 rounded p-2 cursor-pointer'
                        onClick={() => history.go(-1)}
                        title='Back'
                        aria-label='Back'
                    >
                        <ArrowLeft className='size-6 text-sky-500' />
                    </button>
                )}
            </div>
            <div
                className='font-bold text-slate-900 truncate'
                onClick={() => onTitleClick?.()}
            >
                {title}
            </div>
            <div className='flex min-w-10 justify-end'>
                {rightButtons?.map((btn, i) => (
                    // Beside the button, not inside it: a tap in a menu would bubble up
                    // to the button and open the menu again as it closed.
                    <Fragment key={i}>
                        <button
                            className='ml-2 p-2 hover:bg-slate-200 rounded text-slate-500 cursor-pointer'
                            onClick={() => btn.onClick()}
                            title={btn.label}
                            aria-label={btn.label}
                        >
                            <btn.icon className={`size-6 ${btn.className}`} />
                        </button>
                        {btn.children}
                    </Fragment>
                ))}
            </div>
        </div>
    );
}
