import { describe, expect, it } from 'vitest';
import { edgeScrollSpeed } from '../use.drag.selection';

describe('scrolling while dragging a selection', () => {
    it('stays still in the middle', () => {
        expect(edgeScrollSpeed(400, 800)).toBe(0);
    });

    it('goes towards the nearer edge, faster the closer it is', () => {
        expect(edgeScrollSpeed(10, 800)).toBeLessThan(edgeScrollSpeed(60, 800));
        expect(edgeScrollSpeed(60, 800)).toBeLessThan(0);
        expect(edgeScrollSpeed(790, 800)).toBeGreaterThan(edgeScrollSpeed(740, 800));
        expect(edgeScrollSpeed(740, 800)).toBeGreaterThan(0);
    });

    it('has a top speed beyond the edge', () => {
        expect(edgeScrollSpeed(-500, 800)).toBe(edgeScrollSpeed(0, 800));
    });
});
