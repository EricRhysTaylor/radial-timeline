import type { InquiryZone } from './state';
import {
    ALL_CANONICAL_QUESTIONS,
    STARTER_CANONICAL_QUESTIONS,
    getCanonicalQuestionById,
    groupCanonicalQuestionsByZone,
    type InquiryCanonicalQuestionDefinition
} from './questions/canonicalQuestions';
import type {
    InquiryBuiltInQuestionSetId,
    InquiryCanonicalPromptState,
    InquiryPromptConfig,
    InquiryPromptSlot,
    InquiryQuestionSetId,
    InquiryQuestionSetState
} from '../types/settings';

export type InquiryPromptSlotState = 'empty' | 'canonical-loaded' | 'customized';

const ZONE_DESCRIPTIONS: Record<InquiryZone, string> = {
    setup: [
        'Foundations the story depends on.',
        'Questions here examine what must already exist or be understood for the material to work:',
        'context, relationships, rules, and narrative assumptions.',
        'Use this zone to find missing groundwork, unrealized threads, or weak setup that later material relies on.'
    ].join(' '),
    pressure: [
        'Where momentum and tension are changing.',
        'Questions here focus on movement: escalation, pacing, conflict, and cause-and-effect across the material.',
        'Use this zone to identify where the story accelerates, stalls, repeats itself, or dissipates tension.'
    ].join(' '),
    payoff: [
        'What resolves - and what does not.',
        'Questions here evaluate promises made by the material and how they are handled.',
        'Use this zone to locate payoffs, deferrals, dangling threads, abandoned ideas,',
        'and whether consequences feel earned or incomplete.'
    ].join(' ')
};

const getCanonicalQuestionsForSet = (
    set: InquiryBuiltInQuestionSetId
): readonly InquiryCanonicalQuestionDefinition[] => (set === 'starter'
    ? STARTER_CANONICAL_QUESTIONS
    : ALL_CANONICAL_QUESTIONS);

/** Each zone's first question (Setup, Pressure, Payoff): the template a zone keeps when it holds no other. */
const getZoneNamesakeQuestions = (): Record<InquiryZone, InquiryCanonicalQuestionDefinition> => {
    const grouped = groupCanonicalQuestionsByZone(STARTER_CANONICAL_QUESTIONS);
    return {
        setup: grouped.setup[0],
        pressure: grouped.pressure[0],
        payoff: grouped.payoff[0]
    };
};

const buildCanonicalPromptState = (
    slot: Pick<InquiryPromptSlot, 'label' | 'question'>,
    canonical: InquiryCanonicalQuestionDefinition
): InquiryCanonicalPromptState => {
    const label = (slot.label ?? '').trim();
    const question = (slot.question ?? '').trim();
    const canonicalLabel = canonical.label.trim();
    const canonicalQuestion = canonical.standardPrompt.trim();
    return label === canonicalLabel && question === canonicalQuestion
        ? 'loaded'
        : 'customized';
};

const buildCanonicalSlot = (
    canonical: InquiryCanonicalQuestionDefinition,
    overrides: Partial<InquiryPromptSlot> = {}
): InquiryPromptSlot => {
    const label = overrides.label ?? canonical.label;
    const question = overrides.question ?? canonical.standardPrompt;
    return {
        id: canonical.id,
        label,
        question,
        enabled: overrides.enabled ?? canonical.enabledByDefault ?? true,
        builtIn: true,
        requiresContext: overrides.requiresContext ?? false,
        canonical: {
            id: canonical.id,
            version: canonical.version,
            zone: canonical.zone,
            state: buildCanonicalPromptState({ label, question }, canonical)
        }
    };
};

const buildDetachedCustomSlot = (
    slot: InquiryPromptSlot,
    canonical: InquiryCanonicalQuestionDefinition
): InquiryPromptSlot => {
    const label = slot.label ?? '';
    const question = slot.question ?? '';
    const nextId = slot.id && slot.id !== canonical.id
        ? slot.id
        : `custom-${canonical.zone}-${canonical.id}-converted`;
    return {
        id: nextId,
        label,
        question,
        enabled: !!slot.enabled || question.trim().length > 0,
        builtIn: false,
        requiresContext: slot.requiresContext,
        canonical: undefined
    };
};

export const createCanonicalPromptSlotById = (
    canonicalId: string,
    overrides: Partial<InquiryPromptSlot> = {}
): InquiryPromptSlot | null => {
    const canonical = getCanonicalQuestionById(canonicalId);
    return canonical ? buildCanonicalSlot(canonical, overrides) : null;
};

const buildCustomSlot = (
    slot: InquiryPromptSlot,
    zone: InquiryZone,
    index: number,
    usedIds: Set<string>
): InquiryPromptSlot | null => {
    const label = slot.label ?? '';
    const question = slot.question ?? '';
    const hasContent = label.trim().length > 0 || question.trim().length > 0;
    const rawEnabled = slot.enabled ?? false;
    if (!hasContent && !rawEnabled) return null;

    let id = slot.id;
    if (!id || usedIds.has(id)) {
        const baseId = `custom-${zone}-${index + 1}`;
        let candidate = baseId;
        let suffix = 1;
        while (usedIds.has(candidate)) {
            candidate = `${baseId}-${suffix++}`;
        }
        id = candidate;
    }

    usedIds.add(id);
    return {
        id,
        label,
        question,
        enabled: rawEnabled || question.trim().length > 0,
        builtIn: false,
        requiresContext: slot.requiresContext,
        canonical: undefined
    };
};

/** Starter: 4 questions per zone (12). Full: every built-in question, 9 per zone (27). */
export const buildInquiryQuestionSet = (set: InquiryBuiltInQuestionSetId): InquiryPromptConfig => {
    const grouped = groupCanonicalQuestionsByZone(getCanonicalQuestionsForSet(set));
    return {
        setup: grouped.setup.map(question => buildCanonicalSlot(question)),
        pressure: grouped.pressure.map(question => buildCanonicalSlot(question)),
        payoff: grouped.payoff.map(question => buildCanonicalSlot(question))
    };
};

/** A new vault starts on the Starter set. */
export const buildDefaultInquiryPromptConfig = (): InquiryPromptConfig => buildInquiryQuestionSet('starter');

export const getCanonicalQuestionForSlot = (
    slot?: Pick<InquiryPromptSlot, 'id' | 'builtIn' | 'canonical'>
): InquiryCanonicalQuestionDefinition | undefined =>
    getCanonicalQuestionById(slot?.canonical?.id ?? (slot?.builtIn ? slot.id : undefined));

export const isCanonicalPromptSlot = (slot?: InquiryPromptSlot): boolean =>
    !!getCanonicalQuestionForSlot(slot);

export const getInquiryPromptSlotState = (slot?: InquiryPromptSlot): InquiryPromptSlotState => {
    if (!slot) return 'empty';
    const label = slot.label?.trim() ?? '';
    const question = getPromptSlotQuestion(slot).trim();
    if (!label && !question) {
        return 'empty';
    }
    if (isCanonicalPromptSlot(slot) && slot.canonical?.state !== 'customized') {
        return 'canonical-loaded';
    }
    return 'customized';
};

export const syncCanonicalPromptSlot = (slot: InquiryPromptSlot): InquiryPromptSlot => {
    const canonical = getCanonicalQuestionForSlot(slot);
    if (!canonical) {
        return {
            ...slot,
            label: slot.label ?? '',
            question: slot.question ?? '',
            enabled: !!slot.enabled || (slot.question ?? '').trim().length > 0,
            builtIn: false,
            canonical: undefined
        };
    }

    const canonicalState = buildCanonicalPromptState({
        label: slot.label ?? '',
        question: slot.question ?? ''
    }, canonical);
    if (canonicalState === 'customized') {
        return buildDetachedCustomSlot(slot, canonical);
    }

    return buildCanonicalSlot(canonical, {
        ...slot,
        label: slot.label?.trim().length ? slot.label : canonical.label,
        question: slot.question?.trim().length ? slot.question : canonical.standardPrompt,
        enabled: true,
        builtIn: true
    });
};

export const getPromptSlotQuestion = (slot: InquiryPromptSlot): string => {
    const stored = slot.question ?? '';
    if (stored.trim().length > 0) {
        return stored;
    }
    return getCanonicalQuestionForSlot(slot)?.standardPrompt ?? stored;
};

/** 'starter' or 'full' when the list is exactly that built-in set, in its order and wording; otherwise null. */
export const matchInquiryBuiltInQuestionSet = (
    raw?: InquiryPromptConfig
): InquiryBuiltInQuestionSetId | null => {
    if (!raw) return null;
    const zones: InquiryZone[] = ['setup', 'pressure', 'payoff'];
    const matches = (target: InquiryPromptConfig): boolean =>
        zones.every(zone => {
            const actual = raw[zone] ?? [];
            const expected = target[zone];
            if (actual.length !== expected.length) return false;
            return actual.every((slot, idx) =>
                getInquiryPromptSlotState(slot) === 'canonical-loaded'
                && getCanonicalQuestionForSlot(slot)?.id === expected[idx]?.id
            );
        });
    if (matches(buildInquiryQuestionSet('starter'))) return 'starter';
    if (matches(buildInquiryQuestionSet('full'))) return 'full';
    return null;
};

export interface InquiryQuestionSets {
    /** The button that is lit. */
    active: InquiryQuestionSetId;
    /** The author's Custom set, or null when none has been made. While Custom is active this is the live list. */
    custom: InquiryPromptConfig | null;
    /**
     * A saved Custom set that differs from the live list while Custom is lit. It happens when Starter or Full
     * was active and an older plugin on another computer changed the list. It stays saved until the author
     * confirms that a change here replaces it.
     */
    setAside: InquiryPromptConfig | null;
}

/**
 * Which set is active, and the saved Custom set. `live` is `inquiryPromptConfig`, the list Inquiry asks.
 * A vault from before question sets were saved has no `stored` state: a list that is exactly Starter or Full
 * opens on that button, and any other list (the old 3-question Starter included) is the Custom set.
 * A stored Starter or Full whose live list no longer matches (edited by an older plugin on another computer)
 * is read as Custom, so the live list is never thrown away, and its saved Custom set is kept in `setAside`.
 */
export const resolveInquiryQuestionSets = (
    liveRaw: InquiryPromptConfig | undefined,
    stored: InquiryQuestionSetState | undefined
): InquiryQuestionSets => {
    const live = normalizeInquiryPromptConfig(liveRaw);
    const matched = matchInquiryBuiltInQuestionSet(live);
    const storedActive = stored?.schemaVersion === 1 ? stored.active : undefined;
    const savedCustom = stored?.schemaVersion === 1 && stored.savedCustom
        ? normalizeInquiryPromptConfig(stored.savedCustom)
        : null;
    if (storedActive === 'custom' || !matched || (storedActive !== undefined && storedActive !== matched)) {
        const setAside = storedActive !== 'custom' && savedCustom && JSON.stringify(savedCustom) !== JSON.stringify(live)
            ? savedCustom
            : null;
        return { active: 'custom', custom: live, setAside };
    }
    return { active: matched, custom: savedCustom, setAside: null };
};

/**
 * The saved Custom set that a change here would replace, or null when nothing saved would be lost.
 * Editing Starter or Full replaces the set-aside Custom set. So does any edit, or pressing Starter or Full,
 * while a Custom set from before another computer's change is still set aside.
 */
export const getCustomSetAChangeWouldReplace = (
    sets: InquiryQuestionSets,
    change: 'edit' | InquiryQuestionSetId
): InquiryPromptConfig | null => {
    if (sets.setAside) return change === 'custom' ? null : sets.setAside;
    return change === 'edit' && sets.active !== 'custom' ? sets.custom : null;
};

/**
 * Press a set button. Starter and Full put the Custom set aside, never deleting it; Custom brings it back.
 * Returns null when nothing changes (the set is already active, or Custom was pressed with no Custom set).
 */
export const switchInquiryQuestionSet = (
    liveRaw: InquiryPromptConfig | undefined,
    stored: InquiryQuestionSetState | undefined,
    target: InquiryQuestionSetId
): { live: InquiryPromptConfig; state: InquiryQuestionSetState } | null => {
    const sets = resolveInquiryQuestionSets(liveRaw, stored);
    if (sets.active === target) return null;
    if (target === 'custom') {
        return sets.custom ? { live: sets.custom, state: { schemaVersion: 1, active: 'custom' } } : null;
    }
    return {
        live: buildInquiryQuestionSet(target),
        state: sets.custom
            ? { schemaVersion: 1, active: target, savedCustom: sets.custom }
            : { schemaVersion: 1, active: target }
    };
};

/** Any edit (add, replace, reword, delete, reorder) makes the whole edited list the one Custom set, and Custom active. */
export const saveInquiryQuestionEdit = (
    next: InquiryPromptConfig
): { live: InquiryPromptConfig; state: InquiryQuestionSetState } => ({
    live: normalizeInquiryPromptConfig(next),
    state: { schemaVersion: 1, active: 'custom' }
});

export const normalizeInquiryPromptConfig = (raw?: InquiryPromptConfig | null): InquiryPromptConfig => {
    // No list at all is a new vault: the Starter set, the same as DEFAULT_SETTINGS.
    if (!raw) return buildInquiryQuestionSet('starter');
    const namesakes = getZoneNamesakeQuestions();

    const normalizeZone = (zone: InquiryZone): InquiryPromptSlot[] => {
        const incoming = raw?.[zone] ?? [];
        const slots: InquiryPromptSlot[] = [];
        const usedIds = new Set<string>();
        let hasCanonical = false;

        incoming.forEach((slot, index) => {
            if (!slot) return;
            if (isCanonicalPromptSlot(slot)) {
                const normalizedSlot = syncCanonicalPromptSlot(slot);
                if (usedIds.has(normalizedSlot.id)) return;
                usedIds.add(normalizedSlot.id);
                hasCanonical = true;
                slots.push(normalizedSlot);
                return;
            }

            if (slot.builtIn && slot.enabled === false) return;

            const customSlot = buildCustomSlot(slot, zone, index, usedIds);
            if (customSlot) {
                slots.push(customSlot);
            }
        });

        if (!hasCanonical) {
            const namesake = buildCanonicalSlot(namesakes[zone]);
            if (!usedIds.has(namesake.id)) {
                usedIds.add(namesake.id);
                slots.unshift(namesake);
            }
        }

        return slots;
    };

    return {
        setup: normalizeZone('setup'),
        pressure: normalizeZone('pressure'),
        payoff: normalizeZone('payoff')
    };
};

export const getInquiryZoneDescription = (zone: InquiryZone): string => ZONE_DESCRIPTIONS[zone];
