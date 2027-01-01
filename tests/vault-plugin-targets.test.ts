import { describe, expect, it } from 'vitest';
import { describeHeldVaults, describeSkippedTarget, holdVaultsOffMain, selectBuildTargets } from '../scripts/lib/vault-plugin-targets.mjs';

const AUTHOR = '/Users/x/Obsidian Vault Author/.obsidian/plugins/radial-timeline';
const TEST = '/Users/x/Test Vaults/Model/.obsidian/plugins/radial-timeline';

function existsIn(paths: string[]) {
    const set = new Set(paths);
    return (path: string) => set.has(path);
}

describe('the development build writes only plugin folders it may', () => {
    it('updates a plugin folder that already exists', () => {
        const { write, skipped } = selectBuildTargets([{ path: AUTHOR, name: 'Author' }], existsIn([AUTHOR]));
        expect(write.map(d => d.name)).toEqual(['Author']);
        expect(skipped).toEqual([]);
    });

    it('never creates the plugin folder in a vault that has used Radial Timeline (2026-11-26)', () => {
        const vault = '/Users/x/Obsidian Vault Author';
        const { write, skipped } = selectBuildTargets(
            [{ path: AUTHOR, name: 'Author' }, { path: './release', name: 'release' }],
            existsIn([vault, `${vault}/.obsidian`, `${vault}/Radial Timeline`]),
        );
        expect(write.map(d => d.name)).toEqual(['release']);
        expect(skipped.map(s => [s.dest.name, s.reason])).toEqual([['Author', 'used_vault']]);
        expect(describeSkippedTarget(skipped[0])).toContain('Obsidian Sync');
    });

    it('installs into a new test vault a script has just made', () => {
        const { write } = selectBuildTargets([{ path: TEST, name: 'Model' }], existsIn(['/Users/x/Test Vaults/Model']));
        expect(write.map(d => d.name)).toEqual(['Model']);
    });

    it('never makes a vault folder that is not there', () => {
        const { write, skipped } = selectBuildTargets([{ path: TEST, name: 'Model' }], existsIn([]));
        expect(write).toEqual([]);
        expect(skipped.map(s => s.reason)).toEqual(['no_vault']);
    });

    const everyTarget = [
        { path: AUTHOR, name: 'Author' }, { path: TEST, name: 'Model' },
        { path: './release', name: 'release' }, { path: './build', name: 'build' },
    ];

    it('writes the vaults from main', () => {
        const { write, held } = holdVaultsOffMain(everyTarget, 'main');
        expect(write.map(d => d.name)).toEqual(['Author', 'Model', 'release', 'build']);
        expect(held).toEqual([]);
    });

    it('leaves every vault alone on a feature branch, a detached HEAD or outside git (2026-12-06)', () => {
        for (const branch of ['claude/2026-12-06-pulse-heatmap', 'next', 'Main', null]) {
            const { write, held } = holdVaultsOffMain(everyTarget, branch);
            expect(write.map(d => d.name)).toEqual(['release', 'build']);
            expect(held.map(d => d.name)).toEqual(['Author', 'Model']);
        }
        expect(describeHeldVaults([everyTarget[0]], 'next')).toContain('on next, not main: 1 vault plugin folder was left alone');
        expect(describeHeldVaults(everyTarget.slice(0, 2), null)).toContain('2 vault plugin folders were left alone');
    });

    it('always writes ./release and ./build', () => {
        const { write } = selectBuildTargets([{ path: './release', name: 'release' }, { path: './build', name: 'build' }], existsIn([]));
        expect(write.map(d => d.name)).toEqual(['release', 'build']);
    });
});
