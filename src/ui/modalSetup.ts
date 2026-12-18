import { ButtonComponent, type Modal, Notice, setIcon } from 'obsidian';
import type RadialTimelinePlugin from '../main';
import { t } from '../i18n';
import { openSettingsTab } from '../utils/obsidianInternals';
import { TOOL_PATHS_SECTION } from '../utils/publishingProgress';

const destinations = {
    calendar: ['core', 'planetary'],
    beats: ['core', 'beats-story'],
    books: ['core', 'general'],
    acts: ['core', 'beats-acts'],
    colors: ['core', 'colors-subplot'],
    tools: ['publishing', TOOL_PATHS_SECTION],
    ai: ['ai', 'ai'],
} as const;

/** Opens Settings at the place that fixes the problem. False when Settings could not open; a notice says so. */
export function openSetup(plugin: RadialTimelinePlugin, target: keyof typeof destinations, dialog?: Modal): boolean {
    const [tab, section] = destinations[target];
    if (dialog && plugin.settingsTab?.revealBehindDialog(tab, section, dialog)) return true;
    if (!openSettingsTab(plugin.app) || !plugin.settingsTab) {
        new Notice(t('modalSetup.settingsUnavailable'));
        return false;
    }
    plugin.settingsTab.revealSettingsSection(tab, section, { force: true });
    return true;
}

export function setupPanel(parent: HTMLElement, message: string, title?: string) {
    const panel = parent.createDiv({ cls: 'ert-setup-prompt' });
    const icon = panel.createSpan({ cls: 'ert-setup-prompt__icon', attr: { 'aria-hidden': 'true' } });
    setIcon(icon, 'triangle-alert');
    const body = panel.createDiv();
    if (title) body.createEl('strong', { text: title });
    body.createDiv({ text: message, attr: { role: 'status' } });
    const actions = body.createDiv({ cls: 'ert-setup-prompt__actions' });
    return { panel, actions };
}

/** Keep the draft mounted and let the author explicitly retry a blocked operation. */
export function setupPrompt(parent: HTMLElement, message: string, label: string,
    open: () => void, recheck: () => void | Promise<void>, title?: string): HTMLElement {
    const { panel, actions } = setupPanel(parent, message, title);
    const configure = new ButtonComponent(actions).setButtonText(label).onClick(open);
    if (title) configure.setCta();
    new ButtonComponent(actions).setButtonText(t('ui.onboardingModal.checkAgain')).onClick(() => { void recheck(); });
    return panel;
}
