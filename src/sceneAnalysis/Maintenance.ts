/*
 * Radial Timeline (tm) Plugin for Obsidian
 * Scene maintenance utilities (purge helpers)
 */

import { App, Notice, Modal, ButtonComponent, type Vault } from 'obsidian';
import type RadialTimelinePlugin from '../main';
import { clearPulseUpdated, getAllSceneData, getSubplotNamesFromFM } from './data';
import { analysisFieldsOf, PULSE_REVIEW_WARNING_FIELD } from './FileUpdater';
import { isPulseStamp, pulseUpdateKeysIn, rememberPulseStamps, removablePulseFields } from '../utils/pulseUpdate';
import type { SceneData } from './types';
import { fieldsChangedBy, getActiveFrontmatterMappings } from '../utils/frontmatter';
import { snapshotFrontmatterFields } from '../utils/logVaultOps';
import { t, tCount } from '../i18n';
import { createModalBar } from '../ui/modalBar';

class PurgeConfirmationModal extends Modal {
    constructor(
        app: App,
        private readonly message: string,
        private readonly details: string[],
        private readonly onConfirm: () => void
    ) {
        super(app);
    }

    onOpen(): void {
        const { contentEl, modalEl, titleEl } = this;
        titleEl.setText('');
        contentEl.empty();

        if (modalEl) {
            modalEl.classList.add('ert-ui', 'ert-scope--modal', 'ert-modal-shell', 'ert-modal--scene-analysis-purge-confirm');
        }
        contentEl.addClass('ert-modal-container', 'ert-stack');
        contentEl.addClass('ert-purge-confirm-modal');

        const hero = createModalBar(contentEl, 'ert-modal-header');
        hero.createSpan({ text: t('sceneAnalysis.maintenance.purge.badgeWarning'), cls: 'ert-modal-badge' });
        hero.createDiv({ text: t('sceneAnalysis.maintenance.purge.title'), cls: 'ert-modal-title' });
        contentEl.createDiv({ text: t('sceneAnalysis.maintenance.purge.subtitle'), cls: 'ert-modal-subtitle' });

        const card = contentEl.createDiv({ cls: 'ert-glass-card ert-purge-confirm-card' });

        const messageEl = card.createDiv({ cls: 'ert-purge-message' });
        messageEl.setText(this.message);

        const detailsEl = card.createDiv({ cls: 'ert-purge-details' });
        detailsEl.createDiv({ text: t('sceneAnalysis.maintenance.purge.dangerHeader'), cls: 'ert-purge-danger' });
        const listEl = detailsEl.createEl('ul', { cls: 'ert-purge-list' });
        this.details.forEach(detail => {
            const li = listEl.createEl('li');
            // Render backtick-wrapped segments as inline code for clearer YAML key styling
            detail
                .split(/(`[^`]+`)/g)
                .filter(Boolean)
                .forEach(part => {
                    if (part.startsWith('`') && part.endsWith('`')) {
                        li.createEl('code', { text: part.slice(1, -1) });
                    } else {
                        li.appendText(part);
                    }
                });
        });

        const warningEl = card.createDiv({ cls: 'ert-purge-warning' });
        warningEl.setText(t('sceneAnalysis.maintenance.purge.areYouSure'));

        const buttonRow = contentEl.createDiv({ cls: 'ert-modal-actions' });
        new ButtonComponent(buttonRow)
            .setButtonText(t('sceneAnalysis.maintenance.purge.buttonCancel'))
            .onClick(() => this.close());
        new ButtonComponent(buttonRow)
            .setButtonText(t('sceneAnalysis.maintenance.purge.buttonPurge'))
            .setDestructive()
            .onClick(() => {
                this.close();
                this.onConfirm();
            });
    }
}

/**
 * Remove a scene's Pulse from its frontmatter: the three analysis lists, the
 * old timestamp and warning properties, and the stamp a run left in Pulse Update. The
 * author's own Pulse Update flag is left as it is, and so are their words and
 * a name they mapped. Returns whether anything
 * was there to remove.
 */
export function purgePulseFields(fmObj: Record<string, unknown>, mappings?: Record<string, string>): boolean {
    const lists = analysisFieldsOf(mappings).filter(key => fmObj[key] !== undefined);
    const oldKeys = removablePulseFields(fmObj, ['Pulse Last Updated', 'Beats Last Updated', PULSE_REVIEW_WARNING_FIELD], mappings);
    const stampKeys = pulseUpdateKeysIn(fmObj, mappings).filter(key => isPulseStamp(fmObj[key]));

    [...lists, ...oldKeys].forEach(key => { delete fmObj[key]; });
    // The property stays, empty, as the scene template has it.
    stampKeys.forEach(key => { fmObj[key] = null; });

    return lists.length + oldKeys.length + stampKeys.length > 0;
}

export async function purgeScenesBeats(
    plugin: RadialTimelinePlugin,
    vault: Vault,
    scenes: SceneData[]
): Promise<{ purgedCount: number; snapshotPath: string | null }> {
    const mappings = getActiveFrontmatterMappings(plugin.settings);
    const snapshotPath = await snapshotFrontmatterFields(plugin.app, scenes.map(scene => scene.file), {
        operation: 'scene-analysis-purge',
        selectFields: frontmatter => fieldsChangedBy(frontmatter, copy => { purgePulseFields(copy, mappings); }),
        meta: {
            scope: 'scene-note',
            sceneCount: scenes.length
        }
    });

    let purgedCount = 0;
    // Kept once every scene is done: a time is what a copy's stamp may be known by, wherever the copy comes in the batch.
    const stamps: string[] = [];
    const purged: string[] = [];
    for (const scene of scenes) {
        try {
            await plugin.app.fileManager.processFrontMatter(scene.file, (fm) => {
                stamps.push(...Object.values(fm as Record<string, unknown>).filter(isPulseStamp));
                if (purgePulseFields(fm as Record<string, unknown>, mappings)) {
                    purgedCount++;
                }
            });
            purged.push(scene.file.path);
            await plugin.pulsePassages?.clear(scene.file.path).catch(() => {
                console.warn('[Pulse] Could not retire the passage file.');
            });
        } catch (error) {
            console.error(`[purgeScenesBeats] Error purging beats from ${scene.file.path}:`, error);
        }
    }
    rememberPulseStamps(plugin.settings, stamps);
    purged.forEach(path => clearPulseUpdated(plugin.settings, path));
    return { purgedCount, snapshotPath };
}

export async function purgeBeatsByManuscriptOrder(
    plugin: RadialTimelinePlugin,
    vault: Vault
): Promise<void> {
    try {
        const allScenes = await getAllSceneData(plugin, vault);
        if (allScenes.length === 0) {
            new Notice(t('sceneAnalysis.maintenance.purge.noScenes'));
            return;
        }

        const modal = new PurgeConfirmationModal(
            plugin.app,
            t('sceneAnalysis.maintenance.purge.confirmManuscript', { scenes: tCount('scene', allScenes.length) }),
            [
                t('sceneAnalysis.maintenance.purge.detailFields'),
                t('sceneAnalysis.maintenance.purge.detailPulseUpdate')
            ],
            () => { void (async () => {
                const notice = new Notice(t('sceneAnalysis.maintenance.purge.noticeStart'), 0);
                const result = await purgeScenesBeats(plugin, vault, allScenes);

                notice.hide();
                await plugin.saveSettings();
                plugin.refreshTimelineIfNeeded(null);
                const parts = [t('sceneAnalysis.maintenance.purge.resultManuscript', { purged: result.purgedCount, scenes: tCount('scene', allScenes.length) })];
                if (result.snapshotPath) {
                    parts.push(t('sceneAnalysis.maintenance.purge.archived', { path: result.snapshotPath }));
                }
                new Notice(parts.join(' '));
            })(); }
        );

        modal.open();
    } catch (error) {
        console.error('[purgeBeatsByManuscriptOrder] Error:', error);
        new Notice(t('sceneAnalysis.maintenance.purge.errorGeneric'));
    }
}

export async function purgeBeatsBySubplotName(
    plugin: RadialTimelinePlugin,
    vault: Vault,
    subplotName: string
): Promise<void> {
    try {
        const allScenes = await getAllSceneData(plugin, vault);
        const filtered = allScenes.filter(scene => getSubplotNamesFromFM(scene.frontmatter).includes(subplotName));

        if (filtered.length === 0) {
            new Notice(t('sceneAnalysis.pipeline.notices.noScenesForSubplot', { name: subplotName }));
            return;
        }

        const modal = new PurgeConfirmationModal(
            plugin.app,
            t('sceneAnalysis.maintenance.purge.confirmSubplot', { scenes: tCount('scene', filtered.length), name: subplotName }),
            [
                t('sceneAnalysis.maintenance.purge.detailFields'),
                t('sceneAnalysis.maintenance.purge.detailPulseUpdate')
            ],
            () => { void (async () => {
                const notice = new Notice(t('sceneAnalysis.maintenance.purge.noticeStartSubplot', { name: subplotName }), 0);
                const result = await purgeScenesBeats(plugin, vault, filtered);

                notice.hide();
                await plugin.saveSettings();
                plugin.refreshTimelineIfNeeded(null);
                const parts = [t('sceneAnalysis.maintenance.purge.resultSubplot', { purged: result.purgedCount, scenes: tCount('scene', filtered.length), name: subplotName })];
                if (result.snapshotPath) {
                    parts.push(t('sceneAnalysis.maintenance.purge.archived', { path: result.snapshotPath }));
                }
                new Notice(parts.join(' '));
            })(); }
        );

        modal.open();
    } catch (error) {
        console.error(`[purgeBeatsBySubplotName] Error purging subplot "${subplotName}":`, error);
        new Notice(t('sceneAnalysis.maintenance.purge.errorGeneric'));
    }
}
