import { describe, expect, it } from 'vitest';
import { modeHasAllScenesOuterRing, usesSequenceAlignment } from './ModeRenderingHelpers';
import { TimelineMode } from '../../modes/ModeDefinition';
import type { PluginRendererFacade } from '../../utils/sceneHelpers';

function facade(subplotAlignment?: 'fill' | 'sequence'): PluginRendererFacade {
    return { settings: { subplotAlignment } } as unknown as PluginRendererFacade;
}

describe('usesSequenceAlignment', () => {
    it('is off unless the setting asks for it', () => {
        expect(usesSequenceAlignment('narrative', facade())).toBe(false);
        expect(usesSequenceAlignment('narrative', facade('fill'))).toBe(false);
        expect(usesSequenceAlignment('narrative', facade('sequence'))).toBe(true);
    });

    it('stays off in Progress mode, which has no all-scenes ring to align to', () => {
        expect(usesSequenceAlignment('progress', facade('sequence'))).toBe(false);
    });

    it('applies wherever there is an all-scenes outer ring', () => {
        // The gate is structural, not a mode allowlist — Chronologue and
        // Gossamer both draw one, so alignment means the same thing there.
        expect(usesSequenceAlignment('chronologue', facade('sequence'))).toBe(true);
        expect(usesSequenceAlignment('gossamer', facade('sequence'))).toBe(true);
    });
});

describe('modeHasAllScenesOuterRing', () => {
    it('separates the one mode whose outer ring is Main Plot only', () => {
        expect(modeHasAllScenesOuterRing(TimelineMode.NARRATIVE)).toBe(true);
        expect(modeHasAllScenesOuterRing(TimelineMode.CHRONOLOGUE)).toBe(true);
        expect(modeHasAllScenesOuterRing(TimelineMode.GOSSAMER)).toBe(true);
        expect(modeHasAllScenesOuterRing(TimelineMode.PROGRESS)).toBe(false);
    });
});
