import { describe, expect, it, vi } from 'vitest';
import { runSharingButton } from './CommunityShareSection';

// Code fixes 2026-11-23 (CODEFIX-2026-11-23): if pausing failed, Pause stayed disabled and said nothing.
describe('the Begin, Pause and Resume button', () => {
    const fixture = () => {
        const plugin = { settings: { communityShare: {} }, saveSettings: vi.fn(async () => undefined) };
        const button = { disabled: false, text: 'Pause sharing',
            setDisabled(value: boolean) { this.disabled = value; }, setButtonText(value: string) { this.text = value; } };
        return { plugin, button };
    };

    it('works again, and keeps the reason, when the work fails', async () => {
        const { plugin, button } = fixture();
        const done = vi.fn();
        await runSharingButton(plugin as never, button, {
            idleText: 'Pause sharing', enabled: true, failed: 'Could not pause sharing. Try again.',
            work: async () => { throw new Error('disk full'); }, done,
        });
        expect(button.disabled).toBe(false);
        expect(button.text).toBe('Pause sharing');
        expect(done).not.toHaveBeenCalled();
        expect((plugin.settings.communityShare as { lastError?: string }).lastError).toBe('Could not pause sharing. Try again.');
    });

    it('stays disabled while it works, then hands over', async () => {
        const { plugin, button } = fixture();
        let seen = false;
        const done = vi.fn();
        await runSharingButton(plugin as never, button, {
            idleText: 'Pause sharing', enabled: true, failed: 'x',
            work: async () => { seen = button.disabled; }, done,
        });
        expect(seen).toBe(true);
        expect(done).toHaveBeenCalledOnce();
    });
});
