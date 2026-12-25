/*
 * Radial Timeline (tm) Plugin for Obsidian
 * Scene maintenance utilities (purge helpers)
 */

import { App, Notice, Modal, ButtonComponent, type Vault } from 'obsidian';
import type RadialTimelinePlugin from '../main';
import { clearPulseUpdated, getAllSceneData, getSubplotNamesFromFM } from './data';
import { isPulseStamp, pulseUpdateKeysIn } from '../utils/pulseUpdate';
import type { SceneData } from './types';
import { getActiveFrontmatterMappings } from '../utils/frontmatter';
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
 * old timestamp properties, and the stamp a run left in Pulse Update. The
 * author's own Pulse Update flag is left as it is. Returns whether anything
 * was there to remove.
 */
export function purgePulseFields(fmObj: Record<string, unknown>, mappings?: Record<string, string>): boolean {
    const hadPrevious = fmObj['previousSceneAnalysis'] !== undefined;
    const hadCurrent = fmObj['currentSceneAnalysis'] !== undefined;
    const hadNext = fmObj['nextSceneAnalysis'] !== undefined;
    const hadTimestamp = fmObj['Pulse Last Updated'] !== undefined || fmObj['Beats Last Updated'] !== undefined;
    const stampKeys = pulseUpdateKeysIn(fmObj, mappings).filter(key => isPulseStamp(fmObj[key]));
    const warningKeys = Object.keys(fmObj).filter(key => key.toLowerCase().replace(/[\s_-]/g, '') === 'pulsereviewwarning');

    delete fmObj['previousSceneAnalysis'];
    delete fmObj['currentSceneAnalysis'];
    delete fmObj['nextSceneAnalysis'];
    delete fmObj['Pulse Last Updated'];
    delete fmObj['Beats Last Updated'];
    warningKeys.forEach(key => { delete fmObj[key]; });
    // The property stays, empty, as the scene template has it.
    stampKeys.forEach(key => { fmObj[key] = null; });

    return [hadPrevious, hadCurrent, hadNext, hadTimestamp, stampKeys.length > 0, warningKeys.length > 0].some(Boolean);
}

/** Every property a purge removes or empties in this note, as the note has it: what its recovery copy holds. */
export function fieldsPurgeChanges(fmObj: Record<string, unknown>, mappings?: Record<string, string>): Record<string, unknown> {
    const after = { ...fmObj };
    purgePulseFields(after, mappings);
    return Object.fromEntries(Object.entries(fmObj).filter(([key, value]) => !(key in after) || after[key] !== value));
}

export async function purgeScenesBeats(
    plugin: RadialTimelinePlugin,
    vault: Vault,
    scenes: SceneData[]
): Promise<{ purgedCount: number; snapshotPath: string | null }> {
    const mappings = getActiveFrontmatterMappings(plugin.settings);
    const snapshotPath = await snapshotFrontmatterFields(plugin.app, scenes.map(scene => scene.file), {
        operation: 'scene-analysis-purge',
        selectFields: frontmatter => fieldsPurgeChanges(frontmatter, mappings),
        meta: {
            scope: 'scene-note',
            sceneCount: scenes.length
        }
    });

    let purgedCount = 0;
    for (const scene of scenes) {
        try {
            await plugin.app.fileManager.processFrontMatter(scene.file, (fm) => {
                if (purgePulseFields(fm as Record<string, unknown>, mappings)) {
                    purgedCount++;
                }
            });
            clearPulseUpdated(plugin.settings, scene.file.path);
            await plugin.pulsePassages?.clear(scene.file.path).catch(() => {
                console.warn('[Pulse] Could not retire the passage file.');
            });
        } catch (error) {
            console.error(`[purgeScenesBeats] Error purging beats from ${scene.file.path}:`, error);
        }
    }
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
