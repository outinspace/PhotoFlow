import { describe, expect, it } from 'vitest';
import { findSimilar } from '../../search/clip';
import { groupByDay } from '../group.by.day';

// Unit vectors, so the score between two is the cosine of the angle between them.
const at = (itemId: number, degrees: number) => ({
    itemId,
    vector: Float32Array.from([Math.cos(degrees * Math.PI / 180), Math.sin(degrees * Math.PI / 180)])
});
const ids = (results: { itemId: number }[] | null) => results?.map(result => result.itemId);

describe('findSimilar', () => {
    const library = [at(1, 0), at(2, 40), at(3, 10), at(4, 90)];

    it('puts the closest first, and leaves out the photo itself and anything unlike it', () => {
        expect(ids(findSimilar(1, library, 0.7, 10))).toEqual([3, 2]);
    });

    it('fills the limit without counting the photo itself', () => {
        expect(ids(findSimilar(1, library, 0.7, 1))).toEqual([3]);
    });

    it('tells a photo with no vector from one with no matches', () => {
        expect(findSimilar(99, library, 0.7, 10)).toBeNull();
        expect(findSimilar(4, library, 0.7, 10)).toEqual([]);
    });
});

describe('groupByDay', () => {
    const photo = (itemId: number, captureTime: string, hasCaptureDate = true) => ({ itemId, captureTime, hasCaptureDate });
    const source = photo(1, '2025-07-12T20:10:00');

    it('keeps the same day apart, each side still best first', () => {
        const { sameDay, otherDays } = groupByDay(source, [
            photo(2, '2025-07-12T20:11:00'),
            photo(3, '2024-08-01T20:00:00'),
            photo(4, '2025-07-12T06:00:00'),
            photo(5, '2025-07-13T00:01:00')
        ]);

        expect(ids(sameDay)).toEqual([2, 4]);
        expect(ids(otherDays)).toEqual([3, 5]);
    });

    it('does not take being uploaded together for being taken together', () => {
        const undated = photo(2, '2025-07-12T20:11:00', false);
        expect(ids(groupByDay(source, [undated]).otherDays)).toEqual([2]);
        expect(ids(groupByDay({ ...source, hasCaptureDate: false }, [photo(3, source.captureTime)]).otherDays)).toEqual([3]);
    });
});
