import { t } from '../i18n';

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

/** Obsidian's saveData resolves even when its internal writeJson catches an I/O error. */
export async function saveSettingsVerified(
    data: unknown,
    write: (data: unknown) => Promise<void>,
    read: () => Promise<string>,
): Promise<void> {
    const expected = JSON.stringify(data, null, 2);
    await write(data);
    if (await read() !== expected) throw new Error(t('ui.main.settingsWriteNotConfirmed'));
}

/** How often a data.json that is empty or cut short is looked at again before it counts as damaged. */
const HALF_WRITTEN_TRIES = 3;

/**
 * Write `text` over data.json only while the file still holds what this
 * computer last wrote or loaded (`isKnown`). Returns null once written, or the
 * settings found instead, with the file left as it was.
 *
 * `process` is the vault adapter's own: Obsidian reads, decides and writes as
 * one step in the same queue Sync writes through, so a file Sync brings is
 * seen here or lands after this write, never in between. It rejects when the
 * write fails.
 */
export async function writeOverKnownSettings(
    text: string,
    process: (change: (current: string) => string) => Promise<string>,
    isKnown: (data: Record<string, unknown>) => boolean,
    wait: () => Promise<void>,
): Promise<Record<string, unknown> | null> {
    for (let tries = 0; ; tries++) {
        const seen: { other: Record<string, unknown> | null; halfWritten: boolean } = { other: null, halfWritten: false };
        await process(current => {
            const file = parseSettingsText(current);
            if (file.kind === 'loaded') {
                if (isKnown(file.data)) return text;
                seen.other = file.data;
                return current;
            }
            // Another program may be part way through writing it.
            seen.halfWritten = tries < HALF_WRITTEN_TRIES;
            return seen.halfWritten ? current : text;
        });
        if (!seen.halfWritten) return seen.other;
        await wait();
    }
}
