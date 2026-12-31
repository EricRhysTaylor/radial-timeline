import type RadialTimelinePlugin from '../main';
import type {
    BookProfile,
    CommunityShareFieldKey,
    CommunityShareSettings,
    WritingSessionMode
} from '../types/settings';
import { buildDailyWritingStats, type WritingRangeStats } from '../services/WritingSessionService';
import {
    buildCommunityHourModeMix,
    type CommunityHourModeMinutes
} from '../services/WritingSessionLog';
import type { TimelineItem } from '../types';
import { buildProgressSnapshot } from '../progress/progressSnapshot';
import { STAGE_ORDER, type Stage } from '../utils/constants';
import { getActiveBook, isSceneInBook } from '../utils/books';
import { COMMUNITY_SHARE_FIELD_KEYS, normalizeCommunityShareSettings } from './communityShareSettings';
import { reportName } from './bookTitle';
import { hasOldLabel } from './publicLabel';
// Used only inside functions, so the import cycle with the client is safe.
import { isHiddenOnCommunity, loadBookCards, reportBook, type BookCard } from './communityShareClient';
import { formatLocalDateKey } from '../utils/date';

export const COMMUNITY_SHARE_REPORT_SCHEMA_VERSION = 'community-share-report-v1';

export interface CommunitySharePreviewBuild {
    payload: Record<string, unknown>;
    fieldManifest: Record<string, { enabled: boolean; tier: number; precision: string; public: boolean; sensitive: boolean }>;
    redactionManifest: Record<string, unknown>;
    reportPeriod: { start_date: string; end_date: string };
    payloadHash: string;
    previewHash: string;
    summary: string;
    /** The book in this vault the report is about (reportBook), named with the publish so Community can check it. */
    bookId?: string;
}

const FIELD_META: Record<CommunityShareFieldKey, { tier: number; precision: string; sensitive?: boolean }> = {
    'project.title': { tier: 2, precision: 'display' },
    'project.alias': { tier: 2, precision: 'display' },
    'project.status': { tier: 2, precision: 'display' },
    'project.genre': { tier: 2, precision: 'display' },
    'project.custom_genre_label': { tier: 2, precision: 'display' },
    'activity.report_period': { tier: 3, precision: 'coarse' },
    'activity.writing_days': { tier: 3, precision: 'aggregate' },
    'activity.minutes_total': { tier: 3, precision: 'rounded' },
    'activity.words_added': { tier: 3, precision: 'rounded' },
    'activity.session_count': { tier: 3, precision: 'bucketed' },
    'activity.mode_mix': { tier: 3, precision: 'coarse' },
    'activity.scenes_completed_by_stage': { tier: 3, precision: 'aggregate' },
    'activity.stage_mix': { tier: 4, precision: 'aggregate' },
    'activity.completed_scene_count': { tier: 4, precision: 'aggregate' },
    'activity.revised_scene_count': { tier: 4, precision: 'aggregate' },
    'activity.streak': { tier: 4, precision: 'rounded' },
    'structure.real_scene_titles': { tier: 5, precision: 'exact', sensitive: true },
    'activity.exact_session_timestamps': { tier: 5, precision: 'exact', sensitive: true }
};

function canonicalJson(value: unknown): string {
    if (value === null || typeof value !== 'object') return JSON.stringify(value);
    if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`;
    const obj = value as Record<string, unknown>;
    return `{${Object.keys(obj).sort().map(key => `${JSON.stringify(key)}:${canonicalJson(obj[key])}`).join(',')}}`;
}

function toHex(buf: ArrayBuffer): string {
    return [...new Uint8Array(buf)].map(byte => byte.toString(16).padStart(2, '0')).join('');
}

async function canonicalHash(value: unknown): Promise<string> {
    return toHex(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(canonicalJson(value))));
}

function shiftDate(date: Date, days: number): Date {
    const copy = new Date(date.getFullYear(), date.getMonth(), date.getDate());
    copy.setDate(copy.getDate() + days);
    return copy;
}

export function cleanPublicString(value: unknown, max = 240): string | undefined {
    if (typeof value !== 'string') return undefined;
    const trimmed = value.trim().replace(/\s+/g, ' ');
    // Cut by characters, not UTF-16 units, so an emoji is never split in half.
    return trimmed.length ? Array.from(trimmed).slice(0, max).join('') : undefined;
}

function roundTo(value: number, step: number): number {
    if (!Number.isFinite(value) || value <= 0) return 0;
    return Math.round(value / step) * step;
}

function bucketCount(value: number): string {
    if (value <= 0) return '0';
    if (value <= 3) return '1-3';
    if (value <= 7) return '4-7';
    if (value <= 14) return '8-14';
    return '15+';
}

function percentMix(values: Record<string, number>): Record<string, number> {
    const total = Object.values(values).reduce((sum, value) => sum + Math.max(0, value), 0);
    if (total <= 0) return {};
    const out: Record<string, number> = {};
    Object.entries(values).forEach(([key, value]) => {
        if (value > 0) out[key] = Math.round((value / total) * 100);
    });
    return out;
}

/**
 * Current stage mix: every scene in the connected book counted by its
 * normalized publish stage — a point-in-time distribution, NOT filtered by
 * report period or completion. Reuses buildProgressSnapshot (the canonical
 * stage-distribution computation the timeline progress views render from),
 * so the published mix can never drift from what the plugin shows locally.
 */
function buildCurrentStageMix(scenes: TimelineItem[], book: BookProfile | undefined): Record<Stage, number> {
    const snapshot = buildProgressSnapshot(scenes.filter(scene => isSceneInBook(scene, book)));
    const mix = {} as Record<Stage, number>;
    STAGE_ORDER.forEach(stage => { mix[stage] = snapshot.stageStates[stage].sceneCount; });
    return mix;
}

/**
 * One field of the report. `title` is the book's Title in Settings → Publish, if any.
 * Stage and genre are set on Community (Status and the genre list), so the
 * plugin sends none (Decision 2026-12-14, "One home for a book's public name").
 */
function buildFieldValue(key: CommunityShareFieldKey, title: string | undefined, stats: WritingRangeStats, stageMix: Record<Stage, number>): unknown {
    const modeKeys: WritingSessionMode[] = ['drafting', 'revising', 'editing', 'planning'];
    switch (key) {
        case 'project.title':
        case 'project.alias':
            return cleanPublicString(title, 120);
        case 'project.status':
        case 'project.genre':
        case 'project.custom_genre_label':
            return undefined;
        case 'activity.report_period':
            return { label: 'Last 7 days', days: stats.days };
        case 'activity.writing_days':
            return stats.daysWithSessions;
        case 'activity.minutes_total':
            return roundTo(stats.minutesLogged, 5);
        case 'activity.words_added':
            return roundTo(stats.wordsDrafted, 50);
        case 'activity.session_count':
            return bucketCount(stats.sessionsCompleted);
        case 'activity.mode_mix':
            return percentMix(Object.fromEntries(modeKeys.map(mode => [mode, stats.minutesByMode[mode] ?? 0])));
        case 'activity.scenes_completed_by_stage':
            return stats.scenesCompletedByStage;
        case 'activity.stage_mix':
            return stageMix;
        case 'activity.completed_scene_count':
            return stats.freshScenesCompleted + stats.revisionScenesCompleted;
        case 'activity.revised_scene_count':
            return stats.revisionScenesCompleted;
        case 'activity.streak':
            return `${stats.daysWithSessions} writing day${stats.daysWithSessions === 1 ? '' : 's'} in the last 7`;
        default:
            return undefined;
    }
}

function shouldIncludeField(key: CommunityShareFieldKey, settings: CommunityShareSettings): boolean {
    const meta = FIELD_META[key];
    return settings.fieldPolicy[key] === true
        && settings.audience === 'public'
        && settings.tier >= meta.tier
        && meta.tier <= 4
        && meta.sensitive !== true;
}

/**
 * One day of shared community activity — aggregates only, mirroring
 * community_daily. The two word fields travel together under the
 * `activity.words_added` field policy: both present, or both absent.
 */
export interface CommunityDailyEntry {
    date: string;
    minutes_total: number;
    session_count: number;
    /** Drafting-mode words only, rounded to 50. */
    words_added?: number;
    /** All-modes words (drafting, revising, editing, planning), rounded to 50. */
    words_logged?: number;
    scenes_completed_by_stage: Record<Stage, number>;
    mode_mix: Record<string, number>;
}

/** Days of daily aggregates sent per normal sync. */
export const COMMUNITY_DAILY_WINDOW_DAYS = 14;

/**
 * Days sent by the one-time season backfill: the first successful daily sync
 * after `words_logged` shipped re-sends this many days so the website can
 * fill `words_logged` for rows it already holds. The server caps a sync at 84
 * entries within a 90-day lookback.
 */
export const COMMUNITY_DAILY_BACKFILL_DAYS = 84;

/**
 * Bumped when the daily payload gains a field the website should backfill.
 * Persisted as `communityShare.dailyBackfill.version` once the server
 * confirms a backfill sync; a lower value (or no record) means the next sync
 * backfills.
 */
export const COMMUNITY_DAILY_BACKFILL_VERSION = 1;

/**
 * Whether daily entries carry `words_added`/`words_logged` under these
 * settings — the single check shared by the entry builder and the backfill
 * due-check, so "words are now included" can never disagree with what the
 * builder actually sends.
 */
export function communityDailyIncludesWords(settings: CommunityShareSettings): boolean {
    return shouldIncludeField('activity.words_added', settings);
}

/**
 * Per-day activity aggregates for the community website's daily table.
 * Reuses buildDailyWritingStats — the canonical per-day computation the
 * plugin's own stats views render from — over the same vault-wide session
 * records and scene-completion events the weekly report payload uses, so
 * the shared numbers can never drift from what the plugin shows locally.
 *
 * Redaction matches the tier-4 report field policy exactly: minutes rounded
 * to 5, words rounded to 50, mode mix as coarse percentages, completed
 * scenes as per-stage counts. `words_added` (drafting only) and
 * `words_logged` (all modes) are both gated on the `activity.words_added`
 * field policy through the same check the weekly report uses: when words are
 * off, neither is emitted. Aggregates only — no session rows, no timestamps,
 * no scene names or paths ever leave the vault.
 */
export async function buildCommunityDailyEntries(
    plugin: RadialTimelinePlugin,
    days: number = COMMUNITY_DAILY_WINDOW_DAYS
): Promise<CommunityDailyEntry[]> {
    const settings = normalizeCommunityShareSettings(plugin.settings.communityShare);
    const includeWords = communityDailyIncludesWords(settings);
    const sessions = plugin.getWritingSessionService().getSettings().records;
    // The scenes finished each day are the report's book's too.
    const book = await reportBook(plugin, settings);
    const scenes = await plugin.getSceneData(book ? { sourcePath: book.sourceFolder } : undefined);
    const modeKeys: WritingSessionMode[] = ['drafting', 'revising', 'editing', 'planning'];
    const entries: CommunityDailyEntry[] = [];
    for (let offset = days - 1; offset >= 0; offset--) {
        const date = formatLocalDateKey(shiftDate(new Date(), -offset));
        const stats = buildDailyWritingStats({ date, sessions, scenes });
        entries.push({
            date,
            minutes_total: roundTo(stats.minutesLogged, 5),
            session_count: stats.sessionsCompleted,
            ...(includeWords
                ? { words_added: roundTo(stats.wordsDrafted, 50), words_logged: roundTo(stats.wordsLogged, 50) }
                : {}),
            scenes_completed_by_stage: stats.scenesCompletedByStage,
            mode_mix: percentMix(Object.fromEntries(modeKeys.map(mode => [mode, stats.minutesByMode[mode] ?? 0]))) // SAFE: a mode with no recorded minutes contributes 0 to the percentage mix
        });
    }
    return entries;
}

/**
 * Optional companion field on the daily sync payload: a trailing-28-day
 * (inclusive of today) rollup of session minutes by local start hour and
 * folded mode (drafting/revising/planning — `editing` folds into
 * `revising`), for the community "activity dial." Reads the same vault-wide
 * session records `buildCommunityDailyEntries` reads and delegates to the
 * canonical `buildCommunityHourModeMix` projection in WritingSessionLog, so
 * it can never drift from — or duplicate — the plugin's own session store.
 * Ships under the exact same tier-4 public gate as the rest of the daily
 * sync; callers must not send it under any other condition.
 */
export async function buildCommunityHourModeMixEntries(
    plugin: RadialTimelinePlugin
): Promise<Record<string, CommunityHourModeMinutes>> {
    const sessions = plugin.getWritingSessionService().getSettings().records;
    return buildCommunityHourModeMix({ records: sessions, endDate: formatLocalDateKey() });
}

export async function buildCommunitySharePreview(plugin: RadialTimelinePlugin): Promise<CommunitySharePreviewBuild> {
    const settings = normalizeCommunityShareSettings(plugin.settings.communityShare);
    const book = await reportBook(plugin, settings);
    const end = formatLocalDateKey();
    const start = formatLocalDateKey(shiftDate(new Date(), -6));
    // From the book's own folder: getSceneData alone reads the active book's.
    const scenes = await plugin.getSceneData(book ? { sourcePath: book.sourceFolder } : undefined);
    const stats = await plugin.getWritingSessionService().getRangeStats(7, end, scenes);
    const stageMix = buildCurrentStageMix(scenes, book);
    // Not asked for when the report has no name in it.
    let answered = new Map<string, BookCard | null>();
    if (book && hasOldLabel(book) && (shouldIncludeField('project.title', settings) || shouldIncludeField('project.alias', settings))) {
        answered = await loadBookCards(plugin, [book], { askAgain: true });
    }
    // Read again: another computer's settings can have replaced the book while Community was asked.
    const live = book && plugin.settings.books.find(candidate => candidate.id === book.id);
    // Sharing details show the active book's name, so no other book's name goes out unseen.
    const named = live && live.id === getActiveBook(plugin.settings)?.id && !isHiddenOnCommunity(live.id);
    const title = named ? reportName(plugin, live, answered) : undefined;

    const fieldManifest: CommunitySharePreviewBuild['fieldManifest'] = {};
    const payload: Record<string, unknown> = {};
    for (const key of COMMUNITY_SHARE_FIELD_KEYS) {
        const meta = FIELD_META[key];
        const enabled = shouldIncludeField(key, settings);
        fieldManifest[key] = {
            enabled,
            tier: meta.tier,
            precision: meta.precision,
            public: settings.audience === 'public',
            sensitive: meta.sensitive === true
        };
        if (!enabled) continue;
        const value = buildFieldValue(key, title, stats, stageMix);
        if (value !== undefined && value !== null && value !== '') {
            payload[key] = value;
        }
    }

    const redactionManifest = {};
    const reportPeriod = { start_date: start, end_date: end };
    const payloadHash = await canonicalHash({
        payload,
        field_manifest: fieldManifest,
        redaction_manifest: redactionManifest,
        tier: settings.tier,
        audience: settings.audience,
        profile_id: settings.connection.profileId ?? '',
        project_id: settings.connection.projectId ?? '',
        report_period: reportPeriod,
        schema_version: COMMUNITY_SHARE_REPORT_SCHEMA_VERSION
    });
    const previewHash = await canonicalHash({
        payload_hash: payloadHash,
        field_manifest: fieldManifest,
        redaction_manifest: redactionManifest,
        tier: settings.tier,
        audience: settings.audience,
        report_period: reportPeriod,
        schema_version: COMMUNITY_SHARE_REPORT_SCHEMA_VERSION
    });

    const included = Object.keys(payload).length;
    return {
        payload,
        fieldManifest,
        redactionManifest,
        reportPeriod,
        payloadHash,
        previewHash,
        summary: `${included} public field${included === 1 ? '' : 's'} ready for review.`,
        bookId: book?.id
    };
}
