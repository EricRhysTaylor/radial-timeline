import { FakeElement } from '../../tests/mocks/fakeDom';
import { TooltipElement } from '../../tests/mocks/tooltipDom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type RadialTimelinePlugin from '../main';
import { Platform, type App } from 'obsidian';

const probes = vi.hoisted(() => ({
  preflight: vi.fn(async () => ({ ok: true, tier: 2, reason: '', modelId: 'local-model' })),
  cloud: vi.fn(async () => ({ ok: true, provider: 'anthropic', label: 'Anthropic' })),
  refresh: vi.fn(),
  options: vi.fn(),
}));
vi.mock('../onboarding/OnboardingService', () => ({
  OnboardingService: class {
    preflight = probes.preflight;
    cloudAvailability = probes.cloud;
    detectImportFlow() { return null; }
    async ingest() { return { kind: 'ok', model: { chapters: [{ scenes: [{ rawText: 'A scene.' }] }] } }; }
    setEngine() {}
  },
}));
vi.mock('../onboarding/promptSync', () => ({ refreshOnboardingPrompt: probes.refresh }));
vi.mock('../../tests/mocks/obsidian', async (importOriginal) => {
  const original = await importOriginal<typeof import('obsidian')>();
  const { FakeButton } = await import('../../tests/mocks/fakeDom');
  class Button extends FakeButton {
    setDestructive() { return this; }
  }
  class Control {
    selectEl = new TooltipElement();
    addOptions(options: object) { probes.options(options); return this; }
    setValue() { return this; }
    then(callback: (control: Control) => void) { callback(this); return this; }
    onChange() { return this; }
    setDisabled() { return this; }
  }
  return { ...original, DropdownComponent: Control, ButtonComponent: Button };
});
vi.mock('../settings/FolderSuggest', () => ({ ModalFolderSuggest: class {} }));
vi.mock('../modals/BookDesignerModal', () => ({ BookDesignerModal: class {} }));
import { FolderReview } from './FolderReview';
import { AiActivity, type AiJobHandle } from '../ai/activity/aiActivity';
import type { BatchStop } from '../ai/runtime/batchGuard';

// SAFE: expose private lifecycle methods only to exercise the real Prepare logic with UI doubles.
type PrepareHarness = {
  useAi: boolean;
  aiAvailable: boolean;
  engineIdentity(): string;
  engineStillCurrent(): boolean;
  plugin: { settings: object };
  book: { title: string; sourceFolder: string } | null;
  selectSourceFolder(folder: string): Promise<void>;
  contentEl: FakeElement;
  showSplitCheckpoint(): void;
  showPreflight(): Promise<void>;
  runExtraction(): Promise<void>;
  forecastSceneCount: number | null;
  remainingReadCalls(stages: object): unknown[];
  showExistingBook(folder: string, registered: object | null, sceneCount: number): void;
  buildSceneBody(body: object, proposal: { frontmatter: { Character: string[] }; flags: string[] }): void;
  renderBusy(): void;
  renderStageHeader(): void;
  renderStatusRow(): void;
};
/** A vault whose only notes are these scene notes (`Class: Scene`). */
function vault(scenePaths: string[] = []): App {
  // SAFE: source selection reads only these vault and metadata-cache methods.
  return {
    vault: { getFiles: () => scenePaths.map(path => ({ path, name: path.slice(path.lastIndexOf('/') + 1), extension: 'md' })) },
    metadataCache: { getFileCache: () => ({ frontmatter: { Class: 'Scene' } }) },
  } as unknown as App;
}
function modal(app: App = vault(), settings: object = {}): PrepareHarness {
  // SAFE: Prepare uses only the stubbed book/service and these settings; no live vault is accessed.
  const plugin = { settings } as RadialTimelinePlugin;
  // SAFE: the Obsidian Modal mock does not use App beyond the vault stub; all rendering is replaced below.
  const harness = new FolderReview(app, plugin, { contentEl: new FakeElement() as unknown as HTMLElement, back: vi.fn(), onBookShown: vi.fn() }) as unknown as PrepareHarness;
  harness.book = { title: 'Book', sourceFolder: 'Book' };
  harness.contentEl = new FakeElement();
  harness.renderBusy = vi.fn();
  harness.renderStageHeader = vi.fn();
  harness.renderStatusRow = vi.fn();
  return harness;
}
it('renders all cast alias separators as arrows without changing source links', async () => {
  const { FakeElement } = await import('../../tests/mocks/fakeDom');
  const body = new FakeElement();
  const links = ['[[Mara|M|The Keeper]]', '[[Ada|A]]', 'Jonah'];
  const original = [...links];
  modal().buildSceneBody(body, { frontmatter: { Character: links }, flags: [] });
  expect(body.textContent).toContain('Mara → M → The Keeper');
  expect(body.textContent).toContain('Ada → A');
  expect(body.textContent).toContain('Jonah');
  expect(links).toEqual(original);
});

describe('onboarding AI opt-in', () => {
  beforeEach(() => vi.clearAllMocks());
  it('keeps reading primary and offers suggestions only for chapters still missing breaks', async () => {
    const harness = modal();
    const runExtraction = vi.fn();
    const runSplitProposal = vi.fn();
    Object.assign(harness, {
      model: { chapters: [{ scenes: [
        { sourceRef: 'one', rawText: 'Morning.\n\nEvening.' },
        { sourceRef: 'two', rawText: 'Day.\n\n***\n\nNight.' }
      ] }] },
      aiAvailable: true, persistSession: vi.fn(), runExtraction, runSplitProposal
    });
    harness.showSplitCheckpoint();
    const view = harness.contentEl;
    const footer = view.querySelector('.ert-modal-actions');
    expect(footer?.buttons.map(button => button.text)).toEqual(['Cancel', 'Read scenes with AI']);
    expect(view.buttons.filter(button => button.cta).map(button => button.text)).toEqual(['Read scenes with AI']);
    expect(view.content).toContain('1 chapter without scene breaks');
    await view.querySelector('.ert-onb-break-actions')?.buttonNamed('Suggest scene breaks with AI').click();
    expect(runSplitProposal).toHaveBeenCalledOnce();
    expect(runExtraction).not.toHaveBeenCalled();

    view.querySelector('.ert-onb-scene__head')?.click();
    view.querySelector('.ert-onb-break__btn')?.click();
    expect(view.querySelector('.ert-onb-break-actions')).toBeNull();
    expect(view.content).toContain('4 scene notes');
    view.querySelector('.ert-onb-break__btn')?.click();
    expect(view.querySelector('.ert-onb-break-actions')).not.toBeNull();
    await footer?.buttonNamed('Read scenes with AI').click();
    expect(runExtraction).toHaveBeenCalledOnce();
    expect(runSplitProposal).toHaveBeenCalledOnce();
  });
  it('refreshes the quote on a model switch and allows the next click', () => {
    const harness = modal();
    const refreshSplitQuote = vi.fn(() => Object.assign(harness, { previewEngine: 'New' }));
    Object.assign(harness, { previewStage: 2, aiAvailable: true, previewEngine: 'Old',
      engineIdentity: () => 'New', refreshSplitQuote });
    expect(harness.engineStillCurrent()).toBe(false);
    expect(refreshSplitQuote).toHaveBeenCalledOnce();
    expect(harness.engineStillCurrent()).toBe(true);
  });
  it('quotes only unfinished scenes after an interrupted read', () => {
    const harness = modal();
    const forecastTokens = vi.fn(() => ({ stages: { extraction: 'remaining read' } }));
    Object.assign(harness, {
      model: { chapters: [{ scenes: [{ sourceRef: 'one', rawText: 'Morning.' }, { sourceRef: 'two', rawText: 'Night.' }] }] },
      survey: {}, proposals: [{ sourceRef: 'one', body: 'Morning.', frontmatter: { Class: 'Scene' } }, { sourceRef: 'two' }], forecastTokens
    });
    expect(harness.remainingReadCalls({})).toEqual(['remaining read']);
    expect(forecastTokens).toHaveBeenCalledWith(1, 6);
  });
  it('keeps a stopped survey resumable without starting extraction', async () => {
    const harness = modal();
    const extractScenes = vi.fn();
    const persistSession = vi.fn();
    const survey = vi.fn(async (_model, options) => {
      options.onBatchStop({ reason: 'spend_cap', message: 'Spending cap reached.' });
      return null;
    });
    const activity = new AiActivity();
    Object.assign(harness, {
      plugin: { settings: {}, aiActivity: activity }, previewEngine: harness.engineIdentity(),
      model: { chapters: [{ scenes: [{ rawText: 'A scene.' }, { rawText: 'A second.' }] }] }, aiAvailable: true,
      service: { survey, extractScenes }, persistSession, renderMessage: vi.fn()
    });
    await harness.runExtraction();
    expect(harness.forecastSceneCount).toBe(2);
    expect(survey).toHaveBeenCalledOnce();
    expect(extractScenes).not.toHaveBeenCalled();
    expect(persistSession).toHaveBeenCalledWith('confirm');
    // The status bar icon keeps why the survey stopped.
    expect(activity.unseen()).toMatchObject({ name: 'Manuscript import', outcome: 'stoppedItself', reason: 'spend_cap' });
  });
  it('Stop during the survey keeps the scenes an earlier run already read', async () => {
    const harness = modal();
    const extractScenes = vi.fn(async () => []);
    const persistSession = vi.fn();
    const read = [{ sourceRef: 'Book/1.md', title: 'One', frontmatter: { Class: 'Scene' } }];
    // The author presses Stop while the survey is out.
    const survey = vi.fn(async (_model, options: { signal: AbortSignal }) => {
      (harness as unknown as { abortController: AbortController }).abortController.abort(); // SAFE: the window's own abort control, as its Stop button uses it
      expect(options.signal.aborted).toBe(true);
      return null;
    });
    const activity = new AiActivity();
    Object.assign(harness, {
      plugin: { settings: {}, aiActivity: activity }, previewEngine: harness.engineIdentity(),
      model: { chapters: [{ scenes: [{ rawText: 'A scene.' }] }] }, aiAvailable: true, proposals: read,
      service: { survey, extractScenes }, persistSession, renderMessage: vi.fn()
    });
    await harness.runExtraction();
    // No scenes are sent after Stop, and the read scenes are still there to resume from.
    expect(extractScenes).not.toHaveBeenCalled();
    expect((harness as unknown as { proposals: unknown[] }).proposals).toBe(read); // SAFE: the window's kept scenes
    expect(persistSession).toHaveBeenCalledWith('confirm');
    expect(activity.last()?.outcome).toBe('stopped');
  });
  it('imports without probing AI or refreshing prompts even when providers are available', async () => {
    const harness = modal();
    await harness.showPreflight();
    expect(harness.useAi).toBe(false);
    expect(harness.aiAvailable).toBe(false);
    expect(probes.preflight).not.toHaveBeenCalled();
    expect(probes.cloud).not.toHaveBeenCalled();
    expect(probes.refresh).not.toHaveBeenCalled();
  });
  it('offers AI on a computer and never on a tablet', async () => {
    const harness = modal();
    await harness.showPreflight();
    expect(probes.options).toHaveBeenCalledWith(expect.objectContaining({ ai: 'AI assisted' }));
    probes.options.mockClear();
    Platform.isMobile = true;
    try {
      await harness.showPreflight();
      expect(probes.options).not.toHaveBeenCalled();
    } finally {
      Platform.isMobile = false;
    }
  });
  it('uses the chosen export without registering a source book or changing settings', async () => {
    const harness = modal();
    harness.showPreflight = vi.fn(async () => undefined);
    await harness.selectSourceFolder('Imports/My Novel');
    expect(harness.book).toMatchObject({ title: 'My Novel', sourceFolder: 'Imports/My Novel' });
    expect(harness.showPreflight).toHaveBeenCalledTimes(1);
    expect(harness.plugin.settings).toEqual({});
    expect(harness.useAi).toBe(false);
  });
  it('adds a folder of scene notes as a book instead of importing it', async () => {
    const harness = modal(vault(['Saga/Book 4/01 Arrival.md', 'Saga/Book 4/02 Departure.md']));
    harness.showPreflight = vi.fn(async () => undefined);
    harness.showExistingBook = vi.fn();
    await harness.selectSourceFolder('Saga/Book 4');
    expect(harness.showExistingBook).toHaveBeenCalledWith('Saga/Book 4', null, 2, null);
    expect(harness.showPreflight).not.toHaveBeenCalled();
  });
  it('shows a folder Book Manager already has instead of importing it', async () => {
    const registered = { id: 'b1', title: 'Book One', sourceFolder: 'Saga/Book 1' };
    const harness = modal(vault(['Saga/Book 1/01 Opening.md']), { books: [registered] });
    harness.showPreflight = vi.fn(async () => undefined);
    harness.showExistingBook = vi.fn();
    await harness.selectSourceFolder('Saga/Book 1/Exports');
    expect(harness.showExistingBook).toHaveBeenCalledWith('Saga/Book 1/Exports', registered, 0, null);
    expect(harness.showPreflight).not.toHaveBeenCalled();
  });
  it('tells Welcome when it shows the book that is already open, so Welcome closes', async () => {
    const registered = { id: 'b1', title: 'Book One', sourceFolder: 'Saga/Book 1' };
    const onBookShown = vi.fn();
    const harness = modal(vault(), { books: [registered], activeBookId: 'b1' });
    const activateView = vi.fn(async () => undefined);
    const contentEl = new FakeElement();
    Object.assign(harness, { contentEl, close: vi.fn(), options: { onBookShown } });
    Object.assign(harness.plugin, { setActiveBookId: vi.fn(async () => undefined), getTimelineService: () => ({ activateView }) });
    harness.showExistingBook('Saga/Book 1', registered, 3);
    expect(onBookShown).not.toHaveBeenCalled();
    await contentEl.buttons.at(-1)!.click();
    await vi.waitFor(() => expect(activateView).toHaveBeenCalledOnce());
    expect(onBookShown).toHaveBeenCalledOnce();
  });
  it('imports an export folder saved on a card when that folder has no scene notes', async () => {
    const registered = { id: 'b1', title: 'Novel', sourceFolder: 'Imports/Novel' };
    const app = vault();
    app.vault.getFiles = () => [{ path: 'Imports/Novel/Novel.docx', name: 'Novel.docx', extension: 'docx' }] as never;
    const harness = modal(app, { books: [registered] });
    harness.showPreflight = vi.fn(async () => undefined);
    harness.showExistingBook = vi.fn();
    await harness.selectSourceFolder('Imports/Novel');
    expect(harness.showPreflight).toHaveBeenCalledTimes(1);
    expect(harness.showExistingBook).not.toHaveBeenCalled();
    expect(harness.plugin.settings).toEqual({ books: [registered] });
  });
  it('names the registered book inside a chosen parent folder, so it is never added as an overlapping book', async () => {
    const registered = { id: 'b1', title: 'Book One', sourceFolder: 'Saga/Book 1' };
    const harness = modal(vault(['Saga/Book 1/01 Opening.md', 'Saga/Intro.md']), { books: [registered] });
    harness.showPreflight = vi.fn(async () => undefined);
    harness.showExistingBook = vi.fn();
    await harness.selectSourceFolder('Saga');
    expect(harness.showExistingBook).toHaveBeenCalledWith('Saga', null, 2, registered);
  });
  it('checks providers only after explicit opt-in and stops when structure-only is selected', async () => {
    const harness = modal();
    harness.useAi = true;
    await harness.showPreflight();
    expect(harness.aiAvailable).toBe(true);
    expect(probes.preflight).toHaveBeenCalledTimes(1);
    expect(probes.cloud).toHaveBeenCalledTimes(1);
    harness.useAi = false;
    await harness.showPreflight();
    expect(harness.aiAvailable).toBe(false);
    expect(probes.preflight).toHaveBeenCalledTimes(1);
    expect(probes.cloud).toHaveBeenCalledTimes(1);
    expect(probes.refresh).toHaveBeenCalledTimes(1);
  });
});

describe('Manuscript import on the AI activity record', () => {
  /** One AI stage of the import, with its own abort control, as each stage makes it. */
  function stage() {
    const activity = new AiActivity();
    const controller = new AbortController();
    const harness = Object.assign(Object.create(FolderReview.prototype), {
      plugin: { aiActivity: activity },
      abortController: controller,
    }) as { // SAFE: the private stage wrapper, with only the record and the abort control supplied
      withAiJob<T>(work: (job: AiJobHandle) => Promise<T>, stoppedItself?: () => BatchStop | null): Promise<T>;
    };
    return { activity, controller, harness };
  }

  it('shows while a stage runs, counts scenes when the stage has them, and leaves when it finishes', async () => {
    const { activity, harness } = stage();
    const seen: Array<[string, number, number | null, boolean, boolean]> = [];
    const result = await harness.withAiJob(async (job) => {
      job.setProgress(3, 12);
      seen.push(...activity.running().map((entry): [string, number, number | null, boolean, boolean] =>
        [entry.name, entry.current, entry.total, entry.canStop, entry.canOpenWindow]));
      return 'done';
    });
    expect(result).toBe('done');
    // Closing the import window ends its run, so there is no window to reopen.
    expect(seen).toEqual([['Manuscript import', 3, 12, true, false]]);
    expect(activity.running()).toEqual([]);
    expect(activity.last()?.outcome).toBe('finished');
  });

  it('Stop from the panel stops the stage, and the window\'s own Stop shows as stopping', async () => {
    const fromPanel = stage();
    await fromPanel.harness.withAiJob(async () => {
      fromPanel.activity.requestStop(fromPanel.activity.running()[0].id);
      expect(fromPanel.controller.signal.aborted).toBe(true);
      expect(fromPanel.activity.running()[0].stopping).toBe(true);
    });
    expect(fromPanel.activity.last()?.outcome).toBe('stopped');

    const fromWindow = stage();
    await fromWindow.harness.withAiJob(async () => {
      fromWindow.controller.abort();
      expect(fromWindow.activity.running()[0].stopping).toBe(true);
    });
    expect(fromWindow.activity.last()?.outcome).toBe('stopped');
  });

  it('keeps the reason when the stage stopped itself, and says failed when it threw', async () => {
    const reason = 'Stopped: the AI key was rejected. No more scenes were sent.';
    const itself = stage();
    let stop: BatchStop | null = null;
    await itself.harness.withAiJob(async () => { stop = { reason: 'auth', message: reason }; }, () => stop);
    expect(itself.activity.unseen()).toMatchObject({ name: 'Manuscript import', outcome: 'stoppedItself', message: reason, reason: 'auth' });

    const threw = stage();
    await expect(threw.harness.withAiJob(async () => { throw new Error('no network'); })).rejects.toThrow('no network');
    expect(threw.activity.running()).toEqual([]);
    expect(threw.activity.last()?.outcome).toBe('failed');
  });
});
