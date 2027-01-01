import { kebabSlug } from './slug';
import { systemFolderPath } from './systemFolder';

export type AprFrequency = 'manual' | 'daily' | 'weekly' | 'monthly';
export type AprExportFormat = 'png' | 'svg';
export type AprExportQuality = 'standard' | 'ultra' | 'print';

/**
 * APR Path Schema v2
 * ═══════════════════════════════════════════════════════════════
 * Book scoping is handled ONLY in the folder path, never in the filename.
 *
 * Folder structure:
 *   Default/Core:  Radial Timeline/Social/{bookSlug}/
 *   Campaigns:     Radial Timeline/Social/{bookSlug}/campaigns/
 *
 * Filename schema:
 *   apr-{campaignSlug}-{mode}-{quality}{-teaser}.{format}
 *
 * Where:
 *   {campaignSlug} = slugified campaign name (use "default" for core report)
 *   {mode}         = manual | auto-daily | auto-weekly | auto-monthly
 *   {quality}      = standard | ultra | print
 *   {-teaser}      = suffix only if teaser enabled (campaigns only)
 *   {format}       = png | svg
 *
 * Examples:
 *   Core:     Radial Timeline/Social/my-novel/apr-default-manual-standard.png
 *   Campaign: Radial Timeline/Social/my-novel/campaigns/apr-kickstarter-auto-weekly-ultra-teaser.png
 */

function formatAprMode(updateFrequency: AprFrequency): string {
    if (updateFrequency === 'manual') return 'manual';
    return `auto-${updateFrequency}`;
}

const EXPORT_FORMATS: AprExportFormat[] = ['png', 'svg'];

export function normalizeAprExportFormat(value: unknown): AprExportFormat {
    if (typeof value !== 'string') return 'png';
    const normalized = value.toLowerCase();
    return EXPORT_FORMATS.includes(normalized as AprExportFormat) ? normalized as AprExportFormat : 'png';
}

/** APR artwork root — the Social subfolder of the canonical system folder. */
const SOCIAL_ROOT = systemFolderPath('Social');

/** Id of the Default report, the one report every vault has. */
export const DEFAULT_REPORT_ID = 'default';

/** The fields of a report that decide its file name. */
export interface AprReportPathFields {
    id: string;
    name: string;
    updateFrequency: AprFrequency;
    aprExportQuality: AprExportQuality;
    exportFormat: AprExportFormat;
    teaserReveal: { enabled: boolean };
}

/** A report's path from its own settings and book. `number` is added to a campaign's name when another campaign has that path. */
function ownPath(report: AprReportPathFields, bookTitle: string, number?: number): string {
    const bookSlug = kebabSlug(bookTitle, 'book');
    const mode = formatAprMode(report.updateFrequency);
    const format = normalizeAprExportFormat(report.exportFormat);
    if (report.id === DEFAULT_REPORT_ID) {
        return `${SOCIAL_ROOT}/${bookSlug}/apr-default-${mode}-${report.aprExportQuality}.${format}`;
    }
    const campaignSlug = `${kebabSlug(report.name, 'campaign')}${number ? `-${number}` : ''}`;
    const teaserSuffix = report.teaserReveal.enabled ? '-teaser' : '';
    return `${SOCIAL_ROOT}/${bookSlug}/campaigns/apr-${campaignSlug}-${mode}-${report.aprExportQuality}${teaserSuffix}.${format}`;
}

/**
 * The vault path a report publishes to. This is the only place the path is
 * decided: it follows the report's own settings, its book and the campaigns
 * listed before it, so it is derived each time and never stored.
 *
 * Two campaigns can come to one path ("Launch" and "Launch!", or two names in
 * Japanese). The later one then gets a number no other campaign's path has, so
 * neither writes over the other's file. Every other campaign keeps its path.
 */
export function buildReportEmbedPath<T extends AprReportPathFields>(report: T, titleOf: (report: T) => string, campaigns: readonly T[]): string {
    const path = ownPath(report, titleOf(report));
    const paths = campaigns.map(campaign => ownPath(campaign, titleOf(campaign)));
    const reserved = new Set(paths);
    const used = new Set<string>();
    for (const [index, campaign] of campaigns.entries()) {
        let own = paths[index];
        for (let n = 2; used.has(own); n += 1) {
            const numbered = ownPath(campaign, titleOf(campaign), n);
            if (!reserved.has(numbered)) own = numbered;
        }
        if (campaign.id === report.id) return own;
        used.add(own);
    }
    return path;
}
