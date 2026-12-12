import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PNG } from 'pngjs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { changedWikiPages, notesItems, wikiClause, wikiProblems, withoutWikiClause } from '../scripts/lib/release-wiki.mjs';

/** A 60 × 40 picture with 12 px corners, as check-release-notes.mjs asks of a release picture. */
function roundedPicture(): Buffer {
    const png = new PNG({ width: 60, height: 40 });
    const r = 12;
    for (let y = 0; y < 40; y++) {
        for (let x = 0; x < 60; x++) {
            const cx = Math.min(Math.max(x + 0.5, r), 60 - r);
            const cy = Math.min(Math.max(y + 0.5, r), 40 - r);
            const i = (y * 60 + x) * 4;
            png.data[i] = png.data[i + 1] = png.data[i + 2] = 30;
            png.data[i + 3] = Math.hypot(x + 0.5 - cx, y + 0.5 - cy) > r ? 0 : 255;
        }
    }
    return PNG.sync.write(png);
}

const CHECKED = 'docs/releases/checked-8.11.0.md';
const PAGES = new Set(['Scene-Time', 'Settings-AI', 'Narrative-Mode']);

/** The gate's answer for one What's new item whose checked line is `line`. */
function problemsFor(line: string, changed: string[] = ['Scene-Time'], lastTag = '8.10.0'): string[] {
    return wikiProblems({
        labels: ['scene time'],
        lines: new Map([['scene time', line]]),
        pageExists: (page: string) => PAGES.has(page),
        changedPages: new Set(changed),
        lastTag,
        checkedPath: CHECKED,
    });
}

const SHOTS = '- **Scene time** shots/reading-dark.png, shots/reading-light.png — compared with the Community strip for the same sentences';

describe("each What's new item names its wiki page (Eric, 2026-12-10)", () => {
    it('stops an item with no wiki clause, as 8.10.0 spoken clock times shipped', () => {
        const [problem, ...rest] = problemsFor(SHOTS);
        expect(rest).toEqual([]);
        expect(problem).toContain('"scene time"');
        expect(problem).toContain('name the wiki page');
    });

    it('passes a page that exists and changed since the last release', () => {
        expect(problemsFor(`${SHOTS} — wiki: Scene-Time`)).toEqual([]);
    });

    it('reads a page written as a path, in backticks, or with a full stop', () => {
        expect(problemsFor(`${SHOTS} — wiki: wiki/Scene-Time.md`)).toEqual([]);
        expect(problemsFor(`${SHOTS} — wiki: \`Scene-Time.md\`.`)).toEqual([]);
        expect(problemsFor(`${SHOTS} - wiki: Scene-Time`)).toEqual([]);
    });

    it('stops a page that does not exist', () => {
        const [problem] = problemsFor(`${SHOTS} — wiki: Manuscript-Markers`);
        expect(problem).toContain('no such wiki page: wiki/Manuscript-Markers.md');
    });

    it('stops a page nobody touched since the last release, as Scene-Time.md was for 8.10.0', () => {
        const [problem] = problemsFor(`${SHOTS} — wiki: Scene-Time`, ['Settings-AI']);
        expect(problem).toContain('wiki/Scene-Time.md has not changed since 8.10.0');
    });

    it('passes several pages when one of them changed', () => {
        expect(problemsFor(`${SHOTS} — wiki: Narrative-Mode, Scene-Time`)).toEqual([]);
    });

    it('passes "none needed" with a reason, and stops it without one', () => {
        expect(problemsFor(`${SHOTS} — wiki: none needed (the squares only changed size, nothing new to explain)`)).toEqual([]);
        expect(problemsFor(`${SHOTS} — wiki: none needed`)[0]).toContain('say why no wiki page is needed');
        expect(problemsFor(`${SHOTS} — wiki: none needed (n/a)`)[0]).toContain('say why no wiki page is needed');
    });

    it('stops an empty clause', () => {
        expect(problemsFor(`${SHOTS} — wiki:`)[0]).toContain('name the wiki page');
    });

    it('leaves an item with no checked line to the gate that already reports it', () => {
        expect(wikiProblems({
            labels: ['markers wheel'], lines: new Map(), pageExists: () => true,
            changedPages: new Set(), lastTag: '8.10.0', checkedPath: CHECKED,
        })).toEqual([]);
    });

    it('with no earlier tag, checks only that the page exists', () => {
        expect(problemsFor(`${SHOTS} — wiki: Scene-Time`, [], '')).toEqual([]);
        expect(problemsFor(`${SHOTS} — wiki: Nowhere`, [], '')[0]).toContain('no such wiki page');
    });
});

describe('the wiki clause on a checked line', () => {
    it('is not mistaken for a screenshot path under wiki/images', () => {
        expect(wikiClause('- **Markers wheel** wiki/images/release-8-10-markers-wheel.webp — compared with the mockup')).toBeNull();
    });

    it('comes off the line before "compared with" is read', () => {
        expect(withoutWikiClause(`${SHOTS} — wiki: Scene-Time`)).toBe(SHOTS);
        expect(withoutWikiClause('- **Scene time** shots/a.png — compared with — wiki: Scene-Time')).toBe('- **Scene time** shots/a.png — compared with');
    });
});

describe("which items are What's new", () => {
    it('leaves out items under Fixes, with two or three hashes', () => {
        const body = "Summary.\n\n## What's new\n\n- **Markers wheel:** a wheel.\n- no label here\n\n## Fixes\n\n- **Local LLM settings:** a fix.\n";
        expect(notesItems(body)).toEqual({ items: ['markers wheel', 'local llm settings'], newItems: ['markers wheel'] });
        expect(notesItems("- **Heatmap** colors.\n\n### Fixes\n\n- **Scene Pulse:** a fix.\n").newItems).toEqual(['heatmap']);
    });
});

// The gate itself, run as the release runs it, in a small repo of its own: a release tagged 1.0.0,
// then a 1.1.0 draft with one What's new item and one fix.
describe('check-release-notes.mjs applies the wiki rule', () => {
    const script = fileURLToPath(new URL('../scripts/check-release-notes.mjs', import.meta.url));
    const root = mkdtempSync(path.join(os.tmpdir(), 'rt-release-wiki-'));
    const repo = path.join(root, 'repo');
    const home = path.join(root, 'home');
    const checkedPath = path.join(repo, 'docs/releases/checked-1.1.0.md');
    const write = (file: string, text: string) => {
        mkdirSync(path.dirname(path.join(repo, file)), { recursive: true });
        writeFileSync(path.join(repo, file), text);
    };
    // Run from a git hook (the pre-push gates), git sets GIT_DIR and friends.
    // Passed on, they point this test's git at the real repository: on
    // 2026-12-10 its `git init` set core.bare = true in the plugin's own
    // .git/config. Every child process gets the environment without them.
    const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.startsWith('GIT_')));
    const git = (...args: string[]) => execFileSync('git',
        ['-c', 'user.name=Test', '-c', 'user.email=test@example.com', '-c', 'commit.gpgsign=false', '-c', 'tag.gpgsign=false', ...args],
        { cwd: repo, stdio: 'ignore', env });
    /** Run the gate with the What's new item's checked line ending in `clause`. */
    const gate = (clause: string) => {
        writeFileSync(checkedPath, [
            `- **Scene time** shots/reading.png — compared with the Community strip for the same sentences${clause}`,
            '- **Local LLM settings** shots/reading.png — compared with the finding in the last release',
            '',
            'Reviewed by: /code-review high on 1.0.0..main, no findings',
            '',
        ].join('\n'));
        // HOME moves the workspace, so the one-way doors list is this test's own.
        return spawnSync('node', [script, '1.1.0'], { cwd: repo, encoding: 'utf8', env: { ...env, HOME: home } });
    };

    beforeAll(() => {
        const doors = path.join(home, 'Documents/Radial Timeline LLC/Platform/Community Test Environment/one-way-doors.json');
        mkdirSync(path.dirname(doors), { recursive: true });
        writeFileSync(doors, JSON.stringify({ schema: 'rt-one-way-doors/1', exclude: [], doors: [] }));
        mkdirSync(repo, { recursive: true });
        git('init', '-q');
        write('wiki/Scene-Time.md', 'A clock time such as "3 am" waits for your judgment.\n');
        write('wiki/Narrative-Mode.md', 'Narrative mode.\n');
        git('add', '.');
        git('commit', '-q', '-m', 'Release version 1.0.0');
        git('tag', '1.0.0');
        // The notes' picture, rounded as the picture rule asks, in a commit of its own that the draft pins.
        mkdirSync(path.join(repo, 'wiki/images'), { recursive: true });
        writeFileSync(path.join(repo, 'wiki/images/clock.png'), roundedPicture());
        git('add', '.');
        git('commit', '-q', '-m', 'Clock picture');
        const pictureCommit = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: repo, encoding: 'utf8', env }).trim();
        write('wiki/Scene-Time.md', 'Clock times written in words, such as "a quarter past six", now move the clock.\n');
        write('shots/reading.png', 'png');
        write('docs/releases/draft-for-release-1.1.0.md', [
            'Scene time reads clock times the way writers spell them out.',
            '',
            "## What's new",
            '',
            '- **Scene time:** clock times written in words now move the scene\'s clock.',
            '',
            `<p align="center"><img src="https://raw.githubusercontent.com/EricRhysTaylor/radial-timeline/${pictureCommit}/wiki/images/clock.png" alt="A scene in reading view with its time strip" width="800"></p>`,
            '',
            '## Fixes',
            '',
            '- **Local LLM settings:** the folded Advanced card now shows the answer limit.',
            '',
        ].join('\n'));
        git('add', '.');
        git('commit', '-q', '-m', 'Spoken clock times');
    });
    afterAll(() => rmSync(root, { recursive: true, force: true }));

    it("stops a What's new item with no wiki page, and asks nothing of a fix", () => {
        const run = gate('');
        expect(run.status).toBe(1);
        expect(run.stderr).toContain('"scene time": name the wiki page');
        expect(run.stderr).not.toContain('"local llm settings"');
    });

    it('passes when the item names a page changed since the last release', () => {
        const run = gate(' — wiki: Scene-Time');
        expect(run.stderr).toBe('');
        expect(run.stdout).toContain('1.1.0 (minor): notes pass.');
        expect(run.status).toBe(0);
    });

    it('stops a page that has not changed since the last release tag', () => {
        const run = gate(' — wiki: Narrative-Mode');
        expect(run.status).toBe(1);
        expect(run.stderr).toContain('wiki/Narrative-Mode.md has not changed since 1.0.0');
    });

    it('passes "none needed" with its reason', () => {
        expect(gate(' — wiki: none needed (the strip looks the same; only what it reads changed)').status).toBe(0);
    });
});

describe('wiki pages changed since the last release', () => {
    it('keeps top-level pages and leaves out pictures', () => {
        const output = 'wiki/Scene-Time.md\nwiki/images/release-8-10-clock-times.webp\nwiki/_Sidebar.md\n';
        expect([...changedWikiPages(output)]).toEqual(['Scene-Time', '_Sidebar']);
    });
});
