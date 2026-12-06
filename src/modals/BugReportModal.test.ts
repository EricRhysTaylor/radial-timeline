import { describe, expect, it, vi } from 'vitest';
import type { App } from 'obsidian';
import type RadialTimelinePlugin from '../main';

const fileBugReportToCommunity = vi.fn(async () => ({ requestId: 'request-1' }));
vi.mock('../communityShare/communityShareClient', () => ({
    fileBugReportToCommunity: (...args: unknown[]) => fileBugReportToCommunity(...(args as [])),
    communityShareErrorText: () => 'failed',
}));
vi.mock('../utils/bugReport', () => ({
    buildIssueUrl: () => '',
    buildMailtoUrl: () => '',
    captureScreenshot: async () => ({ blob: null }),
    copyImageToClipboard: async () => true,
    gatherEnv: () => ({}),
    screenshotForCommunity: async () => ({ type: 'image/png', base64: 'AAAA' }),
}));

const { BugReportModal } = await import('./BugReportModal');

/*
 * Send to Radial Timeline goes once per report. After a send the button stays off until the report changes,
 * and the report is the description, the error text and the screenshot together (fresh review, 2026-12-06).
 */
function fixture() {
    const modal = new BugReportModal({} as App, { settings: {} } as unknown as RadialTimelinePlugin, 'timeline');
    const description = { value: 'The Chronologue ring stays empty after a book switch.' };
    const errorText = { value: 'TypeError: ring is undefined' };
    const communityButton = { buttonEl: { disabled: false } };
    Reflect.set(modal, 'descriptionEl', description);
    Reflect.set(modal, 'errorEl', errorText);
    Reflect.set(modal, 'communityButton', communityButton);
    Reflect.set(modal, 'sendButtons', [communityButton]);
    const call = (name: string, ...args: unknown[]) => (Reflect.get(modal, name) as (...a: unknown[]) => unknown).apply(modal, args);
    const send = () => call('handleSendToCommunity') as Promise<void>;
    const typed = () => call('updateSendEnabled');
    return { description, errorText, button: communityButton.buttonEl, send, typed, call };
}

describe('Report a bug sends each report once', () => {
    it('keeps Send to Radial Timeline off after a send while nothing changes', async () => {
        const f = fixture();
        await f.send();
        expect(fileBugReportToCommunity).toHaveBeenCalled();
        expect(f.button.disabled).toBe(true);
    });

    it('turns it back on when the description changes', async () => {
        const f = fixture();
        await f.send();
        f.description.value += ' Again on reopen.';
        f.typed();
        expect(f.button.disabled).toBe(false);
    });

    it('turns it back on when the error text changes', async () => {
        const f = fixture();
        await f.send();
        f.errorText.value = 'TypeError: ring is undefined\n    at renderRing (main.js:1:2)';
        f.typed();
        expect(f.button.disabled).toBe(false);
    });

    it('turns it back on when a screenshot is added, and off again when it is removed', async () => {
        const f = fixture();
        await f.send();
        await f.call('setScreenshot', new Blob(['png'], { type: 'image/png' }));
        expect(f.button.disabled).toBe(false);
        f.call('clearScreenshot');
        expect(f.button.disabled).toBe(true);
    });

    it('turns it back on when a sent screenshot is removed', async () => {
        const f = fixture();
        await f.call('setScreenshot', new Blob(['png'], { type: 'image/png' }));
        await f.send();
        expect(f.button.disabled).toBe(true);
        f.call('clearScreenshot');
        expect(f.button.disabled).toBe(false);
    });
});
