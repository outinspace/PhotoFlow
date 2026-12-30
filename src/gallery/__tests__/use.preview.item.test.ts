import { describe, expect, it } from 'vitest';
import { itemIdAfterRemoval } from '../use.preview.item';

const items = [{ itemId: 1 }, { itemId: 2 }, { itemId: 3 }];

describe('which photo follows one that is removed', () => {
    it('is the next one', () => {
        expect(itemIdAfterRemoval(items, 0)).toBe(2);
        expect(itemIdAfterRemoval(items, 1)).toBe(3);
    });

    it('is the previous one at the end, rather than starting over', () => {
        expect(itemIdAfterRemoval(items, 2)).toBe(2);
    });

    it('is nothing when it was the only one', () => {
        expect(itemIdAfterRemoval([{ itemId: 1 }], 0)).toBeNull();
    });
});
