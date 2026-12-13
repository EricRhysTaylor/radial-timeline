/*
 * Create subplot: the one dialog behind every way of starting a subplot (an
 * empty ring on the timeline, the Subplot Manager, a scene's menu). It asks
 * for a name and a first scene, since a subplot exists only while a scene
 * lists it. Opened from a scene, that scene is the first one and the dialog
 * asks for the name alone.
 */

import { Notice, type App, type TFile } from 'obsidian';
import { ErtModal } from '../ui/ErtModal';
import { t } from '../i18n';
import { setAccessibleLabel } from '../utils/domTooltip';
import { scheduleFocusAfterPaint } from '../utils/domFocus';
import { getActiveBookTitle } from '../utils/books';
import { getMainPlotName } from '../utils/mainPlot';
import { formatMemberships } from '../services/SubplotMembership';
import {
    createSubplot,
    listSubplotNames,
    listSubplotScenes,
    subplotNameProblem,
    type SubplotCreationHost,
    type SubplotSceneOption,
} from '../services/SubplotCreation';
import { describeSceneFile } from '../view/interactions/SubplotRingDragController';

type FirstSceneChoice = { kind: 'existing'; scene: SubplotSceneOption } | { kind: 'new' };

export interface CreateSubplotModalOptions {
    bookTitle: string;
    /** The book's scenes in manuscript order. */
    scenes: readonly SubplotSceneOption[];
    /** The subplots a new name may not repeat. */
    existingNames: readonly string[];
    /** The scene the dialog was opened from. It is the first scene; the dialog asks for the name only. */
    presetScene?: SubplotSceneOption;
    /** Write the subplot. Rejects with the reason when nothing was written. */
    onCreate: (name: string, first: FirstSceneChoice) => Promise<void>;
}

let radioGroups = 0;

export class CreateSubplotModal extends ErtModal {
    private name = '';
    private first: 'existing' | 'new';
    private scene: SubplotSceneOption | null;
    private busy = false;

    constructor(app: App, private readonly options: CreateSubplotModalOptions) {
        super(app);
        this.scene = options.presetScene ?? null; // SAFE: no scene is chosen until the author picks one
        this.first = options.presetScene || options.scenes.length > 0 ? 'existing' : 'new';
    }

    private nameProblem(): string | null {
        const problem = subplotNameProblem(this.name, this.options.existingNames);
        if (!problem) return null;
        return problem.kind === 'taken'
            ? t('ui.createSubplot.nameTaken', { subplot: problem.name })
            : t('ui.createSubplot.nameReserved', { name: this.name });
    }

    /** What Create will do to the first scene, in one sentence. */
    private resultText(): string {
        const subplot = this.name || t('ui.createSubplot.unnamed');
        if (this.first === 'existing') {
            return this.scene
                ? t('ui.createSubplot.existingResult', { scene: this.scene.title, subplots: formatMemberships(this.scene.memberships), subplot })
                : ''; // SAFE: nothing to describe until a scene is chosen
        }
        const last = this.options.scenes[this.options.scenes.length - 1];
        return last
            ? t('ui.createSubplot.newSceneAfter', { scene: last.title, subplot })
            : t('ui.createSubplot.newSceneFirst', { mainPlot: getMainPlotName(), subplot });
    }

    onOpen(): void {
        const { contentEl } = this;
        const { scenes, presetScene, bookTitle } = this.options;
        contentEl.empty();
        this.applyShell({ size: 'md', shellClasses: ['ert-modal--create-subplot'] });
        this.mountHeader({
            badge: { text: t('ui.createSubplot.badge') },
            title: t('ui.createSubplot.title'),
            subtitle: presetScene
                ? t('ui.createSubplot.subtitleFromScene', { book: bookTitle, scene: presetScene.title })
                : t('ui.createSubplot.subtitle', { book: bookTitle }),
        });

        const nameRow = contentEl.createDiv({ cls: 'setting-item' });
        nameRow.createDiv({ cls: 'setting-item-name', text: t('ui.createSubplot.nameLabel') });
        const input = nameRow.createDiv({ cls: 'setting-item-control' }).createEl('input', { type: 'text', attr: { placeholder: t('ui.createSubplot.nameLabel') } });
        setAccessibleLabel(input, t('ui.createSubplot.nameLabel'));
        const problemEl = contentEl.createDiv({ cls: 'ert-create-subplot__problem', attr: { role: 'alert' } });

        let existingRadio: HTMLInputElement | null = null;
        let newRadio: HTMLInputElement | null = null;
        let select: HTMLSelectElement | null = null;
        if (!presetScene && scenes.length > 0) {
            contentEl.createDiv({ cls: 'ert-section-title', text: t('ui.createSubplot.firstSceneTitle') });
            const group = contentEl.createDiv({ cls: 'ert-create-subplot__choices', attr: { role: 'radiogroup' } });
            setAccessibleLabel(group, t('ui.createSubplot.firstSceneTitle'));
            const groupName = `ert-create-subplot-first-${++radioGroups}`;
            const addChoice = (value: 'existing' | 'new', label: string): HTMLInputElement => {
                const row = group.createEl('label', { cls: 'ert-create-subplot__choice' });
                const radio = row.createEl('input', { type: 'radio', attr: { name: groupName, value } });
                radio.checked = this.first === value;
                row.createSpan({ text: label });
                radio.addEventListener('change', () => {
                    if (!radio.checked) return;
                    this.first = value;
                    update();
                });
                return radio;
            };
            existingRadio = addChoice('existing', t('ui.createSubplot.existingScene'));
            select = group.createEl('select', { cls: 'dropdown ert-create-subplot__scene' });
            setAccessibleLabel(select, t('ui.createSubplot.chooseScene'));
            select.createEl('option', { text: t('ui.createSubplot.chooseScene'), attr: { value: '' } });
            for (const scene of scenes) select.createEl('option', { text: scene.title, attr: { value: scene.path } });
            select.addEventListener('change', () => {
                this.scene = scenes.find(scene => scene.path === select?.value) ?? null; // SAFE: the first option is "Choose a scene…", which chooses none
                if (this.scene && existingRadio) {
                    existingRadio.checked = true;
                    this.first = 'existing';
                }
                update();
            });
            newRadio = addChoice('new', t('ui.createSubplot.newScene'));
        }
        const resultEl = contentEl.createDiv({ cls: 'ert-create-subplot__result' });

        const actions = this.mountActions();
        const cancel = actions.createEl('button', { text: t('common.cancel') });
        cancel.addEventListener('click', () => this.close());
        // mod-cta: Obsidian's main-button colour, as ButtonComponent.setCta() gives the other dialogs.
        const confirm = actions.createEl('button', { cls: ['ert-mod-cta', 'mod-cta'], text: t('ui.createSubplot.create') });

        let failure = '';
        const update = (): void => {
            const issue = this.nameProblem() ?? failure;
            problemEl.setText(issue);
            problemEl.toggle(!!issue);
            const result = this.resultText();
            resultEl.setText(result);
            resultEl.toggle(!!result);
            if (select) select.disabled = this.busy;
            for (const control of [input, existingRadio, newRadio, cancel]) if (control) control.disabled = this.busy;
            const sceneReady = this.first === 'new' || !!this.scene;
            confirm.disabled = this.busy || !this.name || !!this.nameProblem() || !sceneReady;
        };
        const create = async (): Promise<void> => {
            if (confirm.disabled) return;
            const first: FirstSceneChoice = this.first === 'existing' && this.scene ? { kind: 'existing', scene: this.scene } : { kind: 'new' };
            this.busy = true;
            failure = '';
            update();
            try {
                await this.options.onCreate(this.name, first);
                this.busy = false;
                this.close();
            } catch (error) {
                console.error('[CreateSubplot] Could not create the subplot:', error);
                failure = t('ui.createSubplot.failed', { error: error instanceof Error ? error.message : String(error) });
                this.busy = false;
                update();
            }
        };
        input.addEventListener('input', () => {
            this.name = input.value.trim();
            failure = '';
            update();
        });
        input.addEventListener('keydown', (event: KeyboardEvent) => {
            if (event.key !== 'Enter' || event.isComposing) return;
            event.preventDefault();
            void create();
        });
        confirm.addEventListener('click', () => { void create(); });
        update();
        scheduleFocusAfterPaint(input);
    }

    close(): void {
        if (this.busy) return;
        super.close();
    }

    onClose(): void {
        this.contentEl.empty();
    }
}

/**
 * Open Create subplot for the active book. With `sceneFile`, that scene is the
 * subplot's first scene. `onChanged` runs once the scene is written, so the
 * caller can redraw what shows it.
 */
export async function openCreateSubplotDialog(
    host: SubplotCreationHost,
    options: { sceneFile?: TFile; onChanged: () => void }
): Promise<void> {
    const scenes = listSubplotScenes(await host.getSceneData());
    const presetScene = options.sceneFile ? scenes.find(scene => scene.path === options.sceneFile?.path) : undefined;
    if (options.sceneFile && !presetScene) {
        new Notice(t('ui.createSubplot.sceneMissing', { scene: options.sceneFile.basename }), 5000);
        return;
    }
    new CreateSubplotModal(host.app, {
        bookTitle: getActiveBookTitle(host.settings),
        scenes,
        existingNames: listSubplotNames(scenes),
        presetScene,
        onCreate: async (name, first) => {
            if (first.kind === 'new') {
                await createSubplot(host, name, { kind: 'new' }, options.onChanged);
                return;
            }
            const file = host.app.vault.getFileByPath(first.scene.path);
            if (!file) throw new Error(t('ui.createSubplot.sceneMissing', { scene: first.scene.title }));
            await createSubplot(host, name, { kind: 'existing', file, itemLabel: describeSceneFile(file.basename) }, options.onChanged);
        },
    }).open();
}
