import { describe, expect, it } from 'vitest';
import { renamedBeatNoteBasename } from './beatNoteRename';
import { toBeatMatchKey } from '../utils/beatsInputNormalize';

describe('renamedBeatNoteBasename: the note name that matches a renamed beat', () => {
    it('keeps the note number and takes the beat title', () => {
        expect(renamedBeatNoteBasename('11.01 Terror Defeats the Law', 'The Scowrers Rule')).toBe('11.01 The Scowrers Rule');
    });

    it('drops a number the beat name carries, so the note keeps only its own', () => {
        expect(renamedBeatNoteBasename('1.01 The Coded Warning', '1.01 The Cipher Arrives')).toBe('1.01 The Cipher Arrives');
        expect(renamedBeatNoteBasename('3 Catalyst', 'Act 1: The Call')).toBe('3 The Call');
    });

    it('makes a name Obsidian can save, that still matches the beat', () => {
        const beat = 'Who/What? The "Bodymaster"';
        const basename = renamedBeatNoteBasename('5.01 The Bodymaster', beat);
        expect(basename).not.toMatch(/[\\/:*?"<>|]/);
        expect(toBeatMatchKey(basename)).toBe(toBeatMatchKey(beat));
    });

    it('names an unnumbered note by the beat title alone', () => {
        expect(renamedBeatNoteBasename('Midpoint', 'False Victory')).toBe('False Victory');
    });
});
