import { expect, it } from 'vitest';
import { BUILTIN_MODELS } from './builtinModels';
import { RETIRED_MODEL_SUCCESSORS } from './retiredModels';
import { SHIPPED_CLOUD_MODELS } from './shippedModels';

// A model in the catalog is on the list already, so one that leaves the catalog stays known.
it('lists every cloud model of the catalog, by ID and name, and every retired one', () => {
    const catalog = BUILTIN_MODELS.filter(model => model.provider !== 'none' && model.provider !== 'ollama').flatMap(model => [model.id, model.label]);
    expect([...catalog, ...Object.keys(RETIRED_MODEL_SUCCESSORS)].filter(name => !SHIPPED_CLOUD_MODELS.includes(name))).toEqual([]);
});
