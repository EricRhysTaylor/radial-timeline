import { setAccessibleLabel, setTooltip } from '../utils/domTooltip';
import { openSettingsTab } from '../utils/obsidianInternals';
import { App, ButtonComponent, Notice, normalizePath, setIcon } from 'obsidian';
import { ErtModal } from '../ui/ErtModal';
import { renderAprShareFile } from '../ui/aprShareFile';
import type RadialTimelinePlugin from '../main';
import { AuthorProgressService } from '../services/AuthorProgressService';
import { AprStyleService } from '../services/apr/AprStyleService';
import type { AuthorProgressCampaign } from '../types/settings';
import type { TimelineItem } from '../types/timeline';
import { getTeaserThresholds, TEASER_LEVEL_INFO } from '../renderer/apr/AprConstants';
import { DEFAULT_REPORT_ID } from '../utils/aprPaths';
import { resolveBookTitle, resolveProjectPath } from '../renderer/apr/aprHelpers';
import { aprReportLabel } from '../authorProgress/aprLabels';
import { isSceneItem } from '../utils/sceneHelpers';
import { mountSvgPreview } from '../utils/svgDom';
import { docsUrl } from '../utils/docsUrl';
import { t, tCount } from '../i18n';

export interface AuthorProgressModalOptions {
    /** Explicit report ID to select on open (e.g. from Settings → Social). */
    initialReportId?: string;
    /** Optional callback fired after a report is published or sent to Community. */
    onPublished?: () => void;
}

interface ProjectSnapshot {
    scenes: TimelineItem[];
    percent: number;
    latestSceneMtime: number;
}

interface ReportFileSnapshot {
    exists: boolean;
    mtime: number;
}

interface PublishOutcome {
    localSaved: boolean;
    communityAttempted: boolean;
}

const MS_PER_DAY = 1000 * 60 * 60 * 24;

function parseValidTimestamp(raw?: string): number | null {
    const trimmed = raw?.trim();
    if (!trimmed) return null;
    const ms = new Date(trimmed).getTime();
    return Number.isFinite(ms) ? ms : null;
}

/**
 * Milliseconds past a report's manual reminder threshold, or null when the
 * report is not overdue. Mirrors AuthorProgressCampaignService.campaignNeedsRefresh.
 */
export function computeOverdueExcessMs(report: AuthorProgressCampaign, nowMs = Date.now()): number | null {
    if (!report.isActive) return null;
    if (report.updateFrequency !== 'manual') return null;
    const lastMs = parseValidTimestamp(report.lastPublishedDate);
    if (lastMs === null) return null;
    const diffDays = (nowMs - lastMs) / MS_PER_DAY;
    if (diffDays <= report.refreshThresholdDays) return null;
    return (diffDays - report.refreshThresholdDays) * MS_PER_DAY;
}

/**
 * Order reports for the publisher dialog: overdue reports appear first (most
 * overdue first), followed by active reports in saved order, then paused reports.
 */
export function orderReportsForPublisher(
    reports: readonly AuthorProgressCampaign[],
    nowMs = Date.now()
): AuthorProgressCampaign[] {
    const overdue: Array<{ report: AuthorProgressCampaign; excessMs: number; lastMs: number; index: number }> = [];
    const active: AuthorProgressCampaign[] = [];
    const paused: AuthorProgressCampaign[] = [];

    reports.forEach((report, index) => {
        const excessMs = computeOverdueExcessMs(report, nowMs);
        if (excessMs !== null) {
            const lastMs = parseValidTimestamp(report.lastPublishedDate) ?? 0; // SAFE: excessMs !== null guarantees a valid timestamp
            overdue.push({ report, excessMs, lastMs, index });
        } else if (report.isActive) {
            active.push(report);
        } else {
            paused.push(report);
        }
    });

    overdue.sort((a, b) => {
        if (b.excessMs !== a.excessMs) return b.excessMs - a.excessMs;
        if (a.lastMs !== b.lastMs) return a.lastMs - b.lastMs;
        return a.index - b.index;
    });

    return [...overdue.map(entry => entry.report), ...active, ...paused];
}

/**
 * Pick which report opens selected:
 * 1. An explicit initialReportId if valid.
 * 2. Otherwise the most overdue report when one or more reports need refreshing.
 * 3. Otherwise Default (or the first available report).
 */
export function resolveInitialPublisherReportId(
    reports: readonly AuthorProgressCampaign[],
    options?: { initialReportId?: string; nowMs?: number }
): string {
    if (options?.initialReportId && reports.some(r => r.id === options.initialReportId)) {
        return options.initialReportId;
    }
    const ordered = orderReportsForPublisher(reports, options?.nowMs);
    if (ordered.length > 0 && computeOverdueExcessMs(ordered[0], options?.nowMs) !== null) {
        return ordered[0].id;
    }
    return reports.find(r => r.id === DEFAULT_REPORT_ID)?.id ?? reports[0]?.id ?? DEFAULT_REPORT_ID;
}

/**
 * Publish an Author Progress report from anywhere in the vault: compare today's
 * live preview against the last published file, publish (with explicit
 * Community consequences when enabled), and drag or copy the file into a post.
 */
export class AuthorProgressModal extends ErtModal {
    private readonly plugin: RadialTimelinePlugin;
    private readonly service: AuthorProgressService;
    private readonly styleService: AprStyleService;
    private readonly options?: AuthorProgressModalOptions;
    private selectedReportId: string;

    private bodyEl: HTMLElement | null = null;
    private headerContextEl: HTMLElement | null = null;
    private publishButton: ButtonComponent | null = null;
    private isBusy = false;

    private readonly projectSnapshots = new Map<string, ProjectSnapshot>();
    private readonly reportFileSnapshots = new Map<string, ReportFileSnapshot>();
    private readonly publishOutcomes = new Map<string, PublishOutcome>();

    constructor(app: App, plugin: RadialTimelinePlugin, options?: AuthorProgressModalOptions) {
        super(app);
        this.plugin = plugin;
        this.service = new AuthorProgressService(plugin, app);
        this.styleService = new AprStyleService(plugin);
        this.options = options;
        this.selectedReportId = resolveInitialPublisherReportId(this.getReports(), {
            initialReportId: options?.initialReportId
        });
    }

    private getReports(): AuthorProgressCampaign[] {
        return this.styleService.ensureAuthorProgressSettings().campaigns;
    }

    private getSelectedReport(): AuthorProgressCampaign | undefined {
        const reports = this.getReports();
        return reports.find(report => report.id === this.selectedReportId) ?? reports[0];
    }

    private getProjectPath(report: AuthorProgressCampaign): string {
        return resolveProjectPath(report, this.plugin.settings.books, this.plugin.settings.sourcePath);
    }

    private getBookTitle(report: AuthorProgressCampaign | undefined): string {
        if (!report) return this.plugin.getActiveBookTitle();
        return resolveBookTitle(report, this.plugin.settings.books, this.plugin.getActiveBookTitle());
    }

    async onOpen(): Promise<void> {
        const { contentEl } = this;
        contentEl.empty();

        this.applyShell({
            size: 'lg',
            zoned: true,
            shellClasses: ['ert-modal--social']
        });

        const selected = this.getSelectedReport();
        const headerEl = this.mountHeader({
            title: t('ui.authorProgressModal.title'),
            subtitle: t('ui.authorProgressModal.subtitle'),
            context: this.getBookTitle(selected),
            wikiUrl: docsUrl('Author-Progress-Report'),
            wikiLabel: t('settings.authorProgress.hero.wikiAriaLabel'),
        });
        this.headerContextEl = headerEl.querySelector<HTMLElement>('.ert-modal-context');

        this.bodyEl = this.createBody('ert-apr-publisherBody');

        const { lead, actions } = this.createFooter();
        const settingsBtn = new ButtonComponent(lead)
            .setButtonText(t('ui.authorProgressModal.configureInSocialButton'))
            .onClick(() => {
                const targetId = this.getSelectedReport()?.id;
                this.close();
                this.plugin.settingsTab?.openSocialReport(targetId);
                if (openSettingsTab(this.app)) {
                    this.plugin.settingsTab?.openSocialReport(targetId);
                    window.setTimeout(() => this.plugin.settingsTab?.openSocialReport(targetId), 80);
                }
            });
        setTooltip(settingsBtn.buttonEl, t('ui.authorProgressModal.settingsTooltip'));

        new ButtonComponent(actions)
            .setButtonText(t('ui.authorProgressModal.closeButton'))
            .onClick(() => this.close());

        this.publishButton = new ButtonComponent(actions)
            .setButtonText(this.getPublishButtonLabel(selected))
            .setCta()
            .onClick(() => this.publish());

        await this.loadProgress();
        if (!this.bodyEl) return;
        this.render();
    }

    private getPublishButtonLabel(report: AuthorProgressCampaign | undefined): string {
        return report?.sendToCommunity
            ? t('ui.authorProgressModal.publishAndSendButton')
            : t('ui.authorProgressModal.publishButton');
    }

    /** Load each tracked book's scenes, live progress percent, latest scene edit time, and target file stat. */
    private async loadProgress(): Promise<void> {
        this.projectSnapshots.clear();
        this.reportFileSnapshots.clear();

        // SAFE: PNG reports are written straight through the adapter, so the vault index can lag right after publishing
        const adapter = this.app.vault?.adapter as {
            stat?: (p: string) => Promise<{ mtime?: number } | null>;
            exists?: (p: string) => Promise<boolean>;
        } | undefined;

        for (const report of this.getReports()) {
            const projectPath = this.getProjectPath(report);
            if (!this.projectSnapshots.has(projectPath)) {
                const scenes = (await this.plugin.getSceneData({ sourcePath: projectPath })).filter(isSceneItem);
                const percent = this.service.resolveProgressState(scenes).percent;
                let latestSceneMtime = 0;
                for (const scene of scenes) {
                    if (!scene.path) continue;
                    const file = this.app.vault?.getAbstractFileByPath?.(scene.path) as { stat?: { mtime?: number } } | null | undefined;
                    const mtime = file?.stat?.mtime ?? 0;
                    if (mtime > latestSceneMtime) latestSceneMtime = mtime;
                }
                this.projectSnapshots.set(projectPath, { scenes, percent, latestSceneMtime });
            }

            // Inspect the actual output file on disk for the report's current settings path.
            const reportPath = normalizePath(this.service.getReportPath(report));
            let fileSnap: ReportFileSnapshot = { exists: true, mtime: 0 };
            if (adapter) {
                try {
                    if (typeof adapter.stat === 'function') {
                        const st = await adapter.stat(reportPath);
                        fileSnap = st ? { exists: true, mtime: st.mtime ?? 0 } : { exists: false, mtime: 0 };
                    } else if (typeof adapter.exists === 'function') {
                        const exists = await adapter.exists(reportPath);
                        fileSnap = { exists, mtime: 0 };
                    }
                } catch {
                    fileSnap = { exists: false, mtime: 0 };
                }
            }
            this.reportFileSnapshots.set(report.id, fileSnap);
        }
    }

    private render(options?: { focusSelectedRow?: boolean }): void {
        const body = this.bodyEl;
        if (!body) return;
        body.empty();

        const reports = this.getReports();
        const selected = this.getSelectedReport();
        if (this.headerContextEl) {
            this.headerContextEl.setText(this.getBookTitle(selected));
        }
        if (this.publishButton) {
            this.publishButton.setButtonText(this.getPublishButtonLabel(selected));
            this.publishButton.setDisabled(this.isBusy || !selected);
        }

        if (!selected) return;

        this.renderComparisonHero(body, selected);

        // Omit the report picker completely when only Default exists.
        if (reports.length > 1) {
            this.renderReportPicker(body, reports, selected, options?.focusSelectedRow);
        }
    }

    private renderComparisonHero(parent: HTMLElement, selected: AuthorProgressCampaign): void {
        const snapshot = this.projectSnapshots.get(this.getProjectPath(selected));
        const scenes = snapshot?.scenes ?? [];
        const percent = Math.max(0, Math.round(snapshot?.percent ?? 0));
        const stageInfo = this.getStageDisplay(selected, snapshot?.percent ?? 0);

        const hero = parent.createDiv({ cls: 'ert-apr-publisherHero' });

        // ── Left Column: Live preview (non-draggable) ────────────────────────
        const liveCol = hero.createDiv({ cls: 'ert-apr-publisherCol ert-apr-publisherCol--live' });
        const liveHead = liveCol.createDiv({ cls: 'ert-apr-publisherCol__head' });
        liveHead.createSpan({
            cls: 'ert-apr-publisherCol__title',
            text: t('ui.authorProgressModal.livePreviewLabel')
        });
        liveHead.createSpan({
            cls: 'ert-apr-publisherPill',
            text: t('ui.authorProgressModal.livePreviewMeta', { percent, stage: stageInfo.shortStage })
        });

        const previewFrame = liveCol.createDiv({
            cls: 'ert-apr-publisherPreview ert-apr-preview-frame ert-apr-preview--actual',
            attr: { draggable: 'false' }
        });
        try {
            if (scenes.length === 0) {
                previewFrame.createDiv({
                    cls: 'ert-apr-preview-empty',
                    text: t('settings.authorProgress.preview.emptyState')
                });
            } else {
                const drawn = this.service.drawReport(selected, scenes);
                const wrapper = previewFrame.createDiv({
                    cls: 'ert-apr-svg-wrapper',
                    attr: { draggable: 'false' }
                });
                mountSvgPreview(wrapper, drawn.svgString);
            }
        } catch {
            previewFrame.createDiv({
                cls: 'ert-apr-preview-error',
                text: t('settings.authorProgress.preview.renderError')
            });
        }

        // ── Right Column: Last published file (draggable handoff) + status ───
        const freshness = this.evaluateFileFreshness(selected, snapshot?.latestSceneMtime ?? 0);
        const fileCol = hero.createDiv({
            cls: `ert-apr-publisherCol ert-apr-publisherCol--file${freshness.isOutdated ? ' is-outdated' : ''}`
        });
        const fileHead = fileCol.createDiv({ cls: 'ert-apr-publisherCol__head' });
        fileHead.createSpan({
            cls: 'ert-apr-publisherCol__title',
            text: t('ui.authorProgressModal.lastPublishedFileLabel')
        });
        fileHead.createSpan({
            cls: `ert-apr-publisherPill${freshness.tone === 'warn' ? ' is-warn' : (freshness.tone === 'ok' ? ' is-ok' : '')}`,
            text: freshness.badgeText
        });

        if (freshness.publishedDateNote) {
            fileCol.createDiv({
                cls: 'ert-apr-publisherDateNote',
                text: freshness.publishedDateNote
            });
        }

        const shareSlot = fileCol.createDiv({ cls: 'ert-apr-shareSlot ert-apr-publisherShareSlot' });
        renderAprShareFile(shareSlot, {
            app: this.app,
            vaultPath: this.service.getReportPath(selected)
        });

        // Explicit Community / local destination consequence BEFORE clicking Publish
        const formatLabel = selected.exportFormat.toUpperCase();
        const destRow = fileCol.createDiv({
            cls: `ert-apr-destinationNote${selected.sendToCommunity ? ' is-community' : ''}`
        });
        const destIcon = destRow.createSpan({ cls: 'ert-apr-destinationNote__icon' });
        setIcon(destIcon, selected.sendToCommunity ? 'globe' : 'hard-drive');
        destRow.createSpan({
            text: selected.sendToCommunity
                ? t('ui.authorProgressModal.destinationWithCommunity', { format: formatLabel })
                : t('ui.authorProgressModal.destinationLocalOnly', { format: formatLabel })
        });

        // Explicit outcome distinguishing local file write vs Community upload failure
        this.renderPublishOutcome(fileCol, selected, formatLabel);
    }

    private evaluateFileFreshness(
        report: AuthorProgressCampaign,
        latestSceneMtime: number
    ): { badgeText: string; tone: 'neutral' | 'warn' | 'ok'; isOutdated: boolean; publishedDateNote?: string } {
        const publishedTime = parseValidTimestamp(report.lastPublishedDate);
        const fileSnap = this.reportFileSnapshots.get(report.id);

        // If never published, date is invalid, or the target file for current
        // settings (format/quality/name/book) does not exist on disk yet, never
        // claim a green Published state.
        if (publishedTime === null || (fileSnap && !fileSnap.exists)) {
            return {
                badgeText: t('ui.authorProgressModal.fileStatusUnpublished'),
                tone: 'neutral',
                isOutdated: false,
            };
        }

        const formattedDate = new Date(publishedTime).toLocaleDateString();

        if (this.service.campaignNeedsRefresh(report)) {
            const daysSince = this.getDaysSince(report.lastPublishedDate);
            return {
                badgeText: daysSince === null
                    ? t('ui.authorProgressModal.fileStatusOverdueUnknown')
                    : t('ui.authorProgressModal.fileStatusOverdue', { days: Math.max(1, daysSince) }),
                tone: 'warn',
                isOutdated: true,
                publishedDateNote: t('ui.authorProgressModal.lastPublishedOnNote', { date: formattedDate }),
            };
        }

        const effectiveFileTime = fileSnap && fileSnap.mtime > 0 ? fileSnap.mtime : publishedTime;
        const predatesLatestPublish = Boolean(fileSnap && fileSnap.mtime > 0 && fileSnap.mtime + 2000 < publishedTime);

        if (latestSceneMtime > effectiveFileTime || predatesLatestPublish) {
            const effectiveDate = fileSnap && fileSnap.mtime > 0
                ? new Date(fileSnap.mtime).toLocaleDateString()
                : formattedDate;
            return {
                badgeText: t('ui.authorProgressModal.fileStatusOutdated'),
                tone: 'warn',
                isOutdated: true,
                publishedDateNote: t('ui.authorProgressModal.lastPublishedOnNote', { date: effectiveDate }),
            };
        }

        return {
            badgeText: t('ui.authorProgressModal.fileStatusPublishedOn', { date: formattedDate }),
            tone: 'ok',
            isOutdated: false,
        };
    }

    private renderPublishOutcome(parent: HTMLElement, report: AuthorProgressCampaign, formatLabel: string): void {
        const outcome = this.publishOutcomes.get(report.id);
        const hasCommunityError = Boolean(report.sendToCommunity && report.lastCommunityUploadError);

        if (hasCommunityError) {
            const box = parent.createDiv({ cls: 'ert-apr-publishOutcome is-warn' });
            const iconEl = box.createSpan({ cls: 'ert-apr-publishOutcome__icon' });
            setIcon(iconEl, 'alert-triangle');
            box.createSpan({
                cls: 'ert-apr-publishOutcome__text',
                text: outcome?.localSaved
                    ? t('ui.authorProgressModal.localSavedCommunityFailed', {
                        format: formatLabel,
                        error: report.lastCommunityUploadError ?? ''
                    })
                    : t('ui.campaignManagerSection.lastSendFailed', {
                        error: report.lastCommunityUploadError ?? ''
                    })
            });
            const retryBtn = new ButtonComponent(box)
                .setButtonText(t('ui.authorProgressModal.retryCommunitySendButton'))
                .setDisabled(this.isBusy)
                .onClick(async () => {
                    this.isBusy = true;
                    this.publishButton?.setDisabled(true);
                    retryBtn.setDisabled(true);
                    retryBtn.setButtonText(t('ui.authorProgressModal.retryingCommunitySendButton'));
                    try {
                        const status = await this.service.sendCampaignToCommunity(report.id);
                        if (!status) throw new Error(t('ui.campaignManagerSection.renderFailed'));
                        this.publishOutcomes.set(report.id, { localSaved: Boolean(outcome?.localSaved), communityAttempted: true });
                        this.options?.onPublished?.();
                    } catch (err) {
                        new Notice(err instanceof Error ? err.message : t('ui.campaignManagerSection.sendFailed'));
                    }
                    this.isBusy = false;
                    if (!this.bodyEl) return;
                    this.render();
                });
            retryBtn.buttonEl.addClass('ert-apr-publishOutcome__retry');
            return;
        }

        if (outcome?.localSaved && outcome.communityAttempted && report.sendToCommunity) {
            const box = parent.createDiv({ cls: 'ert-apr-publishOutcome is-ok' });
            const iconEl = box.createSpan({ cls: 'ert-apr-publishOutcome__icon' });
            setIcon(iconEl, 'check');
            box.createSpan({
                cls: 'ert-apr-publishOutcome__text',
                text: t('ui.authorProgressModal.localSavedAndCommunitySent', { format: formatLabel })
            });
        }
    }

    private renderReportPicker(
        parent: HTMLElement,
        reports: readonly AuthorProgressCampaign[],
        selected: AuthorProgressCampaign,
        focusSelectedRow?: boolean
    ): void {
        const ordered = orderReportsForPublisher(reports);
        const overdueCount = ordered.filter(r => this.service.campaignNeedsRefresh(r)).length;
        const multiBook = this.plugin.settings.books.length > 1 || reports.some(r => Boolean(r.targetBookId));

        const section = parent.createDiv({ cls: 'ert-apr-modalReports' });
        const head = section.createDiv({ cls: 'ert-apr-modalReports__head' });
        head.createSpan({ cls: 'ert-apr-modalReports__title', text: t('ui.aprReports.title') });
        if (overdueCount > 0) {
            head.createSpan({
                cls: 'ert-apr-publisherPill is-warn',
                text: overdueCount === 1
                    ? t('ui.authorProgressModal.reportsHeadingOverdueOne')
                    : t('ui.authorProgressModal.reportsHeadingOverdueOther', { count: overdueCount })
            });
        }

        const list = section.createDiv({ cls: 'ert-apr-modalReportList' });
        let selectedRowEl: HTMLElement | null = null;

        ordered.forEach(report => {
            const isSelected = report.id === selected.id;
            const isOverdue = this.service.campaignNeedsRefresh(report);
            const hasValidPublish = parseValidTimestamp(report.lastPublishedDate) !== null
                && (this.reportFileSnapshots.get(report.id)?.exists ?? true);
            const label = aprReportLabel(report);
            const snapshot = this.projectSnapshots.get(this.getProjectPath(report));
            const rawPercent = snapshot?.percent ?? 0;
            const stage = this.getStageDisplay(report, rawPercent);

            const row = list.createDiv({
                cls: `ert-apr-modalRow${isSelected ? ' is-selected' : ''}${isOverdue ? ' is-overdue' : ''}${!report.isActive ? ' is-paused' : ''}`
            });
            row.setAttribute('role', 'button');
            row.setAttribute('tabindex', '0');
            row.setAttribute('aria-pressed', String(isSelected));
            setAccessibleLabel(row, t('ui.aprReports.chooseReportLabel', { name: label }));
            if (isSelected) selectedRowEl = row;

            const choose = (viaKeyboard: boolean) => {
                this.selectedReportId = report.id;
                this.render({ focusSelectedRow: viaKeyboard });
            };
            row.onclick = () => choose(false);
            row.onkeydown = (evt: KeyboardEvent) => {
                if (evt.key === 'Enter' || evt.key === ' ') {
                    evt.preventDefault();
                    choose(true);
                }
            };

            const left = row.createDiv({ cls: 'ert-apr-modalRow__left' });
            const iconEl = left.createSpan({ cls: 'ert-apr-modalRow__icon' });
            if (isOverdue) {
                iconEl.addClass('is-warn');
                setIcon(iconEl, 'alert-triangle');
            } else if (!report.isActive) {
                iconEl.addClass('is-paused');
                setIcon(iconEl, 'pause-circle');
            } else if (hasValidPublish) {
                iconEl.addClass('is-ok');
                setIcon(iconEl, 'check');
            } else {
                setIcon(iconEl, 'circle');
            }

            left.createSpan({ cls: 'ert-apr-modalRow__name', text: label });

            if (multiBook) {
                const bookSpan = left.createSpan({
                    cls: 'ert-apr-modalRow__book',
                    text: this.getBookTitle(report)
                });
                setTooltip(bookSpan, t('ui.authorProgressModal.projectTooltip', { path: this.getProjectPath(report) }));
            }

            if (report.sendToCommunity) {
                left.createSpan({
                    cls: 'ert-apr-publisherPill is-community',
                    text: t('ui.authorProgressModal.sharesToMyBooksBadge')
                });
            }

            const right = row.createDiv({ cls: 'ert-apr-modalRow__right' });
            const stageSpan = right.createSpan({
                cls: 'ert-apr-modalRow__stage',
                text: `${Math.max(0, Math.round(rawPercent))}% · ${stage.label}`
            });
            setTooltip(stageSpan, stage.tooltip);

            right.createSpan({
                cls: `ert-apr-modalRow__cadence${isOverdue ? ' is-warn' : ''}`,
                text: this.getUpdateLabel(report)
            });
        });

        if (focusSelectedRow) {
            (selectedRowEl as HTMLElement | null)?.focus();
        }
    }

    private getDaysSince(date?: string): number | null {
        const time = parseValidTimestamp(date);
        if (time === null) return null;
        return Math.floor((Date.now() - time) / MS_PER_DAY);
    }

    private formatDays(value: number): string {
        return tCount('day', Math.max(0, Math.round(value)));
    }

    private getUpdateLabel(report: AuthorProgressCampaign): string {
        if (!report.isActive) return t('ui.authorProgressModal.updatePaused');
        const daysSince = this.getDaysSince(report.lastPublishedDate);
        if (daysSince === null) return t('ui.authorProgressModal.updateUnpublished');

        const excessMs = computeOverdueExcessMs(report);
        if (excessMs !== null) {
            return t('ui.authorProgressModal.overdueByDays', {
                days: this.formatDays(Math.max(1, Math.ceil(excessMs / MS_PER_DAY)))
            });
        }

        if (report.updateFrequency === 'manual') {
            const manual = t('ui.authorProgressModal.manualLabel');
            return report.refreshThresholdDays > 0
                ? `${manual} · ${this.formatDays(report.refreshThresholdDays - daysSince)}`
                : manual;
        }
        const intervalDays = report.updateFrequency === 'daily' ? 1 : report.updateFrequency === 'weekly' ? 7 : 30;
        return this.formatDays(intervalDays - daysSince);
    }

    private getStageDisplay(
        report: AuthorProgressCampaign,
        percent: number
    ): { label: string; shortStage: string; icon: string; tooltip: string } {
        const progress = Math.max(0, Math.round(percent));
        const level = this.service.resolveRevealLevel(report, percent);
        const info = TEASER_LEVEL_INFO[level];
        const teaser = report.teaserReveal;
        if (!teaser.enabled) {
            return {
                label: info.label,
                shortStage: info.label,
                icon: info.icon,
                tooltip: t('ui.authorProgressModal.stageTooltipProgress', { progress })
            };
        }

        const thresholds = getTeaserThresholds(teaser.preset, teaser.customThresholds);
        const steps = [
            { level: 'scenes', threshold: thresholds.scenes, skipped: !!teaser.disabledStages?.scenes },
            { level: 'colors', threshold: thresholds.colors, skipped: !!teaser.disabledStages?.colors },
            { level: 'full', threshold: thresholds.full, skipped: false },
        ].filter(step => !step.skipped);
        const next = steps[steps.findIndex(step => step.level === level) + 1];
        return next
            ? {
                label: `${info.label} (${progress}/${Math.round(next.threshold)}%)`,
                shortStage: info.label,
                icon: info.icon,
                tooltip: t('ui.authorProgressModal.stageTooltipNext', { progress, next: Math.round(next.threshold) })
            }
            : {
                label: info.label,
                shortStage: info.label,
                icon: info.icon,
                tooltip: t('ui.authorProgressModal.stageTooltipProgress', { progress })
            };
    }

    private async publish(): Promise<void> {
        const report = this.getSelectedReport();
        if (!report || this.isBusy) return;
        this.isBusy = true;
        this.publishButton?.setDisabled(true);
        this.publishOutcomes.delete(report.id);
        const expectsCommunity = Boolean(report.sendToCommunity);
        try {
            const path = await this.service.generateCampaignReport(report.id);
            if (!path) throw new Error(t('ui.campaignManagerSection.renderFailed'));
            this.publishOutcomes.set(report.id, {
                localSaved: true,
                communityAttempted: expectsCommunity,
            });
            await this.loadProgress();
            this.plugin.refreshTimelineIfNeeded(null);
            this.options?.onPublished?.();
        } catch (error) {
            this.publishOutcomes.delete(report.id);
            new Notice(t('ui.aprReports.publishFailedNotice', {
                message: error instanceof Error ? error.message : String(error)
            }));
        }
        this.isBusy = false;
        if (!this.bodyEl) return;
        this.publishButton?.setDisabled(false);
        this.render();
    }

    onClose(): void {
        this.bodyEl = null;
        this.headerContextEl = null;
        this.publishButton = null;
        this.contentEl.empty();
    }
}
