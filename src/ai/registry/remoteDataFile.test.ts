import { describe, expect, it } from 'vitest';
import bundledFile from '../../../scripts/models/local-models.json';
import { loadRemoteDataFile } from './remoteDataFile';
import { parseLocalModelFile } from '../localLlm/localModelList';

function options(payload: unknown, cache: { value: string | null } = { value: null }) {
    return {
        enabled: true,
        url: 'https://example.com/local-models.json',
        label: 'local model list',
        parse: (raw: unknown) => parseLocalModelFile(raw).list,
        fetchImpl: async () => ({ ok: true, status: 200, json: async () => payload }),
        readCache: async () => cache.value,
        writeCache: async (content: string) => { cache.value = content; }
    };
}

describe('loadRemoteDataFile with the local model list', () => {
    it('uses a good download and caches it', async () => {
        const cache = { value: null as string | null };
        const result = await loadRemoteDataFile(options(bundledFile, cache));
        expect(result.source).toBe('remote');
        expect(result.table?.models.length).toBeGreaterThan(0);
        expect(cache.value).toContain('"fetchedAt"');
    });

    it('keeps the bundled list when the download is broken, and says so', async () => {
        const result = await loadRemoteDataFile(options({ schema: 'rt-local-models/9', models: [] }));
        expect(result.source).toBe('builtin');
        expect(result.table).toBeNull();
        expect(result.warning).toBe('Remote local model list returned no usable entries; using built-in local model list.');
    });

    it('downloads nothing when model data may not be fetched', async () => {
        let fetched = false;
        const result = await loadRemoteDataFile({ ...options(bundledFile), enabled: false, fetchImpl: async () => { fetched = true; throw new Error('no'); } });
        expect(result.source).toBe('builtin');
        expect(fetched).toBe(false);
    });
});
