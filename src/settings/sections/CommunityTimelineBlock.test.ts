import { describe, expect, it, vi } from 'vitest';

interface MiniNode {
    tag: string;
    cls: string;
    text: string;
    type?: string;
    checked: boolean;
    disabled: boolean;
    open: boolean;
    isConnected: boolean;
    children: MiniNode[];
    listeners: Record<string, Array<() => void>>;
    firstChild: MiniNode | null;
    createDiv(opts?: { cls?: string; text?: string } | string): MiniNode;
    createSpan(opts?: { cls?: string; text?: string } | string): MiniNode;
    createEl(tag: string, opts?: { cls?: string; text?: string; type?: string; href?: string; attr?: Record<string, string> }): MiniNode;
    insertBefore(child: MiniNode, ref: MiniNode | null): MiniNode;
    addEventListener(type: string, fn: () => void): void;
    toggleClass(name: string, on: boolean): void;
    empty(): void;
    all(): MiniNode[];
}

function makeNode(tag = 'div', opts?: { cls?: string; text?: string; type?: string } | string): MiniNode {
    const o = typeof opts === 'string' ? { cls: opts } : (opts ?? {});
    const node: MiniNode = {
        tag,
        cls: o.cls ?? '',
        text: o.text ?? '',
        type: o.type,
        checked: false,
        disabled: false,
        open: false,
        isConnected: true,
        children: [],
        listeners: {},
        get firstChild() { return this.children[0] ?? null; },
        createDiv(childOpts) {
            const child = makeNode('div', childOpts);
            this.children.push(child);
            return child;
        },
        createSpan(childOpts) {
            const child = makeNode('span', childOpts);
            this.children.push(child);
            return child;
        },
        createEl(childTag, childOpts) {
            const child = makeNode(childTag, childOpts);
            this.children.push(child);
            return child;
        },
        insertBefore(child, ref) {
            this.children = this.children.filter(c => c !== child);
            const idx = ref ? this.children.indexOf(ref) : -1;
            if (idx >= 0) this.children.splice(idx, 0, child);
            else this.children.push(child);
            return child;
        },
        addEventListener(type, fn) {
            this.listeners[type] = [...(this.listeners[type] ?? []), fn];
        },
        toggleClass(name, on) {
            const names = this.cls.split(' ').filter(cls => cls && cls !== name);
            this.cls = (on ? [...names, name] : names).join(' ');
        },
        empty() {
            this.children = [];
        },
        all() {
            return this.children.flatMap(child => [child, ...child.all()]);
        },
    };
    return node;
}

function checkboxByLabel(root: MiniNode, labelText: string): MiniNode | undefined {
    const labelEl = root.all().find(el => el.tag === 'label' && el.children.some(c => c.text === labelText));
    return labelEl?.children.find(c => c.tag === 'input' && c.type === 'checkbox');
}

/** Whether the checkbox's label is dimmed: it carries `is-disabled` exactly while the box is disabled. */
function labelDimmed(root: MiniNode, labelText: string): boolean {
    const labelEl = root.all().find(el => el.tag === 'label' && el.children.some(c => c.text === labelText));
    return labelEl?.cls.split(' ').includes('is-disabled') ?? false;
}

function changeCheckbox(checkbox: MiniNode, next: boolean): void {
    checkbox.checked = next;
    for (const fn of checkbox.listeners.change ?? []) fn();
}

const state = vi.hoisted(() => ({
    notes: [] as string[],
    record: { enabled: true, lastError: '' },
    save: vi.fn(),
    fetch: vi.fn(),
    held: vi.fn((): string | null => null),
}));

vi.mock('../../../tests/mocks/obsidian', async (original) => ({
    ...await original<typeof import('../../../tests/mocks/obsidian')>(),
    Notice: class {},
    setIcon: vi.fn(),
    Setting: class {
        name = '';
        descEl = { createDiv: ({ text }: { text: string }) => { state.notes.push(text); return {}; } };
        controlEl = makeNode('div');
        setName(name: string) { this.name = name; return this; }
        setDesc() { return this; }
        setHeading() { return this; }
        addToggle(callback: (toggle: unknown) => void) {
            const toggle = {
                disabled: false,
                setValue() { return this; },
                setDisabled(value: boolean) { this.disabled = value; return this; },
                onChange() { return this; },
            };
            callback(toggle);
            return this;
        }
    },
}));
vi.mock('../../utils/domTooltip', () => ({ setTooltip: vi.fn(), setAccessibleLabel: vi.fn() }));
vi.mock('../../communityShare/communityShareClient', () => {
    class MockCommunityShareError extends Error { constructor(_code: string, message: string) { super(message); } }
    return {
        CommunityShareError: MockCommunityShareError,
        communityShareErrorText: (error: unknown, fallback: string) => (error instanceof MockCommunityShareError ? error.message : fallback),
        fetchTimelineShareStatus: state.fetch,
        setTimelineShareDetails: state.save,
        timelineHeldNote: state.held,
        communityBookFor: () => undefined,
    };
});
vi.mock('../../communityShare/communityShareSettings', async (importOriginal) => ({
    // The settings defaults are read on import (the book's public name reads the Book Details note).
    ...await importOriginal<typeof import('../../communityShare/communityShareSettings')>(),
    normalizeCommunityShareSettings: (value: unknown) => value,
    canShareTimelineToCommunity: () => true,
    timelineShareFor: () => state.record,
}));
vi.mock('../../communityShare/communityMailbox', () => ({ COMMUNITY_SITE_URL: 'https://example.test' }));
vi.mock('../../modals/ErtConfirmModal', () => ({ confirmWithErtModal: vi.fn() }));

import { renderCommunityTimelineBlock } from './CommunityTimelineBlock';
import { bookDetailsVault } from '../../../tests/helpers/bookDetailsVault';
import { t } from '../../i18n';
import { Setting } from 'obsidian';

describe('timeline privacy details', () => {
    it.each([false, true])('rechecks the website after a failed save (the website applied it: %s)', async (applied) => {
        expect(typeof (new Setting({} as HTMLElement) as unknown as { setHeading?: unknown }).setHeading).toBe('function');
        const answer = { ok: true, shared: true, project_id: 'project', share: { status: 'active', scene_count: 10, revealed_count: 4, hidden_scene_fields: ['synopsis'], generic_subplot_names: false } };
        const afterFailure = { ...answer, share: { ...answer.share, hidden_scene_fields: applied ? ['synopsis', 'title'] : ['synopsis'] } };
        state.fetch.mockReset().mockResolvedValueOnce(answer).mockResolvedValue(afterFailure);
        state.save.mockReset();
        let rejectFirst: (error: Error) => void = () => {};
        state.save.mockImplementationOnce(() => new Promise((_resolve, reject) => { rejectFirst = reject; })).mockResolvedValue(answer);
        vi.stubGlobal('window', { setTimeout: vi.fn() });
        const root = makeNode('div');
        const container = root as unknown as HTMLElement;
        const plugin = { app: bookDetailsVault(), settings: { communityShare: { connection: { status: 'connected', connectionId: `privacy-test-${applied}` }, sharingPaused: false } } };
        const book = { id: `privacy-test-book-${applied}`, title: 'Book', sourceFolder: 'Book' };
        const render = () => {
            root.empty();
            renderCommunityTimelineBlock({ plugin: plugin as never, containerEl: container, book: book as never, rerender: render });
        };
        render();
        await vi.waitFor(() => expect(checkboxByLabel(root, t('ui.communityShareSection.timelineDetailTitle'))).toBeDefined());
        const title = checkboxByLabel(root, t('ui.communityShareSection.timelineDetailTitle'))!;
        const cast = checkboxByLabel(root, t('ui.communityShareSection.timelineDetailCast'))!;
        const castLabel = t('ui.communityShareSection.timelineDetailCast');
        const ringsLabel = t('ui.communityShareSection.timelineUseGenericRings');
        expect(labelDimmed(root, castLabel)).toBe(false);
        changeCheckbox(title, false);
        expect(cast.disabled).toBe(true);
        // The label dims with its box while the save runs (a class, not :has()).
        expect(labelDimmed(root, castLabel)).toBe(true);
        expect(labelDimmed(root, ringsLabel)).toBe(true);
        changeCheckbox(cast, false);
        expect(state.save).toHaveBeenCalledTimes(1);
        render();
        const rerenderedCast = checkboxByLabel(root, t('ui.communityShareSection.timelineDetailCast'))!;
        expect(rerenderedCast.disabled).toBe(true);
        expect(labelDimmed(root, castLabel)).toBe(true);
        changeCheckbox(rerenderedCast, false);
        expect(state.save).toHaveBeenCalledTimes(1);
        rejectFirst(new Error('offline'));
        await vi.waitFor(() => expect(state.fetch).toHaveBeenCalledTimes(2));
        await vi.waitFor(() => expect(checkboxByLabel(root, t('ui.communityShareSection.timelineDetailCast'))?.disabled).toBe(false));
        expect(labelDimmed(root, castLabel)).toBe(false);
        expect(labelDimmed(root, ringsLabel)).toBe(false);
        changeCheckbox(checkboxByLabel(root, t('ui.communityShareSection.timelineDetailCast'))!, false);
        await vi.waitFor(() => {
            expect(state.save).toHaveBeenLastCalledWith(plugin, book.id, {
                hiddenSceneFields: applied ? ['synopsis', 'title', 'characters'] : ['synopsis', 'characters'],
            });
        });
    });
});

describe('Keep timeline updated, held in the vault', () => {
    it('shows why updates are held, with the next step, while the hold lasts', async () => {
        vi.stubGlobal('window', { setTimeout: vi.fn() });
        state.fetch.mockReset().mockResolvedValue({ ok: true, shared: false, project_id: 'project' });
        const root = makeNode('div');
        const plugin = { app: bookDetailsVault(), settings: { communityShare: { connection: { status: 'connected', connectionId: 'held-note' }, sharingPaused: false } } };
        const book = { id: 'held-note-book', title: 'Book', sourceFolder: 'Book' };
        const render = () => {
            state.notes = [];
            root.empty();
            renderCommunityTimelineBlock({ plugin: plugin as never, containerEl: root as never, book: book as never, rerender: render });
        };
        state.held.mockReturnValue('Updates held: the folder Book is missing from this vault.');
        render();
        expect(state.held).toHaveBeenCalledWith(plugin, book);
        expect(state.notes).toContain('Updates held: the folder Book is missing from this vault.');
        state.held.mockReturnValue(null);
        render();
        expect(state.notes.some(note => note.startsWith('Updates held'))).toBe(false);
        state.held.mockReset().mockReturnValue(null);
    });
});

describe('the minute refresh', () => {
    it('keeps the timeline and its checkboxes on screen while it reads the website again, and redraws only this block', async () => {
        const timers: Array<() => void> = [];
        vi.stubGlobal('window', { setTimeout: vi.fn((fn: () => void) => { timers.push(fn); return 0; }) });
        const answer = { ok: true, shared: true, project_id: 'project', share: { status: 'active', scene_count: 10, revealed_count: 4, hidden_scene_fields: ['synopsis'], generic_subplot_names: false } };
        let resolveSecond: (value: unknown) => void = () => {};
        state.fetch.mockReset()
            .mockResolvedValueOnce(answer)
            .mockImplementationOnce(() => new Promise(resolve => { resolveSecond = resolve; }));
        const root = makeNode('div');
        const plugin = { app: bookDetailsVault(), settings: { communityShare: { connection: { status: 'connected', connectionId: 'minute-refresh' }, sharingPaused: false } } };
        const book = { id: 'minute-refresh-book', title: 'Book', sourceFolder: 'Book' };
        const rerender = vi.fn();
        const hasCast = () => checkboxByLabel(root, t('ui.communityShareSection.timelineDetailCast')) !== undefined;
        renderCommunityTimelineBlock({ plugin: plugin as never, containerEl: root as never, book: book as never, rerender });
        await vi.waitFor(() => expect(hasCast()).toBe(true));

        const now = vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 61_000);
        try {
            timers[timers.length - 1]();
            expect(state.fetch).toHaveBeenCalledTimes(2);
            // The read is out: the last answer stays on screen, never "Checking with the website…".
            expect(hasCast()).toBe(true);
            resolveSecond({ ...answer, share: { ...answer.share, hidden_scene_fields: ['synopsis', 'characters'] } });
            await vi.waitFor(() => expect(timers.length).toBeGreaterThan(1));
            expect(hasCast()).toBe(true);
            // Only this block is drawn again; the rest of the tab stays as it is.
            expect(rerender).not.toHaveBeenCalled();
        } finally {
            now.mockRestore();
        }
    });
});

describe('Community dates', () => {
    it('writes Last sent and Website checked in one format, kept on one line', async () => {
        const { formatCommunityDate } = await import('../../communityShare/sharingWords');
        const at = Date.UTC(2026, 10, 18, 23, 1);
        const fromIso = formatCommunityDate(new Date(at).toISOString());
        const fromMs = formatCommunityDate(at);
        expect(fromIso).toBe(fromMs);
        expect(fromMs).toBe(new Date(at).toLocaleString(undefined, { dateStyle: 'long', timeStyle: 'short' }).replace(/\s/g, '\u00A0'));
        expect(fromMs).toContain('2026');
        expect(fromMs).not.toMatch(/[ \u202F]/);
        expect(fromMs).not.toMatch(/:\d\d:\d\d/);
        expect(formatCommunityDate('not a date')).toBe('not a date');
    });
});

describe('who paused this book, and when', () => {
    const AT = '2026-11-22T13:20:00Z';
    const base = { vaultUpdatesPaused: null, timelineUpdatesStopped: null, updateHeld: null, timeline: null, vaultSharingPaused: null, accountPaused: null, history: [] };

    it('says each pause that stands on Community, with its date, before any send is refused', async () => {
        const { standingBookNotes } = await import('./CommunityTimelineBlock');
        const { formatCommunityDate } = await import('../../communityShare/sharingWords');
        const date = formatCommunityDate(AT);
        expect(standingBookNotes(null)).toEqual([]);
        expect(standingBookNotes({ ...base, vaultUpdatesPaused: { at: AT, side: 'community', cause: 'author' } }))
            .toEqual([t('ui.communitySharing.vaultUpdatesPaused', { date })]);
        expect(standingBookNotes({ ...base, vaultUpdatesPaused: { at: AT, side: 'community', cause: 'restore' }, updateHeld: { at: AT } }))
            .toEqual([t('ui.communitySharing.vaultUpdatesPausedRestore', { date }), t('ui.communitySharing.updateHeld', { date })]);
        expect(standingBookNotes({ ...base, timeline: { status: 'private', changedAt: AT, side: 'community', cause: 'author' } }))
            .toEqual([t('ui.communitySharing.takenOffline', { date })]);
        // A timeline that arrived private was never taken offline.
        expect(standingBookNotes({ ...base, timeline: { status: 'private', changedAt: null, side: null, cause: null } })).toEqual([]);
    });

    it('shows a refused send once when the standing note already says it', async () => {
        vi.stubGlobal('window', { setTimeout: vi.fn() });
        const { formatCommunityDate } = await import('../../communityShare/sharingWords');
        const paused = t('ui.communitySharing.vaultUpdatesPaused', { date: formatCommunityDate(AT) });
        const root = makeNode('div');
        const plugin = { app: bookDetailsVault(), settings: { communityShare: { connection: { status: 'connected', connectionId: 'standing-notes' }, sharingPaused: false } } };
        const book = { id: 'standing-notes-book', title: 'Book', sourceFolder: 'Book' };
        state.record.lastError = paused;
        state.fetch.mockReset().mockResolvedValue({ ok: true, shared: false, project_id: 'project', sharing: { ...base, vaultUpdatesPaused: { at: AT, side: 'community', cause: 'author' } } });
        const render = () => {
            state.notes = [];
            root.empty();
            renderCommunityTimelineBlock({ plugin: plugin as never, containerEl: root as never, book: book as never, rerender: render });
        };
        render();
        await vi.waitFor(() => expect(state.notes.filter(note => note === paused)).toHaveLength(1));
        state.record.lastError = '';
    });

    it('folds the Sharing history under one line naming the newest change', async () => {
        vi.stubGlobal('window', { setTimeout: vi.fn() });
        const { formatCommunityDate } = await import('../../communityShare/sharingWords');
        const root = makeNode('div');
        const plugin = { app: bookDetailsVault(), settings: { communityShare: { connection: { status: 'connected', connectionId: 'history-list' }, sharingPaused: false } } };
        const book = { id: 'history-list-book', title: 'Book', sourceFolder: 'Book' };
        state.fetch.mockReset().mockResolvedValue({
            ok: true, shared: false, project_id: 'project',
            sharing: { ...base, history: [
                { event: 'sharing_paused', side: 'vault', at: '2026-11-21T10:00:00Z', cause: null, sceneTitle: null },
                { event: 'vault_updates_paused', side: 'community', at: AT, cause: 'author', sceneTitle: null },
            ] },
        });
        const render = () => {
            root.empty();
            renderCommunityTimelineBlock({ plugin: plugin as never, containerEl: root as never, book: book as never, rerender: render });
        };
        render();
        await vi.waitFor(() => expect(root.all().some(el => el.tag === 'details')).toBe(true));
        const historyDetails = root.all().find(el => el.tag === 'details' && el.cls.includes('ert-community-history-details'))!;
        expect(historyDetails.open).toBe(false);
        expect(historyDetails.all().find(el => el.tag === 'summary')?.text).toBe(
            t('ui.communitySharing.historySummary', { what: 'Vault updates paused on Radial Timeline Community', date: formatCommunityDate(AT) })
        );
        expect(historyDetails.all().filter(el => el.tag === 'li').map(el => el.text)).toEqual([
            t('ui.communitySharing.historyRow', { date: formatCommunityDate(AT), what: 'Vault updates paused on Radial Timeline Community' }),
            t('ui.communitySharing.historyRow', { date: formatCommunityDate('2026-11-21T10:00:00Z'), what: 'Sharing paused in Radial Timeline' }),
        ]);
    });
});

describe('timeline status wording', () => {
    it('does not assume a website timeline is private while its status is unknown', async () => {
        const { shareDescription } = await import('./CommunityTimelineBlock');
        const book = 'Book';
        expect(shareDescription(book, undefined, undefined)).toBe(t('ui.communityShareSection.timelineShareChecking'));
        expect(shareDescription(book, { enabled: false } as never, { shared: true } as never)).toBe(t('ui.communityShareSection.timelineShareOffExisting'));
        expect(shareDescription(book, { enabled: true } as never, { shared: true, share: { status: 'active' } } as never)).toBe(t('ui.communityShareSection.timelineShareLive'));
    });

    it('names the book by the name Community will show', async () => {
        const { shareDescription } = await import('./CommunityTimelineBlock');
        expect(shareDescription('The Paper Orchard', { enabled: false } as never, { shared: false } as never))
            .toBe(t('ui.communityShareSection.timelineShareOff', { book: 'The Paper Orchard' }));
    });

    it('shows matching sync and status errors once while retaining distinct errors', async () => {
        const { CommunityShareError } = await import('../../communityShare/communityShareClient');
        vi.stubGlobal('window', { setTimeout: vi.fn() });
        const root = makeNode('div');
        const plugin = { app: bookDetailsVault(), settings: { communityShare: { connection: { status: 'connected', connectionId: 'duplicate-errors' }, sharingPaused: false } } };
        const book = { id: 'duplicate-errors-book', title: 'Book', sourceFolder: 'Book' };
        state.record.lastError = 'Connection key missing';
        state.fetch.mockReset().mockRejectedValue(new CommunityShareError('connection_secret_missing', 'Connection key missing'));
        const render = () => {
            state.notes = [];
            root.empty();
            renderCommunityTimelineBlock({ plugin: plugin as never, containerEl: root as never, book: book as never, rerender: render });
        };
        render();
        await vi.waitFor(() => expect(state.fetch).toHaveBeenCalledTimes(1));
        await vi.waitFor(() => expect(state.notes.filter(note => note === 'Connection key missing')).toHaveLength(1));
        state.record.lastError = 'Earlier sync failed';
        render();
        expect(state.notes).toContain('Earlier sync failed');
        expect(state.notes).toContain('Connection key missing');
        state.record.lastError = '';
    });
});
