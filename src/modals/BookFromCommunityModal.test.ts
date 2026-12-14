import type { App } from 'obsidian';
import { describe, expect, it, vi } from 'vitest';
import type RadialTimelinePlugin from '../main';
import { BookFromCommunityModal } from './BookFromCommunityModal';

function preview() {
    const connection = { status: 'connected', profileId: 'author-a', connectionId: 'vault-a' };
    const plugin = { settings: { communityShare: { connection } } } as unknown as RadialTimelinePlugin;
    const modal = new BookFromCommunityModal({} as App, plugin, 'transfer');
    const render = vi.fn();
    const close = vi.spyOn(modal, 'close');
    Object.assign(modal, { applyShell: vi.fn(), render, loading: false, plan: { title: 'Old preview' } });
    return { modal, connection, close, render };
}

describe('Community book preview after Acts setup', () => {
    it('resumes the preview for the same connection', () => {
        const { modal, close, render } = preview();
        modal.onOpen();
        expect(close).not.toHaveBeenCalled();
        expect(render).toHaveBeenCalledOnce();
    });

    it.each(['connectionId', 'profileId'] as const)('rejects an old preview when %s changes', key => {
        const { modal, connection, close, render } = preview();
        connection[key] = 'replacement';
        modal.onOpen();
        expect(close).toHaveBeenCalledOnce();
        expect(render).not.toHaveBeenCalled();
    });

    it('blocks a disconnect that leaves both identifiers in local settings', async () => {
        const { modal, connection, close, render } = preview();
        connection.status = 'disconnected';
        modal.onOpen();
        expect(close).toHaveBeenCalledOnce();
        expect(render).not.toHaveBeenCalled();
        close.mockClear();
        await modal['run']();
        expect(close).toHaveBeenCalledOnce();
    });

    it('rechecks the connection before creating a folder or writing notes', async () => {
        const { modal, connection, close } = preview();
        const checkFolder = vi.fn(() => ({ folder: '', problem: { kind: 'empty' } }));
        Object.assign(modal, { checkFolder });
        connection.connectionId = 'replacement';
        await modal['run']();
        expect(checkFolder).not.toHaveBeenCalled();
        expect(close).toHaveBeenCalledOnce();
    });
});
