import { describe, expect, it } from 'vitest';
import { t } from '../../i18n';
import { describeSharingDetails, getShareFieldLabels, type SharingDetailsInput } from './CommunitySharingDetails';

const base: SharingDetailsInput = {
    mode: 'progress',
    modeLabel: 'Level 3 — Profile, books + writing activity',
    bookTitle: 'Shail + Trisan',
    isConnected: true,
    website: {
        context: {
            ok: true,
            connected_project_id: 'p1',
            profile: { id: 'u1', handle: 'eric-taylor', display_name: 'Eric Rhys Taylor' } as never,
            projects: [
                { id: 'p1', plugin_book_key: 'b1', title: 'Shail + Trisan', logline: null, status: 'revising', genre_l1: 'Science Fiction', genre_l2: 'Cyberpunk', genre_l3: null, custom_genre_label: 'Biopunk', visibility: 'public' },
                { id: 'p2', plugin_book_key: 'b2', title: 'Other', logline: null, status: null, genre_l1: null, genre_l2: null, genre_l3: null, custom_genre_label: null, visibility: 'public' },
            ],
        },
    },
    websiteProject: null,
    aprCampaigns: [],
    activityKeys: ['activity.report_period', 'activity.writing_days', 'activity.words_added', 'activity.stage_mix'],
    sendsDailyActivity: true,
    wordsShared: true,
    preview: { ready: true, blocked: false, generatedAt: '2026-12-15T17:14:00Z', summary: '16 public fields ready for review.', hash: 'ed1ec0ebe75399aa' },
};
base.websiteProject = base.website!.context!.projects[0];

const rows = (input: SharingDetailsInput) => describeSharingDetails(input).flatMap(zone => zone.rows);
const value = (input: SharingDetailsInput, label: string) => rows(input).find(row => row.label === label);

describe('Review sharing details', () => {
    it('reads each website fact as its own row, with the genre path and the "& others" count', () => {
        expect(value(base, 'Book')?.value).toBe('Shail + Trisan & others (2)');
        expect(value(base, 'Author')?.value).toBe('Eric Rhys Taylor @eric-taylor');
        expect(value(base, 'Genre')?.value).toBe('Science Fiction › Cyberpunk');
        expect(value(base, 'Custom genre')?.value).toBe('Biopunk');
        expect(value(base, 'Description')).toMatchObject({ value: t('ui.communityShareSection.notSet'), empty: true });
    });

    it('groups writing activity into Writing and Scenes rows, then the per-day rows', () => {
        expect(value(base, 'Writing')?.value).toBe('Report period · Writing days · Words this week');
        expect(value(base, 'Scenes')?.value).toBe('Current stage mix (whole book)');
        expect(value(base, 'Per day')).toBeDefined();
        expect(value(base, 'Words per day')).toBeDefined();
        expect(value(base, 'Writing-time pattern')).toBeDefined();

        const noWords = { ...base, wordsShared: false };
        expect(value(noWords, 'Words per day')).toBeUndefined();
        const weekly = { ...base, sendsDailyActivity: false };
        expect(value(weekly, 'Per day')).toBeUndefined();
        expect(value(weekly, 'Writing-time pattern')).toBeUndefined();
    });

    it('at Level 2, says Level 3 adds writing activity, and lists each APR campaign', () => {
        const level2 = {
            ...base,
            mode: 'profile_books' as const,
            activityKeys: [],
            sendsDailyActivity: false,
            aprCampaigns: [{ name: 'Weekly', bookTitle: undefined, frequency: 'weekly' }],
        };
        expect(value(level2, 'Writing activity')?.value).toBe(t('ui.communityShareSection.detailsLevel3Adds'));
        expect(value(level2, 'APR')?.value).toBe(`Weekly · ${t('ui.communityShareSection.noBook')} · weekly`);
        expect(describeSharingDetails(level2).some(zone => zone.note === t('ui.communityShareSection.detailsAprLands'))).toBe(true);
        expect(value(base, 'APR')?.value).toBe(t('ui.communityShareSection.detailsAprNone'));
    });

    it('at Private, shows the book, the level and what stays as it is, and nothing else', () => {
        const zones = describeSharingDetails({ ...base, mode: 'private', modeLabel: 'Level 1 — Private' });
        expect(zones).toHaveLength(1);
        expect(zones[0].rows.map(row => row.label)).toEqual(['Book', 'Sharing', 'Writing activity', 'Profile, books and posts', 'Connection']);
        expect(zones[0].rows[2].value).toBe('Offline');
        const notConnected = describeSharingDetails({ ...base, mode: 'private', modeLabel: 'Level 1 — Private', isConnected: false });
        expect(notConnected[0].rows.map(row => row.label)).not.toContain('Connection');
    });

    it('says why the website rows are missing: not connected, still loading, or the read failed', () => {
        const website = (input: SharingDetailsInput) => describeSharingDetails(input)[1];
        expect(website({ ...base, isConnected: false }).note).toBe(t('ui.communityShareSection.detailsConnectToLoad'));
        expect(website({ ...base, website: null }).note).toBe(t('ui.communityShareSection.loadingProfile'));
        expect(website({ ...base, website: { error: 'offline' } }).note).toBe(t('ui.communityShareSection.websiteLoadError', { error: 'offline' }));
        expect(website({ ...base, websiteProject: null }).note).toBe(t('ui.communityShareSection.projectNotFound'));
    });

    it('reads the preview as a status, the field count and a short hash', () => {
        const preview = (input: SharingDetailsInput, label: string) => describeSharingDetails(input).at(-1)?.rows.find(row => row.label === label);
        expect(preview(base, 'Preview status')?.tone).toBe('ok');
        expect(preview(base, 'Fields')?.value).toBe('16 public fields ready for review.');
        expect(preview(base, 'Hash')).toMatchObject({ value: 'ed1ec0ebe753…', mono: true });
        const blocked = { ...base, preview: { ready: false, blocked: true } };
        expect(preview(blocked, 'Preview status')).toMatchObject({ value: 'Unavailable', tone: 'warn' });
        expect(preview(blocked, 'Hash')).toBeUndefined();
        expect(preview({ ...base, preview: { ready: false, blocked: false } }, 'Preview status')?.value).toBe('Updating…');
    });

    it('gives every row a name of its own, so the book status and the preview status read apart', () => {
        const labels = rows(base).map(row => row.label);
        expect(labels.filter((label, index) => labels.indexOf(label) !== index)).toEqual([]);
        expect(value(base, 'Book status')?.value).toBe('Revising');
    });

    it('names each activity field the way the rest of Settings does', () => {
        const fieldLabels = getShareFieldLabels();
        const all = { ...base, activityKeys: ['activity.minutes_total', 'activity.session_count', 'activity.completed_scene_count'] as SharingDetailsInput['activityKeys'] };
        expect(value(all, 'Writing')?.value).toBe(`${fieldLabels['activity.minutes_total']} · ${fieldLabels['activity.session_count']}`);
        expect(value(all, 'Scenes')?.value).toBe(fieldLabels['activity.completed_scene_count']);
    });

    it('says scene text stays in the vault below Level 4, where no scene can be sent', () => {
        const stays = t('ui.communityShareSection.detailsSceneTextStays');
        expect(value(base, 'Scene text')?.value).toBe(stays);
        expect(value({ ...base, mode: 'profile_books' }, 'Scene text')?.value).toBe(stays);
        expect(value({ ...base, mode: 'scene_text' }, 'Scene text')?.value).toBe(t('ui.communityShareSection.detailsSceneTextValue'));
    });
});
