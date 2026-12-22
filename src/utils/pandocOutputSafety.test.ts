import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as fs from 'fs'; // SAFE: isolated test fixture filesystem operations.
import * as os from 'os'; // SAFE: test-only temporary folder locations.
import * as path from 'path'; // SAFE: test-only fixture paths.

const renderer = vi.hoisted(() => ({ mode: 'success', inputs: [] as string[], stderr: '', pdfEngine: false, args: [] as string[][] }));
vi.mock('fs', async importOriginal => {
    const original = await importOriginal<typeof import('fs')>();
    return { ...original, existsSync: (file: fs.PathLike) => (renderer.pdfEngine && String(file).endsWith('/pdflatex')) || original.existsSync(file) };
});
vi.mock('child_process', async importOriginal => {
    const original = await importOriginal<typeof import('child_process')>();
    return {
        ...original,
        execFile: (_binary: string, args: string[], _options: unknown, done: (error: Error | null, stdout: string, stderr: string) => void) => {
            const outputIndex = args.indexOf('-o') + 1;
            const input = args[outputIndex + 1];
            renderer.inputs.push(input);
            renderer.args.push(args);
            const body = fs.readFileSync(input, 'utf8');
            const header = args[args.indexOf('-t') + 1] === 'pdf' ? Buffer.from('%PDF-') : Buffer.from([0x50, 0x4b, 0x03, 0x04]);
            fs.writeFileSync(args[outputIndex], renderer.mode === 'invalid' ? '' : Buffer.concat([header, Buffer.from(body)]));
            done(renderer.mode === 'fail' ? new Error('Render failed') : null, '', renderer.mode === 'fail' ? 'Render failed' : renderer.stderr);
        },
    };
});
// The export code loads Node modules through nodeModules with require(), which vi.mock does not reach: hand it the mocks above.
vi.mock('../platform/nodeModules', async importOriginal => ({
    ...(await importOriginal<typeof import('../platform/nodeModules')>()),
    nodeFs: () => fs,
    nodeChildProcess: () => childProcess,
}));
import * as childProcess from 'child_process'; // SAFE: test-only; resolves to the mock above.

import { runPandocOnContent } from './exportFormats';

describe('rendered output safety', () => {
    let folder: string;
    beforeEach(() => {
        folder = fs.mkdtempSync(path.join(os.tmpdir(), 'rt-output-safety-'));
        renderer.mode = 'success';
        renderer.inputs = [];
        renderer.stderr = '';
        renderer.pdfEngine = false;
        renderer.args = [];
    });
    afterEach(() => fs.rmSync(folder, { recursive: true, force: true }));

    it('preserves an existing deliverable and reports the new name', async () => {
        const requested = path.join(folder, 'Manuscript.docx');
        fs.writeFileSync(requested, 'An existing editor copy');
        const published = await runPandocOnContent('A revised manuscript', requested, { targetFormat: 'docx' });
        expect(published).toBe(path.join(folder, 'Manuscript (2).docx'));
        expect(fs.readFileSync(requested, 'utf8')).toBe('An existing editor copy');
        expect(fs.readFileSync(published).subarray(4).toString()).toBe('A revised manuscript');
        expect(fs.readdirSync(folder)).toEqual(['Manuscript (2).docx', 'Manuscript.docx']);
    });

    it('isolates concurrent inputs and publishes two complete files', async () => {
        const requested = path.join(folder, 'Manuscript.docx');
        const published = await Promise.all(['First', 'Second'].map(body => runPandocOnContent(body, requested, { targetFormat: 'docx' })));
        expect(new Set(published).size).toBe(2);
        expect(new Set(renderer.inputs).size).toBe(2);
        expect(published.map(file => fs.readFileSync(file).subarray(4).toString()).sort()).toEqual(['First', 'Second']);
        expect(fs.readdirSync(folder).filter(name => name.startsWith('.'))).toEqual([]);
    });

    it.each(['fail', 'invalid'])('publishes nothing when the renderer returns %s', async mode => {
        renderer.mode = mode;
        await expect(runPandocOnContent('Manuscript', path.join(folder, 'Manuscript.docx'), { targetFormat: 'docx' })).rejects.toThrow();
        expect(fs.readdirSync(folder)).toEqual([]);
    });

    it('rejects a successful PDF render with missing glyphs and preserves the existing PDF', async () => {
        renderer.pdfEngine = true;
        const requested = path.join(folder, 'Manuscript.pdf');
        fs.writeFileSync(requested, 'Existing readable PDF');
        renderer.stderr = '[WARNING] Missing character: There is no ไ (U+0E44) in font Arial';
        await expect(runPandocOnContent('ไทย', requested, { targetFormat: 'pdf' }))
            .rejects.toMatchObject({ category: 'pandoc_compile_failure', message: expect.stringMatching(/font.*characters/i), detail: renderer.stderr });
        expect(fs.readFileSync(requested, 'utf8')).toBe('Existing readable PDF');
        expect(fs.readdirSync(folder)).toEqual(['Manuscript.pdf']);
    });

    it('never asks the PDF engine for shell escape, and turns it off outright when told to', async () => {
        renderer.pdfEngine = true;
        await runPandocOnContent('Manuscript', path.join(folder, 'Usual.pdf'), { targetFormat: 'pdf' });
        await runPandocOnContent('Manuscript', path.join(folder, 'Imported.pdf'), { targetFormat: 'pdf', disableShellEscape: true });
        const [usual, imported] = renderer.args;
        // The usual call is as it has always been: no engine options at all.
        expect(usual.filter(arg => /engine-opt|shell-escape|write18/.test(arg))).toEqual([]);
        expect(imported.filter(arg => /engine-opt|shell-escape|write18/.test(arg))).toEqual(['--pdf-engine-opt=--disable-write18']);
        expect(imported.filter(arg => arg !== '--pdf-engine-opt=--disable-write18').length).toBe(usual.length);
    });

    it('keeps what the renderer printed, line breaks intact, on a failure', async () => {
        renderer.mode = 'fail';
        await expect(runPandocOnContent('Manuscript', path.join(folder, 'Manuscript.docx'), { targetFormat: 'docx' }))
            .rejects.toMatchObject({ rawOutput: 'Render failed' });
    });

    it('still publishes a complete PDF with unrelated warnings', async () => {
        renderer.pdfEngine = true;
        renderer.stderr = '[WARNING] An unrelated diagnostic';
        const requested = path.join(folder, 'Manuscript.pdf');
        expect(await runPandocOnContent('Readable manuscript', requested, { targetFormat: 'pdf' })).toBe(requested);
        expect(fs.readFileSync(requested, 'utf8')).toContain('Readable manuscript');
    });
});
