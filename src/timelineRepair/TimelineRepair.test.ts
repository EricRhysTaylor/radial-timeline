import { describe, expect, it } from 'vitest';
import { TFile } from 'obsidian';
import type RadialTimelinePlugin from '../main';
import type { TimelineItem } from '../types';
import { parseWhenField } from '../utils/date';
import { createInMemoryApp, type InMemoryApp } from '../../tests/helpers/inMemoryObsidian';
import { runPatternSync } from './patternSync';
import { runKeywordSweep } from './keywordSweep';
import { runRepairPipeline } from './RepairPipeline';
import { createSession, shiftSceneDays, shiftSceneHours, editSceneWhen, setSceneTimeBucket, undo } from './sessionDiff';
import { formatUpdateWhen, prepareUpdates, writeFrontmatterUpdates, writeSessionChanges } from './frontmatterWriter';
import { readWhenHistory, readWhenChangeLog, appendWhenChanges, buildScaffoldStampMap, clearWhenChangeLog } from './whenChangeLog';
import {
    buildSnapshotFromFiles,
    saveTimelineSnapshot,
    getLatestTimelineSnapshot,
    restoreTimelineSnapshot,
    TIMELINE_SNAPSHOT_FOLDER,
    type SnapshotMeta
} from './timelineSnapshot';
import { buildScaffoldPreview } from './scaffoldPreview';
import type { RepairSceneEntry, SessionDiffModel } from './types';

function makeFile(path: string): TFile {
    return new (TFile as any)(path) as TFile;
}

function makeScene(
    path: string,
    overrides: Partial<TimelineItem> = {}
): TimelineItem {
    const basename = path.split('/').pop()?.replace(/\.md$/i, '') ?? path;
    return {
        title: basename,
        date: '',
        path,
        ...overrides
    };
}

function toIsoLocal(date: Date): string {
    const year = date.getFullYear();
    const month = String(date.getMonth() + 1).padStart(2, '0');
    const day = String(date.getDate()).padStart(2, '0');
    const hour = String(date.getHours()).padStart(2, '0');
    const minute = String(date.getMinutes()).padStart(2, '0');
    return `${year}-${month}-${day} ${hour}:${minute}`;
}

function makePluginWithBodies(bodyByPath: Record<string, string>): RadialTimelinePlugin {
    return {
        app: {
            vault: {
                cachedRead: async (file: TFile) => bodyByPath[file.path] ?? '',
                // No change log in this stub vault — stamp map reads as empty.
                getAbstractFileByPath: () => null
            }
        }
    } as unknown as RadialTimelinePlugin;
}

async function readFile(app: InMemoryApp, path: string): Promise<string> {
    const file = app.vault.getAbstractFileByPath(path);
    if (!(file instanceof TFile)) throw new Error(`Missing file: ${path}`);
    return app.vault.read(file);
}

function sessionOf(entries: RepairSceneEntry[]): SessionDiffModel {
    return createSession({
        entries,
        totalScenes: entries.length,
        scenesChanged: entries.filter(entry => entry.isChanged).length,
        scenesNeedingReview: 0,
        scenesWithBackwardTime: 0,
        scenesWithLargeGaps: 0,
        scenesAuthored: entries.filter(entry => entry.source === 'authored').length,
        patternApplied: entries.length,
        cueRefined: 0
    });
}

/**
 * A scene as the modals load it: `date` is the When exactly as written in
 * the note, `when` its parsed form. Each `raw` here matches the note's YAML.
 */
function loadedScene(app: InMemoryApp, path: string, raw: string | null, index: number) {
    const file = app.vault.getAbstractFileByPath(path);
    if (!(file instanceof TFile)) throw new Error(`Missing file: ${path}`);
    const scene = makeScene(path, { date: raw ?? '', when: (raw ? parseWhenField(raw) : null) ?? undefined });
    return { scene, file, manuscriptIndex: index };
}

/** Snapshot then write, the way both date modals apply a session. */
async function applySession(app: InMemoryApp, session: SessionDiffModel) {
    const updates = prepareUpdates(session);
    const snapshot = await buildSnapshotFromFiles(
        app as never,
        updates.map(update => ({ file: update.file, appliedWhen: formatUpdateWhen(update) })),
        'scaffold'
    );
    await saveTimelineSnapshot(app as never, snapshot);
    const written = await writeFrontmatterUpdates(app as never, updates);
    return { snapshot, written };
}

describe('timeline repair normalizer', () => {
    it('scaffolds workable sequential When values for all-missing scenes across the built-in patterns', () => {
        const baseInputs = [
            { scene: makeScene('Book/01.md'), file: makeFile('Book/01.md'), manuscriptIndex: 0 },
            { scene: makeScene('Book/02.md'), file: makeFile('Book/02.md'), manuscriptIndex: 1 },
            { scene: makeScene('Book/03.md'), file: makeFile('Book/03.md'), manuscriptIndex: 2 },
            { scene: makeScene('Book/04.md'), file: makeFile('Book/04.md'), manuscriptIndex: 3 },
            { scene: makeScene('Book/05.md'), file: makeFile('Book/05.md'), manuscriptIndex: 4 }
        ];

        const anchor = new Date(2026, 0, 10, 8, 0, 0, 0);

        expect(runPatternSync(baseInputs.slice(0, 3), {
            anchorWhen: anchor,
            patternPreset: 'daily'
        }).map(entry => toIsoLocal(entry.proposedWhen))).toEqual([
            '2026-01-10 08:00',
            '2026-01-11 08:00',
            '2026-01-12 08:00'
        ]);

        expect(runPatternSync(baseInputs.slice(0, 4), {
            anchorWhen: anchor,
            patternPreset: 'beats2'
        }).map(entry => toIsoLocal(entry.proposedWhen))).toEqual([
            '2026-01-10 08:00',
            '2026-01-10 19:00',
            '2026-01-11 08:00',
            '2026-01-11 19:00'
        ]);

        expect(runPatternSync(baseInputs, {
            anchorWhen: anchor,
            patternPreset: 'beats4'
        }).map(entry => toIsoLocal(entry.proposedWhen))).toEqual([
            '2026-01-10 08:00',
            '2026-01-10 13:00',
            '2026-01-10 19:00',
            '2026-01-10 23:00',
            '2026-01-11 08:00'
        ]);

        expect(runPatternSync(baseInputs.slice(0, 3), {
            anchorWhen: anchor,
            patternPreset: 'weekly'
        }).map(entry => toIsoLocal(entry.proposedWhen))).toEqual([
            '2026-01-10 08:00',
            '2026-01-17 08:00',
            '2026-01-24 08:00'
        ]);
    });

    it('handles mixed valid and invalid When values without pretending the invalid ones were valid', () => {
        const entries = runPatternSync([
            {
                scene: makeScene('Book/01.md', { when: new Date(2026, 0, 10, 8, 0, 0, 0) }),
                file: makeFile('Book/01.md'),
                manuscriptIndex: 0
            },
            {
                scene: makeScene('Book/02.md', { when: new Date(2026, 0, 12, 8, 0, 0, 0) }),
                file: makeFile('Book/02.md'),
                manuscriptIndex: 1
            },
            {
                scene: makeScene('Book/03.md', { when: 'tomorrow-ish' as unknown as Date }),
                file: makeFile('Book/03.md'),
                manuscriptIndex: 2
            }
        ], {
            anchorWhen: new Date(2026, 0, 10, 8, 0, 0, 0),
            patternPreset: 'daily'
        });

        expect(entries[0].isChanged).toBe(false);
        expect(entries[1].originalWhen?.getTime()).toBe(new Date(2026, 0, 12, 8, 0, 0, 0).getTime());
        expect(entries[1].isChanged).toBe(true);
        expect(entries[2].originalWhen).toBeNull();
        expect(entries[2].originalWhenRaw).toBe('tomorrow-ish');
        expect(entries[2].isChanged).toBe(true);
    });

    it('Ripple in Preserve mode shifts only scaffolded rows; authored anchors and flashbacks stay put', () => {
        const entries = runPatternSync([
            { scene: makeScene('Book/01.md', { when: new Date(2085, 3, 1, 8, 0, 0, 0) }), file: makeFile('Book/01.md'), manuscriptIndex: 0 },
            { scene: makeScene('Book/02.md'), file: makeFile('Book/02.md'), manuscriptIndex: 1 },
            { scene: makeScene('Book/03.md'), file: makeFile('Book/03.md'), manuscriptIndex: 2 },
            { scene: makeScene('Book/04.md', { when: new Date(2085, 3, 10, 8, 0, 0, 0) }), file: makeFile('Book/04.md'), manuscriptIndex: 3 },
            { scene: makeScene('Book/05.md', { when: new Date(1933, 9, 4, 12, 0, 0, 0) }), file: makeFile('Book/05.md'), manuscriptIndex: 4 },
            { scene: makeScene('Book/06.md'), file: makeFile('Book/06.md'), manuscriptIndex: 5 }
        ], {
            anchorWhen: new Date(2085, 3, 1, 8, 0, 0, 0),
            patternPreset: 'daily',
            preserveAuthoredDates: true
        });

        // Sanity check the scaffold:
        expect(entries[0].source).toBe('authored');
        expect(entries[1].source).toBe('pattern');
        expect(entries[2].source).toBe('pattern');
        expect(entries[3].source).toBe('authored');
        expect(entries[4].source).toBe('authored');
        expect(entries[4].isFlashback).toBe(true);
        expect(entries[5].source).toBe('pattern');

        const session = createSession({
            entries,
            totalScenes: entries.length,
            scenesChanged: 0,
            scenesNeedingReview: 0,
            scenesWithBackwardTime: 0,
            scenesWithLargeGaps: 0,
            scenesAuthored: 3,
            patternApplied: entries.length,
            cueRefined: 0
        });
        session.rippleEnabled = true;

        const before = entries.map(e => e.proposedWhen.getTime());
        const shifted = shiftSceneDays(session, 1, 5); // shift scene 02 forward 5 days

        // Scene 1 (the edit target) shifted +5d.
        expect(shifted.entries[1].editedWhen?.getTime()).toBe(before[1] + 5 * 86400_000);

        // Scene 2 (pattern, after edit) shifted +5d via ripple.
        expect(shifted.entries[2].editedWhen?.getTime()).toBe(before[2] + 5 * 86400_000);

        // Scene 3 (AUTHORED anchor) is NOT shifted.
        expect(shifted.entries[3].editedWhen).toBeNull();
        expect(shifted.entries[3].proposedWhen.getTime()).toBe(before[3]);
        expect(shifted.entries[3].source).toBe('authored');

        // Scene 4 (FLASHBACK / authored) is NOT shifted.
        expect(shifted.entries[4].editedWhen).toBeNull();
        expect(shifted.entries[4].proposedWhen.getTime()).toBe(before[4]);
        expect(shifted.entries[4].source).toBe('authored');

        // Scene 5 (pattern) IS shifted — ripple continues past anchors.
        expect(shifted.entries[5].editedWhen?.getTime()).toBe(before[5] + 5 * 86400_000);
    });

    it('Ripple in Overwrite mode shifts every row including originally-authored ones', () => {
        const entries = runPatternSync([
            { scene: makeScene('Book/01.md'), file: makeFile('Book/01.md'), manuscriptIndex: 0 },
            { scene: makeScene('Book/02.md', { when: new Date(2085, 3, 5, 8, 0, 0, 0) }), file: makeFile('Book/02.md'), manuscriptIndex: 1 },
            { scene: makeScene('Book/03.md'), file: makeFile('Book/03.md'), manuscriptIndex: 2 }
        ], {
            anchorWhen: new Date(2085, 3, 1, 8, 0, 0, 0),
            patternPreset: 'daily',
            preserveAuthoredDates: false // OVERWRITE
        });

        // In Overwrite mode the pipeline never marks anything as authored.
        expect(entries.every(e => e.source === 'pattern')).toBe(true);

        const session = createSession({
            entries,
            totalScenes: entries.length,
            scenesChanged: 0,
            scenesNeedingReview: 0,
            scenesWithBackwardTime: 0,
            scenesWithLargeGaps: 0,
            scenesAuthored: 0,
            patternApplied: entries.length,
            cueRefined: 0
        });
        session.rippleEnabled = true;

        const before = entries.map(e => e.proposedWhen.getTime());
        const shifted = shiftSceneDays(session, 0, 3);

        expect(shifted.entries[0].editedWhen?.getTime()).toBe(before[0] + 3 * 86400_000);
        expect(shifted.entries[1].editedWhen?.getTime()).toBe(before[1] + 3 * 86400_000); // shifted
        expect(shifted.entries[2].editedWhen?.getTime()).toBe(before[2] + 3 * 86400_000); // shifted
    });

    it('Ripple shifts downstream scenes by whole calendar days, preserving their own time of day', () => {
        // Daily scaffold: scenes at day 1..4, all 08:00.
        const entries = runPatternSync([
            { scene: makeScene('Book/01.md'), file: makeFile('Book/01.md'), manuscriptIndex: 0 },
            { scene: makeScene('Book/02.md'), file: makeFile('Book/02.md'), manuscriptIndex: 1 },
            { scene: makeScene('Book/03.md'), file: makeFile('Book/03.md'), manuscriptIndex: 2 },
            { scene: makeScene('Book/04.md'), file: makeFile('Book/04.md'), manuscriptIndex: 3 }
        ], {
            anchorWhen: new Date(2085, 3, 1, 8, 0, 0, 0),
            patternPreset: 'daily',
            preserveAuthoredDates: true
        });

        const session = createSession({
            entries,
            totalScenes: entries.length,
            scenesChanged: entries.length,
            scenesNeedingReview: 0,
            scenesWithBackwardTime: 0,
            scenesWithLargeGaps: 0,
            scenesAuthored: 0,
            patternApplied: entries.length,
            cueRefined: 0
        });
        session.rippleEnabled = true;

        // Move scene 2 from Apr 2 08:00 back to Apr 1 20:00 (evening of the
        // previous day). The raw delta is -12h, but the calendar-day delta is
        // -1 — downstream scenes must back up exactly one day and KEEP their
        // own 08:00, not smear to 20:00 of the previous day.
        const shifted = editSceneWhen(session, 1, new Date(2085, 3, 1, 20, 0, 0, 0));

        expect(shifted.entries[2].editedWhen?.getTime()).toBe(new Date(2085, 3, 2, 8, 0, 0, 0).getTime());
        expect(shifted.entries[3].editedWhen?.getTime()).toBe(new Date(2085, 3, 3, 8, 0, 0, 0).getTime());
    });

    it('Ripple ignores same-day time changes — rearranging one day never moves the rest of the book', () => {
        const entries = runPatternSync([
            { scene: makeScene('Book/01.md'), file: makeFile('Book/01.md'), manuscriptIndex: 0 },
            { scene: makeScene('Book/02.md'), file: makeFile('Book/02.md'), manuscriptIndex: 1 },
            { scene: makeScene('Book/03.md'), file: makeFile('Book/03.md'), manuscriptIndex: 2 }
        ], {
            anchorWhen: new Date(2085, 3, 1, 8, 0, 0, 0),
            patternPreset: 'daily',
            preserveAuthoredDates: true
        });

        const session = createSession({
            entries,
            totalScenes: entries.length,
            scenesChanged: entries.length,
            scenesNeedingReview: 0,
            scenesWithBackwardTime: 0,
            scenesWithLargeGaps: 0,
            scenesAuthored: 0,
            patternApplied: entries.length,
            cueRefined: 0
        });
        session.rippleEnabled = true;

        // Scene 2 moves from morning to night of the SAME day.
        const shifted = setSceneTimeBucket(session, 1, 21);

        expect(shifted.entries[1].editedWhen?.getHours()).toBe(21);
        expect(shifted.entries[2].editedWhen).toBeNull(); // untouched
    });

    it('Ripple override shifts authored anchors but flashbacks stay pinned', () => {
        const entries = runPatternSync([
            { scene: makeScene('Book/01.md', { when: new Date(2085, 3, 1, 8, 0, 0, 0) }), file: makeFile('Book/01.md'), manuscriptIndex: 0 },
            { scene: makeScene('Book/02.md'), file: makeFile('Book/02.md'), manuscriptIndex: 1 },
            { scene: makeScene('Book/03.md', { when: new Date(2085, 3, 10, 8, 0, 0, 0) }), file: makeFile('Book/03.md'), manuscriptIndex: 2 },
            { scene: makeScene('Book/04.md', { when: new Date(1933, 9, 4, 12, 0, 0, 0) }), file: makeFile('Book/04.md'), manuscriptIndex: 3 },
            { scene: makeScene('Book/05.md'), file: makeFile('Book/05.md'), manuscriptIndex: 4 }
        ], {
            anchorWhen: new Date(2085, 3, 1, 8, 0, 0, 0),
            patternPreset: 'daily',
            preserveAuthoredDates: true
        });
        expect(entries[3].isFlashback).toBe(true);

        const session = createSession({
            entries,
            totalScenes: entries.length,
            scenesChanged: 0,
            scenesNeedingReview: 0,
            scenesWithBackwardTime: 0,
            scenesWithLargeGaps: 0,
            scenesAuthored: 3,
            patternApplied: entries.length,
            cueRefined: 0
        });
        session.rippleEnabled = true;
        session.rippleIncludeAnchored = true;

        const before = entries.map(e => e.proposedWhen.getTime());
        const shifted = shiftSceneDays(session, 1, 5);

        // Authored anchor (scene 03) shifts under the override.
        expect(shifted.entries[2].editedWhen?.getTime()).toBe(before[2] + 5 * 86400_000);
        // Flashback stays pinned even under the override.
        expect(shifted.entries[3].editedWhen).toBeNull();
        expect(shifted.entries[3].proposedWhen.getTime()).toBe(before[3]);
        // Pattern scene after the flashback still shifts.
        expect(shifted.entries[4].editedWhen?.getTime()).toBe(before[4] + 5 * 86400_000);
    });

    it('Scaffold-stamped dates (from the change log) ripple in preserve mode without the override', async () => {
        // Simulates the reopen-after-apply round trip: the dates exist in
        // frontmatter (no plugin metadata there), and the change log records
        // that scene 03's current When was machine-written. Scene 04 was also
        // logged, but its current When no longer matches the logged write —
        // a hand-edit returns ownership to the author.
        const app = createInMemoryApp({});
        await appendWhenChanges(app as never, [
            { v: 1, ts: '2085-04-01T00:00:00Z', path: 'Book/03.md', title: '03', prev: null, next: '2085-04-03 08:00', source: 'pattern', tool: 'scaffold' },
            { v: 1, ts: '2085-04-01T00:00:01Z', path: 'Book/04.md', title: '04', prev: null, next: '2085-04-09 08:00', source: 'pattern', tool: 'scaffold' }
        ]);
        const scaffoldStamps = await buildScaffoldStampMap(app as never);

        const entries = runPatternSync([
            { scene: makeScene('Book/01.md', { when: new Date(2085, 3, 1, 8, 0, 0, 0) }), file: makeFile('Book/01.md'), manuscriptIndex: 0 },
            { scene: makeScene('Book/02.md', { when: new Date(2085, 3, 2, 8, 0, 0, 0) }), file: makeFile('Book/02.md'), manuscriptIndex: 1 },
            { scene: makeScene('Book/03.md', { when: new Date(2085, 3, 3, 8, 0, 0, 0) }), file: makeFile('Book/03.md'), manuscriptIndex: 2 },
            { scene: makeScene('Book/04.md', { when: new Date(2085, 3, 4, 8, 0, 0, 0) }), file: makeFile('Book/04.md'), manuscriptIndex: 3 }
        ], {
            anchorWhen: new Date(2085, 3, 1, 8, 0, 0, 0),
            patternPreset: 'daily',
            preserveAuthoredDates: true,
            scaffoldStamps
        });

        expect(entries[2].source).toBe('authored');
        expect(entries[2].stampedWhenSource).toBe('pattern');
        // Logged value differs from the current date — stamp does not hold.
        expect(entries[3].stampedWhenSource).toBeUndefined();

        const session = createSession({
            entries,
            totalScenes: entries.length,
            scenesChanged: 0,
            scenesNeedingReview: 0,
            scenesWithBackwardTime: 0,
            scenesWithLargeGaps: 0,
            scenesAuthored: 4,
            patternApplied: 0,
            cueRefined: 0
        });
        session.rippleEnabled = true;

        const before = entries.map(e => e.proposedWhen.getTime());
        const shifted = shiftSceneDays(session, 1, 2);

        // Stamped scene ripples; the untouched author-typed date holds.
        expect(shifted.entries[2].editedWhen?.getTime()).toBe(before[2] + 2 * 86400_000);
        expect(shifted.entries[3].editedWhen).toBeNull();
    });

    it('flashback rows carry a human-readable elapsed-time label', () => {
        const entries = runPatternSync([
            { scene: makeScene('Book/01.md', { when: new Date(2085, 3, 1, 8, 0, 0, 0) }), file: makeFile('Book/01.md'), manuscriptIndex: 0 },
            { scene: makeScene('Book/02.md', { when: new Date(2085, 3, 2, 8, 0, 0, 0) }), file: makeFile('Book/02.md'), manuscriptIndex: 1 },
            { scene: makeScene('Book/03.md', { when: new Date(1933, 9, 4, 12, 0, 0, 0) }), file: makeFile('Book/03.md'), manuscriptIndex: 2 },
            { scene: makeScene('Book/04.md', { when: new Date(2085, 3, 3, 8, 0, 0, 0) }), file: makeFile('Book/04.md'), manuscriptIndex: 3 },
            { scene: makeScene('Book/05.md', { when: new Date(2085, 3, 4, 8, 0, 0, 0) }), file: makeFile('Book/05.md'), manuscriptIndex: 4 }
        ], {
            anchorWhen: new Date(2085, 3, 1, 8, 0, 0, 0),
            patternPreset: 'daily',
            preserveAuthoredDates: true
        });

        expect(entries[2].isFlashback).toBe(true);
        expect(entries[2].flashbackLabel).toMatch(/^\d+ years? earlier$/);
    });

    it('detects flashback scenes by year-distance from neighbors and suppresses backward-time alerts', () => {
        const entries = runPatternSync([
            { scene: makeScene('Book/01.md', { when: new Date(2085, 3, 1, 8, 0, 0, 0) }), file: makeFile('Book/01.md'), manuscriptIndex: 0 },
            { scene: makeScene('Book/02.md', { when: new Date(2085, 3, 2, 8, 0, 0, 0) }), file: makeFile('Book/02.md'), manuscriptIndex: 1 },
            { scene: makeScene('Book/03.md', { when: new Date(1933, 9, 4, 12, 0, 0, 0) }), file: makeFile('Book/03.md'), manuscriptIndex: 2 },
            { scene: makeScene('Book/04.md', { when: new Date(2085, 3, 3, 8, 0, 0, 0) }), file: makeFile('Book/04.md'), manuscriptIndex: 3 },
            { scene: makeScene('Book/05.md', { when: new Date(2085, 3, 4, 8, 0, 0, 0) }), file: makeFile('Book/05.md'), manuscriptIndex: 4 }
        ], {
            anchorWhen: new Date(2085, 3, 1, 8, 0, 0, 0),
            patternPreset: 'daily',
            preserveAuthoredDates: true
        });

        expect(entries[2].isFlashback).toBe(true);
        expect(entries[0].isFlashback).toBe(false);
        expect(entries[1].isFlashback).toBe(false);
        expect(entries[3].isFlashback).toBe(false);
        expect(entries[4].isFlashback).toBe(false);

        // Flashback row must NOT carry a backward-time alert (the time jump is intentional).
        expect(entries[2].hasBackwardTime).toBe(false);
        expect(entries[3].hasBackwardTime).toBe(false); // neighbor of flashback also suppressed
    });

    it('preserves authored When dates as anchors and only fills the gaps around them', async () => {
        const entries = runPatternSync([
            { scene: makeScene('Book/01.md'), file: makeFile('Book/01.md'), manuscriptIndex: 0 },
            { scene: makeScene('Book/02.md', { when: new Date(2026, 0, 12, 8, 0, 0, 0) }), file: makeFile('Book/02.md'), manuscriptIndex: 1 },
            { scene: makeScene('Book/03.md'), file: makeFile('Book/03.md'), manuscriptIndex: 2 },
            { scene: makeScene('Book/04.md'), file: makeFile('Book/04.md'), manuscriptIndex: 3 },
            { scene: makeScene('Book/05.md', { when: new Date(2026, 0, 20, 8, 0, 0, 0) }), file: makeFile('Book/05.md'), manuscriptIndex: 4 }
        ], {
            anchorWhen: new Date(2099, 0, 1, 8, 0, 0, 0), // deliberately far away — should be ignored
            patternPreset: 'daily',
            preserveAuthoredDates: true
        });

        expect(entries.map(e => e.source)).toEqual(['pattern', 'authored', 'pattern', 'pattern', 'authored']);
        expect(toIsoLocal(entries[0].proposedWhen)).toBe('2026-01-11 08:00'); // 1 day before anchor 02
        expect(toIsoLocal(entries[1].proposedWhen)).toBe('2026-01-12 08:00'); // authored
        expect(toIsoLocal(entries[2].proposedWhen)).toBe('2026-01-13 08:00'); // pattern from 02
        expect(toIsoLocal(entries[3].proposedWhen)).toBe('2026-01-14 08:00'); // pattern from 02
        expect(toIsoLocal(entries[4].proposedWhen)).toBe('2026-01-20 08:00'); // authored
        expect(entries[1].isChanged).toBe(false);
        expect(entries[4].isChanged).toBe(false);
    });

    it('text cues do not rewrite authored anchors', async () => {
        const entries = runPatternSync([
            { scene: makeScene('Book/01.md', { when: new Date(2026, 0, 1, 8, 0, 0, 0), synopsis: 'They regroup the next morning.' }), file: makeFile('Book/01.md'), manuscriptIndex: 0 },
            { scene: makeScene('Book/02.md', { synopsis: 'Three days later, they return.' }), file: makeFile('Book/02.md'), manuscriptIndex: 1 }
        ], {
            anchorWhen: new Date(2026, 0, 1, 8, 0, 0, 0),
            patternPreset: 'daily',
            preserveAuthoredDates: true
        });

        const refined = await runKeywordSweep(entries, async () => '', { includeSynopsis: true });
        expect(refined[0].source).toBe('authored');
        expect(toIsoLocal(refined[0].proposedWhen)).toBe('2026-01-01 08:00');
        expect(refined[1].source).toBe('keyword');
    });

    it('refines the scaffold from explicit text cues like "next morning" and "three days later"', async () => {
        const entries = runPatternSync([
            { scene: makeScene('Book/01.md', { synopsis: 'Arrival.' }), file: makeFile('Book/01.md'), manuscriptIndex: 0 },
            { scene: makeScene('Book/02.md', { synopsis: 'They regroup the next morning.' }), file: makeFile('Book/02.md'), manuscriptIndex: 1 },
            { scene: makeScene('Book/03.md', { synopsis: 'Three days later, they return.' }), file: makeFile('Book/03.md'), manuscriptIndex: 2 }
        ], {
            anchorWhen: new Date(2026, 0, 10, 19, 0, 0, 0),
            patternPreset: 'daily'
        });

        const refined = await runKeywordSweep(entries, async () => '', { includeSynopsis: true });

        expect(refined.map(entry => entry.source)).toEqual(['pattern', 'keyword', 'keyword']);
        expect(toIsoLocal(refined[1].proposedWhen)).toBe('2026-01-11 08:00');
        expect(toIsoLocal(refined[2].proposedWhen)).toBe('2026-01-14 08:00');
    });

    it('scaffolds the whole book and only applies simple text cues when enabled', async () => {
        const scenes = [
            makeScene('Book/01.md', { actNumber: 1, subplot: 'A', synopsis: 'Opening scene.' }),
            makeScene('Book/02.md', { actNumber: 1, subplot: 'A', synopsis: 'This happens after dawn, though not stated directly.' }),
            makeScene('Book/03.md', { actNumber: 2, subplot: 'B', synopsis: 'Separate thread.' })
        ];
        const files = new Map(scenes.map(scene => [scene.path!, makeFile(scene.path!)]));
        const plugin = makePluginWithBodies({
            'Book/01.md': 'Body one',
            'Book/02.md': 'The next stretch clearly lands the following morning.',
            'Book/03.md': 'Body three'
        });

        const configBase = {
            anchorWhen: new Date(2026, 0, 10, 8, 0, 0, 0),
            anchorSceneIndex: 0,
            patternPreset: 'daily' as const,
            useTextCues: false,
            preserveAuthoredDates: false
        };

        const withoutCues = await runRepairPipeline(scenes, files, plugin, configBase);

        expect(withoutCues.entries).toHaveLength(3);
        expect(withoutCues.entries.map(entry => entry.source)).toEqual(['pattern', 'pattern', 'pattern']);
        expect(withoutCues.cueRefined).toBe(0);
        expect(toIsoLocal(withoutCues.entries[1].proposedWhen)).toBe('2026-01-11 08:00');
        expect(toIsoLocal(withoutCues.entries[2].proposedWhen)).toBe('2026-01-12 08:00');

        const withCues = await runRepairPipeline(scenes, files, plugin, {
            ...configBase,
            useTextCues: true
        });

        expect(withCues.entries).toHaveLength(3);
        expect(withCues.entries[1].source).toBe('keyword');
        expect(toIsoLocal(withCues.entries[1].proposedWhen)).toBe('2026-01-11 08:00');
        expect(withCues.cueRefined).toBe(1);
        expect(withCues.entries[2].source).toBe('pattern');
    });

    it('does not treat weak cues like "still" or "meanwhile" as temporal signals', async () => {
        const entries = runPatternSync([
            { scene: makeScene('Book/01.md', { synopsis: 'Arrival.' }), file: makeFile('Book/01.md'), manuscriptIndex: 0 },
            { scene: makeScene('Book/02.md', { synopsis: 'She was still there.' }), file: makeFile('Book/02.md'), manuscriptIndex: 1 },
            { scene: makeScene('Book/03.md', { synopsis: 'Meanwhile, elsewhere.' }), file: makeFile('Book/03.md'), manuscriptIndex: 2 }
        ], {
            anchorWhen: new Date(2026, 0, 10, 8, 0, 0, 0),
            patternPreset: 'daily'
        });

        const refined = await runKeywordSweep(entries, async () => '', { includeSynopsis: true });

        // Weak cues should NOT change source from pattern
        expect(refined.map(entry => entry.source)).toEqual(['pattern', 'pattern', 'pattern']);
        // No cue chips should be generated
        expect(refined[1].cues).toBeUndefined();
        expect(refined[2].cues).toBeUndefined();
    });

    it('builds compact preview labels for each pattern and reflects anchor changes', () => {
        const daily = buildScaffoldPreview('daily', new Date(2026, 11, 27, 0, 0, 0, 0), 82);
        expect(daily.startLabel).toBe('Start: Dec 27, 2026 · 12:00 AM');
        expect(daily.helperLabel).toBe('Scaffolds 82 scenes in narrative order.');
        expect(daily.steps.map(step => step.spacingLabel)).toEqual([
            'Day 1',
            'Day 2',
            'Day 3',
            'Day 4',
            'Day 5'
        ]);

        const twoBeatMorning = buildScaffoldPreview('beats2', new Date(2026, 0, 10, 8, 0, 0, 0), 5);
        expect(twoBeatMorning.steps.map(step => step.spacingLabel)).toEqual([
            'Morning',
            'Evening',
            'Morning',
            'Evening',
            'Morning'
        ]);

        const twoBeatEvening = buildScaffoldPreview('beats2', new Date(2026, 0, 10, 19, 0, 0, 0), 5);
        expect(twoBeatEvening.startLabel).toBe('Start: Jan 10, 2026 · 7:00 PM');
        expect(twoBeatEvening.steps.map(step => step.spacingLabel)).toEqual([
            'Evening',
            'Morning',
            'Evening',
            'Morning',
            'Evening'
        ]);

        const fourBeat = buildScaffoldPreview('beats4', new Date(2026, 0, 10, 13, 0, 0, 0), 5);
        expect(fourBeat.steps.map(step => step.spacingLabel)).toEqual([
            'Afternoon',
            'Evening',
            'Night',
            'Morning',
            'Afternoon'
        ]);

        const weekly = buildScaffoldPreview('weekly', new Date(2026, 0, 10, 8, 0, 0, 0), 4);
        expect(weekly.steps.map(step => step.spacingLabel)).toEqual([
            'Week 1',
            'Week 2',
            'Week 3',
            'Week 4'
        ]);
    });

    it('writes YAML only for changed scenes and leaves Chronologue materially more usable after apply', async () => {
        const app = createInMemoryApp({
            'Book/01 Scene.md': '---\nClass: Scene\n---\nScene one',
            'Book/02 Scene.md': '---\nClass: Scene\nWhen: 2026-01-02 08:00\n---\nScene two',
            'Book/03 Scene.md': '---\nClass: Scene\nWhen: ???\n---\nScene three'
        });

        const file1 = app.vault.getAbstractFileByPath('Book/01 Scene.md');
        const file2 = app.vault.getAbstractFileByPath('Book/02 Scene.md');
        const file3 = app.vault.getAbstractFileByPath('Book/03 Scene.md');

        if (!(file1 instanceof TFile) || !(file2 instanceof TFile) || !(file3 instanceof TFile)) {
            throw new Error('Expected TFiles');
        }

        const scenes = [
            makeScene('Book/01 Scene.md'),
            makeScene('Book/02 Scene.md', { when: new Date(2026, 0, 2, 8, 0, 0, 0) }),
            makeScene('Book/03 Scene.md', { when: '???' as unknown as Date })
        ];

        const entries = runPatternSync([
            { scene: scenes[0], file: file1, manuscriptIndex: 0 },
            { scene: scenes[1], file: file2, manuscriptIndex: 1 },
            { scene: scenes[2], file: file3, manuscriptIndex: 2 }
        ], {
            anchorWhen: new Date(2026, 0, 1, 8, 0, 0, 0),
            patternPreset: 'daily'
        });

        const session = createSession({
            entries,
            totalScenes: entries.length,
            scenesChanged: entries.filter(entry => entry.isChanged).length,
            scenesNeedingReview: 0,
            scenesWithBackwardTime: 0,
            scenesWithLargeGaps: 0,
            scenesAuthored: 0,
            patternApplied: entries.length,
            cueRefined: 0
        });

        const result = await writeSessionChanges(app as never, session);

        expect(result.success).toBe(2);
        expect(result.failed).toBe(0);

        const scene1 = await readFile(app, 'Book/01 Scene.md');
        const scene2 = await readFile(app, 'Book/02 Scene.md');
        const scene3 = await readFile(app, 'Book/03 Scene.md');

        // Only the author-facing When is written — no plugin bookkeeping.
        expect(scene1).toContain('When: 2026-01-01 08:00');
        expect(scene1).not.toContain('WhenSource');
        expect(scene1).not.toContain('WhenConfidence');

        expect(scene2).toBe('---\nClass: Scene\nWhen: 2026-01-02 08:00\n---\nScene two');

        expect(scene3).toContain('When: 2026-01-03 08:00');
        expect(scene3).not.toContain('WhenSource');
        expect(scene3).not.toContain('WhenConfidence');

        const parsedWhens = [scene1, scene2, scene3]
            .map(content => content.match(/^---\n([\s\S]*?)\n---/m)?.[1] ?? '')
            .map(frontmatter => frontmatter.match(/^When:\s*(.+)$/m)?.[1] ?? null)
            .map(value => value ? parseWhenField(value) : null);

        expect(parsedWhens.every(value => value instanceof Date && !isNaN(value.getTime()))).toBe(true);
        expect(parsedWhens.map(value => value?.getTime())).toEqual([
            new Date(2026, 0, 1, 8, 0, 0, 0).getTime(),
            new Date(2026, 0, 2, 8, 0, 0, 0).getTime(),
            new Date(2026, 0, 3, 8, 0, 0, 0).getTime()
        ]);
    });

    it('Snapshot saves changed scenes only and restores their previous When', async () => {
        const app = createInMemoryApp({
            'Book/01 Scene.md': '---\nClass: Scene\nWhen: 2085-04-01 08:00\n---\nScene one',
            'Book/02 Scene.md': '---\nClass: Scene\n---\nScene two (no When)'
        });

        // Scenes arrive the way the modal loads them: `when` is a parsed Date
        // and `date` the text in the note. Nothing here hands the snapshot the
        // earlier value; it has to read it from the file.
        const entries = runPatternSync([
            loadedScene(app, 'Book/01 Scene.md', '2085-04-01 08:00', 0),
            loadedScene(app, 'Book/02 Scene.md', null, 1)
        ], {
            // Different anchor than scene 1's authored date, so scene 1 changes too.
            anchorWhen: new Date(2026, 0, 1, 8, 0, 0, 0),
            patternPreset: 'daily',
            preserveAuthoredDates: false
        });

        // Both entries should be changed (proposed vs original differ).
        expect(entries[0].isChanged).toBe(true);
        expect(entries[1].isChanged).toBe(true);

        const { snapshot, written } = await applySession(app, sessionOf(entries));
        expect(snapshot.schema).toBe(3);
        expect(snapshot.entries.map(entry => [entry.path, entry.previousWhenRaw, entry.appliedWhen])).toEqual([
            ['Book/01 Scene.md', '2085-04-01 08:00', '2026-01-01 08:00'],
            ['Book/02 Scene.md', null, '2026-01-02 08:00']
        ]);
        expect(written.success).toBe(2);

        const afterApply = await readFile(app, 'Book/01 Scene.md');
        // Apply rewrote the When to the new (anchor) date.
        expect(afterApply).toContain('When: 2026-01-01 08:00');
        expect(afterApply).not.toContain('When: 2085-04-01 08:00');

        // Restore the snapshot.
        const meta = await getLatestTimelineSnapshot(app as never);
        expect(meta).not.toBeNull();
        expect(meta!.file.path.startsWith(`${TIMELINE_SNAPSHOT_FOLDER}/`)).toBe(true);
        const result = await restoreTimelineSnapshot(app as never, meta!, await readWhenChangeLog(app as never));
        expect(result.failed).toBe(0);
        expect(result.restored).toBe(2);

        const afterRestore = await readFile(app, 'Book/01 Scene.md');
        expect(afterRestore).toContain('When: 2085-04-01 08:00');
        // The scene that had no date has none again.
        expect(await readFile(app, 'Book/02 Scene.md')).not.toContain('When:');
        // Apply writes no provenance, and restore leaves none behind.
        expect(afterRestore).not.toContain('WhenSource');

        // The change log recorded the apply (not the snapshot restore, which
        // bypasses the writer chokepoint by design) and reads back per-scene.
        const history = await readWhenHistory(app as never, 'Book/01 Scene.md');
        expect(history.length).toBe(1);
        expect(history[0].prev).toBe('2085-04-01 08:00');
        expect(history[0].next).toBe('2026-01-01 08:00');
        expect(history[0].tool).toBe('scaffold');
    });

    it('Reset date tracking clears scaffold stamps and history without touching scene files', async () => {
        const app = createInMemoryApp({
            'Book/01 Scene.md': '---\nWhen: 2085-04-03 08:00\nClass: Scene\n---\nBody text.'
        });
        await appendWhenChanges(app as never, [
            { v: 1, ts: '2085-04-01T00:00:00Z', path: 'Book/01 Scene.md', title: '01', prev: null, next: '2085-04-03 08:00', source: 'pattern', tool: 'scaffold' }
        ]);

        // Tracking active: the scene reads as scaffold-stamped, history exists.
        expect((await buildScaffoldStampMap(app as never)).size).toBe(1);
        expect((await readWhenHistory(app as never, 'Book/01 Scene.md')).length).toBe(1);

        const before = await readFile(app, 'Book/01 Scene.md');
        expect(await clearWhenChangeLog(app as never)).toBe(true);

        // Clean slate: no stamps, no history — and the scene file is byte-identical.
        expect((await buildScaffoldStampMap(app as never)).size).toBe(0);
        expect((await readWhenHistory(app as never, 'Book/01 Scene.md')).length).toBe(0);
        expect(await readFile(app, 'Book/01 Scene.md')).toBe(before);

        // Resetting again is a no-op, not an error.
        expect(await clearWhenChangeLog(app as never)).toBe(false);
    });
});

describe('snapshot restore accounting', () => {
    it('does not count a scene without frontmatter as restored', async () => {
        const app = createInMemoryApp({
            'Book/01 Scene.md': '---\nWhen: 2026-01-01 08:00\nClass: Scene\n---\nBody.',
            'Book/02 No Frontmatter.md': 'Body only — no YAML block at all.',
            'Book/03 Missing.md': '---\nWhen: 2026-01-03 08:00\n---\nBody.'
        });

        // Snapshot claims three scenes; only one of them can actually be
        // written back, one has no frontmatter, one is gone from the vault.
        const meta: SnapshotMeta = {
            file: makeFile(`${TIMELINE_SNAPSHOT_FOLDER}/timeline-snapshot-test.json`),
            snapshot: {
                schema: 3,
                createdAt: '2026-07-27T12:00:00.000Z',
                displayLabel: 'Jul 27, 12:00 PM',
                tool: 'scaffold',
                entries: [
                    { path: 'Book/01 Scene.md', title: '01', previousWhenRaw: '2085-04-01 08:00', appliedWhen: '2026-01-01 08:00' },
                    { path: 'Book/02 No Frontmatter.md', title: '02', previousWhenRaw: '2085-04-02 08:00', appliedWhen: '2026-01-02 08:00' },
                    { path: 'Book/04 Deleted.md', title: '04', previousWhenRaw: '2085-04-04 08:00', appliedWhen: '2026-01-04 08:00' }
                ]
            }
        };

        const result = await restoreTimelineSnapshot(app as never, meta, []);

        expect(result.total).toBe(3);
        expect(result.restored).toBe(1);
        expect(result.skipped).toBe(1);
        expect(result.failed).toBe(0);
        expect(result.noFrontmatterPaths).toEqual(['Book/02 No Frontmatter.md']);

        // The real restore landed; the frontmatter-less note is untouched.
        expect(await readFile(app, 'Book/01 Scene.md')).toContain('When: 2085-04-01 08:00');
        expect(await readFile(app, 'Book/02 No Frontmatter.md')).toBe('Body only — no YAML block at all.');
    });

    it('counts a scene whose When was already absent as restored', async () => {
        const app = createInMemoryApp({
            'Book/01 Scene.md': '---\nClass: Scene\n---\nBody.'
        });

        const meta: SnapshotMeta = {
            file: makeFile(`${TIMELINE_SNAPSHOT_FOLDER}/timeline-snapshot-test.json`),
            snapshot: {
                schema: 3,
                createdAt: '2026-07-27T12:00:00.000Z',
                displayLabel: 'Jul 27, 12:00 PM',
                tool: 'scaffold',
                entries: [
                    { path: 'Book/01 Scene.md', title: '01', previousWhenRaw: null, appliedWhen: '2026-01-01 08:00' }
                ]
            }
        };

        // The scene is already in the snapshot's target state (no When), so
        // this is a completed restore, not a silent no-op.
        const result = await restoreTimelineSnapshot(app as never, meta, []);
        expect(result.restored).toBe(1);
        expect(result.noFrontmatterPaths).toEqual([]);
    });
});

describe('restore puts back the dates Apply replaced', () => {
    it('restores a quoted date and an unparseable value that Scaffold overwrote', async () => {
        const app = createInMemoryApp({
            'Book/01 Dinner.md': '---\nClass: Scene\nWhen: "1812-03-30"\n---\nDinner.',
            'Book/02 Return.md': '---\nClass: Scene\nWhen: sometime in November\n---\nReturn.'
        });
        const entries = runPatternSync([
            loadedScene(app, 'Book/01 Dinner.md', '1812-03-30', 0),
            loadedScene(app, 'Book/02 Return.md', 'sometime in November', 1)
        ], { anchorWhen: new Date(1812, 2, 30, 12), patternPreset: 'daily', preserveAuthoredDates: true });

        // The author moves the dinner a day; the unparseable scene is scaffolded.
        const session = shiftSceneDays(sessionOf(entries), 0, 1);
        const { snapshot } = await applySession(app, session);
        expect(snapshot.entries.map(entry => entry.previousWhenRaw)).toEqual(['"1812-03-30"', 'sometime in November']);
        expect(await readFile(app, 'Book/01 Dinner.md')).toContain('When: 1812-03-31');

        const meta = await getLatestTimelineSnapshot(app as never);
        const result = await restoreTimelineSnapshot(app as never, meta!, await readWhenChangeLog(app as never));

        expect(result.restored).toBe(2);
        expect(await readFile(app, 'Book/01 Dinner.md')).toContain('When: "1812-03-30"');
        expect(await readFile(app, 'Book/02 Return.md')).toContain('When: sometime in November');
    });

    it('repairs an older Scaffold snapshot from the change log, and leaves a scene alone without one', async () => {
        // The state an 8.4.1 Apply left behind: dates written, the log holding
        // the values they replaced, and a snapshot that recorded none of them.
        const app = createInMemoryApp({
            'Book/01 Dinner.md': '---\nClass: Scene\nWhen: 1812-03-31 12:00\n---\nDinner.',
            'Book/02 Lucas.md': '---\nClass: Scene\nWhen: 1811-10-09 08:00\n---\nLucas.',
            'Book/03 Unlogged.md': '---\nClass: Scene\nWhen: 1811-10-10 19:00\n---\nUnlogged.'
        });
        await appendWhenChanges(app as never, [
            { v: 1, ts: '2026-11-28T17:18:45.386Z', path: 'Book/01 Dinner.md', title: '01', prev: '1812-03-30', next: '1812-03-31 12:00', source: 'manual', tool: 'scaffold' },
            { v: 1, ts: '2026-11-28T17:18:45.369Z', path: 'Book/02 Lucas.md', title: '02', prev: null, next: '1811-10-09 08:00', source: 'keyword', tool: 'scaffold' }
        ]);
        const meta: SnapshotMeta = {
            file: makeFile(`${TIMELINE_SNAPSHOT_FOLDER}/timeline-snapshot-20261128-091845.json`),
            snapshot: {
                schema: 2,
                createdAt: '2026-11-28T17:18:45.332Z',
                displayLabel: 'Nov 28, 2026, 9:18 AM',
                tool: 'scaffold',
                entries: [
                    { path: 'Book/01 Dinner.md', title: '01', previousWhenRaw: null },
                    { path: 'Book/02 Lucas.md', title: '02', previousWhenRaw: null },
                    { path: 'Book/03 Unlogged.md', title: '03', previousWhenRaw: null }
                ]
            }
        };

        const result = await restoreTimelineSnapshot(app as never, meta, await readWhenChangeLog(app as never));

        // The dated scene gets its date back instead of losing it.
        expect(await readFile(app, 'Book/01 Dinner.md')).toContain('When: 1812-03-30');
        // The scene that really had no date has none again.
        expect(await readFile(app, 'Book/02 Lucas.md')).not.toContain('When:');
        // No record of what it held before: untouched and reported.
        expect(await readFile(app, 'Book/03 Unlogged.md')).toContain('When: 1811-10-10 19:00');
        expect(result.restored).toBe(2);
        expect(result.unverifiedPaths).toEqual(['Book/03 Unlogged.md']);
    });

    it('leaves a scene alone when its date was changed after Apply', async () => {
        const app = createInMemoryApp({
            'Book/01 Scene.md': '---\nClass: Scene\nWhen: 2085-04-01 08:00\n---\nOne.',
            'Book/02 Scene.md': '---\nClass: Scene\nWhen: 2085-04-02 08:00\n---\nTwo.'
        });
        const entries = runPatternSync([
            loadedScene(app, 'Book/01 Scene.md', '2085-04-01 08:00', 0),
            loadedScene(app, 'Book/02 Scene.md', '2085-04-02 08:00', 1)
        ], { anchorWhen: new Date(2026, 0, 1, 8), patternPreset: 'daily', preserveAuthoredDates: false });
        await applySession(app, sessionOf(entries));

        // After Apply the author retypes scene 2's date by hand.
        const file2 = app.vault.getAbstractFileByPath('Book/02 Scene.md') as TFile;
        await app.vault.modify(file2, '---\nClass: Scene\nWhen: 2090-12-25 09:00\n---\nTwo.');

        const meta = await getLatestTimelineSnapshot(app as never);
        const result = await restoreTimelineSnapshot(app as never, meta!, await readWhenChangeLog(app as never));

        expect(result.restored).toBe(1);
        expect(result.changedSincePaths).toEqual(['Book/02 Scene.md']);
        expect(await readFile(app, 'Book/01 Scene.md')).toContain('When: 2085-04-01 08:00');
        expect(await readFile(app, 'Book/02 Scene.md')).toContain('When: 2090-12-25 09:00');

        // A second restore finds scene 1 already back and still leaves scene 2.
        const again = await restoreTimelineSnapshot(app as never, meta!, await readWhenChangeLog(app as never));
        expect(again.restored).toBe(1);
        expect(again.changedSincePaths).toEqual(['Book/02 Scene.md']);
    });

    it('reads and restores a note with Windows line ends, changing only the When line', async () => {
        const original = '---\r\nClass: Scene\r\nWhen: 2085-04-01\r\nAct: 1\r\n---\r\nBody line.\r\n';
        const app = createInMemoryApp({ 'Book/01 Scene.md': original });
        const file = app.vault.getAbstractFileByPath('Book/01 Scene.md') as TFile;

        const snapshot = await buildSnapshotFromFiles(app as never, [{ file, appliedWhen: '2085-04-02' }], 'audit');
        expect(snapshot.entries[0].previousWhenRaw).toBe('2085-04-01');

        await app.vault.modify(file, original.replace('When: 2085-04-01', 'When: 2085-04-02'));
        const result = await restoreTimelineSnapshot(app as never, { file: makeFile('snapshot.json'), snapshot }, []);

        expect(result.restored).toBe(1);
        expect(await readFile(app, 'Book/01 Scene.md')).toBe(original);
    });
});

describe('Apply writes only what the author reviewed', () => {
    it('leaves a note alone when its date was edited while the review was open', async () => {
        const app = createInMemoryApp({
            'Book/01 Scene.md': '---\nClass: Scene\nWhen: 2085-04-01 08:00\n---\nOne.',
            'Book/02 Scene.md': '---\nClass: Scene\n---\nTwo.'
        });
        const entries = runPatternSync([
            loadedScene(app, 'Book/01 Scene.md', '2085-04-01 08:00', 0),
            loadedScene(app, 'Book/02 Scene.md', null, 1)
        ], { anchorWhen: new Date(2026, 0, 1, 8), patternPreset: 'daily', preserveAuthoredDates: false });
        const session = sessionOf(entries);

        // While the review is open, the author types new dates into both notes.
        const edited1 = '---\nClass: Scene\nWhen: 2085-06-15 20:00\n---\nOne.';
        const edited2 = '---\nClass: Scene\nWhen: 2085-06-16\n---\nTwo.';
        await app.vault.modify(app.vault.getAbstractFileByPath('Book/01 Scene.md') as TFile, edited1);
        await app.vault.modify(app.vault.getAbstractFileByPath('Book/02 Scene.md') as TFile, edited2);

        const written = await writeSessionChanges(app as never, session);

        expect(written.success).toBe(0);
        expect(written.failed).toBe(0);
        expect(written.conflicts.map(file => file.path)).toEqual(['Book/01 Scene.md', 'Book/02 Scene.md']);
        expect(await readFile(app, 'Book/01 Scene.md')).toBe(edited1);
        expect(await readFile(app, 'Book/02 Scene.md')).toBe(edited2);
        // Nothing was written, so nothing is logged.
        expect(await readWhenChangeLog(app as never)).toEqual([]);
    });

    it('keeps a day-only date day-only when only the day moves', async () => {
        const app = createInMemoryApp({
            'Book/01 Scene.md': '---\nClass: Scene\nWhen: 1811-10-10\n---\nOne.',
            'Book/02 Scene.md': '---\nClass: Scene\nWhen: 1811-10-12\n---\nTwo.',
            'Book/03 Scene.md': '---\nClass: Scene\nWhen: 1811-10-14 09:30\n---\nThree.'
        });
        const entries = runPatternSync([
            loadedScene(app, 'Book/01 Scene.md', '1811-10-10', 0),
            loadedScene(app, 'Book/02 Scene.md', '1811-10-12', 1),
            loadedScene(app, 'Book/03 Scene.md', '1811-10-14 09:30', 2)
        ], { anchorWhen: new Date(1811, 9, 10, 12), patternPreset: 'daily', preserveAuthoredDates: true });

        let session = sessionOf(entries);
        session = shiftSceneDays(session, 0, 1);   // day only: stays a day
        session = shiftSceneHours(session, 1, 3);  // the author chose a time
        session = shiftSceneDays(session, 2, 1);   // already had a time: keeps it

        await writeSessionChanges(app as never, session);

        expect(await readFile(app, 'Book/01 Scene.md')).toContain('When: 1811-10-11\n');
        expect(await readFile(app, 'Book/02 Scene.md')).toContain('When: 1811-10-12 15:00');
        expect(await readFile(app, 'Book/03 Scene.md')).toContain('When: 1811-10-15 09:30');
    });

    it('logs a Ripple-shifted scaffold date as scaffolded, so the next Ripple still moves it', async () => {
        const app = createInMemoryApp({
            'Book/01 Scene.md': '---\nClass: Scene\nWhen: 2085-04-01 08:00\n---\nOne.',
            'Book/02 Scene.md': '---\nClass: Scene\nWhen: 2085-04-02 08:00\n---\nTwo.'
        });
        // A past Scaffold wrote scene 2's date.
        await appendWhenChanges(app as never, [
            { v: 1, ts: '2085-01-01T00:00:00Z', path: 'Book/02 Scene.md', title: '02', prev: null, next: '2085-04-02 08:00', source: 'pattern', tool: 'scaffold' }
        ]);
        const inputs = [
            loadedScene(app, 'Book/01 Scene.md', '2085-04-01 08:00', 0),
            loadedScene(app, 'Book/02 Scene.md', '2085-04-02 08:00', 1)
        ];
        const options = { anchorWhen: new Date(2085, 3, 1, 8), patternPreset: 'daily' as const, preserveAuthoredDates: true };

        const session = sessionOf(runPatternSync(inputs, { ...options, scaffoldStamps: await buildScaffoldStampMap(app as never) }));
        session.rippleEnabled = true;
        await writeSessionChanges(app as never, shiftSceneDays(session, 0, 2));

        expect(await readFile(app, 'Book/02 Scene.md')).toContain('When: 2085-04-04 08:00');
        const stamps = await buildScaffoldStampMap(app as never);
        expect(stamps.get('Book/02 Scene.md')).toEqual({ source: 'pattern', next: '2085-04-04 08:00' });
        // The scene the author moved by hand is theirs.
        expect(stamps.has('Book/01 Scene.md')).toBe(false);
    });
});

describe('review edits', () => {
    it('undo gives an authored date its provenance back, so Ripple holds it again', () => {
        const entries = runPatternSync([
            { scene: makeScene('Book/01.md', { when: new Date(2085, 3, 1, 8) }), file: makeFile('Book/01.md'), manuscriptIndex: 0 },
            { scene: makeScene('Book/02.md', { when: new Date(2085, 3, 2, 8) }), file: makeFile('Book/02.md'), manuscriptIndex: 1 }
        ], { anchorWhen: new Date(2085, 3, 1, 8), patternPreset: 'daily', preserveAuthoredDates: true });

        const edited = shiftSceneDays(sessionOf(entries), 1, 1);
        expect(edited.entries[1].source).toBe('manual');

        const undone = undo(edited);
        expect(undone.entries[1].source).toBe('authored');
        expect(undone.entries[1].isChanged).toBe(false);

        // With Ripple on, an edit to scene 1 leaves the authored scene 2 where it is.
        const rippled = shiftSceneDays({ ...undone, rippleEnabled: true }, 0, 3);
        expect(toIsoLocal(rippled.entries[1].editedWhen ?? rippled.entries[1].proposedWhen)).toBe('2085-04-02 08:00');
    });

    it('keeps a flashback and the scene after it unflagged through edits, Ripple and undo', () => {
        const dated = (path: string, index: number, when: Date) =>
            ({ scene: makeScene(path, { when }), file: makeFile(path), manuscriptIndex: index });
        const entries = runPatternSync([
            dated('Book/01.md', 0, new Date(2085, 3, 1, 8)),
            dated('Book/02.md', 1, new Date(2085, 3, 2, 8)),
            dated('Book/03 Flashback.md', 2, new Date(2060, 5, 1, 8)),
            dated('Book/04.md', 3, new Date(2085, 3, 3, 8)),
            dated('Book/05.md', 4, new Date(2085, 3, 4, 8))
        ], { anchorWhen: new Date(2085, 3, 1, 8), patternPreset: 'daily', preserveAuthoredDates: true });
        expect(entries[2].isFlashback).toBe(true);

        const flagged = (session: SessionDiffModel) => session.entries.filter(entry => entry.needsReview).map(entry => entry.file.path);
        const session = sessionOf(entries);
        expect(flagged(session)).toEqual([]);

        const edited = shiftSceneDays(session, 4, 1);
        expect(flagged(edited)).toEqual([]);
        expect(flagged(undo(edited))).toEqual([]);
        expect(flagged(shiftSceneDays({ ...session, rippleEnabled: true }, 0, 1))).toEqual([]);

        // A real backward step is still caught: scene 5 moved before scene 4.
        expect(flagged(shiftSceneDays(session, 4, -3))).toEqual(['Book/05.md']);
    });

    it('says in the preview that dated scenes, not the anchor, set where the scaffold starts', () => {
        const anchor = new Date(1820, 0, 1, 12);
        expect(buildScaffoldPreview('beats2', anchor, 61, 4).startLabel).toBe('Start: Jan 1, 1820 · 12:00 PM');

        const partly = buildScaffoldPreview('beats2', anchor, 61, 4, 52);
        expect(partly.startLabel).toBe('Starts from the scenes that already have dates.');
        expect(partly.helperLabel).toBe('Fills 9 scenes around the 52 that already have dates.');

        expect(buildScaffoldPreview('beats2', anchor, 61, 4, 61).helperLabel).toBe('Every scene has a date. There is nothing to fill.');
    });

    it('reads "the following morning" as a morning and "3 hours later" as three hours', async () => {
        const entries = runPatternSync([
            { scene: makeScene('Book/01.md'), file: makeFile('Book/01.md'), manuscriptIndex: 0 },
            { scene: makeScene('Book/02.md'), file: makeFile('Book/02.md'), manuscriptIndex: 1 },
            { scene: makeScene('Book/03.md'), file: makeFile('Book/03.md'), manuscriptIndex: 2 }
        ], { anchorWhen: new Date(2026, 0, 10, 8), patternPreset: 'daily' });

        const bodies: Record<string, string> = {
            // "the evening" is something recalled; the scene is the next morning.
            'Book/02.md': 'The following morning she thought again of what he had said the evening before.',
            'Book/03.md': '3 hours later the visitors had still not gone.'
        };
        const refined = await runKeywordSweep(entries, async entry => bodies[entry.file.path] ?? '');

        expect(toIsoLocal(refined[1].proposedWhen)).toBe('2026-01-11 08:00');
        // Three hours after the scene before it (which the sweep read as 08:00).
        expect(toIsoLocal(refined[2].proposedWhen)).toBe('2026-01-11 11:00');
    });

    it('reads a written clock time as that time, once', async () => {
        const entries = runPatternSync([
            { scene: makeScene('Book/01.md'), file: makeFile('Book/01.md'), manuscriptIndex: 0 },
            { scene: makeScene('Book/02.md'), file: makeFile('Book/02.md'), manuscriptIndex: 1 },
            { scene: makeScene('Book/03.md'), file: makeFile('Book/03.md'), manuscriptIndex: 2 }
        ], { anchorWhen: new Date(2026, 0, 10, 8), patternPreset: 'daily' });

        const bodies: Record<string, string> = {
            'Book/02.md': 'At 9:30 pm the carriage arrived.',
            'Book/03.md': 'She woke at 7 am, and by 12 pm the house was full.'
        };
        const refined = await runKeywordSweep(entries, async entry => bodies[entry.file.path] ?? '');

        expect(toIsoLocal(refined[1].proposedWhen)).toBe('2026-01-11 21:30');
        expect(refined[1].cues?.map(cue => cue.match)).toEqual(['At 9:30 pm']);
        expect(toIsoLocal(refined[2].proposedWhen)).toBe('2026-01-12 07:00');
    });
});
