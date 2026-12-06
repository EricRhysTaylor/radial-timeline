/**
 * The row under the level picker says what the website shows. Choosing a
 * level sends nothing: until Begin sharing, the website keeps showing Private
 * (or the last level sent), and the row says so.
 */

import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { buildCommunityShareModeUpdate, buildDefaultCommunityShareSettings } from '../../communityShare/communityShareSettings';
import { t, tCount } from '../../i18n';
import type { CommunityShareSettings } from '../../types/settings';
import { createSharedRead, describeCommunitySharingState, describeVaultToCommunity } from './CommunityShareSection';
import { formatCommunityDate } from '../../communityShare/sharingWords';

function connected(next: Partial<CommunityShareSettings> = {}): CommunityShareSettings {
    const settings = buildDefaultCommunityShareSettings();
    return {
        ...settings,
        connection: { status: 'connected', connectionId: 'conn-1', secretId: 'secret-1' },
        ...next,
    };
}

const ready = { status: 'ready' as const, previewHash: 'preview', payloadHash: 'payload' };
const level2 = () => connected({ ...buildCommunityShareModeUpdate('profile_books'), preview: ready });

describe('the sharing level row', () => {
    it('a chosen level that was never sent reads as not sent, and the website as Private', () => {
        const state = describeCommunitySharingState(level2());
        expect(state.name).toBe(t('ui.communityShareSection.notSentName', { level: t('ui.communityShareSection.modeShortProfileBooks') }));
        expect(state.desc).toBe(t('ui.communityShareSection.notSentPrivateDesc', { level: t('ui.communityShareSection.modeShortProfileBooks') }));
        expect(state.action).toBe('begin');
        expect(state.canBegin).toBe(true);
    });

    it('after a level change over a live share, names the last shared level as what the website shows', () => {
        const settings = level2();
        settings.publishHistory = [{ id: 'p1', action: 'publish', status: 'success', at: '2026-11-18T10:00:00Z' }];
        const state = describeCommunitySharingState(settings);
        expect(state.desc).toBe(t('ui.communityShareSection.notSentLiveDesc', { level: t('ui.communityShareSection.modeShortProfileBooks') }));
        expect(state.action).toBe('begin');
    });

    it('once sent, names the level in effect on the website and offers Pause', () => {
        const settings = level2();
        settings.scheduledPublishEnabled = true;
        const state = describeCommunitySharingState(settings);
        expect(state.name).toBe(t('ui.communityShareSection.websiteLevelName', { level: t('ui.communityShareSection.modeShortProfileBooks') }));
        expect(state.desc).toBe(t('ui.communityShareSection.sharingOn'));
        expect(state.action).toBe('pause');
    });

    it('waits on the preview before Begin sharing can be pressed', () => {
        const state = describeCommunitySharingState(connected({ ...buildCommunityShareModeUpdate('progress') }));
        expect(state.action).toBe('begin');
        expect(state.canBegin).toBe(false);
        expect(state.name).toBe(t('ui.communityShareSection.notSentName', { level: t('ui.communityShareSection.modeShortProgress') }));
    });

    it('at Private, the website shows Private and the next step is choosing a level', () => {
        const state = describeCommunitySharingState(connected());
        expect(state.name).toBe(t('ui.communityShareSection.websiteLevelName', { level: t('ui.communityShareSection.modeShortPrivate') }));
        expect(state.desc).toBe(t('ui.communityShareSection.privateNextStep'));
        expect(state.canBegin).toBe(false);
    });

    it('before connecting, says the next steps and names no level', () => {
        const state = describeCommunitySharingState({ ...buildDefaultCommunityShareSettings(), ...buildCommunityShareModeUpdate('profile_books'), preview: ready });
        expect(state.name).toBeNull();
        expect(state.desc).toBe(t('ui.communityShareSection.nextSteps'));
        expect(state.canBegin).toBe(false);
    });

    it('while paused, offers Resume', () => {
        const settings = level2();
        settings.sharingPaused = true;
        const state = describeCommunitySharingState(settings);
        expect(state.action).toBe('resume');
        expect(state.name).toBe(t('ui.communityShareSection.websiteLevelPausedName'));
    });

    it('while paused, says it was paused in Radial Timeline and when, and whether Community has heard', () => {
        const settings = level2();
        settings.sharingPaused = true;
        settings.sharingPausedAt = '2026-11-22T13:20:00Z';
        const date = formatCommunityDate('2026-11-22T13:20:00Z');
        expect(describeCommunitySharingState(settings).desc).toBe(t('ui.communitySharing.pausedHere', { date }));
        settings.sharingNoticeOwed = { action: 'pause', pausedAt: '2026-11-22T13:20:00Z' };
        expect(describeCommunitySharingState(settings).desc).toBe(t('ui.communitySharing.pausedHereUntold', { date }));
        // A pause from before its time was kept.
        settings.sharingPausedAt = undefined;
        settings.sharingNoticeOwed = undefined;
        expect(describeCommunitySharingState(settings).desc).toBe(t('ui.communityShareSection.pausedDesc'));
    });

    it('closed, Vault → Community says the level, only known counts above zero, and the sync state', () => {
        expect(describeVaultToCommunity(level2(), {})).toBe([
            t('ui.communityShareSection.modeShortProfileBooks'),
            t('ui.communityShareSection.summaryNothingShared'),
            t('ui.communityShareSection.summaryNotStarted'),
        ].join(' · '));
        const sending = level2();
        sending.scheduledPublishEnabled = true;
        sending.connection = { ...sending.connection, lastSyncedAt: '2026-11-21T10:00:00Z' };
        expect(describeVaultToCommunity(sending, { books: 1, timelines: 0, releasedScenes: 3 })).toBe([
            t('ui.communityShareSection.modeShortProfileBooks'),
            tCount('sharedBook', 1),
            tCount('releasedScene', 3),
            t('ui.communityShareSection.summaryLastSent', { date: formatCommunityDate('2026-11-21T10:00:00Z') }),
        ].join(' · '));
        const paused = level2();
        paused.sharingPaused = true;
        expect(describeVaultToCommunity(paused, { timelines: 2 })).toContain(t('ui.communityShareSection.summaryPaused'));
    });

    it('says the next step in its copy, never what will not happen', () => {
        const level = t('ui.communityShareSection.modeShortProfileBooks');
        for (const text of [
            t('ui.communityShareSection.notSentPrivateDesc', { level }),
            t('ui.communityShareSection.notSentLiveDesc', { level }),
            t('ui.communityShareSection.pausedDesc'),
            t('ui.communityShareSection.timelineDetailsDesc'),
            t('ui.communityShareSection.modeNoteSceneText'),
            t('ui.communityShareSection.sceneTextTimelineFirst'),
            t('ui.communityShareSection.releasedChanged'),
            t('ui.communityShareSection.timelineShareOff'),
            t('ui.communityShareSection.timelineStopNote'),
            t('ui.communityShareSection.highlightPrivate'),
            t('ui.sceneReleaseModal.sendSubtitleUpdate'),
            t('ui.sceneReleaseModal.sendSceneMissing'),
            t('ui.sceneReleaseModal.previewChanged'),
            t('ui.sceneReleaseModal.revisionConflict'),
            t('ui.communityShareClient.sceneReleasePaused'),
        ]) {
            expect(text).not.toMatch(/\b(never|nothing|unless|won't|can't|isn't|doesn't|only when|tick)\b/i);
            expect(text).not.toMatch(/readers you name/i);
        }
    });
});

// CR-2026-11-22, check 4: Settings → Community closed and opened again while
// the first sharing-state read is out must still leave "Checking…" when the
// read finishes. Until now the read redrew only the window that started it.
describe('a read the section waits for', () => {
    it('draws again the window open when the read finishes, not the one that started it', async () => {
        const wait = createSharedRead();
        let finish: () => void = () => undefined;
        let reads = 0;
        const read = () => {
            reads += 1;
            return new Promise<void>(resolve => { finish = resolve; });
        };
        const drawn: string[] = [];
        wait(read, () => drawn.push('first window'));
        wait(read, () => drawn.push('reopened window'));
        expect(reads).toBe(1);
        expect(drawn).toEqual([]);
        finish();
        await new Promise(resolve => setTimeout(resolve, 0));
        expect(drawn).toEqual(['reopened window']);
        // The next draw after it starts a fresh read.
        wait(read, () => drawn.push('later window'));
        expect(reads).toBe(2);
    });

    it('the badge read and the website read both go through it', () => {
        const source = readFileSync(new URL('./CommunityShareSection.ts', import.meta.url), 'utf8');
        expect(source).not.toMatch(/vaultStateInflight|websiteContextInflight/);
        expect(source).toMatch(/const readVaultState = createSharedRead\(\);/);
        expect(source).toMatch(/const readWebsiteContext = createSharedRead\(\);/);
        expect(source).toMatch(/readVaultState\(\s*\(\) => fetchVaultSharingState\(plugin\)/);
        expect(source).toMatch(/readWebsiteContext\(\s*\(\) => fetchCommunityShareContext\(plugin\)/);
    });
});
