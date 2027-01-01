import { describe, expect, it } from 'vitest';
import { t } from '../../i18n';
import { FakeElement } from '../../../tests/mocks/fakeDom';
import { describeSharingDetails, getShareFieldLabels, renderSharingDetails, type SharingDetailsInput } from './CommunitySharingDetails';

const base: SharingDetailsInput = {
    mode: 'progress',
    modeLabel: 'Level 3 — Profile, books + writing activity',
    bookTitle: 'Shail + Trisan',
    activeBookId: 'b1',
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
    aprCampaigns: [],
    activityKeys: ['activity.report_period', 'activity.writing_days', 'activity.words_added', 'activity.stage_mix'],
    sendsDailyActivity: true,
    wordsShared: true,
    preview: { ready: true, blocked: false, building: true, generatedAt: '2026-12-15T17:14:00Z', summary: '16 public fields ready for review.', hash: 'ed1ec0ebe75399aa' },
};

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
    });

    it('reads the active book\'s own record, never the book the connection code was made for (blind spots 2026-12-15)', () => {
        // The code was made for p1 ("Shail + Trisan"); the active book is b2, whose record is p2.
        const book2 = { ...base, bookTitle: 'Book 2', activeBookId: 'b2' };
        expect(value(book2, 'Book')?.value).toBe('Other & others (2)');
        expect(value(book2, 'Title')?.value).toBe('Other');
        expect(value(book2, 'Genre')).toMatchObject({ value: t('ui.communityShareSection.notSet'), empty: true });
        expect(value(book2, 'Custom genre')).toBeUndefined();
        expect(rows(book2).filter(row => row.value.includes('Shail + Trisan')).map(row => row.label)).toEqual(['Progress posts go to', 'Scene counts from']);
    });

    it('says which book the report is about only when it is not the active book', () => {
        // Progress posts go to p1 ("Shail + Trisan"), whichever book is active.
        const book2 = { ...base, bookTitle: 'Book 2', activeBookId: 'b2' };
        expect(value(book2, 'Scene counts from')?.value).toBe('Shail + Trisan');
        expect(value(book2, 'Progress posts go to')?.value).toBe('Shail + Trisan');
        expect(value(base, 'Scene counts from')).toBeUndefined();
        // The daily counts are the active book's. Only Level 4 sends them.
        expect(value(book2, 'Scenes per day from')?.value).toBe('Other');
        expect(value(base, 'Scenes per day from')).toBeUndefined();
        expect(value({ ...book2, sendsDailyActivity: false }, 'Scenes per day from')).toBeUndefined();
        expect(value(base, 'Progress posts go to')).toBeUndefined();
        // Level 2 sends no scene counts, but the report can name the book.
        expect(value({ ...book2, activityKeys: [] }, 'Progress posts go to')?.value).toBe('Shail + Trisan');
        expect(value({ ...book2, website: null }, 'Progress posts go to')).toBeUndefined();
        // No scene counts shared, or Community not read yet: nothing to say.
        expect(value({ ...book2, activityKeys: ['activity.writing_days'] }, 'Scene counts from')).toBeUndefined();
        expect(value({ ...book2, website: null }, 'Scene counts from')).toBeUndefined();
    });

    it('says plainly when the active book has no record on Community', () => {
        const book3 = { ...base, bookTitle: 'Book 3', activeBookId: 'b3' };
        const website = describeSharingDetails(book3)[1];
        expect(website.note).toBe(t('ui.communityShareSection.bookNotOnCommunity', { book: 'Book 3' }));
        expect(website.rows.map(row => row.label)).toEqual(['Author']);
        expect(value(book3, 'Book')?.value).toBe('Book 3 & others (2)');
    });

    it('reads the preview as a status, the field count and a short hash', () => {
        const preview = (input: SharingDetailsInput, label: string) => describeSharingDetails(input).at(-1)?.rows.find(row => row.label === label);
        expect(preview(base, 'Preview status')?.tone).toBe('ok');
        expect(preview(base, 'Fields')?.value).toBe('16 public fields ready for review.');
        expect(preview(base, 'Hash')).toMatchObject({ value: 'ed1ec0ebe753…', mono: true });
        const blocked = { ...base, preview: { ready: false, blocked: true, building: true } };
        expect(preview(blocked, 'Preview status')).toMatchObject({ value: 'Unavailable', tone: 'warn' });
        expect(preview(blocked, 'Hash')).toBeUndefined();
        expect(preview({ ...base, preview: { ready: false, blocked: false, building: true } }, 'Preview status')?.value).toBe('Updating…');
    });

    it('shows no Preview when there is nothing to build, never an "Updating…" that waits forever (blind spots 2026-12-15)', () => {
        // Level 4 with no field chosen: the section builds no preview, so nothing would ever update.
        const zones = describeSharingDetails({ ...base, mode: 'scene_text', preview: { ready: false, blocked: false, building: false } });
        expect(zones.some(zone => zone.title === t('ui.communityShareSection.detailsPreview'))).toBe(false);
        expect(zones.flatMap(zone => zone.rows).some(row => row.value === t('ui.communityShareSection.detailsUpdating'))).toBe(false);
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

    it('marks each zone that draws a title, so its space above needs no :has()', () => {
        const parent = new FakeElement();
        renderSharingDetails(parent as unknown as HTMLElement, base);
        const zones = parent.find('ert-sharing-details__zone');
        expect(zones.length).toBe(describeSharingDetails(base).length);
        for (const zone of zones) {
            const titled = zone.children.some(child => child.hasClass('ert-sharing-details__head'));
            expect(zone.hasClass('ert-sharing-details__zone--titled')).toBe(titled);
        }
        expect(zones.some(zone => zone.hasClass('ert-sharing-details__zone--titled'))).toBe(true);
    });
});
