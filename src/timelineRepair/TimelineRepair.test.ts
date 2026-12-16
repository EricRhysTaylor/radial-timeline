import { describe, expect, it } from 'vitest';
import { TFile } from 'obsidian';
import type { TimelineItem } from '../types';
import { parseWhenField, toRawWhenValue } from '../utils/date';
import { createInMemoryApp, type InMemoryApp } from '../../tests/helpers/inMemoryObsidian';
import { runPatternSync, type PatternSyncInput } from './patternSync';
import { findFlashbacks } from './flashbacks';
import {
    createSession,
    shiftSceneDays,
    editSceneWhen,
    setSceneTimeBucket,
    toggleRippleMode,
    undo,
    redo,
    canUndo,
    canRedo,
    getChangedCount,
    getNeedsReviewCount
} from './sessionDiff';
import { formatUpdateWhen, prepareUpdates, writeFrontmatterUpdates } from './frontmatterWriter';
import { readWhenHistory, readWhenChangeLog, appendWhenChanges } from './whenChangeLog';
import {
    buildSnapshotFromFiles,
    saveTimelineSnapshot,
    getLatestTimelineSnapshot,
    restoreTimelineSnapshot,
    TIMELINE_SNAPSHOT_FOLDER,
    type SnapshotMeta
} from './timelineSnapshot';
import { getEffectiveWhen, SCAFFOLD_PATTERNS, type PatternPresetId, type RepairSceneEntry, type SessionDiffModel } from './types';

function makeFile(path: string): TFile {
    return new (TFile as any)(path) as TFile; // SAFE: the test double's constructor takes a path
}

function makeScene(path: string, overrides: Partial<TimelineItem> = {}): TimelineItem {
    const basename = path.split('/').pop()?.replace(/\.md$/i, '') ?? path;
    return { title: basename, date: '', path, ...overrides };
}

/**
 * A scene as the dialog loads it: `date` is the When exactly as written in
 * the note, `when` its parsed form. A null `raw` is a scene with no When.
 */
function sceneInput(path: string, index: number, raw: string | null, file: TFile = makeFile(path)): PatternSyncInput {
    const when = raw ? parseWhenField(raw) : null;
    return {
        scene: makeScene(path, { date: raw ?? '', ...(when ? { when } : {}) }),
        file,
        manuscriptIndex: index
    };
}

/** Scenes named Book/01.md, Book/02.md… in book order, one per When given. */
function book(whens: Array<string | null>): PatternSyncInput[] {
    return whens.map((raw, index) => sceneInput(`Book/${String(index + 1).padStart(2, '0')}.md`, index, raw));
}

const ANCHOR = new Date(2026, 0, 10, 8, 0, 0, 0);

function scaffold(whens: Array<string | null>, patternPreset: PatternPresetId = 'daily'): RepairSceneEntry[] {
    return runPatternSync(book(whens), { anchorWhen: ANCHOR, patternPreset });
}

/** The text Apply would write for each scene. */
function proposedText(entries: RepairSceneEntry[]): string[] {
    return entries.map(entry => formatUpdateWhen({
        file: entry.file,
        when: getEffectiveWhen(entry),
        dateOnly: entry.proposedDateOnly,
        whenSource: entry.source
    }));
}

function effectiveText(session: SessionDiffModel): string[] {
    return session.entries.map(entry => {
        const when = getEffectiveWhen(entry);
        const pad = (value: number) => String(value).padStart(2, '0');
        return `${when.getFullYear()}-${pad(when.getMonth() + 1)}-${pad(when.getDate())} ${pad(when.getHours())}:${pad(when.getMinutes())}`;
    });
}

function rippleOn(entries: RepairSceneEntry[]): SessionDiffModel {
    return toggleRippleMode(createSession(entries));
}

function flagged(session: SessionDiffModel): string[] {
    return session.entries.filter(entry => entry.needsReview).map(entry => entry.file.path);
}

async function readFile(app: InMemoryApp, path: string): Promise<string> {
    const file = app.vault.getAbstractFileByPath(path);
    if (!(file instanceof TFile)) throw new Error(`Missing file: ${path}`);
    return app.vault.read(file);
}

/** A scene whose file is in the in-memory vault, so Apply can write it. */
function loadedScene(app: InMemoryApp, path: string, raw: string | null, index: number): PatternSyncInput {
    const file = app.vault.getAbstractFileByPath(path);
    if (!(file instanceof TFile)) throw new Error(`Missing file: ${path}`);
    return sceneInput(path, index, raw, file);
}

/** Snapshot then write, the way the dialog applies a review. */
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

describe('scaffold: filling undated scenes', () => {
    it('spaces a book with no dates by each pattern, from the start date', () => {
        expect(proposedText(scaffold([null, null, null], 'daily')))
            .toEqual(['2026-01-10 08:00', '2026-01-11 08:00', '2026-01-12 08:00']);
        expect(proposedText(scaffold([null, null, null, null], 'beats2')))
            .toEqual(['2026-01-10 08:00', '2026-01-10 19:00', '2026-01-11 08:00', '2026-01-11 19:00']);
        expect(proposedText(scaffold([null, null, null, null], 'beats3')))
            .toEqual(['2026-01-10 08:00', '2026-01-10 13:00', '2026-01-10 19:00', '2026-01-11 08:00']);
        expect(proposedText(scaffold([null, null, null, null, null], 'beats4')))
            .toEqual(['2026-01-10 08:00', '2026-01-10 13:00', '2026-01-10 19:00', '2026-01-10 23:00', '2026-01-11 08:00']);
        expect(proposedText(scaffold([null, null, null], 'weekly')))
            .toEqual(['2026-01-10 08:00', '2026-01-17 08:00', '2026-01-24 08:00']);
    });

    it('keeps every dated scene and fills only the gaps around them', () => {
        const entries = scaffold([null, '2026-01-12 08:00', null, null, '2026-01-20 08:00']);

        expect(entries.map(entry => entry.source)).toEqual(['pattern', 'authored', 'pattern', 'pattern', 'authored']);
        // The start date is not used once a scene has a date.
        expect(proposedText(entries)).toEqual([
            '2026-01-11 08:00', // one day before the first dated scene
            '2026-01-12 08:00',
            '2026-01-13 08:00',
            '2026-01-14 08:00',
            '2026-01-20 08:00'
        ]);
        expect(entries.map(entry => entry.isChanged)).toEqual([true, false, true, true, false]);
        expect(getChangedCount(createSession(entries))).toBe(3);
    });

    it('has nothing to write for a book where every scene has a date', () => {
        const entries = scaffold(['2026-01-01', '2026-01-02 09:00', '2026-01-05']);
        expect(entries.every(entry => !entry.isChanged && entry.source === 'authored')).toBe(true);
        expect(prepareUpdates(createSession(entries))).toEqual([]);
    });

    it('keeps a When it cannot read, and does not count it as a step of the pattern', () => {
        const entries = scaffold(['2026-01-10 08:00', 'Spring 1811', null, 'Day 3']);
        expect(entries[1].originalWhen).toBeNull();
        expect(entries[1].originalWhenRaw).toBe('Spring 1811');
        expect(entries.map(entry => entry.whenUnreadable)).toEqual([false, true, false, true]);
        expect(entries.map(entry => entry.isChanged)).toEqual([false, false, true, false]);
        expect(entries[1].source).toBe('authored');
        // The undated scene continues from the dated one, as if the unreadable one were not there.
        expect(proposedText(entries)[2]).toBe('2026-01-11 08:00');
        // Apply writes only the undated scene.
        expect(prepareUpdates(createSession(entries)).map(update => update.file.path)).toEqual(['Book/03.md']);
        expect(getNeedsReviewCount(createSession(entries))).toBe(0);
    });

    it('fills a book whose only When values cannot be read from the start date', () => {
        const entries = scaffold(['Spring 1811', null, null]);
        expect(entries.map(entry => entry.isChanged)).toEqual([false, true, true]);
        expect(proposedText(entries).slice(1)).toEqual(['2026-01-10 08:00', '2026-01-11 08:00']);
    });

    it('writes an unreadable When only when the author sets a date for it, and undo leaves it alone again', () => {
        const session = createSession(scaffold(['2026-01-10 08:00', 'Spring 1811']));
        const picked = setSceneTimeBucket(session, 1, 19);
        expect(picked.entries[1].isChanged).toBe(true);
        const [update] = prepareUpdates(picked);
        expect(update.file.path).toBe('Book/02.md');
        // Apply replaces that exact text, and nothing else.
        expect(update.expectedWhenRaw).toBe('Spring 1811');

        const undone = undo(picked);
        expect(undone.entries[1].isChanged).toBe(false);
        expect(prepareUpdates(undone)).toEqual([]);
    });

    it('Ripple passes over an unreadable When', () => {
        const entries = scaffold(['2026-01-10 08:00', '2026-01-11 08:00', 'Spring 1811', '2026-01-12 08:00']);
        const shifted = shiftSceneDays(rippleOn(entries), 0, 2);
        expect(shifted.undoStack[0].rippled.map(change => change.sceneIndex)).toEqual([1, 3]);
        expect(shifted.entries[2].isChanged).toBe(false);
    });

    it('counts whole days from a day-only date without adding a clock time', () => {
        const daily = scaffold([null, '1811-10-10', null, null], 'daily');
        expect(daily.map(entry => entry.proposedDateOnly)).toEqual([true, true, true, true]);
        expect(proposedText(daily)).toEqual(['1811-10-09', '1811-10-10', '1811-10-11', '1811-10-12']);

        expect(proposedText(scaffold(['1811-10-10', null, null], 'weekly')))
            .toEqual(['1811-10-10', '1811-10-17', '1811-10-24']);

        // A pattern that names times of day gives each new scene one.
        const beats = scaffold(['1811-10-10', null, null], 'beats2');
        expect(beats.map(entry => entry.proposedDateOnly)).toEqual([true, false, false]);
        expect(proposedText(beats)).toEqual(['1811-10-10', '1811-10-10 19:00', '1811-10-11 08:00']);
    });

    it('continues a times-of-day pattern from the dated scene’s own time', () => {
        expect(proposedText(scaffold(['2026-01-10 19:00', null, null, null], 'beats2')))
            .toEqual(['2026-01-10 19:00', '2026-01-11 08:00', '2026-01-11 19:00', '2026-01-12 08:00']);
        expect(proposedText(scaffold(['2026-01-10 13:00', null, null, null], 'beats4')))
            .toEqual(['2026-01-10 13:00', '2026-01-10 19:00', '2026-01-10 23:00', '2026-01-11 08:00']);
    });

    it('flags a filled scene that lands after the next dated scene', () => {
        // Three undated scenes, one day each, do not fit before a scene dated two days on.
        const entries = scaffold(['2026-01-01 08:00', null, null, null, '2026-01-03 08:00']);
        const session = createSession(entries);
        expect(flagged(session)).toEqual(['Book/05.md']);
        expect(getNeedsReviewCount(session)).toBe(1);
    });

    it('names each spacing by scenes per day, never by beats', () => {
        expect(Object.values(SCAFFOLD_PATTERNS).map(pattern => pattern.label))
            .toEqual(['Daily', '2 a day', '3 a day', '4 a day', 'Weekly']);
        expect(SCAFFOLD_PATTERNS.beats2.description).toBe('Morning → Evening');
    });

    it('returns nothing for a book with no scenes', () => {
        expect(runPatternSync([], { anchorWhen: ANCHOR, patternPreset: 'daily' })).toEqual([]);
    });
});

describe('scaffold: flashbacks', () => {
    const d = (text: string) => parseWhenField(text) as Date;

    it('finds a scene dated years from the dated scenes around it', () => {
        const deltas = findFlashbacks([d('2085-04-01'), d('2085-04-02'), d('1933-10-04'), null, d('2085-04-03')]);
        expect(deltas.map(delta => delta === null ? null : Math.sign(delta))).toEqual([null, null, -1, null, null]);
        // A flash-forward is later than its neighbors.
        expect(findFlashbacks([d('2085-04-01'), d('2140-01-01'), d('2085-04-03')])[1]).toBeGreaterThan(0);
    });

    it('needs two other dated scenes to compare against', () => {
        expect(findFlashbacks([d('2085-04-01'), d('1933-10-04')])).toEqual([null, null]);
        expect(findFlashbacks([d('2085-04-01'), null, d('1933-10-04'), null])).toEqual([null, null, null, null]);
    });

    it('labels a flashback and does not flag it, or the scene after it, as running backward', () => {
        const entries = scaffold(['2085-04-01 08:00', '2085-04-02 08:00', '1933-10-04', '2085-04-03 08:00', '2085-04-04 08:00']);
        expect(entries.map(entry => entry.isFlashback)).toEqual([false, false, true, false, false]);
        expect(entries[2].flashbackLabel).toMatch(/^\d+ years earlier$/);
        expect(entries.some(entry => entry.needsReview)).toBe(false);
    });

    it('continues new dates from the main story, not from a flashback', () => {
        const entries = scaffold(['2085-04-01 08:00', '2085-04-02 08:00', '1933-10-04', null, null, '2085-04-06 08:00']);
        expect(entries[2].isFlashback).toBe(true);
        // The scenes after the flashback follow April 2, the last scene of the main story.
        expect(proposedText(entries).slice(3, 5)).toEqual(['2085-04-03 08:00', '2085-04-04 08:00']);
        expect(entries.some(entry => entry.needsReview)).toBe(false);
    });
});

describe('scaffold: flags', () => {
    it('reads a date with no time as a day: a scene on the same day is not before it', () => {
        expect(flagged(createSession(scaffold(['2026-01-05 20:00', '2026-01-05'])))).toEqual([]);
        expect(flagged(createSession(scaffold(['2026-01-05', '2026-01-05 08:00'])))).toEqual([]);
        expect(flagged(createSession(scaffold(['2026-01-05', '2026-01-04'])))).toEqual(['Book/02.md']);
        // Two clock times on one day are compared.
        expect(flagged(createSession(scaffold(['2026-01-05 20:00', '2026-01-05 08:00'])))).toEqual(['Book/02.md']);
    });

    it('keeps a flashback and the scene after it unflagged through edits, Ripple and undo', () => {
        const entries = scaffold(['2085-04-01 08:00', '2085-04-02 08:00', '2060-06-01 08:00', '2085-04-03 08:00', '2085-04-04 08:00']);
        expect(entries[2].isFlashback).toBe(true);
        const session = createSession(entries);
        expect(flagged(session)).toEqual([]);

        const edited = shiftSceneDays(session, 4, 1);
        expect(flagged(edited)).toEqual([]);
        expect(flagged(undo(edited))).toEqual([]);
        expect(flagged(shiftSceneDays(rippleOn(entries), 0, 1))).toEqual([]);

        // A real backward step is still caught: scene 5 moved before scene 4.
        expect(flagged(shiftSceneDays(session, 4, -3))).toEqual(['Book/05.md']);
    });
});

describe('scaffold: review edits', () => {
    it('moves one scene by a day or to a time of day, and leaves the rest alone', () => {
        const session = createSession(scaffold([null, null, null]));

        const later = shiftSceneDays(session, 1, 2);
        expect(effectiveText(later)).toEqual(['2026-01-10 08:00', '2026-01-13 08:00', '2026-01-12 08:00']);
        expect(later.entries[1].source).toBe('manual');

        const evening = setSceneTimeBucket(session, 1, 19);
        expect(effectiveText(evening)).toEqual(['2026-01-10 08:00', '2026-01-11 19:00', '2026-01-12 08:00']);

        // An edit that changes nothing is not an edit.
        expect(setSceneTimeBucket(session, 1, 8)).toBe(session);
        expect(shiftSceneDays(session, 9, 1)).toBe(session);
    });

    it('Ripple moves every later scene by the same days, whoever dated it, except flashbacks', () => {
        const entries = scaffold(['2085-04-01 08:00', null, '2085-04-10 08:00', '1933-10-04', null, '2085-04-12 19:30']);
        expect(entries[3].isFlashback).toBe(true);

        const shifted = shiftSceneDays(rippleOn(entries), 1, 5);

        expect(effectiveText(shifted)).toEqual([
            '2085-04-01 08:00', // before the edit: stays
            '2085-04-07 08:00', // the scene the author moved
            '2085-04-15 08:00', // a scene with its own date moves too
            '1933-10-04 12:00', // the flashback stays
            '2085-04-16 08:00',
            '2085-04-17 19:30'  // and keeps its own time of day
        ]);
        // Only the scene the author moved is theirs; the rest were carried.
        expect(shifted.entries.map(entry => entry.source)).toEqual(['authored', 'manual', 'authored', 'authored', 'pattern', 'authored']);
        expect(shifted.entries.map(entry => entry.isChanged)).toEqual([false, true, true, false, true, true]);
        expect(shifted.undoStack[0].rippled.map(change => change.sceneIndex)).toEqual([2, 4, 5]);
    });

    it('Ripple counts whole calendar days, so each later scene keeps its time of day', () => {
        // Scenes on April 1 to 4 at 08:00.
        const entries = runPatternSync(book([null, null, null, null]), { anchorWhen: new Date(2085, 3, 1, 8), patternPreset: 'daily' });

        // Scene 2 moves from April 2 08:00 back to April 1 20:00: twelve hours, one calendar day.
        const shifted = editSceneWhen(rippleOn(entries), 1, new Date(2085, 3, 1, 20), false);

        expect(effectiveText(shifted)).toEqual(['2085-04-01 08:00', '2085-04-01 20:00', '2085-04-02 08:00', '2085-04-03 08:00']);
    });

    it('a day-only date put back from the history stays a day, even on a scene that has a time', () => {
        const session = createSession(scaffold(['1811-11-17 09:00', '1811-11-19 20:00']));
        // The history menu reads "1811-11-18" as noon and says it has no time.
        const restored = editSceneWhen(session, 1, parseWhenField('1811-11-18') as Date, true);
        const [update] = prepareUpdates(restored);
        expect(formatUpdateWhen(update)).toBe('1811-11-18');

        // Undo gives the scene its time back; redo the day again.
        expect(prepareUpdates(undo(restored))).toEqual([]);
        expect(formatUpdateWhen(prepareUpdates(redo(undo(restored)))[0])).toBe('1811-11-18');
        // Picking a time of day afterwards gives it that time.
        expect(formatUpdateWhen(prepareUpdates(setSceneTimeBucket(restored, 1, 19))[0])).toBe('1811-11-18 19:00');
    });

    it('Ripple moves nothing when a scene changes time within one day', () => {
        const session = rippleOn(scaffold([null, null, null]));
        const shifted = setSceneTimeBucket(session, 1, 23);

        expect(shifted.entries[1].editedWhen?.getHours()).toBe(23);
        expect(shifted.entries[2].editedWhen).toBeNull();
        expect(shifted.undoStack[0].rippled).toEqual([]);
    });

    it('with Ripple off, only the edited scene moves', () => {
        const shifted = shiftSceneDays(createSession(scaffold(['2085-04-01 08:00', '2085-04-02 08:00', '2085-04-03 08:00'])), 0, 1);
        expect(shifted.entries.map(entry => entry.isChanged)).toEqual([true, false, false]);
    });

    it('undo puts back the edit and everything Ripple moved with it; redo repeats both', () => {
        const entries = scaffold(['2085-04-01 08:00', null, '2085-04-10 08:00']);
        const before = effectiveText(createSession(entries));
        const shifted = shiftSceneDays(rippleOn(entries), 0, 3);
        const after = effectiveText(shifted);
        expect(canUndo(shifted)).toBe(true);
        expect(canRedo(shifted)).toBe(false);

        const undone = undo(shifted);
        expect(effectiveText(undone)).toEqual(before);
        // A scene's own date that was moved and put back is its own again.
        expect(undone.entries.map(entry => entry.source)).toEqual(['authored', 'pattern', 'authored']);
        expect(undone.entries.map(entry => entry.isChanged)).toEqual([false, true, false]);
        expect(canUndo(undone)).toBe(false);

        const redone = redo(undone);
        expect(effectiveText(redone)).toEqual(after);
        expect(redone.entries[0].source).toBe('manual');
        expect(undo(undone)).toBe(undone);
        expect(redo(redone)).toBe(redone);
    });

    it('a new edit after an undo clears redo', () => {
        const session = createSession(scaffold([null, null]));
        const undone = undo(shiftSceneDays(session, 0, 1));
        expect(canRedo(undone)).toBe(true);
        expect(canRedo(shiftSceneDays(undone, 1, 1))).toBe(false);
    });
});

describe('scaffold: Apply', () => {
    it('writes only the scenes that change, and only their When', async () => {
        const app = createInMemoryApp({
            'Book/01 Scene.md': '---\nClass: Scene\n---\nScene one',
            'Book/02 Scene.md': '---\nClass: Scene\nWhen: 2026-01-02 08:00\n---\nScene two',
            'Book/03 Scene.md': '---\nClass: Scene\nWhen: ???\n---\nScene three'
        });
        const entries = runPatternSync([
            loadedScene(app, 'Book/01 Scene.md', null, 0),
            loadedScene(app, 'Book/02 Scene.md', '2026-01-02 08:00', 1),
            loadedScene(app, 'Book/03 Scene.md', '???', 2)
        ], { anchorWhen: ANCHOR, patternPreset: 'daily' });

        const result = await writeFrontmatterUpdates(app as never, prepareUpdates(createSession(entries)));

        expect(result).toMatchObject({ success: 1, failed: 0, conflicts: [] });
        const scene1 = await readFile(app, 'Book/01 Scene.md');
        expect(scene1).toContain('When: 2026-01-01 08:00');
        expect(scene1).not.toContain('WhenSource');
        expect(await readFile(app, 'Book/02 Scene.md')).toBe('---\nClass: Scene\nWhen: 2026-01-02 08:00\n---\nScene two');
        // A When it cannot read is the author's text: left as written.
        expect(await readFile(app, 'Book/03 Scene.md')).toBe('---\nClass: Scene\nWhen: ???\n---\nScene three');
    });

    it('replaces an unreadable When only after the author sets a date for it', async () => {
        const app = createInMemoryApp({
            'Book/01 Scene.md': '---\nClass: Scene\nWhen: 2026-01-01 08:00\n---\nOne.',
            'Book/02 Scene.md': '---\nClass: Scene\nWhen: Spring 1811\n---\nTwo.'
        });
        const entries = runPatternSync([
            loadedScene(app, 'Book/01 Scene.md', '2026-01-01 08:00', 0),
            loadedScene(app, 'Book/02 Scene.md', 'Spring 1811', 1)
        ], { anchorWhen: ANCHOR, patternPreset: 'daily' });

        const picked = shiftSceneDays(createSession(entries), 1, 1);
        const result = await writeFrontmatterUpdates(app as never, prepareUpdates(picked));

        expect(result).toMatchObject({ success: 1, failed: 0, conflicts: [] });
        expect(await readFile(app, 'Book/02 Scene.md')).toContain('When: 2026-01-02 08:00');
    });

    it('leaves a When written as a YAML number alone and checks it before writing', async () => {
        const app = createInMemoryApp({
            'Book/01 Scene.md': '---\nClass: Scene\nWhen: 1811\n---\nOne.'
        });
        const file = app.vault.getAbstractFileByPath('Book/01 Scene.md') as TFile;
        // What the dialog reads for this scene: the number as text.
        expect(toRawWhenValue(1811)).toBe('1811');

        const update = { file, when: new Date(2026, 0, 1, 8), dateOnly: false, whenSource: 'manual' as const, expectedWhenRaw: null };
        const result = await writeFrontmatterUpdates(app as never, [update]);
        // Expected no When, found 1811: the note is left as it is.
        expect(result.conflicts).toEqual([file]);
        expect(await readFile(app, 'Book/01 Scene.md')).toContain('When: 1811');
    });

    it('writes a day for a scene filled from a day-only date', async () => {
        const app = createInMemoryApp({
            'Book/01 Scene.md': '---\nClass: Scene\nWhen: 1811-10-10\n---\nOne.',
            'Book/02 Scene.md': '---\nClass: Scene\n---\nTwo.'
        });
        const entries = runPatternSync([
            loadedScene(app, 'Book/01 Scene.md', '1811-10-10', 0),
            loadedScene(app, 'Book/02 Scene.md', null, 1)
        ], { anchorWhen: ANCHOR, patternPreset: 'daily' });

        await writeFrontmatterUpdates(app as never, prepareUpdates(createSession(entries)));

        expect(await readFile(app, 'Book/02 Scene.md')).toContain('When: 1811-10-11\n');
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
        ], { anchorWhen: ANCHOR, patternPreset: 'daily' });

        let session = createSession(entries);
        session = shiftSceneDays(session, 0, 1);        // day only: stays a day
        session = setSceneTimeBucket(session, 1, 19);   // the author chose a time
        session = shiftSceneDays(session, 2, 1);        // already had a time: keeps it

        await writeFrontmatterUpdates(app as never, prepareUpdates(session));

        expect(await readFile(app, 'Book/01 Scene.md')).toContain('When: 1811-10-11\n');
        expect(await readFile(app, 'Book/02 Scene.md')).toContain('When: 1811-10-12 19:00');
        expect(await readFile(app, 'Book/03 Scene.md')).toContain('When: 1811-10-15 09:30');
    });

    it('leaves a note alone when its date was edited while the dialog was open', async () => {
        const app = createInMemoryApp({
            'Book/01 Scene.md': '---\nClass: Scene\nWhen: 2085-04-01 08:00\n---\nOne.',
            'Book/02 Scene.md': '---\nClass: Scene\n---\nTwo.'
        });
        const entries = runPatternSync([
            loadedScene(app, 'Book/01 Scene.md', '2085-04-01 08:00', 0),
            loadedScene(app, 'Book/02 Scene.md', null, 1)
        ], { anchorWhen: ANCHOR, patternPreset: 'daily' });
        const session = shiftSceneDays(createSession(entries), 0, 1);

        // While the dialog is open, the author types new dates into both notes.
        const edited1 = '---\nClass: Scene\nWhen: 2085-06-15 20:00\n---\nOne.';
        const edited2 = '---\nClass: Scene\nWhen: 2085-06-16\n---\nTwo.';
        await app.vault.modify(app.vault.getAbstractFileByPath('Book/01 Scene.md') as TFile, edited1);
        await app.vault.modify(app.vault.getAbstractFileByPath('Book/02 Scene.md') as TFile, edited2);

        const written = await writeFrontmatterUpdates(app as never, prepareUpdates(session));

        expect(written.success).toBe(0);
        expect(written.failed).toBe(0);
        expect(written.conflicts.map(file => file.path)).toEqual(['Book/01 Scene.md', 'Book/02 Scene.md']);
        expect(await readFile(app, 'Book/01 Scene.md')).toBe(edited1);
        expect(await readFile(app, 'Book/02 Scene.md')).toBe(edited2);
        // Nothing was written, so nothing is logged.
        expect(await readWhenChangeLog(app as never)).toEqual([]);
    });

    it('records each written date in the change log, with where it came from', async () => {
        const app = createInMemoryApp({
            'Book/01 Scene.md': '---\nClass: Scene\nWhen: 2085-04-01 08:00\n---\nOne.',
            'Book/02 Scene.md': '---\nClass: Scene\n---\nTwo.',
            'Book/03 Scene.md': '---\nClass: Scene\nWhen: 2085-04-05 08:00\n---\nThree.'
        });
        const entries = runPatternSync([
            loadedScene(app, 'Book/01 Scene.md', '2085-04-01 08:00', 0),
            loadedScene(app, 'Book/02 Scene.md', null, 1),
            loadedScene(app, 'Book/03 Scene.md', '2085-04-05 08:00', 2)
        ], { anchorWhen: ANCHOR, patternPreset: 'daily' });

        await writeFrontmatterUpdates(app as never, prepareUpdates(shiftSceneDays(rippleOn(entries), 0, 2)));

        const log = await readWhenChangeLog(app as never);
        expect(log.map(record => [record.path, record.prev, record.next, record.source, record.tool])).toEqual([
            ['Book/01 Scene.md', '2085-04-01 08:00', '2085-04-03 08:00', 'manual', 'scaffold'],
            ['Book/02 Scene.md', null, '2085-04-04 08:00', 'pattern', 'scaffold'],
            // Ripple moved this scene's own date because the author asked it to.
            ['Book/03 Scene.md', '2085-04-05 08:00', '2085-04-07 08:00', 'manual', 'scaffold']
        ]);
    });
});

describe('snapshot and restore', () => {
    it('saves the dates Apply replaces and puts them back', async () => {
        const app = createInMemoryApp({
            'Book/01 Scene.md': '---\nClass: Scene\nWhen: 2085-04-01 08:00\n---\nScene one',
            'Book/02 Scene.md': '---\nClass: Scene\n---\nScene two (no When)',
            'Book/03 Scene.md': '---\nClass: Scene\nWhen: 2085-04-09 08:00\n---\nScene three'
        });

        // Nothing here hands the snapshot the earlier values; it reads them from the files.
        const entries = runPatternSync([
            loadedScene(app, 'Book/01 Scene.md', '2085-04-01 08:00', 0),
            loadedScene(app, 'Book/02 Scene.md', null, 1),
            loadedScene(app, 'Book/03 Scene.md', '2085-04-09 08:00', 2)
        ], { anchorWhen: ANCHOR, patternPreset: 'daily' });

        const { snapshot, written } = await applySession(app, shiftSceneDays(createSession(entries), 0, -1));
        expect(snapshot.schema).toBe(4);
        // The scene that does not change is not in the snapshot.
        expect(snapshot.entries.map(entry => [entry.path, entry.previousWhenRaw, entry.appliedWhen])).toEqual([
            ['Book/01 Scene.md', '2085-04-01 08:00', '2085-03-31 08:00'],
            ['Book/02 Scene.md', null, '2085-04-02 08:00']
        ]);
        expect(written.success).toBe(2);
        expect(await readFile(app, 'Book/01 Scene.md')).toContain('When: 2085-03-31 08:00');

        const meta = await getLatestTimelineSnapshot(app as never);
        expect(meta).not.toBeNull();
        expect(meta!.file.path.startsWith(`${TIMELINE_SNAPSHOT_FOLDER}/`)).toBe(true);
        const result = await restoreTimelineSnapshot(app as never, meta!, await readWhenChangeLog(app as never));
        expect(result.failed).toBe(0);
        expect(result.restored).toBe(2);

        expect(await readFile(app, 'Book/01 Scene.md')).toContain('When: 2085-04-01 08:00');
        // The scene that had no date has none again.
        expect(await readFile(app, 'Book/02 Scene.md')).not.toContain('When:');

        // The change log holds the Apply, and reads back per scene.
        const history = await readWhenHistory(app as never, 'Book/01 Scene.md');
        expect(history.length).toBe(1);
        expect(history[0]).toMatchObject({ prev: '2085-04-01 08:00', next: '2085-03-31 08:00', tool: 'scaffold' });
    });

    it('restores a quoted date and a value that could not be read', async () => {
        const app = createInMemoryApp({
            'Book/01 Dinner.md': '---\nClass: Scene\nWhen: "1812-03-30"\n---\nDinner.',
            'Book/02 Return.md': '---\nClass: Scene\nWhen: sometime in November\n---\nReturn.'
        });
        const entries = runPatternSync([
            loadedScene(app, 'Book/01 Dinner.md', '1812-03-30', 0),
            loadedScene(app, 'Book/02 Return.md', 'sometime in November', 1)
        ], { anchorWhen: ANCHOR, patternPreset: 'daily' });

        // The author moves the dinner a day, and sets a date for the return in place of its text.
        const { snapshot } = await applySession(app, setSceneTimeBucket(shiftSceneDays(createSession(entries), 0, 1), 1, 19));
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

    it('excludes unrelated, late and ambiguous writes from legacy recovery', async () => {
        const paths = ['Book/Wrong tool.md', 'Book/Late.md', 'Book/Ambiguous.md', 'Book/Next batch.md'];
        const original = '---\nClass: Scene\nWhen: 1812-04-05\n---\nScene.';
        const app = createInMemoryApp(Object.fromEntries(paths.map(path => [path, original])));
        const record = (path: string, ts: string, tool: 'chronologue' | 'scaffold' = 'scaffold') => ({
            v: 1 as const, ts, path, title: path, prev: '1812-03-30', next: '1812-04-05', source: 'manual', tool
        });
        const snapshot: SnapshotMeta['snapshot'] = {
            schema: 2, tool: 'scaffold', createdAt: '2026-11-28T17:00:00.000Z', displayLabel: 'Older Apply',
            entries: paths.map(path => ({ path, title: path, previousWhenRaw: null }))
        };
        await saveTimelineSnapshot(app as never, {
            ...snapshot, schema: 4, createdAt: '2026-11-28T17:00:02.000Z', entries: []
        });
        const result = await restoreTimelineSnapshot(app as never, { file: makeFile('legacy.json'), snapshot }, [
            record(paths[0], '2026-11-28T17:00:00.100Z', 'chronologue'),
            record(paths[1], '2026-11-29T17:00:00.000Z'),
            record(paths[2], '2026-11-28T17:00:00.100Z'),
            record(paths[2], '2026-11-28T17:00:00.200Z'),
            record(paths[3], '2026-11-28T17:00:02.100Z')
        ]);
        expect(result.restored).toBe(0);
        expect(result.unverifiedPaths).toEqual(paths);
        for (const path of paths) expect(await readFile(app, path)).toBe(original);
    });

    it('repairs a schema-3 missing value only when the log confirms that Apply', async () => {
        const path = 'Book/Dinner.md';
        const applied = '---\nClass: Scene\nWhen: 1812-04-05\n---\nDinner.';
        const app = createInMemoryApp({ [path]: applied });
        const meta: SnapshotMeta = {
            file: makeFile('legacy.json'),
            snapshot: {
                schema: 3, tool: 'scaffold', createdAt: '2026-11-28T17:00:00.000Z', displayLabel: 'Older Apply',
                entries: [{ path, title: 'Dinner', previousWhenRaw: null, appliedWhen: '1812-04-05' }]
            }
        };
        const unverified = await restoreTimelineSnapshot(app as never, meta, []);
        expect(unverified.unverifiedPaths).toEqual([path]);
        expect(await readFile(app, path)).toBe(applied);
        const recovered = await restoreTimelineSnapshot(app as never, meta, [{
            v: 1, ts: '2026-11-28T17:00:00.100Z', path, title: 'Dinner', prev: '1812-03-30', next: '1812-04-05',
            source: 'manual', tool: 'scaffold'
        }]);
        expect(recovered.restored).toBe(1);
        expect(await readFile(app, path)).toBe(applied.replace('1812-04-05', '1812-03-30'));
    });

    it('captures and restores When with a spaced colon and leaves a nested When alone', async () => {
        const path = 'Book/Dinner.md';
        const original = '---\r\n  Notes:\r\n    When: 1812-01-01\r\n  When : "1812-03-30"\r\n---\r\nDinner.\r\n';
        const app = createInMemoryApp({ [path]: original });
        const file = app.vault.getAbstractFileByPath(path) as TFile;
        const snapshot = await buildSnapshotFromFiles(app as never, [{ file, appliedWhen: '1812-04-05' }], 'scaffold');
        expect(snapshot.entries[0].previousWhenRaw).toBe('"1812-03-30"');
        await app.vault.modify(file, original.replace('"1812-03-30"', '1812-04-05'));
        const result = await restoreTimelineSnapshot(app as never, { file: makeFile('snapshot.json'), snapshot }, []);
        expect(result.restored).toBe(1);
        expect(await readFile(app, path)).toBe(original);
    });

    it('saves and restores the date when the author maps Date to When', async () => {
        const path = 'Book/Ball.md';
        const original = '---\nClass: Scene\nDate: 1812-03-30\nAct: 1\n---\nBall.\n';
        const app = createInMemoryApp({ [path]: original });
        const file = app.vault.getAbstractFileByPath(path) as TFile;
        const mappings = { Date: 'When' };

        const snapshot = await buildSnapshotFromFiles(app as never, [{ file, appliedWhen: '1812-04-05' }], 'scaffold', undefined, mappings);
        expect(snapshot.entries[0].previousWhenRaw).toBe('1812-03-30');
        // Apply writes the new date under the author's own name for When.
        await app.vault.modify(file, original.replace('Date: 1812-03-30', 'Date: 1812-04-05'));

        const result = await restoreTimelineSnapshot(app as never, { file: makeFile('snapshot.json'), snapshot }, [], mappings);
        expect(result.restored).toBe(1);
        expect(await readFile(app, path)).toBe(original);
    });

    it('leaves a scene alone when its date was changed after Apply', async () => {
        const app = createInMemoryApp({
            'Book/01 Scene.md': '---\nClass: Scene\nWhen: 2085-04-01 08:00\n---\nOne.',
            'Book/02 Scene.md': '---\nClass: Scene\nWhen: 2085-04-02 08:00\n---\nTwo.'
        });
        const entries = runPatternSync([
            loadedScene(app, 'Book/01 Scene.md', '2085-04-01 08:00', 0),
            loadedScene(app, 'Book/02 Scene.md', '2085-04-02 08:00', 1)
        ], { anchorWhen: ANCHOR, patternPreset: 'daily' });
        // Ripple moves both scenes five days on.
        await applySession(app, shiftSceneDays(rippleOn(entries), 0, 5));
        expect(await readFile(app, 'Book/02 Scene.md')).toContain('When: 2085-04-07 08:00');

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

    it('does not count a scene without frontmatter as restored', async () => {
        const app = createInMemoryApp({
            'Book/01 Scene.md': '---\nWhen: 2026-01-01 08:00\nClass: Scene\n---\nBody.',
            'Book/02 No Frontmatter.md': 'Body only — no YAML block at all.',
            'Book/03 Missing.md': '---\nWhen: 2026-01-03 08:00\n---\nBody.'
        });

        // The snapshot names three scenes: one can be written back, one has
        // no frontmatter, one is gone from the vault.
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
                schema: 4,
                createdAt: '2026-07-27T12:00:00.000Z',
                displayLabel: 'Jul 27, 12:00 PM',
                tool: 'scaffold',
                entries: [
                    { path: 'Book/01 Scene.md', title: '01', previousWhenRaw: null, appliedWhen: '2026-01-01 08:00' }
                ]
            }
        };

        const result = await restoreTimelineSnapshot(app as never, meta, []);
        expect(result.restored).toBe(1);
        expect(result.noFrontmatterPaths).toEqual([]);
    });
});
