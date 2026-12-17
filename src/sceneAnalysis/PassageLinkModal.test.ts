import { describe, expect, it, vi } from 'vitest';
import type RadialTimelinePlugin from '../main';
import { getCredential } from '../ai/credentials/credentials';
import { validateProviderKeyQuick } from '../ai/credentials/keyValidation';
import { checkPassageKeys, suggestedLinker } from './passagePicker';
import { linkingScope } from './PassageLinkModal';
import { passageFindings, pulseLinesFrom } from './passageLookup';
import type { SavedPassages } from './PulsePassageStore';

vi.mock('../ai/credentials/credentials', () => ({ getCredential: vi.fn() }));
vi.mock('../ai/credentials/keyValidation', () => ({ validateProviderKeyQuick: vi.fn() }));

describe('saved Pulse linking', () => {
    it('counts selected findings, omits completed scenes and preserves the original finding IDs', () => {
        const findings = passageFindings(pulseLinesFrom({ currentSceneAnalysis: ['1 B / Keep.', 'Pin + / Bright.', 'Voice + / Sharp.'] }));
        const saved = { findings, record: { links: { [findings[0].key]: [{ quote: 'Test' }] } } } as SavedPassages;
        const complete = { ...saved, findings: [findings[0]] };
        const missing = linkingScope([saved, complete], false);
        expect(missing.count).toBe(1);
        expect(missing.jobs).toHaveLength(1);
        expect(missing.jobs[0].findings.map(f => f.id)).toEqual(['F2']);
        expect(linkingScope([saved, complete], true)).toEqual({ count: 3, jobs: [saved, complete] });
        expect(saved.findings).toHaveLength(2);
    });

    it('distinguishes stored and accepted keys without testing providers until requested', async () => {
        const plugin = {} as RadialTimelinePlugin;
        vi.mocked(getCredential).mockImplementation(async (_, provider) => provider === 'google' ? '' : 'credential');
        const stored = await checkPassageKeys(plugin, false);
        expect(validateProviderKeyQuick).not.toHaveBeenCalled();
        expect(suggestedLinker(stored)).toBe('luna');
        vi.mocked(validateProviderKeyQuick).mockImplementation(async provider =>
            ({ state: provider === 'openai' ? 'rejected' : 'ready', detail: '' }));
        const checked = await checkPassageKeys(plugin, true);
        expect(validateProviderKeyQuick).toHaveBeenCalledTimes(2);
        expect(suggestedLinker(checked)).toBe('haiku');
        expect(JSON.stringify(checked)).not.toContain('credential');
        vi.mocked(getCredential).mockResolvedValue('');
        expect(suggestedLinker(await checkPassageKeys(plugin, true))).toBeUndefined();
    });
});
