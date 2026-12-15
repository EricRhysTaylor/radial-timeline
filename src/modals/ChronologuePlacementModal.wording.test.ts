import { describe, expect, it } from 'vitest';
import { t } from '../i18n';

// A scene on Mars with an empty When is shown beside a dated scene, and moves with it.
// The placement window must not tell the author it has a When.
describe('the placement window names scenes Chronologue can’t place without claiming a When', () => {
    it('for one scene', () => {
        const text = t('ui.chronologuePlacementModal.unplacedOneMoves', { title: '19 Postcard' });
        expect(text).toBe('“19 Postcard” can’t be placed in time, so it is shown beside this scene. It moves too, and its When stays as you wrote it.');
    });

    it('for several scenes', () => {
        const text = t('ui.chronologuePlacementModal.unplacedManyMove', { scenes: '2 scenes', list: '“18 Morning Edition”, “19 Postcard”' });
        expect(text).not.toMatch(/ha(s|ve) a When/);
        expect(text).toContain('2 scenes can’t be placed in time');
    });
});
