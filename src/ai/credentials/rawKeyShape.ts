/**
 * Tells a raw provider API key apart from an Obsidian secret name.
 *
 * Secret names live in `data.json`, so a key pasted into the name box must be
 * stopped before it is written to disk. Names are words joined by hyphens
 * (`rt.anthropic.api-key`, `sk-anthropic-personal`); real keys carry a long
 * random run of letters and digits after a known prefix. Both are required, so
 * an author's own name is never mistaken for a key.
 *
 * Kept apart from `credentials.ts` so settings validation can use it without
 * depending on the credential store.
 */

const KEY_PREFIX = /^(?:sk|gsk|xai|hf|pplx)[-_]|^AIza|^Bearer\s+/i;
/** A real key's random part: 20+ letters and digits in a row, at least one digit. */
const RANDOM_RUN = /[A-Za-z0-9]{20,}/g;

export function looksLikeRawApiKey(candidate: string): boolean {
    const trimmed = candidate.trim();
    if (!trimmed || !KEY_PREFIX.test(trimmed)) return false;
    const runs = trimmed.match(RANDOM_RUN) ?? [];
    return runs.some(run => /\d/.test(run));
}
