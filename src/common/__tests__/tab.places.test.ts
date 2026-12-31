import { beforeEach, describe, expect, it } from 'vitest';
import { forgetPlaces, hrefFor, rememberHref } from '../tab.places';

describe('where a tab was left', () => {
    beforeEach(forgetPlaces);

    it('is its beginning until it has been visited', () => {
        expect(hrefFor('/gallery')).toBe('/gallery');
    });

    it('keeps the position and filters', () => {
        rememberHref('/gallery', '?anchorItemId=12&year=2024');
        expect(hrefFor('/gallery')).toBe('/gallery?anchorItemId=12&year=2024');
        expect(hrefFor('/search')).toBe('/search');
    });

    it('does not reopen a photo that was being viewed', () => {
        rememberHref('/gallery', '?previewItemId=3');
        expect(hrefFor('/gallery')).toBe('/gallery');
    });

    it('is forgotten on logging out', () => {
        rememberHref('/gallery', '?year=2024');
        forgetPlaces();
        expect(hrefFor('/gallery')).toBe('/gallery');
    });
});
