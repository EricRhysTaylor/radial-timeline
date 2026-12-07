import { requestJson } from '../../utils/requestUrlJson';
import { assertAiNetworkAllowed } from '../runtime/aiNetworkGate';

/**
 * A data file the plugin bundles and refreshes from the repo's `main` branch:
 * pricing.json and local-models.json. The bundled copy is the floor; a fresh
 * download replaces it, and the last download is cached for a day so the
 * plugin doesn't fetch on every start. A failed download says so in `warning`.
 */
export interface RemoteDataFileCache<T> {
    fetchedAt: string;
    table: T;
}

export interface RemoteDataFileOptions<T> {
    enabled: boolean;
    url: string;
    /** What the file holds, for warnings: "pricing", "local model list". */
    label: string;
    /** Returns null when the download holds nothing usable. */
    parse: (payload: unknown) => T | null;
    ttlMs?: number;
    fetchImpl?: (url: string) => Promise<{ ok: boolean; status: number; json: () => Promise<unknown> }>;
    readCache: () => Promise<string | null>;
    writeCache: (content: string) => Promise<void>;
}

export interface RemoteDataFileResult<T> {
    source: 'remote' | 'cache' | 'builtin';
    table: T | null;
    fetchedAt?: string;
    warning?: string;
}

const DEFAULT_TTL_MS = 24 * 60 * 60 * 1000;

function parseCache<T>(raw: string | null): RemoteDataFileCache<T> | null {
    if (!raw) return null;
    try {
        const parsed = JSON.parse(raw) as RemoteDataFileCache<T>;
        if (!parsed || typeof parsed !== 'object') return null;
        if (typeof parsed.fetchedAt !== 'string') return null;
        if (!parsed.table || typeof parsed.table !== 'object') return null;
        return parsed;
    } catch {
        return null; // SAFE: corrupt/legacy cache JSON just means "no usable cache"; caller falls through to a fresh remote fetch, with the bundled file as the floor
    }
}

function isCacheFresh(cache: RemoteDataFileCache<unknown>, ttlMs: number): boolean {
    if (ttlMs <= 0) return false;
    const ts = Date.parse(cache.fetchedAt);
    if (!Number.isFinite(ts)) return false;
    return (Date.now() - ts) < ttlMs;
}

async function defaultFetch(url: string): Promise<{ ok: boolean; status: number; json: () => Promise<unknown> }> {
    assertAiNetworkAllowed();
    return requestJson(url);
}

export async function loadRemoteDataFile<T>(options: RemoteDataFileOptions<T>): Promise<RemoteDataFileResult<T>> {
    if (!options.enabled) {
        return { source: 'builtin', table: null };
    }
    const { label } = options;
    const ttlMs = options.ttlMs ?? DEFAULT_TTL_MS;
    const fetchImpl = options.fetchImpl ?? defaultFetch;
    const cached = parseCache<T>(await options.readCache());

    if (cached && isCacheFresh(cached, ttlMs)) {
        return { source: 'cache', table: cached.table, fetchedAt: cached.fetchedAt };
    }

    const fromCacheOrBuiltin = (reason: string): RemoteDataFileResult<T> => cached
        ? { source: 'cache', table: cached.table, fetchedAt: cached.fetchedAt, warning: `${reason}; using cached ${label}.` }
        : { source: 'builtin', table: null, warning: `${reason}; using built-in ${label}.` };

    try {
        const response = await fetchImpl(options.url);
        if (!response.ok) {
            return fromCacheOrBuiltin(`Remote ${label} fetch failed (${response.status})`);
        }
        const table = options.parse(await response.json());
        if (!table) {
            return fromCacheOrBuiltin(`Remote ${label} returned no usable entries`);
        }
        const nextCache: RemoteDataFileCache<T> = { fetchedAt: new Date().toISOString(), table };
        try {
            await options.writeCache(JSON.stringify(nextCache));
        } catch (writeError) {
            const writeMsg = writeError instanceof Error ? writeError.message : String(writeError);
            console.warn(`[RT] Remote ${label} fetched successfully but cache write failed: ${writeMsg}`);
        }
        return { source: 'remote', table, fetchedAt: nextCache.fetchedAt };
    } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        return fromCacheOrBuiltin(`Remote ${label} unavailable (${message})`);
    }
}
