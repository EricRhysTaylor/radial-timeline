import { afterEach, describe, expect, it } from 'vitest';
import { Platform } from 'obsidian';
import { hasDesktopFeatures, nodeChildProcess, nodeCrypto, nodeFs, nodeFsPromises, nodeHttp, nodeHttps, nodeOs, nodePath, nodeStringDecoder } from './nodeModules';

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
