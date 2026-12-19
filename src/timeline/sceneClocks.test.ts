/*
 * The Timeline audit and the scaffold read each scene's When on its own clock.
 * Devin Newby's Minneapolis and Rome book (Community request 8deeb920): home
 * America/Chicago; 3:00 PM in Minneapolis, 10:15 PM in Rome, 3:30 PM in
 * Minneapolis is in order, because 10:15 PM in Rome is 3:15 PM in Minneapolis.
 *
 * Each test goes through the loaders the audit and the scaffold use
 * (`buildTimelineAuditSceneInputs`, `loadScopedSceneNotes`) and calls that
 * existed before time zones, so it runs, and fails, on the code from before.
 */
import { describe, expect, it, vi } from 'vitest';
import { TFile } from 'obsidian';
import type RadialTimelinePlugin from '../main';
import { createInMemoryApp } from '../../tests/helpers/inMemoryObsidian';
import { DEFAULT_SETTINGS } from '../settings/defaults';
import { buildTimelineAuditAiPrompt, buildTimelineAuditSceneInputs, runTimelineAuditFromInputs } from '../timelineAudit/AuditPipeline';
import { buildSharedSceneNoteFileMap, loadScopedSceneNotes, mapSharedSceneNotesToTimelineItems } from './sharedSceneNotes';
import { runPatternSync } from '../timelineRepair/patternSync';
import { createSession, setSceneTimeBucket, shiftSceneDays, toggleRippleMode } from '../timelineRepair/sessionDiff';
import { formatUpdateWhen, prepareUpdates, writeFrontmatterUpdates } from '../timelineRepair/frontmatterWriter';
import { TIME_BUCKET_HOURS, type PatternPresetId } from '../timelineRepair/types';
import type { PlanetaryProfile } from '../types';
import { createMarsPlanetaryProfile } from '../utils/planetaryMars';
import { parseWorldWhen, worldClockMoment, worldWhenTextAt } from '../utils/worldClock';
import { momentToWallClock } from '../utils/timeZones';

// The audit's AI client is never called here (runAiInference: false); mocked as the audit's own tests do.
vi.mock('../ai/runtime/aiClient', () => ({ getAIClient: vi.fn() }));

const PLACES = {
    'Places/Minneapolis.md': '---\nClass: Place\nTime zone: America/Chicago\n---\n',
    'Places/Rome.md': '---\nClass: Place\nTime zone: Europe/Rome\n---\n',
    'Places/Tharsis Gate.md': '---\nClass: Place\nTime zone: Mars / Tharsis Gate\n---\n',
};

/** A scene note in `Book/`. */
function scene(fields: string): string {
    return `---\nClass: Scene\nAct: 1\nSubplot: Main Plot\n${fields}\n---\nText.`;
}

/** Devin's book: home America/Chicago, the scenes as given, and the Minneapolis and Rome Place notes. */
function book(scenes: Record<string, string>, homeTimeZone: string | undefined, planetaryProfiles: PlanetaryProfile[] = []) {
    const app = createInMemoryApp({ ...PLACES, ...scenes });
    const metadataCache = app.metadataCache as typeof app.metadataCache & { getFirstLinkpathDest: (link: string) => TFile | null };
    metadataCache.getFirstLinkpathDest = (link: string) => app.vault.getMarkdownFiles().find(file => file.basename === link) ?? null;
    const plugin = {
        app,
        settings: {
            ...DEFAULT_SETTINGS,
            sourcePath: 'Book',
            books: [{ id: 'book', title: 'Book', sourceFolder: 'Book', ...(homeTimeZone ? { homeTimeZone } : {}) }],
            activeBookId: 'book',
            planetaryProfiles,
        },
    } as unknown as RadialTimelinePlugin; // SAFE: the loaders use only the app's vault, metadata cache and the settings
    return { app, plugin };
}

async function audit(scenes: Record<string, string>, homeTimeZone = 'America/Chicago', planetaryProfiles: PlanetaryProfile[] = []) {
    const { plugin, app } = book(scenes, homeTimeZone, planetaryProfiles);
    const inputs = await buildTimelineAuditSceneInputs(plugin, app.vault as never);
    return runTimelineAuditFromInputs(inputs, { runAiInference: false });
}

function outOfOrder(result: Awaited<ReturnType<typeof audit>>): string[] {
    return result.findings.filter(finding => finding.issues.some(issue => issue.type === 'out_of_order')).map(finding => finding.title);
}

/** Run the scaffold the way its window does, and return each changed scene's When as Apply writes it. */
async function scaffold(scenes: Record<string, string>, homeTimeZone?: string, pattern: PatternPresetId = 'daily', planetaryProfiles: PlanetaryProfile[] = []) {
    const { plugin, app } = book(scenes, homeTimeZone, planetaryProfiles);
    const notes = await loadScopedSceneNotes(plugin, app.vault as never);
    const files = buildSharedSceneNoteFileMap(notes);
    const inputs = mapSharedSceneNotesToTimelineItems(notes).map((item, manuscriptIndex) => ({ scene: item, file: files.get(item.path!)!, manuscriptIndex }));
    const session = createSession(runPatternSync(inputs, { anchorWhen: new Date(2025, 11, 1, 8, 0), patternPreset: pattern }), plugin.settings.planetaryProfiles);
    return { app, session };
}

function writtenWhens(session: ReturnType<typeof createSession>): Record<string, string> {
    return Object.fromEntries(prepareUpdates(session).map(update => [update.file.basename, formatUpdateWhen(update)]));
}

describe('Timeline audit: order by the real moment', () => {
    it('does not call Devin\'s 3:30 PM Minneapolis scene out of order after 10:15 PM in Rome', async () => {
        const result = await audit({
            'Book/13 Lake Call.md': scene('When: 2025-12-09 15:00\nPlace: "[[Minneapolis]]"'),
            'Book/14 The Villa.md': scene('When: 2025-12-09 22:15\nPlace: "[[Rome]]"'),
            'Book/15 The Call Back.md': scene('When: 2025-12-09 15:30\nPlace: "[[Minneapolis]]"'),
        });
        expect(outOfOrder(result)).toEqual([]);
    });

    it('reads a scene\'s own Time zone as well as its Place note', async () => {
        const result = await audit({
            'Book/1 The Villa.md': scene('When: 2026-06-10 22:15\nTime zone: Europe/Rome'),
            'Book/2 Home.md': scene('When: 2026-06-10 16:00'),
        });
        expect(outOfOrder(result)).toEqual([]);
    });

    it('calls a Rome scene out of order when it happens before the Minneapolis scene ahead of it, and names both places', async () => {
        const result = await audit({
            'Book/13 Lake Call.md': scene('When: 2025-12-09 15:30\nPlace: "[[Minneapolis]]"'),
            'Book/14 The Villa.md': scene('When: 2025-12-09 22:15\nPlace: "[[Rome]]"'),
        });
        expect(outOfOrder(result)).toEqual(['14 The Villa']);
        const summary = result.findings[1].issues[0].summary;
        expect(summary).toContain('2025-12-09 22:15 in Rome');
        expect(summary).toContain('2025-12-09 15:30 in Minneapolis');
    });

    it('reads a day with no time as the whole day where the scene is', async () => {
        // All of December 9 in Rome was over by 5:00 PM in Minneapolis.
        const before = await audit({
            'Book/1 Evening Call.md': scene('When: 2025-12-09 20:00\nPlace: "[[Minneapolis]]"'),
            'Book/2 Rome Day.md': scene('When: 2025-12-09\nPlace: "[[Rome]]"'),
        });
        expect(outOfOrder(before)).toEqual(['2 Rome Day']);
        // 9:00 AM in Minneapolis is 4:00 PM in Rome, during December 9 there.
        const during = await audit({
            'Book/1 Morning Call.md': scene('When: 2025-12-09 09:00\nPlace: "[[Minneapolis]]"'),
            'Book/2 Rome Day.md': scene('When: 2025-12-09\nPlace: "[[Rome]]"'),
        });
        expect(outOfOrder(during)).toEqual([]);
    });

    it('keeps a date in the text on the scene\'s own clock', async () => {
        const result = await audit({
            'Book/14 The Villa.md': scene('When: 2025-12-09 22:15\nPlace: "[[Rome]]"\nSummary: The letter is dated December 12, 2025.'),
        });
        const villa = result.findings[0];
        expect(villa.issues.map(issue => issue.type)).toEqual(['date_in_text']);
        expect([villa.suggestedWhen!.getDate(), villa.suggestedWhen!.getHours(), villa.suggestedWhen!.getMinutes()]).toEqual([12, 22, 15]);
    });
});

describe('Timeline scaffold: each When written on its scene\'s own clock', () => {
    it('writes the Rome time into an undated Rome scene the day after a Minneapolis scene', async () => {
        const { session } = await scaffold({
            'Book/13 Lake Call.md': scene('When: 2025-12-09 15:00\nPlace: "[[Minneapolis]]"'),
            'Book/14 The Villa.md': scene('Place: "[[Rome]]"'),
        }, 'America/Chicago');
        // A day after 3:00 PM in Minneapolis is 10:00 PM on December 10 in Rome.
        expect(writtenWhens(session)).toEqual({ '14 The Villa': '2025-12-10 22:00' });
    });

    it('steps from a Rome neighbour\'s real moment, not its written clock', async () => {
        const { session } = await scaffold({
            'Book/14 The Villa.md': scene('When: 2025-12-09 22:15\nPlace: "[[Rome]]"'),
            'Book/15 The Call Back.md': scene('Place: "[[Minneapolis]]"'),
        }, 'America/Chicago');
        // 10:15 PM in Rome is 3:15 PM in Minneapolis; a day later is 3:15 PM on December 10.
        expect(writtenWhens(session)).toEqual({ '15 The Call Back': '2025-12-10 15:15' });
    });

    it('sets Morning in Rome for a Rome scene, and Apply writes it into the note', async () => {
        const { app, session } = await scaffold({
            'Book/13 Lake Call.md': scene('When: 2025-12-09 15:00\nPlace: "[[Minneapolis]]"'),
            'Book/14 The Villa.md': scene('Place: "[[Rome]]"'),
        }, 'America/Chicago');
        const morning = setSceneTimeBucket(session, 1, TIME_BUCKET_HOURS.morning);
        expect(writtenWhens(morning)).toEqual({ '14 The Villa': '2025-12-10 08:00' });

        const result = await writeFrontmatterUpdates(app as never, prepareUpdates(morning));
        expect(result.success).toBe(1);
        const villa = app.vault.getAbstractFileByPath('Book/14 The Villa.md') as TFile;
        expect(await app.vault.read(villa)).toContain('When: 2025-12-10 08:00');
    });

    it('with Ripple on, Morning on a Rome scene moves nothing else when its Rome date stays the same', async () => {
        // 12:30 AM on December 9 in Rome is 5:30 PM on December 8 in Chicago. Morning (8:00 AM in Rome)
        // is 1:00 AM on December 9 in Chicago: a new day there, but the same day in Rome.
        const { session } = await scaffold({
            'Book/14 The Villa.md': scene('When: 2025-12-09 00:30\nPlace: "[[Rome]]"'),
            'Book/15 The Call Back.md': scene('When: 2025-12-09 15:00\nPlace: "[[Minneapolis]]"'),
        }, 'America/Chicago');
        const morning = setSceneTimeBucket(toggleRippleMode(session), 0, TIME_BUCKET_HOURS.morning);
        expect(writtenWhens(morning)).toEqual({ '14 The Villa': '2025-12-09 08:00' });
    });

    it('never gives a date to a scene whose clock it can\'t read: a world not in Planetary time, or a zone name that names no zone', async () => {
        const { session } = await scaffold({
            'Book/13 Lake Call.md': scene('When: 2025-12-09 15:00\nPlace: "[[Minneapolis]]"'),
            'Book/18 Morning Edition.md': scene('Place: "[[Tharsis Gate]]"'),
            'Book/19 Wire.md': scene('Time zone: CST'),
            'Book/20 Postcard.md': scene('Place: "[[Rome]]"'),
        }, 'America/Chicago');
        expect(writtenWhens(session)).toEqual({ '20 Postcard': '2025-12-10 22:00' });
        expect(session.entries.find(entry => entry.scene.title === '18 Morning Edition')!.scene.timeZoneProblem).toMatchObject({ problem: 'unknown-world', world: 'Mars' });
    });

    it('dates a scene on Mars like any other once Mars and its zone are in Planetary time, as an Earth date on the home clock', async () => {
        const mars: PlanetaryProfile = { ...createMarsPlanetaryProfile(), zones: [{ name: 'Tharsis Gate', offsetMinutes: -30 }] };
        const { session } = await scaffold({
            'Book/13 Lake Call.md': scene('When: 2025-12-09 15:00\nPlace: "[[Minneapolis]]"'),
            'Book/18 Morning Edition.md': scene('Place: "[[Tharsis Gate]]"'),
        }, 'America/Chicago', 'daily', [mars]);
        expect(writtenWhens(session)).toEqual({ '18 Morning Edition': '2025-12-10 15:00' });
    });

    it('writes a book with no Home time zone and no zones as before: every When as written', async () => {
        const { session } = await scaffold({
            'Book/1 Opening.md': scene('When: 2025-12-09 15:00'),
            'Book/2 Next.md': scene(''),
        }, undefined);
        expect(writtenWhens(session)).toEqual({ '2 Next': '2025-12-10 15:00' });
    });

});

describe('a When written on the Mars calendar, in the scaffold and the audit', () => {
    const mars: PlanetaryProfile = { ...createMarsPlanetaryProfile(), zones: [{ name: 'Tharsis Gate', offsetMinutes: -30 }] };
    const tharsis = { worldId: mars.id, world: 'Mars', zone: 'Tharsis Gate', offsetMinutes: -30 };
    const scenes = {
        'Book/1 Opening.md': scene('When: 2025-12-08 07:30\nPlace: "[[Minneapolis]]"'),
        'Book/2 Morning Edition.md': scene('When: Sol Year 30, Aries 26, 16:00\nPlace: "[[Tharsis Gate]]"'),
    };

    it('Ripple moves it two sols for two Earth days, keeps its Mars time, and writes it back on the Mars calendar', async () => {
        const { session } = await scaffold(scenes, 'America/Chicago', 'daily', [mars]);
        const moved = shiftSceneDays(toggleRippleMode(session), 0, 2);
        expect(writtenWhens(moved)).toEqual({
            '1 Opening': '2025-12-10 07:30',
            '2 Morning Edition': 'Sol Year 30, Mesha 1, 16:00',
        });
        // Without the Mars calendar to write on, Apply writes nothing rather than an Earth date.
        expect(() => prepareUpdates({ ...moved, worlds: undefined })).toThrow();
    });

    it('a day on a Mars row is a sol, and Ripple carries it to the Earth scenes after it as an Earth day', async () => {
        const { session } = await scaffold({
            ...scenes,
            'Book/3 Night Train.md': scene('When: 2025-12-10 18:00\nPlace: "[[Rome]]"'),
            'Book/4 Sol Two.md': scene('When: Sol Year 30, Mesha 1, 07:45\nTime zone: Mars / Tharsis Gate'),
        }, 'America/Chicago', 'daily', [mars]);
        const moved = shiftSceneDays(toggleRippleMode(session), 1, 1);
        expect(writtenWhens(moved)).toEqual({
            '2 Morning Edition': 'Sol Year 30, Aries 27, 16:00',
            '3 Night Train': '2025-12-11 18:00',
            '4 Sol Two': 'Sol Year 30, Mesha 2, 07:45',
        });
        // Back a sol puts every scene where it was: no drift.
        expect(writtenWhens(shiftSceneDays(moved, 1, -1))).toEqual({});
    });

    it('moves a Mars date with no time one sol, on a sol that is not a whole number of seconds', async () => {
        const oddSol: PlanetaryProfile = { ...mars, hoursPerDay: 24.6597 };
        const { session } = await scaffold({
            'Book/1 Sol Day.md': scene('When: Sol Year 30, Aries 26\nTime zone: Mars / Tharsis Gate'),
        }, 'America/Chicago', 'daily', [oddSol]);
        expect(writtenWhens(shiftSceneDays(session, 0, 1))).toEqual({ '1 Sol Day': 'Sol Year 30, Aries 27' });
    });

    it('the audit reads it as a date and never offers an Earth date to replace it', async () => {
        const { plugin, app } = book(scenes, 'America/Chicago', [mars]);
        const inputs = await buildTimelineAuditSceneInputs(plugin, app.vault as never);
        const result = await runTimelineAuditFromInputs(inputs, { runAiInference: false });
        const finding = result.findings.find(f => f.title === '2 Morning Edition')!;
        expect(finding.whenParseIssue).toBeNull();
        expect(finding.issues.map(issue => issue.type)).not.toContain('invalid_when');
        expect(finding.worldCalendar).toBe(true);
        expect(finding.suggestedWhen).toBeNull();
    });

    // A Mars scene dated before the Earth scene ahead of it, as in the Winter Letters demo.
    const late = {
        'Book/1 Late Letter.md': scene('When: 2025-12-20 09:00\nPlace: "[[Minneapolis]]"'),
        'Book/2 Morning Edition.md': scene('When: Sol Year 30, Aries 26, 16:00\nPlace: "[[Tharsis Gate]]"'),
    };

    async function outOfOrderSummary(homeTimeZone: string | undefined, scenes: Record<string, string> = late): Promise<string> {
        const { plugin, app } = book(scenes, homeTimeZone, [mars]);
        const inputs = await buildTimelineAuditSceneInputs(plugin, app.vault as never);
        const result = await runTimelineAuditFromInputs(inputs, { runAiInference: false });
        const finding = result.findings.find(f => f.title === '2 Morning Edition')!;
        const issue = finding.issues.find(item => item.type === 'out_of_order');
        expect(issue).toBeDefined();
        return issue!.summary;
    }

    it('the audit names Mars and the zone for a Mars When, never an Earth place, in a book with no Home time zone', async () => {
        const summary = await outOfOrderSummary(undefined);
        expect(summary).toContain('Dated Sol Year 30, Aries 26, 16:00 at Tharsis Gate on Mars,');
        expect(summary).not.toContain('in Earth');
    });

    it('the audit names Mars and the zone for a Mars When in a book with a Home time zone, and the Earth scene\'s place', async () => {
        const summary = await outOfOrderSummary('America/Chicago');
        expect(summary).toContain('Dated Sol Year 30, Aries 26, 16:00 at Tharsis Gate on Mars,');
        expect(summary).toContain('(2025-12-20 09:00 in Minneapolis)');
        expect(summary).not.toContain('16:00 in Chicago');
    });

    it('the AI prompt gives a Mars When its zone and world, not an Earth city, in a book with a scene away from home', async () => {
        const { plugin, app } = book({ ...late, 'Book/3 The Villa.md': scene('When: 2025-12-21 22:15\nPlace: "[[Rome]]"') }, 'America/Chicago', [mars]);
        const inputs = await buildTimelineAuditSceneInputs(plugin, app.vault as never);
        const edition = inputs.find(input => input.title === '2 Morning Edition')!;
        const prompt = buildTimelineAuditAiPrompt(edition, inputs[0], null, inputs);
        expect(prompt).toContain('Sol Year 30, Aries 26, 16:00 (Tharsis Gate local time on Mars)');
        expect(prompt).not.toContain('16:00 (Chicago local time)');
    });

    // A scene in a Mars Time zone whose When is an Earth date: that date is on the home clock, Chicago.
    const earthDatedOnMars = 'When: 2025-12-20 09:00\nPlace: "[[Tharsis Gate]]"';

    it('the audit reads an Earth date in a Mars Time zone as the home clock, beside an Earth scene on that clock', async () => {
        const summary = await outOfOrderSummary('America/Chicago', {
            'Book/1 Late Letter.md': scene('When: 2025-12-21 09:00\nPlace: "[[Minneapolis]]"'),
            'Book/2 Morning Edition.md': scene(earthDatedOnMars),
        });
        expect(summary).toContain('Dated 2025-12-20 09:00, before "1 Late Letter" (2025-12-21 09:00)');
        expect(summary).not.toContain('Tharsis Gate');
    });

    it('the audit names an Earth date in a Mars Time zone after its Earth clock, beside a scene in Rome', async () => {
        const summary = await outOfOrderSummary('America/Chicago', {
            'Book/1 The Villa.md': scene('When: 2025-12-21 22:15\nPlace: "[[Rome]]"'),
            'Book/2 Morning Edition.md': scene(earthDatedOnMars),
        });
        expect(summary).toContain('Dated 2025-12-20 09:00 in Chicago,');
        expect(summary).not.toContain('Tharsis Gate');
    });

    it('the AI prompt gives an Earth date in a Mars Time zone its Earth clock, not the Mars zone', async () => {
        const { plugin, app } = book({
            'Book/1 The Villa.md': scene('When: 2025-12-21 22:15\nPlace: "[[Rome]]"'),
            'Book/2 Morning Edition.md': scene(earthDatedOnMars),
        }, 'America/Chicago', [mars]);
        const inputs = await buildTimelineAuditSceneInputs(plugin, app.vault as never);
        const edition = inputs.find(input => input.title === '2 Morning Edition')!;
        const prompt = buildTimelineAuditAiPrompt(edition, inputs[0], null, inputs);
        expect(prompt).toContain('2025-12-20 09:00 (Chicago local time)');
        expect(prompt).not.toContain('Tharsis Gate local time');
    });

    async function promptFor(scenes: Record<string, string>, homeTimeZone: string | undefined): Promise<string> {
        const { plugin, app } = book(scenes, homeTimeZone, [mars]);
        const inputs = await buildTimelineAuditSceneInputs(plugin, app.vault as never);
        const edition = inputs.find(input => input.title === '2 Morning Edition')!;
        return buildTimelineAuditAiPrompt(edition, inputs[0], null, inputs);
    }

    it('the audit gives an Earth date in a Mars Time zone no place in a book with no Home time zone, beside a Mars-calendar scene', async () => {
        const summary = await outOfOrderSummary(undefined, {
            'Book/1 Sol Scene.md': scene('When: Sol Year 30, Aries 26, 16:00\nPlace: "[[Tharsis Gate]]"'),
            'Book/2 Morning Edition.md': scene('When: 2025-12-01 09:00\nPlace: "[[Tharsis Gate]]"'),
        });
        expect(summary).toContain('Dated 2025-12-01 09:00, before "1 Sol Scene" (Sol Year 30, Aries 26, 16:00 at Tharsis Gate on Mars)');
        expect(summary).not.toContain('in Earth');
    });

    it('the audit and the AI prompt never call an Earth date in a Mars Time zone "Earth" in a book with no Home time zone, beside Rome', async () => {
        const scenes = {
            'Book/1 The Villa.md': scene('When: 2025-12-21 22:15\nPlace: "[[Rome]]"'),
            'Book/2 Morning Edition.md': scene(earthDatedOnMars),
        };
        const summary = await outOfOrderSummary(undefined, scenes);
        expect(summary).toContain('Dated 2025-12-20 09:00, before "1 The Villa" (2025-12-21 22:15 in Rome)');
        expect(summary).not.toContain('in Earth');
        const prompt = await promptFor(scenes, undefined);
        expect(prompt).toContain('provisional When: 2025-12-20 09:00\n');
        expect(prompt).not.toContain('Earth local time');
    });

    it('the AI prompt labels each clock in a book of Minneapolis and Mars-calendar scenes, with no scene away on Earth', async () => {
        const prompt = await promptFor(late, 'America/Chicago');
        expect(prompt).toContain('Sol Year 30, Aries 26, 16:00 (Tharsis Gate local time on Mars)');
        expect(prompt).toContain('2025-12-20 09:00 (Minneapolis local time)');
        expect(prompt).toContain('Each When is local time where its scene happens');
    });

    it('the audit reads a Mars date with no time as the whole sol, not an Earth day on the home clock', async () => {
        const solDay = { 'Book/2 Morning Edition.md': scene('When: Sol Year 30, Aries 26\nPlace: "[[Tharsis Gate]]"') };
        const { plugin, app } = book(solDay, 'America/Chicago', [mars]);
        const [sol] = await buildTimelineAuditSceneInputs(plugin, app.vault as never);
        const chicago = { kind: 'earth' as const, id: 'America/Chicago' };
        // Ten minutes before the sol ends: the next day in Chicago, since a sol is longer than an Earth day.
        // A date with no time is placed at mid-sol, so the sol starts half a sol earlier.
        const start = sol.clock!.moment - mars.hoursPerDay * 1_800_000;
        const nearEnd = Math.floor((start + mars.hoursPerDay * 3_600_000 - 10 * 60_000) / 60_000) * 60_000;
        const wall = momentToWallClock(nearEnd, chicago);
        expect(wall.day).not.toBe(momentToWallClock(start, chicago).day);
        const pad = (n: number) => String(n).padStart(2, '0');
        const when = `${wall.year}-${pad(wall.monthIndex + 1)}-${pad(wall.day)} ${pad(wall.hour)}:${pad(wall.minute)}`;
        const result = await audit({ 'Book/1 Lake Call.md': scene(`When: ${when}\nPlace: "[[Minneapolis]]"`), ...solDay }, 'America/Chicago', [mars]);
        expect(outOfOrder(result)).toEqual([]);
    });

    it('the audit’s whole sol starts at the sol’s midnight, half a sol before where the date is placed', async () => {
        const solDay = { 'Book/1 Morning Edition.md': scene('When: Sol Year 30, Aries 26\nPlace: "[[Tharsis Gate]]"') };
        const { plugin, app } = book(solDay, 'America/Chicago', [mars]);
        const [sol] = await buildTimelineAuditSceneInputs(plugin, app.vault as never);
        const chicago = { kind: 'earth' as const, id: 'America/Chicago' };
        // An hour into the sol: before mid-sol, where the date is placed, and still inside the sol.
        const start = sol.clock!.moment - mars.hoursPerDay * 1_800_000;
        const wall = momentToWallClock(Math.ceil((start + 3_600_000) / 60_000) * 60_000, chicago);
        const pad = (n: number) => String(n).padStart(2, '0');
        const when = `${wall.year}-${pad(wall.monthIndex + 1)}-${pad(wall.day)} ${pad(wall.hour)}:${pad(wall.minute)}`;
        const result = await audit({ ...solDay, 'Book/2 Lake Call.md': scene(`When: ${when}\nPlace: "[[Minneapolis]]"`) }, 'America/Chicago', [mars]);
        expect(outOfOrder(result)).toEqual([]);
    });
});
