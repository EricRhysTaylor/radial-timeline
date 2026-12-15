/**
 * Tells a raw provider API key apart from an Obsidian secret name.
 *
 * Secret names live in `data.json`, so a key pasted into the name box must be
 * stopped before it is written to disk. Names are short words joined by
 * hyphens (`rt.anthropic.api-key`, `sk-anthropic-personal`). Keys are long and
 * random after a known prefix, and their random part may itself contain `-`
 * or `_` (Google keys often do), so a key is recognised by any one of:
 * Google's exact shape, a long random run, or sheer length.
 *
 * Kept apart from `credentials.ts` so settings validation can use it without
 * depending on the credential store.
 */

/** Google: `AIza` and 35 URL-safe characters, separators included. */
const GOOGLE_KEY = /^AIza[0-9A-Za-z_-]{35}$/;
const BEARER_TOKEN = /^Bearer\s+\S{16,}$/i;
const KEY_PREFIX = /^(?:sk|gsk|xai|hf|pplx)[-_]|^AIza/i;
/** A random part: 20+ letters and digits in a row, at least one digit. */
const RANDOM_RUN = /[A-Za-z0-9]{20,}/g;
/** No secret name runs this long after a key prefix; every such key does. */
const KEY_BODY_MIN_LENGTH = 40;

export function looksLikeRawApiKey(candidate: string): boolean {
    const trimmed = candidate.trim();
    if (!trimmed) return false;
    if (GOOGLE_KEY.test(trimmed) || BEARER_TOKEN.test(trimmed)) return true;
    const prefix = KEY_PREFIX.exec(trimmed);
    if (!prefix) return false;
    const body = trimmed.slice(prefix[0].length);
    if (body.length >= KEY_BODY_MIN_LENGTH) return true;
    const runs = body.match(RANDOM_RUN) ?? [];
    return runs.some(run => /\d/.test(run));
}
