import { vi } from 'vitest';
import * as obsidian from 'obsidian';
import { reportBook } from '../../src/communityShare/communityShareClient';
import { normalizeCommunityShareSettings } from '../../src/communityShare/communityShareSettings';

/**
 * Lets the client learn, as it does from Community, which book in the vault
 * its connection is for: the book progress posts go to. Tests about something
 * else start from there, so the report asks nothing first. It leaves the
 * test's own requestUrl mock as it found it, with no calls on it.
 */
export async function learnReportBook(plugin: unknown, bookKey = 'book-1'): Promise<void> {
    const vault = plugin as { settings: { communityShare: Parameters<typeof normalizeCommunityShareSettings>[0] } };
    const settings = normalizeCommunityShareSettings(vault.settings.communityShare);
    const { projectId } = settings.connection;
    const request = vi.spyOn(obsidian, 'requestUrl');
    const own = request.getMockImplementation();
    request.mockImplementation((async () => ({
        status: 200,
        text: JSON.stringify({ ok: true, connected_project_id: projectId, profile: null, projects: [{ id: projectId, plugin_book_key: bookKey, title: 'On Community', visibility: 'public' }] }),
    })) as never);
    await reportBook(plugin as never, settings);
    if (own) request.mockImplementation(own);
    else request.mockReset();
    request.mockClear();
}
