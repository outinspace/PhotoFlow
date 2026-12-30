import { differenceInCalendarDays, parseISO, subYears } from 'date-fns';
import { Item } from '../types';

export interface PastYear<T> {
    yearsAgo: number;
    items: T[];
}

export interface ThisDay<T> {
    title: string;
    // Most recent year first, and the photos within each in the order they were taken.
    years: PastYear<T>[];
}

type Dated = Pick<Item, 'captureTime' | 'hasCaptureDate'>;

// Tried in turn, and the first that finds anything in any year is used, so the page has
// something to show on a day when no photo was ever taken.
const WINDOWS = [
    { title: 'On This Day', days: 0 },
    { title: 'Around This Day', days: 7 },
    { title: 'Around This Time of Year', days: 30 }
];

const DAYS_PER_YEAR = 365.2425;
const MS_PER_DAY = 24 * 60 * 60 * 1000;

export const matchThisDay = <T extends Dated>(items: T[], today: Date): ThisDay<T> | null => {
    const nearby: { item: T; yearsAgo: number; daysAway: number }[] = [];
    const widest = WINDOWS[WINDOWS.length - 1].days;

    for (const item of items) {
        // Without a capture date the upload time is standing in for one, and that says
        // nothing about the day the photo was taken.
        if (!item.hasCaptureDate) {
            continue;
        }

        // Counted to the nearest anniversary rather than from the calendar year, so early
        // January still counts as close to a day in late December.
        const captured = parseISO(item.captureTime);
        const daysAgo = (today.getTime() - captured.getTime()) / MS_PER_DAY;
        const yearsAgo = Math.round(daysAgo / DAYS_PER_YEAR);
        if (yearsAgo < 1) {
            continue;
        }

        // Most of a library is nowhere near this date, and calendar arithmetic is slow
        // enough to notice over all of it. The margin covers leap days and clock changes.
        if (Math.abs(daysAgo - yearsAgo * DAYS_PER_YEAR) > widest + 3) {
            continue;
        }

        const daysAway = Math.abs(differenceInCalendarDays(captured, subYears(today, yearsAgo)));
        if (daysAway <= widest) {
            nearby.push({ item, yearsAgo, daysAway });
        }
    }

    for (const { title, days } of WINDOWS) {
        const byYear = new Map<number, T[]>();
        for (const { item, yearsAgo, daysAway } of nearby) {
            if (daysAway <= days) {
                const year = byYear.get(yearsAgo);
                if (year) {
                    year.push(item);
                } else {
                    byYear.set(yearsAgo, [item]);
                }
            }
        }

        if (byYear.size > 0) {
            const years = [...byYear]
                .sort(([a], [b]) => a - b)
                .map(([yearsAgo, items]) => ({
                    yearsAgo,
                    items: items.sort((a, b) => a.captureTime.localeCompare(b.captureTime))
                }));

            return { title, years };
        }
    }

    return null;
};

// One from each list in turn, so a year with hundreds of photos does not crowd out a
// year with two.
export const interleave = <T>(lists: T[][]): T[] => {
    const longest = Math.max(0, ...lists.map(list => list.length));

    return Array.from({ length: longest }, (_, index) => lists.filter(list => index < list.length).map(list => list[index])).flat();
};
