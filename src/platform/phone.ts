/*
 * Radial Timeline (tm) Plugin for Obsidian
 * Copyright (c) 2025 Eric Rhys Taylor
 * Licensed under a Source-Available, Non-Commercial License. See LICENSE file for details.
 */
/**
 * Radial Timeline on a phone: a message, and nothing else.
 *
 * Obsidian has one switch for every mobile device, so a plugin that runs on a
 * tablet also loads on a phone. There it reads no settings and writes nothing,
 * so a phone can't change what the computer and tablet share.
 */
import { ItemView, Notice, Platform, PluginSettingTab, Setting, type Plugin, type SettingDefinitionItem, type WorkspaceLeaf } from 'obsidian';
import { t } from '../i18n';
import { BOOK_FROM_COMMUNITY_PROTOCOL_ACTION } from '../services/BookFromCommunityLinkService';
import { BOOK_NAME_PROTOCOL_ACTION } from '../services/BookNameLinkService';
import { SCENE_RELEASE_PROTOCOL_ACTION } from '../communityShare/sceneReleaseLink';
import { TIMELINE_VIEW_TYPE } from '../view/TimeLineView';
import { WRITING_STUDIO_VIEW_TYPE } from '../writingStudio/constants';

/** The narrowest screen, in points, that counts as a tablet: Obsidian's own limit. */
const TABLET_MIN_SCREEN = 600;
/** On this device only, never synced: the message has been shown. */
const PHONE_NOTICE_STORAGE = 'rt.phone-notice-shown';

/**
 * True on a phone. Obsidian's `Platform.isPhone` goes by the window, so it calls
 * an iPad a phone while Obsidian is in a narrow Split View. The screen's size
 * doesn't change with the window.
 */
export function isPhoneScreen(): boolean {
    return Platform.isMobile && Math.min(window.screen.width, window.screen.height) < TABLET_MIN_SCREEN;
}

class PhoneSettingTab extends PluginSettingTab {
    getSettingDefinitions(): SettingDefinitionItem[] {
        return [{ name: t('ui.phone.title'), desc: t('ui.phone.body') }];
    }
}

/**
 * A tab left open on a tablet can reach a phone with the vault (iCloud carries
 * the tab layout). It says why it is empty, and hands its state back as it came.
 */
class PhoneView extends ItemView {
    private kept: Record<string, unknown> = {};
    constructor(leaf: WorkspaceLeaf, private readonly type: string) { super(leaf); }
    getViewType(): string { return this.type; }
    getDisplayText(): string { return t('ui.phone.name'); }
    getState(): Record<string, unknown> { return this.kept; }
    async setState(state: unknown): Promise<void> {
        this.kept = state && typeof state === 'object' ? state as Record<string, unknown> : {}; // SAFE: handed back unread
    }
    async onOpen(): Promise<void> {
        this.contentEl.empty();
        new Setting(this.contentEl).setName(t('ui.phone.title')).setDesc(t('ui.phone.body'));
    }
}

/** Say it once on each phone, then whenever its settings, a tab or a Community link are opened. */
export function startOnPhone(plugin: Plugin): void {
    const say = (): void => { new Notice(`${t('ui.phone.title')} ${t('ui.phone.body')}`, 10_000); };
    plugin.addSettingTab(new PhoneSettingTab(plugin.app, plugin));
    for (const type of [TIMELINE_VIEW_TYPE, WRITING_STUDIO_VIEW_TYPE]) {
        plugin.registerView(type, leaf => new PhoneView(leaf, type));
    }
    for (const action of [SCENE_RELEASE_PROTOCOL_ACTION, BOOK_FROM_COMMUNITY_PROTOCOL_ACTION, BOOK_NAME_PROTOCOL_ACTION]) {
        plugin.registerObsidianProtocolHandler(action, say);
    }
    if (plugin.app.loadLocalStorage(PHONE_NOTICE_STORAGE)) return;
    plugin.app.saveLocalStorage(PHONE_NOTICE_STORAGE, true);
    say();
}
