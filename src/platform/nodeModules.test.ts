import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { Platform } from 'obsidian';
import { hasDesktopFeatures, nodeChildProcess, nodeCrypto, nodeFs, nodeFsPromises, nodeHttp, nodeHttps, nodeOs, nodePath, nodeStringDecoder } from './nodeModules';
import { checkTabletStart } from '../../scripts/check-tablet-start.mjs';

const loaders = { nodeChildProcess, nodeCrypto, nodeFs, nodeFsPromises, nodeHttp, nodeHttps, nodeOs, nodePath, nodeStringDecoder };

afterEach(() => { Platform.isMobile = false; });

describe('Node modules on a Mac or PC', () => {
    it('are handed out when a feature asks', () => {
        expect(hasDesktopFeatures()).toBe(true);
        expect(nodePath().posix.join('a', 'b')).toBe('a/b');
        expect(nodeCrypto().createHash('sha256').update('x').digest('hex')).toHaveLength(64);
        for (const load of Object.values(loaders)) expect(load()).toBeTruthy();
    });
});

describe('Node modules on iPad or iPhone', () => {
    it.each(Object.entries(loaders))('%s stops with a plain reason instead of a missing-module crash', (_name, load) => {
        Platform.isMobile = true;
        expect(hasDesktopFeatures()).toBe(false);
        expect(load).toThrow(/only available on a Mac or PC/);
    });
});

describe('what checks the way Node is loaded', () => {
    it('gives the Obsidian Community scan no require() import and no type assertion to report', () => {
        const source = readFileSync(resolve(__dirname, 'nodeModules.ts'), 'utf8').replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, '');
        expect(source.match(/window\.require\(/g)).toHaveLength(Object.keys(loaders).length);
        expect(source).not.toMatch(/(?<!window\.)\brequire\('/);
        expect(source).not.toMatch(/\) as /);
    });

    it('the tablet start check names a module asked for through the window while main.js loads', () => {
        const dir = mkdtempSync(join(tmpdir(), 'rt-tablet-'));
        try {
            const file = join(dir, 'main.js');
            writeFileSync(file, "window.require('fs'); module.exports = { default: class {} };"); // SAFE: text of a stand-in main.js, run by the check.
            expect(checkTabletStart(file)).toEqual({ ok: false, message: 'It asked for fs while loading.' });
            writeFileSync(file, "module.exports = { default: class { onload() { window.require('fs'); } } };"); // SAFE: text of a stand-in main.js, run by the check.
            expect(checkTabletStart(file).ok).toBe(true);
        } finally {
            rmSync(dir, { recursive: true, force: true });
        }
    });
});
