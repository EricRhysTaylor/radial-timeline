/*
 * Radial Timeline (tm) Plugin for Obsidian
 * Copyright (c) 2025 Eric Rhys Taylor
 * Licensed under a Source-Available, Non-Commercial License. See LICENSE file for details.
 *
 * Timeline Date Audit - Audit Pipeline
 *
 * Without AI the audit reports three things it can know for certain: a date
 * it cannot read, a scene dated before the one ahead of it in the book, and a
 * different full date written in the scene's text. It does not interpret
 * wording ("the next morning", "that evening"): a phrase can describe
 * something a character remembers, and guessing from it raised false alarms
 * on correctly dated books. Reading the wording is the AI scan's job.
 */

import type { Vault } from 'obsidian';
import type RadialTimelinePlugin from '../main';
import { AiBatchGuard, batchFailureFromError, type BatchFailure } from '../ai/runtime/batchGuard';
import { getAIClient } from '../ai/runtime/aiClient';
import { featureRequiredCapabilities } from '../ai/runtime/featureCapabilities';
import type { AIProviderId, Capability } from '../ai/types';
import { calendarDayDelta, dateClock, parseWhenField, formatWhenDate, PROSE_ERA_SOURCE, PROSE_YEAR_SOURCE, proseDateWhen, splitWhenEra } from '../utils/date';
import { utcWallClock, wallClockAsUtc, wallClockToMoment } from '../utils/timeZones';
import { calendarWorld, sameSceneClock, sceneClockPlace, worldWhenWhere, zoneCity } from '../utils/sceneClockLabel';
import type { SceneClock } from '../utils/sceneClock';
import { whenTextHasClock } from '../utils/whenFormat';
import { t } from '../i18n';
import { findFlashbacks } from '../timelineRepair/flashbacks';
import { loadScopedSceneNotes, type SharedSceneNote } from '../timeline/sharedSceneNotes';
import type {
    TimelineAuditAiResponse,
    TimelineAuditAiRunSummary,
    TimelineAuditAiScope,
    TimelineAuditCallbacks,
    TimelineAuditDetectionSource,
    TimelineAuditEvidence,
    TimelineAuditEvidenceSource,
    TimelineAuditEvidenceTier,
    TimelineAuditFinding,
    TimelineAuditIssue,
    TimelineAuditIssueType,
    TimelineAuditPipelineConfig,
    TimelineAuditResult,
    TimelineAuditSceneInput,
    TimelineAuditStatus,
    TimelineAuditSuggestion
} from './types';

interface WorkingFinding extends TimelineAuditFinding {
    notes: string[];
}

/** AI findings of these kinds are contradictions when the AI is not merely guessing; everything else is a warning. */
const CONTRADICTION_ISSUES = new Set<TimelineAuditIssueType>([
    'time_of_day_conflict',
    'relative_order_conflict'
]);

// A written era (`1184-06-14 BCE`, `June 14, 44 BC`) stays with the date, so a BCE scene is never read as CE.
const WRITTEN_DATE_PATTERNS: Array<{ pattern: RegExp; extract: (match: RegExpMatchArray) => string | null }> = [
    {
        pattern: new RegExp(String.raw`\b(\d{4})-(\d{1,2})-(\d{1,2})\b` + PROSE_ERA_SOURCE, 'gi'),
        extract: (m) => proseDateWhen(m[1], m[2], m[3], m[4])
    },
    {
        pattern: new RegExp(String.raw`\b(January|February|March|April|May|June|July|August|September|October|November|December)\s+(\d{1,2})(?:st|nd|rd|th)?,?\s+` + PROSE_YEAR_SOURCE + PROSE_ERA_SOURCE, 'gi'),
        extract: (m) => proseDateWhen(m[3], monthNameToIndex(m[1]), m[2], m[4])
    }
];

function monthNameToIndex(name: string): string {
    const index = [
        'january',
        'february',
        'march',
        'april',
        'may',
        'june',
        'july',
        'august',
        'september',
        'october',
        'november',
        'december'
    ].indexOf(name.toLowerCase());
    return String(index + 1).padStart(2, '0');
}

function addIssue(
    finding: WorkingFinding,
    type: TimelineAuditIssueType,
    detectionSource: TimelineAuditDetectionSource,
    tier: TimelineAuditEvidenceTier,
    summary: string
): void {
    if (finding.issues.some((issue) => issue.type === type && issue.summary === summary)) return;

    const severity: TimelineAuditIssue['severity'] = CONTRADICTION_ISSUES.has(type) && tier !== 'ambiguous'
        ? 'contradiction'
        : 'warning';

    finding.issues.push({
        type,
        severity,
        tier,
        detectionSource,
        summary
    });
    finding.notes.push(summary);
}

function addEvidence(
    finding: WorkingFinding,
    evidence: TimelineAuditEvidence
): void {
    if (finding.evidence.some((item) => item.source === evidence.source && item.snippet === evidence.snippet)) {
        return;
    }
    finding.evidence.push(evidence);
}

/**
 * Offer a replacement When for a scene. Every suggestion is the author's to
 * accept one scene at a time: a phrase or a date in the text may describe
 * something recalled inside the scene rather than the scene itself, so none is
 * ever accepted in bulk.
 *
 * A high-confidence suggestion already on the finding stays unless
 * `replaceExisting` is set (the AI scan sets it).
 */
function setSuggestion(
    finding: WorkingFinding,
    suggestion: TimelineAuditSuggestion,
    replaceExisting = false
): void {
    if (finding.suggestedWhen && finding.suggestedConfidence === 'high' && !replaceExisting) return;
    // An Earth date would replace a When the author wrote on another world's calendar.
    if (finding.worldCalendar) return;
    finding.suggestedWhen = suggestion.when;
    finding.suggestedDateOnly = suggestion.dateOnly;
    finding.suggestedConfidence = suggestion.confidence;
    finding.suggestedProvenance = suggestion.provenance;
    finding.aiSuggested = suggestion.source === 'ai';
    finding.notes.push(suggestion.reason);
}

function createWorkingFinding(input: TimelineAuditSceneInput): WorkingFinding {
    return {
        file: input.file,
        sceneId: input.sceneId,
        title: input.title,
        path: input.path,
        manuscriptOrderIndex: input.manuscriptOrderIndex,
        currentWhenRaw: input.rawWhen,
        currentWhen: input.parsedWhen,
        whenParseIssue: input.whenParseIssue,
        ...(input.clock?.worldWhen ? { worldCalendar: true } : {}),
        aiTimelinePosition: null,
        status: 'aligned',
        issues: [],
        evidence: [],
        rationale: '',
        suggestedWhen: null,
        suggestedConfidence: null,
        suggestedProvenance: null,
        reviewAction: 'keep',
        aiSuggested: false,
        aiChecked: false,
        aiTimelineRole: null,
        notes: []
    };
}

// ============================================================================
// Checks without AI
// ============================================================================

/** A When that is written but cannot be read as a date. */
function checkUnreadableDate(finding: WorkingFinding, input: TimelineAuditSceneInput): void {
    if (input.whenParseIssue !== 'invalid_when') return;
    addIssue(finding, 'invalid_when', 'deterministic', 'direct',
        t('ui.auditPipeline.unreadableWhen', { raw: input.rawWhen ?? '' })); // SAFE: an invalid When always has its raw text
}

/** A full date found in a scene's text, with the words around it. */
interface WrittenDate {
    when: Date;
    source: TimelineAuditEvidenceSource;
    snippet: string;
}

/** The match with up to this many characters of the text on each side, so the author sees how the date is used. */
const SNIPPET_CONTEXT_CHARS = 60;

function findWrittenDates(text: string, source: TimelineAuditEvidenceSource): WrittenDate[] {
    const dates: WrittenDate[] = [];
    for (const { pattern, extract } of WRITTEN_DATE_PATTERNS) {
        for (const match of text.matchAll(pattern)) {
            const raw = extract(match);
            const when = raw ? parseWhenField(raw) : null;
            if (!when) continue;
            const start = Math.max(0, match.index - SNIPPET_CONTEXT_CHARS);
            const end = Math.min(text.length, match.index + match[0].length + SNIPPET_CONTEXT_CHARS);
            const words = text.slice(start, end).replace(/\s+/g, ' ').trim();
            dates.push({
                when,
                source,
                snippet: `${start > 0 ? '…' : ''}${words}${end < text.length ? '…' : ''}`
            });
        }
    }
    return dates;
}

/**
 * The scene's text names a full date, and no date it names is the scene's own
 * day. A scene whose text also names its own date is not flagged: the other
 * dates in it are then about something else.
 *
 * The first date found becomes a suggestion the author can accept. It keeps
 * the scene's clock time, or stays a day when the scene's date has no time.
 */
function checkDateInText(finding: WorkingFinding, input: TimelineAuditSceneInput): void {
    const sceneWhen = input.parsedWhen;
    if (!sceneWhen) return;

    const written = [
        ...findWrittenDates(input.summary, 'summary'),
        ...findWrittenDates(input.synopsis, 'synopsis'),
        ...findWrittenDates(input.body, 'body')
    ];
    if (written.length === 0) return;
    if (written.some(date => calendarDayDelta(sceneWhen, date.when) === 0)) return;

    const first = written[0];
    const hasClock = whenTextHasClock(input.rawWhen ?? ''); // SAFE: a parsed When always has its raw text
    const suggested = new Date(first.when);
    if (hasClock) suggested.setHours(sceneWhen.getHours(), sceneWhen.getMinutes(), 0, 0);

    addIssue(finding, 'date_in_text', 'deterministic', 'direct',
        t('ui.auditPipeline.textNamesAnotherDate', { date: formatWhenDate(first.when), when: String(input.rawWhen) }));
    addEvidence(finding, { source: first.source, detectionSource: 'deterministic', tier: 'direct', snippet: first.snippet });
    setSuggestion(finding, {
        when: suggested,
        dateOnly: !hasClock,
        confidence: 'med',
        provenance: 'keyword',
        reason: '',
        source: 'deterministic'
    });
}

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * When a scene happens, in real moments, from `start` up to `end`. A When with
 * a clock time is that instant. A date with no time is the whole day on the
 * scene's own clock: midnight to midnight where the scene is. On a world's
 * calendar that day is the world's own: one sol from its midnight.
 */
function sceneSpan(input: TimelineAuditSceneInput): { start: number; end: number } | null {
    const clock = input.clock;
    if (!clock) return null;
    if (clock.worldWhen) {
        if (clock.worldWhen.hasTime) return { start: clock.moment, end: clock.moment + 1 };
        // A date with no time is placed at the middle of its sol (worldWhenMoment).
        const half = clock.worldWhen.solMs / 2;
        return { start: clock.moment - half, end: clock.moment + half };
    }
    if (whenTextHasClock(input.rawWhen ?? '')) return { start: clock.moment, end: clock.moment + 1 }; // SAFE: a placed When always has its raw text
    const midnight = { ...dateClock(clock.local), hour: 0, minute: 0, second: 0 };
    const nextMidnight = utcWallClock(wallClockAsUtc(midnight) + DAY_MS);
    return { start: wallClockToMoment(midnight, clock.zone), end: wallClockToMoment(nextMidnight, clock.zone) };
}

/**
 * A When as the audit says it: with where it is written when the scene it is set
 * beside is on another clock, "… in Rome" on Earth or "… at Tharsis Gate on
 * Mars" on a world's calendar.
 */
function whenForComparison(input: TimelineAuditSceneInput, other: TimelineAuditSceneInput): string {
    const raw = String(input.rawWhen);
    if (!input.clock || !other.clock || sameSceneClock(input.clock, other.clock)) return raw;
    const world = calendarWorld(input.clock);
    if (world) return worldWhenWhere(raw, world);
    const place = earthPlace(input.clock);
    return place ? t('ui.auditPipeline.whenInPlace', { when: raw, place }) : raw;
}

/**
 * Where an Earth date is read. An Earth date in a world Time zone is on its Earth
 * clock: that clock's city, or no place on the floating clock (never "Earth").
 */
function earthPlace(clock: SceneClock): string {
    return clock.world ? zoneCity(clock.zone) : sceneClockPlace({ clock });
}

/**
 * A scene that happens before the dated scene ahead of it in the book. Undated
 * scenes are stepped over, and a flashback on either side is expected to jump.
 *
 * Scenes are compared by their real moments, each When read on its own clock:
 * 10:15 PM in Rome comes before 4:00 PM the same day in Minneapolis. A date
 * with no time is the whole day where the scene is, and a scene during that
 * day is not "before" it.
 */
function checkBookOrder(inputs: TimelineAuditSceneInput[], findingMap: Map<string, WorkingFinding>): void {
    const inBookOrder = inputs.slice().sort((a, b) => a.manuscriptOrderIndex - b.manuscriptOrderIndex);
    // Found on the home clock, as the scaffold finds them, so both tools agree on what is a flashback.
    const flashbacks = findFlashbacks(inBookOrder.map(input => input.homeWhen));

    let previous: { input: TimelineAuditSceneInput; span: { start: number; end: number }; isFlashback: boolean } | null = null;
    for (let index = 0; index < inBookOrder.length; index++) {
        const input = inBookOrder[index];
        const span = sceneSpan(input);
        if (!span) continue;
        const isFlashback = flashbacks[index] !== null;

        if (previous && !isFlashback && !previous.isFlashback) {
            const isBefore = span.end <= previous.span.start;
            const finding = findingMap.get(input.path);
            if (isBefore && finding) {
                addIssue(finding, 'out_of_order', 'deterministic', 'direct',
                    t('ui.auditPipeline.datedBeforePrevious', {
                        when: whenForComparison(input, previous.input),
                        previous: previous.input.title,
                        previousWhen: whenForComparison(previous.input, input)
                    }));
            }
        }
        previous = { input, span, isFlashback };
    }
}

/**
 * A scene's When for the prompt. In a book whose scenes are on more than one
 * clock, each When is followed by the clock it is written on (`2026-06-10 22:15
 * (Rome local time)`, `Sol Year 30, Aries 26, 16:00 (Tharsis Gate local time on
 * Mars)`), so the AI reads every time of day where it happens.
 */
function promptWhen(input: TimelineAuditSceneInput, unset: string, zoned: boolean): string {
    const raw = input.rawWhen ?? unset;
    if (!zoned || !input.rawWhen || !input.clock) return raw;
    const world = calendarWorld(input.clock);
    if (world) return `${raw} (${world.zone} local time on ${world.world})`;
    const place = earthPlace(input.clock);
    return place ? `${raw} (${place} local time)` : raw;
}

/** True when the book has scenes on more than one clock: away from home, or on a world's calendar. */
function hasSeveralClocks(inputs: TimelineAuditSceneInput[]): boolean {
    return inputs.some(input => input.clock?.away === true || (!!input.clock && calendarWorld(input.clock) !== null));
}

function compactNeighborEvidence(input: TimelineAuditSceneInput | null, zoned: boolean): string {
    if (!input) return 'N/A';
    const evidence = input.synopsis.trim() || input.summary.trim() || 'No synopsis or summary.'; // SAFE: prompt copy explicitly identifies absent neighbor context
    const compact = evidence.replace(/\s+/g, ' ');
    const clipped = compact.length > 900 ? `${compact.slice(0, 899).trimEnd()}…` : compact;
    return `${input.title} | current When: ${promptWhen(input, 'Unset', zoned)} | ${clipped}`;
}

function buildManuscriptNarrativeMap(inputs: TimelineAuditSceneInput[], zoned: boolean): string {
    return inputs
        .slice()
        .sort((a, b) => a.manuscriptOrderIndex - b.manuscriptOrderIndex)
        .map(input => `${input.manuscriptOrderIndex + 1}. ${input.title} | provisional When: ${promptWhen(input, 'Unset', zoned)}`)
        .join('\n');
}

export function buildTimelineAuditAiPrompt(
    input: TimelineAuditSceneInput,
    previousNarrative: TimelineAuditSceneInput | null,
    nextNarrative: TimelineAuditSceneInput | null,
    manuscriptInputs: TimelineAuditSceneInput[]
): string {
    // Only a book with scenes on more than one clock hears about clocks, so every other book's prompt is unchanged.
    const zoned = hasSeveralClocks([input, ...manuscriptInputs]);
    const provisionalWhen = promptWhen(input, 'Missing', zoned); // SAFE: prompt must label a genuinely missing provisional date
    const summary = input.summary || 'N/A'; // SAFE: prompt must label an absent optional scene summary
    const synopsis = input.synopsis || 'N/A'; // SAFE: prompt must label an absent optional scene synopsis
    const body = input.body.trim() || 'N/A'; // SAFE: prompt must label an empty scene body
    // Only a book with BCE dates hears about eras, so every other book's prompt is unchanged.
    const bceBook = [input, ...manuscriptInputs].some(entry => typeof entry.rawWhen === 'string' && splitWhenEra(entry.rawWhen).era === 'BCE');
    const eraRule = bceBook ? ' This book has years before the common era: write BCE after any such date (1184-06-14 BCE, 1184-06-14 20:00 BCE).' : '';
    const clockRule = zoned ? ' Each When is local time where its scene happens, named after it. Write suggestedWhen in this scene\'s own local time, without the place.' : '';
    return `You are reconstructing a fiction manuscript chronology scene by scene.

The current YAML When may be a rough scaffold. Treat it as provisional evidence, not truth. Read the manuscript evidence and decide whether this scene is mainline action, a flashback, a flash-forward, parallel action, or unclear. Infer an updated timestamp only when the text and neighboring narrative scenes support one. Preserve uncertainty instead of inventing precision.

An unset When is valid. Chronologue places undated scenes with the preceding dated scene in their book’s narrative order; this is display order only, not evidence that they share a date or elapsed-time interval. Do not report a missing date alone as an issue. Leave suggestedWhen empty unless the manuscript supports a calendar date; do not invent a clock time for day-only evidence.

Manuscript narrative map (all dates are provisional):
${buildManuscriptNarrativeMap(manuscriptInputs, zoned)}

Current narrative position: ${input.manuscriptOrderIndex + 1} of ${manuscriptInputs.length}
Current scene: ${input.title}
Current provisional YAML When: ${provisionalWhen}

Previous scene in narrative order:
${compactNeighborEvidence(previousNarrative, zoned)}

Next scene in narrative order:
${compactNeighborEvidence(nextNarrative, zoned)}

Current scene summary:
${summary}

Current scene synopsis:
${synopsis}

Current scene manuscript text:
${body}

Check all of the following:
- explicit dates, ages, elapsed time, day names, seasons, and time of day;
- continuity with the previous and next narrative scenes;
- memories, dreams, backstory, flashbacks, flash-forwards, and parallel action;
- whether the provisional When puts the scene in the wrong era, day, order, or time bucket.

Return JSON only. Use an empty string when no issue, position, or timestamp can be supported. suggestedWhen must be YYYY-MM-DD, or YYYY-MM-DD HH:mm when the text also supports a clock time.${eraRule}${clockRule}
{
  "rationale": string,
  "evidenceQuotes": string[],
  "issueType": "time_of_day_conflict" | "relative_order_conflict" | "continuity_conflict" | "ambiguous_time_signal" | "insufficient_evidence" | "",
  "evidenceTier": "direct" | "strong_inference" | "ambiguous",
  "writtenTimelinePosition": string,
  "timelineRole": "mainline" | "flashback" | "flash_forward" | "parallel" | "unclear",
  "suggestedWhen": string,
  "confidence": "high" | "med" | "low"
}`;
}

/**
 * JSON schema for the TimelineAuditAI per-scene response. Exported so the
 * strict-schema test in src/ai/prompts/strictSchemas.test.ts can assert
 * OpenAI structured-output compatibility (additionalProperties: false +
 * required covers every property key). The previous inline definition
 * had only 2 of 7 fields in required and no additionalProperties, which
 * would silently break OpenAI strict mode.
 */
export function getTimelineAuditAiResponseSchema(): Record<string, unknown> {
    return {
        type: 'object',
        additionalProperties: false,
        properties: {
            rationale: { type: 'string' },
            evidenceQuotes: { type: 'array', items: { type: 'string' } },
            issueType: {
                type: 'string',
                enum: [
                    'time_of_day_conflict',
                    'relative_order_conflict',
                    'continuity_conflict',
                    'ambiguous_time_signal',
                    'insufficient_evidence',
                    ''
                ]
            },
            evidenceTier: { type: 'string', enum: ['direct', 'strong_inference', 'ambiguous'] },
            writtenTimelinePosition: { type: 'string' },
            timelineRole: { type: 'string', enum: ['mainline', 'flashback', 'flash_forward', 'parallel', 'unclear'] },
            suggestedWhen: { type: 'string' },
            confidence: { type: 'string', enum: ['high', 'med', 'low'] }
        },
        required: [
            'rationale',
            'evidenceQuotes',
            'issueType',
            'evidenceTier',
            'writtenTimelinePosition',
            'timelineRole',
            'suggestedWhen',
            'confidence'
        ]
    };
}

export function parseAuditAiResponse(content: string): TimelineAuditAiResponse | null {
    try {
        let json = content.trim();
        const fenced = json.match(/```(?:json)?\s*([\s\S]*?)```/);
        if (fenced) {
            json = fenced[1].trim();
        }
        const parsed = JSON.parse(json) as Record<string, unknown>;
        if (!parsed || typeof parsed.rationale !== 'string') return null;

        const issueTypes = new Set<TimelineAuditIssueType>([
            'time_of_day_conflict',
            'relative_order_conflict',
            'continuity_conflict',
            'ambiguous_time_signal',
            'insufficient_evidence'
        ]);
        const evidenceTiers = new Set<TimelineAuditEvidenceTier>(['direct', 'strong_inference', 'ambiguous']);
        const timelineRoles = new Set<TimelineAuditAiResponse['timelineRole']>([
            'mainline',
            'flashback',
            'flash_forward',
            'parallel',
            'unclear'
        ]);
        const confidenceValues = new Set<TimelineAuditAiResponse['confidence']>(['high', 'med', 'low']);
        const issueType = typeof parsed.issueType === 'string' && issueTypes.has(parsed.issueType as TimelineAuditIssueType)
            ? parsed.issueType as TimelineAuditIssueType
            : undefined;

        return {
            rationale: parsed.rationale,
            evidenceQuotes: Array.isArray(parsed.evidenceQuotes)
                ? parsed.evidenceQuotes.filter((quote): quote is string => typeof quote === 'string')
                : [],
            issueType,
            evidenceTier: typeof parsed.evidenceTier === 'string'
                && evidenceTiers.has(parsed.evidenceTier as TimelineAuditEvidenceTier)
                ? parsed.evidenceTier as TimelineAuditEvidenceTier
                : 'ambiguous',
            writtenTimelinePosition: typeof parsed.writtenTimelinePosition === 'string'
                ? parsed.writtenTimelinePosition
                : '',
            timelineRole: typeof parsed.timelineRole === 'string'
                && timelineRoles.has(parsed.timelineRole as TimelineAuditAiResponse['timelineRole'])
                ? parsed.timelineRole as TimelineAuditAiResponse['timelineRole']
                : 'unclear',
            suggestedWhen: typeof parsed.suggestedWhen === 'string' ? parsed.suggestedWhen : '',
            confidence: typeof parsed.confidence === 'string'
                && confidenceValues.has(parsed.confidence as TimelineAuditAiResponse['confidence'])
                ? parsed.confidence as TimelineAuditAiResponse['confidence']
                : 'low'
        };
    } catch {
        return null;
    }
}

export function getTimelineAuditAiRequiredCapabilities(provider: AIProviderId): Capability[] {
    if (provider === 'ollama') return ['jsonStrict'];
    return featureRequiredCapabilities('TimelineAuditAI');
}

export function selectTimelineAuditAiInputs(
    inputs: TimelineAuditSceneInput[],
    scope: TimelineAuditAiScope | undefined
): TimelineAuditSceneInput[] {
    const inNarrativeOrder = inputs.slice().sort((a, b) => a.manuscriptOrderIndex - b.manuscriptOrderIndex);
    if (!scope || scope.mode === 'manuscript') return inNarrativeOrder;

    const selectedPaths = new Set(scope.paths ?? []); // SAFE: non-manuscript scope without paths intentionally selects no scenes
    return inNarrativeOrder.filter(input => selectedPaths.has(input.path));
}

async function runAiInference(
    plugin: RadialTimelinePlugin,
    inputs: TimelineAuditSceneInput[],
    findingMap: Map<string, WorkingFinding>,
    callbacks: TimelineAuditCallbacks,
    scope: TimelineAuditAiScope | undefined
): Promise<TimelineAuditAiRunSummary> {
    const allNarrativeInputs = inputs.slice().sort((a, b) => a.manuscriptOrderIndex - b.manuscriptOrderIndex);
    const aiCandidates = selectTimelineAuditAiInputs(allNarrativeInputs, scope);
    const summary: TimelineAuditAiRunSummary = {
        scopeMode: scope?.mode ?? 'manuscript', // SAFE: omitted AI scope is the documented whole-manuscript mode
        requested: aiCandidates.length,
        checked: 0,
        suggestions: 0,
        failed: 0
    };

    callbacks.onAiQueue?.(aiCandidates.length);
    if (aiCandidates.length === 0) return summary;

    const aiClient = getAIClient(plugin);
    const aiSettings = plugin.settings.aiSettings;
    if (!aiSettings) {
        throw new Error(t('ui.auditPipeline.aiSettingsRequired'));
    }

    const guard = new AiBatchGuard();
    const shouldAbort = () => callbacks.abortSignal?.aborted === true || callbacks.isStale?.() === true;
    const fail = (failure: BatchFailure) => {
        summary.failed++;
        const reason = guard.recordFailure(failure);
        if (reason) summary.stopReason = reason;
    };
    for (let index = 0; index < aiCandidates.length; index += 1) {
        if (summary.stopReason || shouldAbort()) break;
        const input = aiCandidates[index];
        const narrativeIndex = allNarrativeInputs.findIndex(candidate => candidate.path === input.path);
        const previous = narrativeIndex > 0 ? allNarrativeInputs[narrativeIndex - 1] : null;
        const next = narrativeIndex >= 0 && narrativeIndex < allNarrativeInputs.length - 1 ? allNarrativeInputs[narrativeIndex + 1] : null;
        const finding = findingMap.get(input.path);
        if (!finding) continue;

        callbacks.onAiProgress?.(index + 1, aiCandidates.length, input.title);
        if (shouldAbort()) break;

        try {
            const run = await aiClient.run({
                feature: 'TimelineAuditAI',
                activityJobId: callbacks.activityJobId,
                shouldAbort,
                task: 'TimelineDiagnosis',
                requiredCapabilities: getTimelineAuditAiRequiredCapabilities(aiSettings.provider),
                featureModeInstructions: 'Reconstruct fiction-scene chronology conservatively from manuscript evidence. Treat scaffolded dates as provisional and prefer uncertainty over invented precision.',
                userInput: buildTimelineAuditAiPrompt(input, previous, next, allNarrativeInputs),
                returnType: 'json',
                responseSchema: getTimelineAuditAiResponseSchema(),
                overrides: {
                    temperature: 0.2,
                    jsonStrict: true,
                    maxOutputMode: 'auto',
                    reasoningDepth: 'standard'
                }
            });

            if (shouldAbort()) break;
            if (run.aiStatus !== 'success' || !run.content) {
                fail(run);
                continue;
            }

            const parsed = parseAuditAiResponse(run.content);
            if (!parsed) {
                fail({ aiStatus: 'rejected', aiReason: 'invalid_response' });
                continue;
            }

            guard.recordSuccess();
            finding.aiChecked = true;
            finding.aiTimelineRole = parsed.timelineRole;
            summary.checked += 1;
            finding.notes.push(parsed.rationale);

            for (const quote of parsed.evidenceQuotes) {
                addEvidence(finding, {
                    source: 'ai',
                    detectionSource: 'ai',
                    tier: parsed.evidenceTier,
                    snippet: quote
                });
            }

            if (parsed.issueType) {
                addIssue(
                    finding,
                    parsed.issueType,
                    'ai',
                    parsed.evidenceTier,
                    parsed.rationale
                );
            }

            if (parsed.writtenTimelinePosition) {
                finding.aiTimelinePosition = parsed.writtenTimelinePosition;
            }

            if (parsed.suggestedWhen) {
                const suggestedWhen = parseWhenField(parsed.suggestedWhen);
                if (suggestedWhen) {
                    const suggestionDiffers = !finding.currentWhen
                        || suggestedWhen.getTime() !== finding.currentWhen.getTime();
                    if (suggestionDiffers) {
                        setSuggestion(finding, {
                            when: suggestedWhen,
                            dateOnly: /^\d{4}-\d{2}-\d{2}$/.test(splitWhenEra(parsed.suggestedWhen).body),
                            confidence: parsed.confidence,
                            provenance: 'ai',
                            reason: parsed.rationale,
                            source: 'ai'
                        }, true);
                        summary.suggestions += 1;
                        if (!parsed.issueType) {
                            addIssue(
                                finding,
                                'ambiguous_time_signal',
                                'ai',
                                parsed.evidenceTier,
                                parsed.rationale
                            );
                        }
                    }
                }
            }
        } catch (error) {
            if (shouldAbort()) break;
            fail(batchFailureFromError(error));
        }
    }

    return summary;
}

function finalizeFinding(finding: WorkingFinding): TimelineAuditFinding {
    const { notes, ...base } = finding;
    let status: TimelineAuditStatus = finding.whenParseIssue === 'missing_when' ? 'undated' : 'aligned';
    if (finding.issues.some((issue) => issue.severity === 'contradiction')) {
        status = 'contradiction';
    } else if (finding.issues.length > 0) {
        status = 'warning';
    }

    return {
        ...base,
        status,
        rationale: notes.filter(Boolean).join(' ')
    };
}

export async function buildTimelineAuditSceneInputs(
    plugin: RadialTimelinePlugin,
    vault: Vault = plugin.app.vault
): Promise<TimelineAuditSceneInput[]> {
    const sceneNotes = await loadScopedSceneNotes(plugin, vault);
    return sceneNotes.map(sharedSceneNoteToAuditInput);
}

/** One scene as the audit reads it: its When on its own clock, and its real moment. */
export function sharedSceneNoteToAuditInput(scene: SharedSceneNote): TimelineAuditSceneInput {
    return {
        file: scene.file,
        sceneId: scene.sceneId,
        title: scene.title,
        path: scene.path,
        manuscriptOrderIndex: scene.manuscriptOrderIndex,
        rawWhen: scene.rawWhen,
        parsedWhen: scene.parsedWhen,
        whenParseIssue: scene.whenParseIssue,
        homeWhen: scene.homeWhen,
        clock: scene.clock,
        summary: scene.summary,
        synopsis: scene.synopsis,
        body: scene.body
    };
}

export async function runTimelineAuditFromInputs(
    inputs: TimelineAuditSceneInput[],
    config: TimelineAuditPipelineConfig,
    plugin?: RadialTimelinePlugin,
    callbacks: TimelineAuditCallbacks = {}
): Promise<TimelineAuditResult> {
    const workingFindings = new Map<string, WorkingFinding>();
    let aiRunSummary: TimelineAuditAiRunSummary | undefined;

    callbacks.onStageChange?.('deterministic');
    for (const input of inputs) {
        const finding = createWorkingFinding(input);
        workingFindings.set(input.path, finding);
        checkUnreadableDate(finding, input);
        checkDateInText(finding, input);
    }
    checkBookOrder(inputs, workingFindings);

    if (config.runAiInference && plugin && !callbacks.abortSignal?.aborted) {
        callbacks.onStageChange?.('ai');
        aiRunSummary = await runAiInference(plugin, inputs, workingFindings, callbacks, config.aiScope);
    }

    callbacks.onStageChange?.('complete');
    return buildAuditResult(Array.from(workingFindings.values()).map(finalizeFinding), aiRunSummary);
}

/** Findings in book order, the order an author reads their scenes in. */
function buildAuditResult(
    findings: TimelineAuditFinding[],
    aiRunSummary?: TimelineAuditAiRunSummary
): TimelineAuditResult {
    const sorted = findings.slice().sort((a, b) => a.manuscriptOrderIndex - b.manuscriptOrderIndex);
    return {
        findings: sorted,
        stats: {
            totalScenes: sorted.length,
            aligned: sorted.filter((finding) => finding.status === 'aligned').length,
            warnings: sorted.filter((finding) => finding.status === 'warning').length,
            contradictions: sorted.filter((finding) => finding.status === 'contradiction').length,
            missingWhen: sorted.filter((finding) => finding.whenParseIssue === 'missing_when').length
        },
        aiRunSummary
    };
}

export async function runAuditPipeline(
    plugin: RadialTimelinePlugin,
    config: TimelineAuditPipelineConfig,
    callbacks: TimelineAuditCallbacks = {}
): Promise<TimelineAuditResult> {
    const inputs = await buildTimelineAuditSceneInputs(plugin, plugin.app.vault);
    return runTimelineAuditFromInputs(inputs, config, plugin, callbacks);
}
