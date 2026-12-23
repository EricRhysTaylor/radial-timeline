import { execFileSync, spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

/**
 * Runs the real release script on a throwaway repository whose "GitHub" is a
 * folder. `gh`, `npm` and `open` are stand-ins that write down what they were
 * asked, so nothing real is built, uploaded or opened.
 */
const SCRIPT = path.resolve(__dirname, '../release-script.mjs');

let root: string;
let repo: string;
let origin: string;
const git = (cwd: string, ...args: string[]): string => execFileSync('git', args, { cwd, encoding: 'utf8', env: gitEnv() }).trim();
// A push hook hands its own GIT_* variables down; the throwaway repository must not see them.
function gitEnv(): NodeJS.ProcessEnv {
    const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.startsWith('GIT_') && key !== 'RT_STEP_LOG_DIR'));
    return { ...env, GIT_CONFIG_GLOBAL: '/dev/null', GIT_AUTHOR_NAME: 'T', GIT_AUTHOR_EMAIL: 't@example.com', GIT_COMMITTER_NAME: 'T', GIT_COMMITTER_EMAIL: 't@example.com' };
}
const write = (file: string, text: string): void => {
    mkdirSync(path.dirname(path.join(repo, file)), { recursive: true });
    writeFileSync(path.join(repo, file), text);
};
const commit = (message: string): string => {
    git(repo, 'add', '-A');
    git(repo, 'commit', '-qm', message);
    return git(repo, 'rev-parse', 'HEAD');
};
const calls = (): string => {
    const log = path.join(root, 'calls.log');
    return existsSync(log) ? readFileSync(log, 'utf8') : '';
};
const repair = () => spawnSync(process.execPath, [SCRIPT, '--repair', '9.2.0'], {
    cwd: repo, encoding: 'utf8', input: '', env: { ...gitEnv(), PATH: `${path.join(root, 'bin')}:${process.env.PATH}` },
});

beforeEach(() => {
    root = mkdtempSync(path.join(tmpdir(), 'rt-repair-'));
    repo = path.join(root, 'repo');
    origin = path.join(root, 'origin.git');
    mkdirSync(repo);
    mkdirSync(path.join(root, 'bin'));
    const log = path.join(root, 'calls.log');
    const stub = (name: string, body: string): void => {
        writeFileSync(path.join(root, 'bin', name), `#!/bin/sh\necho "${name} $*" >> "${log}"\n${body}\n`);
        chmodSync(path.join(root, 'bin', name), 0o755);
    };
    stub('gh', `case "$1 $2" in
  "release view") echo '{"name":"9.2.0","isDraft":false,"tagName":"9.2.0"}' ;;
  "release list") echo '[{"tagName":"9.2.0"}]' ;;
  *) exit 1 ;; # the run ends at the build it asks GitHub for
esac`);
    stub('npm', 'exit 0');
    stub('open', 'exit 0');
    git(root, 'init', '-q', '--bare', origin);
    git(repo, 'init', '-q', '-b', 'main');
    git(repo, 'remote', 'add', 'origin', origin);
    write('.gitignore', '.gate-logs/\n');
    write('package.json', '{"version":"9.2.0"}');
    write('src/manifest.json', '{"version":"9.2.0","minAppVersion":"1.0.0"}');
    write('src/data/releaseNotesBundle.json', '{"status":"draft"}');
    write('sync-release-notes.mjs', "import { writeFileSync } from 'node:fs'; writeFileSync('src/data/releaseNotesBundle.json', '{\"status\":\"published\"}');");
    write('esbuild.config.mjs', '');
    write('src/main.ts', 'released');
});
afterEach(() => { rmSync(root, { recursive: true, force: true }); });

describe('npm run release -- --repair 9.2.0', () => {
    it('refuses on a main that has moved on, and leaves the tag and the release alone', () => {
        const released = commit('Release version 9.2.0');
        git(repo, 'tag', '9.2.0');
        write('src/main.ts', 'not released yet');
        const later = commit('Next feature');
        git(repo, 'push', '-q', 'origin', 'main', '9.2.0');

        const run = repair();
        expect(git(origin, 'rev-parse', '9.2.0')).toBe(released);
        expect(git(repo, 'rev-parse', '9.2.0')).toBe(released);
        expect(git(repo, 'rev-parse', 'HEAD')).toBe(later);
        expect(run.status).toBe(1);
        expect(run.stderr).toContain("9.2.0 can't be repaired from here");
        expect(calls()).not.toContain('workflow run');
    });

    it('asks GitHub to build the tagged commit itself, with no commit and no tag moved', () => {
        const released = commit('Release version 9.2.0');
        git(repo, 'tag', '9.2.0');
        git(repo, 'push', '-q', 'origin', 'main', '9.2.0');

        repair();
        expect(calls()).toMatch(new RegExp(`gh workflow run release-build\\.yml .*-f version=9\\.2\\.0 .*-f ref=${released}`));
        expect(git(origin, 'rev-parse', '9.2.0')).toBe(released);
        expect(git(repo, 'rev-parse', 'HEAD')).toBe(released);
        expect(git(repo, 'status', '--porcelain')).toBe('');
    });
});
