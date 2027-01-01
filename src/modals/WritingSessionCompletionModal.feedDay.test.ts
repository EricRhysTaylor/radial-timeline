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

const active: ActiveWritingSession = {
    id: 'now', mode: 'drafting', startedAt: '2026-05-12T16:00:00.000Z', lastResumedAt: '2026-05-12T16:00:00.000Z',
    elapsedMsBeforePause: 0, targetMode: 'words', typedWords: 300,
} as ActiveWritingSession;
const earlier: WritingSessionRecord[] = [{
    id: 'a', mode: 'drafting', startedAt: active.startedAt, endedAt: active.startedAt, sessionDate: '2026-05-12',
    elapsedMs: 10 * 60000, wordsAdded: 320, source: 'timer',
}];

function open(options: { eligible?: boolean; defaultOn?: boolean; dailyTargetWords?: number; dailyTargetMinutes?: number; targetMode?: 'words' | 'time' }): FakeModal {
    new WritingSessionCompletionModal({} as App, active, 30 * 60000, [], { typedWords: 300 }, [], {
        eligible: options.eligible ?? true,
        defaultOn: options.defaultOn ?? true,
        dayFor: figures => buildSessionPostDay({
            session: { id: active.id, mode: active.mode, startedAt: active.startedAt, endedAt: active.startedAt, ...figures },
            targetMode: options.targetMode ?? 'words', sessions: earlier,
            dailyTargetWords: options.dailyTargetWords, dailyTargetMinutes: options.dailyTargetMinutes,
        }),
    }, false, undefined, async () => undefined).open();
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

    it('says nothing without a daily target', () => {
        expect(dayLine(open({}))).toBeNull();
    });
});
