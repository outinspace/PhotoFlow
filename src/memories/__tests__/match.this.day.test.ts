import { describe, expect, it } from 'vitest';
import { interleave, matchThisDay } from '../match.this.day';

const today = new Date(2026, 11, 30, 18);

const photo = (captureTime: string, hasCaptureDate = true) => ({ captureTime, hasCaptureDate });

// Title, then each year with the days it found.
const summary = (captureTimes: string[], on = today) => {
    const match = matchThisDay(captureTimes.map(time => photo(time)), on);
    return match && [match.title, ...match.years.map(year => [year.yearsAgo, ...year.items.map(item => item.captureTime.slice(0, 10))])];
};

describe('photos taken on this day', () => {
    it('come from every past year, most recent first', () => {
        expect(summary(['2015-12-30T09:00:00', '2025-12-30T09:00:00', '2021-12-30T23:59:00'])).toEqual([
            'On This Day', [1, '2025-12-30'], [5, '2021-12-30'], [11, '2015-12-30']
        ]);
    });

    it('leave out this year, and other days when there is an exact match', () => {
        expect(summary(['2026-12-30T09:00:00', '2025-12-29T09:00:00', '2020-12-30T00:00:00'])).toEqual([
            'On This Day', [6, '2020-12-30']
        ]);
    });

    it('are in the order they were taken within a year', () => {
        const match = matchThisDay([photo('2025-12-30T17:00:00'), photo('2025-12-30T08:00:00')], today);

        expect(match?.years[0].items.map(item => item.captureTime)).toEqual(['2025-12-30T08:00:00', '2025-12-30T17:00:00']);
    });

    it('widen to the week, across the new year, when the day itself has none', () => {
        expect(summary(['2026-01-05T09:00:00', '2022-12-24T09:00:00', '2020-12-10T09:00:00'])).toEqual([
            'Around This Day', [1, '2026-01-05'], [4, '2022-12-24']
        ]);
        expect(summary(['2025-12-30T09:00:00'], new Date(2027, 0, 3))).toEqual([
            'Around This Day', [1, '2025-12-30']
        ]);
    });

    it('widen to the month when the week has none', () => {
        expect(summary(['2020-12-10T09:00:00', '2020-07-01T09:00:00'])).toEqual([
            'Around This Time of Year', [6, '2020-12-10']
        ]);
    });

    it('never include a photo dated only by its upload', () => {
        expect(matchThisDay([photo('2025-12-30T09:00:00', false)], today)).toBeNull();
    });

    it('are none at all for a library with nothing near this date', () => {
        expect(summary(['2025-07-01T09:00:00'])).toBeNull();
        expect(summary([])).toBeNull();
    });
});

describe('interleaving years', () => {
    it('takes one from each in turn until all are used', () => {
        expect(interleave([[1, 2, 3], [10], [20, 21]])).toEqual([1, 10, 20, 2, 21, 3]);
        expect(interleave([])).toEqual([]);
    });
});
