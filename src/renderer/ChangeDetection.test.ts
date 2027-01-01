import { describe, expect, it, vi } from 'vitest';
import { ChangeType, createSnapshot, detectChanges, type TimelineSnapshot } from './ChangeDetection';
import { createSearchState } from '../services/searchState';

vi.mock('../services/VersionCheckService', () => ({
  getVersionCheckService: () => ({ isUpdateAvailable: () => false })
}));

function makeSnapshot(overrides: Partial<TimelineSnapshot> = {}): TimelineSnapshot {
  return {
    sceneCount: 1,
    sceneHash: 'scene-hash',
    sceneVisualHash: 'scene-visual-hash',
    detailsContentHash: 'details-content-hash',
    openFilePaths: new Set(),
    searchActive: false,
    searchTerm: '',
    searchOptionsHash: '100',
    searchResults: new Set(),
    currentMode: 'narrative',
    currentMonth: 0,
    currentDate: '2026-03-23',
    sortByWhen: false,
    aiEnabled: false,
    stageTargetDatesHash: 'Zero:|Author:|House:|Press:',
    chronologueDurationCap: undefined,
    discontinuityThreshold: undefined,
    showBackdropRing: true,
    showCharacterLanes: false,
    microBackdropHash: '',
    publishStageColorsHash: '',
    subplotColorsHash: '',
    dominantSubplotsHash: '',
    narrationModesHash: '',
    dismissedAlertsHash: '',
    segmentLabelsHash: '',
    gossamerRunExists: false,
    gossamerRunHash: '',
    updateAvailable: false,
    runtimeModeActive: false,
    activeBookId: '',
    activeBookTitle: 'Untitled Book',
    readabilityScale: 'normal',
    showChapterMarkers: false,
    activeNovelPandocLayoutId: '',
    recentMovesHash: '',
    timestamp: 1,
    ...overrides
  };
}

describe('detectChanges', () => {
  it('forces a full render when dominant subplot preferences change', () => {
    const prev = makeSnapshot();
    const current = makeSnapshot({
      dominantSubplotsHash: '{"scene.md":"Romance"}',
      timestamp: 2
    });

    const result = detectChanges(prev, current);

    expect(result.changeTypes.has(ChangeType.DOMINANT_SUBPLOT)).toBe(true);
    expect(result.canUseSelectiveUpdate).toBe(false);
    expect(result.updateStrategy).toBe('full');
  });

  it('redraws the whole timeline when Heatmap is turned on or off', () => {
    for (const [before, after] of [[false, true], [true, false]]) {
      const result = detectChanges(makeSnapshot({ pulseHeatmap: before }), makeSnapshot({ pulseHeatmap: after, timestamp: 2 }));

      expect(result.changeTypes.has(ChangeType.SETTINGS)).toBe(true);
      expect(result.updateStrategy).toBe('full');
    }
  });

  it('uses a selective update when per-stage target dates change', () => {
    const prev = makeSnapshot();
    const current = makeSnapshot({
      stageTargetDatesHash: 'Zero:2026-07-01|Author:|House:|Press:',
      timestamp: 2
    });

    const result = detectChanges(prev, current);

    expect(result.changeTypes.has(ChangeType.TARGET_DATES)).toBe(true);
    expect(result.canUseSelectiveUpdate).toBe(true);
    expect(result.updateStrategy).toBe('selective');
  });

  describe('text in Scene Details', () => {
    const snapshot = (fields: Record<string, unknown>, mode = 'narrative') => createSnapshot(
      [{ path: 'note.md', title: 'Arrival', itemType: 'Scene', ...fields } as never],
      new Set(), createSearchState(), mode, { books: [] } as never, null
    );

    it.each(['narrative', 'chronologue', 'progress', 'gossamer'])(
      'refreshes added, edited and cleared text without rebuilding the %s wheel', mode => {
        for (const [itemType, key] of [['Scene', 'synopsis'], ['Beat', 'Purpose'], ['Plot', 'Purpose']]) {
          const empty = snapshot({ itemType }, mode);
          const added = snapshot({ itemType, [key]: 'Opening: a | b' }, mode);
          const edited = snapshot({ itemType, [key]: 'Closing' }, mode);
          for (const [prev, next] of [[empty, added], [added, edited], [edited, empty]]) {
            const change = detectChanges(prev, next);
            expect(change.updateStrategy).toBe('selective');
            expect(change.changeTypes).toEqual(new Set([ChangeType.SYNOPSIS]));
          }
          expect(detectChanges(edited, snapshot({ itemType, [key]: 'Closing' }, mode)).updateStrategy).toBe('none');
        }
      }
    );

    it('keeps visual edits selective and search highlights current in the same refresh', () => {
      const prev = snapshot({ synopsis: 'Before', status: 'Todo' });
      const next = snapshot({ synopsis: 'After', status: 'Working' });
      next.searchResults.add('note.md');
      const change = detectChanges(prev, next);
      expect(change.updateStrategy).toBe('selective');
      expect(change.changeTypes).toEqual(new Set([ChangeType.SYNOPSIS, ChangeType.SEARCH, ChangeType.SCENE_VISUAL]));
    });

    it('still redraws when an edit also changes a wheel label, placement or square state', () => {
      const beat = snapshot({ itemType: 'Beat', Purpose: 'Before' });
      const renamed = snapshot({ itemType: 'Beat', Purpose: 'After', title: 'Reversal' });
      expect(detectChanges(beat, renamed).updateStrategy).toBe('full');
      for (const field of [{ subplot: 'Mystery' }, { actNumber: 2 }, { pendingEdits: 'Revise' }, { currentSceneAnalysis: '1 A / Good' }]) {
        const next = snapshot({ synopsis: 'After', ...field });
        expect(detectChanges(snapshot({ synopsis: 'Before' }), next).updateStrategy).toBe('full');
      }
    });
  });

  it('uses a selective update when only scene visual data changes', () => {
    const prev = makeSnapshot();
    const current = makeSnapshot({
      sceneVisualHash: 'scene-visual-hash:working',
      timestamp: 2
    });

    const result = detectChanges(prev, current);

    expect(result.changeTypes.has(ChangeType.SCENE_VISUAL)).toBe(true);
    expect(result.canUseSelectiveUpdate).toBe(true);
    expect(result.updateStrategy).toBe('selective');
  });

  it('detects a search change when the term changes but the matched scenes do not', () => {
    // Two terms can match the same scenes. Keying only on the result set left
    // the previous term highlighted in the hover metadata, because the SVG was
    // never rebuilt.
    const prev = makeSnapshot({
      searchActive: true,
      searchTerm: 'Alice',
      searchResults: new Set(['scene.md'])
    });
    const current = makeSnapshot({
      searchActive: true,
      searchTerm: 'Bob',
      searchResults: new Set(['scene.md']),
      timestamp: 2
    });

    const result = detectChanges(prev, current);

    expect(result.changeTypes.has(ChangeType.SEARCH)).toBe(true);
  });

  it('detects a search change when only the scope options change', () => {
    const prev = makeSnapshot({
      searchActive: true,
      searchTerm: 'Alice',
      searchOptionsHash: '100',
      searchResults: new Set(['scene.md'])
    });
    const current = makeSnapshot({
      searchActive: true,
      searchTerm: 'Alice',
      searchOptionsHash: '110',
      searchResults: new Set(['scene.md']),
      timestamp: 2
    });

    const result = detectChanges(prev, current);

    expect(result.changeTypes.has(ChangeType.SEARCH)).toBe(true);
  });

  it('redraws when a status gets another pattern or color', () => {
    const snapshot = (looks: object) => createSnapshot([], new Set(), createSearchState(), 'progress', { books: [], ...looks } as never, null);
    for (const looks of [{ statusPatterns: { Completed: 'signal' } }, { statusColors: { Due: '#101010' } }, { workingPatternId: 'none' }]) {
      expect(detectChanges(snapshot({}), snapshot(looks)).updateStrategy).toBe('full');
      expect(detectChanges(snapshot(looks), snapshot({ ...looks })).updateStrategy).toBe('none');
    }
  });

  it('redraws when a Time Reference changes', () => {
    const snapshot = (when: string) => createSnapshot(
      [{ path: 'scene.md', rawFrontmatter: { 'Time References': [{ Label: 'Memory', When: when }] } } as never],
      new Set(), createSearchState(), 'chronologue', { books: [] } as never, null
    );
    expect(detectChanges(snapshot('2026-06-04'), snapshot('2026-06-04 14:30')).updateStrategy).toBe('full');
  });

  it('redraws when a scene moves to another zone on its world', () => {
    // A scene on Mars reads on the home clock, so its world zone is the only thing that changes.
    const home = { kind: 'floating' };
    const snapshot = (zone?: string, offsetMinutes = 0) => createSnapshot(
      [{
        path: 'scene.md', rawFrontmatter: {},
        clock: {
          away: false, home, zone: home, local: new Date(2025, 11, 9, 21, 25),
          world: zone ? { worldId: 'mars', world: 'Mars', zone, offsetMinutes } : undefined,
        },
      } as never],
      new Set(), createSearchState(), 'chronologue', { books: [] } as never, null
    );
    expect(detectChanges(snapshot(), snapshot('Tharsis Gate', -30)).updateStrategy).toBe('full');
    expect(detectChanges(snapshot('Jezero Base'), snapshot('Tharsis Gate', -30)).updateStrategy).toBe('full');
  });

  it('forces a full render when a scene Chapter marker changes', () => {
    const base = createSnapshot(
      [{ path: 'scene.md', title: 'Scene', rawFrontmatter: {} } as never],
      new Set(),
      createSearchState(),
      'narrative',
      { books: [] } as never,
      null
    );
    const withChapter = createSnapshot(
      [{ path: 'scene.md', title: 'Scene', rawFrontmatter: { Chapter: 'Arrival' } } as never],
      new Set(),
      createSearchState(),
      'narrative',
      { books: [] } as never,
      null
    );

    const result = detectChanges(base, withChapter);

    expect(base.sceneHash).not.toBe(withChapter.sceneHash);
    expect(result.changeTypes.has(ChangeType.SCENE_DATA)).toBe(true);
    expect(result.canUseSelectiveUpdate).toBe(false);
    expect(result.updateStrategy).toBe('full');
  });

  it('redraws character lanes when only the note behind an alias changes', () => {
    const snapshot = (target: string) => createSnapshot(
      [{ path: 's.md', title: 'S', Character: ['D'], rawFrontmatter: { Character: ['[[' + target + '|D]]'] } } as never],
      new Set(), createSearchState(), 'narrative', { books: [] } as never, null
    );
    expect(detectChanges(snapshot('People/Darcy'), snapshot('Other/Darcy')).updateStrategy).toBe('full');
  });

  it('forces a full render when a scene Part marker changes', () => {
    // Without Part in the signature the hash is identical, the renderer skips
    // the redraw, and the badge never appears until something unrelated
    // forces one — which reads as "setting a part did nothing".
    const snapshot = (frontmatter: Record<string, unknown>) => createSnapshot(
      [{ path: 'scene.md', title: 'Scene', rawFrontmatter: frontmatter } as never],
      new Set(),
      createSearchState(),
      'narrative',
      { books: [] } as never,
      null
    );

    const base = snapshot({});
    const withPart = snapshot({ Part: true });

    const result = detectChanges(base, withPart);

    expect(base.sceneHash).not.toBe(withPart.sceneHash);
    expect(result.changeTypes.has(ChangeType.SCENE_DATA)).toBe(true);
    expect(result.updateStrategy).toBe('full');
  });

  it('distinguishes an untitled Part from a titled one, and from a retitle', () => {
    const snapshot = (frontmatter: Record<string, unknown>) => createSnapshot(
      [{ path: 'scene.md', title: 'Scene', rawFrontmatter: frontmatter } as never],
      new Set(),
      createSearchState(),
      'narrative',
      { books: [] } as never,
      null
    );

    const untitled = snapshot({ Part: true });
    const titled = snapshot({ Part: 'The Crossing' });
    const retitled = snapshot({ Part: 'The Gathering' });

    expect(untitled.sceneHash).not.toBe(titled.sceneHash);
    expect(titled.sceneHash).not.toBe(retitled.sceneHash);
  });

  it('does not redraw for an empty Part value, which is not a marker', () => {
    const snapshot = (frontmatter: Record<string, unknown>) => createSnapshot(
      [{ path: 'scene.md', title: 'Scene', rawFrontmatter: frontmatter } as never],
      new Set(),
      createSearchState(),
      'narrative',
      { books: [] } as never,
      null
    );

    expect(snapshot({}).sceneHash).toBe(snapshot({ Part: '' }).sceneHash);
  });

  it('forces a full render when Gossamer run data changes so the run list refreshes', () => {
    const prev = makeSnapshot({
      currentMode: 'gossamer',
      gossamerRunExists: true,
      gossamerRunHash: 'run-1'
    });
    const current = makeSnapshot({
      currentMode: 'gossamer',
      gossamerRunExists: true,
      gossamerRunHash: 'run-2',
      timestamp: 2
    });

    const result = detectChanges(prev, current);

    expect(result.changeTypes.has(ChangeType.GOSSAMER)).toBe(true);
    expect(result.canUseSelectiveUpdate).toBe(false);
    expect(result.updateStrategy).toBe('full');
  });

  it('forces a full render when any book changes its narration default', () => {
    // POV superscripts are baked into the synopsis SVG, and a saga marks each
    // book's scenes by that book's own narration, so every book counts.
    const settings = (narration?: 'first' | 'third') => ({
      books: [
        { id: 'one', title: 'One', sourceFolder: 'One', narrationMode: 'first' },
        { id: 'two', title: 'Two', sourceFolder: 'Two', ...(narration ? { narrationMode: narration } : {}) },
      ],
      activeBookId: 'one',
    }) as never;
    const snapshot = (narration?: 'first' | 'third') => createSnapshot(
      [{ path: 'scene.md', title: 'Scene', rawFrontmatter: {} } as never],
      new Set(),
      createSearchState(),
      'narrative',
      settings(narration),
      null
    );

    const unset = snapshot();
    const third = snapshot('third');
    expect(unset.narrationModesHash).not.toBe(third.narrationModesHash);
    expect(snapshot('first').narrationModesHash).not.toBe(third.narrationModesHash);

    const result = detectChanges(unset, { ...third, timestamp: unset.timestamp + 1 });
    expect(result.changeTypes.has(ChangeType.SETTINGS)).toBe(true);
    expect(result.updateStrategy).toBe('full');
  });

  it('forces a full render when a saga book that is not active is renamed', () => {
    const saga = (secondTitle: string) => ({
      books: [
        { id: 'one', title: 'Persuasion', sourceFolder: 'One' },
        { id: 'two', title: secondTitle, sourceFolder: 'Two' },
      ],
      activeBookId: 'one',
      timelineScope: 'saga',
    }) as never;
    const snapshot = (secondTitle: string) => createSnapshot(
      [{ path: 'scene.md', title: 'Scene', rawFrontmatter: {} } as never],
      new Set(),
      createSearchState(),
      'narrative',
      saga(secondTitle),
      null
    );
    const before = snapshot('Pride and Prejudice');
    const after = snapshot('Pride & Prejudice');
    // The active book's title is unchanged; only the saga's label for book two is.
    expect(after.activeBookTitle).toBe(before.activeBookTitle);
    expect(after.segmentLabelsHash).not.toBe(before.segmentLabelsHash);
    const result = detectChanges(before, { ...after, timestamp: before.timestamp + 1 });
    expect(result.changeTypes.has(ChangeType.SETTINGS)).toBe(true);
    expect(result.updateStrategy).toBe('full');
  });

  it('redraws the recent moves overlay when visibility, history, or the active book changes', () => {
    const settings = (showRecentMovesOverlay: boolean, itemLabel = 'Scene', activeBookId = 'one') => ({
      books: [{
        id: 'one', title: 'One', sourceFolder: 'One',
        recentStructuralMoves: itemLabel ? [{ timestamp: '2026-11-27T10:00:00Z', itemType: 'Scene', itemId: 'scene.md', itemLabel, summary: 'Scene 2 Ball after Scene 1 Arrival' }] : [],
      }, { id: 'two', title: 'Two', sourceFolder: 'Two' }],
      activeBookId,
      showRecentMovesOverlay,
    }) as never;
    const snapshot = (on: boolean, label?: string, bookId?: string) => createSnapshot(
      [{ path: 'scene.md', title: 'Scene', rawFrontmatter: {} } as never],
      new Set(),
      createSearchState(),
      'narrative',
      settings(on, label, bookId),
      null
    );
    const on = snapshot(true);
    const off = snapshot(false);
    const result = detectChanges(on, { ...off, timestamp: on.timestamp + 1 });
    expect(result.changeTypes.has(ChangeType.RECENT_MOVES)).toBe(true);
    expect(result.updateStrategy).toBe('full');
    for (const after of [snapshot(true, 'Renamed scene'), snapshot(true, ''), snapshot(true, undefined, 'two')]) {
      expect(detectChanges(on, { ...after, timestamp: on.timestamp + 1 }).changeTypes.has(ChangeType.RECENT_MOVES)).toBe(true);
    }
    expect(detectChanges(off, { ...on, timestamp: off.timestamp + 1 }).changeTypes.has(ChangeType.RECENT_MOVES)).toBe(true);
    const empty = snapshot(true, '');
    expect(detectChanges(empty, { ...empty, timestamp: empty.timestamp + 1 }).changeTypes.has(ChangeType.RECENT_MOVES)).toBe(false);
  });

  it('forces a full render when the active novel PDF layout changes', () => {
    const prev = makeSnapshot({
      activeNovelPandocLayoutId: 'bundled-fiction-signature-literary'
    });
    const current = makeSnapshot({
      activeNovelPandocLayoutId: 'bundled-fiction-modern-classic',
      timestamp: 2
    });

    const result = detectChanges(prev, current);

    expect(result.changeTypes.has(ChangeType.SETTINGS)).toBe(true);
    expect(result.canUseSelectiveUpdate).toBe(false);
    expect(result.updateStrategy).toBe('full');
  });
});
