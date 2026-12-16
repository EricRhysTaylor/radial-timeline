import { describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
    computeActualCostPillState,
    computeCachePillState,
    computeCitationPillState,
    computeTtlPillState,
    renderInquiryEngineReadinessStrip
} from './inquiryEngineRenderer';
import type { InquiryEnginePopoverState } from '../types';

vi.mock('../../utils/domTooltip', () => ({ setTooltip: () => {} }));

/** Just enough of Obsidian's element API for the readiness strip. */
type FakeEl = { text: string; classes: Set<string> } & Record<string, unknown>;
function fakeEl(): FakeEl {
    const el: FakeEl = { text: '', classes: new Set<string>() };
    el.classList = { add: (...c: string[]) => c.forEach(x => el.classes.add(x)), remove: (...c: string[]) => c.forEach(x => el.classes.delete(x)) };
    el.setText = (text: string) => { el.text = text; };
    el.empty = () => {};
    el.createDiv = () => fakeEl();
    el.createSpan = () => fakeEl();
    el.addClass = () => {};
    return el;
}

function renderStrip(popoverState: InquiryEnginePopoverState, extra: { requestTokens?: number; inputLimitTokens?: number; readinessReason?: string }) {
    const els = { status: fakeEl(), message: fakeEl(), root: fakeEl() };
    renderInquiryEngineReadinessStrip({
        readinessEl: els.root as unknown as HTMLDivElement, // SAFE: fake element for a DOM-free test
        readinessStatusEl: els.status as unknown as HTMLDivElement, // SAFE: fake element
        readinessCorpusEl: fakeEl() as unknown as HTMLDivElement, // SAFE: fake element
        readinessMessageEl: els.message as unknown as HTMLDivElement, // SAFE: fake element
        readinessActionsEl: fakeEl() as unknown as HTMLDivElement, // SAFE: fake element
        readinessScopeEl: fakeEl() as unknown as HTMLDivElement, // SAFE: fake element
        popoverState,
        blocked: false,
        corpusSummary: '',
        passPlan: { displayPassCount: 1 } as never,
        readinessReason: extra.readinessReason ?? '',
        requestTokens: extra.requestTokens,
        inputLimitTokens: extra.inputLimitTokens,
        runScopeLabel: '',
        citationsRequested: false,
        readOnlyReason: ''
    });
    return els;
}

describe('engine readiness strip', () => {
    it('"Exceeds limits" shows the two numbers it compares', () => {
        const { status, message } = renderStrip('exceeds', { requestTokens: 412_000, inputLimitTokens: 180_000 });
        expect(status.text).toBe('Exceeds limits');
        expect(message.text).toContain('Full request: 412k tokens. Limit: 180k tokens.');
    });

    it('an estimate still being built says "Estimating…", not "Exceeds limits"', () => {
        const { status, root } = renderStrip('estimating', {});
        expect(status.text).toBe('Estimating…');
        expect(root.classes.has('is-amber')).toBe(true);
    });

    it('an estimate that could not be built says why', () => {
        const reason = 'Selected Inquiry Summary is missing: "Book/Outline.md". Choose Full explicitly or exclude this note.';
        const { status, message } = renderStrip('estimate-failed', { readinessReason: reason });
        expect(status.text).toBe('Can’t estimate');
        expect(message.text).toBe(reason);
    });
});

describe('inquiryEngineRenderer wording', () => {
    it('shows the engine\'s own reason for a blocked Local LLM Inquiry state', () => {
        const source = readFileSync(resolve(process.cwd(), 'src/inquiry/engine/inquiryEngineRenderer.ts'), 'utf8');
        expect(source.includes("t('ui.inquiryEngineRenderer.statusNoEligibleModel')")).toBe(true);
        // A blocked engine is always read-only; the read-only message carries the reason.
        const view = readFileSync(resolve(process.cwd(), 'src/inquiry/InquiryView.ts'), 'utf8');
        expect(view.includes("if (engine.provider === 'ollama' && engine.blockReason) return engine.blockReason;")).toBe(true);
        // It never claims a connection or a validation it did not check.
        expect(source.includes('localLlmConnected')).toBe(false);
        expect(source.includes('localLlmBasicValidation')).toBe(false);
        expect(source.includes('No working model')).toBe(false);
    });
});

describe('computeCachePillState', () => {
    it('returns null when no usage is available (no run yet)', () => {
        expect(computeCachePillState(undefined)).toBeNull();
    });

    it('returns null when usage exists but every input field is zero/missing', () => {
        expect(computeCachePillState({})).toBeNull();
    });

    it('reports confirmed reuse with percentage when cache_read > 0', () => {
        const pill = computeCachePillState({
            inputTokens: 2_000,
            cacheReadInputTokens: 8_000
        });
        expect(pill?.state).toBe('confirmed');
        // 8_000 / (2_000 + 8_000) = 80%
        expect(pill?.label).toBe('Cache reused · 80%');
        expect(pill?.tooltip).toContain('8,000');
    });

    it('does not double-count OpenAI cached tokens when input already includes cache reads', () => {
        const pill = computeCachePillState({
            inputTokens: 258_554,
            cacheReadInputTokens: 258_432
        });
        expect(pill?.state).toBe('confirmed');
        expect(pill?.label).toBe('Cache reused · 100%');
    });

    // Anthropic is the only provider whose payload reports cache_creation.
    it('reports confirmed creation (Anthropic) when cache_creation > 0', () => {
        const pill = computeCachePillState({
            inputTokens: 5_000,
            cacheCreationInputTokens: 95_000
        });
        expect(pill?.state).toBe('primed');
        expect(pill?.label).toBe('Cache created');
        expect(pill?.tooltip).toContain('95,000');
    });

    // ── DOCTRINE LOCK: Truth beats optimism ──────────────────────────
    // Cache UI reports ONLY what the provider payload proves. cached_tokens
    // === 0 means no reuse, full stop — regardless of any armed window,
    // eligibility, prompt_cache_key or fingerprint stability.

    it('OpenAI cached_tokens: 0 must render "No cache reuse" (never miss/primed)', () => {
        const pill = computeCachePillState({ inputTokens: 130_134 });
        expect(pill?.state).toBe('none');
        expect(pill?.label).toBe('No cache reuse');
    });

    it('OpenAI cached_tokens: 0 with explicit zero cache fields → "No cache reuse"', () => {
        const pill = computeCachePillState({
            inputTokens: 130_134,
            cacheReadInputTokens: 0,
            cacheCreationInputTokens: 0
        });
        expect(pill?.state).toBe('none');
        expect(pill?.label).toBe('No cache reuse');
    });

    it('never emits "primed"/"armed"/"ready" language without a proven payload field', () => {
        const pill = computeCachePillState({ inputTokens: 130_134 });
        expect(pill?.state).not.toBe('primed');
        expect(pill?.state).not.toBe('confirmed');
        expect(pill?.label.toLowerCase()).not.toContain('primed');
        expect(pill?.label.toLowerCase()).not.toContain('armed');
        expect(pill?.label.toLowerCase()).not.toContain('ready');
        expect(pill?.tooltip.toLowerCase()).not.toContain('should reuse');
    });

    it('computeCachePillState takes usage + cacheStatus — NO window/now params that could fabricate a positive state', () => {
        // Signature accepts the cache-manager-derived `cacheStatus` (a
        // factual create/hit signal from the manager, NOT a heuristic),
        // plus the usage payload. It does NOT accept `cacheWindowExpiresAt`
        // or `now` — those would let an unproven armed window paint a
        // positive cache claim. The two-arg shape is the doctrine.
        expect(computeCachePillState.length).toBe(2);
    });

    it('a confirmed cache read is the only thing that turns the pill green', () => {
        const pill = computeCachePillState({ inputTokens: 2_000, cacheReadInputTokens: 8_000 });
        expect(pill?.state).toBe('confirmed');
        expect(pill?.label).toBe('Cache reused · 80%');
    });

    // Source-grep guard: cacheStatus from the cache manager must
    // override payload-only inference. This is the Gemini fix —
    // future code cannot regress to inferring 'hit' from
    // cachedContentTokenCount > 0 alone.
    it('source: cache pill uses cacheStatus as authoritative override', () => {
        const src = readFileSync(resolve(process.cwd(), 'src/inquiry/engine/inquiryEngineRenderer.ts'), 'utf8');
        // The signature accepts cacheStatus.
        expect(src.includes("cacheStatus?: 'hit' | 'created'")).toBe(true);
        // The cacheStatus branches run BEFORE the payload-only fallback.
        const hitBranchIndex = src.indexOf("if (cacheStatus === 'hit')");
        const createdBranchIndex = src.indexOf("if (cacheStatus === 'created')");
        const payloadFallbackIndex = src.indexOf('// No cacheStatus carried');
        expect(hitBranchIndex).toBeGreaterThan(-1);
        expect(createdBranchIndex).toBeGreaterThan(-1);
        expect(payloadFallbackIndex).toBeGreaterThan(-1);
        expect(hitBranchIndex).toBeLessThan(payloadFallbackIndex);
        expect(createdBranchIndex).toBeLessThan(payloadFallbackIndex);
    });

    it('source: googleProvider.deriveCacheResult trusts clientCacheStatus over response heuristic', () => {
        const src = readFileSync(resolve(process.cwd(), 'src/ai/providers/googleProvider.ts'), 'utf8');
        // Pin: clientCacheStatus === 'created' returns cacheUsed: false.
        // This is the fix for the "Cache reused · 100%" false claim on
        // first-run Gemini.
        expect(src.includes("if (clientCacheStatus === 'created')")).toBe(true);
        expect(src.includes('return { cacheUsed: false, cacheStatus: \'created\' };')).toBe(true);
        // Pin: clientCacheStatus === 'hit' returns cacheUsed: true.
        expect(src.includes("if (clientCacheStatus === 'hit')")).toBe(true);
        expect(src.includes('return { cacheUsed: true, cacheStatus: \'hit\' };')).toBe(true);
    });

    it('source: minimap cached overlay only renders on warm (not eligible)', () => {
        const src = readFileSync(resolve(process.cwd(), 'src/inquiry/minimap/InquiryMinimapRenderer.ts'), 'utf8');
        // Pin: the overlay hides whenever state is not 'warm'. A green
        // bar on an 'eligible' run would imply reuse that did not happen.
        expect(src.includes("if (reuseState !== 'warm')")).toBe(true);
    });

    it('source: readiness builder uses local-estimate fallback when provider count unavailable', () => {
        const src = readFileSync(resolve(process.cwd(), 'src/inquiry/services/inquiryReadinessBuilder.ts'), 'utf8');
        // Pin: the readiness pressure number falls back to deterministic
        // local corpus chars/4 when the provider count fails — so the
        // minimap pressure bar never has width 0 with known scenes.
        expect(src.includes('usingLocalEstimateFallback')).toBe(true);
        expect(src.includes("estimateInputTokensSource: 'provider_count' | 'local_estimate' | 'unavailable'")).toBe(true);
    });
});

describe('DOCTRINE LOCK: TTL pill is gated on payload-proven reuse', () => {
    it('renderEnginePostRunPills only computes the TTL pill when cache is proven', () => {
        const source = readFileSync(
            resolve(process.cwd(), 'src/inquiry/engine/inquiryEngineRenderer.ts'),
            'utf8'
        );
        // The TTL countdown must not render off cacheWindowExpiresAt alone.
        expect(source.includes('const cacheProven =')).toBe(true);
        expect(source.includes('const ttlPill = cacheProven ? computeTtlPillState(args.cacheWindow, args.now) : null;')).toBe(true);
        // The fabricated armed-window→primed inference must be gone.
        expect(source.includes("label: 'Cache miss'")).toBe(false);
        expect(source.includes('windowArmed')).toBe(false);
    });
});

describe('computeActualCostPillState', () => {
    it('shows the usage-based actual cost from the last completed run', () => {
        const pill = computeActualCostPillState(0.1042);
        expect(pill?.label).toBe('Last run cost · $0.104');
        expect(pill?.tooltip).toContain('provider token report');
    });

    it('keeps sub-cent usage costs visible instead of rounding them to zero', () => {
        const pill = computeActualCostPillState(0.0042);
        expect(pill?.label).toBe('Last run cost · $0.0042');
    });

    it('does not render without a finite usage-based cost', () => {
        expect(computeActualCostPillState(undefined)).toBeNull();
        expect(computeActualCostPillState(Number.NaN)).toBeNull();
    });
});

describe('computeCitationPillState', () => {
    it('reports off when the toggle is disabled', () => {
        const pill = computeCitationPillState(false, undefined);
        expect(pill.state).toBe('off');
        expect(pill.label).toBe('Citations off');
    });

    it('reports off even when a recent run is present', () => {
        const pill = computeCitationPillState(false, {
            citationsRequested: false,
            citationCount: 5,
            tokenUsage: { inputTokens: 100 }
        });
        expect(pill.state).toBe('off');
    });

    it('reports pending when citations are on but no run has happened yet', () => {
        const pill = computeCitationPillState(true, undefined);
        expect(pill.state).toBe('on-pending');
        expect(pill.label).toBe('Citations on');
    });

    it('reports confirmed with the citation count after a successful run', () => {
        const pill = computeCitationPillState(true, {
            citationsRequested: true,
            citationCount: 7,
            tokenUsage: { inputTokens: 100 }
        });
        expect(pill.state).toBe('on-confirmed');
        expect(pill.label).toBe('Citations · 7');
    });

    it('uses singular wording in the tooltip when only one anchored source came back', () => {
        const pill = computeCitationPillState(true, {
            citationsRequested: true,
            citationCount: 1,
            tokenUsage: { inputTokens: 100 }
        });
        expect(pill.tooltip).toContain('1 anchored source');
    });

    it('reports missing-warning when citations were requested but none came back', () => {
        const pill = computeCitationPillState(true, {
            citationsRequested: true,
            citationCount: 0,
            tokenUsage: { inputTokens: 100 }
        });
        expect(pill.state).toBe('on-missing');
        expect(pill.label).toBe('Citations missing');
        expect(pill.tooltip).toContain('no anchored sources came back');
    });

    it('reports unavailable (informational, not warning) when the provider does not support citations', () => {
        // OpenAI / Gemini have no document-citation path for Inquiry.
        // The pill should distinguish this structural limit from a runtime
        // failure so the user reads it as "switch providers" rather than
        // "the system is broken".
        const pill = computeCitationPillState(true, undefined, false);
        expect(pill.state).toBe('on-unavailable');
        expect(pill.label).toBe('Citations unavailable');
        expect(pill.tooltip).toContain('does not return inline document citations');
    });

    it('still reports unavailable even after a recent run when the provider does not support citations', () => {
        const pill = computeCitationPillState(true, {
            citationsRequested: true,
            citationCount: 0,
            tokenUsage: { inputTokens: 100 }
        }, false);
        expect(pill.state).toBe('on-unavailable');
    });
});

describe('computeTtlPillState', () => {
    const NOW = 1_700_000_000_000;
    const SECOND = 1000;
    const MINUTE = 60 * SECOND;
    const HOUR = 60 * MINUTE;

    it('returns null when no cache window exists', () => {
        expect(computeTtlPillState(undefined, NOW)).toBeNull();
    });

    it('returns null when the cache window has already expired', () => {
        expect(computeTtlPillState({ expiresAt: NOW - SECOND }, NOW)).toBeNull();
    });

    it('returns null when expiresAt equals now (boundary — no useful time left)', () => {
        expect(computeTtlPillState({ expiresAt: NOW }, NOW)).toBeNull();
    });

    it('reports "expiring" with seconds when under 30 seconds remain', () => {
        const pill = computeTtlPillState({ expiresAt: NOW + 12 * SECOND }, NOW);
        expect(pill?.state).toBe('expiring');
        expect(pill?.label).toBe('Cache: 12s left');
    });

    it('reports "soon" with seconds when between 30s and 2m remain', () => {
        const pill = computeTtlPillState({ expiresAt: NOW + 90 * SECOND }, NOW);
        expect(pill?.state).toBe('soon');
        expect(pill?.label).toBe('Cache: 90s left');
    });

    it('reports "fresh" with minutes between 2m and 1h', () => {
        const pill = computeTtlPillState({ expiresAt: NOW + 23 * MINUTE }, NOW);
        expect(pill?.state).toBe('fresh');
        expect(pill?.label).toBe('Cache: 23m left');
    });

    it('reports "fresh" with hours+minutes when over an hour remains', () => {
        const pill = computeTtlPillState({ expiresAt: NOW + (2 * HOUR) + (15 * MINUTE) }, NOW);
        expect(pill?.state).toBe('fresh');
        expect(pill?.label).toBe('Cache: 2h 15m left');
    });

    it('omits the minutes term when only whole hours remain', () => {
        const pill = computeTtlPillState({ expiresAt: NOW + 3 * HOUR }, NOW);
        expect(pill?.label).toBe('Cache: 3h left');
    });

    it('embeds primed token count in the tooltip when known', () => {
        const pill = computeTtlPillState({ expiresAt: NOW + 5 * MINUTE, cachedTokens: 95_000 }, NOW);
        expect(pill?.tooltip).toContain('95,000 tokens primed');
    });

    it('omits the token detail from the tooltip when no cached count is known', () => {
        const pill = computeTtlPillState({ expiresAt: NOW + 5 * MINUTE }, NOW);
        expect(pill?.tooltip).not.toContain('tokens primed');
    });
});
