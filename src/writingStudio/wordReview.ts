import { getFrontMatterInfo, Notice, parseYaml, type App } from 'obsidian';
import type RadialTimelinePlugin from '../main';
import { t } from '../i18n';
import { hasDesktopFeatures } from '../platform/nodeModules';
import { setAccessibleLabel } from '../utils/domTooltip';
import { ensureManuscriptOutputFolder } from '../utils/aiOutput';
import { getEmbeddedAssetBytes } from '../utils/embeddedAssets';
import { getVaultAbsolutePath, runPandocOnContent } from '../utils/exportFormats';
import { markdownToWord } from '../utils/markdownToWord';
import { ensureManuscriptReferenceDocxInstalled } from '../utils/pandocBundledLayouts';
import { sanitizeCompiledManuscriptForPdf } from '../utils/manuscriptSanitize';
import { openWithDeviceApp } from '../utils/obsidianInternals';
import { isOpaqueSceneId, readSceneId } from '../utils/sceneIds';
import { ReviewDialog, dialogIntro, selectionCount } from './reviewDialogs';
import { editorialist, label, report } from './reviewStore';
import type { ReviewMark, ReviewPass } from './reviewModel';
import type { StudioBook } from './studioModel';
import { addWordNotes, shareable, wordComment, type WordScene, type WordNote } from './wordNotes';

const FILE_STEM = 'Studio review';

/** Save beside any earlier copy, never over one. */
async function saveCopy(app: App, folder: string, bytes: Uint8Array, current: () => boolean): Promise<string> {
    for (let copy = 1; ; copy++) {
        const path = `${folder}/${FILE_STEM}${copy === 1 ? '' : ` (${copy})`}.docx`;
        if (await app.vault.adapter.exists(path)) continue; // SAFE: a copy that Sync just brought may not be indexed yet
        if (!current()) throw new Error(label('conflict'));
        await app.vault.createBinary(path, new Uint8Array(bytes).buffer);
        return path;
    }
}

/** An iPad's Word is offered the saved file. It is saved either way, so a refusal is said and nothing is undone. */
export async function offerToWord(app: App, file: string): Promise<void> {
    let opened = false;
    try {
        opened = await openWithDeviceApp(app, file);
    } catch (error) {
        console.error('Word copy saved but not opened:', error);
    }
    if (!opened) new Notice(t('ui.exportDeliveryReviewModal.fileNotOpened'));
}

export async function writeCopy(plugin: RadialTimelinePlugin, book: StudioBook, author: string,
    selected: WordNote[], whole: boolean, current: () => boolean) {
    const scenes: WordScene[] = [];
    const parts: string[] = [];
    const marked = new Set(selected.map(n => n.mark.sceneId));
    const ids = book.scenes.map(s => s.sceneId);
    if (!selected.length || [...marked].some(id => !ids.includes(id))) throw new Error(label('missing'));
    for (const scene of book.scenes) {
        const id = scene.sceneId;
        if (!whole && (!id || !marked.has(id))) continue;
        const file = plugin.app.vault.getFileByPath(scene.path);
        if (!file || !id || !isOpaqueSceneId(id) || ids.indexOf(id) !== ids.lastIndexOf(id)) {
            throw new Error(label('wordSceneError', { scene: scene.title }));
        }
        const raw = await plugin.app.vault.read(file);
        const info = getFrontMatterInfo(raw);
        if (!info.exists || readSceneId(parseYaml(info.frontmatter) as Record<string, unknown> | null) !== id) throw new Error(label('conflict'));
        const body = sanitizeCompiledManuscriptForPdf(raw.slice(info.contentStart), {
            stripComments: true, stripAiComments: true, stripLinks: true, stripCallouts: true, stripBlockIds: true,
        });
        const heading = label('wordScene', { number: scene.index + 1 }) + ' · ' + id;
        scenes.push({ heading, notes: selected.filter(n => n.mark.sceneId === id) });
        parts.push('# ' + heading, body);
    }
    if (!current()) throw new Error(label('conflict'));
    const text = parts.join('\n\n');
    const withComments = (bytes: Uint8Array) => {
        if (!current()) throw new Error(label('conflict'));
        return addWordNotes(bytes, scenes, author, note => new Error(note
            ? label('wordAnchor', { quote: (note.mark.quote || note.text).slice(0, 70) })
            : label('wordFailed')));
    };
    const folder = await ensureManuscriptOutputFolder(plugin);
    // An iPad can't run Pandoc, so there the plugin writes the file itself.
    if (!hasDesktopFeatures()) {
        return saveCopy(plugin.app, folder, withComments(markdownToWord(text, getEmbeddedAssetBytes('pandoc/reference-manuscript.docx'))), current);
    }
    const dir = getVaultAbsolutePath(plugin, folder);
    if (!dir) throw new Error(label('wordDesktop'));
    const ref = ensureManuscriptReferenceDocxInstalled(plugin);
    if (!ref.path) throw new Error(ref.error ?? label('wordFailed'));
    const output = await runPandocOnContent(text, `${dir}/${FILE_STEM}.docx`, {
        targetFormat: 'docx', workingDir: dir, pandocPath: plugin.settings.pandocPath, referenceDocPath: ref.path,
        transformDocx: withComments,
    });
    return folder + '/' + output.split(/[\\/]/).pop();
}

export function importWord(plugin: RadialTimelinePlugin, folder: string) {
    const bridge = editorialist(plugin.app);
    if (!bridge?.importWord) { new Notice(label('wordInstall')); return; }
    const input = createEl('input', { type: 'file', attr: { accept: '.docx' } });
    input.onchange = () => {
        const file = input.files?.[0];
        if (file && bridge.importWord) void bridge.importWord(folder, file).catch(report);
    };
    input.click();
}

export function wordDialog(plugin: RadialTimelinePlugin, book: StudioBook, pass: ReviewPass,
    marks: ReviewMark[], current: () => boolean) {
    const modal = new ReviewDialog(plugin.app, 'wordExport');
    const el = modal.contentEl;
    dialogIntro(el, label('passLabel', { title: pass.title, author: pass.author }), label('wordPrivacy'));
    const controls = el.createDiv({ cls: 'ert-review-actions ert-review-filters' });
    const scope = setAccessibleLabel(controls.createEl('select', { cls: 'dropdown ert-review-select' }), label('wordScope'));
    scope.createEl('option', { value: 'selected', text: label('wordSelectedScenes') });
    scope.createEl('option', { value: 'all', text: label('wholeBook') });
    const search = setAccessibleLabel(controls.createEl('input', { type: 'search', placeholder: label('wordSearch') }), label('wordSearch'));
    const list = el.createDiv({ cls: 'ert-review-preview ert-review-word ert-review-choices' });
    const choices = shareable(marks).map(mark => {
        const scenes = book.scenes.filter(scene => scene.sceneId === mark.sceneId);
        const title = scenes.length === 1 ? scenes[0].title : label('missing');
        const row = list.createEl('label');
        const box = row.createEl('input', { type: 'checkbox' });
        box.disabled = scenes.length !== 1;
        const detail = row.createDiv();
        detail.createEl('strong', { text: title });
        if (mark.quote) detail.createEl('blockquote', { text: mark.quote });
        const text = wordComment(mark, label(mark.kind));
        detail.createDiv({ text });
        const terms = [title, text, mark.quote, ...mark.tags].join(' ').toLocaleLowerCase();
        return { row, box, terms, note: { mark, text } };
    });
    const empty = list.createEl('p', { text: label('wordNoMatch') });
    const only = controls.createEl('label');
    const selectedOnly = only.createEl('input', { type: 'checkbox' });
    only.createSpan({ text: label('wordSelected') });
    const chosen = () => choices.filter(c => c.box.checked && !c.box.disabled).map(c => c.note);
    const save = modal.controls('wordSave', async () => {
        const notes = chosen();
        const whole = scope.value === 'all';
        if (!current()) throw new Error(label('conflict'));
        const inputs = [scope, search, selectedOnly, ...choices.map(c => c.box)].filter(c => !c.disabled);
        for (const input of inputs) input.disabled = true;
        save.setText(label('wordWorking'));
        try {
            const file = await writeCopy(plugin, book, pass.author, notes, whole, () => current() && el.isConnected);
            new Notice(label('wordSaved', { file }), 15000);
            // On an iPad the file is hard to find from Word, so offer it to Word here.
            if (!hasDesktopFeatures()) await offerToWord(plugin.app, file);
        } catch (error) {
            for (const input of inputs) input.disabled = false;
            save.setText(label('wordSave'));
            if (el.isConnected) throw error;
        }
    });
    const count = selectionCount(save);
    const update = () => {
        const selected = chosen();
        save.disabled = !selected.length;
        for (const { row, box, terms } of choices) {
            row.toggleClass('ert-review-choice-selected', box.checked);
            row.toggleClass('is-hidden', selectedOnly.checked ? !box.checked : !terms.includes(search.value.trim().toLocaleLowerCase()));
        }
        empty.hidden = choices.some(c => !c.row.hasClass('is-hidden'));
        const scenes = scope.value === 'all' ? book.scenes.length : new Set(selected.map(n => n.mark.sceneId)).size;
        count.setText(label('wordCount', { marks: selected.length, scenes }));
    };
    search.oninput = scope.onchange = selectedOnly.onchange = update;
    for (const choice of choices) choice.box.onchange = update;
    update();
    modal.open();
}
