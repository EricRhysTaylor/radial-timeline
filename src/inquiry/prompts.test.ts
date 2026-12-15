import { describe, expect, it } from 'vitest';
import type { InquiryPromptConfig, InquiryPromptSlot } from '../types/settings';
import { DEFAULT_SETTINGS } from '../settings/defaults';
import {
    buildDefaultInquiryPromptConfig,
    buildInquiryQuestionSet,
    getCustomSetAChangeWouldReplace,
    getInquiryPromptSlotState,
    normalizeInquiryPromptConfig,
    resolveInquiryQuestionSets,
    saveInquiryQuestionEdit,
    switchInquiryQuestionSet,
    syncCanonicalPromptSlot
} from './prompts';

const ids = (config: InquiryPromptConfig) => ({
    setup: config.setup.map(slot => slot.id),
    pressure: config.pressure.map(slot => slot.id),
    payoff: config.payoff.map(slot => slot.id)
});

/** What data.json held for a vault on the old 3-question Starter set, before 2026-12-15. */
const oldStarterThree = (): InquiryPromptConfig => {
    const starter = buildInquiryQuestionSet('starter');
    return { setup: [starter.setup[0]], pressure: [starter.pressure[0]], payoff: [starter.payoff[0]] };
};

const withCustomSetupQuestion = (config: InquiryPromptConfig): InquiryPromptConfig => ({
    ...config,
    setup: [
        ...config.setup,
        { id: 'custom-setup-1', label: 'My setup', question: 'What setup thread needs more emphasis?', enabled: true, builtIn: false }
    ]
});

describe('Inquiry prompt helpers', () => {
    it('starts a new vault on the Starter set: 4 questions per zone, 12 in all', () => {
        expect(ids(buildDefaultInquiryPromptConfig())).toEqual({
            setup: ['setup-core', 'setup-missing-foundations', 'setup-foreshadowing-gaps', 'setup-character-readiness'],
            pressure: ['pressure-core', 'pressure-underwritten-beats', 'pressure-over-explanation', 'pressure-false-plateaus'],
            payoff: ['payoff-core', 'payoff-abandoned-threads', 'payoff-consequences-audit', 'payoff-premature-resolution']
        });
        expect(ids(DEFAULT_SETTINGS.inquiryPromptConfig!)).toEqual(ids(buildInquiryQuestionSet('starter')));
        expect(DEFAULT_SETTINGS.inquiryQuestionSets).toBeUndefined();
        expect(resolveInquiryQuestionSets(DEFAULT_SETTINGS.inquiryPromptConfig, undefined))
            .toEqual({ active: 'starter', custom: null, setAside: null });
    });

    it('builds the Full set with all nine built-in questions per zone', () => {
        const config = buildInquiryQuestionSet('full');
        expect(config.setup).toHaveLength(9);
        expect(config.pressure).toHaveLength(9);
        expect(config.payoff).toHaveLength(9);
        expect(config.payoff[8]?.canonical?.state).toBe('loaded');
        expect(config.pressure.map(slot => slot.id)).toEqual([
            'pressure-core',
            'pressure-underwritten-beats',
            'pressure-over-explanation',
            'pressure-false-plateaus',
            'pressure-escalation-consistency',
            'pressure-conflict-density',
            'pressure-scene-function-drift',
            'pressure-tension-leakage',
            'pressure-irreversible-moves'
        ]);
    });

    it('marks edited canonical slots as customized', () => {
        const original = buildInquiryQuestionSet('starter').setup[0] as InquiryPromptSlot;
        const edited = syncCanonicalPromptSlot({
            ...original,
            question: `${original.question} Revised.`
        });

        expect(edited.id).toBe('custom-setup-setup-core-converted');
        expect(edited.builtIn).toBe(false);
        expect(edited.canonical).toBeUndefined();
    });

    it('classifies slot state as empty, canonical-loaded, or customized', () => {
        const canonicalSlot = buildDefaultInquiryPromptConfig().setup[0] as InquiryPromptSlot;
        const customizedCanonical = syncCanonicalPromptSlot({
            ...canonicalSlot,
            question: `${canonicalSlot.question} Revised.`
        });

        expect(getInquiryPromptSlotState({
            id: 'empty-slot',
            label: '',
            question: '',
            enabled: false,
            builtIn: false
        })).toBe('empty');
        expect(getInquiryPromptSlotState(canonicalSlot)).toBe('canonical-loaded');
        expect(getInquiryPromptSlotState(customizedCanonical)).toBe('customized');
        expect(getInquiryPromptSlotState({
            id: 'custom-slot',
            label: 'Custom',
            question: 'Where does the scene lose clarity?',
            enabled: true,
            builtIn: false
        })).toBe('customized');
    });

    it('gives a zone of only custom questions its namesake template, not the whole Starter zone', () => {
        const normalized = normalizeInquiryPromptConfig({
            setup: [{ id: 'custom-setup-1', label: '', question: 'Who is missing?', enabled: true, builtIn: false }],
            pressure: buildInquiryQuestionSet('starter').pressure,
            payoff: buildInquiryQuestionSet('starter').payoff
        });
        expect(normalized.setup.map(slot => slot.id)).toEqual(['setup-core', 'custom-setup-1']);
    });

    it('loads saved settings that still carry the old core/signature tier: no error, no lost questions, tier dropped', () => {
        // Shape written to data.json before 2026-12-15, when built-ins carried canonical.tier.
        const full = buildInquiryQuestionSet('full');
        const withTier = (slot: InquiryPromptSlot, index: number) => ({
            ...slot,
            canonical: slot.canonical
                ? { ...slot.canonical, tier: index >= 4 ? 'signature' : 'core' }
                : undefined
        });
        const saved = {
            setup: [
                ...full.setup.slice(0, 8).map(withTier),
                { id: 'custom-setup-1', label: 'Mine', question: 'Where is the setup thin?', enabled: true, builtIn: false }
            ],
            pressure: full.pressure.map(withTier),
            payoff: full.payoff.map(withTier)
        } as unknown as InquiryPromptConfig; // SAFE: deliberately the legacy stored shape, with the removed `tier` field

        const normalized = normalizeInquiryPromptConfig(saved);

        expect(normalized.setup.map(slot => slot.id)).toEqual([
            ...full.setup.slice(0, 8).map(slot => slot.id),
            'custom-setup-1'
        ]);
        expect(normalized.pressure).toHaveLength(9);
        expect(normalized.payoff).toHaveLength(9);
        for (const slot of [...normalized.setup, ...normalized.pressure, ...normalized.payoff]) {
            expect(slot.canonical ? Object.keys(slot.canonical) : []).not.toContain('tier');
        }

        // That list is not a built-in set, so it opens as the Custom set, every question kept.
        const sets = resolveInquiryQuestionSets(saved, undefined);
        expect(sets.active).toBe('custom');
        expect(ids(sets.custom!)).toEqual(ids(normalized));
    });

    it('ignores legacy flow/depth prompt shapes and keeps canonical zones only', () => {
        const normalized = normalizeInquiryPromptConfig({
            flow: {
                setup: [{
                    id: 'legacy-flow-setup',
                    label: 'Legacy flow',
                    question: 'Legacy flow prompt',
                    enabled: true,
                    builtIn: false
                }]
            }
        } as any); // SAFE: deliberately a legacy stored shape that no longer matches the type

        expect(normalized.setup.map(slot => slot.id)).toEqual(['setup-core']);
        expect(normalized.setup.some(slot => slot.id === 'legacy-flow-setup')).toBe(false);
        expect(normalized.pressure.map(slot => slot.id)).toEqual(['pressure-core']);
        expect(normalized.payoff.map(slot => slot.id)).toEqual(['payoff-core']);
    });
});

describe('Inquiry question sets: Starter, Full and one Custom set', () => {
    it('opens a vault from before saved sets on the button its list matches', () => {
        expect(resolveInquiryQuestionSets(buildInquiryQuestionSet('starter'), undefined))
            .toEqual({ active: 'starter', custom: null, setAside: null });
        expect(resolveInquiryQuestionSets(buildInquiryQuestionSet('full'), undefined))
            .toEqual({ active: 'full', custom: null, setAside: null });
    });

    it('migrates the old 3-question Starter list to the Custom set, exactly as it was', () => {
        const old = oldStarterThree();
        const sets = resolveInquiryQuestionSets(old, undefined);
        expect(sets.active).toBe('custom');
        expect(ids(sets.custom!)).toEqual({ setup: ['setup-core'], pressure: ['pressure-core'], payoff: ['payoff-core'] });
    });

    it('migrates a list with custom questions to the Custom set, ids and wording kept', () => {
        const old = withCustomSetupQuestion(buildInquiryQuestionSet('full'));
        old.pressure = [...old.pressure].reverse();
        const sets = resolveInquiryQuestionSets(old, undefined);
        expect(sets.active).toBe('custom');
        expect(ids(sets.custom!)).toEqual(ids(old));
        expect(sets.custom!.setup[9]).toMatchObject({ id: 'custom-setup-1', question: 'What setup thread needs more emphasis?' });
    });

    it('an edit saves the whole list as the Custom set and makes Custom active', () => {
        const edited = withCustomSetupQuestion(buildInquiryQuestionSet('starter'));
        const saved = saveInquiryQuestionEdit(edited);
        expect(saved.state).toEqual({ schemaVersion: 1, active: 'custom' });
        const sets = resolveInquiryQuestionSets(saved.live, saved.state);
        expect(sets.active).toBe('custom');
        expect(ids(sets.custom!).setup).toEqual([
            'setup-core', 'setup-missing-foundations', 'setup-foreshadowing-gaps', 'setup-character-readiness', 'custom-setup-1'
        ]);
    });

    it('Starter then Custom brings the edits back; Starter never deletes the Custom set', () => {
        const edit = saveInquiryQuestionEdit(withCustomSetupQuestion(buildInquiryQuestionSet('starter')));

        const toStarter = switchInquiryQuestionSet(edit.live, edit.state, 'starter')!;
        expect(ids(toStarter.live)).toEqual(ids(buildInquiryQuestionSet('starter')));
        expect(toStarter.state.active).toBe('starter');
        expect(resolveInquiryQuestionSets(toStarter.live, toStarter.state).custom!.setup.map(slot => slot.id))
            .toContain('custom-setup-1');

        // Full in between keeps it too.
        const toFull = switchInquiryQuestionSet(toStarter.live, toStarter.state, 'full')!;
        expect(toFull.live.setup).toHaveLength(9);
        expect(toFull.state.savedCustom?.setup.map(slot => slot.id)).toContain('custom-setup-1');

        const back = switchInquiryQuestionSet(toFull.live, toFull.state, 'custom')!;
        expect(back.state).toEqual({ schemaVersion: 1, active: 'custom' });
        expect(ids(back.live)).toEqual(ids(edit.live));
        expect(back.live.setup[4]).toMatchObject({ id: 'custom-setup-1', question: 'What setup thread needs more emphasis?' });
    });

    it('pressing the active set, or Custom with no Custom set, changes nothing', () => {
        expect(switchInquiryQuestionSet(buildInquiryQuestionSet('starter'), undefined, 'starter')).toBeNull();
        expect(switchInquiryQuestionSet(buildInquiryQuestionSet('starter'), undefined, 'custom')).toBeNull();
        expect(switchInquiryQuestionSet(buildInquiryQuestionSet('starter'), undefined, 'full')!.state)
            .toEqual({ schemaVersion: 1, active: 'full' });
    });

    it('reads a stored Starter whose list was changed elsewhere as Custom, so the list is kept', () => {
        const changed = withCustomSetupQuestion(buildInquiryQuestionSet('starter'));
        const sets = resolveInquiryQuestionSets(changed, { schemaVersion: 1, active: 'starter' });
        expect(sets.active).toBe('custom');
        expect(sets.custom!.setup.map(slot => slot.id)).toContain('custom-setup-1');
        expect(sets.setAside).toBeNull();
        expect(getCustomSetAChangeWouldReplace(sets, 'edit')).toBeNull();
    });

    it('keeps the set-aside Custom set when another computer changed the list, and names it as what a change would replace', () => {
        const savedCustom = oldStarterThree();
        const changedElsewhere = withCustomSetupQuestion(buildInquiryQuestionSet('starter'));
        const sets = resolveInquiryQuestionSets(changedElsewhere, { schemaVersion: 1, active: 'starter', savedCustom });

        expect(sets.active).toBe('custom');
        expect(ids(sets.custom!)).toEqual(ids(normalizeInquiryPromptConfig(changedElsewhere)));
        expect(ids(sets.setAside!)).toEqual(ids(savedCustom));
        for (const change of ['edit', 'starter', 'full'] as const) {
            expect(ids(getCustomSetAChangeWouldReplace(sets, change)!)).toEqual(ids(savedCustom));
        }
        expect(getCustomSetAChangeWouldReplace(sets, 'custom')).toBeNull();

        // On Starter with nothing changed elsewhere, only an edit replaces the set-aside Custom set.
        const onStarter = resolveInquiryQuestionSets(buildInquiryQuestionSet('starter'), { schemaVersion: 1, active: 'starter', savedCustom });
        expect(onStarter.setAside).toBeNull();
        expect(ids(getCustomSetAChangeWouldReplace(onStarter, 'edit')!)).toEqual(ids(savedCustom));
        expect(getCustomSetAChangeWouldReplace(onStarter, 'full')).toBeNull();
    });

    it('gives no list at all the Starter set, the same as a new vault', () => {
        const starter = ids(buildInquiryQuestionSet('starter'));
        expect(ids(normalizeInquiryPromptConfig(undefined))).toEqual(starter);
        expect(ids(normalizeInquiryPromptConfig(null))).toEqual(starter);
        expect(resolveInquiryQuestionSets(undefined, undefined).active).toBe('starter');
    });
});
