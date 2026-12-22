import { describe, expect, it, vi } from 'vitest';
import { saveSettingsVerified, writeOverKnownSettings } from './verifiedSave';

describe('durable settings save', () => {
    it('rejects an Obsidian save that resolves without changing disk', async () => {
        const write = vi.fn(async () => undefined);
        await expect(saveSettingsVerified({ value: 2 }, write, async () => '{"value":1}')).rejects.toThrow();
        expect(write).toHaveBeenCalledWith({ value: 2 });
    });
    it('accepts the exact saved snapshot despite later in-memory changes', async () => {
        const data = { value: 1 };
        let stored = '';
        await saveSettingsVerified(data, async snapshot => { stored = JSON.stringify(snapshot, null, 2); data.value = 2; }, async () => stored);
        expect(JSON.parse(stored)).toEqual({ value: 1 });
    });
    it('propagates write and read failures without claiming success', async () => {
        const read = vi.fn(async () => '');
        await expect(saveSettingsVerified({}, async () => { throw new Error('write denied'); }, read)).rejects.toThrow('write denied');
        expect(read).not.toHaveBeenCalled();
        await expect(saveSettingsVerified({}, async () => undefined, async () => { throw new Error('read denied'); })).rejects.toThrow('read denied');
    });
});

describe('writing over data.json only when it is the file this computer knows', () => {
    /** One file behind a `process` like Obsidian's; `texts` are what each look at it finds. */
    function fileHolding(...texts: string[]) {
        const file = { text: texts[0], looks: 0 };
        return {
            file,
            process: async (change: (current: string) => string) => {
                file.text = change(texts[Math.min(file.looks++, texts.length - 1)]);
                return file.text;
            },
        };
    }
    const known = (data: Record<string, unknown>) => data.mine === true;
    const wait = vi.fn(async () => undefined);

    it('writes over the file it knows', async () => {
        const { file, process } = fileHolding('{"mine":true}');
        expect(await writeOverKnownSettings('new', process, known, wait)).toBeNull();
        expect(file.text).toBe('new');
    });
    it('hands back another computer’s settings and leaves the file as it is', async () => {
        const { file, process } = fileHolding('{"mine":false}');
        expect(await writeOverKnownSettings('new', process, known, wait)).toEqual({ mine: false });
        expect(file.text).toBe('{"mine":false}');
    });
    it('waits for a file that is cut short, then sees whose it is', async () => {
        const { file, process } = fileHolding('{"mi', '', '{"mine":false}');
        expect(await writeOverKnownSettings('new', process, known, wait)).toEqual({ mine: false });
        expect(file.looks).toBe(3);
        expect(file.text).toBe('{"mine":false}');
    });
    it('writes over a file that stays damaged', async () => {
        const { file, process } = fileHolding('{"mi');
        expect(await writeOverKnownSettings('new', process, known, wait)).toBeNull();
        expect(file.text).toBe('new');
    });
    it('passes on a write that fails', async () => {
        await expect(writeOverKnownSettings('new', async () => { throw new Error('disk full'); }, known, wait)).rejects.toThrow('disk full');
    });
});
