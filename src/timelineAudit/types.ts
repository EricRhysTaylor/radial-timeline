/*
 * Radial Timeline (tm) Plugin for Obsidian
 * Copyright (c) 2025 Eric Rhys Taylor
 * Licensed under a Source-Available, Non-Commercial License. See LICENSE file for details.
 *
 * Timeline Date Audit - Core Types
 */

import type { BatchStopReason } from '../ai/runtime/batchGuard';
import type { TFile } from 'obsidian';
import type { WhenConfidence, WhenSource } from '../timelineRepair/types';
import type { SceneClock } from '../utils/sceneClock';

/**
 * What a finding says about a scene's date.
 *
 * The first three are found without AI and are facts: the date cannot be
 * read, the scene is dated before the one ahead of it in the book, or the
 * text names a different date. The rest come only from the AI scan, which
 * reads the scene's wording.
 */
export type TimelineAuditIssueType =
    | 'invalid_when'
    | 'out_of_order'
    | 'date_in_text'
    | 'time_of_day_conflict'
    | 'relative_order_conflict'
    | 'continuity_conflict'
    | 'ambiguous_time_signal'
    | 'insufficient_evidence';

export type TimelineAuditEvidenceTier = 'direct' | 'strong_inference' | 'ambiguous';

export type TimelineAuditEvidenceSource = 'summary' | 'synopsis' | 'body' | 'ai';

export type TimelineAuditDetectionSource = 'deterministic' | 'ai';

export type TimelineAuditStatus = 'aligned' | 'undated' | 'warning' | 'contradiction';

/** `apply`: the author accepted the suggested date. `keep`: the scene's date stays as it is. */
export type TimelineAuditReviewAction = 'apply' | 'keep';

/** Which scenes an AI scan reads: every scene, or the ones the audit flagged. */
export type TimelineAuditAiScopeMode = 'manuscript' | 'flagged';

export type TimelineAuditAiTimelineRole = 'mainline' | 'flashback' | 'flash_forward' | 'parallel' | 'unclear';

/**
 * The scenes an AI scan reads. `manuscript` reads every scene; `flagged`
 * carries the exact vault paths to read.
 */
export interface TimelineAuditAiScope {
    mode: TimelineAuditAiScopeMode;
    paths?: string[];
}

export interface TimelineAuditAiRunSummary {
    stopReason?: BatchStopReason;
    scopeMode: TimelineAuditAiScopeMode;
    requested: number;
    checked: number;
    suggestions: number;
    failed: number;
}

export interface TimelineAuditSceneInput {
    file: TFile;
    sceneId: string;
    title: string;
    path: string;
    manuscriptOrderIndex: number;
    rawWhen: string | null;
    /** The When as written, on the scene's own clock: what its text and time of day are read against. */
    parsedWhen: Date | null;
    whenParseIssue: 'missing_when' | 'invalid_when' | null;
    /** The book's home clock at the scene's real moment (where the scaffold places it): flashbacks are found on it. */
    homeWhen: Date | null;
    /** How the When is placed in time: its real moment, for order. Null when the scene isn't placed. */
    clock: SceneClock | null;
    summary: string;
    synopsis: string;
    /** The scene's whole text, without its frontmatter. */
    body: string;
}

export interface TimelineAuditEvidence {
    source: TimelineAuditEvidenceSource;
    detectionSource: TimelineAuditDetectionSource;
    tier: TimelineAuditEvidenceTier;
    snippet: string;
}

export interface TimelineAuditIssue {
    type: TimelineAuditIssueType;
    severity: 'warning' | 'contradiction';
    tier: TimelineAuditEvidenceTier;
    detectionSource: TimelineAuditDetectionSource;
    summary: string;
}

export interface TimelineAuditSuggestion {
    when: Date;
    dateOnly?: boolean;
    confidence: WhenConfidence;
    provenance: WhenSource;
    reason: string;
    source: TimelineAuditDetectionSource;
}

export interface TimelineAuditFinding {
    file: TFile;
    sceneId: string;
    title: string;
    path: string;
    manuscriptOrderIndex: number;
    currentWhenRaw: string | null;
    currentWhen: Date | null;
    whenParseIssue: 'missing_when' | 'invalid_when' | null;
    /** The When is written on another world's calendar: the audit offers no Earth date to replace it. */
    worldCalendar?: boolean;
    /** Where the AI scan places the scene in the story, in its own words. */
    aiTimelinePosition: string | null;
    status: TimelineAuditStatus;
    issues: TimelineAuditIssue[];
    evidence: TimelineAuditEvidence[];
    rationale: string;
    suggestedWhen: Date | null;
    suggestedDateOnly?: boolean;
    suggestedConfidence: WhenConfidence | null;
    suggestedProvenance: WhenSource | null;
    reviewAction: TimelineAuditReviewAction;
    aiSuggested: boolean;
    /** True when this scene returned a valid response in the latest AI pass. */
    aiChecked?: boolean;
    aiTimelineRole?: TimelineAuditAiTimelineRole | null;
}

export interface TimelineAuditStats {
    totalScenes: number;
    aligned: number;
    warnings: number;
    contradictions: number;
    missingWhen: number;
}

export interface TimelineAuditResult {
    findings: TimelineAuditFinding[];
    stats: TimelineAuditStats;
    aiRunSummary?: TimelineAuditAiRunSummary;
}

export interface TimelineAuditPipelineConfig {
    runAiInference: boolean;
    aiScope?: TimelineAuditAiScope;
}

export interface TimelineAuditAiResponse {
    rationale: string;
    evidenceQuotes: string[];
    issueType?: TimelineAuditIssueType;
    evidenceTier: TimelineAuditEvidenceTier;
    writtenTimelinePosition: string;
    timelineRole: TimelineAuditAiTimelineRole;
    suggestedWhen: string;
    confidence: WhenConfidence;
}

export interface TimelineAuditCallbacks {
    activityJobId?: number;
    isStale?: () => boolean;
    onStageChange?: (stage: 'deterministic' | 'ai' | 'complete') => void;
    onAiQueue?: (total: number) => void;
    onAiProgress?: (current: number, total: number, sceneName: string) => void;
    abortSignal?: AbortSignal;
}
