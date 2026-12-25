import { describe, expect, it } from 'vitest';
import { t } from '../i18n';
import { InquiryView } from './InquiryView';

describe('Inquiry preview pills when the AI engine is blocked', () => {
    const pills = (blocked: boolean) => Object.assign(Object.create(InquiryView.prototype), {
        plugin: { getInquiryEstimateService: () => ({ getSnapshot: () => null, getFailureMessage: () => null }) },
        getResolvedEngine: () => ({ hasCredential: false, blocked }),
        getCurrentCorpusContext: () => ({ requestTokens: 0, requestEstimateMethod: undefined }),
    }) as { getPreviewCostValue(): string; getPreviewTokensValue(): string }; // SAFE: the real pill text with only its data supplied.

    it('says unavailable, since nothing is being estimated', () => {
        expect(pills(true).getPreviewCostValue()).toBe(t('ui.inquiryView.previewCostUnavailable'));
        expect(pills(true).getPreviewTokensValue()).toBe(t('ui.inquiryView.previewRequestUnavailable'));
    });

    it('says estimating while an engine that can run is counted', () => {
        expect(pills(false).getPreviewCostValue()).toBe(t('ui.inquiryView.previewCostEstimating'));
        expect(pills(false).getPreviewTokensValue()).toBe(t('ui.inquiryView.previewRequestEstimating'));
    });
});
