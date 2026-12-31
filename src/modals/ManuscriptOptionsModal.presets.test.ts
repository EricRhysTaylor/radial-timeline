import { Platform, type App } from 'obsidian';
import { describe, expect, it, vi } from 'vitest';
import { ManuscriptOptionsModal } from './ManuscriptOptionsModal';
import type { RadialTimelineSettings } from '../types';
import { buildModalExportProfile, type ModalExportProfile } from '../utils/exportProfileModel';
import { migratePublishingModelState, normalizeExportProfile } from '../utils/publishingMigration';

interface PresetHarness {
    plugin: { settings: RadialTimelineSettings; saveSettings: () => Promise<void> };
    exportProfiles: ModalExportProfile[];
    selectedExportProfileId: string | null;
    selectedExportProfile: ModalExportProfile;
    defaultExportProfile: ModalExportProfile;
    refreshTemplateDropdown: () => void;
    updateExportProfileSummary: () => void;
    deleteTemplate: (id: string) => Promise<void>;
    refreshExportProfileState: () => void;
    getActiveBookPublishingPreferences: () => { bookId: string; defaultExportProfileId?: string };
    buildLiveProfile: () => ModalExportProfile;
    lastUsedPresetId: string | null;
}

function harness(fail = false) {
    const preset = normalizeExportProfile({ id: 'remove', name: 'Remove', templateProfileId: 'layout', usageContext: 'novel' });
    const retained = normalizeExportProfile({ id: 'keep', name: 'Keep', templateProfileId: 'layout', usageContext: 'novel' });
    const settings = {
        books: [{ id: 'a', title: 'A', sourceFolder: 'A' }, { id: 'b', title: 'B', sourceFolder: 'B' }],
        activeBookId: 'a', pandocLayouts: [],
        exportProfiles: [preset, retained], lastUsedExportProfileId: preset.id,
        bookPublishingPreferences: [
            { bookId: 'a', defaultExportProfileId: preset.id, lastUsedExportProfileId: preset.id, profileOverrides: {} },
            { bookId: 'b', defaultExportProfileId: retained.id, lastUsedExportProfileId: preset.id },
        ],
    } as unknown as RadialTimelineSettings;
    const modal = Object.create(ManuscriptOptionsModal.prototype) as PresetHarness;
    const save = vi.fn(async () => {
        Object.assign(settings, migratePublishingModelState(settings));
        if (fail) throw new Error('QA write denied');
    });
    Object.assign(modal, {
        plugin: { settings, saveSettings: save },
        exportProfiles: [preset, retained].map(profile => buildModalExportProfile(profile, [])),
        selectedExportProfileId: preset.id, selectedExportProfile: buildModalExportProfile(preset, []),
        defaultExportProfile: buildModalExportProfile(retained, []),
        refreshTemplateDropdown: vi.fn(), updateExportProfileSummary: vi.fn(),
    });
    return { modal, settings, save };
}

describe('export preset persistence', () => {
    it('deletes the preset and all book assignments in one save', async () => {
        const { modal, settings, save } = harness();
        await modal.deleteTemplate('remove');
        expect(save).toHaveBeenCalledTimes(1);
        expect(settings.exportProfiles?.map(profile => profile.id)).toEqual(['keep']);
        expect(settings.bookPublishingPreferences?.[0]?.defaultExportProfileId).toBeUndefined();
        expect(settings.bookPublishingPreferences?.[1]?.defaultExportProfileId).toBe('keep');
        expect(settings.bookPublishingPreferences?.map(book => book.lastUsedExportProfileId)).toEqual([undefined, undefined]);
        expect(settings.lastUsedExportProfileId).toBeUndefined();
        expect(modal.selectedExportProfileId).toBeNull();
    });

    it('retains the saved preset and assignments when persistence rejects', async () => {
        const { modal, settings } = harness(true);
        const before = structuredClone(settings);
        await expect(modal.deleteTemplate('remove')).rejects.toThrow('QA write denied');
        expect(settings.exportProfiles).toEqual(before.exportProfiles);
        expect(settings.bookPublishingPreferences).toEqual(before.bookPublishingPreferences);
        expect(settings.lastUsedExportProfileId).toBe('remove');
        expect(modal.selectedExportProfileId).toBe('remove');
    });

    it('does not load a global preset ahead of another book\'s explicit default', () => {
        const { modal } = harness();
        modal.getActiveBookPublishingPreferences = () => ({ bookId: 'b', defaultExportProfileId: 'keep' });
        modal.buildLiveProfile = () => modal.defaultExportProfile;
        modal.refreshExportProfileState();
        expect(modal.lastUsedPresetId).toBeNull();
    });
});

it('keeps a tablet export choice independent from the synced desktop preference', () => {
    const modal = Object.assign(Object.create(ManuscriptOptionsModal.prototype), {
        desktop: false, updateWordCounts: true, tabletWordCounts: false
    });
    expect(modal.exportWordCounts).toBe(false);
    modal.exportWordCounts = true;
    expect(modal.exportWordCounts).toBe(true);
    modal.exportWordCounts = false;
    expect(modal.updateWordCounts).toBe(true);
    modal.desktop = true;
    expect(modal.exportWordCounts).toBe(true);
});

it.each(['pdf', 'docx'])('protects a desktop-only %s default before any previous use', async outputFormat => {
    const prefs = { bookId: 'b', defaultExportProfileId: 'work', lastUsedExportProfileSnapshot: undefined };
    const modal = Object.assign(Object.create(ManuscriptOptionsModal.prototype), {
        desktop: false, getActiveBookPublishingPreferences: () => prefs,
        findTemplateById: (id?: string) => id === 'work' ? { outputFormat, exportType: 'manuscript' } : undefined,
    });
    expect(modal.bookLastUsedBelongsToComputer()).toBe(true);
    await modal.persistCurrentSnapshot();
    expect(prefs.lastUsedExportProfileSnapshot).toBeUndefined();
    Object.assign(prefs, { lastUsedExportProfileSnapshot: { outputFormat: 'markdown' } });
    expect(modal.bookLastUsedBelongsToComputer()).toBe(false);
});

describe.each(['pdf', 'docx', 'markdown'] as const)('tablet preset after a %s export', outputFormat => {
    it.each([true, false])('carries the computer preference (%s) through restore, save and close', async enabled => {
        const { settings, save } = harness();
        const snapshot = normalizeExportProfile({
            id: 'snapshot', name: 'Computer', exportType: 'manuscript', outputFormat, updateWordCounts: enabled,
        });
        Object.assign(settings, {
            manuscriptOutputFolder: 'Export', exportProfiles: [], lastUsedExportProfileId: undefined,
            bookPublishingPreferences: [{ bookId: 'a', lastUsedExportProfileSnapshot: snapshot }],
        });
        const modal = new ManuscriptOptionsModal({} as App,
            { settings, saveSettings: save } as unknown as ConstructorParameters<typeof ManuscriptOptionsModal>[1], vi.fn());
        Object.assign(modal, { desktop: false, syncExportUi: vi.fn(), loadScenesForOrder: vi.fn() });
        Object.assign(modal.contentEl, { empty: vi.fn() });
        modal['refreshExportProfileState']();
        await modal['restoreLastUsedTemplate']();
        expect(modal['outputFormat']).toBe('markdown');
        expect(modal['exportWordCounts']).toBe(enabled);
        modal['exportWordCounts'] = !enabled;
        await modal['saveTemplate']('Tablet draft');
        expect(modal['exportWordCounts']).toBe(!enabled);
        modal.onClose();
        expect(settings.exportProfiles?.[0]?.updateWordCounts).toBe(enabled);
        const saved = settings.bookPublishingPreferences?.[0]?.lastUsedExportProfileSnapshot;
        expect(saved?.updateWordCounts).toBe(enabled);
        expect(saved?.outputFormat).toBe(outputFormat);
    });
});

it('closing a new book on a tablet starts word counts on, as on the computer, and keeps the computer default', async () => {
    const { settings, save } = harness();
    Object.assign(settings, {
        manuscriptOutputFolder: 'Export', bookPublishingPreferences: [], exportProfiles: [], lastUsedExportProfileId: undefined,
    });
    const mobile = Platform.isMobile;
    try {
        Object.assign(Platform, { isMobile: true });
        const modal = new ManuscriptOptionsModal({} as App,
            { settings, saveSettings: save } as unknown as ConstructorParameters<typeof ManuscriptOptionsModal>[1], vi.fn());
        Object.assign(modal.contentEl, { empty: vi.fn() });
        modal['refreshExportProfileState']();
        await modal['restoreLastUsedTemplate']();
        expect(modal['exportWordCounts']).toBe(true);
        modal['exportWordCounts'] = false;
        modal.onClose();
        expect(save).toHaveBeenCalledOnce();
        expect(settings.bookPublishingPreferences?.[0]?.lastUsedExportProfileSnapshot?.updateWordCounts).toBe(true);
    } finally {
        Object.assign(Platform, { isMobile: mobile });
    }
});

describe('the Words switch', () => {
    async function openOnTablet(counts: { a: boolean; b?: boolean }, start: Record<string, unknown> = {}) {
        const { settings, save } = harness();
        const saved = (updateWordCounts: boolean) => normalizeExportProfile({
            id: 'snapshot', name: 'Computer', exportType: 'manuscript', outputFormat: 'markdown', updateWordCounts,
        });
        Object.assign(settings, {
            manuscriptOutputFolder: 'Export', exportProfiles: [], lastUsedExportProfileId: undefined,
            bookPublishingPreferences: [
                { bookId: 'a', lastUsedExportProfileSnapshot: saved(counts.a) },
                ...(counts.b === undefined ? [] : [{ bookId: 'b', lastUsedExportProfileSnapshot: saved(counts.b) }]),
            ],
        });
        const modal = new ManuscriptOptionsModal({} as App,
            { settings, saveSettings: save } as unknown as ConstructorParameters<typeof ManuscriptOptionsModal>[1], vi.fn());
        // Like Obsidian's own switch, setting it reports the value back.
        const toggle = { shown: true, setValue(value: boolean) { this.shown = value; modal['exportWordCounts'] = value; return this; } };
        Object.assign(modal, { desktop: false, loadScenesForOrder: vi.fn(), updateWordCountsToggle: toggle, ...start });
        const layOut = modal['syncExportUi'];
        Object.assign(modal, { syncExportUi: vi.fn() });
        Object.assign(modal.contentEl, { empty: vi.fn() });
        modal['refreshExportProfileState']();
        await modal['restoreLastUsedTemplate']();
        const openBook = (bookId: string) => {
            Object.assign(modal, { source: { kind: 'book', bookId } });
            modal['followBookWordCounts']();
        };
        return { modal, settings, toggle, openBook, layOut };
    }

    it.each([['the computer', true], ['a tablet', false]])('opens on a saved file and goes back to a book with its own choice, on %s', async (_device, desktop) => {
        const file = { kind: 'file', path: 'Note.md', paths: ['Note.md'], title: 'Note', author: '' };
        const { modal, settings, toggle, openBook } = await openOnTablet({ a: false, b: true }, { desktop, source: file });
        openBook('a');
        expect([modal['exportWordCounts'], toggle.shown]).toEqual([false, false]);
        openBook('b');
        expect([modal['exportWordCounts'], toggle.shown]).toEqual([true, true]);
        openBook('a');
        expect([modal['exportWordCounts'], toggle.shown]).toEqual([false, false]);
        modal.onClose();
        expect(settings.bookPublishingPreferences?.map(book => book.lastUsedExportProfileSnapshot?.updateWordCounts)).toEqual([false, true]);
    });

    it.each([[true, false], [false, true]])('keeps each book\'s own choice after the window opened on a saved file, whatever the author does (%s, %s)', async (a, b) => {
        const file = { kind: 'file', path: 'Note.md', paths: ['Note.md'], title: 'Note', author: '' };
        const steps = ['a', 'b', 'switch', 'file'] as const;
        const sequences = Array.from({ length: steps.length ** 5 }, (_, n) => Array.from({ length: 5 }, (_unused, at) => steps[Math.floor(n / steps.length ** at) % steps.length]));
        for (const sequence of sequences) {
            const { modal, toggle, openBook } = await openOnTablet({ a, b }, { desktop: true, source: file });
            const choice = { a, b };
            let book: 'a' | 'b' | null = null;
            for (const step of sequence) {
                if (step === 'file') { Object.assign(modal, { source: file }); book = null; await modal['applyTemplateById']('builtin:ai-review'); }
                else if (step !== 'switch') { openBook(step); book = step; }
                else if (book) { choice[book] = !choice[book]; toggle.setValue(choice[book]); }
                if (book) expect([sequence.join(), modal['exportWordCounts'], toggle.shown]).toEqual([sequence.join(), choice[book], choice[book]]);
            }
        }
    });

    it('stays off when the author turns it off and then picks AI review', async () => {
        const { modal, toggle } = await openOnTablet({ a: true });
        toggle.setValue(false);
        await modal['applyTemplateById']('builtin:ai-review');
        expect(modal['exportWordCounts']).toBe(false);
        expect(toggle.shown).toBe(false);
        expect(modal['updateWordCounts']).toBe(true);
    });

    it.each([[true, false], [false, true]])('takes the next book\'s saved choice (%s, then %s)', async (a, b) => {
        const { modal, settings, toggle, openBook } = await openOnTablet({ a, b });
        openBook('b');
        expect(modal['exportWordCounts']).toBe(b);
        expect(toggle.shown).toBe(b);
        modal.onClose();
        expect(settings.bookPublishingPreferences?.map(book => book.lastUsedExportProfileSnapshot?.updateWordCounts)).toEqual([a, b]);
    });

    it('starts on for a next book with nothing saved, unless the author turned it off', async () => {
        const first = await openOnTablet({ a: false });
        first.openBook('b');
        expect(first.modal['exportWordCounts']).toBe(true);
        const second = await openOnTablet({ a: true, b: true });
        second.toggle.setValue(false);
        second.openBook('b');
        expect(second.modal['exportWordCounts']).toBe(false);
    });

    it('keeps the controls locked until the saved choices are in, even when loading fails', async () => {
        const { modal } = await openOnTablet({ a: true });
        const controls = { inert: false };
        let finish = () => {};
        const locked: boolean[] = [];
        const restore = modal['restoreLastUsedTemplate'].bind(modal);
        Object.assign(modal, {
            controlsEl: controls,
            loadSubplots: vi.fn(),
            loadScenesForOrder: () => new Promise<void>(done => { finish = done; }),
            restoreLastUsedTemplate: async () => {
                Object.assign(modal, { loadScenesForOrder: vi.fn() });
                await restore();
                locked.push(controls.inert);
            },
        });
        const loading = modal['loadSavedChoices']();
        await Promise.resolve();
        expect(controls.inert).toBe(true);
        finish();
        await loading;
        expect(locked).toEqual([true]);
        expect(controls.inert).toBe(false);
        Object.assign(modal, { loadSubplots: () => Promise.reject(new Error('unreadable')) });
        await expect(modal['loadSavedChoices']()).rejects.toThrow('unreadable');
        expect(controls.inert).toBe(false);
    });

    it('saves nothing when the window closes before the saved choices are in', async () => {
        const { modal, settings } = await openOnTablet({ a: false });
        modal['updateWordCounts'] = true;
        let finish = () => {};
        Object.assign(modal, { loadSubplots: () => new Promise<void>(done => { finish = done; }) });
        const loading = modal['loadSavedChoices']();
        modal.onClose();
        finish();
        await loading;
        expect(settings.bookPublishingPreferences?.[0]?.lastUsedExportProfileSnapshot?.updateWordCounts).toBe(false);
    });

    it('does not remember a preset for a book the author switched to while it was loading', async () => {
        const { modal, settings, openBook } = await openOnTablet({ a: true, b: false });
        await modal['saveTemplate']('Draft');
        const id = settings.exportProfiles?.[0]?.id ?? '';
        let finish = () => {};
        Object.assign(modal, { loadScenesForOrder: () => new Promise<void>(done => { finish = done; }) });
        const applying = modal['applyTemplateById'](id);
        openBook('b');
        finish();
        await applying;
        expect(settings.bookPublishingPreferences?.map(book => book.lastUsedExportProfileId)).toEqual([id, undefined]);
        expect(modal['exportWordCounts']).toBe(false);
    });

    it('keeps the choice and the switch together after a single file and back to the book', async () => {
        const { modal, toggle, openBook, layOut } = await openOnTablet({ a: true });
        Object.assign(modal, { source: { kind: 'file', path: 'Note.md', paths: ['Note.md'], title: 'Note', author: '' } });
        Object.assign(modal, { refreshValidationSnapshot: vi.fn() });
        layOut.call(modal);
        expect(modal['exportWordCounts']).toBe(toggle.shown);
        openBook('a');
        expect(toggle.shown).toBe(true);
        expect(modal['exportWordCounts']).toBe(true);
    });
});

describe.each([['the computer', true], ['a tablet', false]] as const)('the remembered preset on %s', (_device, desktop) => {
    /** Two books and two presets of the author's own: `on` updates word counts, `off` does not. */
    async function openWindow(source: Record<string, unknown> = { kind: 'book', bookId: 'a' }) {
        const { settings, save } = harness();
        const profile = (id: string, updateWordCounts: boolean) => normalizeExportProfile({
            id, name: id, exportType: 'manuscript', outputFormat: 'markdown', updateWordCounts,
        });
        Object.assign(settings, {
            manuscriptOutputFolder: 'Export', exportProfiles: [profile('on', true), profile('off', false)], lastUsedExportProfileId: undefined,
            bookPublishingPreferences: [
                { bookId: 'a', lastUsedExportProfileSnapshot: profile('snapshot', true) },
                { bookId: 'b', lastUsedExportProfileSnapshot: profile('snapshot', true) },
            ],
        });
        const modal = new ManuscriptOptionsModal({} as App,
            { settings, saveSettings: save } as unknown as ConstructorParameters<typeof ManuscriptOptionsModal>[1], vi.fn());
        Object.assign(modal, { desktop, source, syncExportUi: vi.fn(), loadScenesForOrder: vi.fn() });
        modal['refreshExportProfileState']();
        await modal['restoreLastUsedTemplate']();
        const remembered = () => settings.bookPublishingPreferences?.map(book => book.lastUsedExportProfileId);
        const openBook = (bookId: string) => {
            Object.assign(modal, { source: { kind: 'book', bookId } });
            modal['followBookWordCounts']();
        };
        const openFile = () => Object.assign(modal, { source: { kind: 'file', path: 'Note.md', paths: ['Note.md'], title: 'Note', author: '' } });
        return { modal, settings, remembered, openBook, openFile };
    }

    /** Each call waits until its own `finish` is called. */
    function slow() {
        const finish: (() => void)[] = [];
        return { finish, call: () => new Promise<void>(done => { finish.push(done); }) };
    }

    it('keeps a new preset with the book it was saved for when the author changes book meanwhile', async () => {
        const { modal, settings, remembered, openBook } = await openWindow();
        const { finish, call } = slow();
        Object.assign(modal['plugin'], { saveSettings: call });
        const saving = modal['saveTemplate']('Draft');
        openBook('b');
        while (finish.length) { finish.shift()?.(); await Promise.resolve(); await Promise.resolve(); }
        await saving;
        const id = settings.exportProfiles?.[0]?.id;
        expect(settings.exportProfiles?.[0]?.name).toBe('Draft');
        expect(remembered()).toEqual([id, undefined]);
    });

    it('stays on a preset picked while a new one is still being saved', async () => {
        const { modal, settings, remembered } = await openWindow();
        const { finish, call } = slow();
        Object.assign(modal['plugin'], { saveSettings: call });
        const saving = modal['saveTemplate']('Draft');
        const picking = modal['applyTemplateById']('off');
        while (finish.length) { finish.shift()?.(); await Promise.resolve(); await Promise.resolve(); }
        await Promise.all([saving, picking]);
        expect(modal['selectedExportProfileId']).toBe('off');
        expect(remembered()).toEqual(['off', undefined]);
        expect(settings.lastUsedExportProfileId).toBe('off');
    });

    it('remembers the preset picked last when the first one takes longer to load', async () => {
        const { modal, settings, remembered } = await openWindow();
        const { finish, call } = slow();
        Object.assign(modal, { loadScenesForOrder: call });
        const first = modal['applyTemplateById']('on');
        const second = modal['applyTemplateById']('off');
        finish[1]();
        await second;
        finish[0]();
        await first;
        expect(modal['selectedExportProfileId']).toBe('off');
        expect(remembered()).toEqual(['off', undefined]);
        expect(settings.lastUsedExportProfileId).toBe('off');
    });

    it('leaves the scene range to the preset picked last', async () => {
        const { modal } = await openWindow();
        const { finish, call } = slow();
        Object.assign(modal, {
            totalScenes: 10, rangeStart: 3, rangeEnd: 8, updateRangeUI: vi.fn(), updateBadgeSceneCount: vi.fn(),
            loadScenesForOrder: () => { modal['sourceLoadId'] += 1; return call(); },
        });
        const first = modal['applyTemplateById']('builtin:ai-review');
        const second = modal['applyTemplateById']('off');
        // Loading a preset puts the range back to the whole book.
        Object.assign(modal, { rangeStart: 1, rangeEnd: 10 });
        finish[1]();
        await second;
        finish[0]();
        await first;
        expect([modal['rangeStart'], modal['rangeEnd']]).toEqual([1, 10]);
    });

    it('gives the book its own Words choice back after a preset picked for a single file', async () => {
        const { modal, settings, openBook, openFile } = await openWindow();
        openFile();
        await modal['applyTemplateById']('off');
        // Update preset with the file open keeps the preset's own choice, not the book's.
        await modal['saveTemplate']('off', 'off');
        expect(settings.exportProfiles?.find(preset => preset.id === 'off')?.updateWordCounts).toBe(false);
        openBook('a');
        expect(modal['exportWordCounts']).toBe(true);
        expect(modal['updateWordCounts']).toBe(true);
    });

    it('gives back a Words switch the author turned off', async () => {
        const { modal, openBook, openFile } = await openWindow();
        modal['exportWordCounts'] = false;
        openFile();
        await modal['applyTemplateById']('on');
        await modal['applyTemplateById']('on');
        openBook('a');
        expect(modal['exportWordCounts']).toBe(false);
        expect(modal['updateWordCounts']).toBe(!desktop);
    });

    it('does not put the scene range of one book on the next', async () => {
        const { modal, openBook } = await openWindow();
        const { finish, call } = slow();
        Object.assign(modal, {
            totalScenes: 10, rangeStart: 3, rangeEnd: 8, updateRangeUI: vi.fn(), updateBadgeSceneCount: vi.fn(),
            loadScenesForOrder: () => { modal['sourceLoadId'] += 1; return call(); },
        });
        const picking = modal['applyTemplateById']('builtin:ai-review');
        openBook('b');
        const loading = modal['loadScenesForOrder']();
        Object.assign(modal, { rangeStart: 1, rangeEnd: 10 });
        finish[1]();
        await loading;
        finish[0]();
        await picking;
        expect([modal['rangeStart'], modal['rangeEnd']]).toEqual([1, 10]);
    });

    it('still restores the scene range of a built-in preset once its scenes are in', async () => {
        const { modal } = await openWindow();
        Object.assign(modal, {
            totalScenes: 10, rangeStart: 3, rangeEnd: 8, updateRangeUI: vi.fn(), updateBadgeSceneCount: vi.fn(),
            loadScenesForOrder: async () => { modal['sourceLoadId'] += 1; Object.assign(modal, { rangeStart: 1, rangeEnd: 10 }); },
        });
        await modal['applyTemplateById']('builtin:ai-review');
        expect([modal['rangeStart'], modal['rangeEnd']]).toEqual([3, 8]);
    });

    it('keeps a preset\'s own Words choice when it is updated with a file open, after a visit to the book', async () => {
        const { modal, settings, openBook, openFile } = await openWindow();
        openFile();
        await modal['applyTemplateById']('off');
        openBook('a');
        expect(modal['exportWordCounts']).toBe(true);
        openFile();
        await modal['saveTemplate']('off', 'off');
        expect(settings.exportProfiles?.find(preset => preset.id === 'off')?.updateWordCounts).toBe(false);
        openBook('a');
        await modal['saveTemplate']('off', 'off');
        expect(settings.exportProfiles?.find(preset => preset.id === 'off')?.updateWordCounts).toBe(true);
    });

    it('does not give one book\'s Words choice to another after a file', async () => {
        const { modal, settings, openBook, openFile } = await openWindow();
        const saved = settings.bookPublishingPreferences?.[0]?.lastUsedExportProfileSnapshot;
        if (saved) saved.updateWordCounts = false;
        openBook('b');
        expect(modal['exportWordCounts']).toBe(true);
        openFile();
        await modal['applyTemplateById']('off');
        openBook('a');
        expect(modal['exportWordCounts']).toBe(false);
    });

    it.each(['picked', 'saved'])('leaves the active book without a preset when one %s for another book is slow', async how => {
        const { modal, settings, openBook } = await openWindow({ kind: 'book', bookId: 'b' });
        Object.assign(settings, { activeBookId: 'a', bookPublishingPreferences: [] });
        const save = modal['plugin'].saveSettings.bind(modal['plugin']);
        const { finish, call } = slow();
        if (how === 'saved') Object.assign(modal['plugin'], { saveSettings: async () => { await save(); await call(); } });
        else Object.assign(modal, { loadScenesForOrder: call });
        const working = how === 'saved' ? modal['saveTemplate']('Draft') : modal['applyTemplateById']('on');
        openBook('a');
        for (let i = 0; i < 10; i += 1) { finish.shift()?.(); await Promise.resolve(); await Promise.resolve(); }
        await working;
        // A new preset stays with the book it was saved for. A pick left before its scenes were in is not remembered.
        const expected = how === 'saved' ? [['b', settings.exportProfiles?.[0]?.id]] : [];
        expect(settings.bookPublishingPreferences?.map(book => [book.bookId, book.lastUsedExportProfileId])).toEqual(expected);
    });

    it('keeps a book on its preset when the author leaves it before a built-in preset has loaded', async () => {
        const { modal, settings, remembered, openBook } = await openWindow();
        await modal['applyTemplateById']('off');
        const { finish, call } = slow();
        Object.assign(modal, { loadScenesForOrder: call });
        const picking = modal['applyTemplateById']('builtin:ai-review');
        openBook('b');
        finish[0]();
        await picking;
        expect(remembered()).toEqual(['off', undefined]);
        expect(settings.lastUsedExportProfileId).toBe('off');
    });

    it('still takes the Words choice of a preset picked for the book', async () => {
        const { modal, openBook, openFile } = await openWindow();
        openFile();
        await modal['applyTemplateById']('on');
        openBook('a');
        await modal['applyTemplateById']('off');
        openFile();
        openBook('a');
        expect(modal['exportWordCounts']).toBe(false);
    });
});

it('on the computer, a preset picked for a file still counts when no book was open before it', async () => {
    const { settings, save } = harness();
    Object.assign(settings, {
        manuscriptOutputFolder: 'Export', lastUsedExportProfileId: undefined, bookPublishingPreferences: [],
        exportProfiles: [normalizeExportProfile({ id: 'off', name: 'off', exportType: 'manuscript', outputFormat: 'markdown', updateWordCounts: false })],
    });
    const modal = new ManuscriptOptionsModal({} as App,
        { settings, saveSettings: save } as unknown as ConstructorParameters<typeof ManuscriptOptionsModal>[1], vi.fn());
    Object.assign(modal, {
        desktop: true, syncExportUi: vi.fn(), loadScenesForOrder: vi.fn(),
        source: { kind: 'file', path: 'Note.md', paths: ['Note.md'], title: 'Note', author: '' },
    });
    modal['refreshExportProfileState']();
    await modal['restoreLastUsedTemplate']();
    await modal['applyTemplateById']('off');
    Object.assign(modal, { source: { kind: 'book', bookId: 'a' } });
    modal['followBookWordCounts']();
    expect(modal['exportWordCounts']).toBe(false);
});

it('opens the export folder inside Obsidian on tablets without asking for a desktop path', async () => {
    const folder = { path: 'Export' };
    const reveal = vi.fn();
    const leaf = { view: {} };
    const close = vi.fn();
    const workspace = {
        getLeavesOfType: () => [leaf],
        revealLeaf: vi.fn(async () => { leaf.view = { revealInFolder: reveal }; }),
    };
    const modal = Object.assign(Object.create(ManuscriptOptionsModal.prototype), {
        desktop: false,
        app: { workspace, vault: {
            get adapter() { throw new Error('unexpected desktop path lookup'); },
            getAbstractFileByPath: (path: string) => path === folder.path ? folder : null,
        } },
        getOutcomeFilePath: () => 'Export/Draft.md',
        getOutcomeFolderPath: () => folder.path,
        close,
    });
    await modal.openOutcomeFolder();
    expect(workspace.revealLeaf).toHaveBeenCalledExactlyOnceWith(leaf);
    expect(reveal).toHaveBeenCalledExactlyOnceWith(folder);
    expect(close).toHaveBeenCalledOnce();
});
