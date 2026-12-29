import { afterEach, describe, expect, it } from 'vitest';
import bundledFile from '../../../scripts/models/local-models.json';
import {
    formatLastTested,
    getLocalModelList,
    isHiddenByCountry,
    listDeveloperCountries,
    LOCAL_MEMORY_TIERS_GB,
    matchLocalModel,
    memoryTierForGB,
    normalizeLocalModelName,
    parseLocalModelFile,
    recommendLocalModels,
    resetLocalModelListForTests,
    UNKNOWN_COUNTRY,
    useRemoteLocalModelList
} from './localModelList';

const clone = () => JSON.parse(JSON.stringify(bundledFile)) as { schema: string; models: Array<Record<string, unknown>> };

afterEach(() => resetLocalModelListForTests());

describe('the bundled local-models.json', () => {
    it('parses whole, so every memory size has its picks', () => {
        const { list, problem } = parseLocalModelFile(bundledFile);
        expect(problem).toBeUndefined();
        expect(list?.models.length).toBeGreaterThan(0);
    });

    it('gives every memory size three picks, at least one from outside China', () => {
        for (const tier of LOCAL_MEMORY_TIERS_GB) {
            const { picks } = recommendLocalModels(tier, []);
            expect(picks, `${tier} GB`).toHaveLength(3);
            expect(recommendLocalModels(tier, ['CN']).picks.length, `${tier} GB without CN`).toBeGreaterThan(0);
        }
    });

    it('gives every memory size a pick from China too, so the filter works both ways', () => {
        for (const tier of LOCAL_MEMORY_TIERS_GB) {
            const nonChina = listDeveloperCountries().map(c => c.code).filter(code => code !== 'CN');
            expect(recommendLocalModels(tier, nonChina).picks.length, `${tier} GB, China only`).toBeGreaterThan(0);
        }
    });

    it('recommends only models that fit the memory size', () => {
        for (const entry of getLocalModelList().models) {
            for (const pick of entry.recommendedFor) {
                // A pick may need a raised GPU limit, never more memory than the computer has.
                expect(entry.memoryGB, `${entry.id} at ${pick.tierGB} GB`).toBeLessThanOrEqual(pick.tierGB);
            }
        }
    });

    it('marks a model tested only with where and when it was tested', () => {
        for (const entry of getLocalModelList().models) {
            if (entry.evidence === 'tested') {
                expect(entry.testedOn).toBeTruthy();
                expect(entry.lastTested, entry.id).toMatch(/^\d{4}-\d{2}(-\d{2})?$/);
            } else {
                expect(entry.lastTested, entry.id).toBeUndefined();
            }
        }
    });

    it('dates no test after the day the list was last updated', () => {
        const { updated } = getLocalModelList();
        for (const entry of getLocalModelList().models) {
            if (entry.lastTested) expect(entry.lastTested <= updated, `${entry.id} ${entry.lastTested}`).toBe(true);
        }
    });
});

describe('the list Eric approved on 2026-12-24 and 2026-12-29', () => {
    const ranked = (tierGB: number) => getLocalModelList().models
        .flatMap(entry => entry.recommendedFor.filter(pick => pick.tierGB === tierGB).map(pick => ({ id: entry.id, rank: pick.rank })))
        .sort((a, b) => a.rank - b.rank)
        .map(({ id }) => id);

    it('ranks the models at each size that changed', () => {
        expect(ranked(32)).toEqual(['gemma-4-26b-a4b', 'qwen3.8-27b', 'inkling-2-mini', 'gpt-oss-20b']);
        expect(ranked(64)).toEqual(['gemma-4-31b', 'qwen3.8-27b', 'muse-glimmer-1.5-30b', 'qwen3-next-80b-a3b', 'qwen4-35b-a3b', 'inkling-2-mini']);
        expect(ranked(128)[1]).toBe('mistral-medium-3.5-128b');
        expect(ranked(256)).toEqual(['qwen3.5-397b-a17b', 'mistral-5-flash', 'mimo-v2.6-flash']);
        expect(ranked(512)).toEqual(['glm-5.3', 'glm-5.4', 'inkling-2-small', 'deepseek-v4.1-flash']);
    });

    it('knows the new models by their download names, and not an older Muse Glimmer', () => {
        expect(matchLocalModel('inkling-2-mini:26b-a5b')?.id).toBe('inkling-2-mini');
        expect(matchLocalModel('muse-glimmer-1.5:30b')?.id).toBe('muse-glimmer-1.5-30b');
        expect(matchLocalModel('muse-glimmer:30b')).toBeNull();
        expect(matchLocalModel('deepseek-ai/DeepSeek-V4.1-Flash-1214')?.id).toBe('deepseek-v4.1-flash');
        expect(matchLocalModel('zai-org/GLM-5.4')?.id).toBe('glm-5.4');
        expect(matchLocalModel('zai-org/GLM-5.3')?.id).toBe('glm-5.3');
        expect(matchLocalModel('mistral-5-flash:422b-a24b')?.id).toBe('mistral-5-flash');
        expect(matchLocalModel('mistralai/NemoChonk-Flash-422B-A24B-Preview')?.id).toBe('mistral-5-flash');
    });

    it('marks the models added on 2026-12-29 as not tested by us', () => {
        const added = getLocalModelList().models.filter(entry => entry.added === '2026-12-29');
        expect(added.map(entry => entry.evidence)).toEqual(['researched', 'researched']);
    });
});

describe('parseLocalModelFile', () => {
    it('refuses a file with another schema stamp', () => {
        const file = clone();
        file.schema = 'rt-local-models/2';
        expect(parseLocalModelFile(file).list).toBeNull();
    });

    it('refuses a repeated id', () => {
        const file = clone();
        file.models.push({ ...file.models[0] });
        expect(parseLocalModelFile(file).problem).toMatch(/appears twice/);
    });

    it('refuses a country that is not a two-letter code', () => {
        const file = clone();
        file.models[0].developerCountry = 'China';
        expect(parseLocalModelFile(file).list).toBeNull();
    });

    it('refuses a tested model with no date, or a date that is not a real day', () => {
        const tested = clone().models.findIndex(entry => entry.evidence === 'tested');
        for (const lastTested of [undefined, 'July 2026', '2026-13', '2026-02-30', '2026-7']) {
            const file = clone();
            if (lastTested === undefined) delete file.models[tested].lastTested;
            else file.models[tested].lastTested = lastTested;
            expect(parseLocalModelFile(file).list, String(lastTested)).toBeNull();
        }
    });

    it('refuses a last-tested date on a model we have not tested', () => {
        const file = clone();
        file.models[0].evidence = 'researched';
        file.models[0].lastTested = '2026-12-03';
        expect(parseLocalModelFile(file).list).toBeNull();
    });

    it('accepts a day or a month, and writes it the way the card shows it', () => {
        const file = clone();
        const tested = file.models.findIndex(entry => entry.evidence === 'tested');
        file.models[tested].lastTested = '2026-12-03';
        expect(parseLocalModelFile(file).list?.models[tested].lastTested).toBe('2026-12-03');
        expect(formatLastTested('2026-12-03')).toBe('Dec 3, 2026');
        expect(formatLastTested('2026-07')).toBe('Jul 2026');
        expect(formatLastTested('2028-02-29')).toBe('Feb 29, 2028');
    });

    it('refuses a tested model with no record of where', () => {
        const file = clone();
        file.models[0].evidence = 'tested';
        delete file.models[0].testedOn;
        expect(parseLocalModelFile(file).list).toBeNull();
    });
});

describe('matchLocalModel', () => {
    it('knows a model however the server spells it', () => {
        expect(matchLocalModel('qwen3.8:27b')?.id).toBe('qwen3.8-27b');
        expect(matchLocalModel('Qwen/Qwen3.8-27B')?.id).toBe('qwen3.8-27b');
        expect(matchLocalModel('/Users/a/.lmstudio/models/mlx-community/Qwen3.8-27B-MLX-4bit')?.id).toBe('qwen3.8-27b');
        expect(matchLocalModel('gemma4:31b')?.id).toBe('gemma-4-31b');
        expect(matchLocalModel('google/gemma-4-26B-A4B-it')?.id).toBe('gemma-4-26b-a4b');
        expect(matchLocalModel('gpt-oss:20b')?.id).toBe('gpt-oss-20b');
        expect(matchLocalModel('gpt-oss:120b')?.id).toBe('gpt-oss-120b');
    });

    it('returns null for a model the list does not know', () => {
        expect(matchLocalModel('llama3')).toBeNull();
        expect(matchLocalModel('')).toBeNull();
    });

    it('prefers the longest pattern', () => {
        const file = clone();
        file.models[0].match = ['qwen'];
        const { list } = parseLocalModelFile(file);
        expect(list).not.toBeNull();
        expect(matchLocalModel('qwen3.8:27b', list!)?.id).toBe('qwen3.8-27b');
    });

    it('spells names one way', () => {
        expect(normalizeLocalModelName('Org/Some Model:7B_Q4')).toBe('some-model-7b-q4');
    });
});

describe('memoryTierForGB', () => {
    it('picks the largest size at or below the memory', () => {
        expect(memoryTierForGB(16)).toBe(32);
        expect(memoryTierForGB(36)).toBe(32);
        expect(memoryTierForGB(63.7)).toBe(64);
        expect(memoryTierForGB(96)).toBe(64);
        expect(memoryTierForGB(192)).toBe(128);
        expect(memoryTierForGB(512)).toBe(512);
        expect(memoryTierForGB(1024)).toBe(512);
    });
});

describe('Developer country filter', () => {
    it('hides a model when its developer or its base weights come from a hidden country', () => {
        const entry = { ...getLocalModelList().models[0], developerCountry: 'US', baseCountry: 'CN' };
        expect(isHiddenByCountry(entry, ['CN'])).toBe(true);
        expect(isHiddenByCountry(entry, ['US'])).toBe(true);
        expect(isHiddenByCountry(entry, ['FR'])).toBe(false);
        expect(isHiddenByCountry(entry, [])).toBe(false);
    });

    it('treats a model the list does not know as Not recorded', () => {
        expect(isHiddenByCountry(null, [UNKNOWN_COUNTRY])).toBe(true);
        expect(isHiddenByCountry(null, ['CN'])).toBe(false);
    });

    it('lists countries by code, with counts', () => {
        const countries = listDeveloperCountries();
        expect(countries.map(c => c.code)).toEqual([...countries.map(c => c.code)].sort());
        expect(countries.every(c => c.count > 0)).toBe(true);
    });

    it('says when it hides the first pick, and fills in from smaller sizes', () => {
        const result = recommendLocalModels(512, ['CN']);
        expect(result.firstPickHidden).toBe(true);
        expect(result.picks.every(pick => pick.developerCountry !== 'CN' && pick.baseCountry !== 'CN')).toBe(true);
        expect(result.picks).toHaveLength(3);
    });

    it('does not mention a hidden first pick when nothing is hidden', () => {
        expect(recommendLocalModels(512, []).firstPickHidden).toBe(false);
    });
});

describe('a list from main', () => {
    it('replaces the bundled list whole', () => {
        const file = clone();
        file.models = [file.models[0]];
        const { list } = parseLocalModelFile(file);
        useRemoteLocalModelList(list!);
        expect(getLocalModelList().models).toHaveLength(1);
        resetLocalModelListForTests();
        expect(getLocalModelList().models.length).toBeGreaterThan(1);
    });

    it('keeps the bundled list when the downloaded one is older', () => {
        const file = clone();
        file.updated = '2020-01-01';
        file.models = [file.models[0]];
        const { list } = parseLocalModelFile(file);
        expect(useRemoteLocalModelList(list!)).toBe(false);
        expect(getLocalModelList().models.length).toBeGreaterThan(1);
    });

    it('turns down an updated date in any other form', () => {
        const file = clone();
        file.updated = 'December 6';
        expect(parseLocalModelFile(file).list).toBeNull();
    });
});
