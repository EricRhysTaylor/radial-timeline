#!/usr/bin/env node
// Obsidian's Community scan, read before a release (Eric, 2026-12-31).
//
// 9.7.0 went out with 17 warnings in its public scan. The scan of `main` had
// been read, but nothing stopped the release. Now the release stops unless the
// scan of this exact code is on record as read, with nothing left to fix.
//
//   Record:  npm run release:scan -- --commit <full sha> --warnings <count> \
//              --finding "The repository does not have a recognized license." [--finding "…"]
//            One --finding for each warning or error on the scan page, in its
//            words. --warnings is the page's own count: the two must agree.
//   Check:   node scripts/check-obsidian-scan.mjs   (npm run release does this)
//
// The record is a status on the commit at GitHub (`obsidian-scan`), so every
// agent and computer sees it and it can't drift to another commit.
// How to run the scan: docs/engineering/standards/release-process.md, "The scan".
import { execFileSync } from 'node:child_process';
import process from 'node:process';
import { pathToFileURL } from 'node:url';

export const CONTEXT = 'obsidian-scan';

/** Warnings Eric has agreed to keep, each the page's whole sentence. Adding one is his decision. */
export const AGREED = [
    { name: 'license', pattern: /^(license: )?the repository does not have a recognized license\.?$/i },
];

/** Files a release writes after the scan, whatever they say: no code the scan reads. */
const NOTES = file => file.startsWith('docs/releases/') || file === 'src/data/releaseNotesBundle.json';

/** In these a release changes the version number and nothing else. Each gives the file without it. */
const WITHOUT_VERSION = {
    'manifest.json': ({ version: _version, ...rest }) => rest,
    'src/manifest.json': ({ version: _version, ...rest }) => rest,
    'package.json': ({ version: _version, ...rest }) => rest,
    'package-lock.json': ({ version: _version, packages, ...rest }) => {
        const { '': { version: _root, ...root }, ...others } = packages;
        return { ...rest, packages: { '': root, ...others } };
    },
};

/** Findings that are not on the agreed list. */
export function notAgreed(findings) {
    return findings.filter(finding => !AGREED.some(({ pattern }) => pattern.test(finding)));
}

/** The record for one scan, or why it can't be made. */
export function scanRecord({ warnings, findings }) {
    if (!Number.isInteger(warnings) || warnings < 0) return { error: 'Give --warnings, the number of warnings and errors on the scan page.' };
    if (warnings !== findings.length) return { error: `The page shows ${warnings} and ${findings.length} were given as --finding. Name each one.` };
    const open = notAgreed(findings);
    if (open.length > 0) return { state: 'failure', open, description: `${open.length} to fix before a release: ${open[0]}`.slice(0, 140) };
    return { state: 'success', open, description: `Read. ${warnings === 0 ? 'No warnings' : `${warnings} agreed: ${findings.join('; ')}`}`.slice(0, 140) };
}

/** versions.json gained one line: the new version, for the same Obsidian as the version before it. */
function onlyAddsAVersion(then, now) {
    const added = Object.keys(now).filter(version => !(version in then));
    return added.length === 1 && Object.entries(then).every(([version, minimum]) => now[version] === minimum)
        && now[added[0]] === Object.values(then).at(-1);
}

/** True when the release itself made every change since the scan. `contentOf` gives a file's text at the scan (`then`) and now. */
export function onlyReleaseChanges(files, contentOf) {
    return files.every(file => {
        if (NOTES(file)) return true;
        const withoutVersion = WITHOUT_VERSION[file];
        if (!withoutVersion && file !== 'versions.json') return false;
        const then = JSON.parse(contentOf(file, 'then'));
        const now = JSON.parse(contentOf(file, 'now'));
        return withoutVersion ? JSON.stringify(withoutVersion(then)) === JSON.stringify(withoutVersion(now)) : onlyAddsAVersion(then, now);
    });
}

/** `commits`: the commits of main this release may have been scanned at, newest first, each with its record. */
export function verdict(commits) {
    for (const { sha, state, description } of commits) {
        if (state === 'success') return { ok: true, message: `${sha.slice(0, 9)}: ${description}` };
        if (state) return { ok: false, message: `The scan of ${sha.slice(0, 9)} has warnings left. ${description}` };
    }
    return { ok: false, message: 'No scan of this code is on record. Merge and push everything, scan that commit of main, fix what it finds, then record it.' };
}

const run = (command, args) => execFileSync(command, args, { encoding: 'utf8' }).trim();

function option(name) {
    return process.argv.flatMap((arg, i, argv) => (arg === `--${name}` && argv[i + 1] !== undefined ? [argv[i + 1]] : []));
}

function record() {
    const commit = option('commit')[0];
    if (!/^[0-9a-f]{40}$/.test(commit ?? '')) throw new Error('Give --commit with the full 40-character commit ID that was scanned.');
    const warnings = option('warnings')[0];
    const result = scanRecord({ warnings: /^\d+$/.test(warnings ?? '') ? Number(warnings) : -1, findings: option('finding') });
    if (result.error) throw new Error(result.error);
    run('gh', ['api', '-X', 'POST', `repos/{owner}/{repo}/statuses/${commit}`, '-f', `state=${result.state}`, '-f', `context=${CONTEXT}`, '-f', `description=${result.description}`]);
    console.log(`[obsidian-scan] Recorded for ${commit.slice(0, 9)}: ${result.description}`);
    for (const finding of result.open) console.log(`  fix: ${finding}`);
    return result.state === 'success';
}

/** Repairing a published release rebuilds the same commit, so there is nothing new to scan. */
function isPublished() {
    const tags = run('git', ['tag', '--points-at', 'HEAD']).split('\n').filter(Boolean);
    if (tags.length === 0) return false;
    const releases = JSON.parse(run('gh', ['release', 'list', '--limit', '50', '--json', 'tagName,isDraft']));
    return releases.some(release => tags.includes(release.tagName) && !release.isDraft);
}

function check() {
    if (isPublished()) { console.log('[obsidian-scan] PASS: this commit is already released.'); return true; }
    run('git', ['fetch', '--quiet', 'origin', 'main']);
    const pushed = new Set(run('git', ['rev-list', '--first-parent', '--max-count=200', 'origin/main']).split('\n'));
    const commits = [];
    // First parents only: the scan has to be of main itself, not of a branch before its merge.
    for (const sha of run('git', ['rev-list', '--first-parent', '--max-count=12', 'HEAD']).split('\n')) {
        const files = run('git', ['diff', '--name-only', sha, 'HEAD']).split('\n').filter(Boolean);
        if (!onlyReleaseChanges(files, (file, when) => run('git', ['show', `${when === 'then' ? sha : 'HEAD'}:${file}`]))) break;
        // A release that stopped before its push left its commit here only. GitHub has no record for it, so look at its parent.
        if (!pushed.has(sha)) { commits.push({ sha, state: undefined, description: '' }); continue; }
        const statuses = JSON.parse(run('gh', ['api', `repos/{owner}/{repo}/commits/${sha}/status`])).statuses;
        const found = statuses.find(status => status.context === CONTEXT);
        commits.push({ sha, state: found?.state, description: found?.description ?? '' }); // SAFE: a commit without a record has no words to show
    }
    const result = verdict(commits);
    (result.ok ? console.log : console.error)(`[obsidian-scan] ${result.ok ? 'PASS' : 'FAIL'}: ${result.message}`);
    return result.ok;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
    try {
        process.exitCode = (process.argv.includes('--commit') ? record() : check()) ? 0 : 1;
    } catch (error) {
        console.error(`[obsidian-scan] FAIL: ${error instanceof Error ? error.message.split('\n')[0] : String(error)}`);
        process.exitCode = 1;
    }
}
