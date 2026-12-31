import { useMemo } from 'react';
import { findSimilar } from '../search/clip';
import { groupByDay } from '../similar/group.by.day';
import { Item } from '../types';
import { useItems } from './useItems';
import { useVectors } from './useSearch';

// How alike two photos have to be. Far higher than for a search, because any two photos
// score well against each other, where a photo and a phrase never do. A starting point
// rather than a measured one: raise it if unrelated photos show up, lower it if too few do.
const MIN_SCORE = 0.7;
const RESULT_LIMIT = 200;

// 'unprocessed' is a photo the worker has not reached yet, so there is nothing to compare.
export type SimilarStatus = 'loading' | 'error' | 'unprocessed' | 'ready';

/** Photos like this one, best first, with those from the same day kept apart. */
export const useSimilarItems = (item: Item | undefined, enabled = true) => {
    const { data: libraryItems } = useItems();
    const { data: vectors, isError } = useVectors(enabled && !!item);
    const itemId = item?.itemId;

    const matches = useMemo(
        () => enabled && vectors && itemId !== undefined
            ? findSimilar(itemId, vectors, MIN_SCORE, RESULT_LIMIT)
            : undefined,
        [enabled, vectors, itemId]
    );

    const groups = useMemo(() => {
        if (!item || !matches) return { sameDay: [], otherDays: [] };

        const itemsById = new Map(libraryItems.map(candidate => [candidate.itemId, candidate]));
        const found = matches
            .map(match => itemsById.get(match.itemId))
            .filter((match): match is Item => !!match);

        return groupByDay(item, found);
    }, [item, matches, libraryItems]);

    let status: SimilarStatus = 'ready';
    if (matches === null) status = 'unprocessed';
    else if (!matches) status = isError ? 'error' : 'loading';

    return { status, ...groups };
};
