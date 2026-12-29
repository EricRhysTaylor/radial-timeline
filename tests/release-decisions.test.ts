import { describe, expect, it } from 'vitest';
import {
    isYes,
    parseReleaseArgs,
    pickDispatchedRun,
    remoteTagCommit,
    remoteTagObject,
    repairRefusal,
    runIdFromDispatchOutput,
    startingPoint,
} from '../scripts/lib/release-decisions.mjs';

describe('npm run release arguments', () => {
    it('reads no arguments as "ask me"', () => {
        expect(parseReleaseArgs([])).toEqual({ version: undefined, finish: undefined, repair: undefined });
    });

    it('names the approved version on every flag', () => {
        expect(parseReleaseArgs(['--version', '9.3.0']).version).toBe('9.3.0');
        expect(parseReleaseArgs(['--version=9.3.0']).version).toBe('9.3.0');
        expect(parseReleaseArgs(['--finish', '9.3.0']).finish).toBe('9.3.0');
        expect(parseReleaseArgs(['--repair=9.2.0']).repair).toBe('9.2.0');
    });

    it('refuses a bare flag, so an agent can never approve whatever version is current', () => {
        expect(() => parseReleaseArgs(['--finish'])).toThrow(/needs the version/);
        expect(() => parseReleaseArgs(['--repair'])).toThrow(/needs the version/);
        expect(() => parseReleaseArgs(['--version', '--finish', '9.3.0'])).toThrow(/needs the version/);
    });

    it('refuses what it does not understand instead of guessing', () => {
        expect(() => parseReleaseArgs(['--yes'])).toThrow(/Unknown argument/);
        expect(() => parseReleaseArgs(['--version', 'v9.3.0'])).toThrow(/must name a version/);
        expect(() => parseReleaseArgs(['--finish', '9.3.0', '--repair', '9.3.0'])).toThrow(/not several/);
        expect(() => parseReleaseArgs(['--version', '9.3.0', '--version', '9.4.0'])).toThrow(/twice/);
    });
});

describe('where a release run starts', () => {
    const base = { currentVersion: '9.3.0', lastReleaseTag: '9.2.0', bumpCommitted: false, remoteTagOnOtherCommit: false };

    it('finishes a waiting draft', () => {
        expect(startingPoint({ ...base, release: { isDraft: true } }).kind).toBe('finish');
    });

    it('offers a repair when the version is already published', () => {
        expect(startingPoint({ ...base, release: { isDraft: false } }).kind).toBe('repair');
    });

    it('picks up a release whose bump is committed but never reached GitHub, fix commits on top included', () => {
        // 9.2.0: the main push failed after the bump was committed. The old
        // script answered "That is the current version" and could go no further.
        expect(startingPoint({ ...base, release: null, bumpCommitted: true }).kind).toBe('resume');
    });

    it('picks up a release whose tag reached GitHub on this commit but whose draft failed', () => {
        // The tag push succeeded, then `gh release create` failed. Neither
        // --version nor --finish could continue it before.
        expect(startingPoint({ ...base, release: null, bumpCommitted: true, remoteTagOnOtherCommit: false }).kind).toBe('resume');
    });

    it('does not resume when the tag on GitHub names another commit, or the version is not newer', () => {
        expect(startingPoint({ ...base, release: null, bumpCommitted: true, remoteTagOnOtherCommit: true }).kind).toBe('new');
        expect(startingPoint({ ...base, release: null, bumpCommitted: true, currentVersion: '9.2.0' }).kind).toBe('new');
    });

    it('starts a new release otherwise', () => {
        expect(startingPoint({ ...base, release: null }).kind).toBe('new');
    });
});

describe('repairing a published version', () => {
    const tag = 'aaaaaaaaaaaaaaaa';
    const base = { version: '9.2.0', head: tag, localTag: tag, remoteTag: tag, manifestVersion: '9.2.0' };

    it('goes ahead only on the commit the tag names', () => {
        expect(repairRefusal(base)).toBeNull();
        expect(repairRefusal({ ...base, head: 'bbbbbbbbbbbbbbbb' })).toMatch(/not at the commit tag 9\.2\.0 names/);
    });

    it('refuses when the tag is missing, or differs between here and GitHub', () => {
        expect(repairRefusal({ ...base, remoteTag: null })).toMatch(/not on GitHub/);
        expect(repairRefusal({ ...base, localTag: null })).toMatch(/not in this checkout/);
        expect(repairRefusal({ ...base, localTag: 'bbbbbbbbbbbbbbbb', head: 'bbbbbbbbbbbbbbbb' })).toMatch(/on GitHub/);
    });

    it('refuses a tag whose manifest names another version', () => {
        expect(repairRefusal({ ...base, manifestVersion: '9.1.0' })).toMatch(/says 9\.1\.0/);
    });
});

describe('answers', () => {
    it('counts only "y" as yes', () => {
        expect(isYes('y')).toBe(true);
        expect(isYes(' Y ')).toBe(true);
        for (const answer of ['', 'n', 'N', 'yes', '9.3.0', undefined]) {
            expect(isYes(answer as string)).toBe(false);
        }
    });
});

describe('tags on GitHub', () => {
    it('reads the commit of an annotated tag from its peeled line', () => {
        const output = 'aaaa111\trefs/tags/9.3.0\nbbbb222\trefs/tags/9.3.0^{}\n';
        expect(remoteTagCommit(output, '9.3.0')).toBe('bbbb222');
        expect(remoteTagObject(output, '9.3.0')).toBe('aaaa111');
    });

    it('reads a lightweight tag, and none when the tag is absent', () => {
        expect(remoteTagCommit('cccc333\trefs/tags/9.3.0\n', '9.3.0')).toBe('cccc333');
        expect(remoteTagObject('cccc333\trefs/tags/9.3.0\n', '9.3.0')).toBe('cccc333');
        expect(remoteTagCommit('', '9.3.0')).toBeNull();
        expect(remoteTagObject('', '9.3.0')).toBeNull();
        expect(remoteTagCommit('dddd444\trefs/tags/9.3.01\n', '9.3.0')).toBeNull();
    });
});

describe('the CI run the release watches', () => {
    it('is the run named in the URL gh prints', () => {
        const output = '✓ Created workflow_dispatch event for release-build.yml at main\nhttps://github.com/EricRhysTaylor/radial-timeline/actions/runs/50593386305\n';
        expect(runIdFromDispatchOutput(output)).toBe(50593386305);
        expect(runIdFromDispatchOutput('✓ Created workflow_dispatch event for release-build.yml at main')).toBeNull();
        expect(runIdFromDispatchOutput(undefined)).toBeNull();
    });

    const nonce = '9f3c2a7d1e5b8c04';
    const ours = { databaseId: 3, event: 'workflow_dispatch', displayTitle: `Release build 9.3.0 ${nonce}` };

    it('without a URL, is the run whose title carries our mark', () => {
        // The old script took the newest unfinished run. Another run on the
        // same commit, started by hand or by another agent, must never stand
        // in for ours, even when it appears first.
        const someoneElses = { databaseId: 4, event: 'workflow_dispatch', displayTitle: 'Release build 9.3.0 aaaabbbbccccdddd' };
        expect(pickDispatchedRun([someoneElses], { nonce }).run).toBeNull();
        expect(pickDispatchedRun([someoneElses, ours], { nonce }).run?.databaseId).toBe(3);
    });

    it('ignores a run dispatched by hand with no mark', () => {
        const byHand = { databaseId: 5, event: 'workflow_dispatch', displayTitle: 'Release build 9.3.0 ' };
        expect(pickDispatchedRun([byHand], { nonce }).run).toBeNull();
    });

    it('stops instead of guessing when two runs carry the mark', () => {
        const result = pickDispatchedRun([ours, { ...ours, databaseId: 6 }], { nonce });
        expect(result.run).toBeNull();
        expect(result.ambiguous.map(run => run.databaseId)).toEqual([3, 6]);
    });

    it('finds nothing without a real mark, or for runs started by a push', () => {
        expect(pickDispatchedRun([ours], { nonce: '' }).run).toBeNull();
        expect(pickDispatchedRun([{ ...ours, displayTitle: 'Release build 9.3.0 9f3c' }], { nonce: '9f3c' }).run).toBeNull();
        expect(pickDispatchedRun([{ ...ours, event: 'push' }], { nonce }).run).toBeNull();
    });
});
