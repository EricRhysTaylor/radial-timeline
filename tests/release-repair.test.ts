import { execFileSync, spawnSync } from 'node:child_process';
import { chmodSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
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
    git(root, 'init', '-q', '--bare', '-b', 'main', origin);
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
        expect(calls()).toContain('npm run --silent release:prep -- --logs-only');
        expect(calls()).toMatch(new RegExp(`gh workflow run release-build\\.yml .*-f version=9\\.2\\.0 .*-f ref=${released}`));
        expect(git(origin, 'rev-parse', '9.2.0')).toBe(released);
        expect(git(repo, 'rev-parse', 'HEAD')).toBe(released);
        expect(git(repo, 'status', '--porcelain')).toBe('');
    });
});

describe('the audit inside the release preflight', () => {
    const SCRIPTS = path.resolve(__dirname, '../scripts');
    const auditCommand = (...args: string[]): string => execFileSync(process.execPath, ['--input-type=module', '-e',
        `import { steps } from ${JSON.stringify(path.join(SCRIPTS, 'release-preflight.mjs'))}; console.log(steps.find(step => /^audit/.test(step.id)).command);`,
        '--', ...args], { cwd: path.resolve(SCRIPTS, '..'), encoding: 'utf8' }).trim();

    it('is told to write to the logs only for a repair', () => {
        expect(auditCommand('--logs-only')).toMatch(/^npm run --silent audit\w+ -- --logs-only$/);
        expect(auditCommand()).toMatch(/^npm run --silent audit\w+$/);
    });

    it('commits, pushes and leaves nothing behind then, and still records its report otherwise', () => {
        mkdirSync(path.join(repo, 'scripts'));
        copyFileSync(path.join(SCRIPTS, 'run-audit-shortcut.mjs'), path.join(repo, 'scripts/run-audit-shortcut.mjs'));
        write('scripts/run-gates.mjs', "import { mkdirSync, writeFileSync } from 'node:fs'; mkdirSync('.gate-logs', { recursive: true }); writeFileSync(process.argv.find(a => a.startsWith('--results-file=')).slice(15), '{\"steps\":[]}');");
        write('backup.mjs', "import { execSync } from 'node:child_process'; execSync('git add -A && git commit -qm backup');");
        const start = commit('Release version 9.2.0');
        const audit = (...args: string[]) => spawnSync(process.execPath, ['scripts/run-audit-shortcut.mjs', 'daily', ...args], { cwd: repo, encoding: 'utf8', env: gitEnv() });

        expect(audit('--logs-only').status).toBe(0);
        expect(git(repo, 'rev-parse', 'HEAD')).toBe(start);
        expect(git(repo, 'status', '--porcelain')).toBe('');
        expect(readdirSync(path.join(repo, '.gate-logs')).some(name => name.endsWith('daily-control-tower.md'))).toBe(true);

        expect(audit().status).toBe(0);
        expect(git(repo, 'log', '-1', '--format=%s')).toBe('backup');
    });
});

describe('a release finished, then repaired', () => {
    const ROOT = path.resolve(__dirname, '..');
    const release = (flag: string, download: number) => spawnSync(process.execPath, [SCRIPT, flag, '9.2.0'], {
        cwd: repo, encoding: 'utf8', input: '',
        env: { ...gitEnv(), PATH: `${path.join(root, 'bin')}:${process.env.PATH}`, NODE_OPTIONS: `--import=${path.join(root, 'offline.mjs')}`, DOWNLOAD_STATUS: String(download) },
    });

    beforeEach(() => {
        const bin = (name: string, body: string): void => {
            writeFileSync(path.join(root, 'bin', name), `#!/bin/sh\necho "${name} $*" >> "${path.join(root, 'calls.log')}"\n${body}\n`);
            chmodSync(path.join(root, 'bin', name), 0o755);
        };
        // GitHub: a draft until it is published; the build it is asked for passes.
        bin('gh', `case "$1 $2" in
  "release view") [ -f "${root}/public" ] && d=false || d=true; echo "{\\"name\\":\\"9.2.0\\",\\"isDraft\\":$d,\\"tagName\\":\\"9.2.0\\"}" ;;
  "release list") echo '[{"tagName":"9.2.0"}]' ;;
  "release edit") touch "${root}/public" ;;
  "workflow run") [ -f "${root}/move-tag" ] && git --git-dir="${origin}" update-ref refs/tags/9.2.0 "$(cat "${root}/move-tag")"; echo "https://github.com/x/y/actions/runs/1" ;;
esac`);
        // The real audit, build wrapper and backup, with the build overdue for a backup.
        bin('npm', `[ "$2" = "--silent" ] && { shift; }
task="$2"; shift 2; [ "$1" = "--" ] && shift
case "$task" in
  release:prep) node scripts/run-audit-shortcut.mjs daily "$@" ;;
  verify) node build-with-backup-check.mjs ;;
  backup) node backup.mjs ;;
esac`);
        bin('npx', 'exit 0');
        writeFileSync(path.join(root, 'offline.mjs'), `const wait = globalThis.setTimeout;
globalThis.setTimeout = (run, ms, ...rest) => wait(run, Math.min(ms ?? 0, 5), ...rest);
globalThis.fetch = async () => ({ status: Number(process.env.DOWNLOAD_STATUS) });`);
        mkdirSync(path.join(repo, 'scripts'));
        for (const file of ['scripts/run-audit-shortcut.mjs', 'build-with-backup-check.mjs', 'backup.mjs']) copyFileSync(path.join(ROOT, file), path.join(repo, file));
        write('scripts/run-gates.mjs', "import { mkdirSync, writeFileSync } from 'node:fs'; mkdirSync('.gate-logs', { recursive: true }); writeFileSync(process.argv.find(a => a.startsWith('--results-file=')).slice(15), '{\"steps\":[]}');");
        for (const file of ['show-scripts', 'scripts/check-ert-locks', 'check-gross-deletions', 'scripts/bundle-css', 'code-quality-check', 'check-css-duplicates', 'scripts/publish-wiki']) write(`${file}.mjs`, '');
        write('check-backup-time.mjs', 'process.exit(1);');
        commit('Release version 9.2.0');
        git(repo, 'tag', '9.2.0');
        git(repo, 'push', '-q', 'origin', 'main', '9.2.0');
    });

    it('stays on the tag when the download check fails after publishing, so the repair can go ahead', () => {
        const finished = release('--finish', 404);
        expect(finished.status).toBe(1);
        expect(finished.stderr).toContain('NOT downloadable');
        const tagged = git(origin, 'rev-parse', '9.2.0');
        expect(git(repo, 'log', '-1', '--format=%s')).toBe('docs: sync release notes for 9.2.0');
        expect([git(repo, 'rev-parse', 'HEAD'), git(repo, 'rev-parse', '9.2.0'), git(origin, 'rev-parse', 'main')]).toEqual([tagged, tagged, tagged]);
        expect(git(repo, 'status', '--porcelain')).toBe('');

        const repaired = release('--repair', 200);
        expect(repaired.stderr).toBe('');
        expect(repaired.status).toBe(0);
        expect(repaired.stdout).toContain('Assets updated for existing release 9.2.0');
        expect(calls()).toContain(`-f ref=${tagged}`);
        expect([git(repo, 'rev-parse', 'HEAD'), git(origin, 'rev-parse', '9.2.0'), git(origin, 'rev-parse', 'main')]).toEqual([tagged, tagged, tagged]);
        expect(calls()).not.toMatch(/npm run backup/);
    }, 60_000);

    it('moves the tag on the next run when the first one stopped between the notes commit and the tag', () => {
        write('src/data/releaseNotesBundle.json', '{"status":"published"}');
        const notes = commit('docs: sync release notes for 9.2.0');
        expect(release('--finish', 200).status).toBe(0);
        expect([git(origin, 'rev-parse', '9.2.0'), git(origin, 'rev-parse', 'main')]).toEqual([notes, notes]);
    }, 60_000);

    it('refuses to finish, and changes nothing, when main holds other work than the tag', () => {
        const tagged = git(repo, 'rev-parse', '9.2.0');
        write('src/main.ts', 'not approved for 9.2.0');
        const later = commit('Next feature');
        const run = release('--finish', 200);
        expect(run.status).toBe(1);
        expect(run.stderr).toContain('main has moved on since 9.2.0 was tagged');
        expect(run.stderr).toContain('src/main.ts');
        expect([git(repo, 'rev-parse', 'HEAD'), git(origin, 'rev-parse', '9.2.0'), git(origin, 'rev-parse', 'main')]).toEqual([later, tagged, tagged]);
        expect(git(repo, 'status', '--porcelain')).toBe('');
        expect(calls()).not.toMatch(/npm run|workflow run|release edit/);
    }, 60_000);

    /** Another pull request merges on GitHub: main there moves, this checkout doesn't. */
    const mergeOnGitHub = (file: string): string => {
        const other = path.join(root, 'elsewhere');
        git(root, 'clone', '-q', origin, other);
        writeFileSync(path.join(other, file), 'x');
        git(other, 'add', '-A');
        git(other, 'commit', '-qm', 'Next feature');
        git(other, 'push', '-q', 'origin', 'HEAD:main');
        return git(other, 'rev-parse', 'HEAD');
    };

    it('stops before the notes commit when main on GitHub has moved on, and finishes once that work is undone on main', () => {
        const tagged = git(repo, 'rev-parse', 'HEAD');
        const merged = mergeOnGitHub('next.txt');
        const early = release('--finish', 200);
        expect(early.status).toBe(1);
        expect(early.stderr).toContain('git pull origin main');
        expect([git(repo, 'rev-parse', 'HEAD'), git(origin, 'rev-parse', '9.2.0'), git(origin, 'rev-parse', 'main')]).toEqual([tagged, tagged, merged]);
        expect(git(repo, 'status', '--porcelain')).toBe('');

        // What the script says to do next, as it says it.
        git(repo, 'pull', '-q', 'origin', 'main');
        const pulled = release('--finish', 200);
        expect(pulled.status).toBe(1);
        expect(pulled.stderr).toContain('git revert');
        git(repo, 'revert', '--no-edit', 'HEAD');
        expect(release('--finish', 200).status).toBe(0);
        const head = git(repo, 'rev-parse', 'HEAD');
        expect([git(origin, 'rev-parse', '9.2.0'), git(origin, 'rev-parse', 'main')]).toEqual([head, head]);
    }, 60_000);

    it.each([true, false])('stops for other uncommitted changes, so they never reach the tag (staged: %s)', staged => {
        const tagged = git(repo, 'rev-parse', 'HEAD');
        write('src/main.ts', 'not approved for 9.2.0');
        if (staged) git(repo, 'add', 'src/main.ts');
        const run = release('--finish', 200);
        expect(run.status).toBe(1);
        expect(run.stderr).toContain('uncommitted changes: src/main.ts');
        expect([git(repo, 'rev-parse', 'HEAD'), git(origin, 'rev-parse', '9.2.0'), git(origin, 'rev-parse', 'main')]).toEqual([tagged, tagged, tagged]);
        expect(calls()).not.toMatch(/workflow run|release edit/);
    }, 60_000);

    it('moves an annotated tag to the notes commit', () => {
        git(repo, 'tag', '-f', '-a', '-m', '9.2.0', '9.2.0');
        git(repo, 'push', '-q', '--force', 'origin', '9.2.0');
        expect(release('--finish', 200).status).toBe(0);
        expect(git(repo, 'log', '-1', '--format=%s')).toBe('docs: sync release notes for 9.2.0');
        expect(git(origin, 'rev-parse', '9.2.0')).toBe(git(repo, 'rev-parse', 'HEAD'));
    }, 60_000);

    it('builds the commit it checked, and keeps the draft when the tag moves during the build', () => {
        const merged = git(repo, 'rev-parse', 'HEAD');
        writeFileSync(path.join(root, 'move-tag'), merged);
        const run = release('--finish', 200);
        expect(run.status).toBe(1);
        expect(run.stderr).toContain('still a draft');
        expect(calls()).toContain(`-f ref=${git(repo, 'rev-parse', 'HEAD')}`);
        expect(calls()).not.toContain('release edit');
    }, 60_000);

    it('never overwrites a tag on GitHub that names a commit this checkout does not know', () => {
        const other = path.join(root, 'other');
        git(root, 'clone', '-q', origin, other);
        writeFileSync(path.join(other, 'elsewhere.txt'), 'x');
        git(other, 'add', '-A');
        git(other, 'commit', '-qm', 'Made on another computer');
        git(other, 'tag', '-f', '9.2.0');
        git(other, 'push', '-q', '--force', 'origin', '9.2.0');
        const theirs = git(other, 'rev-parse', 'HEAD');
        const run = release('--finish', 200);
        expect(run.status).toBe(1);
        expect(run.stderr).toContain('not part of main here');
        expect(git(origin, 'rev-parse', '9.2.0')).toBe(theirs);
        expect(calls()).not.toMatch(/workflow run|release edit/);
    }, 60_000);
});
