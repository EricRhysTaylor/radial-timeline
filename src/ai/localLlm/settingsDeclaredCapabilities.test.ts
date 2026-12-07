import { describe, expect, it } from 'vitest';
import { resolveLocalLlmModelInfo } from './settings';
import { buildDefaultAiSettings } from '../settings/aiSettings';
import type { AiSettingsV1 } from '../types';

/*
 * Earlier versions let the author declare a Local model's capabilities, and a
 * missing one blocked features. Every feature now runs on a Local model (Eric,
 * 2026-12-06) and Settings no longer asks. Declarations saved before stay in
 * the settings file but no longer change what the model is said to support.
 */
const buildSettings = (declared: AiSettingsV1['localLlm']['declaredCapabilities']): AiSettingsV1 => {
    const settings = buildDefaultAiSettings();
    settings.localLlm = {
        ...settings.localLlm,
        defaultModelId: 'qwen/qwen3-30b-a3b-2507',
        declaredCapabilities: declared
    };
    return settings;
};

describe('resolveLocalLlmModelInfo and old capability declarations', () => {
    it('keeps the jsonStrict-only baseline when nothing is declared', () => {
        const model = resolveLocalLlmModelInfo(buildSettings([]));
        expect(model.capabilities).toEqual(['jsonStrict']);
    });

    it('ignores capabilities declared in an earlier version', () => {
        const model = resolveLocalLlmModelInfo(
            buildSettings(['reasoningStrong', 'longContext', 'highOutputCap'])
        );
        expect(model.capabilities).toEqual(['jsonStrict']);
    });
});
