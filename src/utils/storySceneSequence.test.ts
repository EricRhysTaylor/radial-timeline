import { describe, expect, it } from 'vitest';
import type { TimelineItem } from '../types';
import { buildStorySceneSequence } from './sceneHelpers';

const scene = (title: string, subplot: string, actNumber: number, extra: Partial<TimelineItem> = {}) =>
    ({ title, path: `Book/${title}.md`, subplot, actNumber, itemType: 'Scene', ...extra } as TimelineItem);
const titles = (items: TimelineItem[]) => items.map(item => item.title);
const book = { sortByWhen: false, isSagaScope: false };

describe('the story order Progress steps through', () => {
    it('holds every subplot\'s scenes once, in manuscript order', () => {
        // Progress draws each subplot on its own ring; the outer ring holds the main plot only.
        const items = [
            scene('15 Epilogue', 'Main Plot', 3),
            scene('2 Discourses', 'Investigation', 1),
            scene('10 Lodge', 'Backstory', 2),
            scene('1 Warning', 'Investigation', 1),
            scene('10 Lodge', 'Investigation', 2),
        ];
        expect(titles(buildStorySceneSequence(items, book))).toEqual(['1 Warning', '2 Discourses', '10 Lodge', '15 Epilogue']);
    });

    it('leaves out beats, backdrops and front matter', () => {
        const items = [
            scene('1 Warning', 'Investigation', 1),
            scene('1.01 The Case Arrives', 'Main Plot', 1, { itemType: 'Beat' }),
            scene('The War', 'Main Plot', 1, { itemType: 'Backdrop' }),
            scene('0 Title page', 'Main Plot', 1, { itemType: 'Frontmatter' }),
        ];
        expect(titles(buildStorySceneSequence(items, book))).toEqual(['1 Warning']);
    });

    it('goes book by book in a saga', () => {
        const items = [
            scene('1 Second book', 'Main Plot', 1, { bookIndex: 1 }),
            scene('9 First book', 'Main Plot', 3, { bookIndex: 0 }),
        ];
        expect(titles(buildStorySceneSequence(items, { sortByWhen: false, isSagaScope: true }))).toEqual(['9 First book', '1 Second book']);
    });
});
