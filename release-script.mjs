#!/usr/bin/env node

import { execSync } from "child_process";
import { randomBytes } from "crypto";
import { readFileSync, writeFileSync, existsSync, mkdtempSync, rmSync } from "fs";
import os from "os";
import path from "path";
import readline from "readline";
import { color, createSequence, openLogDir, rel, runStep, summaries } from "./scripts/lib/step-runner.mjs";
import { isYes, parseReleaseArgs, pickDispatchedRun, remoteTagCommit, remoteTagObject, repairRefusal, runIdFromDispatchOutput, startingPoint } from "./scripts/lib/release-decisions.mjs";

let ARGS;
try {
    ARGS = parseReleaseArgs(process.argv.slice(2));
} catch (error) {
    console.error(color('red', error.message));
    process.exit(1);
}

// Questions need a person at a terminal. With no terminal (an agent's shell,
// a pipe) every answer must come from a flag: piped answers used to be lost
// between questions, and a question asked on closed input left the script
// exiting 0 having done nothing.
const interactive = Boolean(process.stdin.isTTY);
const rl = interactive ? readline.createInterface({ input: process.stdin, output: process.stdout }) : null;
function closeInput() { rl?.close(); }

// Every step prints one line; its full output goes to this run's log folder.
// Steps that print their own compact table (a push that runs the pre-push
// gates, the preflight and verify runners) write to the terminal directly.
const LOG_DIR = openLogDir('release');
const sequence = createSequence();

function stopForMissingAnswer(prompt, reason) {
    console.error(color('red', `\n${reason}: ${prompt}`));
    if (!interactive) {
        console.error('With no terminal, give the answer as a flag naming the approved version:');
        console.error('  npm run release -- --version 9.3.0   start 9.3.0');
        console.error('  npm run release -- --finish 9.3.0    publish the waiting 9.3.0 draft');
        console.error('  npm run release -- --repair 9.2.0    repair the published 9.2.0');
    }
    console.error(color('red', 'Stopped here; nothing more ran.'));
    process.exit(1);
}

// Questions must stand out from the step lines around them. `preset` is the
// answer a flag already gave; it is printed so the log shows what was chosen.
function ask(prompt, preset) {
    const header = `\n${color('bold', color('yellow', '▶ YOUR ANSWER NEEDED'))}\n  ${color('bold', prompt)} `;
    if (preset !== undefined) {
        console.log(`${header}${preset} ${color('dim', '(from the command line)')}`);
        return Promise.resolve(preset);
    }
    if (!rl) stopForMissingAnswer(prompt, 'No terminal to answer');
    return new Promise((resolve) => {
        // Ctrl-C or Ctrl-D at the question closes the input: stop, never exit 0.
        const onClose = () => stopForMissingAnswer(prompt, 'No answer given');
        rl.once('close', onClose);
        rl.question(header, (answer) => {
            rl.off('close', onClose);
            resolve(answer.trim());
        });
    });
}

function slug(text) {
    return text.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40);
}

/** Run one release step. Stops the release on failure unless `allowFail`. */
async function step(label, command, { inherit = false, allowFail = false, summary } = {}) {
    const result = await runStep({ id: slug(label), label, command, inherit, allowFail, summary }, { logDir: LOG_DIR, sequence });
    if (!result.ok && !allowFail) {
        console.error(color('red', `\nRelease stopped at "${label}". Nothing after this step ran.`));
        console.error(`Logs: ${rel(LOG_DIR)}`);
        process.exit(result.code || 1);
    }
    return result;
}

/** A read-only lookup: stdout only, never printed. */
function read(command) {
    return execSync(command, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
}

function updateManifestAndVersions(targetVersion) {
    // Keep manifest files and versions.json in sync with package.json
    const manifestPath = 'src/manifest.json';
    const rootManifestPath = 'manifest.json';
    const versionsPath = 'versions.json';
    try {
        const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
        const { minAppVersion } = manifest;
        manifest.version = targetVersion;
        // Write both the source and root manifests so Obsidian's updater sees the bump
        writeFileSync(manifestPath, JSON.stringify(manifest, null, '\t'));
        writeFileSync(rootManifestPath, JSON.stringify(manifest, null, '\t'));

        const versions = JSON.parse(readFileSync(versionsPath, 'utf8'));
        versions[targetVersion] = minAppVersion;
        writeFileSync(versionsPath, JSON.stringify(versions, null, '\t'));
        console.log(`Manifest and versions.json ... ${color('green', 'PASS')} synced to ${targetVersion}`);
    } catch (err) {
        console.error('❌ Failed to update manifest/versions:', err.message);
        process.exit(1);
    }
}

const EMBEDDED_RELEASE_NOTES_PATH = 'src/data/releaseNotesBundle.json';

function parseSemver(version) {
    if (!version) return null;
    const match = version.trim().match(/^(\d+)\.(\d+)\.(\d+)$/);
    if (!match) return null;
    return {
        major: Number.parseInt(match[1], 10),
        minor: Number.parseInt(match[2], 10),
        patch: Number.parseInt(match[3], 10)
    };
}

function compareSemverDesc(a, b) {
    const parsedA = parseSemver(a);
    const parsedB = parseSemver(b);
    if (!parsedA && !parsedB) return 0;
    if (!parsedA) return 1;
    if (!parsedB) return -1;
    if (parsedA.major !== parsedB.major) return parsedB.major - parsedA.major;
    if (parsedA.minor !== parsedB.minor) return parsedB.minor - parsedA.minor;
    return parsedB.patch - parsedA.patch;
}

// The GitHub release for a tag, or null when GitHub says there is none. Any
// other failure (offline, signed out) stops the release: read as "no
// release", it could hide a waiting draft and start a second release.
function fetchReleaseInfo(tag) {
    if (!tag) return null;
    try {
        return JSON.parse(execSync(`gh release view ${tag} --json name,isDraft,tagName`, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }));
    } catch (error) {
        const said = `${error.stderr ?? ''}${error.stdout ?? ''}`;
        if (/release not found/i.test(said)) return null;
        stopWith(`Could not ask GitHub about release ${tag}: ${said.trim() || error.message}`);
    }
}

function readExistingReleaseBundle() {
    try {
        const raw = readFileSync(EMBEDDED_RELEASE_NOTES_PATH, 'utf8');
        return JSON.parse(raw);
    } catch {
        return null;
    }
}

function updateBundleWithLocalEntry(version, body) {
    const newEntry = {
        version: version,
        title: version,
        body: body,
        url: `https://github.com/EricRhysTaylor/Radial-Timeline/releases/tag/${version}`,
        publishedAt: new Date().toISOString()
    };

    let bundle = readExistingReleaseBundle();
    if (!bundle) {
        bundle = { entries: [] };
    }

    if (!bundle.entries) {
        bundle.entries = [];
        if (bundle.latest) bundle.entries.push(bundle.latest);
        if (bundle.patches) bundle.entries.push(...bundle.patches);
        if (bundle.major) bundle.entries.push(bundle.major);
    }

    // Remove any existing entry for this version (idempotency)
    bundle.entries = bundle.entries.filter(e => e.version !== version);

    // Add new entry at the top
    bundle.entries.unshift(newEntry);
    bundle.entries.sort((a, b) => compareSemverDesc(a.version, b.version));

    // Update legacy fields
    bundle.latest = bundle.entries[0];

    const semver = parseSemver(version);
    if (semver) {
        const majorVersionStr = `${semver.major}.0.0`;
        let majorEntry = bundle.entries.find(e => e.version === majorVersionStr);

        if (!majorEntry) {
            if (version === majorVersionStr) {
                majorEntry = newEntry;
            } else {
                majorEntry = bundle.entries[bundle.entries.length - 1];
            }
        }
        bundle.major = majorEntry;
        bundle.majorVersion = majorEntry ? majorEntry.version : majorVersionStr;
        bundle.patches = bundle.entries.filter(e => {
            const s = parseSemver(e.version);
            return s && s.major === semver.major && e.version !== bundle.majorVersion;
        });
    }

    try {
        writeFileSync(EMBEDDED_RELEASE_NOTES_PATH, JSON.stringify(bundle, null, 2));
        console.log(`Release notes bundle ... ${color('green', 'PASS')} entry for ${version} added`);
    } catch (err) {
        console.error(`Release notes bundle ... ${color('yellow', 'NOT UPDATED')} ${err.message}`);
    }
}

function getLastReleaseTag() {
    try {
        const releases = JSON.parse(read('gh release list --limit 1 --json tagName'));
        if (releases && releases.length > 0) {
            return releases[0].tagName;
        }
        // No release on GitHub yet: the newest git tag is the last release.
    } catch (error) {
        // Without the list, the last release is unknown; a local tag could
        // name the wrong one, so stop instead of guessing.
        stopWith(`Could not list the releases on GitHub (gh release list): ${error.message}`);
    }

    try {
        return read('git tag --sort=-version:refname | head -1').trim() || null;
    } catch {
        return null;
    }
}

function tagExists(tag) {
    try {
        const out = execSync(`git tag -l "${tag}"`, { encoding: 'utf8' });
        return out.trim() === tag;
    } catch {
        return false;
    }
}

function readLocalReleaseDraft(version) {
    const draftPath = `docs/releases/draft-for-release-${version}.md`;
    if (!existsSync(draftPath)) return null;
    try {
        const body = readFileSync(draftPath, 'utf8').trim();
        return body.length > 0 ? body : null;
    } catch {
        return null;
    }
}

// Categorization rules
const CATEGORIES = [
    {
        title: "New Features",
        keywords: [/feat/i, /add/i, /new/i, /implement/i, /create/i]
    },
    {
        title: "Bug Fixes",
        keywords: [/fix/i, /resolve/i, /bug/i, /patch/i, /correct/i, /repair/i]
    },
    {
        title: "Improvements",
        keywords: [/improve/i, /refactor/i, /perf/i, /optimiz/i, /tweak/i, /update/i, /styl/i, /polish/i, /better/i, /enlarge/i, /adjust/i, /refine/i]
    },
    {
        title: "Documentation",
        keywords: [/doc/i, /readme/i, /wiki/i, /comment/i]
    },
    {
        title: "Maintenance",
        keywords: [/chore/i, /maint/i, /build/i, /ci/i, /bump/i, /upgrade/i, /script/i]
    }
];

function generateChangelog(fromTag, toRef = 'HEAD') {
    try {
        const range = fromTag ? `${fromTag}..${toRef}` : toRef;
        const logs = execSync(`git log ${range} --pretty=format:"%h|%H|%s" --no-merges`, { encoding: 'utf8' });

        if (!logs.trim()) {
            return "No changes since last release.";
        }

        const lines = logs.trim().split('\n');
        const categorized = {};
        const uncategorized = [];

        CATEGORIES.forEach(cat => categorized[cat.title] = []);

        lines.forEach(line => {
            const parts = line.split('|');
            if (parts.length < 3) return;

            const shortHash = parts[0];
            const fullHash = parts[1];
            let rawMessage = parts.slice(2).join('|').trim();
            let cleanMessages = [];

            if (rawMessage.startsWith('[backup]')) {
                const segments = rawMessage.split(' — ');
                if (segments.length >= 3) {
                    let descParts = [];
                    for (let i = 2; i < segments.length; i++) {
                        const seg = segments[i].trim();
                        if (/^\d+\s+files$/.test(seg) || /^[+\-]\d+\/[+\-]\d+/.test(seg)) break;
                        descParts.push(seg);
                    }
                    const fullDesc = descParts.join(' — ');
                    if (fullDesc && !fullDesc.includes('automatic backup after build')) {
                        cleanMessages = fullDesc.split('. ').map(s => s.trim()).filter(s => s.length > 2);
                    }
                } else {
                    const hyphenSegments = rawMessage.split(' - ');
                    if (hyphenSegments.length >= 4 && rawMessage.includes('[backup]')) {
                        const desc = hyphenSegments.slice(2, hyphenSegments.length - 2).join(' - ');
                        if (desc && !desc.includes('automatic backup after build')) {
                            cleanMessages = desc.split('. ').map(s => s.trim()).filter(s => s.length > 2);
                        }
                    } else if (!rawMessage.includes('automatic backup after build')) {
                        cleanMessages = [rawMessage];
                    }
                }
            } else {
                cleanMessages = [rawMessage];
            }

            cleanMessages.forEach(msg => {
                if (msg.endsWith('.')) msg = msg.slice(0, -1);
                let message = msg.replace(/#(\d+)/g, '[#$1](https://github.com/EricRhysTaylor/Radial-Timeline/issues/$1)');
                const hashLink = `([${shortHash}](https://github.com/EricRhysTaylor/Radial-Timeline/commit/${fullHash}))`;

                let assigned = false;
                for (const cat of CATEGORIES) {
                    if (cat.keywords.some(regex => regex.test(message))) {
                        categorized[cat.title].push(`- ${message} ${hashLink}`);
                        assigned = true;
                        break;
                    }
                }

                if (!assigned) {
                    if (!/^\d+\s+files$/.test(message) && !message.toLowerCase().includes('[backup]') && !/^[+\-]\d+/.test(message)) {
                        uncategorized.push(`- ${message} ${hashLink}`);
                    }
                }
            });
        });

        let changelog = "";
        CATEGORIES.forEach(cat => {
            if (categorized[cat.title].length > 0) {
                changelog += `### ${cat.title}\n${categorized[cat.title].join('\n')}\n\n`;
            }
        });

        if (uncategorized.length > 0) {
            changelog += `### Other Changes\n${uncategorized.join('\n')}\n\n`;
        }

        return changelog.trim() || "No significant changes since last release.";
    } catch (error) {
        console.error(error);
        return "Could not generate changelog.";
    }
}

// CI build: dispatch the release-build workflow (build + attestation + asset
// upload happen on GitHub-hosted runners so assets carry provenance).
// The workflow builds the version's tag, or `commit` when one is given.
async function runReleaseWorkflowAndWait(version, commit) {
    // The run to watch is the one this dispatch starts, never simply the
    // newest run: another run, started by hand or by another agent, could
    // otherwise stand in for ours and publish before our assets are uploaded.
    // The nonce goes into the run's title (release-build.yml run-name).
    const nonce = randomBytes(8).toString('hex');
    const dispatch = await step(
        "Dispatching the release build on GitHub",
        `gh workflow run release-build.yml --ref main -f version=${version} -f nonce=${nonce} -f ref=${commit}`
    );

    // gh prints the new run's URL when GitHub returns it: that is our run.
    // Without it, find the run whose title carries our nonce.
    let runId = runIdFromDispatchOutput(dispatch.output);
    for (let attempt = 0; attempt < 20 && !runId; attempt++) {
        execSync('sleep 3');
        let runs;
        try {
            runs = JSON.parse(read('gh run list --workflow=release-build.yml --event workflow_dispatch --limit 30 --json databaseId,displayTitle,event'));
        } catch { continue; }
        const { run, ambiguous } = pickDispatchedRun(runs, { nonce });
        if (ambiguous.length > 0) {
            console.error(color('red', `More than one release build carries this run's mark (runs ${ambiguous.map(r => r.databaseId).join(', ')}). Check: gh run list --workflow=release-build.yml`));
            process.exit(1);
        }
        runId = run?.databaseId ?? null;
    }
    if (!runId) {
        console.error(color('red', `Could not find the run this dispatch started (title "Release build ${version} ${nonce}"). Check: gh run list --workflow=release-build.yml`));
        process.exit(1);
    }

    // `gh run watch` redraws the job list every few seconds; that goes to the
    // log, and the terminal gets one line when the run ends.
    console.log(color('dim', `  CI run: https://github.com/EricRhysTaylor/radial-timeline/actions/runs/${runId}`));
    await step(
        "Building, attesting and uploading assets in CI",
        `gh run watch ${runId} --exit-status --interval 15`
    );
}

// The push gates build only into ./build (CI=true), but their compliance check
// compares ./release/manifest.json with manifest.json. After a version bump
// ./release still holds the last version, so the release push would fail
// (9.2.0 failed twice this way). A release build writes ./release only, never
// the vaults (esbuild.config.mjs).
async function refreshReleaseFolder(version) {
    await step(`Building ./release for ${version} (no vault copies)`, 'RT_RELEASE_BUILD=1 node esbuild.config.mjs production');
}

// Finish the waiting draft: put the polished notes in the tag, then build and publish.
async function finishRelease(version) {
    // The tag on GitHub is what gets built. Only the notes may differ from it
    // here: with any other change, the checks would run on code the release
    // doesn't hold, or the tag would pick up code nobody approved.
    const { commit: tagged, object: tagObject } = tagOnGitHub(version);
    if (!tagged) stopWith(`The draft for ${version} has no tag on GitHub.`);
    const dirty = read('git status --porcelain --untracked-files=no').split('\n').map(line => line.slice(3)).filter(file => file && file !== EMBEDDED_RELEASE_NOTES_PATH);
    if (dirty.length > 0) {
        stopWith(`This checkout has uncommitted changes: ${someFiles(dirty)}. Commit or set them aside, then run this again.`);
    }
    // The notes commit goes on main, so main here must hold everything main on GitHub holds.
    await step('Fetching main from GitHub', 'git fetch --no-tags origin +refs/heads/main:refs/remotes/origin/main');
    if (gitStatusCode('git merge-base --is-ancestor refs/remotes/origin/main HEAD') !== 0) {
        stopWith('main on GitHub holds commits that are not in this checkout. Pull them (git pull origin main), then run this again.');
    }
    if (tagged !== read('git rev-parse HEAD').trim()) {
        await step(`Fetching the commit tagged ${version}`, `git fetch --no-tags origin refs/tags/${version}`);
        if (gitStatusCode(`git merge-base --is-ancestor ${tagged} HEAD`) !== 0) {
            stopWith(`Tag ${version} on GitHub names ${tagged.slice(0, 9)}, which is not part of main here. Check it with: git show ${tagged.slice(0, 9)}`);
        }
        const others = read(`git diff --name-only ${tagged} HEAD`).split('\n').filter(file => file && file !== EMBEDDED_RELEASE_NOTES_PATH);
        if (others.length > 0) {
            stopWith(`main has moved on since ${version} was tagged: ${others.length} other changed file(s), ${someFiles(others)}. If they belong in ${version}, push main, move the tag to it (git tag -f ${version}, then git push origin ${version} --force) and run this again. If not, undo them on main with git revert, run this again, and put them back after the release.`);
        }
    }

    // 0. Verify manifest version matches target version (Critical for Obsidian detection)
    const manifestPath = 'src/manifest.json';
    try {
        const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
        if (manifest.version !== version) {
            console.log(color('yellow', `Manifest says ${manifest.version}, expected ${version}; syncing.`));
            updateManifestAndVersions(version);
        }
    } catch (e) {
        console.warn(color('yellow', `Could not verify the manifest version: ${e.message}`));
    }

    // 1. Sync release notes from GitHub to ensure local bundle is current
    await step("Syncing release notes from GitHub", "node sync-release-notes.mjs", {
        summary: output => {
            const entries = /Entries: (\d+)/.exec(output)?.[1];
            const latest = /Latest: (.+)/.exec(output)?.[1];
            return entries ? `${entries} entries, latest ${latest}` : '';
        },
    });

    // 2. Commit the synced notes (otherwise git status is dirty)
    await step('Staging synced release notes', `git add ${EMBEDDED_RELEASE_NOTES_PATH}`);
    if (gitStatusCode(`git diff --cached --quiet -- ${EMBEDDED_RELEASE_NOTES_PATH}`) !== 0) {
        await step('Committing release notes', `git commit -m "docs: sync release notes for ${version}" -- ${EMBEDDED_RELEASE_NOTES_PATH}`);
    }

    // 3. Move the tag to the commit with the final notes, main first, so the
    // tag, main here and main on GitHub are the same commit. Compared with the
    // tag on GitHub, so a run stopped partway picks up here.
    if (read('git rev-parse HEAD').trim() === tagged) {
        console.log(color('dim', `Tag ${version} on GitHub is already this commit.`));
    } else {
        await refreshReleaseFolder(version);
        await step('Pushing main (runs the pre-push gates)', 'git push origin main', { inherit: true });
        await step(`Moving tag ${version} to HEAD`, `git tag -f ${version}`);
        // Same commit the gates passed on the main push; don't run them twice.
        // The lease refuses if someone moved the tag on GitHub meanwhile.
        await step(`Pushing tag ${version}`, `RT_SKIP_PREPUSH_GATES=1 git push origin refs/tags/${version} --force-with-lease=refs/tags/${version}:${tagObject}`);
    }

    await buildAndUpload(version, { isDraft: true, commit: read('git rev-parse HEAD').trim() });
}

// Build a published version's files again. Its tag never moves and nothing is
// committed: the checks run on the tag's own commit, and GitHub builds that
// commit by its ID.
async function repairRelease(version) {
    const head = read('git rev-parse HEAD').trim();
    const refusal = repairRefusal({
        version,
        head,
        localTag: localTagSha(version),
        remoteTag: remoteTagSha(version),
        manifestVersion: JSON.parse(readFileSync('src/manifest.json', 'utf8')).version,
    });
    if (refusal) stopWith(`${version} can't be repaired from here. ${refusal}`);
    await buildAndUpload(version, { isDraft: false, commit: head });
}

// `commit` is the one checked here: GitHub builds it by its ID, whatever the tag names by then.
async function buildAndUpload(version, { isDraft, commit }) {
    // 4. Release preflight + verify. Both print their own one-line-per-check table.
    // The tag is set by now, and a repair needs this checkout to stay on it, so
    // neither may commit: the audit report goes to the logs, and the build and
    // the audit skip their automatic backup, which commits and pushes main.
    const noBackup = 'SKIP_BACKUP=1 RT_SKIP_AUTO_BACKUP=1';
    await step("Release preflight", `${noBackup} npm run --silent release:prep -- --logs-only`, { inherit: true });
    await step("Verify (build, standards, tests)", `${noBackup} npm run --silent verify`, { inherit: true });

    // 5. Build, attest, and upload in CI. GitHub-hosted runners build the
    // assets from that commit and sign a provenance attestation for each,
    // so the scorecard can verify the assets came from this repo's source.
    await runReleaseWorkflowAndWait(version, commit);

    // 6. Publish (if it was a draft). Answering "Finish release" is the
    // decision; there is no second publish prompt. A draft left behind here
    // is the costly failure: main's manifest already names this version, so
    // every Obsidian install/update 404s until the release is public (7.3.0
    // sat that way on 2026-09-23). Any failure below exits non-zero, loudly.
    if (isDraft) {
        if (remoteTagSha(version) !== commit) {
            stopWith(`Tag ${version} on GitHub moved while its files were being built. Find out who moved it, then run this again.`, `${version} is still a draft.`);
        }
        await step("Publishing release", `gh release edit ${version} --draft=false --latest`);
        await verifyPublishedAssets(version);
        console.log(color('green', `\nRelease ${version} is published.`));
        console.log(`https://github.com/EricRhysTaylor/radial-timeline/releases/tag/${version}`);
    } else {
        await verifyPublishedAssets(version);
        console.log(color('green', `\nAssets updated for existing release ${version}.`));
    }
    // Both paths publish the wiki. If the download check above stops a first
    // run, the release is already public, and the next run comes through the
    // repair path: the wiki must not be skipped there.
    const wikiProblem = await publishWiki(version);
    await queueDirectoryScan();
    console.log(color('dim', `Logs: ${rel(LOG_DIR)}`));
    if (wikiProblem) {
        // The release is public and stays so. The wiki is the one part left, so say it last and exit non-zero.
        console.error(color('red', `\nRelease ${version} is published, but ${wikiProblem}`));
        process.exitCode = 1;
    }
}

// What Obsidian actually fetches: the three assets from the public download
// URL. A draft, a missing asset, or a failed publish all show up here as a
// non-200. Retries briefly because the download CDN can lag a publish.
const RELEASE_ASSETS = ['manifest.json', 'main.js', 'styles.css'];

async function verifyPublishedAssets(version) {
    process.stdout.write(`Public download links for ${version} ... `);
    const base = `https://github.com/EricRhysTaylor/radial-timeline/releases/download/${version}`;
    let failures = [];
    for (let attempt = 1; attempt <= 6; attempt++) {
        failures = [];
        for (const asset of RELEASE_ASSETS) {
            try {
                const res = await fetch(`${base}/${asset}`, { method: 'HEAD', redirect: 'follow' });
                if (res.status !== 200) failures.push(`${asset} → ${res.status}`);
            } catch (e) {
                failures.push(`${asset} → ${e.message}`);
            }
        }
        if (!failures.length) {
            console.log(`${color('green', 'PASS')} ${RELEASE_ASSETS.length}/${RELEASE_ASSETS.length} assets download`);
            return;
        }
        if (attempt < 6) await new Promise(r => setTimeout(r, 10000));
    }
    console.log(color('red', 'FAIL'));
    console.error(color('red', `\nRelease ${version} is NOT downloadable: ${failures.join('; ')}`));
    console.error(`   Obsidian users cannot install or update until this is fixed.`);
    console.error(`   Check: gh release view ${version} (is it still a draft? are all three assets attached?)`);
    process.exit(1);
}

// The wiki explains this release's features, so it goes public with them, and
// docs.radialtimeline.com redeploys from it (Eric, 2026-12-10: 8.7.0 to 8.10.0
// went out while the public wiki stayed at 5 December). It runs after the
// release is public, never before: an earlier wiki would describe features
// authors don't have yet. It publishes wiki/ as committed at the release tag
// (--ref), never the folder on disk: the preflight, verify and CI build take
// many minutes, and another session may be editing wiki/ meanwhile. The docs
// site redeploys even when no page changed, because it also shows the latest
// release's version. A failure can't undo a public release, so this returns
// what went wrong, for the caller to say last and exit non-zero; null when
// all went well. Exit codes: scripts/publish-wiki.mjs.
async function publishWiki(version) {
    const failed = { 1: 'the wiki is NOT published', 2: 'the docs site did NOT redeploy' };
    const result = await step('Publishing the wiki', `node scripts/publish-wiki.mjs --ref ${version}`, {
        allowFail: true,
        summary: output => {
            if (/redeploy did not start/.test(output)) return `${failed[2]}; continuing`;
            if (!/Done\./.test(output)) return `${failed[1]}; continuing`;
            const files = /— (\d+) pages —/.exec(output)?.[1];
            return files ? `${files} files published` : 'already current';
        },
    });
    if (result.ok) return null;
    return result.code === 2
        ? 'the docs site did NOT redeploy. Run: gh workflow run deploy.yml -R EricRhysTaylor/radial-timeline-docs'
        : `the wiki is NOT. Run: node scripts/publish-wiki.mjs --ref ${version}`;
}

// The community directory does NOT notice new releases on its own — someone
// has to hit the dashboard's "Check for new releases" endpoint, which queues
// the official review scan. Opening this URL in the default browser (where
// the Obsidian community session is logged in) performs the check.
const DIRECTORY_CHECK_RELEASE_URL =
    'https://community.obsidian.md/account/plugins/radial-timeline/check-release';

async function queueDirectoryScan() {
    await step("Opening the directory's check-release page (queues the review scan)", `open "${DIRECTORY_CHECK_RELEASE_URL}"`, { allowFail: true });
    console.log("  If the page asks you to log in, log in and reload it; the scan queues on page load.");
}

/** The first three of these files, for a message. */
function someFiles(files) {
    return `${files.slice(0, 3).join(', ')}${files.length > 3 ? ', …' : ''}`;
}

function stopWith(message, outcome = 'Nothing changed.') {
    console.error(color('red', message));
    if (outcome) console.error(color('red', outcome));
    process.exit(1);
}

function releaseNotesFor(version, lastTag) {
    const localDraftBody = readLocalReleaseDraft(version);
    console.log(color('dim', localDraftBody
        ? `  Notes: docs/releases/draft-for-release-${version}.md`
        : `  Notes: generated from the commits since ${lastTag || 'the first commit'}`));
    return localDraftBody ?? `## What's Changed\n\n${generateChangelog(lastTag)}`;
}

/** Exit code of a git command, without printing anything. */
function gitStatusCode(command) {
    try {
        execSync(command, { stdio: 'ignore' });
        return 0;
    } catch (error) {
        return typeof error.status === 'number' ? error.status : 1;
    }
}

/** Tag `version` on GitHub: the commit it names, and the tag's own ID, which differs for an annotated tag. Both null if it has none. */
function tagOnGitHub(version) {
    let output;
    try {
        output = read(`git ls-remote --tags origin refs/tags/${version} "refs/tags/${version}^{}"`);
    } catch (error) {
        stopWith(`Could not read tags from GitHub (git ls-remote): ${error.message}`, 'Stopped before pushing anything.');
    }
    return { commit: remoteTagCommit(output, version), object: remoteTagObject(output, version) };
}

/** The commit tag `version` names on GitHub (peeled), or null if it has none. */
function remoteTagSha(version) {
    return tagOnGitHub(version).commit;
}

/** The commit a local tag names (peeled), or null when there is no such tag. */
function localTagSha(version) {
    if (!tagExists(version)) return null;
    return read(`git rev-list -n 1 ${version}`).trim();
}

// Phase 1's public steps, in an order that can be picked up again. Tag
// conflicts are checked before anything is pushed. Main is pushed (and its
// gates pass) before the tag exists, and each step is skipped when an earlier
// run already did it. Before, the tag was made first, so a failed push left a
// local tag and commit that had to be removed by hand.
async function pushAndCreateDraft(version, releaseNotesBody) {
    const head = read('git rev-parse HEAD').trim();

    const localTag = localTagSha(version);
    if (localTag && localTag !== head) {
        stopWith(`Tag ${version} already exists here on another commit (${localTag.slice(0, 9)}). Check it with: git show ${version}`, 'Stopped before pushing anything.');
    }
    const remoteTag = remoteTagSha(version);
    if (remoteTag && remoteTag !== head) {
        stopWith(`Tag ${version} on GitHub points at another commit (${remoteTag.slice(0, 9)}).`, 'Stopped before pushing anything.');
    }

    await step('Fetching main from GitHub', 'git fetch origin main --quiet');
    if (gitStatusCode('git merge-base --is-ancestor HEAD origin/main') === 0) {
        console.log(color('dim', '  main on GitHub already has this commit; not pushing it again.'));
    } else {
        await refreshReleaseFolder(version);
        await step('Pushing main (runs the pre-push gates)', 'git push origin main', { inherit: true });
    }

    if (localTag) {
        console.log(color('dim', `  Tag ${version} already exists on this commit.`));
    } else {
        await step(`Creating tag ${version}`, `git tag ${version}`);
    }

    if (remoteTag) {
        console.log(color('dim', `  Tag ${version} is already on GitHub.`));
    } else {
        // Same commit the gates passed on the main push; don't run them twice.
        await step('Pushing tag', `RT_SKIP_PREPUSH_GATES=1 git push origin ${version}`);
    }

    // The notes go through a file outside the repository, so a failed
    // `gh release create` leaves nothing behind to block the next run's
    // clean-tree check.
    const notesDir = mkdtempSync(path.join(os.tmpdir(), 'rt-release-notes-'));
    const notesFile = path.join(notesDir, `${version}.md`);
    writeFileSync(notesFile, releaseNotesBody);
    // allowFail, so the folder is removed before a failure exits.
    const draft = await step('Creating the draft release on GitHub', `gh release create ${version} --title "${version}" --notes-file "${notesFile}" --draft`, { allowFail: true });
    rmSync(notesDir, { recursive: true, force: true });
    if (!draft.ok) {
        stopWith(`Could not create the draft (log: ${draft.logPath ? rel(draft.logPath) : rel(LOG_DIR)}). Main and tag ${version} are on GitHub. Fix the cause and run npm run release again: it picks up here.`, '');
    }

    const opened = await step('Opening the draft in your browser', `gh release view ${version} --web`, { allowFail: true });

    console.log(`\n${color('bold', color('yellow', '▶ ACTION REQUIRED: finish the draft now'))}`);
    console.log(`  Obsidian already sees ${version} on main; installs fail until the release is published.`);
    console.log(`  1. Edit the release notes on GitHub${opened.ok ? ' (opened in your browser)' : `: https://github.com/EricRhysTaylor/Radial-Timeline/releases/tag/${version}`}.`);
    console.log('  2. Add wiki links and fix typos, then SAVE the draft. Do not publish it there.');
    console.log(`  3. Come back and run: npm run release   (or: npm run release -- --finish ${version})`);
    console.log('     Answering y to "Finish and PUBLISH" publishes it, then the wiki; there is no later prompt.');
    console.log(color('dim', `Logs: ${rel(LOG_DIR)}`));
}

// The checks that must pass before the tag goes public, run on a new release
// and again when a stopped one is picked up.
async function releaseChecks(version) {
    // Translation gate. release-preflight repeats it when the draft is
    // finished. A major release (x.0.0) ships only after the translation pass
    // (docs/engineering/standards/i18n.md).
    const isMajor = /^\d+\.0\.0$/.test(version);
    await step(
        isMajor ? `Translations (full coverage for ${version})` : 'Translations',
        isMajor ? 'node scripts/check-i18n-release.mjs --full-coverage' : 'node scripts/check-i18n-release.mjs',
        { summary: summaries.i18n }
    );

    // Notes gate: the version must match what changed (new features make a
    // minor release), and a minor or major release shows 1 to 5 screenshots
    // (docs/engineering/standards/release-process.md).
    await step(`Release notes for ${version}`, `node scripts/check-release-notes.mjs ${version}`, {
        summary: output => /\((\w+)\): notes pass/.exec(output)?.[1] ?? '',
    });
}

/** Whether a "Release version X" commit is in the commits since the last release. */
function bumpIsCommitted(version, lastTag) {
    let subjects = '';
    try {
        subjects = read(`git log --format=%s ${lastTag ? `${lastTag}..HEAD` : '-50'}`);
    } catch {
        try { subjects = read('git log --format=%s -50'); } catch { /* none */ }
    }
    return subjects.split('\n').some(line => line.trim() === `Release version ${version}`);
}

async function main() {
    console.log(`\n${color('bold', 'Radial Timeline release')} ${color('dim', `· logs: ${rel(LOG_DIR)}`)}`);

    try {
        const branch = read('git rev-parse --abbrev-ref HEAD').trim();
        if (branch !== 'main') {
            console.error(color('red', `Releases must be cut from 'main'. Current: '${branch}'`));
            process.exit(1);
        }
    } catch (e) { /* ignore */ }

    // Read current version
    const packageJson = JSON.parse(readFileSync("package.json", "utf8"));
    const currentVersion = packageJson.version;

    // Where the last run left this version: a draft to finish, a published
    // release to repair, or a version bump whose first phase stopped partway.
    const existingRelease = fetchReleaseInfo(currentVersion);
    const lastTag = getLastReleaseTag();
    const remoteTag = existingRelease ? null : remoteTagSha(currentVersion);
    const start = startingPoint({
        release: existingRelease,
        currentVersion,
        lastReleaseTag: lastTag,
        bumpCommitted: !existingRelease && bumpIsCommitted(currentVersion, lastTag),
        // A tag already pushed for this commit is a step done, not a conflict
        // (the draft may have failed after it).
        remoteTagOnOtherCommit: Boolean(remoteTag) && remoteTag !== read('git rev-parse HEAD').trim(),
    });

    // A flag names the version Eric approved; it never applies to another.
    if (ARGS.finish && !(start.kind === 'finish' && ARGS.finish === currentVersion)) {
        stopWith(`--finish ${ARGS.finish}: no draft release for ${ARGS.finish} is waiting on GitHub (package.json has ${currentVersion}).`);
    }
    if (ARGS.repair && !(start.kind === 'repair' && ARGS.repair === currentVersion)) {
        stopWith(`--repair ${ARGS.repair}: ${ARGS.repair} is not the published version in package.json (${currentVersion}).`);
    }

    if (start.kind === 'finish') {
        if (ARGS.version) stopWith(`A draft for ${currentVersion} is waiting. Finish it first (npm run release -- --finish ${currentVersion}), then start ${ARGS.version}.`);
        console.log(`A DRAFT release for ${currentVersion} is on GitHub: you edited its notes and are ready to finish.`);
        const choice = await ask(`Finish and PUBLISH release ${currentVersion}? This syncs the notes, builds, uploads and publishes the release, then the wiki; there is no later prompt. (y/N):`, ARGS.finish ? 'y' : undefined);
        if (!isYes(choice)) {
            stopWith(`Not finished. The draft for ${currentVersion} still waits; finish it with: npm run release -- --finish ${currentVersion}`);
        }
        await finishRelease(currentVersion);
        closeInput();
        return;
    }

    if (start.kind === 'repair') {
        console.log(`Release ${currentVersion} is already published on GitHub.`);
        const preset = ARGS.repair ? 'y' : ARGS.version ? 'n' : undefined;
        const choice = await ask(`Repair or update the assets for ${currentVersion}? This builds the commit tagged ${currentVersion} again and uploads it, then publishes the wiki as it was at ${currentVersion}. (y = repair, N = start a new release):`, preset);
        if (isYes(choice)) {
            await repairRelease(currentVersion);
            closeInput();
            return;
        }
    }

    if (start.kind === 'resume') {
        if (ARGS.version && ARGS.version !== currentVersion) {
            stopWith(`The release of ${currentVersion} stopped partway (its version bump is committed, with no release or tag on GitHub). Finish it first: npm run release -- --version ${currentVersion}`);
        }
        console.log(`The release of ${currentVersion} stopped partway: its version bump is committed, but there is no release on GitHub yet.`);
        const choice = await ask(`Pick up ${currentVersion} where it stopped (push, tag, draft)? (y/N):`, ARGS.version ? 'y' : undefined);
        if (!isYes(choice)) stopWith(`Not picked up. ${currentVersion} still waits; run the release again to continue it.`);
        // The notes go out as committed with the bump (git add . took the
        // draft along), the version Eric approved. An edit since then would
        // reach the draft unseen, so it stops here.
        const draftPath = `docs/releases/draft-for-release-${currentVersion}.md`;
        if (read(`git status --porcelain -- ${draftPath}`).trim()) {
            stopWith(`${draftPath} changed since it was committed. Commit it (and have the new notes approved) or restore it, then run the release again.`);
        }
        // Fix commits may sit on top of the bump, so check them again.
        await releaseChecks(currentVersion);
        await pushAndCreateDraft(currentVersion, releaseNotesFor(currentVersion, lastTag));
        closeInput();
        return;
    }

    // --- NEW RELEASE FLOW ---

    const newVersion = await ask(`New version number (package.json has ${currentVersion}; last release tag ${lastTag || 'none'}):`, ARGS.version);

    if (!newVersion) stopWith('No version entered.');

    if (newVersion === currentVersion) {
        stopWith(`${newVersion} is already the version in package.json, and no stopped release of it was found (no "Release version ${newVersion}" commit since ${lastTag || 'the start'}, or its tag is already on GitHub).`);
    }

    await releaseChecks(newVersion);

    // The bump commit is new, so any tag with this version is on another
    // commit. Stop before committing: after the commit, a tag conflict left a
    // bump the next run could neither resume nor redo.
    const takenTag = localTagSha(newVersion) ?? remoteTagSha(newVersion);
    if (takenTag) {
        stopWith(`Tag ${newVersion} already exists on another commit (${takenTag.slice(0, 9)}). Choose another version, or check it with: git show ${newVersion}`, 'Stopped before changing anything.');
    }

    const releaseNotesBody = releaseNotesFor(newVersion, lastTag);

    // Step 1: bump the version and commit it locally.
    await step(`Bumping version to ${newVersion}`, `npm version ${newVersion} --no-git-tag-version`);
    updateBundleWithLocalEntry(newVersion, releaseNotesBody);
    await step('Staging version bump', 'git add .');
    await step('Committing version bump', `git commit -m "Release version ${newVersion}"`);

    // Step 2: push, tag and create the draft. If this stops, running the
    // release again picks it up here (startingPoint: 'resume').
    await pushAndCreateDraft(newVersion, releaseNotesBody);

    closeInput();
}

main().catch(error => {
    console.error(color('red', `\nThe release stopped on an unexpected error: ${error?.message ?? error}`));
    console.error('Run npm run release again: it picks up where it stopped.');
    console.error(`Logs: ${rel(LOG_DIR)}`);
    process.exit(1);
});
