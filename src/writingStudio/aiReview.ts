import { getFrontMatterInfo, Notice, parseYaml } from 'obsidian';
import type RadialTimelinePlugin from '../main';
import { getAIClient } from '../ai/runtime/aiClient';
import { resolveProviderModelPricing } from '../ai/cost/providerPricing';
import type { AIRunPreparedEstimate } from '../ai/types';
import { cleanEvidenceBody } from '../inquiry/utils/evidenceCleaning';
import { readSceneId } from '../utils/sceneIds';
import { sanitizeCompiledManuscriptForPdf } from '../utils/manuscriptSanitize';
import { aiBranch, type Turn } from './threadModel';
import { editorRequest, matchReplies, studioFeature } from './aiNotes';
import { action, dialogFooter, dialogIntro, ReviewDialog } from './reviewDialogs';
import { notePicker, promptLabel } from './notePicker';
import { editorialist, label, report } from './reviewStore';
import type { ReviewMark, ReviewPass, StudioFeedback } from './reviewModel';
import type { StudioBook } from './studioModel';

interface Guard {
    record(turns: { mark: ReviewMark; turn: Turn }[]): Promise<void>;
    current(): boolean;
    unchanged(): Promise<boolean>;
}

async function readScenes(plugin: RadialTimelinePlugin, book: StudioBook, marks: ReviewMark[]) {
    const context = new Map<string, string>();
    for (const id of new Set(marks.map(m => m.sceneId))) {
        const matches = book.scenes.filter(s => s.sceneId === id);
        const file = matches.length === 1 && plugin.app.vault.getFileByPath(matches[0].path);
        if (!file) throw new Error(label('missing'));
        const raw = await plugin.app.vault.read(file);
        const info = getFrontMatterInfo(raw);
        if (!info.exists || readSceneId(parseYaml(info.frontmatter) as Record<string, unknown> | null) !== id) {
            throw new Error(label('conflict'));
        }
        context.set(id, sanitizeCompiledManuscriptForPdf(cleanEvidenceBody(raw.slice(info.contentStart)), {
            stripComments: true, stripAiComments: true, stripLinks: true, stripCallouts: true, stripBlockIds: true
        }));
    }
    return context;
}

function price(estimate: AIRunPreparedEstimate, count: number) {
    if (estimate.provider === 'ollama') return label('aiLocal');
    try {
        const { inputPer1M, outputPer1M } = resolveProviderModelPricing(estimate.provider, estimate.model.id, estimate.tokenEstimateInput);
        const output = Math.min(estimate.maxOutputTokens, count * 250 + (estimate.thinkingBudgetTokens ?? 0));
        const usd = (estimate.tokenEstimateInput * inputPer1M + output * outputPer1M) / 1_000_000;
        if (Number.isFinite(usd)) return label('aiCost', { amount: usd.toFixed(4), output });
    } catch { /* A custom model may have no published rate. */ }
    return label('aiUnpriced');
}

export function aiDialog(plugin: RadialTimelinePlugin, book: StudioBook, pass: ReviewPass,
    marks: ReviewMark[], folder: string, guard: Guard, parent?: string) {
    const modal = new ReviewDialog(plugin.app, 'aiEditor');
    const el = modal.contentEl;
    const selection = el.createDiv();
    dialogIntro(selection, pass.title, label('aiPrivacy'));
    const history = parent ? aiBranch(marks[0], parent) : [];
    const exchange = (container: HTMLElement) => {
        if (!history.length) return;
        const prior = container.createEl('details', { cls: 'ert-review-history' });
        prior.createEl('summary', { text: label('aiHistory') });
        for (const entry of history) {
            if (entry.question) prior.createEl('p', { text: entry.question });
            prior.createEl('blockquote', { text: entry.answer });
        }
    };
    exchange(selection);
    const field = selection.createEl('label', { cls: 'ert-review-field' });
    field.createSpan({ text: label(parent ? 'followQuestion' : 'aiFocus') });
    const focus = field.createEl('input', { type: 'text', placeholder: label('aiExample') });
    const picker = notePicker(selection, book, marks, true, count => { preview.disabled = !count; }, !!parent);
    const controls = dialogFooter(selection);
    action(controls, 'cancel', () => modal.close());
    const preview = action(controls, 'aiPreview', () => { void prepare().catch(report); }, true);
    const page = el.createDiv();
    picker.update();
    modal.open();

    async function prepare() {
        if (plugin.settings.enableAiSceneAnalysis !== true) throw new Error(label('aiOff'));
        if (!guard.current() || preview.disabled) throw new Error(label('conflict'));
        if (parent && !focus.value.trim()) throw new Error(label('needsText'));
        const chosen = picker.chosen();
        const question = focus.value.trim();
        const expanded = picker.expanded();
        const unlock = picker.lock();
        preview.disabled = focus.disabled = true;
        try {
            const client = getAIClient(plugin);
            const context = expanded ? await readScenes(plugin, book, chosen) : undefined;
            const unchanged = async () => {
                if (!await guard.unchanged()) return false;
                if (!context) return true;
                const latest = await readScenes(plugin, book, chosen);
                return [...context].every(([id, text]) => latest.get(id) === text);
            };
            const config = () => JSON.stringify([plugin.settings.activeBookId, plugin.settings.sourcePath, plugin.settings.aiSettings]);
            const before = config();
            const stale = () => !el.isConnected || !guard.current() || !plugin.settings.enableAiSceneAnalysis || before !== config();
            const request = editorRequest(chosen, question, context, parent);
            const plan = await client.prepareRunEstimate(request);
            if (!plan.ok) throw new Error(plan.result.error ?? label('aiOff'));
            if (stale() || !await guard.unchanged()) throw new Error(label('aiChanged'));
            const estimate = plan.estimate;
            if (estimate.tokenEstimateInput > estimate.effectiveInputCeiling || !estimate.tokenEstimateInput) throw new Error(label('aiLarge'));
            if (!request.userInput || !estimate.userPrompt.includes(request.userInput)) throw new Error(label('aiUnsafe'));
            selection.hidden = true;
            modal.setTitle(label('aiPreview'));
            page.empty();
            const planInfo = dialogIntro(page, estimate.provider + ' · ' + estimate.model.id, '');
            planInfo.createDiv({ text: label(chosen.length === 1 ? 'aiSizeOne' : 'aiSize', { count: chosen.length, tokens: estimate.tokenEstimateInput }) });
            planInfo.createDiv({ text: price(estimate, chosen.length) });
            planInfo.createEl('p', { text: label(expanded ? 'aiFull' : 'aiMinimal') });
            const excerpts = page.createDiv({ cls: 'ert-review-preview ert-review-excerpts' });
            exchange(excerpts);
            if (focus.value.trim()) excerpts.createEl('strong', { text: focus.value.trim() });
            for (const [i, mark] of chosen.entries()) {
                const block = excerpts.createDiv();
                if (mark.quote) block.createEl('blockquote', { text: mark.quote });
                block.createDiv({ text: (i + 1) + ' · ' + promptLabel(mark) });
            }
            for (const [i, text] of Array.from(context?.values() ?? []).entries()) {
                const scene = excerpts.createEl('details');
                scene.createEl('summary', { text: label('aiContext', { number: i + 1 }) });
                scene.createEl('p', { text });
            }
            const prompt = page.createEl('details', { cls: 'ert-review-request' });
            prompt.createEl('summary', { text: label('aiRaw') });
            prompt.createEl('pre', { cls: 'ert-review-prompt', text: estimate.finalPrompt });
            prompt.ontoggle = () => { excerpts.hidden = prompt.open; };
            if (!editorialist(plugin.app)?.importFeedback) page.createEl('p', { cls: 'ert-review-warning', text: label('aiInstall') });
            const row = dialogFooter(page);
            const back = () => {
                page.empty();
                modal.setTitle(label('aiEditor'));
                selection.hidden = false;
            };
            action(row, 'aiBack', back);
            action(row, 'aiSend', () => {
                row.empty();
                let stopped = false;
                const stop = () => { stopped = true; modal.close(); };
                const abort = () => stopped || stale();
                const status = row.createSpan({ text: label('aiWorking') });
                action(row, 'aiStop', stop);
                const send = async () => {
                    if (abort() || !await unchanged() || abort()) {
                        throw new Error(label('aiChanged'));
                    }
                    const job = plugin.aiActivity.begin({ name: label('aiEditor'), features: [studioFeature], stop });
                    try {
                        const result = await client.run({ ...request, preparedEstimate: estimate, shouldAbort: abort, activityJobId: job.id });
                        if (abort()) throw new Error(label('aiChanged'));
                        if (result.aiStatus !== 'success' || !result.content) throw new Error(result.error ?? label('aiFailed'));
                        const answers = matchReplies(result.content, chosen);
                        if (!answers) throw new Error(label('aiInvalid'));
                        const reviewer = estimate.provider + ' · ' + (result.modelResolved || estimate.model.id);
                        showReplies(modal, plugin, book, chosen, answers, reviewer, folder, guard, question, parent);
                        job.end('finished');
                    } catch (error) {
                        job.end(abort() ? 'stopped' : 'failed');
                        throw error;
                    }
                };
                void send().catch(error => {
                    if (!el.isConnected) return;
                    status.setText(error instanceof Error ? error.message : label('aiFailed'));
                    row.querySelector('button')?.remove();
                    action(row, 'aiBack', back);
                });
            }, true);
        } finally {
            unlock();
            focus.disabled = preview.disabled = false;
        }
    }
}

function showReplies(modal: ReviewDialog, plugin: RadialTimelinePlugin, book: StudioBook, marks: ReviewMark[],
    answers: string[], reviewer: string, folder: string, guard: Guard, question: string, parent?: string) {
    const el = modal.contentEl;
    el.empty();
    modal.setTitle(label('aiFeedback'));
    dialogIntro(el, reviewer, label('aiImportHint'));
    const toolbar = el.createDiv({ cls: 'ert-review-inline' });
    const list = el.createDiv({ cls: 'ert-review-preview ert-review-word ert-review-choices' });
    const choices = marks.map((mark, i) => {
        const scene = book.scenes.find(s => s.sceneId === mark.sceneId);
        const row = list.createEl('label');
        const box = row.createEl('input', { type: 'checkbox' });
        const body = row.createDiv();
        body.createEl('strong', { text: scene?.title ?? label('missing') });
        if (mark.quote) body.createEl('blockquote', { text: mark.quote });
        const note = [promptLabel(mark), question].filter(Boolean).join(' · ');
        body.createDiv({ text: note });
        body.createEl('p', { text: answers[i] });
        const item: StudioFeedback['items'][number] = {
            id: crypto.randomUUID(), path: scene?.path ?? mark.path, sceneId: mark.sceneId, quote: mark.quote,
            kind: 'comment', note, answer: answers[i], tags: [], replacement: ''
        };
        return { box, item, mark };
    });
    const selected = () => choices.filter(c => c.box.checked).map(c => c.item);
    const countLabel = toolbar.createSpan({ attr: { 'aria-live': 'polite' } });
    const copy = action(toolbar, 'aiCopy', () => {
        const text = selected().map(item => [item.quote, item.note, reviewer + ' · ' + item.answer].filter(Boolean).join('\n')).join('\n\n');
        void navigator.clipboard.writeText(text).then(() => new Notice(label('aiCopied'))).catch(report);
    });
    const save = modal.controls('aiImport', async () => {
        const bridge = editorialist(plugin.app);
        if (!bridge?.importFeedback) throw new Error(label('aiInstall'));
        const items = selected();
        for (const { box } of choices) box.disabled = true;
        try {
            if (!items.length || !guard.current() || !await guard.unchanged() || !el.isConnected) throw new Error(label('conflict'));
            const receipt = await bridge.importFeedback({ folder, reviewer, items });
            await guard.record(choices.filter(c => c.box.checked).map(({ mark, item }) => ({
                mark, turn: { id: item.id, kind: 'ai', file: receipt.key, question, parent, text: item.answer,
                    quote: mark.quote, prompt: promptLabel(mark), by: reviewer, at: Date.now() },
            })));
            try { await bridge.open(receipt, items[0]); }
            catch { new Notice(label('openFailed')); }
        } finally {
            for (const { box } of choices) box.disabled = false;
        }
    });
    const update = () => {
        const count = selected().length;
        copy.disabled = save.disabled = !count;
        countLabel.setText(label('readerSelected', { count }));
    };
    for (const { box } of choices) box.onchange = update;
    update();
}
