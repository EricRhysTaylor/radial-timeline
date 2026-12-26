// Reviewed samples only. These figures never affect routing or certification.
// Dates are the recorded test days (Pacific time), not the release date.
// See tests/fixtures/model-onboarding/README.md for the comparison protocol.
export interface ModelRun {
    model: string;
    tested: string;
    result: number | null; // null means the answer was unfinished
    cost: number;
}

function run(model: string, tested: string, result: number | null, cost: number): ModelRun {
    return { model, tested, result, cost };
}

const haiku = 'claude-haiku-5-5';
const luna = 'gpt-6-luna';
const hydrogen = 'gemini-4-hydrogen';
const opus = 'claude-opus-5-5';
const sol = 'gpt-6.2-sol';
const astra = 'gpt-6.2-astra';
const carbon = 'gemini-4-carbon';

export const modelChecks = {
    summaries: {
        total: 4, runs: [
            run(haiku, '2026-12-19', 4, 0.0014337),
            run(luna, '2026-12-19', 4, 0.0036435),
            run(hydrogen, '2026-12-19', 3, 0.1304115)
        ]
    },
    links: {
        total: 53, runs: [
            run(luna, '2026-12-17', 47, 0.0075518),
            run(haiku, '2026-12-17', 38, 0.0074835)
        ]
    },
    runtime: {
        total: 3, runs: [
            run(luna, '2026-12-19', 3, 0.0005745),
            run(haiku, '2026-12-19', 3, 0.0011642),
            run(hydrogen, '2026-12-19', 3, 0.017886)
        ]
    },
    dates: {
        total: 3, runs: [
            run(luna, '2026-12-19', 3, 0.0007382),
            run(haiku, '2026-12-19', 3, 0.0015654),
            run(hydrogen, '2026-12-19', 3, 0.029622)
        ]
    },
    inquiry: {
        total: 2, runs: [
            run(sol, '2026-12-19', 2, 0.0790965),
            run(hydrogen, '2026-12-20', 2, 0.0927555),
            run(opus, '2026-12-19', 2, 0.320436),
            run(astra, '2026-12-11', 2, 0.0902212),
            run(carbon, '2026-12-19', null, 0.714248)
        ]
    },
    continuity: {
        total: 1, runs: [
            run(sol, '2026-12-20', 1, 0.0989165),
            run(hydrogen, '2026-12-20', 1, 0.194442),
            run(opus, '2026-12-20', 1, 0.407564)
        ]
    },
    pulse: {
        total: 2, runs: [
            run(opus, '2026-12-19', 2, 0.054352),
            run(sol, '2026-12-19', 1, 0.017056),
            run(astra, '2026-12-11', 1, 0.072096),
            run(carbon, '2026-12-19', 1, 0.138084)
        ]
    },
    gossamer: {
        total: 15, runs: [
            run(sol, '2026-12-19', 15, 0.0446665),
            run(astra, '2026-12-11', 15, 0.0530772),
            run('claude-sonnet-5-6', '2026-12-21', 15, 0.0951),
            run('claude-opus-5-6', '2026-12-21', 15, 0.1774),
            run(opus, '2026-12-19', 15, 0.193248),
            run(carbon, '2026-12-19', 15, 0.261228)
        ]
    }
};

// December 21 promotion reports, docs/audits/feature-certification/claude-{opus,sonnet}-5-6.md.
// These historical labels must never follow picker migrations (Sonnet 5.5 retired).
// Cost and elapsed time cover one seven-case suite, NOT all three Inquiry trials.
export const claudeComparison = [
    { label: 'Opus 5.6', faults: [3, 3, 3], seconds: 95, cost: 0.66 },
    { label: 'Opus 5.5', faults: [3, 3, 3], seconds: 133, cost: 0.69 },
    { label: 'Sonnet 5.6', faults: [3, 3, 3], seconds: 122, cost: 0.40 },
    { label: 'Sonnet 5.5', faults: [3, 2, 2], seconds: 66, cost: 0.29 }
] as const;

export const checkGroups = {
    basic: ['summaries', 'links', 'runtime', 'dates'],
    advanced: ['inquiry', 'claude', 'pulse', 'gossamer']
} as const;
export type CheckGroup = keyof typeof checkGroups;
export type CheckTask = typeof checkGroups[CheckGroup][number];
