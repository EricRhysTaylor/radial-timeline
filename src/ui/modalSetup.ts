import { ButtonComponent, type Modal, Notice, setIcon } from 'obsidian';
import type RadialTimelinePlugin from '../main';
import { t } from '../i18n';
import { openSettingsTab } from '../utils/obsidianInternals';

const destinations = {
    calendar: ['core', 'planetary'],
    beats: ['core', 'beats-story'],
    books: ['core', 'general'],
    acts: ['core', 'beats-acts'],
    colors: ['core', 'colors-subplot'],
    tools: ['publishing', 'export-check'],
    ai: ['ai', 'ai'],
} as const;

export function openSetup(plugin: RadialTimelinePlugin, target: keyof typeof destinations, dialog?: Modal): void {
    const [tab, section] = destinations[target];
    if (dialog && plugin.settingsTab?.revealBehindDialog(tab, section, dialog)) return;
    if (!openSettingsTab(plugin.app) || !plugin.settingsTab) {
        new Notice(t('modalSetup.settingsUnavailable'));
        return;
    }
    plugin.settingsTab.revealSettingsSection(tab, section, { force: true });
}

/** Keep the draft mounted. Settings can open in another window, so let the
 * author explicitly recheck without depending on a focus or close event. */
export function setupPrompt(parent: HTMLElement, message: string, label: string,
    open: () => void, recheck: () => void | Promise<void>, title?: string): HTMLElement {
    const panel = parent.createDiv({ cls: 'ert-setup-prompt' });
    const icon = panel.createSpan({ cls: 'ert-setup-prompt__icon', attr: { 'aria-hidden': 'true' } });
    setIcon(icon, 'triangle-alert');
    const body = panel.createDiv();
    if (title) body.createEl('strong', { text: title });
    body.createDiv({ text: message, attr: { role: 'status' } });
    const actions = body.createDiv({ cls: 'ert-setup-prompt__actions' });
    const configure = new ButtonComponent(actions).setButtonText(label).onClick(open);
    if (title) configure.setCta();
    new ButtonComponent(actions).setButtonText(t('ui.onboardingModal.checkAgain')).onClick(() => { void recheck(); });
    return panel;
}
