import { Notice, Setting, setIcon } from 'obsidian';
import type RadialTimelinePlugin from '../main';
import { t, tCount } from '../i18n';
import { setAccessibleLabel, setTooltip } from '../utils/domTooltip';
import { pendingNoteMigrations, planPovToNarration, POV_TO_NARRATION_ALERT_ID, type PovMigrationPlan } from '../utils/narrationMigration';
import { waitForMetadataResolved } from '../utils/metadataCacheWait';
import { acknowledgeHotfixHistory } from '../utils/pandocBundledLayouts';
import { getTemplateParts } from '../utils/yamlTemplateNormalize';
import { applyPovToNarration, renderPovReviewList } from './povToNarrationAlert';
import {
    applyAlertMigrations, dismissAlert, getActiveRefactorAlerts, getAllNotificationsForHistory,
    TEMPLATE_HOTFIX_ALERT_ID, type RefactorAlert,
} from './refactorAlerts';
import { addSettingDetails } from './settingDetails';

/** The same Core rows serve pending updates and the read-only history. */
export function renderCoreNotifications(
    container: HTMLElement,
    plugin: RadialTimelinePlugin,
    editor: { viewTemplate: () => void; refreshTemplate: () => void },
): () => void {
    let history: HTMLDetailsElement | undefined;

    function refresh(): void {
        const wasOpen = history?.open;
        history = undefined;
        container.empty();
        const plan = planPovToNarration(plugin.app, plugin.settings);
        const pending = pendingNoteMigrations(plugin.app, plugin.settings, plan);
        const active = getActiveRefactorAlerts(plugin.settings, pending);
        const processed = getAllNotificationsForHistory(plugin.settings, pending);
        for (const alert of active) renderRow(container, alert, true, plan);
        if (!processed.length) return;

        history = container.createEl('details', { cls: 'ert-notification-history' });
        history.createEl('summary', {
            text: t('ui.settingsTab.notificationsProcessed', { notifications: tCount('notification', processed.length) }),
        });
        history.open = !!wasOpen;
        for (const alert of processed) renderRow(history, alert, false, plan);
    }

    function renderRow(parent: HTMLElement, alert: RefactorAlert, active: boolean, plan: PovMigrationPlan): void {
        const row = new Setting(parent).setName(alert.title);
        row.settingEl.addClass('ert-notification');
        const icon = row.nameEl.createSpan({ cls: 'ert-notification__icon', attr: { 'aria-hidden': 'true' } });
        row.nameEl.prepend(icon);
        setIcon(icon, active ? alert.icon : 'history');

        const narration = alert.id === POV_TO_NARRATION_ALERT_ID;
        if (active && narration) {
            row.setDesc(plan.files.length
                ? t('ui.refactorAlerts.povToNarrationSummary', { scenes: tCount('scene', plan.files.length) })
                : t('ui.refactorAlerts.povToNarrationTemplateLine'));
            addSettingDetails(row.descEl, alert.description);
        } else {
            row.setDesc(alert.description);
        }
        if (narration) renderPovReviewList(plugin.app, row.descEl, plan);

        if (!active) return;
        row.settingEl.setAttribute('data-alert-id', alert.id);
        icon.addClass(`ert-notification__icon--${alert.severity}`);

        if (alert.migrations?.length) {
            if (alert.migratesNotes) {
                row.addButton(button => button.setButtonText(t('ui.refactorAlerts.reviewChanges')).onClick(async () => {
                    const { outcome, written } = await applyPovToNarration(plugin.app, plugin);
                    if (outcome === 'cancelled') return;
                    // After a partial run the alert stays. Count its scenes again once
                    // Obsidian has reread the notes that were written. With none written
                    // there is nothing to reread.
                    if (outcome === 'incomplete' && written > 0) await waitForMetadataResolved(plugin.app, 2000);
                    editor.refreshTemplate();
                    refresh();
                }));
            } else {
                row.addButton(button => button.setButtonText(t('ui.settingsTab.viewInYamlEditor')).onClick(editor.viewTemplate));
                row.addButton(button => button.setButtonText(t('ui.settingsTab.applyUpdate')).onClick(async () => {
                    const { settings } = plugin;
                    settings.sceneYamlTemplates = {
                        base: getTemplateParts('Scene', settings).base,
                        advanced: applyAlertMigrations(alert, settings.sceneYamlTemplates?.advanced ?? ''),
                    };
                    if (Array.isArray(settings.hoverMetadataFields)) {
                        settings.hoverMetadataFields = settings.hoverMetadataFields.map(field => {
                            const key = alert.migrations?.find(m => m.oldKey === field.key)?.newKey;
                            if (!key) return field;
                            return { ...field, key, label: field.label === field.key ? key : field.label };
                        });
                    }
                    await dismiss(alert);
                    new Notice(t('ui.settingsTab.templateUpdatedNotice'));
                }));
            }
        }

        if (alert.severity !== 'critical') {
            const close = row.controlEl.createEl('button', { cls: 'clickable-icon ert-notification__dismiss', attr: { type: 'button' } });
            setIcon(close, 'x');
            const label = t('ui.settingsTab.dismissAlert');
            setAccessibleLabel(close, `${label} — ${alert.title}`);
            setTooltip(close, label);
            close.onclick = () => dismiss(alert);
        }
    }

    async function dismiss(alert: RefactorAlert): Promise<void> {
        const { settings } = plugin;
        if (alert.id === TEMPLATE_HOTFIX_ALERT_ID) {
            // A future bundled update can raise the same notice again.
            settings.templateHotfixHistory = acknowledgeHotfixHistory(settings.templateHotfixHistory);
        } else {
            dismissAlert(alert.id, settings);
        }
        await plugin.saveSettings();
        if (alert.migrations?.length) editor.refreshTemplate();
        refresh();
    }

    refresh();
    return refresh;
}
