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

/** How often a data.json that is empty or cut short is looked at again before the save writes over it. */
const HALF_WRITTEN_TRIES = 8;

/** What writeOverKnownSettings needs of data.json and of the caller. */
export interface SettingsFileAccess {
    /** The vault adapter's own `process`, on data.json. */
    process: (change: (current: string) => string) => Promise<string>;
    /** The file holds what this computer last wrote or loaded. */
    isKnown: (data: Record<string, unknown>) => boolean;
    wait: () => Promise<void>;
}

/**
 * Write over data.json only while the file still holds what this computer
 * last wrote or loaded. `textOver` gives the text, from the settings it goes
 * over: null for a damaged or new file. Returns null once written, or the settings
 * found instead, with the file left as it was. `isNew` is a file the caller
 * just made, so an empty one is not waited on.
 *
 * A file that stays empty or cut short is written over: memory holds this
 * computer's settings whole. A change of another computer's that was in it is
 * not lost, since that computer finds its save missing from this file
 * (settingsFileHistory.ts) and writes it again.
 *
 * Obsidian's `process` reads, decides and writes as one step in the same queue
 * Sync writes through, so a file Sync brings is seen here or lands after this
 * write, never in between. It rejects when the write fails.
 */
export async function writeOverKnownSettings(
    textOver: (data: Record<string, unknown> | null) => string,
    { process, isKnown, wait }: SettingsFileAccess,
    isNew = false,
): Promise<Record<string, unknown> | null> {
    for (let tries = 0; ; tries++) {
        const seen: { other: Record<string, unknown> | null; unfinished: boolean } = { other: null, unfinished: false };
        await process(current => {
            const file = parseSettingsText(current);
            if (file.kind === 'loaded') {
                if (isKnown(file.data)) return textOver(file.data);
                seen.other = file.data;
                return current;
            }
            if (tries >= HALF_WRITTEN_TRIES || (isNew && file.kind === 'absent')) return textOver(null);
            seen.unfinished = true;
            return current;
        });
        if (!seen.unfinished) return seen.other;
        // Another program may be part way through writing it.
        await wait();
    }
}
