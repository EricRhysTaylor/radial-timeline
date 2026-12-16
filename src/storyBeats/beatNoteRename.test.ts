import { describe, expect, it } from 'vitest';
import { toBeatMatchKey } from '../utils/beatsInputNormalize';
import { renamedBeatNoteBasename } from './beatNoteRename';

/**
 * The file name Rename note gives a beat note. Renaming an author's note is a
 * one-way door, so the name must be a legal file name that matches the beat.
 */
describe('Rename note: the new note name', () => {
    it('keeps the note number and takes the beat title', () => {
        expect(renamedBeatNoteBasename('3.01 The Birlstone Murder', '3.01 The Birlstone Murder at the Manor'))
            .toBe('3.01 The Birlstone Murder at the Manor');
        expect(renamedBeatNoteBasename('3.01 The Birlstone Murder', 'The Birlstone Murder at the Manor'))
            .toBe('3.01 The Birlstone Murder at the Manor');
        expect(renamedBeatNoteBasename('3.01 The Birlstone Murder', 'Act 1: The Manor'))
            .toBe('3.01 The Manor');
    });

    it('replaces characters a file name cannot hold', () => {
        const name = renamedBeatNoteBasename('7.01 Douglas Is Alive', 'Who/What? "Douglas": <Alive>|Dead*\\');
        expect(name.startsWith('7.01 ')).toBe(true);
        expect(name.slice('7.01 '.length)).not.toMatch(/[\\/:*?"<>|]/);
    });

    it('trims leading and trailing spaces and folds runs of spaces', () => {
        expect(renamedBeatNoteBasename('7.01 Douglas Is Alive', '   Douglas    Survives   '))
            .toBe('7.01 Douglas Survives');
    });

    it('gives a name that matches the beat again', () => {
        for (const beat of ['The Birlstone Murder at the Manor', 'Who/What? Douglas: Alive', '  Douglas   Survives ']) {
            const note = renamedBeatNoteBasename('7.01 Douglas Is Alive', beat);
            expect(toBeatMatchKey(note)).toBe(toBeatMatchKey(beat));
        }
    });

    it('names a note with no number by the beat title alone', () => {
        expect(renamedBeatNoteBasename('The Coded Warning', '1.01 The Cipher')).toBe('The Cipher');
    });
});
