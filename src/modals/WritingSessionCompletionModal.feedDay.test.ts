import { readFileSync } from 'node:fs';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { App } from 'obsidian';
import type { ActiveWritingSession, WritingSessionRecord } from '../types/settings';
import { buildSessionPostDay } from '../services/WritingSessionService';
import { FakeElement, FakeModal, FakeSetting, resetFakeDom } from '../../tests/mocks/fakeDom';

/** What each text box does when its words change. */
const typed = vi.hoisted(() => new Map<unknown, (value: string) => void>());

vi.mock('../../tests/mocks/obsidian', async (original) => {
    const dom = await import('../../tests/mocks/fakeDom');
    class TextBox {
        inputEl: FakeElement;
        constructor(parent: FakeElement) { this.inputEl = parent.createEl('input'); }
        setValue(value: string): this { this.inputEl.value = value; return this; }
        onChange(handler: (value: string) => void): this { typed.set(this.inputEl, handler); return this; }
    }
    class Setting extends dom.FakeSetting {
        addText(build: (text: TextBox) => unknown): this { build(new TextBox(this.controlEl)); return this; }
        addTextArea(build: (text: TextBox) => unknown): this { build(new TextBox(this.controlEl)); return this; }
    }
    return { ...await original<object>(), Modal: dom.FakeModal, ButtonComponent: dom.FakeButton, Setting, Notice: dom.FakeNotice };
});

import { WritingSessionCompletionModal } from './WritingSessionCompletionModal';

// Noon on this computer's clock, so the session is on May 12 in every time zone.
const noon = new Date(2026, 4, 12, 12).toISOString();
const active: ActiveWritingSession = {
    id: 'now', mode: 'drafting', startedAt: noon, lastResumedAt: noon,
    elapsedMsBeforePause: 0, targetMode: 'words', typedWords: 300,
} as ActiveWritingSession;
const earlier: WritingSessionRecord[] = [{
    id: 'a', mode: 'drafting', startedAt: active.startedAt, endedAt: active.startedAt, sessionDate: '2026-05-12',
    elapsedMs: 10 * 60000, wordsAdded: 320, source: 'timer',
}];

function open(options: { eligible?: boolean; defaultOn?: boolean; dailyTargetWords?: number; dailyTargetMinutes?: number; targetMode?: 'words' | 'time' }, submit: (result: unknown, shownDay?: unknown) => Promise<void> = async () => undefined): FakeModal {
    new WritingSessionCompletionModal({} as App, active, 30 * 60000, [], { typedWords: 300 }, [], {
        eligible: options.eligible ?? true,
        defaultOn: options.defaultOn ?? true,
        dayFor: figures => buildSessionPostDay({
            session: { id: active.id, mode: active.mode, startedAt: active.startedAt, endedAt: active.startedAt, ...figures },
            targetMode: options.targetMode ?? 'words', sessions: earlier,
            dailyTargetWords: options.dailyTargetWords, dailyTargetMinutes: options.dailyTargetMinutes,
        }),
    }, false, undefined, submit).open();
    return FakeModal.opened[0];
}
const setting = (modal: FakeModal, name: string): FakeSetting => {
    const hit = modal.contentEl.settings.find(one => one.name === name);
    if (!hit) throw new Error(`No "${name}" row.`);
    return hit;
};
/** What the author reads about the daily target, or null when no such line is on screen. */
const dayLine = (modal: FakeModal): string | null => {
    const line = setting(modal, 'Post to community feed').descEl.children[0];
    return !line || line.hidden ? null : line.content;
};
const type = (modal: FakeModal, name: string, value: string): void => {
    const box = setting(modal, name).controlEl.children[0];
    box.value = value;
    typed.get(box)?.(value);
    // The browser carries an input event up to the form.
    modal.contentEl.find('ert-writing-session-form')[0].dispatch('input');
};

describe('the daily target a community post will show, in the save dialog', () => {
    beforeEach(() => resetFakeDom());

    it('says the figures, and follows the words, the minutes and the date as they are changed', () => {
        const words = open({ dailyTargetWords: 500 });
        expect(dayLine(words)).toBe('The post also shows your daily target: 620 of 500 words that day.');
        type(words, 'Session date', '2026-05-11');
        expect(dayLine(words)).toBe('The post also shows your daily target: 300 of 500 words that day.');

        resetFakeDom();
        const time = open({ dailyTargetMinutes: 60, targetMode: 'time' });
        type(time, 'Minutes', '45');
        expect(dayLine(time)).toBe('The post also shows your daily target: 55 of 60 minutes that day.');
    });

    it('is there only while the post is on', async () => {
        const modal = open({ dailyTargetWords: 500, defaultOn: false });
        expect(dayLine(modal)).toBeNull();
        await setting(modal, 'Post to community feed').toggle?.flip(true);
        expect(dayLine(modal)).toContain('620 of 500 words');
        await setting(modal, 'Post to community feed').toggle?.flip(false);
        expect(dayLine(modal)).toBeNull();
    });

    it('hands over the figures it showed, or that it showed none, when a target arrives before Save', async () => {
        const submit = vi.fn(async () => undefined);
        const save = (modal: FakeModal) => modal.contentEl.buttonNamed('Save').click();
        // Obsidian Sync brings the other computer's target in while the window is open.
        const none: { dailyTargetWords?: number } = {};
        const unset = open(none, submit);
        none.dailyTargetWords = 500;
        await save(unset);
        expect(submit).toHaveBeenLastCalledWith(expect.objectContaining({ postToFeed: true }), undefined);

        resetFakeDom();
        const was = { dailyTargetWords: 500 };
        const set = open(was, submit);
        was.dailyTargetWords = 900;
        expect(dayLine(set)).toBe('The post also shows your daily target: 620 of 500 words that day.');
        await save(set);
        expect(submit).toHaveBeenLastCalledWith(expect.anything(), { unit: 'words', done: 620, target: 500 });
    });

    it('is the only source of the figures the post carries', () => {
        const view = readFileSync('src/view/TimeLineView.ts', 'utf8');
        expect(view).toContain('projectSessionFeedPost(record, this.sessionPostBook(record), shownDay)');
    });

    it('says nothing without a daily target', () => {
        expect(dayLine(open({}))).toBeNull();
    });
});
