import { describe, expect, it, vi } from 'vitest';
import { TFile, type MetadataCache, type Vault } from 'obsidian';
import { InquiryView } from './InquiryView';
import { InquiryCorpusSnapshotController } from './corpus/InquiryCorpusSnapshotController';
import type { InquiryCorpusSnapshot } from './services/InquiryCorpusResolver';
import { InquirySelectionState } from './session/inquirySelectionState';
import { InquiryActiveSessionState } from './session/inquiryActiveSessionState';
import { createDefaultInquiryState } from './state';

const BOOK = 'The Odyssey';

/**
 * A real InquiryView opened through onOpen(), with its DOM and persistence
 * seams replaced. `notes.read` stands for Obsidian's metadata cache: false
 * means it has not reached the notes yet, as at startup with an empty cache.
 */
function makeView(notesReadAtOpen: boolean) {
    const notes = { read: notesReadAtOpen };
    const state = createDefaultInquiryState();
    const files = ['1 The Suitors.md', '2 Telemachus Sails.md']
        .map(name => Object.assign(new TFile(`${BOOK}/${name}`), { stat: { mtime: 1 } }));
    const vault = {
        getMarkdownFiles: () => files,
        adapter: { exists: async () => false }
    } as unknown as Vault; // SAFE: the view only enumerates these notes and looks for a sidecar that is not there.

    const resolvedListeners = new Set<() => void>();
    const metadataCache = {
        getFileCache: (file: TFile) => notes.read ? { frontmatter: { Class: 'Scene', ID: file.path } } : null,
        on: vi.fn((name: string, listener: () => void) => {
            if (name === 'resolved') resolvedListeners.add(listener);
            return listener;
        }),
        offref: vi.fn((ref: () => void) => { resolvedListeners.delete(ref); })
    };
    /** Obsidian's link queue emptied: it sends `resolved`, whether or not every note is read. */
    const sendResolved = (): void => { [...resolvedListeners].forEach(listener => listener()); };
    /** Obsidian finished reading the notes and says so. */
    const finishReadingNotes = (): void => {
        notes.read = true;
        sendResolved();
    };

    const sources = {
        classScope: ['scene'], scanRoots: [], classes: [{
            className: 'scene', enabled: true, bookScope: 'full', sagaScope: 'full', referenceScope: 'excluded'
        }]
    };
    const view = Object.assign(Object.create(InquiryView.prototype), {
        state,
        app: {
            vault,
            metadataCache,
            workspace: { on: () => ({}), getActiveViewOfType: () => null }
        },
        plugin: {
            settings: {
                enableAiSceneAnalysis: true,
                activeBookId: 'odyssey',
                books: [{ id: 'odyssey', title: BOOK, sourceFolder: BOOK }]
            },
            saveSettings: async () => {},
            consumeInquiryFreshLaunchPending: () => false
        },
        contentEl: { empty: vi.fn() },
        markOpened: vi.fn(),
        perfCounters: { refreshUICalls: 0, refreshCorpusCalls: 0, corpusRefreshMs: 0 },
        freshModeTouchedBookIds: new Set<string>(),
        briefingPurgeScanner: { invalidate: vi.fn() },
        settingsAccessor: { getPromptConfig: () => undefined, getSources: () => sources },
        corpusService: { getClassOverride: () => undefined, getItemOverride: () => undefined },
        sessionStore: { hydrate: async () => {}, getSessionCount: () => 0, getRecentSessions: () => [] },
        getResolvedEngine: () => ({ provider: 'anthropic', hasCredential: true, blocked: false }),
        // DOM and persistence seams.
        registerEvent: vi.fn(),
        registerViewTimerCleanups: vi.fn(),
        loadTargetCache: vi.fn(),
        renderDesktopLayout: vi.fn(),
        recoverInquiryRunOnOpen: vi.fn(),
        refreshPayloadStats: vi.fn(),
        refreshVisualChrome: vi.fn(),
        renderMinimapTicks: vi.fn(),
        updateRings: vi.fn(),
        updateFindingsIndicators: vi.fn(),
        updateZonePrompts: vi.fn(),
        updateScopeGlyph: vi.fn(),
        requestEstimateSnapshot: vi.fn(async () => {}),
        clearRehydrateState: vi.fn(),
        clearResultPreview: vi.fn(),
        unlockPromptPreview: vi.fn(),
        setApiStatus: vi.fn(),
        scheduleTargetPersist: vi.fn(),
        isErrorResult: () => false,
    }) as { // SAFE: the real open, refresh and guidance methods; only DOM and persistence are replaced.
        state: typeof state;
        corpus?: InquiryCorpusSnapshot;
        guidanceState: string;
        perfCounters: { refreshUICalls: number };
        registerEvent: ReturnType<typeof vi.fn>;
        selection: InquirySelectionState;
        activeSession: InquiryActiveSessionState;
        corpusSnapshot: InquiryCorpusSnapshotController;
        onOpen(): Promise<void>;
        refreshUI(options?: { skipCorpus?: boolean }): void;
    };
    view.selection = new InquirySelectionState(view, {
        getPersistedLastMode: () => 'depth', setPersistedLastMode: vi.fn(),
        setTargetCache: vi.fn(), saveSettings: async () => {}
    });
    view.activeSession = new InquiryActiveSessionState(view);
    view.corpusSnapshot = new InquiryCorpusSnapshotController(
        view, vault, metadataCache as unknown as MetadataCache, () => undefined // SAFE: the resolver only reads frontmatter records.
    );
    return { view, metadataCache, resolvedListeners, sendResolved, finishReadingNotes };
}

describe('Inquiry opened before Obsidian has read the notes', () => {
    it('leaves "No scene notes found" by itself once the notes are read', async () => {
        const { view, finishReadingNotes } = makeView(false);
        await view.onOpen();
        // Nothing is known about any note yet, so the book counts no scenes.
        expect(view.corpus?.scenes).toEqual([]);
        expect(view.guidanceState).toBe('no-scenes');

        finishReadingNotes();
        expect(view.corpus?.scenes.map(scene => scene.filePath)).toEqual([
            `${BOOK}/1 The Suitors.md`,
            `${BOOK}/2 Telemachus Sails.md`
        ]);
        expect(view.guidanceState).toBe('ready');
    });

    it('reads the scenes again once, then stops listening', async () => {
        const { view, metadataCache, resolvedListeners, finishReadingNotes } = makeView(false);
        await view.onOpen();
        expect(resolvedListeners.size).toBe(1);
        // The view owns the listener, so closing the tab removes it.
        expect(view.registerEvent).toHaveBeenCalledWith(metadataCache.on.mock.results[0].value);
        finishReadingNotes();
        expect(metadataCache.offref).toHaveBeenCalledOnce();
        expect(resolvedListeners.size).toBe(0);
        const refreshes = view.perfCounters.refreshUICalls;
        // Obsidian sends `resolved` again after every later note change.
        finishReadingNotes();
        expect(view.perfCounters.refreshUICalls).toBe(refreshes);
    });

    it('keeps waiting when Obsidian sends `resolved` before every note is read', async () => {
        const { view, resolvedListeners, sendResolved, finishReadingNotes } = makeView(false);
        await view.onOpen();
        const refreshes = view.perfCounters.refreshUICalls;
        sendResolved();
        expect(view.perfCounters.refreshUICalls).toBe(refreshes);
        expect(resolvedListeners.size).toBe(1);
        expect(view.guidanceState).toBe('no-scenes');
        finishReadingNotes();
        expect(view.guidanceState).toBe('ready');
        expect(resolvedListeners.size).toBe(0);
    });

    it('does not listen when every note is already read', async () => {
        const { view, metadataCache } = makeView(true);
        await view.onOpen();
        expect(view.guidanceState).toBe('ready');
        expect(metadataCache.on).not.toHaveBeenCalled();
    });

    it('keeps a running corpus as it was sent, and reads the scenes after the run', async () => {
        const { view, finishReadingNotes } = makeView(false);
        await view.onOpen();
        const submitted = view.corpus;
        view.state.isRunning = true;
        finishReadingNotes();
        expect(view.corpus).toBe(submitted);
        view.state.isRunning = false;
        finishReadingNotes();
        expect(view.corpus?.scenes).toHaveLength(2);
    });

    it('reads the scenes when the run ends, with no later `resolved`', async () => {
        const { view, finishReadingNotes } = makeView(false);
        await view.onOpen();
        view.state.isRunning = true;
        // The last `resolved` Obsidian sends until the author changes a note.
        finishReadingNotes();
        // A refresh while the question still runs leaves its corpus alone.
        view.refreshUI({ skipCorpus: true });
        expect(view.corpus?.scenes).toEqual([]);
        view.state.isRunning = false;
        view.refreshUI({ skipCorpus: true });
        expect(view.corpus?.scenes).toHaveLength(2);
        expect(view.guidanceState).toBe('ready');
    });
});
