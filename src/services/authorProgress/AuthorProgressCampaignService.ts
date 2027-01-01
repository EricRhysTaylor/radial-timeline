import { Notice } from 'obsidian';
import type RadialTimelinePlugin from '../../main';
import type { AuthorProgressCampaign } from '../../types/settings';
import { uploadAprToCommunity } from '../../communityShare/communityShareClient';
import { aprDelivery } from '../../authorProgress/aprDelivery';
import { resolveCampaignBookId } from '../../authorProgress/campaignCommunityBinding';
import { aprOutputFingerprint, AuthorProgressRenderService, type AuthorProgressReportBuildResult } from './AuthorProgressRenderService';
import { TEASER_LEVEL_INFO } from '../../renderer/apr/AprConstants';
import { t, tCount } from '../../i18n';

export type AprPublishResult = { path: string } & (
    | { community: 'local' | 'private' | 'active' }
    | { community: 'blocked' | 'failed'; error: string }
);

export interface AprPublishOptions {
    silent?: boolean;
    /** A manual publish can send only to the book shown in the preview. */
    previewBookKey?: string | null;
    previewFingerprint?: string;
}

/**
 * Publishes Author Progress reports: on request, on each report's schedule,
 * and to Community for the reports that share there. The Default report and
 * campaigns are the same kind of thing and take the same path.
 */
export class AuthorProgressCampaignService {
    constructor(
        private plugin: RadialTimelinePlugin,
        private renderService: AuthorProgressRenderService
    ) {}

    private getReports(): AuthorProgressCampaign[] {
        return this.plugin.settings.authorProgress?.campaigns ?? []; // SAFE: no Social settings yet means there is no report to publish
    }

    /** A manually published report is due a refresh once its reminder period has passed. */
    public campaignNeedsRefresh(campaign: AuthorProgressCampaign): boolean {
        if (!campaign.isActive) return false;
        if (campaign.updateFrequency !== 'manual') return false;
        if (!campaign.lastPublishedDate) return false;

        const last = new Date(campaign.lastPublishedDate).getTime();
        const diffDays = (Date.now() - last) / (1000 * 60 * 60 * 24);
        return diffDays > campaign.refreshThresholdDays;
    }

    public needsAnyRefresh(): boolean {
        return this.getReports().some(c => this.campaignNeedsRefresh(c));
    }

    // A campaign's scheduled work is "regenerate, and upload when shared". Track
    // staleness from the most recent of either timestamp: a campaign pushed
    // straight to Community stamps lastCommunityUploadedAt but not
    // lastPublishedDate, and must not then read as never-run.
    private campaignLastRunAt(campaign: AuthorProgressCampaign): number {
        const published = campaign.lastPublishedDate ? new Date(campaign.lastPublishedDate).getTime() : 0;
        const uploaded = campaign.sendToCommunity && campaign.lastCommunityUploadedAt
            ? new Date(campaign.lastCommunityUploadedAt).getTime()
            : 0;
        return Math.max(published, uploaded);
    }

    private async buildForDelivery(campaignId: string, options?: AprPublishOptions) {
        const bookOf = (): string | undefined => {
            const report = this.renderService.getReport(campaignId);
            return report && resolveCampaignBookId(this.plugin.settings, report);
        };
        const bookKey = bookOf();
        const result = await this.renderService.buildReport(campaignId);
        if (!result) return null;
        // The scenes were read for one book and the title for another.
        if (bookOf() !== bookKey) throw new Error(t('ui.authorProgressModal.destinationChanged'));
        const path = this.renderService.getReportPath(result.report);
        const fingerprint = aprOutputFingerprint(path, result.svgString);
        if (!result.sceneCount || (options?.previewFingerprint && options.previewFingerprint !== fingerprint)) {
            throw new Error(t('ui.authorProgressModal.previewChanged'));
        }
        return { result, path, fingerprint, bookKey };
    }

    /** Publish a report: write its image and, when it shares to Community, send it there. */
    public async generateCampaignReport(campaignId: string, options?: AprPublishOptions): Promise<AprPublishResult | null> {
        const built = await this.buildForDelivery(campaignId, options);
        if (!built) return null;
        const { result, path, fingerprint, bookKey } = built;
        const { svgString, report, width, height } = result;
        await this.renderService.saveAprOutput(path, report.exportFormat, svgString, width, height);
        report.lastPublishedFingerprint = fingerprint;
        report.lastPublishedDate = new Date().toISOString();
        await this.plugin.saveSettings();

        if (!options?.silent) {
            new Notice(t('ui.authorProgressCampaignService.campaignPublished', {
                name: report.name,
                format: report.exportFormat.toUpperCase(),
                stage: TEASER_LEVEL_INFO[result.revealLevel].label,
                percent: result.percent.toFixed(1)
            }));
        }

        const destination = aprDelivery(this.plugin.settings, report);
        if (destination.kind === 'local') return { path, community: 'local' };
        if (destination.kind === 'blocked') return { path, community: 'blocked', error: destination.reason };
        if (options?.previewBookKey !== undefined && options.previewBookKey !== destination.bookKey) {
            return { path, community: 'blocked', error: t('ui.authorProgressModal.destinationChanged') };
        }
        try {
            const community = await this.uploadCampaignReport(result, bookKey, options);
            return { path, community };
        } catch (error) {
            const message = error instanceof Error ? error.message : t('ui.authorProgressCampaignService.unknownError');
            if (!options?.silent) new Notice(t('ui.authorProgressCampaignService.communitySendFailed', { message }));
            return { path, community: 'failed', error: message };
        }
    }

    public async sendCampaignToCommunity(campaignId: string, options?: AprPublishOptions): Promise<'private' | 'active' | null> {
        const built = await this.buildForDelivery(campaignId, options);
        if (!built) return null;
        return this.uploadCampaignReport(built.result, built.bookKey, options);
    }

    /** Publish every report whose schedule is due, and retry Community sends that failed. */
    public async checkAutoUpdate(): Promise<void> {
        const cooldown = 5 * 60 * 1000;
        const now = Date.now();
        let updatedCount = 0;

        for (const campaign of this.getReports()) {
            if (!campaign.isActive) continue;
            const frequency = campaign.updateFrequency;
            const diffMs = now - this.campaignLastRunAt(campaign);

            let thresholdMs = 0;
            switch (frequency) {
                case 'daily': thresholdMs = 24 * 60 * 60 * 1000; break;
                case 'weekly': thresholdMs = 7 * 24 * 60 * 60 * 1000; break;
                case 'monthly': thresholdMs = 30 * 24 * 60 * 60 * 1000; break;
            }

            const localUpdateDue = frequency !== 'manual' && diffMs > thresholdMs && diffMs > cooldown;
            const communityRetryDue = campaign.sendToCommunity
                && Boolean(campaign.lastCommunityUploadError)
                && now - (campaign.lastCommunityUploadAttemptAt ? new Date(campaign.lastCommunityUploadAttemptAt).getTime() : 0) > cooldown;

            if (localUpdateDue) {
                try {
                    if (await this.generateCampaignReport(campaign.id, { silent: true })) updatedCount++;
                } catch {
                    // Silent failure; user can publish manually.
                }
            } else if (communityRetryDue && aprDelivery(this.plugin.settings, campaign).kind === 'community') {
                try {
                    if (await this.sendCampaignToCommunity(campaign.id, { silent: true })) updatedCount++;
                } catch {
                    // Error state is persisted by uploadCampaignReport.
                }
            }
        }

        if (updatedCount > 0) {
            new Notice(t('ui.authorProgressCampaignService.updatedCampaignsAutomatically', { campaigns: tCount('campaign', updatedCount) }));
        }
    }

    private async uploadCampaignReport(
        result: AuthorProgressReportBuildResult,
        /** The book the image was drawn from: the only one it can go to. */
        drawnBookKey: string | undefined,
        options?: AprPublishOptions
    ): Promise<'private' | 'active'> {
        const campaign = this.renderService.getReport(result.report.id);
        if (!campaign) {
            throw new Error(t('ui.authorProgressCampaignService.campaignNotFound'));
        }
        const destination = aprDelivery(this.plugin.settings, campaign);
        if (destination.kind === 'blocked') throw new Error(destination.reason);
        if (destination.kind !== 'community') throw new Error(t('ui.authorProgressModal.destinationChanged'));
        const { bookKey } = destination;

        if (bookKey !== drawnBookKey || (options?.previewBookKey !== undefined && options.previewBookKey !== bookKey)) {
            throw new Error(t('ui.authorProgressModal.destinationChanged'));
        }

        const attemptedAt = new Date().toISOString();
        campaign.lastCommunityUploadAttemptAt = attemptedAt;
        // An earlier failure stays on record, and is retried, until a send gets through.
        await this.plugin.saveSettings();

        const current = this.renderService.getReport(campaign.id);
        const live = current && aprDelivery(this.plugin.settings, current);
        if (live?.kind !== 'community' || live.bookKey !== bookKey) {
            throw new Error(t('ui.authorProgressModal.destinationChanged'));
        }
        let uploaded: Awaited<ReturnType<typeof uploadAprToCommunity>>;
        try {
            uploaded = await uploadAprToCommunity(this.plugin, {
                svg: result.svgString,
                width: result.width,
                height: result.height,
                teaserLevel: campaign.teaserReveal.enabled ? result.revealLevel : 'full',
                updateFrequency: campaign.updateFrequency,
                bookKey,
                campaignLabel: campaign.name
            });
        } catch (error) {
            const message = error instanceof Error ? error.message : 'Could not send the progress report to Radial Timeline Community.';
            campaign.lastCommunityUploadError = message;
            await this.plugin.saveSettings();
            throw error;
        }

        // A failed local refresh must never turn a server receipt into another send.
        campaign.lastCommunityUploadedAt = uploaded.updated_at;
        campaign.lastCommunityUploadStatus = uploaded.status;
        campaign.lastCommunityUploadError = undefined;
        try {
            await this.plugin.saveSettings();
        } catch {
            new Notice(t('ui.authorProgressModal.refreshFailed'));
        }
        if (!options?.silent) {
            new Notice(uploaded.status === 'active'
                ? t('ui.authorProgressCampaignService.reportRefreshedOnCard')
                : t('ui.authorProgressCampaignService.reportSentToCommunity'));
        }
        return uploaded.status;
    }
}
