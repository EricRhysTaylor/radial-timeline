/*
 * Radial Timeline (tm) Plugin for Obsidian
 * Copyright (c) 2025 Eric Rhys Taylor
 * Licensed under the Radial Timeline Source-Available License. See LICENSE file for details.
 */

// Review sharing details, under Vault sharing: the Complete Preview drawn as
// Instrument Panel readouts. Each zone is a plain title over ruled label/value
// rows. It reads what the section already holds and changes nothing.

import { setIcon } from 'obsidian';
import type { CommunityShareContext, CommunityShareContextProject } from '../../communityShare/communityShareClient';
import { COMMUNITY_MY_BOOKS_URL } from '../../communityShare/communityMailbox';
import type { CommunityShareMode } from '../../communityShare/communityShareSettings';
import { formatCommunityDate } from '../../communityShare/sharingWords';
import type { CommunityShareFieldKey } from '../../types/settings';
import { t } from '../../i18n';

type ActivityKey = Extract<CommunityShareFieldKey, `activity.${string}`>;

export interface SharingDetailsInput {
    mode: CommunityShareMode;
    /** The level's name as the Vault sharing menu shows it. */
    modeLabel: string;
    /** The active book's public name in this vault, before the "& others" count. */
    bookTitle?: string;
    /** The active book's id in Book Manager: its Community record carries it as plugin_book_key. */
    activeBookId?: string;
    isConnected: boolean;
    /** The website read: its answer, or why it failed. Absent while it loads. */
    website: { context?: CommunityShareContext; error?: string } | null;
    aprCampaigns: Array<{ name: string; bookTitle?: string; frequency: string }>;
    /** Shared writing-activity fields, in manifest order. */
    activityKeys: ActivityKey[];
    sendsDailyActivity: boolean;
    wordsShared: boolean;
    /** `building`: the section is building a preview now (the level shares at least one field). */
    preview: { ready: boolean; blocked: boolean; building: boolean; generatedAt?: string; summary?: string; hash?: string };
}

export interface SharingDetailsRow {
    label: string;
    value: string;
    /** The website has nothing here yet. */
    empty?: boolean;
    mono?: boolean;
    tone?: 'ok' | 'warn';
}

export interface SharingDetailsZone {
    title?: string;
    link?: { text: string; href: string };
    rows: SharingDetailsRow[];
    note?: string;
}

const list = (items: string[]): string => items.join(' · ');

const getProjectStatusLabels = (): Record<string, string> => ({
    drafting: t('ui.communityShareSection.projectStatusDrafting'),
    revising: t('ui.communityShareSection.projectStatusRevising'),
    querying: t('ui.communityShareSection.projectStatusQuerying'),
    published: t('ui.communityShareSection.projectStatusPublished'),
    hiatus: t('ui.communityShareSection.projectStatusHiatus')
});

// Every activity field has a row to sit in, so a new one cannot go unlisted.
const ACTIVITY_GROUP: Record<ActivityKey, 'writing' | 'scenes'> = {
    'activity.report_period': 'writing',
    'activity.writing_days': 'writing',
    'activity.minutes_total': 'writing',
    'activity.words_added': 'writing',
    'activity.session_count': 'writing',
    'activity.mode_mix': 'writing',
    'activity.streak': 'writing',
    'activity.exact_session_timestamps': 'writing',
    'activity.scenes_completed_by_stage': 'scenes',
    'activity.stage_mix': 'scenes',
    'activity.completed_scene_count': 'scenes',
    'activity.revised_scene_count': 'scenes'
};

/**
 * The one name for each shared field, wherever Settings lists it. The field
 * manifest itself is wire-level machinery; authors choose a level, not fields.
 */
export const getShareFieldLabels = (): Record<CommunityShareFieldKey, string> => ({
    'project.title': t('ui.communityShareSection.fieldProjectTitle'),
    'project.alias': t('ui.communityShareSection.fieldProjectAlias'),
    'project.status': t('ui.communityShareSection.fieldProjectStatus'),
    'project.genre': t('ui.communityShareSection.fieldGenre'),
    'project.custom_genre_label': t('ui.communityShareSection.fieldCustomGenreNote'),
    'activity.report_period': t('ui.communityShareSection.fieldReportPeriod'),
    'activity.writing_days': t('ui.communityShareSection.fieldWritingDays'),
    'activity.minutes_total': t('ui.communityShareSection.fieldMinutesThisWeek'),
    'activity.words_added': t('ui.communityShareSection.fieldWordsThisWeek'),
    'activity.session_count': t('ui.communityShareSection.fieldSessionCount'),
    'activity.mode_mix': t('ui.communityShareSection.fieldModeMix'),
    'activity.scenes_completed_by_stage': t('ui.communityShareSection.fieldCompletedByStage'),
    'activity.stage_mix': t('ui.communityShareSection.fieldStageMix'),
    'activity.completed_scene_count': t('ui.communityShareSection.fieldCompletedSceneCount'),
    'activity.revised_scene_count': t('ui.communityShareSection.fieldRevisedSceneCount'),
    'activity.streak': t('ui.communityShareSection.fieldStreak'),
    'structure.real_scene_titles': t('ui.communityShareSection.fieldRealSceneTitles'),
    'activity.exact_session_timestamps': t('ui.communityShareSection.fieldExactTimestamps')
});

/**
 * The book's title, plus "& others (N)" when the website shares more than one
 * book. Only `public` books count: project sync makes a private listing for
 * every local book, and those must not raise the count.
 */
export function formatSharingDetailsTitle(baseTitle: string, context?: CommunityShareContext): string {
    const sharedCount = context?.projects.filter(project => project.visibility === 'public').length ?? 0; // SAFE: no website answer yet, so no book is known to be public
    return sharedCount > 1 ? t('ui.communityShareSection.previewTitleWithOthers', { title: baseTitle, count: sharedCount }) : baseTitle;
}

/**
 * The active book's own record on Community, matched by its Book Manager id.
 * Never the book the connection code was made for: with another book active,
 * that one's title and description are not this book's.
 */
export function findActiveBookProject(context: CommunityShareContext | undefined, activeBookId: string | undefined): CommunityShareContextProject | null {
    if (!context || !activeBookId) return null;
    return context.projects.find(project => project.plugin_book_key === activeBookId) ?? null;
}

/**
 * The book the report is saved under on Community, when it isn't the active
 * one: the report's name and scene counts are that book's.
 */
function findOtherReportedProject(input: SharingDetailsInput): CommunityShareContextProject | null {
    const context = input.website?.context;
    const reported = context?.projects.find(project => project.id === context.connected_project_id);
    return reported && reported.plugin_book_key !== input.activeBookId ? reported : null;
}

function websiteZone(input: SharingDetailsInput): SharingDetailsZone {
    const zone: SharingDetailsZone = {
        title: t('ui.communityShareSection.fromWebsiteKicker'),
        link: { text: t('ui.communityShareSection.detailsEditOnMyBooks'), href: COMMUNITY_MY_BOOKS_URL },
        rows: []
    };
    const context = input.website?.context;
    if (!input.isConnected) {
        zone.note = t('ui.communityShareSection.detailsConnectToLoad');
    } else if (input.website?.error) {
        zone.note = t('ui.communityShareSection.websiteLoadError', { error: input.website.error });
    } else if (!context) {
        zone.note = t('ui.communityShareSection.loadingProfile');
    } else {
        const notSet = t('ui.communityShareSection.notSet');
        const row = (label: string, value: string | null | undefined): SharingDetailsRow => (
            value ? { label, value } : { label, value: notSet, empty: true }
        );
        const profile = context.profile;
        const author = profile?.display_name && profile.handle
            ? `${profile.display_name} @${profile.handle}`
            : profile?.display_name || (profile?.handle ? `@${profile.handle}` : undefined);
        zone.rows.push(row(t('ui.communityShareSection.chipAuthor'), author));
        const project = findActiveBookProject(context, input.activeBookId);
        if (project) {
            const genre = [project.genre_l1, project.genre_l2, project.genre_l3].filter(Boolean).join(' › ');
            zone.rows.push(
                row(t('ui.communityShareSection.chipTitle'), project.title),
                row(t('ui.communityShareSection.detailsBookStatus'), project.status ? getProjectStatusLabels()[project.status] ?? project.status : null),
                row(t('ui.communityShareSection.chipGenre'), genre)
            );
            if (project.custom_genre_label) zone.rows.push(row(t('ui.communityShareSection.chipCustomGenre'), project.custom_genre_label));
            zone.rows.push(row(t('ui.communityShareSection.chipDescription'), project.logline));
        } else {
            zone.note = t('ui.communityShareSection.bookNotOnCommunity', { book: input.bookTitle || t('ui.communityShareSection.noActiveProject') });
        }
    }
    return zone;
}

function vaultZones(input: SharingDetailsInput, bookTitle: string | undefined): SharingDetailsZone[] {
    const dates: SharingDetailsZone = {
        title: t('ui.communityShareSection.fromVaultKicker'),
        rows: [
            { label: t('ui.communityShareSection.detailsTargetDates'), value: t('ui.communityShareSection.detailsTargetDatesValue') },
            { label: t('ui.communityShareSection.detailsZeroDraft'), value: t('ui.communityShareSection.detailsZeroDraftValue') }
        ],
        note: t('ui.communityShareSection.detailsPrivateUntilRevealed')
    };

    const apr: SharingDetailsZone = input.aprCampaigns.length > 0
        ? {
            rows: input.aprCampaigns.map(campaign => ({
                label: t('ui.communityShareSection.chipApr'),
                value: list([campaign.name, campaign.bookTitle ?? t('ui.communityShareSection.noBook'), campaign.frequency]) // SAFE: says plainly that the campaign has no book
            })),
            note: t('ui.communityShareSection.detailsAprLands')
        }
        : { rows: [{ label: t('ui.communityShareSection.chipApr'), value: t('ui.communityShareSection.detailsAprNone') }] };

    const activity: SharingDetailsZone = { rows: [] };
    if (input.activityKeys.length === 0) {
        activity.rows.push({ label: t('ui.communityShareSection.detailsWritingActivity'), value: t('ui.communityShareSection.detailsLevel3Adds') });
    } else {
        const labels = getShareFieldLabels();
        const group = (name: 'writing' | 'scenes') => input.activityKeys.filter(key => ACTIVITY_GROUP[key] === name).map(key => labels[key]);
        const writing = group('writing');
        const scenes = group('scenes');
        if (writing.length) activity.rows.push({ label: t('ui.communityShareSection.detailsWriting'), value: list(writing) });
        if (scenes.length) activity.rows.push({ label: t('ui.communityShareSection.detailsScenes'), value: list(scenes) });
        const reported = scenes.length ? findOtherReportedProject(input) : null;
        if (reported) activity.rows.push({ label: t('ui.communityShareSection.detailsSceneCountsFrom'), value: reported.title });
        if (input.sendsDailyActivity) {
            activity.rows.push({ label: t('ui.communityShareSection.detailsPerDay'), value: t('ui.communityShareSection.detailsPerDayValue') });
            // The scenes finished each day are counted in the active book, whichever book the report is about.
            if (reported && bookTitle) activity.rows.push({ label: t('ui.communityShareSection.detailsDailyScenesFrom'), value: bookTitle });
            if (input.wordsShared) {
                activity.rows.push({ label: t('ui.communityShareSection.detailsWordsPerDay'), value: t('ui.communityShareSection.detailsWordsPerDayValue') });
            }
            activity.rows.push({ label: t('ui.communityShareSection.chipWritingTimePattern'), value: t('ui.communityShareSection.detailsWritingTimeValue') });
        }
    }
    return [dates, apr, activity];
}

/** The zones Review sharing details shows, top to bottom. */
export function describeSharingDetails(input: SharingDetailsInput): SharingDetailsZone[] {
    // The name Community shows for the active book, else this vault's public name for it.
    const bookTitle = findActiveBookProject(input.website?.context, input.activeBookId)?.title || input.bookTitle;
    const head: SharingDetailsZone = {
        rows: [
            bookTitle
                ? { label: t('ui.communityShareSection.detailsBook'), value: formatSharingDetailsTitle(bookTitle, input.website?.context) }
                : { label: t('ui.communityShareSection.detailsBook'), value: t('ui.communityShareSection.noActiveProject'), empty: true },
            { label: t('ui.communityShareSection.detailsSharing'), value: input.modeLabel }
        ]
    };
    if (input.mode === 'private') {
        head.rows.push(
            { label: t('ui.communityShareSection.detailsWritingActivity'), value: t('ui.communityShareSection.detailsOffline') },
            { label: t('ui.communityShareSection.detailsProfileBooksPosts'), value: t('ui.communityShareSection.detailsStayAsTheyAre') }
        );
        if (input.isConnected) {
            head.rows.push({ label: t('ui.communityShareSection.detailsConnection'), value: t('ui.communityShareSection.detailsStaysInPlace') });
        }
        return [head];
    }
    const reported = findOtherReportedProject(input);
    if (reported) head.rows.push({ label: t('ui.communityShareSection.detailsPostsGoTo'), value: reported.title });

    const stays: SharingDetailsZone = {
        title: t('ui.communityShareSection.staysKicker'),
        rows: [
            {
                label: t('ui.communityShareSection.detailsSceneText'),
                // Only Level 4 can send a scene; below it, all scene text stays here.
                value: input.mode === 'scene_text'
                    ? t('ui.communityShareSection.detailsSceneTextValue')
                    : t('ui.communityShareSection.detailsSceneTextStays')
            },
            { label: t('ui.communityShareSection.detailsAlwaysHere'), value: t('ui.communityShareSection.detailsAlwaysHereValue') }
        ]
    };

    const zones = [head, websiteZone(input), ...vaultZones(input, bookTitle), stays];
    const { preview } = input;
    const status: SharingDetailsRow | null = preview.ready
        ? {
            label: t('ui.communityShareSection.detailsPreviewStatus'),
            value: t('ui.communityShareSection.detailsReady', {
                date: preview.generatedAt ? formatCommunityDate(preview.generatedAt) : t('ui.communityShareSection.timeNotRecorded')
            }),
            tone: 'ok'
        }
        : preview.blocked
            ? { label: t('ui.communityShareSection.detailsPreviewStatus'), value: t('ui.communityShareSection.detailsUnavailable'), tone: 'warn' }
            // "Updating…" only while a preview is being built; with nothing to build, no Preview zone.
            : preview.building
                ? { label: t('ui.communityShareSection.detailsPreviewStatus'), value: t('ui.communityShareSection.detailsUpdating') }
                : null;
    if (!status) return zones;
    const previewZone: SharingDetailsZone = { title: t('ui.communityShareSection.detailsPreview'), rows: [status] };
    if (preview.summary) previewZone.rows.push({ label: t('ui.communityShareSection.detailsFields'), value: preview.summary });
    if (preview.hash) previewZone.rows.push({ label: t('ui.communityShareSection.detailsHash'), value: `${preview.hash.slice(0, 12)}…`, mono: true });
    return [...zones, previewZone];
}

/** Draws the zones into the open fold. */
export function renderSharingDetails(parent: HTMLElement, input: SharingDetailsInput): void {
    const body = parent.createDiv({ cls: 'ert-sharing-details' });
    for (const zone of describeSharingDetails(input)) {
        const section = body.createDiv({ cls: 'ert-sharing-details__zone' });
        if (zone.title) {
            // A titled zone stands apart from the one above it (a class, not :has()).
            section.addClass('ert-sharing-details__zone--titled');
            const head = section.createDiv({ cls: 'ert-sharing-details__head' });
            head.createEl('h4', { cls: 'ert-sharing-details__title', text: zone.title });
            if (zone.link) {
                const link = head.createEl('a', {
                    cls: 'ert-sharing-details__link',
                    text: zone.link.text,
                    href: zone.link.href,
                    attr: { target: '_blank', rel: 'noopener' }
                });
                setIcon(link.createSpan({ attr: { 'aria-hidden': 'true' } }), 'external-link');
            }
        }
        if (zone.rows.length) {
            const rows = section.createEl('dl', { cls: 'ert-sharing-details__rows' });
            for (const row of zone.rows) {
                const item = rows.createDiv({ cls: 'ert-sharing-details__row' });
                item.createEl('dt', { text: row.label });
                const value = item.createEl('dd');
                if (row.empty) value.addClass('is-empty');
                if (row.mono) value.addClass('is-mono');
                if (row.tone) {
                    value.addClass(`is-${row.tone}`);
                    setIcon(value.createSpan({ cls: 'ert-sharing-details__icon', attr: { 'aria-hidden': 'true' } }), row.tone === 'ok' ? 'check' : 'alert-triangle');
                }
                value.createSpan({ text: row.value });
            }
        }
        if (zone.note) section.createEl('p', { cls: 'ert-sharing-details__note', text: zone.note });
    }
}
