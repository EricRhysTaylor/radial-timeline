import { vi } from 'vitest';

/** One computer's vault folders and its shared list of them, for src/communityShare/vaultFolders.ts. */
export function computerWithFolders(...paths: string[]) {
    const onDisk = new Set(paths);
    const storage = new Map<string, string>();
    const real = globalThis.window as unknown;
    vi.stubGlobal('window', {
        ...(typeof real === 'object' ? real : {}),
        localStorage: { getItem: (key: string) => storage.get(key) ?? null, setItem: (key: string, value: string) => { storage.set(key, value); } },
        require: () => ({ realpathSync: (path: string) => { if (!onDisk.has(path)) throw new Error('ENOENT'); return path; } })
    });
    const key = 'radial-timeline.community.vault-folders';
    return {
        remember: (id: string, folder: string) => { storage.set(key, JSON.stringify({ version: 1, folders: { [id]: folder } })); },
        list: () => JSON.parse(storage.get(key) ?? '{}') as unknown,
        write: (text: string) => { storage.set(key, text); },
        move: (from: string, to: string) => { onDisk.delete(from); onDisk.add(to); },
        restore: () => { vi.unstubAllGlobals(); }
    };
}

/** The vault is open from this folder. */
export function openFrom(plugin: unknown, folder: string): void {
    const { app } = plugin as { app: { vault?: Record<string, unknown> } };
    app.vault = { ...app.vault, adapter: { getBasePath: () => folder } };
}
