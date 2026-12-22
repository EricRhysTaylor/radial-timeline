import { createHash } from 'node:crypto';
import { afterEach, describe, expect, it } from 'vitest';
import { Platform } from 'obsidian';
import { sceneSourceRevision } from '../sceneAnalysis/data';
import { quoteContext } from '../services/pulsePassage';
import { sha256Hex } from './sha256';

const node = (text: string): string => createHash('sha256').update(text).digest('hex');

describe('sha256Hex', () => {
    it('gives the published digests', () => {
        expect(sha256Hex('')).toBe('e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855');
        expect(sha256Hex('abc')).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
    });

    it('gives what Node gives at every length around a block, so a fingerprint saved on a Mac matches on an iPad', () => {
        for (let length = 0; length <= 200; length++) {
            const text = 'x'.repeat(length);
            expect(sha256Hex(text)).toBe(node(text));
        }
    });

    it.each([
        ['accents and curly quotes', 'Élise said, “It’s café time — naïve, no?”'],
        ['Chinese and emoji', '第一章 🌕 月の光'],
        ['a lone half of an emoji', 'cut here \ud83c and on'],
        ['a whole scene', '---\nClass: Scene\nWhen: 1883-11-18 12:03\n---\n' + 'It was the best of times, it was the worst of times.\r\n'.repeat(5000)],
    ])('gives what Node gives for %s', (_what, text) => {
        expect(sha256Hex(text)).toBe(node(text));
    });
});

describe('fingerprints on iPad or iPhone', () => {
    afterEach(() => { Platform.isMobile = false; });

    it('are the ones a Mac saves', () => {
        const scene = '---\nClass: Scene\n---\nShe opened the door.';
        const quote = 'opened the door';
        const mac = [node(scene), quoteContext(scene, scene.indexOf(quote), quote.length)];
        Platform.isMobile = true;
        expect([sceneSourceRevision(scene), quoteContext(scene, scene.indexOf(quote), quote.length)]).toEqual(mac);
    });
});
