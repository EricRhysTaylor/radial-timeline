import { describe, it, expect } from 'vitest';
import {
  isSceneBreakMarker,
  splitIntoParagraphs,
  parseArgumentHeader,
  planSceneSplit,
  toggleBreak,
  breaksFromStarts,
  clampBreaksToCount,
  mergeShortSegments,
  forcedEvenBreaks,
  segmentCount,
  planSegments,
  scenesFromPlan,
  applySplitsToModel,
  type ScenePlan,
} from './sceneSplitting';
import type { ManuscriptScene, ManuscriptModel } from './adapters/manuscriptModel';

function scene(over: Partial<ManuscriptScene> = {}): ManuscriptScene {
  return {
    title: 'Book 1',
    rawText: '',
    knownMetadata: {},
    knownSynopsis: null,
    sourceRef: 'Book Odyssey/01 Book 1.md',
    ...over,
  };
}

describe('isSceneBreakMarker', () => {
  it('recognizes common scene-break glyphs', () => {
    for (const m of ['***', '* * *', '---', '⁂', '###', '. . .', '• • •']) {
      expect(isSceneBreakMarker(m)).toBe(true);
    }
  });
  it('rejects prose', () => {
    expect(isSceneBreakMarker('Tell me, O Muse, of that ingenious hero.')).toBe(false);
    expect(isSceneBreakMarker('A star * in the middle of a sentence.')).toBe(false);
  });
});

describe('splitIntoParagraphs', () => {
  it('splits on blank-line runs and trims', () => {
    expect(splitIntoParagraphs('One.\n\n\nTwo.\n \nThree.')).toEqual(['One.', 'Two.', 'Three.']);
  });
});

describe('parseArgumentHeader', () => {
  it('parses a Butler-style argument line into sentence-cased labels', () => {
    const text =
      'THE GODS IN COUNCIL—MINERVA’S VISIT TO ITHACA—THE CHALLENGE FROM TELEMACHUS TO THE SUITORS.\n\n' +
      'Tell me, O Muse, of that ingenious hero.';
    const { labels, body } = parseArgumentHeader(text);
    expect(labels).toEqual([
      'The gods in council',
      'Minerva’s visit to ithaca',
      'The challenge from telemachus to the suitors',
    ]);
    expect(body).toBe('Tell me, O Muse, of that ingenious hero.');
  });

  it('ignores a normal prose first paragraph', () => {
    const text = 'Tell me, O Muse, of that ingenious hero — who travelled far.\n\nMany cities did he visit.';
    const { labels, body } = parseArgumentHeader(text);
    expect(labels).toEqual([]);
    expect(body).toBe(text);
  });

  it('requires at least two dash-separated clauses', () => {
    expect(parseArgumentHeader('THE GODS IN COUNCIL.\n\nProse.').labels).toEqual([]);
  });
});

describe('planSceneSplit + markers', () => {
  it('turns marker paragraphs into breaks and drops them from prose', () => {
    const plan = planSceneSplit(scene({ rawText: 'Scene one para.\n\n***\n\nScene two para.\n\nStill two.' }));
    expect(plan.paragraphs).toEqual(['Scene one para.', 'Scene two para.', 'Still two.']);
    expect(plan.breaks).toEqual([1]);
    expect(segmentCount(plan)).toBe(2);
    const segs = planSegments(plan);
    expect(segs.map((s) => s.text)).toEqual(['Scene one para.', 'Scene two para.\n\nStill two.']);
  });

  it('yields one scene when there are no markers or argument', () => {
    const plan = planSceneSplit(scene({ rawText: 'Para one.\n\nPara two.' }));
    expect(plan.breaks).toEqual([]);
    expect(segmentCount(plan)).toBe(1);
    expect(planSegments(plan)[0].title).toBe('Book 1');
  });
});

describe('argument-driven titling', () => {
  it('titles segments from argument labels once the author adds breaks', () => {
    const text =
      'THE COUNCIL—THE VISIT—THE CHALLENGE.\n\nAlpha para.\n\nBeta para.\n\nGamma para.';
    const plan = planSceneSplit(scene({ rawText: text }));
    expect(plan.labels).toEqual(['The council', 'The visit', 'The challenge']);
    // No markers → starts as one scene; author adds two breaks.
    plan.breaks = toggleBreak(plan, 1);
    plan.breaks = toggleBreak(plan, 2);
    expect(segmentCount(plan)).toBe(3);
    expect(planSegments(plan).map((s) => s.title)).toEqual([
      'Book 1 — The council',
      'Book 1 — The visit',
      'Book 1 — The challenge',
    ]);
  });
});

describe('toggleBreak', () => {
  it('adds and removes a break, ignoring out-of-range indices', () => {
    const plan = planSceneSplit(scene({ rawText: 'a\n\nb\n\nc' }));
    expect(toggleBreak(plan, 1)).toEqual([1]);
    plan.breaks = [1];
    expect(toggleBreak(plan, 1)).toEqual([]); // toggles off
    expect(toggleBreak(plan, 0)).toEqual([1]); // index 0 is implicit start
    expect(toggleBreak(plan, 9)).toEqual([1]); // past the end
  });
});

describe('breaksFromStarts', () => {
  it('converts 1-based scene starts to normalized breaks, dropping paragraph 1', () => {
    // Scenes start at paragraphs 1, 4, 9 → breaks before 0-based 3 and 8.
    expect(breaksFromStarts([1, 4, 9], 20)).toEqual([3, 8]);
  });
  it('drops out-of-range and duplicate starts', () => {
    expect(breaksFromStarts([1, 4, 4, 99, 0], 10)).toEqual([3]);
  });
});

describe('clampBreaksToCount', () => {
  it('keeps the earliest boundaries so the split matches the argument structure', () => {
    // 9 AI scenes against 3 section titles → keep the first 2 breaks (3 scenes).
    expect(clampBreaksToCount([2, 4, 6, 8, 10, 12, 14, 16], 3)).toEqual([2, 4]);
  });
  it('leaves an already-conforming split alone', () => {
    expect(clampBreaksToCount([5, 9], 3)).toEqual([5, 9]);
    expect(clampBreaksToCount([5], 3)).toEqual([5]);
  });
});

describe('mergeShortSegments', () => {
  const paras = (sizes: number[]): string[] => sizes.map((n) => 'x'.repeat(n));
  it('drops a break that would create a short middle segment', () => {
    // Segments: [1000] | [100] | [1000] → the 100-char middle merges forward.
    expect(mergeShortSegments(paras([1000, 100, 1000]), [1, 2], 500)).toEqual([1]);
  });
  it('prefers a time jump over an adjacent beat without creating a short final scene', () => {
    expect(mergeShortSegments(paras([1000, 100, 1000]), [1, 2], 500, [2])).toEqual([2]);
    expect(mergeShortSegments(paras([1000, 100, 1000]), [1, 2], 500, [1])).toEqual([1]);
    expect(mergeShortSegments(paras([1000, 200, 400]), [1, 2], 500, [2])).toEqual([1]);
    expect(mergeShortSegments(paras([1000, 100, 1000]), [1], 500, [2])).toEqual([1]);
  });
  it('merges a short tail backward into the previous scene', () => {
    // Segments: [1000] | [1000] | [50] → tail folds into scene 2.
    expect(mergeShortSegments(paras([1000, 1000, 50]), [1, 2], 500)).toEqual([1]);
  });
  it('keeps substantial segments untouched', () => {
    expect(mergeShortSegments(paras([1000, 1000, 1000]), [1, 2], 500)).toEqual([1, 2]);
  });
});

describe('forcedEvenBreaks', () => {
  it('places breaks so no segment exceeds the budget', () => {
    const paragraphs = Array.from({ length: 10 }, () => 'x'.repeat(100)); // ~102 chars each
    const breaks = forcedEvenBreaks(paragraphs, 350); // ~3 paragraphs per segment
    expect(breaks).toEqual([3, 6, 9]);
  });
  it('returns no breaks when the text already fits', () => {
    expect(forcedEvenBreaks(['short', 'also short'], 10000)).toEqual([]);
  });
});

describe('scenesFromPlan', () => {
  it('splits into multiple scenes with #n sourceRefs and synopsis only on the first', () => {
    const plan = planSceneSplit(scene({ rawText: 'one\n\n***\n\ntwo', knownSynopsis: 'whole-file synopsis' }));
    const scenes = scenesFromPlan(plan);
    expect(scenes).toHaveLength(2);
    expect(scenes[0].sourceRef).toBe('Book Odyssey/01 Book 1.md#1');
    expect(scenes[1].sourceRef).toBe('Book Odyssey/01 Book 1.md#2');
    expect(scenes[0].knownSynopsis).toBe('whole-file synopsis');
    expect(scenes[1].knownSynopsis).toBeNull();
  });

  it('keeps the argument header in the single-scene body', () => {
    const plan = planSceneSplit(scene({ rawText: 'THE COUNCIL—THE VISIT.\n\nProse body.' }));
    expect(scenesFromPlan(plan)[0].rawText).toBe('THE COUNCIL—THE VISIT.\n\nProse body.');
    // ...while still parsing the beats for titling/guidance.
    expect(plan.labels).toEqual(['The council', 'The visit']);
  });
});

describe('applySplitsToModel', () => {
  it('expands split scenes in place and leaves unplanned scenes untouched', () => {
    const model: ManuscriptModel = {
      sourceKind: 'md',
      customFields: [],
      chapters: [{
        title: null,
        scenes: [
          scene({ sourceRef: 'a.md', rawText: 'x\n\n***\n\ny' }),
          scene({ sourceRef: 'b.md', title: 'Book 2', rawText: 'solo' }),
        ],
      }],
    };
    const plans = new Map<string, ScenePlan>();
    plans.set('a.md', planSceneSplit(model.chapters[0].scenes[0]));
    const out = applySplitsToModel(model, plans);
    expect(out.chapters[0].scenes.map((s) => s.sourceRef)).toEqual(['a.md#1', 'a.md#2', 'b.md']);
  });
});
