import { describe, expect, it } from 'vitest';
import { isYes, parseReleaseArgs, pickDispatchedRun, runIdFromDispatchOutput, startingPoint } from '../scripts/lib/release-decisions.mjs';

describe('the run named by the dispatch itself', () => {
    it('reads the run ID from the URL gh prints', () => {
        const output = '✓ Created workflow_dispatch event for release-build.yml at main\nhttps://github.com/EricRhysTaylor/radial-timeline/actions/runs/50593386305\n';
        expect(runIdFromDispatchOutput(output)).toBe(50593386305);
    });

    it('finds none when gh printed no URL', () => {
        expect(runIdFromDispatchOutput('✓ Created workflow_dispatch event for release-build.yml at main')).toBeNull();
        expect(runIdFromDispatchOutput(undefined)).toBeNull();
    });
});

describe('npm run release arguments', () => {
    it('reads no arguments as "ask me"', () => {
        expect(parseReleaseArgs([])).toEqual({ version: undefined, finish: false, repair: false });
    });

    it('takes the new version as --version 9.3.0 or --version=9.3.0', () => {
        expect(parseReleaseArgs(['--version', '9.3.0']).version).toBe('9.3.0');
        expect(parseReleaseArgs(['--version=9.3.0']).version).toBe('9.3.0');
    });

    it('takes --finish and --repair as yes to those questions', () => {
        expect(parseReleaseArgs(['--finish']).finish).toBe(true);
        expect(parseReleaseArgs(['--repair']).repair).toBe(true);
    });

    it('refuses what it does not understand instead of guessing', () => {
        expect(() => parseReleaseArgs(['--yes'])).toThrow(/Unknown argument/);
        expect(() => parseReleaseArgs(['--version'])).toThrow(/needs a value/);
        expect(() => parseReleaseArgs(['--version', 'v9.3.0'])).toThrow(/must look like 9.3.0/);
        expect(() => parseReleaseArgs(['--finish', '--repair'])).toThrow(/not both/);
        expect(() => parseReleaseArgs(['--version', '9.3.0', '--finish'])).toThrow(/cannot be combined/);
        expect(() => parseReleaseArgs(['--finish=y'])).toThrow(/takes no value/);
    });
});

describe('where a release run starts', () => {
    it('finishes a waiting draft', () => {
        expect(startingPoint({ release: { isDraft: true }, currentVersion: '9.3.0', headSubject: '' }).kind).toBe('finish');
    });

    it('offers a repair when the version is already published', () => {
        expect(startingPoint({ release: { isDraft: false }, currentVersion: '9.2.0', headSubject: 'anything' }).kind).toBe('repair');
    });

    it('picks up a release whose version bump is committed but never reached GitHub', () => {
        // 9.2.0: the main push failed after the bump was committed. The old
        // script answered "That is the current version" and could go no further.
        expect(startingPoint({ release: null, currentVersion: '9.2.0', headSubject: 'Release version 9.2.0' }).kind).toBe('resume');
    });

    it('starts a new release otherwise', () => {
        expect(startingPoint({ release: null, currentVersion: '9.2.0', headSubject: 'Fix the Book Designer' }).kind).toBe('new');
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

describe('the CI run the release watches', () => {
    const since = Date.parse('2026-12-20T06:47:00Z');
    const ours = { databaseId: 3, event: 'workflow_dispatch', headSha: 'abc', status: 'queued', createdAt: '2026-12-20T06:47:04Z' };

    it('is the run our dispatch started, even when another run is newer', () => {
        const someoneElses = { databaseId: 4, event: 'workflow_dispatch', headSha: 'def', status: 'in_progress', createdAt: '2026-12-20T06:47:09Z' };
        // The old script took the newest unfinished run: someoneElses.
        expect(pickDispatchedRun([someoneElses, ours], { sha: 'abc', since })?.databaseId).toBe(3);
    });

    it('is never an older run on the same commit', () => {
        const earlier = { ...ours, databaseId: 2, status: 'in_progress', createdAt: '2026-12-20T06:30:00Z' };
        expect(pickDispatchedRun([earlier], { sha: 'abc', since })).toBeNull();
    });

    it('is found even when it already finished', () => {
        // A run that fails in seconds is "completed" by the first look; the
        // old script skipped completed runs and reported none found.
        expect(pickDispatchedRun([{ ...ours, status: 'completed' }], { sha: 'abc', since })?.databaseId).toBe(3);
    });

    it('allows a little clock difference with GitHub', () => {
        const slightlyEarly = { ...ours, createdAt: '2026-12-20T06:46:30Z' };
        expect(pickDispatchedRun([slightlyEarly], { sha: 'abc', since })?.databaseId).toBe(3);
    });

    it('ignores runs started by a push or by hand on another commit', () => {
        expect(pickDispatchedRun([{ ...ours, event: 'push' }], { sha: 'abc', since })).toBeNull();
        expect(pickDispatchedRun([], { sha: 'abc', since })).toBeNull();
        expect(pickDispatchedRun([ours], { sha: '', since })).toBeNull();
    });
});
