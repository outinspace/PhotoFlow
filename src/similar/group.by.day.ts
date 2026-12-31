import { isSameDay } from 'date-fns';
import { Item } from '../types';

type Dated = Pick<Item, 'captureTime' | 'hasCaptureDate'>;

// The closest matches to a photo tend to be the others taken in the same few minutes, and
// mixed in with the rest they would bury the ones worth finding.
export const groupByDay = <T extends Dated>(source: Dated, matches: T[]) => {
    const sameDay: T[] = [];
    const otherDays: T[] = [];

    for (const match of matches) {
        // A photo with no date of its own carries its upload time instead, and being
        // uploaded together says nothing about when two photos were taken.
        const together = source.hasCaptureDate && match.hasCaptureDate
            && isSameDay(source.captureTime, match.captureTime);

        (together ? sameDay : otherDays).push(match);
    }

    return { sameDay, otherDays };
};
