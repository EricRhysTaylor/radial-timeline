#!/usr/bin/env node
// Obsidian's Community scan, read before a release (Eric, 2026-12-31).
//
// 9.7.0 went out with 17 warnings in its public scan. The scan of `main` had
// been read, but nothing stopped the release. Now the release stops unless the
// scan of this exact code is on record as read, with nothing left to fix.
//
//   Record:  npm run release:scan -- --commit <full sha> --warnings <count> \
//              --finding "License: no recognized license" [--finding "…"]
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

/** Warnings Eric has agreed to keep. Adding one is his decision. */
export const AGREED = [
    { name: 'license', pattern: /\blicense\b/i },
];

/** What a release itself writes after the scan. Anything else needs a new scan. */
const RELEASE_FILES = new Set(['manifest.json', 'src/manifest.json', 'versions.json', 'src/data/releaseNotesBundle.json']);
const VERSION_ONLY = new Set(['package.json', 'package-lock.json']);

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

/** True when the release itself made every change since the scan. `changedLines` gives a file's added and removed lines. */
export function onlyReleaseChanges(files, changedLines) {
    return files.every(file => RELEASE_FILES.has(file) || file.startsWith('docs/releases/')
        || (VERSION_ONLY.has(file) && changedLines(file).every(line => /^\s*"version": "[^"]+",?\s*$/.test(line))));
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
    const commits = [];
    // First parents only: the scan has to be of main itself, not of a branch before its merge.
    for (const sha of run('git', ['rev-list', '--first-parent', '--max-count=12', 'HEAD']).split('\n')) {
        const files = run('git', ['diff', '--name-only', sha, 'HEAD']).split('\n').filter(Boolean);
        const releaseOnly = onlyReleaseChanges(files, file => run('git', ['diff', '-U0', sha, 'HEAD', '--', file])
            .split('\n').filter(line => /^[+-](?![+-]{2} )/.test(line)).map(line => line.slice(1)));
        if (!releaseOnly) break;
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
