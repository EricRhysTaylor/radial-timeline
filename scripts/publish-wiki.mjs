/*
 * Mirror wiki/ over the public wiki, then redeploy docs.radialtimeline.com, which is built from it.
 *
 *   npm run publish-wiki                      publish wiki/ as committed at HEAD
 *   node scripts/publish-wiki.mjs --ref 8.11.0   publish wiki/ as committed at that tag or commit (the release does this)
 *   … --dry-run                               list what would change; push nothing, redeploy nothing
 *
 * Only committed files are published, never the folder on disk (2026-12-10). The folder copy published
 * a file that git was told to keep out of the public repo: a screenshot of Eric's own vault, excluded
 * in .git/info/exclude on 2026-10-30, reached the public wiki on 2026-11-07. A wiki file that is
 * changed, new or ignored on disk is named and left out: commit it to publish it.
 *
 * Exit codes, which release-script.mjs reads: 0 done; 1 the wiki was not published;
 * 2 the wiki is published but the docs site's redeploy did not start.
 */
import { execFileSync, execSync } from 'child_process';
import fs from 'fs';
import os from 'os';
import path from 'path';

const WIKI_REPO = 'git@github.com:EricRhysTaylor/radial-timeline.wiki.git';
const TEMP_DIR = '.wiki_temp_publish';
// docs.radialtimeline.com is built from the published wiki by this repo's workflow.
const DOCS_REPO = 'EricRhysTaylor/radial-timeline-docs';
const DOCS_WORKFLOW = 'deploy.yml';
const REDEPLOY_COMMAND = `gh workflow run ${DOCS_WORKFLOW} -R ${DOCS_REPO}`;

const args = process.argv.slice(2);
const DRY_RUN = args.includes('--dry-run');
const refAt = args.indexOf('--ref');
// A release names its tag; it also redeploys the docs site when no page changed (step 6).
const RELEASE = refAt >= 0;
const REF = RELEASE ? args[refAt + 1] ?? '' : 'HEAD'; // SAFE: "--ref" as the last word has no value; the check below then stops the run
if (!/^[\w.][\w./-]*$/.test(REF)) {
    console.error('Usage: node scripts/publish-wiki.mjs [--ref <tag or commit>] [--dry-run]');
    process.exit(1);
}

let exportDir = null;

function cleanup() {
    fs.rmSync(TEMP_DIR, { recursive: true, force: true });
    if (exportDir) fs.rmSync(exportDir, { recursive: true, force: true });
}

function fail(message) {
    console.error(message);
    cleanup();
    process.exit(1);
}

function run(command, cwd) {
    console.log(`> ${command}`);
    try {
        execSync(command, { stdio: 'inherit', cwd });
    } catch (e) {
        fail(`Command failed: ${command}`);
    }
}

/**
 * The folder to publish: wiki/ as committed at REF, exported to a temp folder. Never wiki/ on disk,
 * which can hold files git ignores, and which another session may be editing while a release runs
 * (many minutes pass between a release's clean-tree check and this step).
 */
function sourceDir() {
    if (!RELEASE) {
        // Say what on disk is not going out, so an uncommitted page is never a silent gap.
        const pending = execFileSync('git', ['status', '--porcelain', '--ignored', '--', 'wiki'], { encoding: 'utf8' })
            .split('\n').filter(Boolean).map(line => line.slice(3).trim());
        if (pending.length > 0) console.log(`Not published, because not committed: ${pending.join(', ')}`);
    }
    exportDir = fs.mkdtempSync(path.join(os.tmpdir(), 'rt-wiki-'));
    const tar = path.join(exportDir, 'wiki.tar');
    try {
        execFileSync('git', ['archive', '--format=tar', '-o', tar, REF, 'wiki'], { stdio: ['ignore', 'ignore', 'inherit'] });
        execFileSync('tar', ['-xf', tar, '-C', exportDir]);
    } catch {
        fail(`Could not read wiki/ at ${REF}.`);
    }
    return path.join(exportDir, 'wiki');
}

// Start a redeploy of the docs site so it picks up the pages just pushed, and the new release's
// version label. A missing or logged-out gh, or a refused dispatch, is reported by the caller.
function redeployDocs() {
    try {
        execSync(REDEPLOY_COMMAND, { stdio: 'pipe' });
        console.log(`📚 Docs site redeploy started: https://github.com/${DOCS_REPO}/actions`);
        return true;
    } catch {
        return false;
    }
}

function publish() {
    console.log(`🚀 Starting Wiki Publish (wiki/ at ${REF})${DRY_RUN ? ' — dry run' : ''}...`);

    // 1. Clean up previous temp dir
    if (fs.existsSync(TEMP_DIR)) {
        console.log('Cleaning up previous temp directory...');
        fs.rmSync(TEMP_DIR, { recursive: true, force: true });
    }

    const source = sourceDir();

    // 2. Clone the Wiki repo
    console.log(`Cloning ${WIKI_REPO}...`);
    run(`git clone ${WIKI_REPO} ${TEMP_DIR}`);

    // 3. Copy files from the source to temp dir. rsync rather than cp -R so Finder
    // droppings stay out: .DS_Store is gitignored in this repo, so it is
    // invisible here but would be published to the public wiki, which has no
    // such ignore (one reached the live wiki on 2026-08-10 this way).
    // --delete makes wiki/ the source of truth, so a file deleted here is
    // deleted on the public wiki too. Without it, images removed locally lived
    // on forever (8 such orphans had accumulated by 2026-08-13); the .md pruning
    // in 3b only ever covered top-level pages, never images.
    // .git is excluded so --delete cannot wipe the clone's own metadata, and
    // rsync protects excluded paths from deletion unless --delete-excluded.
    console.log(`Copying files from ${source} to ${TEMP_DIR}...`);
    try {
        execFileSync('rsync', ['-a', '--delete', '--exclude=.git', '--exclude=.DS_Store', `${source}/`, `${TEMP_DIR}/`], { stdio: 'inherit' });
    } catch {
        fail('Could not copy the wiki pages.');
    }

    // 3a. Sweep any .DS_Store the wiki repo already carries, so publishing also
    // retires ones committed before the exclusion above existed.
    const sweepDsStore = (dir) => {
        for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
            if (entry.name === '.git') continue;
            const full = path.join(dir, entry.name);
            if (entry.isDirectory()) sweepDsStore(full);
            else if (entry.name === '.DS_Store') {
                console.log(`Removing ${path.relative(TEMP_DIR, full)} from the wiki.`);
                fs.rmSync(full);
            }
        }
    };
    sweepDsStore(TEMP_DIR);

    // 3b. Prune pages that no longer exist in wiki/. cp never deletes, so
    // renamed or retired pages otherwise stay live on the public wiki forever
    // (36 such orphans had accumulated by 2026-07, including a stale License.md
    // that still marked the trademark TM after it registered as R).
    const orphans = fs.readdirSync(TEMP_DIR)
        .filter(f => f.endsWith('.md'))
        .filter(f => !fs.existsSync(path.join(source, f)));
    if (orphans.length > 0) {
        console.log(`Pruning ${orphans.length} orphaned page(s): ${orphans.join(', ')}`);
        for (const f of orphans) {
            fs.rmSync(path.join(TEMP_DIR, f));
        }
    }

    // 4. Commit and Push
    const cwd = path.resolve(TEMP_DIR);
    let status = '';
    try {
        status = execSync('git status --porcelain', { cwd, encoding: 'utf8' });
    } catch {
        fail('Could not read what changed in the wiki.');
    }
    const changedFiles = status.split('\n').filter(Boolean).map(l => l.slice(3).trim());

    if (DRY_RUN) {
        console.log(changedFiles.length === 0
            ? '✅ Dry run: no changes to publish.'
            : `Dry run: ${changedFiles.length} files would change — ${changedFiles.join(', ')}`);
        cleanup();
        return;
    }

    if (changedFiles.length === 0) {
        console.log('✅ No changes to publish.');
    } else {
        console.log('Committing and pushing changes...');
        // Build a descriptive commit message from the changed files
        const pad = (n) => String(n).padStart(2, '0');
        const now = new Date();
        const ts = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())} ${pad(now.getHours())}:${pad(now.getMinutes())}`;
        const summary = changedFiles.slice(0, 6).map(f => f.replace(/\.md$/, '')).join(', ');
        const extra = changedFiles.length > 6 ? ` (+${changedFiles.length - 6} more)` : '';
        const commitMsg = `[wiki] ${ts} — ${changedFiles.length} pages — ${summary}${extra}`;

        run('git add .', cwd);
        run(`git commit -m ${JSON.stringify(commitMsg)}`, cwd);
        run('git push', cwd);
        console.log('✅ Wiki published successfully!');
    }

    // 5. Cleanup
    console.log('Cleaning up...');
    cleanup();

    // 6. Redeploy the docs site when pages changed. A release (--ref) redeploys it either way:
    // the site also shows the latest release's version and model list.
    if (changedFiles.length > 0 || RELEASE) {
        if (!redeployDocs()) {
            console.error(`⚠️  The wiki is published, but the docs site redeploy did not start. Run it by hand: ${REDEPLOY_COMMAND}`);
            process.exit(2);
        }
    }
    console.log('Done.');
}

publish();
