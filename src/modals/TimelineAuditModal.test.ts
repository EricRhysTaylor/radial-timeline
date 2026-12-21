import { describe, expect, it, vi } from 'vitest';
import { App, Modal } from 'obsidian';
import type RadialTimelinePlugin from '../main';
import { TimelineAuditModal } from './TimelineAuditModal';

describe('Date audit window', () => {
    it('reuses a manually reopened window when activity requests the original job', () => {
        const app = {} as App; // SAFE: only used as the registry key
        const plugin = {} as RadialTimelinePlugin; // SAFE: no scan is started here
        const open = vi.spyOn(Modal.prototype, 'open').mockImplementation(function (this: Modal) {
            Object.assign(this.modalEl, { isConnected: true, focus: vi.fn() });
        });
        try {
            const first = new TimelineAuditModal(app, plugin);
            first.open();
            first.onClose();
            const next = new TimelineAuditModal(app, plugin);
            next.open();
            new TimelineAuditModal(app, plugin).open();
            expect(open).toHaveBeenCalledTimes(2);
            expect(next.modalEl.focus).toHaveBeenCalledOnce();
            next.onClose();
        } finally {
            open.mockRestore();
        }
    });
});
