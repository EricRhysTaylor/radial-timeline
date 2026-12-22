import { beforeEach, describe, expect, it, vi } from 'vitest';
import { writeOverKnownSettings } from './verifiedSave';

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
    const keepDamaged = vi.fn(async (_text: string) => undefined);
    const access = (process: (change: (current: string) => string) => Promise<string>) => ({ process, isKnown: known, keepDamaged, wait });
    beforeEach(() => { wait.mockClear(); keepDamaged.mockClear(); });

    it('writes over the file it knows', async () => {
        const { file, process } = fileHolding('{"mine":true}');
        expect(await writeOverKnownSettings('new', access(process))).toBeNull();
        expect(file.text).toBe('new');
    });
    it('hands back another computer’s settings and leaves the file as it is', async () => {
        const { file, process } = fileHolding('{"mine":false}');
        expect(await writeOverKnownSettings('new', access(process))).toEqual({ mine: false });
        expect(file.text).toBe('{"mine":false}');
    });
    it('waits for a file that is cut short, then sees whose it is', async () => {
        const { file, process } = fileHolding('{"mi', '', '{"mine":false}');
        expect(await writeOverKnownSettings('new', access(process))).toEqual({ mine: false });
        expect(file.looks).toBe(3);
        expect(file.text).toBe('{"mine":false}');
    });
    it('keeps a file that stays damaged before writing over it', async () => {
        const { file, process } = fileHolding('{"mi');
        expect(await writeOverKnownSettings('new', access(process))).toBeNull();
        expect(keepDamaged.mock.calls).toEqual([['{"mi']]);
        expect(file.text).toBe('new');
    });
    it('looks again when the damaged file changes while it is being kept', async () => {
        const { file, process } = fileHolding('{"mi', '{"mi', '{"mi', '{"mi', '{"mine":false}');
        expect(await writeOverKnownSettings('new', access(process))).toEqual({ mine: false });
        expect(file.text).toBe('{"mine":false}');
    });
    it('leaves a damaged file alone when it can not be kept', async () => {
        const { file, process } = fileHolding('{"mi');
        keepDamaged.mockRejectedValueOnce(new Error('disk full'));
        await expect(writeOverKnownSettings('new', access(process))).rejects.toThrow('disk full');
        expect(file.text).toBe('{"mi');
    });
    it('writes at once to a file it just made, and waits for another empty one', async () => {
        const made = fileHolding('');
        await writeOverKnownSettings('new', access(made.process), true);
        expect(wait).not.toHaveBeenCalled();
        const empty = fileHolding('');
        await writeOverKnownSettings('new', access(empty.process));
        expect(wait).toHaveBeenCalledTimes(3);
        expect([made.file.text, empty.file.text]).toEqual(['new', 'new']);
    });
    it('passes on a write that fails', async () => {
        await expect(writeOverKnownSettings('new', access(async () => { throw new Error('disk full'); }))).rejects.toThrow('disk full');
    });
});
