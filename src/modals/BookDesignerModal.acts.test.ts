/*
 * Scene Builder keeps to the acts of the book it writes into: a layout, or a
 * switch to another book, can ask for more acts than that book has.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { App } from 'obsidian';
import { FakeElement, notices, resetFakeDom } from '../../tests/mocks/fakeDom';
import type RadialTimelinePlugin from '../main';
import { DEFAULT_SETTINGS } from '../settings/defaults';
import { getConfiguredActCount } from '../utils/acts';
import { changeBookSetup, syncBookSetups } from '../utils/bookSetup';

vi.mock('../../tests/mocks/obsidian', async original => {
    const dom = await import('../../tests/mocks/fakeDom');
    class ToggleComponent { setValue() { return this; } setDisabled() { return this; } onChange() { return this; } }
    class ButtonComponent extends dom.FakeButton {
        onClick(run: () => unknown): this { this.buttonEl.onclick = run; return super.onClick(run); }
    }
    return { ...await original<typeof import('../../tests/mocks/obsidian')>(), Modal: dom.FakeModal, ButtonComponent, Notice: dom.FakeNotice, ToggleComponent, setIcon: vi.fn() };
});
vi.mock('../utils/domTooltip', () => ({ setAccessibleLabel: (el: unknown) => el, setTooltip: vi.fn() }));
vi.mock('./sceneBuilderWheel', () => ({ drawBuilderWheel: vi.fn(), plotColor: () => '#000000' }));

import { BookDesignerModal } from './BookDesignerModal';

type Clickable = FakeElement & { onclick?: () => unknown };
declare module '../../tests/mocks/fakeDom' { interface FakeElement { onclick?: () => unknown } }

function open() {
    const settings = {
        ...DEFAULT_SETTINGS, activeBookId: 'five',
        books: [{ id: 'five', title: 'Hamlet', sourceFolder: 'Hamlet' }, { id: 'three', title: 'Emma', sourceFolder: 'Emma' }],
    };
    syncBookSetups(settings, 'five');
    changeBookSetup(settings, 'five', { actCount: 5 });
    const create = vi.fn(async () => undefined);
    const app = { vault: { getMarkdownFiles: () => [], getAbstractFileByPath: () => null, create, createFolder: vi.fn(async () => undefined) }, metadataCache: { getFileCache: () => null } };
    const plugin = { app, settings, saveSettings: vi.fn(async () => undefined), onSettingChanged: vi.fn() };
    const modal = new BookDesignerModal(app as unknown as App, plugin as unknown as RadialTimelinePlugin); // SAFE: the members Scene Builder reads before it writes
    modal.open();
    const content = modal.contentEl as unknown as FakeElement; // SAFE: FakeModal's own element
    const press = (label: string): unknown => {
        const hit = content.all().find(el => el.tag === 'button' && el.content === label) as Clickable | undefined;
        if (!hit?.onclick) throw new Error(`No "${label}" button.`);
        return hit.onclick();
    };
    const switchTo = (id: string): void => {
        const book = content.all().find(el => el.tag === 'select') as (FakeElement & { onchange?: () => void }) | undefined;
        if (!book?.onchange) throw new Error('No book menu.');
        book.value = id;
        book.onchange();
    };
    return { settings, create, content, press, switchTo };
}

const tooMany = 'This book has 3 acts. Turn off the higher ones, or give the book more.';

describe('Scene Builder in a vault whose books have different acts', () => {
    beforeEach(() => resetFakeDom());

    it('writes nothing in an act the book doesn’t have, and says how to put it right', async () => {
        const { create, content, press, switchTo } = open();
        press('5');
        expect(content.content).not.toContain(tooMany);
        switchTo('three');
        expect(content.content).toContain(tooMany);
        press('Create 30 sketches');
        await Promise.resolve();
        expect(notices).toEqual([tooMany]);
        expect(create).not.toHaveBeenCalled();
        press('5');
        expect(content.content).not.toContain(tooMany);
    });

    it('can give the book the acts instead, and leaves the other book alone', async () => {
        const { settings, content, press, switchTo } = open();
        press('4');
        switchTo('three');
        press('Give this book 4 acts');
        await vi.waitFor(() => expect(content.content).not.toContain(tooMany));
        expect(getConfiguredActCount(settings, 'three')).toBe(4);
        expect(getConfiguredActCount(settings, 'five')).toBe(5);
    });
});
