// Reviewed Tidewater Ledger runs, 19–20 December 2026. Keep these observations
// independent of feature certification and routing. See the fixture README.
// A missing check was never run. An unfinished answer has no finding count.
interface Check<T extends number> {
    found: T | null;
    cost: number;
}

export const inquiryResults: readonly {
    model: string;
    threads: Check<0 | 1 | 2> | null;
    continuity: Check<0 | 1> | null;
}[] = [
    { model: 'claude-opus-5-5', threads: { found: 2, cost: 0.320436 }, continuity: { found: 1, cost: 0.407564 } },
    { model: 'gemini-4-carbon', threads: { found: null, cost: 0.714248 }, continuity: null },
    { model: 'gemini-4-hydrogen', threads: { found: 2, cost: 0.0927555 }, continuity: { found: 1, cost: 0.194442 } },
    { model: 'gpt-6.2-sol', threads: { found: 2, cost: 0.0790965 }, continuity: { found: 1, cost: 0.0989165 } }
];
