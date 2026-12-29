// Decisions the release script makes, kept apart from the git and GitHub
// calls so tests can check them (tests/release-decisions.test.ts).

const VERSION_PATTERN = /^\d+\.\d+\.\d+$/;
const FLAGS = ['--version', '--finish', '--repair'];

/**
 * Read `npm run release -- …` arguments. Each flag answers the script's
 * questions for one kind of run, and names the version Eric approved, so an
 * agent with no terminal can run it and can never act on another version:
 *   --version 9.3.0   start 9.3.0 (or pick up its stopped first phase)
 *   --finish 9.3.0    publish the waiting 9.3.0 draft
 *   --repair 9.2.0    repair the published 9.2.0
 * Agents pass them only after Eric's yes to that version and its notes.
 */
export function parseReleaseArgs(argv) {
    const args = { version: undefined, finish: undefined, repair: undefined };
    for (let i = 0; i < argv.length; i++) {
        const raw = argv[i];
        const eq = raw.indexOf('=');
        const name = eq === -1 ? raw : raw.slice(0, eq);
        if (!FLAGS.includes(name)) throw new Error(`Unknown argument "${raw}". Use --version, --finish or --repair, each with a version such as 9.3.0.`);
        const value = eq === -1 ? argv[++i] : raw.slice(eq + 1);
        if (!value || value.startsWith('--')) throw new Error(`${name} needs the version, for example ${name} 9.3.0.`);
        if (!VERSION_PATTERN.test(value)) throw new Error(`${name} must name a version like 9.3.0, not "${value}".`);
        const key = name.slice(2);
        if (args[key] !== undefined) throw new Error(`${name} is given twice.`);
        args[key] = value;
    }
    const given = FLAGS.filter(flag => args[flag.slice(2)] !== undefined);
    if (given.length > 1) throw new Error(`Use one of ${given.join(', ')}, not several.`);
    return args;
}

export function compareSemver(a, b) {
    const pa = String(a).split('.').map(Number);
    const pb = String(b).split('.').map(Number);
    for (let i = 0; i < 3; i++) {
        if ((pa[i] ?? 0) !== (pb[i] ?? 0)) return (pa[i] ?? 0) - (pb[i] ?? 0);
    }
    return 0;
}

/**
 * What to do first, from what GitHub and git say about the version in
 * package.json. Returns one of:
 *   { kind: 'finish' }   a draft waits for that version
 *   { kind: 'repair' }   that version is published (declining starts a new release)
 *   { kind: 'resume' }   its version bump is committed, but no release reached
 *                        GitHub and no tag for it names another commit there:
 *                        the first phase stopped partway (fix commits on top
 *                        of the bump are fine; so is its tag already pushed)
 *   { kind: 'new' }      start a new release
 */
export function startingPoint({ release, currentVersion, lastReleaseTag, bumpCommitted, remoteTagOnOtherCommit }) {
    if (release?.isDraft) return { kind: 'finish' };
    if (release) return { kind: 'repair' };
    const newer = !lastReleaseTag || compareSemver(currentVersion, lastReleaseTag) > 0;
    if (newer && bumpCommitted && !remoteTagOnOtherCommit) return { kind: 'resume' };
    return { kind: 'new' };
}

/**
 * Why a published version can't be repaired from this checkout, or null when
 * it can. A repair replaces the files authors download, so what gets checked
 * and built must be the commit the version's tag names, here and on GitHub.
 * On a later main it would publish unreleased code under the old version.
 */
export function repairRefusal({ version, head, localTag, remoteTag, manifestVersion }) {
    const short = sha => String(sha).slice(0, 9);
    if (!remoteTag) return `Tag ${version} is not on GitHub.`;
    if (localTag && localTag !== remoteTag) {
        return `Tag ${version} names ${short(localTag)} here and ${short(remoteTag)} on GitHub.`;
    }
    if (!localTag) return `Tag ${version} is not in this checkout. Fetch it: git fetch origin tag ${version}`;
    if (head !== remoteTag) {
        return `This checkout is at ${short(head)}, not at the commit tag ${version} names (${short(remoteTag)}). A repair would publish other code as ${version}.`;
    }
    if (manifestVersion !== version) return `The manifest at tag ${version} says ${manifestVersion}.`;
    return null;
}

/** Only "y" (any case, trimmed) is yes. Everything else, blank included, is no. */
export function isYes(answer) {
    return typeof answer === 'string' && answer.trim().toLowerCase() === 'y';
}

/**
 * The commit a tag names, from `git ls-remote --tags origin refs/tags/X
 * refs/tags/X^{}` output. An annotated tag lists the tag object and, on a
 * `^{}` line, the commit; the commit is what counts.
 */
export function remoteTagCommit(lsRemoteOutput, tag) {
    let direct = null;
    for (const line of String(lsRemoteOutput ?? '').split('\n')) {
        const [sha, ref] = line.trim().split(/\s+/);
        if (!sha || !ref) continue;
        if (ref === `refs/tags/${tag}^{}`) return sha;
        if (ref === `refs/tags/${tag}`) direct = sha;
    }
    return direct;
}

/** The tag's own ID in the same output: what the tag holds on GitHub now, which `--force-with-lease` compares. */
export function remoteTagObject(lsRemoteOutput, tag) {
    const line = String(lsRemoteOutput ?? '').split('\n').map(text => text.trim().split(/\s+/)).find(([, ref]) => ref === `refs/tags/${tag}`);
    return line ? line[0] : null;
}

/**
 * The run ID in `gh workflow run`'s output. gh 2.x prints the new run's URL
 * when GitHub returns it; that names our run exactly, with no guessing.
 */
export function runIdFromDispatchOutput(output) {
    const match = /\/actions\/runs\/(\d+)/.exec(String(output ?? ''));
    return match ? Number(match[1]) : null;
}

/**
 * The run that our `gh workflow run` started, when its output gave no URL:
 * the workflow_dispatch run whose title carries the nonce we dispatched with
 * (release-build.yml's run-name). Never "the newest run": another run on the
 * same commit, started by hand or by another agent, could stand in for ours
 * and publish before our assets are uploaded. More than one match is
 * ambiguous and returns none, with the matches, so the script stops.
 */
export function pickDispatchedRun(runs, { nonce }) {
    if (!Array.isArray(runs) || !nonce || nonce.length < 12) return { run: null, ambiguous: [] };
    const candidates = runs.filter(run =>
        run
        && run.event === 'workflow_dispatch'
        && String(run.displayTitle ?? '').split(/\s+/).includes(nonce)
    );
    if (candidates.length > 1) return { run: null, ambiguous: candidates };
    return { run: candidates[0] ?? null, ambiguous: [] };
}
