/*
 * Radial Timeline (tm) Plugin for Obsidian
 * Copyright (c) 2025 Eric Rhys Taylor
 * Licensed under a Source-Available, Non-Commercial License. See LICENSE file for details.
 *
 * AI jobs for a whole book in one step: Summary refresh, Pulse triplet
 * analysis, Gossamer scoring and Inquiry, written for an AI client the author
 * runs themselves. Prepared from "Prepare AI jobs…", or from a request link
 * the client opens itself (obsidian://radial-timeline-ai-jobs), so the client
 * can prepare a book, answer every job and move on to the next book. The link
 * asks the author to confirm before it changes anything.
 *
 * Inquiry can read scene Summaries, so while Summary jobs for the book are
 * pending its jobs wait (Waiting.json) and are written after the pass that
 * applies the last of them. Written earlier, every Inquiry job would go stale
 * as the Summaries landed, and the client would answer each question twice.
 */

import { Notice, normalizePath, type ObsidianProtocolData } from 'obsidian';
import type RadialTimelinePlugin from '../main';
import { t } from '../i18n';
import { getActiveBook } from '../utils/books';
import type { BookProfile } from '../types/settings';
import { AI_JOBS_DIR, AI_JOBS_WAITING_PATH, listPendingAiJobs, type AiJobScope } from '../ai/jobs/aiJobStore';
import { registerAiJobs } from '../ai/jobs/aiJobIngest';
import { createSummaryRefreshJobHandler, prepareSummaryRefreshJobs } from '../sceneAnalysis/summaryRefreshJobs';
import { createPulseJobHandler, preparePulseJobs } from '../sceneAnalysis/pulseJobs';
import { createGossamerJobHandler, prepareGossamerJobs } from '../gossamer/gossamerJobs';
import { createInquiryJobHandler, prepareInquiryJobs } from '../inquiry/inquiryJobs';
import { GOSSAMER_SIGNAL_METADATA, GOSSAMER_SIGNAL_TYPES, type GossamerSignalType } from '../types/gossamerSignals';
import { PrepareAiJobsModal } from '../modals/PrepareAiJobsModal';
import { confirmWithErtModal } from '../modals/ErtConfirmModal';

export const AI_JOBS_PROTOCOL_ACTION = 'radial-timeline-ai-jobs';

export type InquiryJobScope = 'missing' | 'all';

/** What to prepare for the active book. An absent feature is not prepared. */
export interface AiJobPlan {
    summary?: AiJobScope;
    pulse?: AiJobScope;
    gossamer?: readonly GossamerSignalType[];
    inquiry?: InquiryJobScope;
}

export type AiJobFeatureKey = keyof AiJobPlan;

export type AiJobPrepareOutcome =
    | { feature: AiJobFeatureKey; kind: 'written'; count: number }
    | { feature: AiJobFeatureKey; kind: 'waiting' }
    | { feature: AiJobFeatureKey; kind: 'blocked'; reason: string };

interface WaitingInquiry {
    bookId: string;
    scope: InquiryJobScope;
    /** For the author and the client reading the file. */
    waitingFor: string;
}

const SUMMARY_FEATURE = 'SummaryRefresh';
const WAITING_SCHEMA_VERSION = 1;
/**
 * How long a release of waiting Inquiry jobs waits, at most, for the metadata
 * cache to re-read the Summaries just written (see releaseWaitingJobs).
 */
const METADATA_SETTLE_MS = 2000;

function vaultIo(plugin: RadialTimelinePlugin) {
    return plugin.app.vault.adapter; // SAFE: machine JSON beside the job mailbox; adapter avoids metadata-cache/index races, as aiJobStore does
}

async function readWaiting(plugin: RadialTimelinePlugin): Promise<WaitingInquiry[]> {
    const path = normalizePath(AI_JOBS_WAITING_PATH);
    if (!(await vaultIo(plugin).exists(path))) return [];
    let parsed: unknown;
    try {
        parsed = JSON.parse(await vaultIo(plugin).read(path));
    } catch (error) {
        throw new Error(`${AI_JOBS_WAITING_PATH} is not valid JSON (${error instanceof Error ? error.message : String(error)}). Delete it and prepare Inquiry again.`);
    }
    const record = parsed && typeof parsed === 'object' ? parsed as { schemaVersion?: unknown; inquiry?: unknown } : {};
    const entries = Array.isArray(record.inquiry) ? record.inquiry as Array<Partial<WaitingInquiry>> : null;
    const valid = record.schemaVersion === WAITING_SCHEMA_VERSION && entries?.every(entry =>
        typeof entry?.bookId === 'string' && (entry.scope === 'missing' || entry.scope === 'all') && typeof entry.waitingFor === 'string'
    );
    if (!valid || !entries) throw new Error(`${AI_JOBS_WAITING_PATH} is not a list of waiting Inquiry jobs Radial Timeline wrote. Delete it and prepare Inquiry again.`);
    return entries as WaitingInquiry[];
}

async function writeWaiting(plugin: RadialTimelinePlugin, inquiry: WaitingInquiry[]): Promise<void> {
    const path = normalizePath(AI_JOBS_WAITING_PATH);
    if (inquiry.length === 0) {
        if (await vaultIo(plugin).exists(path)) await vaultIo(plugin).remove(path);
        return;
    }
    await vaultIo(plugin).write(path, JSON.stringify({ schemaVersion: WAITING_SCHEMA_VERSION, inquiry }, null, 2));
}

async function hasPendingSummaryJobs(plugin: RadialTimelinePlugin, book: BookProfile): Promise<boolean> {
    const folder = normalizePath(book.sourceFolder.trim());
    return (await listPendingAiJobs(plugin.app)).some(job =>
        job.feature === SUMMARY_FEATURE && (folder === '/' || job.target.path.startsWith(`${folder}/`))
    );
}

/** The request link's parameters as a plan, or the problem that stops them being read. */
export function parseAiJobRequest(params: Record<string, string | undefined>): { plan: AiJobPlan; book?: string } | { problem: string } {
    const requested = (params.prepare ?? '').split(',').map(part => part.trim().toLowerCase()).filter(Boolean); // SAFE: an absent parameter names nothing, and is refused below
    const features: AiJobFeatureKey[] = ['summary', 'pulse', 'gossamer', 'inquiry'];
    const selected = requested.includes('all') ? features : features.filter(feature => requested.includes(feature));
    const unknown = requested.filter(part => part !== 'all' && !features.includes(part as AiJobFeatureKey));
    if (unknown.length) return { problem: `unknown prepare value "${unknown.join(', ')}"` };
    if (selected.length === 0) return { problem: 'prepare names no feature (summary, pulse, gossamer, inquiry or all)' };

    const scope = (params.scope ?? 'missing').trim().toLowerCase(); // SAFE: the request link documents missing as the default scope
    if (scope !== 'flagged' && scope !== 'missing' && scope !== 'all') return { problem: `unknown scope "${scope}"` };

    const signalParts = (params.signals ?? '').split(',').map(part => part.trim().toLowerCase()).filter(Boolean); // SAFE: an absent parameter means every signal (below)
    const unknownSignals = signalParts.filter(part => !GOSSAMER_SIGNAL_TYPES.includes(part as GossamerSignalType));
    if (unknownSignals.length) return { problem: `unknown signals "${unknownSignals.join(', ')}"` };
    const signals = signalParts.length
        ? GOSSAMER_SIGNAL_TYPES.filter(signal => signalParts.includes(signal))
        : [...GOSSAMER_SIGNAL_TYPES];

    const plan: AiJobPlan = {};
    if (selected.includes('summary')) plan.summary = scope;
    if (selected.includes('pulse')) plan.pulse = scope;
    if (selected.includes('gossamer')) plan.gossamer = signals;
    // Inquiry has no flag: "flagged" asks for the questions still to answer.
    if (selected.includes('inquiry')) plan.inquiry = scope === 'all' ? 'all' : 'missing';
    const book = params.book?.trim();
    return book ? { plan, book } : { plan };
}

/** What a plan prepares, one line per feature, in the words of the Prepare AI jobs modal. */
export function describeAiJobPlan(plan: AiJobPlan): string[] {
    const lines: string[] = [];
    const scopeLabel = (feature: 'summary' | 'pulse', scope: AiJobScope): string => {
        if (scope === 'all') return t('aiJobs.modal.allScenes');
        if (feature === 'summary') return scope === 'flagged' ? t('aiJobs.modal.summaryFlagged') : t('aiJobs.modal.summaryMissing');
        return scope === 'flagged' ? t('aiJobs.modal.pulseFlagged') : t('aiJobs.modal.pulseMissing');
    };
    if (plan.summary) lines.push(`${t('aiJobs.features.summary')} (${scopeLabel('summary', plan.summary)})`);
    if (plan.pulse) lines.push(`${t('aiJobs.features.pulse')} (${scopeLabel('pulse', plan.pulse)})`);
    if (plan.gossamer?.length) {
        const signals = plan.gossamer.length === GOSSAMER_SIGNAL_TYPES.length
            ? t('aiJobs.modal.allSignals')
            : plan.gossamer.map(signal => GOSSAMER_SIGNAL_METADATA[signal].label).join(', ');
        lines.push(`${t('aiJobs.features.gossamer')} (${signals})`);
    }
    if (plan.inquiry) {
        lines.push(`${t('aiJobs.features.inquiry')} (${plan.inquiry === 'all' ? t('aiJobs.modal.inquiryAll') : t('aiJobs.modal.inquiryMissing')})`);
    }
    return lines;
}

/** One feature's preparation as an outcome; its error becomes the reason it was blocked. */
async function attemptPrepare(feature: AiJobFeatureKey, write: () => Promise<number | 'waiting'>): Promise<AiJobPrepareOutcome> {
    try {
        const written = await write();
        return written === 'waiting' ? { feature, kind: 'waiting' } : { feature, kind: 'written', count: written };
    } catch (error) {
        return { feature, kind: 'blocked', reason: error instanceof Error ? error.message : String(error) };
    }
}

export class AiJobsService {
    /** Waiting.json is read, changed and written back by preparation and by apply passes: one at a time. */
    private waitingTurn: Promise<unknown> = Promise.resolve();

    constructor(private readonly plugin: RadialTimelinePlugin) {}

    private withWaitingFile<T>(work: () => Promise<T>): Promise<T> {
        const turn = this.waitingTurn.then(work, work);
        this.waitingTurn = turn.catch(() => undefined); // SAFE: a failed turn is reported by its own caller; the next turn still runs
        return turn;
    }

    /** Commands, the request link, and answer handling. Beta: called only when beta commands are visible. */
    register(): void {
        const { plugin } = this;
        registerAiJobs(plugin, [
            createSummaryRefreshJobHandler(plugin),
            createPulseJobHandler(plugin),
            createGossamerJobHandler(plugin),
            createInquiryJobHandler(plugin)
        ], () => this.releaseWaitingJobs());

        plugin.addCommand({
            id: 'prepare-ai-jobs',
            name: `Dev — ${t('aiJobs.commands.prepare')}`,
            checkCallback: (checking) => {
                if (!plugin.settings.enableAiSceneAnalysis) return false;
                if (!checking) {
                    const bookId = getActiveBook(plugin.settings)?.id;
                    new PrepareAiJobsModal(plugin.app, plugin.getActiveBookTitle(), plan => {
                        void this.prepareAndReport(plan, bookId);
                    }).open();
                }
                return true;
            }
        });

        plugin.registerObsidianProtocolHandler(AI_JOBS_PROTOCOL_ACTION, (params: ObsidianProtocolData) => {
            void this.handleRequest(params);
        });
    }

    /**
     * Write the jobs a plan asks for, for the active book. One feature that
     * cannot be prepared (no beats for Gossamer, say) does not stop the others.
     */
    async prepare(
        plan: AiJobPlan,
        inquiryBookId = getActiveBook(this.plugin.settings)?.id
    ): Promise<AiJobPrepareOutcome[]> {
        const { plugin } = this;
        const { summary, pulse, gossamer, inquiry } = plan;
        const outcomes: AiJobPrepareOutcome[] = [];
        if (summary) outcomes.push(await attemptPrepare('summary', () => prepareSummaryRefreshJobs(plugin, summary)));
        if (pulse) outcomes.push(await attemptPrepare('pulse', () => preparePulseJobs(plugin, pulse)));
        if (gossamer?.length) outcomes.push(await attemptPrepare('gossamer', () => prepareGossamerJobs(plugin, gossamer)));
        if (inquiry) {
            outcomes.push(await attemptPrepare('inquiry', async () => (
                await this.waitForSummaries(inquiry, inquiryBookId) ? 'waiting' : prepareInquiryJobs(plugin, inquiry, inquiryBookId)
            )));
        }
        return outcomes;
    }

    /** When the active book has Summary jobs pending, record its Inquiry jobs as waiting on them. */
    private async waitForSummaries(scope: InquiryJobScope, bookId: string | undefined): Promise<boolean> {
        const { plugin } = this;
        const book = plugin.settings.books.find(candidate => candidate.id === bookId);
        if (!book || !(await hasPendingSummaryJobs(plugin, book))) return false;
        await this.withWaitingFile(async () => {
            const waiting = (await readWaiting(plugin)).filter(entry => entry.bookId !== book.id);
            waiting.push({
                bookId: book.id,
                scope,
                waitingFor: `The Summary jobs for "${book.title}" to be answered and applied while it is the active book.`
            });
            await writeWaiting(plugin, waiting);
        });
        return true;
    }

    /**
     * After each apply pass: write the waiting Inquiry jobs that are ready.
     * Inquiry reads Summaries from the metadata cache, which re-reads a note
     * some moments after its frontmatter is written, so a release first waits
     * for the cache to report the vault resolved (at most METADATA_SETTLE_MS).
     * Built sooner, the jobs could carry the previous Summaries, go stale as
     * the cache caught up, and be answered twice.
     */
    private async releaseWaitingJobs(): Promise<void> {
        const path = normalizePath(AI_JOBS_WAITING_PATH);
        if (!(await vaultIo(this.plugin).exists(path))) return;
        await this.metadataSettled();
        await this.withWaitingFile(() => this.writeWaitingJobs());
    }

    private metadataSettled(): Promise<void> {
        const { metadataCache } = this.plugin.app;
        return new Promise(resolve => {
            const finish = () => {
                metadataCache.offref(ref);
                window.clearTimeout(timer);
                resolve();
            };
            const ref = metadataCache.on('resolved', finish);
            const timer = window.setTimeout(finish, METADATA_SETTLE_MS);
        });
    }

    /** Write the Inquiry jobs whose Summary jobs have all been applied. Call inside withWaitingFile. */
    private async writeWaitingJobs(): Promise<void> {
        const { plugin } = this;
        let waiting: WaitingInquiry[];
        try {
            waiting = await readWaiting(plugin);
        } catch (error) {
            new Notice(t('aiJobs.notices.waitingUnreadable', { detail: error instanceof Error ? error.message : String(error) }), 10000);
            return;
        }
        if (waiting.length === 0) return;
        const active = getActiveBook(plugin.settings);
        const remaining: WaitingInquiry[] = [];
        for (const entry of waiting) {
            const book = plugin.settings.books.find(candidate => candidate.id === entry.bookId);
            if (!book) continue; // the book was removed; nothing to prepare
            if (active?.id !== book.id || await hasPendingSummaryJobs(plugin, book)) {
                remaining.push(entry);
                continue;
            }
            try {
                const count = await prepareInquiryJobs(plugin, entry.scope, entry.bookId);
                new Notice(t('aiJobs.notices.waitingWritten', { count, book: book.title, folder: AI_JOBS_DIR }), 10000);
            } catch (error) {
                // Dropped rather than retried on every pass: the author sees why and can prepare again.
                const reason = error instanceof Error ? error.message : String(error);
                new Notice(t('aiJobs.notices.waitingBlocked', { book: book.title, reason }), 10000);
            }
        }
        await writeWaiting(plugin, remaining);
    }

    private async prepareAndReport(plan: AiJobPlan, bookId: string | undefined): Promise<void> {
        const outcomes = await this.prepare(plan, bookId ?? '');
        if (outcomes.length === 0) {
            new Notice(t('aiJobs.notices.nothingSelected'));
            return;
        }
        const labels: Record<AiJobFeatureKey, string> = {
            summary: t('aiJobs.features.summary'),
            pulse: t('aiJobs.features.pulse'),
            gossamer: t('aiJobs.features.gossamer'),
            inquiry: t('aiJobs.features.inquiry')
        };
        const lines = outcomes.map(outcome => {
            const feature = labels[outcome.feature];
            if (outcome.kind === 'written') return t('aiJobs.notices.featureWritten', { feature, count: outcome.count });
            if (outcome.kind === 'waiting') return t('aiJobs.notices.featureWaiting', { feature });
            return t('aiJobs.notices.featureBlocked', { feature, reason: outcome.reason });
        });
        new Notice(t('aiJobs.notices.prepared', { book: this.plugin.getActiveBookTitle(), lines: lines.join('\n'), folder: AI_JOBS_DIR }), 15000);
    }

    /**
     * A request link can be opened by any web page or note, not only by the
     * author's AI client, so nothing changes until the author confirms: not
     * the active book, and no jobs are written.
     */
    private async handleRequest(params: ObsidianProtocolData): Promise<void> {
        const { plugin } = this;
        if (!plugin.settings.enableAiSceneAnalysis) {
            new Notice(t('aiJobs.notices.requestRejected', { problem: t('aiJobs.notices.aiDisabled') }));
            return;
        }
        const request = parseAiJobRequest(params);
        if ('problem' in request) {
            new Notice(t('aiJobs.notices.requestRejected', { problem: request.problem }), 10000);
            return;
        }
        let book: BookProfile | undefined;
        if (request.book) {
            const wanted = request.book.toLowerCase();
            book = plugin.settings.books.find(candidate =>
                candidate.id === request.book
                || candidate.title.trim().toLowerCase() === wanted
                || normalizePath(candidate.sourceFolder.trim()).toLowerCase() === normalizePath(wanted)
            );
            if (!book) {
                new Notice(t('aiJobs.notices.requestRejected', { problem: t('aiJobs.notices.unknownBook', { book: request.book }) }), 10000);
                return;
            }
        }
        // The book the dialog names. The author may switch books while it is
        // open, so the jobs go to this book, not to whichever is active at confirm.
        const targetId = book?.id ?? getActiveBook(plugin.settings)?.id;
        const switchesBook = book !== undefined && book.id !== getActiveBook(plugin.settings)?.id;
        const bookTitle = book?.title ?? plugin.getActiveBookTitle();
        const message = [
            t('aiJobs.confirm.message', { book: bookTitle, jobs: describeAiJobPlan(request.plan).join('; ') }),
            switchesBook ? t('aiJobs.confirm.switchesBook', { book: bookTitle }) : '',
            t('aiJobs.confirm.onlyIfYours')
        ].filter(Boolean).join(' ');
        const confirmed = await confirmWithErtModal(plugin.app, {
            title: t('aiJobs.confirm.title'),
            message,
            badge: { text: t('aiJobs.modal.badge') },
            confirmText: t('aiJobs.modal.prepare'),
            cancelText: t('aiJobs.modal.cancel')
        });
        if (!confirmed) {
            new Notice(t('aiJobs.notices.requestCancelled'));
            return;
        }
        if (targetId && targetId !== getActiveBook(plugin.settings)?.id) {
            if (!plugin.settings.books.some(candidate => candidate.id === targetId)) {
                new Notice(t('aiJobs.notices.requestCancelled'));
                return;
            }
            await plugin.setActiveBookId(targetId);
        }
        await this.prepareAndReport(request.plan, targetId);
    }
}
