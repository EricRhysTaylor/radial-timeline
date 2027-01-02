import { beforeEach, describe, expect, it, vi } from 'vitest';
import { FakeElement } from '../../tests/mocks/fakeDom';
import type RadialTimelinePlugin from '../main';
import { openManuscriptReview } from '../manuscriptReview/Review';
import { importNotice } from './importNotice';

vi.mock('../manuscriptReview/Review', () => ({ openManuscriptReview: vi.fn() }));
vi.mock('../utils/noticeFragment', () => ({ noticeFragment: () => fragment }));
vi.mock('../../tests/mocks/obsidian', async original => {
    const { FakeButton } = await import('../../tests/mocks/fakeDom');
    return { ...await original<typeof import('obsidian')>(), ButtonComponent: FakeButton,
        Notice: class { hide() {} } };
});

const fragment = new FakeElement();

describe('Manuscript Review shortcut in the confirmation', () => {
    beforeEach(() => {
        fragment.empty();
        vi.clearAllMocks();
    });

    function setup() {
        const active = { id: 'one', sourceFolder: 'First' };
        const plugin = { settings: { books: [active] }, getActiveBook: () => active };
        return { active, plugin: plugin as unknown as RadialTimelinePlugin }; // SAFE: currentBook reads only the active book and settings.
    }

    it('waits for an explicit click before opening the imported book', async () => {
        const { plugin } = setup();
        importNotice(plugin, 'First', 'Saved');
        expect(openManuscriptReview).not.toHaveBeenCalled();
        await fragment.buttons[0].click();
        expect(openManuscriptReview).toHaveBeenCalledWith(plugin);
    });

    it('offers no shortcut for another folder', () => {
        importNotice(setup().plugin, 'Elsewhere', 'Saved');
        expect(fragment.buttons).toHaveLength(0);
    });

    it.each([{ id: 'two' }, { sourceFolder: 'Moved' }])('rejects stale clicks after %o', async change => {
        const { active, plugin } = setup();
        importNotice(plugin, 'First', 'Saved');
        Object.assign(active, change);
        await fragment.buttons[0].click();
        expect(openManuscriptReview).not.toHaveBeenCalled();
    });
});
