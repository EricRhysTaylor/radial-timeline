import { describe, expect, it, vi } from 'vitest';
import * as obsidian from 'obsidian';
import { bookDetailsVault } from '../../tests/helpers/bookDetailsVault';
import { buildCommunityShareModeUpdate, buildDefaultCommunityShareSettings } from './communityShareSettings';
import {
    COMMUNITY_DAILY_BACKFILL_DAYS,
    COMMUNITY_DAILY_WINDOW_DAYS,
    buildCommunityDailyEntries,
    buildCommunityHourModeMixEntries,
    buildCommunitySharePreview
} from './communitySharePreview';
import { loadBookCards } from './communityShareClient';
import { learnReportBook } from '../../tests/helpers/reportBookCard';

/** A connected vault's app: its notes, and this computer's key. */
const connectedApp = (titles: Record<string, string | undefined>) => ({
    ...bookDetailsVault(titles),
    loadLocalStorage: () => null, saveLocalStorage: () => undefined, secretStorage: { getSecret: () => 'rtcs_current-secret' }
});

const emptyWeek = {
    startDate: '2026-06-21', endDate: '2026-06-27', days: 7, targetMode: 'words', minutesLogged: 0, sessionsCompleted: 0,
    wordsDrafted: 0, daysWithSessions: 0, daysGoalMet: 0,
    sessionCountByMode: { drafting: 0, revising: 0, editing: 0, planning: 0 },
    minutesByMode: { drafting: 0, revising: 0, editing: 0, planning: 0 },
    scenesCompletedByStage: { Zero: 0, Author: 0, House: 0, Press: 0 },
    freshScenesCompleted: 0, revisionScenesCompleted: 0, sceneCompletionEvents: []
};

describe('Community Share preview builder', () => {
    it('builds a public aggregate payload without private titles or sensitive fields', async () => {
        const settings = buildDefaultCommunityShareSettings();
        settings.enabled = true;
        settings.tier = 3;
        settings.audience = 'public';
        settings.connection = {
            status: 'connected',
            connectionId: 'connection-1',
            profileId: 'profile-1',
            projectId: 'project-1',
            secretId: 'rt.community-share.connection-secret'
        };
        settings.fieldPolicy['project.title'] = true;
        settings.fieldPolicy['project.genre'] = true;
        settings.fieldPolicy['activity.words_added'] = true;
        settings.fieldPolicy['activity.minutes_total'] = true;
        settings.fieldPolicy['activity.session_count'] = true;
        settings.fieldPolicy['activity.exact_session_timestamps'] = true;

        const plugin = {
            manifest: { version: '9.6.0' },
            // The book's Title in Settings → Publish is its public name.
            app: connectedApp({ 'Books/Private Path': 'Public Project Alias' }),
            settings: {
                activeBookId: 'book-1',
                books: [{
                    id: 'book-1',
                    title: 'Private Local Draft Title',
                    sourceFolder: 'Books/Private Path'
                }],
                communityShare: settings
            },
            getWritingSessionService: () => ({
                getRangeStats: async () => ({
                    startDate: '2026-06-21',
                    endDate: '2026-06-27',
                    days: 7,
                    targetMode: 'words',
                    minutesLogged: 63,
                    sessionsCompleted: 4,
                    wordsDrafted: 1234,
                    daysWithSessions: 3,
                    daysGoalMet: 2,
                    sessionCountByMode: { drafting: 4, revising: 0, editing: 0, planning: 0 },
                    minutesByMode: { drafting: 63, revising: 0, editing: 0, planning: 0 },
                    scenesCompletedByStage: { Zero: 0, Author: 0, House: 0, Press: 0 },
                    freshScenesCompleted: 0,
                    revisionScenesCompleted: 0,
                    sceneCompletionEvents: []
                })
            }),
            getSceneData: async () => []
        };

        await learnReportBook(plugin);
        const preview = await buildCommunitySharePreview(plugin as never);

        expect(preview.payload['project.title']).toBe('Public Project Alias');
        expect(JSON.stringify(preview.payload)).not.toContain('Private Local Draft Title');
        expect(JSON.stringify(preview.payload)).not.toContain('Private Path');
        expect(preview.payload['activity.words_added']).toBe(1250);
        expect(preview.payload['activity.minutes_total']).toBe(65);
        expect(preview.payload['activity.session_count']).toBe('4-7');
        expect(preview.payload['activity.exact_session_timestamps']).toBeUndefined();
        expect(preview.fieldManifest['activity.exact_session_timestamps']?.enabled).toBe(false);
        expect(preview.payloadHash).toMatch(/^[0-9a-f]{64}$/);
        expect(preview.previewHash).toMatch(/^[0-9a-f]{64}$/);
        // Genre and stage are set on Community now: the report carries neither.
        expect(preview.payload['project.genre']).toBeUndefined();
    });

    describe('a book with an old Public label', () => {
        let connection = 0;
        /** The report's name for it, when Community shows `shown`, has no card (null), or can't be asked. */
        const reportName = async (publishTitle: string | undefined, shown: string | null | 'offline', unreadNote = false, shareName = true, visibility = 'public', whileAsked: (settings: { books: Array<{ title: string; publicLabel?: string }>; communityShare: ReturnType<typeof buildDefaultCommunityShareSettings> }, plugin: unknown) => void | Promise<void> = () => undefined) => {
            const settings = buildDefaultCommunityShareSettings();
            Object.assign(settings, { enabled: true, tier: 3, audience: 'public' });
            // Its own connection: the client remembers the names Community showed for each.
            settings.connection = { status: 'connected', connectionId: `report-${++connection}`, profileId: 'profile-1', projectId: 'p-1', secretId: 'rt.community-share.connection-secret' };
            settings.fieldPolicy['project.title'] = shareName;
            const app = bookDetailsVault({ 'Books/Old': publishTitle });
            if (unreadNote) {
                const files = app.vault.getMarkdownFiles();
                app.vault.getMarkdownFiles = () => [...files, { path: 'Books/Old/2 Scene.md', basename: '2 Scene', folder: 'elsewhere' }];
            }
            const vault = { activeBookId: 'book-1', books: [{ id: 'book-1', title: 'Working Title', publicLabel: 'Old Label', sourceFolder: 'Books/Old' }], communityShare: settings };
            vi.spyOn(obsidian, 'requestUrl').mockImplementation((async () => {
                await whileAsked(vault, plugin);
                if (shown === 'offline') throw new Error('offline');
                return { status: 200, text: JSON.stringify({ ok: true, connected_project_id: null, profile: null, projects: shown ? [{ id: 'p-1', plugin_book_key: 'book-1', title: shown, visibility }] : [] }) };
            }) as never);
            const plugin = {
                manifest: { version: '9.4.0' },
                app: { ...app, loadLocalStorage: () => null, saveLocalStorage: () => undefined, secretStorage: { getSecret: () => 'rtcs_current-secret' } },
                settings: vault,
                getWritingSessionService: () => ({ getRangeStats: async () => emptyWeek }),
                getSceneData: async () => []
            };
            await learnReportBook(plugin);
            const { payload } = await buildCommunitySharePreview(plugin as never);
            expect(JSON.stringify(payload)).not.toContain('Working Title');
            return payload['project.title'];
        };

        it.each(['Old Label', 'The Real Title', 'A Name Given On Community'])('goes under the name Community shows: %s', async shown => {
            expect(await reportName('The Real Title', shown)).toBe(shown);
            expect(await reportName(undefined, shown)).toBe(shown);
            // While Obsidian is still reading its notes, too.
            expect(await reportName('The Real Title', shown, true)).toBe(shown);
        });

        it('has no name in the report when Community has no card, or the label when there is no Title to choose', async () => {
            expect(await reportName('The Real Title', null)).toBeUndefined();
            expect(await reportName(undefined, null)).toBe('Old Label');
        });

        it.each(['[[Private/Night', 'https://example.com/night', '[A](https://example.com/a(b(c)))'])('has no name in the report, not the old label, when the name on Community has link code: %s', async shown => {
            expect(await reportName(undefined, shown)).toBeUndefined();
            expect(await reportName('The Real Title', shown)).toBeUndefined();
        });

        it.each(['private', 'circle', ''])('leaves out the name of a card that is not public (%s)', async visibility => {
            expect(await reportName('The Real Title', 'A Name Given On Community', false, true, visibility)).toBeUndefined();
            expect(await reportName(undefined, 'Old Label', false, true, visibility)).toBeUndefined();
            // A Title that is the label too is the author's own choice.
            expect(await reportName('Old Label', 'Old Label', false, true, visibility)).toBe('Old Label');
        });

        it('names the book as the settings have it once Community answered', async () => {
            const forget = (vault: { books: Array<{ title: string; publicLabel?: string }> }) => { vault.books = vault.books.map(({ publicLabel: _gone, ...book }) => book); };
            expect(await reportName('The Real Title', 'Old Label', false, true, 'public', forget)).toBe('The Real Title');
            // Never the Books name.
            expect(await reportName(undefined, 'Old Label', false, true, 'public', forget)).toBeUndefined();
            expect(await reportName('The Real Title', 'Old Label', false, true, 'public', vault => { vault.books = []; })).toBeUndefined();
        });

        it.each([
            ['private, and an older answer said public', 'private', { title: 'Old Label', visibility: 'public' }],
            ['public, and another answer says private', 'public', { title: 'Old Label', visibility: 'private' }],
            ['public, and another answer names it differently', 'public', { title: 'Another Name', visibility: 'public' }],
        ])('has no name when Community says the card is %s', async (_what, visibility, other) => {
            /** Another card lookup is answered while the report's own one is out. */
            const overtake = async (vault: { books: unknown[]; communityShare: unknown }, plugin: unknown) => {
                const own = vi.mocked(obsidian.requestUrl).getMockImplementation()!;
                vi.mocked(obsidian.requestUrl).mockImplementation((async () => ({ status: 200, text: JSON.stringify({ ok: true, connected_project_id: null, profile: null, projects: [{ id: 'p-1', plugin_book_key: 'book-1', ...other }] }) })) as never);
                await loadBookCards(plugin as never, vault.books as never, { askAgain: true });
                vi.mocked(obsidian.requestUrl).mockImplementation(own);
            };
            expect(await reportName('The Real Title', 'Old Label', false, true, visibility, overtake)).toBeUndefined();
            expect(await reportName(undefined, 'Old Label', false, true, visibility, overtake)).toBeUndefined();
        });

        it('has no name when the vault was connected elsewhere while Community was asked', async () => {
            const reconnect = (vault: { communityShare: { connection: object } }) => { vault.communityShare.connection = { ...vault.communityShare.connection, connectionId: 'elsewhere' }; };
            expect(await reportName(undefined, 'Old Label', false, true, 'public', reconnect)).toBeUndefined();
        });

        it('makes no report when Community can\'t be asked', async () => {
            await expect(reportName('The Real Title', 'offline')).rejects.toThrow();
        });

        it('doesn\'t ask Community for the name when the report has none in it', async () => {
            expect(await reportName('The Real Title', 'offline', false, false)).toBeUndefined();
        });
    });

    it('publishes stage_mix as the current whole-book stage distribution, distinct from period completions', async () => {
        const settings = buildDefaultCommunityShareSettings();
        settings.enabled = true;
        settings.tier = 4;
        settings.audience = 'public';
        settings.connection = {
            status: 'connected',
            connectionId: 'connection-1',
            profileId: 'profile-1',
            projectId: 'project-1',
            secretId: 'rt.community-share.connection-secret'
        };
        settings.fieldPolicy['activity.stage_mix'] = true;
        settings.fieldPolicy['activity.scenes_completed_by_stage'] = true;

        const plugin = {
            manifest: { version: '9.6.0' },
            // The book's Title in Settings → Publish is its public name.
            app: connectedApp({ 'Books/Private Path': 'Public Project Alias' }),
            settings: {
                activeBookId: 'book-1',
                books: [{
                    id: 'book-1',
                    title: 'Private Local Draft Title',
                    sourceFolder: 'Books/Private Path'
                }],
                communityShare: settings
            },
            getWritingSessionService: () => ({
                getRangeStats: async () => ({
                    startDate: '2026-06-21',
                    endDate: '2026-06-27',
                    days: 7,
                    targetMode: 'words',
                    minutesLogged: 0,
                    sessionsCompleted: 0,
                    wordsDrafted: 0,
                    daysWithSessions: 0,
                    daysGoalMet: 0,
                    sessionCountByMode: { drafting: 0, revising: 0, editing: 0, planning: 0 },
                    minutesByMode: { drafting: 0, revising: 0, editing: 0, planning: 0 },
                    // Nothing completed in the report period — the old bug
                    // published this all-zero record as the "stage mix".
                    scenesCompletedByStage: { Zero: 0, Author: 0, House: 0, Press: 0 },
                    freshScenesCompleted: 0,
                    revisionScenesCompleted: 0,
                    sceneCompletionEvents: []
                })
            }),
            getSceneData: async () => [
                { date: '', path: 'Books/Private Path/S1.md', itemType: 'Scene', 'Publish Stage': 'Zero', status: 'Working' },
                { date: '', path: 'Books/Private Path/S2.md', itemType: 'Scene', 'Publish Stage': 'zero', status: 'Todo' },
                { date: '', path: 'Books/Private Path/S3.md', itemType: 'Scene', 'Publish Stage': 'Author', status: 'Completed' },
                // Different book: excluded from the connected book's mix.
                { date: '', path: 'Elsewhere/S9.md', bookId: 'book-2', itemType: 'Scene', 'Publish Stage': 'Press', status: 'Todo' },
                // Beat note: never counted as a scene.
                { date: '', path: 'Books/Private Path/beat.md', itemType: 'Beat', 'Publish Stage': 'Press' }
            ]
        };

        await learnReportBook(plugin);
        const preview = await buildCommunitySharePreview(plugin as never);

        expect(preview.payload['activity.stage_mix']).toEqual({ Zero: 2, Author: 1, House: 0, Press: 0 });
        expect(preview.payload['activity.scenes_completed_by_stage']).toEqual({ Zero: 0, Author: 0, House: 0, Press: 0 });
    });
});

describe('Community daily activity aggregates', () => {
    const localKey = (date: Date) => {
        const month = String(date.getMonth() + 1).padStart(2, '0');
        const day = String(date.getDate()).padStart(2, '0');
        return `${date.getFullYear()}-${month}-${day}`;
    };

    // Level 3 (progress) exactly as the mode selector writes it: public,
    // tier 4, the activity bundle on — words included.
    function progressShareSettings(wordsOn = true) {
        const settings = buildDefaultCommunityShareSettings();
        Object.assign(settings, buildCommunityShareModeUpdate('progress'));
        settings.fieldPolicy['activity.words_added'] = wordsOn;
        return settings;
    }

    function sessionsPlugin(records: Array<Record<string, unknown>>, wordsOn = true) {
        return {
            settings: { communityShare: progressShareSettings(wordsOn) },
            getWritingSessionService: () => ({ getSettings: () => ({ records }) }),
            getSceneData: async () => []
        };
    }

    function session(id: string, date: string, mode: string, wordsAdded: number) {
        return {
            id, mode, sessionDate: date,
            startedAt: `${date}T09:00:00.000Z`, endedAt: `${date}T09:30:00.000Z`,
            elapsedMs: 30 * 60000, wordsAdded
        };
    }

    it('words_logged counts a revising-only day that words_added (drafting only) reports as zero', async () => {
        const todayKey = localKey(new Date());
        const entries = await buildCommunityDailyEntries(sessionsPlugin([session('r1', todayKey, 'revising', 557)]) as never);
        const today = entries.at(-1);
        expect(today?.words_added).toBe(0);
        expect(today?.words_logged).toBe(550);
    });

    it('words_logged equals words_added on a drafting-only day', async () => {
        const todayKey = localKey(new Date());
        const entries = await buildCommunityDailyEntries(sessionsPlugin([
            session('d1', todayKey, 'drafting', 400),
            session('d2', todayKey, 'drafting', 380)
        ]) as never);
        const today = entries.at(-1);
        expect(today?.words_added).toBe(800);
        expect(today?.words_logged).toBe(800);
    });

    it('words_logged sums every mode on a mixed day, rounded once to 50', async () => {
        const todayKey = localKey(new Date());
        const entries = await buildCommunityDailyEntries(sessionsPlugin([
            session('d1', todayKey, 'drafting', 610),
            session('r1', todayKey, 'revising', 240),
            session('e1', todayKey, 'editing', 130),
            session('p1', todayKey, 'planning', 45)
        ]) as never);
        const today = entries.at(-1);
        expect(today?.words_added).toBe(600);
        // 610 + 240 + 130 + 45 = 1025 -> 1050 (the sum is rounded, not each session).
        expect(today?.words_logged).toBe(1050);
    });

    it('sends neither word field when the words field policy is off', async () => {
        const todayKey = localKey(new Date());
        const entries = await buildCommunityDailyEntries(sessionsPlugin([session('r1', todayKey, 'revising', 557)], false) as never);
        expect(entries).toHaveLength(COMMUNITY_DAILY_WINDOW_DAYS);
        for (const entry of entries) {
            expect(entry).not.toHaveProperty('words_added');
            expect(entry).not.toHaveProperty('words_logged');
        }
        // The rest of the day still ships.
        expect(entries.at(-1)?.minutes_total).toBe(30);
    });

    it('builds the backfill window on request', async () => {
        const entries = await buildCommunityDailyEntries(sessionsPlugin([]) as never, COMMUNITY_DAILY_BACKFILL_DAYS);
        expect(entries).toHaveLength(84);
        expect(entries.at(-1)?.date).toBe(localKey(new Date()));
        expect(new Set(entries.map(entry => entry.date)).size).toBe(84);
    });

    it('builds per-day aggregates with the report redaction policy and no private detail', async () => {
        const now = new Date();
        const todayKey = localKey(now);
        const yesterdayKey = localKey(new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1));

        const plugin = {
            settings: { communityShare: progressShareSettings() },
            getWritingSessionService: () => ({
                getSettings: () => ({
                    records: [
                        {
                            id: 's1',
                            mode: 'drafting',
                            startedAt: `${todayKey}T09:00:00.000Z`,
                            endedAt: `${todayKey}T10:03:00.000Z`,
                            sessionDate: todayKey,
                            elapsedMs: 63 * 60000,
                            wordsAdded: 1234,
                            scenePaths: ['Books/Private Path/S1.md']
                        },
                        {
                            id: 's2',
                            mode: 'revising',
                            startedAt: `${yesterdayKey}T20:00:00.000Z`,
                            endedAt: `${yesterdayKey}T20:30:00.000Z`,
                            sessionDate: yesterdayKey,
                            elapsedMs: 30 * 60000
                        }
                    ]
                })
            }),
            getSceneData: async () => [
                {
                    date: '',
                    path: 'Books/Private Path/S3.md',
                    title: 'Secret Scene Title',
                    itemType: 'Scene',
                    'Publish Stage': 'Author',
                    status: 'Completed',
                    due: todayKey
                }
            ]
        };

        const entries = await buildCommunityDailyEntries(plugin as never);

        expect(entries).toHaveLength(COMMUNITY_DAILY_WINDOW_DAYS);
        const todayEntry = entries.at(-1);
        expect(todayEntry?.date).toBe(todayKey);
        // Same rounding as the weekly report fields: minutes to 5, words to 50.
        expect(todayEntry?.minutes_total).toBe(65);
        expect(todayEntry?.words_added).toBe(1250);
        expect(todayEntry?.session_count).toBe(1);
        expect(todayEntry?.mode_mix).toEqual({ drafting: 100 });
        expect(todayEntry?.scenes_completed_by_stage).toEqual({ Zero: 0, Author: 1, House: 0, Press: 0 });

        const yesterdayEntry = entries.at(-2);
        expect(yesterdayEntry?.date).toBe(yesterdayKey);
        expect(yesterdayEntry?.minutes_total).toBe(30);
        // Revising minutes never count as drafted words.
        expect(yesterdayEntry?.words_added).toBe(0);
        expect(yesterdayEntry?.words_logged).toBe(0);
        expect(todayEntry?.words_logged).toBe(1250);
        expect(yesterdayEntry?.mode_mix).toEqual({ revising: 100 });

        // Aggregates only: no scene names, paths, or timestamps leave the vault.
        const serialized = JSON.stringify(entries);
        expect(serialized).not.toContain('Secret Scene Title');
        expect(serialized).not.toContain('Private Path');
        expect(serialized).not.toContain('T09:00');
        expect(serialized).not.toContain('s1');
    });
});

// Same tracer strings as WritingSessionLog.privacy.test.ts. These two exits are
// the real wire path for community data; see writing-session-privacy.md.
const TRACERS = {
    note: 'PRIVACY_TRACER_NOTE_DO_NOT_LEAK',
    scenePath: 'PRIVACY_TRACER_PATH_DO_NOT_LEAK',
    scenesCompletedPath: 'PRIVACY_TRACER_COMPLETED_PATH_DO_NOT_LEAK',
    sceneActivityPath: 'PRIVACY_TRACER_ACTIVITY_PATH_DO_NOT_LEAK',
    bookTitle: 'PRIVACY_TRACER_TITLE_DO_NOT_LEAK',
    sceneTitle: 'PRIVACY_TRACER_SCENE_TITLE_DO_NOT_LEAK',
} as const;

function assertNoTracers(value: unknown): void {
    const serialized = JSON.stringify(value);
    for (const [key, tracer] of Object.entries(TRACERS)) {
        expect(serialized, `tracer "${key}" leaked`).not.toContain(tracer);
    }
}

describe('Community wire path carries no private detail (tracer test)', () => {
    const localKey = (date: Date) => {
        const month = String(date.getMonth() + 1).padStart(2, '0');
        const day = String(date.getDate()).padStart(2, '0');
        return `${date.getFullYear()}-${month}-${day}`;
    };
    const todayKey = localKey(new Date());

    function tracedPlugin(fieldPolicy: Record<string, boolean>) {
        const settings = buildDefaultCommunityShareSettings();
        settings.enabled = true;
        settings.tier = 4;
        settings.audience = 'public';
        settings.connection = { status: 'connected', connectionId: 'c', profileId: 'p', projectId: 'pr', secretId: 'rt.community-share.connection-secret' };
        for (const [key, on] of Object.entries(fieldPolicy)) (settings.fieldPolicy as Record<string, boolean>)[key] = on;
        return {
            manifest: { version: '9.6.0' },
            // A Book Details note with no Title.
            app: connectedApp({ [`Books/${TRACERS.scenePath}`]: undefined }),
            settings: {
                activeBookId: 'book-1',
                // A working title and NO Title in Publish: the report must carry no title at all.
                books: [{ id: 'book-1', title: TRACERS.bookTitle, sourceFolder: `Books/${TRACERS.scenePath}` }],
                communityShare: settings
            },
            getWritingSessionService: () => ({
                getRangeStats: async () => ({
                    startDate: todayKey, endDate: todayKey, days: 7, targetMode: 'words',
                    minutesLogged: 63, sessionsCompleted: 1, wordsDrafted: 1234, daysWithSessions: 1, daysGoalMet: 1,
                    sessionCountByMode: { drafting: 1, revising: 0, editing: 0, planning: 0 },
                    minutesByMode: { drafting: 63, revising: 0, editing: 0, planning: 0 },
                    scenesCompletedByStage: { Zero: 0, Author: 1, House: 0, Press: 0 },
                    freshScenesCompleted: 1, revisionScenesCompleted: 0, sceneCompletionEvents: []
                }),
                getSettings: () => ({
                    records: [{
                        id: 'rec-tracer', bookId: 'book-1', bookTitle: TRACERS.bookTitle, mode: 'drafting', stage: 'Zero',
                        startedAt: `${todayKey}T09:00:00.000Z`, endedAt: `${todayKey}T10:03:00.000Z`, sessionDate: todayKey,
                        elapsedMs: 63 * 60000, wordsAdded: 1234, scenesCompleted: 1,
                        scenePaths: [`Books/${TRACERS.scenePath}.md`],
                        scenesCompletedPaths: [`Books/${TRACERS.scenesCompletedPath}.md`],
                        scenesActivity: [{ path: `Books/${TRACERS.sceneActivityPath}.md`, activeMs: 600000, typedWords: 120 }],
                        note: TRACERS.note, source: 'timer'
                    }]
                })
            }),
            getSceneData: async () => [{
                date: '', path: `Books/${TRACERS.scenePath}.md`, title: TRACERS.sceneTitle, itemType: 'Scene',
                'Publish Stage': 'Author', status: 'Completed', due: todayKey
            }]
        };
    }

    it('daily aggregates: fourteen rows of numbers and dates, no tracer', async () => {
        const plugin = tracedPlugin({});
        await learnReportBook(plugin);
        const entries = await buildCommunityDailyEntries(plugin as never);
        expect(entries).toHaveLength(COMMUNITY_DAILY_WINDOW_DAYS);
        expect(entries.at(-1)?.minutes_total).toBe(65);
        assertNoTracers(entries);
    });

    it('hour x mode rollup: undated buckets, no tracer', async () => {
        assertNoTracers(await buildCommunityHourModeMixEntries(tracedPlugin({}) as never));
    });

    it('standing report: with every field enabled, a book without a Title in Publish sends no title field, and nothing private', async () => {
        const allOn = Object.fromEntries([
            'project.title', 'project.alias', 'project.status', 'project.genre', 'project.custom_genre_label',
            'activity.report_period', 'activity.writing_days', 'activity.minutes_total', 'activity.words_added', 'activity.session_count',
            'activity.mode_mix', 'activity.scenes_completed_by_stage', 'activity.stage_mix', 'activity.completed_scene_count',
            'activity.revised_scene_count', 'activity.streak', 'structure.real_scene_titles', 'activity.exact_session_timestamps'
        ].map(key => [key, true]));
        const plugin = tracedPlugin(allOn);
        await learnReportBook(plugin);
        const preview = await buildCommunitySharePreview(plugin as never);
        expect(preview.payload['project.title']).toBeUndefined();
        expect(preview.payload['project.alias']).toBeUndefined();
        expect(Object.keys(preview.payload).length).toBeGreaterThan(0);
        assertNoTracers(preview.payload);
        assertNoTracers(preview.summary);
        assertNoTracers(preview.fieldManifest);
    });
});

describe('Community hour x mode mix rollup', () => {
    const localKey = (date: Date) => {
        const month = String(date.getMonth() + 1).padStart(2, '0');
        const day = String(date.getDate()).padStart(2, '0');
        return `${date.getFullYear()}-${month}-${day}`;
    };

    it('rolls trailing 28-day session minutes into local-hour x mode buckets', async () => {
        const now = new Date();
        const todayKey = localKey(now);
        const staleKey = localKey(new Date(now.getFullYear(), now.getMonth(), now.getDate() - 40));

        const plugin = {
            getWritingSessionService: () => ({
                getSettings: () => ({
                    records: [
                        {
                            id: 's1',
                            mode: 'drafting',
                            startedAt: `${todayKey}T09:15:00.000Z`,
                            endedAt: `${todayKey}T09:45:00.000Z`,
                            sessionDate: todayKey,
                            elapsedMs: 30 * 60000,
                            scenePaths: ['Books/Private Path/S1.md']
                        },
                        {
                            id: 's2',
                            mode: 'editing',
                            startedAt: `${todayKey}T09:50:00.000Z`,
                            endedAt: `${todayKey}T10:10:00.000Z`,
                            sessionDate: todayKey,
                            elapsedMs: 20 * 60000
                        },
                        // Outside the trailing 28-day window: must not appear.
                        {
                            id: 's3',
                            mode: 'planning',
                            startedAt: `${staleKey}T09:00:00.000Z`,
                            endedAt: `${staleKey}T09:30:00.000Z`,
                            sessionDate: staleKey,
                            elapsedMs: 30 * 60000
                        }
                    ]
                })
            })
        };

        const mix = await buildCommunityHourModeMixEntries(plugin as never);

        const hour = new Date(`${todayKey}T09:15:00.000Z`).getHours();
        expect(mix[String(hour)]).toEqual({ drafting: 30, revising: 20, planning: 0 });
        // Only the one populated hour is present — no zero-activity hours,
        // no stale-window entries.
        expect(Object.keys(mix)).toHaveLength(1);

        const serialized = JSON.stringify(mix);
        expect(serialized).not.toContain('Private Path');
        expect(serialized).not.toContain('s1');
        expect(serialized).not.toContain(staleKey);
    });
});
