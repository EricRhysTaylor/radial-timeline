import { canShareAprToCommunity, hasActiveCommunityConnection, normalizeCommunityShareSettings } from '../communityShare/communityShareSettings';
import { t } from '../i18n';
import type { AuthorProgressCampaign, RadialTimelineSettings } from '../types/settings';
import { findCommunityBookConflict, resolveCampaignBookId } from './campaignCommunityBinding';

/** A saved opt-in can outlive a connection, permission or book. Never treat it as a receipt. */
export function aprDelivery(settings: RadialTimelineSettings, report: AuthorProgressCampaign) {
    if (!report.sendToCommunity) return { kind: 'local' } as const;
    const share = normalizeCommunityShareSettings(settings.communityShare);
    if (!canShareAprToCommunity(share)) {
        const reason = share.sharingPaused ? t('ui.authorProgressModal.sharingPaused')
            : share.connection.status !== 'connected' ? t('ui.authorProgressModal.connectFirst')
            : t('ui.campaignManagerSection.sendToCommunityLocked');
        return { kind: 'blocked', reason } as const;
    }
    if (!hasActiveCommunityConnection(share)) {
        return { kind: 'blocked', reason: t('ui.authorProgressModal.connectFirst') } as const;
    }
    if (!share.connection.projectId) {
        return { kind: 'blocked', reason: t('ui.communityShareClient.syncBookFirst') } as const;
    }
    const bookKey = resolveCampaignBookId(settings, report);
    if (!bookKey || !settings.books.find(book => book.id === bookKey)?.sourceFolder?.trim()) return { kind: 'blocked', reason: t('ui.authorProgressCampaignService.chooseCampaignBook') } as const;
    const conflict = findCommunityBookConflict(settings, report);
    if (conflict) return {
        kind: 'blocked',
        reason: t('ui.authorProgressCampaignService.communityBookConflict', { name: conflict.name })
    } as const;
    return { kind: 'community', bookKey } as const;
}
