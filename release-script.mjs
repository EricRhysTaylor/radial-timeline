#!/usr/bin/env node

import { execSync } from "child_process";
import { readFileSync, writeFileSync, unlinkSync, existsSync } from "fs";
import readline from "readline";
import { color, createSequence, openLogDir, rel, runStep, summaries } from "./scripts/lib/step-runner.mjs";
import { isYes, parseReleaseArgs, pickDispatchedRun, runIdFromDispatchOutput, startingPoint } from "./scripts/lib/release-decisions.mjs";

let ARGS;
try {
    ARGS = parseReleaseArgs(process.argv.slice(2));
} catch (error) {
    console.error(color('red', error.message));
    process.exit(1);
}

const rl = readline.createInterface({
    input: process.stdin,
    output: process.stdout
});
// With no terminal (an agent's shell, a closed pipe) the input ends at once.
// A question asked after that would wait forever and the script would exit 0
// having done nothing, so remember it and stop loudly instead.
let inputClosed = false;
rl.on('close', () => { inputClosed = true; });

// Every step prints one line; its full output goes to this run's log folder.
// Steps that print their own compact table (a push that runs the pre-push
// gates, the preflight and verify runners) write to the terminal directly.
const LOG_DIR = openLogDir('release');
const sequence = createSequence();

function stopForMissingAnswer(prompt) {
    console.error(color('red', `\nNo answer to: ${prompt}`));
    console.error('The release needs a terminal, or the answer as a flag:');
    console.error('  npm run release -- --version 9.3.0   start that release');
    console.error('  npm run release -- --finish          publish the waiting draft');
    console.error('  npm run release -- --repair          repair the published version');
    console.error(color('red', 'Nothing changed.'));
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
    if (inputClosed) stopForMissingAnswer(prompt);
    return new Promise((resolve) => {
        const onClose = () => stopForMissingAnswer(prompt);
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

function fetchReleaseInfo(tag) {
    if (!tag) return null;
    try {
        // Only fetch minimal info to check existence and draft status
        return JSON.parse(read(`gh release view ${tag} --json name,isDraft,tagName`));
    } catch (error) {
        return null; // Release doesn't exist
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
    } catch (error) {
        // console.log('⚠️  Could not get GitHub releases, falling back to Git tags');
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
async function runReleaseWorkflowAndWait(version) {
    // The run to watch is the one this dispatch starts: on main's commit as
    // GitHub has it now, created after this moment. Not simply the newest run.
    let mainSha = null;
    try {
        mainSha = read('git ls-remote origin refs/heads/main').split(/\s+/)[0] || null;
    } catch { /* checked below */ }
    if (!mainSha) {
        console.error(color('red', 'Could not read main\'s commit on GitHub (git ls-remote origin refs/heads/main). Nothing was dispatched.'));
        process.exit(1);
    }
    const since = Date.now();
    const dispatch = await step(
        "Dispatching the release build on GitHub",
        `gh workflow run release-build.yml --ref main -f version=${version}`
    );

    // gh prints the new run's URL when GitHub returns it: that is our run.
    // Only without it, look for the run on main's commit created since now.
    let runId = runIdFromDispatchOutput(dispatch.output);
    for (let attempt = 0; attempt < 20 && !runId; attempt++) {
        execSync('sleep 3');
        try {
            const runs = JSON.parse(read('gh run list --workflow=release-build.yml --limit 20 --json databaseId,status,createdAt,headSha,event'));
            runId = pickDispatchedRun(runs, { sha: mainSha, since })?.databaseId ?? null;
        } catch { /* retry */ }
    }
    if (!runId) {
        console.error(color('red', `Could not find the run this dispatch started (main at ${mainSha.slice(0, 9)}). Check: gh run list --workflow=release-build.yml`));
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

async function performBuildAndUpload(version, isDraft = false) {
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
    try {
        await step('Staging synced release notes', 'git add src/data/releaseNotesBundle.json');
        // We only commit if there are changes
        const status = read('git status --porcelain');
        if (status.includes('src/data/releaseNotesBundle.json')) {
            await step('Committing release notes', `git commit -m "docs: sync release notes for ${version}"`);

            // Move the tag to this new commit so the tag includes the notes.
            // This is "history rewriting" but ensures the tag is "perfect".
            // The push runs the pre-push gates on this new commit.
            await step(`Moving tag ${version} to HEAD`, `git tag -f ${version}`);
            await refreshReleaseFolder(version);
            await step(`Pushing tag ${version} (runs the pre-push gates)`, `git push origin ${version} --force`, { inherit: true });
        } else {
            console.log(color('dim', 'Release notes already current; no commit needed.'));
        }
    } catch (e) {
        console.warn(color('yellow', 'Could not commit synced notes or move tag. Proceeding anyway.'));
    }

    // 3. Release preflight + verify. Both print their own one-line-per-check table.
    await step("Release preflight", "npm run --silent release:prep", { inherit: true });
    await step("Verify (build, standards, tests)", "npm run --silent verify", { inherit: true });

    // 4. Build, attest, and upload in CI. GitHub-hosted runners build the
    // assets from the pushed tag and sign a provenance attestation for each,
    // so the scorecard can verify the assets came from this repo's source.
    await runReleaseWorkflowAndWait(version);

    // 5. Publish (if it was a draft). Answering "Finish release" is the
    // decision; there is no second publish prompt. A draft left behind here
    // is the costly failure: main's manifest already names this version, so
    // every Obsidian install/update 404s until the release is public (7.3.0
    // sat that way on 2026-09-23). Any failure below exits non-zero, loudly.
    if (isDraft) {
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

function stopWith(message) {
    console.error(color('red', message));
    console.error(color('red', 'Nothing changed.'));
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

// Phase 1's public steps, in an order that can be picked up again: main is
// pushed (and its gates pass) before the tag exists, and each step is skipped
// when an earlier run already did it. Before, the tag was made first, so a
// failed push left a local tag and commit that had to be removed by hand.
async function pushAndCreateDraft(version, releaseNotesBody) {
    const head = read('git rev-parse HEAD').trim();

    await step('Fetching main from GitHub', 'git fetch origin main --quiet');
    if (gitStatusCode('git merge-base --is-ancestor HEAD origin/main') === 0) {
        console.log(color('dim', '  main on GitHub already has this commit; not pushing it again.'));
    } else {
        await refreshReleaseFolder(version);
        await step('Pushing main (runs the pre-push gates)', 'git push origin main', { inherit: true });
    }

    if (tagExists(version)) {
        const tagged = read(`git rev-list -n 1 ${version}`).trim();
        if (tagged !== head) stopWith(`Tag ${version} already exists here on another commit (${tagged.slice(0, 9)}). Check it with: git show ${version}`);
        console.log(color('dim', `  Tag ${version} already exists on this commit.`));
    } else {
        await step(`Creating tag ${version}`, `git tag ${version}`);
    }

    const remoteTag = read(`git ls-remote --tags origin refs/tags/${version}`).trim().split(/\s+/)[0] || '';
    if (remoteTag && remoteTag !== head) {
        stopWith(`Tag ${version} on GitHub points at another commit (${remoteTag.slice(0, 9)}).`);
    } else if (remoteTag) {
        console.log(color('dim', `  Tag ${version} is already on GitHub.`));
    } else {
        // Same commit the gates passed on the main push; don't run them twice.
        await step('Pushing tag', `RT_SKIP_PREPUSH_GATES=1 git push origin ${version}`);
    }

    const notesFile = '.release-notes-temp.md';
    writeFileSync(notesFile, releaseNotesBody);
    await step('Creating the draft release on GitHub', `gh release create ${version} --title "${version}" --notes-file "${notesFile}" --draft`);
    unlinkSync(notesFile);

    const opened = await step('Opening the draft in your browser', `gh release view ${version} --web`, { allowFail: true });

    console.log(`\n${color('bold', color('yellow', '▶ ACTION REQUIRED: finish the draft now'))}`);
    console.log(`  Obsidian already sees ${version} on main; installs fail until the release is published.`);
    console.log(`  1. Edit the release notes on GitHub${opened.ok ? ' (opened in your browser)' : `: https://github.com/EricRhysTaylor/Radial-Timeline/releases/tag/${version}`}.`);
    console.log('  2. Add wiki links and fix typos, then SAVE the draft. Do not publish it there.');
    console.log('  3. Come back and run: npm run release   (or: npm run release -- --finish)');
    console.log('     Answering y to "Finish and PUBLISH" publishes it, then the wiki; there is no later prompt.');
    console.log(color('dim', `Logs: ${rel(LOG_DIR)}`));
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
    // release to repair, or a version bump whose Phase 1 stopped partway.
    const existingRelease = fetchReleaseInfo(currentVersion);
    let headSubject = '';
    try { headSubject = read('git log -1 --format=%s').trim(); } catch { /* none */ }
    const start = startingPoint({ release: existingRelease, currentVersion, headSubject });

    if (ARGS.finish && start.kind !== 'finish') stopWith(`--finish: no draft release for ${currentVersion} is waiting on GitHub.`);
    if (ARGS.repair && start.kind !== 'repair') stopWith(`--repair: ${currentVersion} is not published on GitHub.`);

    if (start.kind === 'finish') {
        if (ARGS.version) stopWith(`A draft for ${currentVersion} is waiting. Finish it first (npm run release -- --finish), then start ${ARGS.version}.`);
        console.log(`A DRAFT release for ${currentVersion} is on GitHub: you edited its notes and are ready to finish.`);
        const choice = await ask(`Finish and PUBLISH release ${currentVersion}? This syncs the notes, builds, uploads and publishes the release, then the wiki; there is no later prompt. (y/N):`, ARGS.finish ? 'y' : undefined);
        if (!isYes(choice)) {
            console.log(`Nothing changed. The draft for ${currentVersion} still waits; finish it with: npm run release -- --finish`);
            rl.close();
            return;
        }
        await performBuildAndUpload(currentVersion, true);
        rl.close();
        return;
    }

    if (start.kind === 'repair') {
        console.log(`Release ${currentVersion} is already published on GitHub.`);
        const preset = ARGS.repair ? 'y' : ARGS.version ? 'n' : undefined;
        const choice = await ask(`Repair or update the assets for ${currentVersion}? This syncs the notes, builds and uploads, then publishes the wiki as it was at ${currentVersion}. (y = repair, N = start a new release):`, preset);
        if (isYes(choice)) {
            await performBuildAndUpload(currentVersion, false);
            rl.close();
            return;
        }
    }

    const lastTag = getLastReleaseTag();

    if (start.kind === 'resume') {
        if (ARGS.version && ARGS.version !== currentVersion) {
            stopWith(`The release of ${currentVersion} stopped partway (its version bump is committed, with no release on GitHub). Finish it first: npm run release -- --version ${currentVersion}`);
        }
        console.log(`The release of ${currentVersion} stopped partway: its version bump is committed, but there is no release on GitHub yet.`);
        const choice = await ask(`Pick up ${currentVersion} where it stopped (push, tag, draft)? (y/N):`, ARGS.version ? 'y' : undefined);
        if (!isYes(choice)) {
            console.log('Nothing changed.');
            rl.close();
            return;
        }
        await pushAndCreateDraft(currentVersion, releaseNotesFor(currentVersion, lastTag));
        rl.close();
        return;
    }

    // --- NEW RELEASE FLOW ---

    const newVersion = await ask(`New version number (package.json has ${currentVersion}; last release tag ${lastTag || 'none'}):`, ARGS.version);

    if (!newVersion) {
        console.log("No version entered; nothing changed.");
        rl.close();
        return;
    }

    if (newVersion === currentVersion) {
        console.log("That is the current version; nothing changed.");
        rl.close();
        return;
    }

    // Translation gate, before anything is committed, tagged or pushed. The
    // tag goes public in Step 1, so a failure here must stop the release
    // first; release-preflight repeats the same check when the draft is
    // finished. A major release (x.0.0) ships only after the translation pass
    // (docs/engineering/standards/i18n.md).
    const isMajor = /^\d+\.0\.0$/.test(newVersion);
    await step(
        isMajor ? `Translations (full coverage for ${newVersion})` : 'Translations',
        isMajor ? 'node scripts/check-i18n-release.mjs --full-coverage' : 'node scripts/check-i18n-release.mjs',
        { summary: summaries.i18n }
    );

    // Notes gate, before the tag goes public: the version must match what
    // changed (new features make a minor release), and a minor or major
    // release shows 1 to 5 screenshots (docs/engineering/standards/release-process.md).
    await step(`Release notes for ${newVersion}`, `node scripts/check-release-notes.mjs ${newVersion}`, {
        summary: output => /\((\w+)\): notes pass/.exec(output)?.[1] ?? '',
    });

    const releaseNotesBody = releaseNotesFor(newVersion, lastTag);

    // Step 1: bump the version and commit it locally.
    await step(`Bumping version to ${newVersion}`, `npm version ${newVersion} --no-git-tag-version`);
    updateBundleWithLocalEntry(newVersion, releaseNotesBody);
    await step('Staging version bump', 'git add .');
    await step('Committing version bump', `git commit -m "Release version ${newVersion}"`);

    // Step 2: push, tag and create the draft. If this stops, running the
    // release again picks it up here (startingPoint: 'resume').
    await pushAndCreateDraft(newVersion, releaseNotesBody);

    rl.close();
}

main();
