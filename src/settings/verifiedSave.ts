/**
 * The three genuinely different states of the plugin's data.json, kept apart
 * so "the file is damaged" can never be mistaken for "the file is not there".
 */
export type PersistedSettingsRead =
    | { kind: 'absent' }
    | { kind: 'loaded'; data: Record<string, unknown> }
    | { kind: 'unreadable'; error: unknown };

/** What the text of a data.json holds. An empty file carries no settings to lose, so it counts as absent. */
export function parseSettingsText(raw: string): PersistedSettingsRead {
    if (raw.trim().length === 0) return { kind: 'absent' };
    let parsed: unknown;
    try {
        parsed = JSON.parse(raw);
    } catch (error) {
        return { kind: 'unreadable', error };
    }
    if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
        return { kind: 'unreadable', error: new Error('data.json does not contain a JSON object.') };
    }
    return { kind: 'loaded', data: parsed as Record<string, unknown> }; // SAFE: checked to be a plain object above
}

/** How often a data.json that is empty or cut short is looked at again before it counts as damaged. */
const HALF_WRITTEN_TRIES = 3;

/** What writeOverKnownSettings needs of data.json and of the caller. */
export interface SettingsFileAccess {
    /** The vault adapter's own `process`, on data.json. */
    process: (change: (current: string) => string) => Promise<string>;
    /** The file holds what this computer last wrote or loaded. */
    isKnown: (data: Record<string, unknown>) => boolean;
    wait: () => Promise<void>;
}

/** data.json stays damaged. It can hold the only copy of another computer's change, so a save leaves it as it is. */
export class DamagedSettingsError extends Error {
    constructor(readonly reason: unknown) {
        super('data.json is damaged.');
    }
}

/**
 * Write `text` over data.json only while the file still holds what this
 * computer last wrote or loaded. Returns null once written, or the settings
 * found instead, with the file left as it was. `isNew` is a file the caller
 * just made, so an empty one is not waited on. Throws DamagedSettingsError
 * when the file stays damaged.
 *
 * Obsidian's `process` reads, decides and writes as one step in the same queue
 * Sync writes through, so a file Sync brings is seen here or lands after this
 * write, never in between. It rejects when the write fails.
 */
export async function writeOverKnownSettings(
    text: string,
    { process, isKnown, wait }: SettingsFileAccess,
    isNew = false,
): Promise<Record<string, unknown> | null> {
    for (let tries = 0; ; tries++) {
        const seen: { other: Record<string, unknown> | null; unfinished: unknown } = { other: null, unfinished: null };
        await process(current => {
            const file = parseSettingsText(current);
            if (file.kind === 'loaded') {
                if (isKnown(file.data)) return text;
                seen.other = file.data;
                return current;
            }
            // An empty file has nothing to lose.
            if (file.kind === 'absent' && (isNew || tries >= HALF_WRITTEN_TRIES)) return text;
            seen.unfinished = file.kind === 'unreadable' ? file.error : new Error('data.json is empty.');
            return current;
        });
        if (seen.unfinished === null) return seen.other;
        // Another program may be part way through writing it.
        if (tries >= HALF_WRITTEN_TRIES) throw new DamagedSettingsError(seen.unfinished);
        await wait();
    }
}
