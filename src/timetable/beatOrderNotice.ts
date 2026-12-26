/*
 * Radial Timeline (tm) Plugin for Obsidian
 * Copyright (c) 2025 Eric Rhys Taylor
 * Licensed under the Radial Timeline Source-Available License. See LICENSE file for details.
 */

import { Notice } from 'obsidian';
import type RadialTimelinePlugin from '../main';
import { t } from '../i18n';
import { openSettingsTab } from '../utils/obsidianInternals';
import { noticeFragment } from '../utils/noticeFragment';

/**
 * A beat dropped where its order forbids: say why, and offer Settings → Core →
 * Story beats, where the beat system's order and acts are changed.
 */
export function showBeatOrderNotice(plugin: RadialTimelinePlugin, message: string): void {
    const fragment = noticeFragment();
    fragment.createSpan({ text: message });
    fragment.createEl('br');
    const link = fragment.createEl('a', { text: t('ui.timetable.beatOrderSettings'), href: '#' });
    const notice = new Notice(fragment, 10000);
    link.onClickEvent(event => {
        event.preventDefault();
        notice.hide();
        plugin.settingsTab?.setActiveTab('core');
        openSettingsTab(plugin.app);
        plugin.settingsTab?.revealSettingsSection('core', 'beats-story');
    });
}
