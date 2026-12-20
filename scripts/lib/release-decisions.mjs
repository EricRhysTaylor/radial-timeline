// Decisions the release script makes, kept apart from the git and GitHub
// calls so tests can check them (tests/release-decisions.test.ts).

const FLAGS = {
    '--version': 'value',
    '--finish': 'boolean',
    '--repair': 'boolean',
};

/**
 * Read `npm run release -- …` arguments. Each flag answers one question the
 * script would otherwise ask, so an agent with no terminal can run it:
 *   --version 9.3.0   the new version (and "no" to repairing the current one)
 *   --finish          "yes" to publishing the waiting draft
 *   --repair          "yes" to repairing the published current version
 */
export function parseReleaseArgs(argv) {
    const args = { version: undefined, finish: false, repair: false };
    for (let i = 0; i < argv.length; i++) {
        const raw = argv[i];
        const [name, inline] = raw.includes('=') ? [raw.slice(0, raw.indexOf('=')), raw.slice(raw.indexOf('=') + 1)] : [raw, undefined];
        const kind = FLAGS[name];
        if (!kind) throw new Error(`Unknown argument "${raw}". Use --version <x.y.z>, --finish or --repair.`);
        if (kind === 'boolean') {
            if (inline !== undefined) throw new Error(`${name} takes no value.`);
            args[name.slice(2)] = true;
            continue;
        }
        const value = inline ?? argv[++i];
        if (!value || value.startsWith('--')) throw new Error(`${name} needs a value, for example ${name} 9.3.0.`);
        if (!/^\d+\.\d+\.\d+$/.test(value)) throw new Error(`${name} must look like 9.3.0, not "${value}".`);
        args.version = value;
    }
    if (args.finish && args.repair) throw new Error('Use --finish or --repair, not both.');
    if (args.version && (args.finish || args.repair)) throw new Error('--version starts a new release; it cannot be combined with --finish or --repair.');
    return args;
}

/**
 * What to do first, from what GitHub and git say about the version in
 * package.json. Returns one of:
 *   { kind: 'finish' }      a draft waits for that version
 *   { kind: 'repair' }      that version is published (declining starts a new release)
 *   { kind: 'resume' }      a version bump was committed but Phase 1 stopped before the draft
 *   { kind: 'new' }         start a new release
 */
export function startingPoint({ release, currentVersion, headSubject }) {
    if (release?.isDraft) return { kind: 'finish' };
    if (release) return { kind: 'repair' };
    if (headSubject === `Release version ${currentVersion}`) return { kind: 'resume' };
    return { kind: 'new' };
}

/** Only "y" (any case, trimmed) is yes. Everything else, blank included, is no. */
export function isYes(answer) {
    return typeof answer === 'string' && answer.trim().toLowerCase() === 'y';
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
 * The run that our `gh workflow run` started, when its output gave no URL. Picks a workflow_dispatch run on
 * the commit we dispatched from, created after the dispatch (allowing for clock
 * difference with GitHub). Never "the newest run": another dispatch, or an old
 * run still going, must not be watched in its place.
 */
export function pickDispatchedRun(runs, { sha, since, skewMs = 60_000 }) {
    if (!Array.isArray(runs) || !sha) return null;
    const matches = runs.filter(run =>
        run
        && run.event === 'workflow_dispatch'
        && run.headSha === sha
        && Number.isFinite(Date.parse(run.createdAt))
        && Date.parse(run.createdAt) >= since - skewMs
    );
    if (matches.length === 0) return null;
    matches.sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
    return matches[0];
}
