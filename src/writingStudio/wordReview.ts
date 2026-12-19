import { getFrontMatterInfo, Notice, parseYaml } from 'obsidian';
import type RadialTimelinePlugin from '../main';
import { notePicker } from './notePicker';
import { ensureManuscriptOutputFolder } from '../utils/aiOutput';
import { getVaultAbsolutePath, runPandocOnContent } from '../utils/exportFormats';
import { ensureManuscriptReferenceDocxInstalled } from '../utils/pandocBundledLayouts';
import { sanitizeCompiledManuscriptForPdf } from '../utils/manuscriptSanitize';
import { isOpaqueSceneId, readSceneId } from '../utils/sceneIds';
import { ReviewDialog } from './reviewDialogs';
import { editorialist, label, report } from './reviewStore';
import type { ReviewMark, ReviewPass } from './reviewModel';
import type { StudioBook } from './studioModel';
import { addWordNotes, wordComment, type WordScene, type WordNote } from './wordNotes';

async function writeCopy(plugin: RadialTimelinePlugin, book: StudioBook, author: string,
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
    const folder = await ensureManuscriptOutputFolder(plugin);
    const dir = getVaultAbsolutePath(plugin, folder);
    if (!dir) throw new Error(label('wordDesktop'));
    const ref = ensureManuscriptReferenceDocxInstalled(plugin);
    if (!ref.path) throw new Error(ref.error ?? label('wordFailed'));
    const output = await runPandocOnContent(parts.join('\n\n'), dir + '/Studio review.docx', {
        targetFormat: 'docx', workingDir: dir, pandocPath: plugin.settings.pandocPath, referenceDocPath: ref.path,
        transformDocx: bytes => {
            if (!current()) throw new Error(label('conflict'));
            return addWordNotes(bytes, scenes, author, note => new Error(note
                ? label('wordAnchor', { quote: (note.mark.quote || note.text).slice(0, 70) })
                : label('wordFailed')));
        },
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
    el.createEl('strong', { text: label('passLabel', { title: pass.title, author: pass.author }) });
    el.createEl('p', { text: label('wordPrivacy') });
    const picker = notePicker(el, book, marks, false, count => { save.disabled = !count; });
    const save = modal.controls('wordSave', async () => {
        const notes = picker.chosen().map(mark => ({ mark, text: wordComment(mark, label(mark.kind)) }));
        const whole = picker.expanded();
        if (!current()) throw new Error(label('conflict'));
        const unlock = picker.lock();
        save.setText(label('wordWorking'));
        try {
            const file = await writeCopy(plugin, book, pass.author, notes, whole, () => current() && el.isConnected);
            new Notice(label('wordSaved', { file }), 15000);
        } catch (error) {
            unlock();
            save.setText(label('wordSave'));
            if (el.isConnected) throw error;
        }
    });
    picker.update();
    modal.open();
}
