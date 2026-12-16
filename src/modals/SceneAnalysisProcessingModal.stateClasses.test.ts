/**
 * The Pulse dialog's cards and tiles carry their state as classes that follow
 * every change, so its CSS needs no :has() (Obsidian's plugin scanner flags it).
 * Each test drives the change the author makes and reads the class.
 */
import { describe, expect, it, vi } from 'vitest';
import type { App } from 'obsidian';
import type RadialTimelinePlugin from '../main';
import { FakeElement } from '../../tests/mocks/fakeDom';

vi.mock('../utils/domTooltip', () => ({ setTooltip: vi.fn(), setAccessibleLabel: vi.fn() }));

import { SceneAnalysisProcessingModal } from './SceneAnalysisProcessingModal';

interface Internals {
    createModeOption(container: FakeElement, mode: string, title: string, description: string, isDefault: boolean): FakeElement;
    markQueueStatus(id: string, status: 'success' | 'error', grade?: 'A' | 'B' | 'C'): void;
    setTripletNote(prev: string, current: string, next: string): void;
    showCompletionSummary(status: string): void;
    queueItems: Map<string, FakeElement>;
    queueData: { id: string; label: string; detail: string }[];
    queueNoteEl?: FakeElement;
    modeOptions: unknown[];
}

class ContentElement extends FakeElement {
    querySelectorAll(): FakeElement[] { return []; }
}

function openModal(): { modal: SceneAnalysisProcessingModal; inner: Internals } {
    const plugin = { settings: { logApiInteractions: false } } as unknown as RadialTimelinePlugin;
    const modal = new SceneAnalysisProcessingModal({} as App, plugin, async () => 1, vi.fn());
    Object.assign(modal, { contentEl: new ContentElement(), titleEl: new FakeElement() });
    return { modal, inner: modal as unknown as Internals };
}

/** A radio the way the browser keeps a group: checking one unchecks the rest, then the checked one fires change. */
function choose(radios: FakeElement[], picked: FakeElement): void {
    for (const radio of radios) radio.checked = radio === picked;
    picked.dispatch('change');
}

describe('Pulse mode cards: the checked card is marked by a class', () => {
    function drawCards() {
        const { inner } = openModal();
        const container = new FakeElement();
        inner.modeOptions = [];
        const radios = [
            inner.createModeOption(container, 'open', 'Open', 'Open scenes', false),
            inner.createModeOption(container, 'flagged', 'Flagged', 'Flagged scenes', true),
            inner.createModeOption(container, 'force-all', 'All', 'Every scene', false),
        ];
        const cards = container.find('ert-pulse-mode-option');
        return { radios, cards };
    }
    const checked = (cards: FakeElement[]) => cards.map(card => card.hasClass('is-checked'));

    it('marks the default card when the dialog opens', () => {
        const { cards } = drawCards();
        expect(checked(cards)).toEqual([false, true, false]);
    });

    it('moves the mark to each card the author picks, and off the one before', () => {
        const { radios, cards } = drawCards();
        choose(radios, radios[0]);
        expect(checked(cards)).toEqual([true, false, false]);
        choose(radios, radios[2]);
        expect(checked(cards)).toEqual([false, false, true]);
    });

    it('draws the focus ring only for keyboard focus, and drops it on blur', () => {
        const { radios, cards } = drawCards();
        let keyboard = true;
        for (const radio of radios) Object.assign(radio, { matches: (selector: string) => selector === ':focus-visible' && keyboard });
        radios[1].dispatch('focus');
        expect(cards[1].hasClass('is-focus-visible')).toBe(true);
        radios[1].dispatch('blur');
        expect(cards[1].hasClass('is-focus-visible')).toBe(false);
        keyboard = false;
        radios[0].dispatch('focus');
        expect(cards[0].hasClass('is-focus-visible')).toBe(false);
    });

    it('draws the ring when a card focused by a click is then used with the keyboard', () => {
        const { radios, cards } = drawCards();
        let keyboard = false;
        Object.assign(radios[0], { matches: (selector: string) => selector === ':focus-visible' && keyboard });
        radios[0].dispatch('focus');
        expect(cards[0].hasClass('is-focus-visible')).toBe(false);
        keyboard = true;
        radios[0].dispatch('keyup');
        expect(cards[0].hasClass('is-focus-visible')).toBe(true);
    });
});

describe('Pulse ruler: a tile is outlined while its grade is pressed', () => {
    function rulerWithGrades() {
        const { inner } = openModal();
        inner.queueData = [
            { id: 'a.md', label: '1', detail: 'Opening' },
            { id: 'b.md', label: '2', detail: 'Middle' },
        ];
        for (const item of inner.queueData) inner.queueItems.set(item.id, new FakeElement());
        inner.markQueueStatus('a.md', 'success', 'A');
        inner.markQueueStatus('b.md', 'success', 'B');
        const tile = (id: string) => inner.queueItems.get(id)!;
        const grade = (id: string) => tile(id).find('ert-pulse-symbol')[0];
        return { inner, tile, grade };
    }

    it('outlines the tile whose grade the author presses, and moves the outline with the next press', () => {
        const { tile, grade } = rulerWithGrades();
        expect(tile('a.md').hasClass('ert-is-pressed')).toBe(false);
        grade('a.md').click();
        expect(grade('a.md').getAttribute('aria-pressed')).toBe('true');
        expect(tile('a.md').hasClass('ert-is-pressed')).toBe(true);
        grade('b.md').click();
        expect(tile('a.md').hasClass('ert-is-pressed')).toBe(false);
        expect(grade('a.md').getAttribute('aria-pressed')).toBe('false');
        expect(tile('b.md').hasClass('ert-is-pressed')).toBe(true);
    });

    it('drops the outline when the author presses the same grade again', () => {
        const { tile, grade } = rulerWithGrades();
        grade('a.md').click();
        grade('a.md').click();
        expect(grade('a.md').getAttribute('aria-pressed')).toBe('false');
        expect(tile('a.md').hasClass('ert-is-pressed')).toBe(false);
    });

    it('keeps the outline when the pressed scene is graded again, and drops it when the scene then fails', () => {
        const { inner, tile, grade } = rulerWithGrades();
        grade('a.md').click();
        inner.markQueueStatus('a.md', 'success', 'C');
        expect(grade('a.md').getAttribute('aria-pressed')).toBe('true');
        expect(tile('a.md').hasClass('ert-is-pressed')).toBe(true);
        inner.markQueueStatus('a.md', 'error');
        expect(tile('a.md').find('ert-pulse-symbol')).toHaveLength(0);
        expect(tile('a.md').hasClass('ert-is-pressed')).toBe(false);
    });
});

describe('Pulse ruler note: the tally layout is marked by a class', () => {
    it('marks the note when the run ends with grades, and clears it when the triplet returns', () => {
        const { inner } = openModal();
        const note = new FakeElement();
        inner.queueNoteEl = note;
        inner.queueData = [{ id: 'a.md', label: '1', detail: 'Opening' }];
        inner.queueItems.set('a.md', new FakeElement());
        inner.markQueueStatus('a.md', 'success', 'A');

        inner.showCompletionSummary('Done');
        expect(note.find('ert-pulse-tally')).toHaveLength(3);
        expect(note.hasClass('ert-pulse-ruler-note--tally')).toBe(true);

        inner.setTripletNote('1', '2', '3');
        expect(note.find('ert-pulse-tally')).toHaveLength(0);
        expect(note.hasClass('ert-pulse-ruler-note--tally')).toBe(false);
    });

    it('leaves the note unmarked when the run ends without a grade', () => {
        const { inner } = openModal();
        const note = new FakeElement();
        inner.queueNoteEl = note;
        inner.showCompletionSummary('Done');
        expect(note.find('ert-pulse-tally')).toHaveLength(0);
        expect(note.hasClass('ert-pulse-ruler-note--tally')).toBe(false);
    });
});
