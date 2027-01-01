/*
 * Radial Timeline (tm) Plugin for Obsidian
 * Copyright (c) 2025 Eric Rhys Taylor
 * Licensed under the Radial Timeline Source-Available License. See LICENSE file for details.
 *
 * “Check this text”: the pieces of one big file that may not be part of the
 * book, each with its first words and a switch. Import a manuscript and
 * Manuscript import both show it.
 */

import { ToggleComponent } from 'obsidian';
import { t, tCount } from '../i18n';
import type { DoubtfulText } from '../onboarding/adapters/oneFileReader';
import { setAccessibleLabel } from '../utils/domTooltip';
import { truncate } from './OnboardingScrivenerReview';

export interface CheckTextOptions {
    isIn: (doubt: DoubtfulText) => boolean;
    /** False when this switch would leave nothing in the book. */
    canFlip: (doubt: DoubtfulText) => boolean;
    /** Called when the switch is used, which can be long after it was drawn: read what is current here. */
    flip: (doubt: DoubtfulText) => void;
    /** Each switch as it is made, so the caller can put the focus back after drawing again. */
    onSwitch?: (el: HTMLElement, index: number) => void;
}

export function renderCheckText(section: HTMLElement, doubts: readonly DoubtfulText[], options: CheckTextOptions): void {
    section.createDiv({ cls: 'ert-one-drop__label', text: t('ui.oneDrop.checkText') });
    section.createDiv({ cls: 'ert-one-drop__muted', text: t('ui.oneDrop.checkTextMeans') });
    const nameOf = ({ kind, heading }: DoubtfulText): string => ({
        before: t('ui.oneDrop.doubtBefore'), first: t('ui.oneDrop.doubtFirst', { heading }), repeat: t('ui.oneDrop.doubtRepeat', { heading }), contents: t('ui.oneDrop.doubtContents'), properties: t('ui.oneDrop.doubtProperties'),
    })[kind];
    for (const [index, doubt] of doubts.entries()) {
        const isIn = options.isIn(doubt);
        const row = section.createDiv({ cls: 'ert-one-drop__doubt' });
        row.toggleClass('is-out', !isIn);
        const about = row.createDiv({ cls: 'ert-one-drop__doubt-about' });
        about.createDiv({ text: nameOf(doubt) });
        about.createDiv({ cls: 'ert-one-drop__muted', text: truncate(doubt.text.replace(/\s+/g, ' '), 160) });
        row.createSpan({ cls: 'ert-one-drop__count', text: tCount('word', doubt.words) });
        const toggle = new ToggleComponent(row).setValue(isIn).setDisabled(!options.canFlip(doubt)).onChange(() => options.flip(doubt));
        setAccessibleLabel(toggle.toggleEl, t('ui.oneDrop.keepText', { name: nameOf(doubt) }));
        options.onSwitch?.(toggle.toggleEl, index);
    }
}
