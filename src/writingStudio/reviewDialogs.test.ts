import { beforeEach, describe, expect, it, vi } from 'vitest';
import { FakeElement, FakeModal, notices, resetFakeDom } from '../../tests/mocks/fakeDom';
import type RadialTimelinePlugin from '../main';
import { previewTokenReport } from '../ai/localLlm/tokenReport';
import { aiDialog } from './aiReview';
import { StudioReview } from './StudioReview';
import { estimateUsageCost, formatExactUsdCost } from '../ai/cost/estimateCorpusCost';
import { wordDialog } from './wordReview';
import { replyKey, type Reply } from './readerNotes';
import { followDialog, readerDialog } from './readerReview';
import { label } from './reviewStore';
import type { ReviewMark } from './reviewModel';
import type { StudioBook } from './studioModel';

const mocks = vi.hoisted(() => ({ prepareRunEstimate: vi.fn(), run: vi.fn(), pandoc: vi.fn() }));
vi.mock('../utils/domTooltip', () => ({ setAccessibleLabel: (el: FakeElement) => el }));
vi.mock('../ai/runtime/aiClient', () => ({ getAIClient: () => mocks }));
vi.mock('../utils/aiOutput', () => ({ ensureManuscriptOutputFolder: async () => 'Output' }));
vi.mock('../utils/exportFormats', () => ({ getVaultAbsolutePath: () => '/output', runPandocOnContent: mocks.pandoc }));
vi.mock('../utils/pandocBundledLayouts', () => ({ ensureManuscriptReferenceDocxInstalled: () => ({ path: 'layout' }) }));
vi.mock('../communityShare/sceneReleaseVault', () => ({
    readSceneReleaseDraft: async () => ({ hash: 'hash', blocks: [{ kind: 'p', runs: ['A pause.'] }] }),
}));
vi.mock('../../tests/mocks/obsidian', async original => {
    const dom = await import('../../tests/mocks/fakeDom');
    class Dialog extends dom.FakeModal {
        setTitle(title: string) { this.titleEl.setText(title); }
    }
    Object.defineProperties(dom.FakeElement.prototype, {
        parentElement: { get(this: FakeElement) { return this.parent; } },
        isConnected: { get() { return true; } },
    });
    return { ...await original<typeof import('obsidian')>(), Modal: Dialog, Notice: dom.FakeNotice,
        parseYaml: () => ({ id: 'scn_1234abcd' }) };
});

const mark: ReviewMark = { id: 'one', sceneId: 'scn_1234abcd', path: '1.md', note: 'Private', kind: 'edit',
    replacement: 'Unreleased', position: 0, prefix: '', suffix: '', tags: ['secret'], quote: 'A pause.', resolved: false };
const marks = [mark, { ...mark, id: 'two', note: 'Second' }];
const pass = { author: 'Jane', title: 'Pass', id: 'pass', marks };
const book = { scenes: [{ path: mark.path, title: 'Meeting', sceneId: mark.sceneId, index: 0 }] } as unknown as StudioBook;
const current = () => FakeModal.opened.at(-1)!.contentEl;
const button = (key: string) => current().all().find(el => el.tag === 'button' && el.text === label(key))!;
const tick = async () => { await new Promise(resolve => setTimeout(resolve, 0)); };
async function press(key: string) {
    const el = button(key);
    expect(el?.disabled, key).toBe(false);
    (el as unknown as { onclick(): void }).onclick();
    await tick();
}
function select(index = 0) {
    const box = current().find('ert-review-choices')[0].all().filter(el => el.type === 'checkbox')[index];
    box.checked = true;
    (box as unknown as { onchange(): void }).onchange();
}
function fixture() {
    const bridge = { savedReaderFeedback: vi.fn(), importReaderFeedback: vi.fn(), checkFeedback: vi.fn(), importFeedback: vi.fn().mockResolvedValue({ key: 'AI.md' }), open: vi.fn() };
    const job = { id: 'job', end: vi.fn(), markStopping: vi.fn() };
    const settings = { enableAiSceneAnalysis: true, aiSettings: { provider: 'ollama', unrelated: 1 } };
    const plugin = { settings, aiActivity: { begin: () => job }, app: {
        plugins: { plugins: { editorialist: { writingStudioV1: bridge } } },
        vault: { getFileByPath: () => ({}), read: async () => '---\nid: scn_1234abcd\n---\nA pause.' },
    } } as unknown as RadialTimelinePlugin;
    const guard = { current: () => true, sameBook: () => true, latestPass: vi.fn().mockResolvedValue(pass),
        unchanged: vi.fn().mockResolvedValue(true), accept: vi.fn().mockResolvedValue(true), record: vi.fn(), refresh: vi.fn() };
    const start = () => {
        aiDialog(plugin, book, pass, marks, 'Book', guard);
        expect(button('aiPreview').disabled).toBe(true);
        select();
    };
    return { plugin, settings, job, bridge, guard, start };
}
beforeEach(() => {
    resetFakeDom();
    vi.resetAllMocks();
    mocks.prepareRunEstimate.mockImplementation(({ userInput }) => ({ ok: true, estimate: {
        provider: 'ollama', model: { id: 'local' }, tokenEstimateInput: 5, effectiveInputCeiling: 100, userPrompt: userInput,
    } }));
});

describe('Studio feedback dialogs', () => {
    it('reports the local size refusal without sending the private question', async () => {
        const { plugin, start } = fixture();
        mocks.prepareRunEstimate.mockResolvedValueOnce({ ok: true, estimate: {
            provider: 'ollama', model: { id: 'private', contextWindow: 2048 }, tokenEstimateInput: 1800,
            effectiveInputCeiling: 1400, maxOutputTokens: 512, userPrompt: 'private'
        } });
        start();
        await press('aiPreview');
        expect(mocks.run).not.toHaveBeenCalled();
        const report = previewTokenReport(plugin)!;
        expect(report).not.toContain('private');
        expect(JSON.parse(report)).toMatchObject({ blockedBeforeSend: true, estimatedInput: 1800, attempts: [] });
    });

    it.each([
        ['google', 'gemini-4-hydrogen', 'may charge more than this estimate'],
        ['google', 'unknown-custom-model', 'may still charge'],
        ['ollama', 'local', 'may still charge'],
    ])('shows the cost disclosure before sending to %s / %s', async (provider, id, disclosure) => {
        const { start } = fixture();
        mocks.prepareRunEstimate.mockImplementationOnce(({ userInput }) => ({ ok: true, estimate: {
            provider, model: { id }, tokenEstimateInput: 595, effectiveInputCeiling: 2000,
            maxOutputTokens: 4096, userPrompt: userInput,
        } }));
        start();
        await press('aiPreview');
        expect(current().all().some(el => el.text?.includes(disclosure))).toBe(true);
        expect(button('aiSend').disabled).toBe(false);
        expect(mocks.run).not.toHaveBeenCalled();
    });

    it('names only the custom server host and blocks a changed endpoint before Send', async () => {
        const { settings, start } = fixture();
        const localLlm = { backend: 'openai-compatible', baseUrl: 'https://models.example.test:8443/private/v1', defaultModelId: 'local' };
        Object.assign(settings.aiSettings, { localLlm });
        start();
        await press('aiPreview');
        const preview = current().all().map(el => el.text).join(' ');
        expect(preview).toContain('models.example.test:8443');
        expect(preview).toContain('may still charge');
        expect(preview).not.toContain('/private/v1');
        localLlm.baseUrl = 'https://other.example.test/v1';
        await press('aiSend');
        expect(mocks.run).not.toHaveBeenCalled();
    });

    it('previews the uncached input rate when Studio bypasses provider reuse', async () => {
        const { start } = fixture();
        const id = 'claude-opus-5-5';
        const inputTokens = 20_000;
        mocks.prepareRunEstimate.mockImplementationOnce(({ userInput }) => ({ ok: true, estimate: {
            provider: 'anthropic', model: { id }, tokenEstimateInput: inputTokens, effectiveInputCeiling: 50_000,
            maxOutputTokens: 4096, userPrompt: userInput,
        } }));
        start();
        await press('aiPreview');
        expect(mocks.prepareRunEstimate.mock.calls[0][0].bypassProviderReuse).toBe(true);
        const price = estimateUsageCost('anthropic', id, { inputTokens, outputTokens: 250 });
        const expected = label('aiCost', { amount: formatExactUsdCost(price!.totalCostUSD!) });
        expect(current().all().map(el => el.text)).toContain(expected);
        expect(mocks.run).not.toHaveBeenCalled();
    });

    it('refuses AI off, an unlocatable note, and a review changed before Send', async () => {
        const { settings, guard, start, bridge } = fixture();
        start();
        settings.enableAiSceneAnalysis = false;
        await press('aiPreview');
        expect(notices).toContain(label('aiOff'));
        settings.enableAiSceneAnalysis = true;
        bridge.checkFeedback.mockRejectedValueOnce(new Error('Note 1 in Meeting needs a locatable quotation.'));
        await press('aiPreview');
        expect(notices.at(-1)).toContain('Meeting');
        expect(mocks.prepareRunEstimate).not.toHaveBeenCalled();
        await press('aiPreview');
        guard.unchanged.mockResolvedValue(false);
        await press('aiSend');
        expect(mocks.run).not.toHaveBeenCalled();
    });
    it.each([
        ['another note', (latest: ReviewMark[]) => { latest[1].note = 'Edited elsewhere'; }, true],
        ['the chosen note', (latest: ReviewMark[]) => { latest[0].note = 'Edited elsewhere'; }, false],
        ['the chosen note, now decided', (latest: ReviewMark[]) => { latest[0].decision = 'accepted'; }, false],
    ])('previews again after another window changes %s', async (_what, change, allowed) => {
        const { plugin } = fixture();
        const store = { id: 'book', pass, book: { passes: [pass] }, reloadIfChanged: async () => false,
            unchanged: async (seen: unknown) => store.pass === seen };
        Object.assign(plugin, { getActiveBook: () => ({ id: 'book' }) });
        const host = { plugin, book: () => book, folder: () => 'Book', enabled: () => true };
        const review = Object.assign(Object.create(StudioReview.prototype) as object, { store, host, sending: false }) as unknown as {
            ask(from: typeof pass, notes: ReviewMark[]): void;
        }; // SAFE: the real guard with only the store and host it reads
        review.ask(pass, marks);
        select();
        await press('aiPreview');
        // The store rereads the file: the same pass comes back as a new object.
        const latest = structuredClone(pass);
        change(latest.marks);
        store.pass = latest;
        store.book = { passes: [latest] };
        await press('aiSend');
        expect(mocks.run).not.toHaveBeenCalled();
        await press('aiBack');
        await press('aiPreview');
        expect(mocks.prepareRunEstimate).toHaveBeenCalledTimes(allowed ? 2 : 1);
        if (!allowed) { expect(notices).toContain(label('conflict')); return; }
        mocks.run.mockResolvedValue({ aiStatus: 'success', content: JSON.stringify({ replies: [{ id: 'N1', answer: 'A reply' }] }) });
        await press('aiSend');
        expect(mocks.run).toHaveBeenCalledOnce();
    });
    it('keeps the opening between two rules in full-scene previews and omits private metadata', async () => {
        const { plugin, start } = fixture();
        vi.spyOn(plugin.app.vault, 'read').mockResolvedValue(
            '---\nid: scn_1234abcd\ntitle: Private title\n---\n---\nOpening words.\n---\nA pause. %%Hidden note%%'
        );
        start();
        current().find('ert-review-select')[0].value = 'all';
        await press('aiPreview');
        const { userInput } = mocks.prepareRunEstimate.mock.calls[0][0];
        expect(userInput).toContain('Opening words.');
        expect(userInput).not.toMatch(/Private title|Hidden note|scn_1234abcd/);
    });
    it.each([false, true])('keeps a pending answer across a Word draft save and rechecks the target (changed %s)', async changed => {
        const { start, guard, bridge } = fixture();
        start();
        await press('aiPreview');
        let finish!: () => void;
        mocks.run.mockImplementation(() => new Promise(resolve => {
            finish = () => resolve({ aiStatus: 'success', content: JSON.stringify({ replies: [{ id: 'N1', answer: 'A reply' }] }) });
        }));
        await press('aiSend');
        const latest = structuredClone(pass);
        Object.assign(latest.marks[1], { thread: [{ kind: 'word', draft: 'A different note' }] });
        if (changed) latest.marks[0].note = 'New question';
        guard.current = () => false;
        guard.unchanged.mockResolvedValue(false);
        guard.latestPass.mockResolvedValue(latest);
        expect(mocks.run.mock.calls[0][0].shouldAbort()).toBe(false);
        finish();
        await tick();
        select();
        await press('aiImport');
        expect(bridge.importFeedback).toHaveBeenCalledTimes(changed ? 0 : 1);
        expect(guard.record).toHaveBeenCalledTimes(changed ? 0 : 1);
        if (changed) expect(button('aiCopy').disabled).toBe(false);
    });
    it('still aborts a pending request on a book change', async () => {
        const { start, guard, job } = fixture();
        start();
        await press('aiPreview');
        mocks.run.mockImplementation(async () => {
            guard.sameBook = () => false;
            return { aiStatus: 'success', content: 'late' };
        });
        await press('aiSend');
        expect(job.end).toHaveBeenCalledWith('stopped');
        expect(guard.record).not.toHaveBeenCalled();
    });
    it('stays open until the paid reply comes when Escape or the X closes it, and closes after that', async () => {
        const { start } = fixture();
        start();
        await press('aiPreview');
        let finish!: (result: object) => void;
        mocks.run.mockImplementation(() => new Promise(resolve => { finish = resolve; }));
        await press('aiSend');
        const modal = FakeModal.opened.at(-1)!;
        modal.close(); // Escape, the X and a click outside all call this.
        expect(modal.isOpen).toBe(true);
        expect(mocks.run.mock.calls[0][0].shouldAbort()).toBe(false);
        finish({ aiStatus: 'success', content: JSON.stringify({ replies: [{ id: 'N1', answer: 'A paid reply' }] }) });
        await tick();
        expect(current().all().some(el => el.text === 'A paid reply')).toBe(true);
        modal.close();
        expect(modal.isOpen).toBe(false);
    });
    it('can be closed again after a request that failed, and at once with Stop', async () => {
        const { start } = fixture();
        start();
        await press('aiPreview');
        mocks.run.mockResolvedValueOnce({ aiStatus: 'error', error: 'No connection' });
        await press('aiSend');
        await press('aiBack');
        await press('aiPreview');
        mocks.run.mockImplementation(() => new Promise(() => undefined));
        await press('aiSend');
        await press('aiStop');
        expect(FakeModal.opened.at(-1)!.isOpen).toBe(false);
        start();
        await press('aiPreview');
        mocks.run.mockResolvedValueOnce({ aiStatus: 'error', error: 'No connection' });
        await press('aiSend');
        const modal = FakeModal.opened.at(-1)!;
        modal.close();
        expect(modal.isOpen).toBe(false);
    });
    it('marks a pending job as stopping and rejects a late reply', async () => {
        const { job, start, bridge } = fixture();
        start();
        await press('aiPreview');
        let finish!: () => void;
        mocks.run.mockImplementation(() => new Promise<void>(resolve => { finish = resolve; }));
        await press('aiSend');
        await press('aiStop');
        expect(job.markStopping).toHaveBeenCalledOnce();
        expect(mocks.run.mock.calls[0][0].shouldAbort()).toBe(true);
        finish();
        await tick();
        expect(job.end).toHaveBeenCalledWith('stopped');
        expect(bridge.importFeedback).not.toHaveBeenCalled();
    });
    it('imports only selected answers and closes after a failed conversation save', async () => {
        const { settings, start, guard, bridge } = fixture();
        start();
        select(1);
        await press('aiPreview');
        settings.aiSettings.unrelated++;
        mocks.run.mockResolvedValue({ aiStatus: 'success', content: JSON.stringify({
            replies: [{ id: 'N1', answer: 'First' }, { id: 'N2', answer: 'Last' }],
        }) });
        await press('aiSend');
        expect(button('aiImport').disabled).toBe(true);
        select(1);
        guard.record.mockRejectedValueOnce(new Error('conflict'));
        await press('aiImport');
        expect(bridge.importFeedback.mock.calls[0][0].items).toMatchObject([{ note: expect.stringContaining('Second'), answer: 'Last' }]);
        expect(notices).toContain(label('feedbackSaved') + '\nAI.md');
        expect(FakeModal.opened.at(-1)?.isOpen).toBe(false);
    });
    it('exports checked notes through the shared Word picker', async () => {
        const { plugin } = fixture();
        wordDialog(plugin, book, pass, marks, () => true);
        expect(button('wordSave').disabled).toBe(true);
        select();
        mocks.pandoc.mockResolvedValue('/output/Test.docx');
        await press('wordSave');
        expect(mocks.pandoc).toHaveBeenCalledOnce();
        expect(mocks.pandoc.mock.calls[0][0]).toContain('A pause.');
    });
    const reply: Reply = { id: 'answer', handle: 'jane', text: 'Yes', pasted: false, prompt: 'Too much?', unread: false,
        stamp: 's', revision: 'rev', waiting: null, parent_id: null };
    const owner: ReviewMark = { ...mark, readerShares: [{ id: 'q', project: 'book', release: 'r', version: 1,
        prompt: reply.prompt, quote: mark.quote }] };
    function readerService(replies: Reply[]) {
        const data = { project_id: 'book', audiences: [], questions: [{ id: 'q', scene_id: mark.sceneId, release_id: 'r',
            version: 1, recipients: ['jane'], replies, prompt: reply.prompt }] };
        return { list: vi.fn().mockResolvedValue(data), status: vi.fn(), updates: vi.fn(), write: vi.fn() };
    }
    it('recovers existing answers before importing new ones and links a changed follow-up by ID', async () => {
        const { plugin, bridge, guard } = fixture();
        const id = await replyKey('q', reply);
        const local = [structuredClone(owner)];
        bridge.savedReaderFeedback.mockResolvedValue({ [id]: 'Old.md' });
        bridge.importReaderFeedback.mockResolvedValue({ key: 'New.md' });
        guard.record.mockImplementation(edit => edit(local));
        const service = readerService([reply, { ...reply, id: 'child', parent_id: reply.id, text: 'Later', prompt: 'Where?' }]);
        await readerDialog(plugin.app, book, [owner], 'Book', service, guard, true);
        expect(service.status).not.toHaveBeenCalled();
        for (const box of current().find('ert-reader-reply').map(row => row.querySelector('input')!)) {
            box.checked = true;
            (box as unknown as { onchange(): void }).onchange();
        }
        await press('readerImport');
        expect(bridge.importReaderFeedback.mock.calls[0][0].items).toMatchObject([{ answer: '@jane · Later' }]);
        expect(local[0].thread).toMatchObject([{ id, followUp: 'Where?', file: 'Old.md' }, { parent: id, file: 'New.md' }]);
    });
    it.each(['revoked', 'different reader', 'waiting', 'answered', 'edited', 'new release'])(
        'refuses a follow-up before saving or posting when the answer changes (%s)', async change => {
            const { plugin, guard } = fixture();
            const id = await replyKey('q', reply);
            const local: ReviewMark = { ...owner, thread: [{ kind: 'reader', id, questionId: 'q', feedbackId: reply.id,
                by: '@jane', text: reply.text, prompt: reply.prompt, quote: mark.quote, pasted: false, at: 1, file: 'Old.md' }] };
            const service = readerService([reply]);
            await followDialog(plugin.app, [local], local, id, service, guard);
            const latest = structuredClone(await service.list());
            const q = latest.questions[0];
            if (change === 'revoked') q.recipients = [];
            if (change === 'different reader') { q.recipients = ['liz']; q.replies[0].handle = 'liz'; }
            if (change === 'waiting') q.replies[0].waiting = 'Already sent';
            if (change === 'answered') q.replies.push({ ...reply, id: 'child', parent_id: reply.id });
            if (change === 'edited') q.replies[0].text = 'Different answer';
            if (change === 'new release') q.version++;
            service.list.mockResolvedValue(latest);
            const input = current().querySelector('textarea')!;
            input.value = 'Where?';
            (input as unknown as { oninput(): void }).oninput();
            await press('readerSend');
            expect(guard.record).not.toHaveBeenCalled();
            expect(service.write).not.toHaveBeenCalled();
            expect(input.disabled).toBe(false);
            expect(input.value).toBe('Where?');
        });
    it('persists a pending follow-up before posting and reconciles a lost response without posting twice', async () => {
        const { plugin, guard } = fixture();
        const id = await replyKey('q', reply);
        const local: ReviewMark = { ...owner, thread: [{ kind: 'reader', id, questionId: 'q', feedbackId: reply.id,
            by: '@jane', text: reply.text, prompt: reply.prompt, quote: mark.quote, pasted: false, at: 1, file: 'Old.md' }] };
        const service = readerService([reply]);
        guard.record.mockImplementation(edit => edit([local]));
        service.write.mockRejectedValueOnce(new Error('timeout'));
        await followDialog(plugin.app, [local], local, id, service, guard);
        const input = current().querySelector('textarea')!;
        input.value = 'Where?';
        (input as unknown as { oninput(): void }).oninput();
        await press('readerSend');
        expect(guard.record.mock.invocationCallOrder[0]).toBeLessThan(service.write.mock.invocationCallOrder[0]);
        expect(local.thread?.[0]).toMatchObject({ pendingFollowUp: 'Where?' });
        const next = readerService([{ ...reply, waiting: 'Where?', revision: null }]);
        await followDialog(plugin.app, [local], local, id, next, guard);
        expect(next.write).not.toHaveBeenCalled();
        expect(local.thread?.[0]).toMatchObject({ followUp: 'Where?' });
        expect(local.thread?.[0]).not.toHaveProperty('pendingFollowUp');
    });
    it('sends only explicit wording and recipients, saves first and reuses the ID on retry', async () => {
        const { plugin, guard } = fixture();
        const local = structuredClone(marks);
        const release = { scene_id: mark.sceneId, version: 1, text_hash: 'hash', id: 'release', readers: 2 };
        const people = [{ id: 'a', handle: 'jane' }, { id: 'b', handle: 'liz' }];
        const data = { project_id: 'book', questions: [], audiences: [{ release_id: release.id, revision: 'rev', people }] };
        const write = vi.fn().mockRejectedValueOnce(new Error('timeout')).mockResolvedValue({ ok: true });
        const service = { write, status: vi.fn().mockResolvedValue({ project_id: 'book', releases: [release] }),
            list: vi.fn().mockResolvedValue(data), updates: vi.fn() };
        guard.record.mockImplementation(edit => edit(local));
        await readerDialog(plugin.app, book, marks, 'Book', service, guard);
        select();
        await press('readerPreview');
        const input = current().querySelector('textarea')!;
        expect(input.value).toBe('');
        expect(button('readerPost').disabled).toBe(true);
        input.value = 'Too much?';
        const box = current().find('ert-review-recipients')[0].all().find(el => el.type === 'checkbox')!;
        box.checked = true;
        (box as unknown as { onchange(): void }).onchange();
        await press('readerPost');
        await press('readerPost');
        expect(write).toHaveBeenCalledTimes(2);
        expect(guard.record.mock.invocationCallOrder[0]).toBeLessThan(write.mock.invocationCallOrder[0]);
        expect(write.mock.calls[0]).toEqual(write.mock.calls[1]);
        expect(write.mock.calls[0][0].items).toMatchObject([{ recipient_ids: ['a'], prompt: 'Too much?' }]);
        expect(JSON.stringify(write.mock.calls[0])).not.toMatch(/Private|Unreleased|secret|A pause/);
        expect(local[0].readerShares).toHaveLength(1);
    });
});
