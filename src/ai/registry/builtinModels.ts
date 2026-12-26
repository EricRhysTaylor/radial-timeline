import type { Capability, ModelInfo } from '../types';

const DEEP_CAPS: Capability[] = ['longContext', 'jsonStrict', 'reasoningStrong', 'highOutputCap'];
const FAST_CAPS: Capability[] = ['jsonStrict', 'streaming'];
const LOCAL_CAPS: Capability[] = ['jsonStrict'];

/*
 * Minimum-viable model catalog (2026-05-22).
 *
 * Policy: one top model per provider, plus a split where the speed/depth
 * tradeoff is genuinely a quality dimension (not cost).
 *
 * Amended 2026-08-21 — task fit is a quality dimension, and it varies BY
 * FEATURE. Onboarding makes bounded per-scene asks that a FAST-tier model
 * answers well; Inquiry reasons across a whole manuscript and needs DEEP.
 * A catalog holding only depth models therefore fails authors twice: it
 * prices a one-off whole-book job like a research task, and it offers no
 * correct answer for the cheap-and-bounded case. Anthropic accordingly
 * carries a BALANCED and a FAST entry alongside its depth models.
 *
 * This is NOT licence to add models for cheapness alone. A new entry must
 * answer a task-fit question the catalog cannot already answer, and it must
 * be paired with tier-driven suitability guidance in the UI — a model
 * offered without saying what it is unfit for is a trap, not a choice.
 *
 * Picker UX infrastructure stays intact so models can be re-added later
 * via the deliberate quarterly promotion process in
 * docs/engineering/standards/model-promotion.md.
 *
 * Adding a model is a replacement, not an accretion. Run
 * `npm run gates` after any change to keep the catalog contract test
 * and the model coverage gate happy.
 */
export const BUILTIN_MODELS: ModelInfo[] = [
    {
        // Current Anthropic depth model (released 2026-12-21, promoted the
        // same day, replacing Opus 5.5, which stays one generation back). Same
        // price as Opus 5.5: $4/$20 per MTok, cache write 5m $5 / 1h $8, cache
        // read $0.20 (0.05× input), 1M context / 128K output.
        // Request contract is Opus 5.5's (Anthropic's migration guide):
        //   - Thinking is ALWAYS ON: thinking:{type:'disabled'} and
        //     {type:'enabled'} both 400. thinkingAlwaysOn omits `thinking` and
        //     sends an explicit output_config.effort on every request.
        //   - Forced tool_choice ('any'/'tool') → 400; structured output uses
        //     output_config.format (json_schema), as on Fable.
        //   - temperature/top_p/top_k at non-default values → 400; assistant
        //     prefill → 400 (RT never prefills).
        // New on 5.6, for Opus and Sonnet:
        //   - Output that never matches the schema ends with HTTP 200 and
        //     stop_reason 'schema_enforcement_failed'. aiClient refuses that
        //     answer on the stop reason alone, even if its JSON reads as
        //     valid: it is asked again once (small requests) or rejected.
        // Opus 5.6 is a Covered Model (so are the Fable models; Sonnet 5.6 is
        // not): it needs 30-day data retention. An organization on standard
        // retention already meets that; one with a zero-retention agreement can
        // get a 400 and would use Opus 5.5.
        // Certified 2026-12-21: The Tidewater Ledger 7/7, 3/3 planted faults in
        // three Inquiry runs; Pride & Prejudice 7/7
        // (docs/audits/feature-certification/claude-opus-5-6.md).
        provider: 'anthropic',
        id: 'claude-opus-5-6',
        alias: 'claude-opus-5-6',
        label: 'Claude Opus 5.6',
        line: 'claude-opus',
        tier: 'DEEP',
        capabilities: [...DEEP_CAPS],
        personality: { reasoning: 10, writing: 10, determinism: 9 },
        contextWindow: 1_000_000,
        maxOutput: 128_000,
        releasedAt: '2026-12-21',
        status: 'stable',
        rollout: {
            channel: 'stable',
            status: 'stable',
            lane: 'default'
        },
        constraints: {
            supportsTemperature: false,
            supportsTopP: false,
            supportsAdaptiveThinking: true,
            thinkingAlwaysOn: true,
            requires30DayRetention: true
        }
    },
    {
        // Continuity model: the immediately-prior Opus (released 2026-09-21,
        // current from 2026-09-25 to 2026-12-21), kept one generation back so
        // authors mid-project aren't force-migrated. Auto-selection
        // (latest-stable) resolves to Opus 5.6; Opus 5.5 is an explicit opt-in
        // in the picker. Retire when a newer Opus promotes Opus 5.6 to N-1.
        // Same price and request contract as Opus 5.6 above, and not a Covered
        // Model, so it also serves zero-retention organizations.
        provider: 'anthropic',
        id: 'claude-opus-5-5',
        alias: 'claude-opus-5-5',
        label: 'Claude Opus 5.5',
        line: 'claude-opus',
        tier: 'DEEP',
        capabilities: [...DEEP_CAPS],
        personality: { reasoning: 10, writing: 10, determinism: 9 },
        contextWindow: 1_000_000,
        maxOutput: 128_000,
        releasedAt: '2026-09-21',
        status: 'stable',
        rollout: {
            channel: 'stable',
            status: 'stable',
            lane: 'default'
        },
        constraints: {
            supportsTemperature: false,
            supportsTopP: false,
            supportsAdaptiveThinking: true,
            thinkingAlwaysOn: true
        }
    },
    {
        // Premium always-on-thinking model on its own line ('claude-fable'),
        // deliberately kept OFF the 'stable' rollout channel: latest-stable
        // auto-selection (Pulse/Gossamer/Inquiry) reads channel === 'stable'
        // only, so it continues to resolve to Opus 5.6. Fable is a 'pro'-channel
        // entry — visible and pinnable in the picker, but never the silent
        // default. This matters because Fable costs 2× Opus ($8/$40 vs $4/$20
        // per MTok); it must be an explicit author choice.
        //
        // Request-shape facts (verified against Anthropic docs, mid-2026):
        //   - Thinking is ALWAYS ON and non-configurable — omit `thinking`
        //     entirely (any thinking:{...} shape → 400). Depth is set via
        //     output_config.effort (thinkingAlwaysOn constraint drives this).
        //   - Forced tool_choice is incompatible with active thinking, so
        //     structured output uses output_config.format (json_schema), not
        //     the forced-tool path used by Opus.
        //   - temperature/top_p rejected (same as Opus 4.7+).
        //   - Prompt-cache minimum prefix was 2048 tokens on Fable 5 (Anthropic
        //     lists 512 for Fable 5.2 as of 2026-11-15); cache TTLs 5m/1h
        //     unchanged, so existing cache_control plumbing carries.
        // All four facts verified via live smoke probe against claude-fable-5
        // on 2026-07-19 (basic effort request, output_config.format structured
        // output, 1h cache-prefix reuse, and the temperature/thinking.disabled
        // 400s). See anthropicApi.ts for the per-path probe notes.
        // Claude Fable 5.1 (2026-08-28) replaced Claude Fable 5 on this lane on
        // 2026-09-05: same tier, price, context, output cap, tokenizer, and
        // always-on thinking. Deltas that matter to RT: forced tool_choice
        // ('any' / 'tool') is now a hard 400 (the thinkingAlwaysOn path already
        // routes structured output through output_config.format, so nothing
        // changes here); cache reads fall to $0.25/MTok; thinking blocks are
        // bound to the producing model and conversation (RT never replays them).
        // Claude Fable 5.2 (2026-11-09) replaced Claude Fable 5.1 on this lane on
        // 2026-11-15: same tier, context, output cap, always-on thinking,
        // forced-tool_choice 400, sampling-parameter rule and 30-day retention
        // requirement (Anthropic's migration guide calls it mostly drop-in).
        // Deltas that matter to Radial Timeline: the price falls to $8/$40 per
        // MTok (cache writes $10 5m / $16 1h, cache reads $0.20); a request that
        // sends thinking blocks back after editing system, tools or earlier
        // messages is now a 400 (Radial Timeline never replays thinking blocks);
        // thinking tokens count toward max_tokens and a prompt line no longer
        // suppresses thinking, so a small max_tokens can end before any text.
        // Verified against Anthropic's Fable 5.2 overview, migration guide and
        // pricing pages on 2026-11-15. Smoke-tested against the live API on
        // 2026-11-17 (`npm run smoke-model`): PASS first call, HTTP 200,
        // stop_reason end_turn, {"ok": true} via output_config.format; 222
        // input / 9 output tokens, 0 thinking tokens at effort medium.
        // Feature certification on The Tidewater Ledger, 2026-11-17: PASS 7/7,
        // $1.49, Inquiry found 3/3 planted faults (commit b33807e6). Pride &
        // Prejudice, 2026-11-17: 6/7, $8.92 — one Synopsis ran 31 words over
        // the 30-word cap; Gossamer and Inquiry each paid the 1h cache-write
        // rate on ~240k tokens. Summary rerun on Pride & Prejudice after the
        // Synopsis fix (145e7662), 2026-11-19: both cases PASS (Synopsis 30
        // and 27 words), so the book is 7/7 (docs/audits/feature-certification/
        // claude-fable-5-2.md).
        provider: 'anthropic',
        id: 'claude-fable-5-2',
        alias: 'claude-fable-5-2',
        label: 'Claude Fable 5.2',
        line: 'claude-fable',
        tier: 'DEEP',
        capabilities: [...DEEP_CAPS],
        personality: { reasoning: 10, writing: 10, determinism: 9 },
        contextWindow: 1_000_000,
        maxOutput: 128_000,
        releasedAt: '2026-11-09',
        status: 'stable',
        rollout: {
            channel: 'pro',
            status: 'stable',
            lane: 'pro'
        },
        constraints: {
            supportsTemperature: false,
            supportsTopP: false,
            supportsAdaptiveThinking: true,
            thinkingAlwaysOn: true,
            requires30DayRetention: true
        }
    },
    {
        // Mid-tier Anthropic model: Claude Sonnet 5.6 (released and promoted
        // 2026-12-21, replacing Sonnet 5.5; no continuity slot on this lane).
        // Same price: $2/$10 per MTok, cache write 5m $2.50 / 1h $4, cache read
        // $0.10 (0.05x input), 1M context / 128K output. BALANCED: strong
        // enough for Inquiry, and the default recommendation for
        // whole-manuscript onboarding.
        // Request contract is Sonnet 5.5's, on the always-on path (as Opus 5.6):
        //   - Forced tool_choice ('any'/'tool') → 400, so structured output
        //     must use output_config.format (json_schema).
        //   - thinking:{type:'disabled'} and {type:'enabled'} → 400;
        //     thinkingAlwaysOn omits `thinking` and sends an explicit
        //     output_config.effort.
        //   - temperature/top_p/top_k at non-default values → 400.
        //   - stop_reason 'schema_enforcement_failed': see Opus 5.6 above.
        // It thinks longer than Sonnet 5.5, so a run costs more at the same
        // per-token price. Certified 2026-12-21: The Tidewater Ledger 7/7, 3/3
        // planted faults in three Inquiry runs (Sonnet 5.5 found 3, 2 and 2);
        // Pride & Prejudice 7/7
        // (docs/audits/feature-certification/claude-sonnet-5-6.md).
        // No releasedAt, deliberately (as Sonnet 5.5 had none): latest-stable
        // auto-selection sorts the 'stable' channel newest-first, and Sonnet
        // 5.6 came out the same day as Opus 5.6, so dating it could make Sonnet
        // the silent Anthropic default. Sonnet is an explicit pick.
        provider: 'anthropic',
        id: 'claude-sonnet-5-6',
        alias: 'claude-sonnet-5-6',
        label: 'Claude Sonnet 5.6',
        line: 'claude-sonnet',
        tier: 'BALANCED',
        capabilities: [...DEEP_CAPS, 'streaming'],
        personality: { reasoning: 9, writing: 9, determinism: 9 },
        contextWindow: 1_000_000,
        maxOutput: 128_000,
        status: 'stable',
        rollout: {
            channel: 'stable',
            status: 'stable',
            lane: 'default'
        },
        constraints: {
            supportsTemperature: false,
            supportsTopP: false,
            supportsAdaptiveThinking: true,
            thinkingAlwaysOn: true
        }
    },
    {
        // Economy tier: Claude Haiku 5.5 (released 2026-10-07, promoted
        // 2026-10-12, replacing Haiku 4.5; no continuity slot on this lane).
        // The cheapest route through a bounded whole-manuscript job such as
        // onboarding: $0.10/$0.50 per MTok, cache write 5m $0.125 / 1h $0.20,
        // cache read $0.01; above 100K input tokens $0.50/$2.50. 1M context /
        // 128K output. Deliberately NOT given `longContext` or
        // `reasoningStrong` until a full Gossamer + Inquiry certification
        // proves them; FAST tier is the signal that carries that warning.
        // Request contract differs from Opus and Sonnet 5.6 (verified against
        // platform.claude.com/docs/en/models/haiku-5-5 and a live
        // GET /v1/models/claude-haiku-5-5, 2026-10-12):
        //   - Adaptive thinking is ON by default when `thinking` is omitted;
        //     thinking:{type:'disabled'} is accepted, so RT's non-thinking
        //     paths send it explicitly (thinkingDefaultsOn). {type:'enabled'}
        //     with budget_tokens → 400.
        //   - Forced tool_choice ('any'/'tool') IS accepted (the response
        //     opens with the tool call, no thinking block), so structured
        //     output keeps the forced-tool path.
        //   - temperature/top_p/top_k at non-default values → 400; assistant
        //     prefill → 400 even with thinking off (RT never prefills).
        //   - Refusals return stop_reason 'refusal' with no server-side
        //     fallback. Prompt-cache minimum prefix is 512 tokens.
        // No releasedAt, deliberately (as Sonnet 5.6): latest-stable
        // auto-selection sorts the 'stable' channel newest-first, and Haiku
        // would become the silent Anthropic default whenever it is dated after the
        // current Opus. Haiku is an explicit pick.
        provider: 'anthropic',
        id: 'claude-haiku-5-5',
        alias: 'claude-haiku-5-5',
        label: 'Claude Haiku 5.5',
        line: 'claude-haiku',
        tier: 'FAST',
        capabilities: [...FAST_CAPS],
        personality: { reasoning: 7, writing: 7, determinism: 8 },
        contextWindow: 1_000_000,
        maxOutput: 128_000,
        status: 'stable',
        rollout: {
            channel: 'stable',
            status: 'stable',
            lane: 'default'
        },
        constraints: {
            supportsTemperature: false,
            supportsTopP: false,
            supportsAdaptiveThinking: true,
            thinkingDefaultsOn: true
        }
    },
    {
        // GPT-6.2 Sol: default OpenAI model (out by 2026-11-17, promoted
        // 2026-12-11, replacing GPT-6.1 Sol, which had replaced GPT-6 Sol on
        // 2026-10-01). Same price as 6.1 Sol: $2/$10 per MTok, cached input
        // $0.10, 30-minute cache write $2.50; above 272K input, input and
        // cache rates double and output is 1.5x. Request contract per
        // developers.openai.com/api/docs/models/gpt-6.2-sol (read 2026-12-11):
        // Responses, Chat Completions and Batch; reasoning effort (`none` is
        // rejected; editorial tasks request high effort); provider-managed
        // sampling; structured outputs, function calling, prompt caching;
        // 1.05M context (922K max input) / 128K output; cutoff 2026-06-01.
        provider: 'openai',
        id: 'gpt-6.2-sol',
        alias: 'gpt-6.2-sol',
        label: 'GPT-6.2 Sol',
        line: 'gpt-6',
        tier: 'BALANCED',
        capabilities: [...DEEP_CAPS, 'toolCalling', 'functionCalling'],
        personality: { reasoning: 10, writing: 9, determinism: 9 },
        contextWindow: 1050000,
        maxOutput: 128000,
        releasedAt: '2026-11-17',
        status: 'stable',
        rollout: {
            channel: 'stable',
            status: 'stable',
            lane: 'default'
        },
        constraints: {
            supportsTemperature: false,
            supportsTopP: false,
            supportsReasoningEffort: true,
            preferredOpenAiEndpoint: 'responses'
        }
    },
    {
        // GPT-6.2 Astra: OpenAI's premium model (promoted 2026-12-11,
        // replacing GPT-6 Astra; developers.openai.com/api/docs/models/
        // gpt-6.2-astra, read 2026-12-11). $8/$40 per MTok, cached input
        // $0.40, 30-minute cache write $10 (GPT-6 Astra: $10/$50, $1, $12.50);
        // the same 272K long-context rule as Sol. Same request contract as Sol
        // and Luna at 4x Sol's price, so it sits on the 'pro' channel: visible
        // and pinnable, auto-selected only under the latestPro policy, never
        // the silent default. Its own line so Sol and Luna (line 'gpt-6') stay
        // within the two-per-line cap. 1.05M context (922K max input) / 128K
        // output; cutoff 2026-05-18.
        provider: 'openai',
        id: 'gpt-6.2-astra',
        alias: 'gpt-6.2-astra',
        label: 'GPT-6.2 Astra',
        line: 'gpt-6-pro',
        tier: 'DEEP',
        capabilities: [...DEEP_CAPS, 'toolCalling', 'functionCalling'],
        personality: { reasoning: 10, writing: 10, determinism: 9 },
        contextWindow: 1050000,
        maxOutput: 128000,
        releasedAt: '2026-11-17',
        status: 'stable',
        rollout: {
            channel: 'pro',
            status: 'stable',
            lane: 'pro'
        },
        constraints: {
            supportsTemperature: false,
            supportsTopP: false,
            supportsReasoningEffort: true,
            preferredOpenAiEndpoint: 'responses'
        }
    },
    {
        // Economy model on the gpt-6 line: GPT-6 Luna (released 2026-09-22,
        // replacing GPT-5.6 Luna). developers.openai.com/api/docs/models/gpt-6-luna:
        // $0.10/$0.50, cached input $0.01, 1.05M context, 128K output,
        // reasoning effort, structured outputs, prompt caching — the same
        // request contract as Sol. FAST tier is the signal that it is the
        // economy choice, as Haiku 5.5 and Gemini Flash are for their
        // providers. Auto-selection resolves to Sol; Luna is an explicit pick.
        // Dated before Sol (6.2 Sol: 2026-11-17) so the newest-on-line sort
        // always resolves to Sol.
        provider: 'openai',
        id: 'gpt-6-luna',
        alias: 'gpt-6-luna',
        label: 'GPT-6 Luna',
        line: 'gpt-6',
        tier: 'FAST',
        capabilities: [...DEEP_CAPS, 'toolCalling', 'functionCalling'],
        personality: { reasoning: 7, writing: 7, determinism: 8 },
        contextWindow: 1050000,
        maxOutput: 128000,
        releasedAt: '2026-09-21',
        status: 'stable',
        rollout: {
            channel: 'stable',
            status: 'stable',
            lane: 'default'
        },
        constraints: {
            supportsTemperature: false,
            supportsTopP: false,
            supportsReasoningEffort: true,
            preferredOpenAiEndpoint: 'responses'
        }
    },
    {
        // Gemini 4 Carbon (GA 2026-11-10, promoted 2026-11-15, replacing
        // Gemini 4 Argon on the depth lane; Argon had replaced Gemini 3.1 Pro
        // Preview on 2026-10-13). aistudio.google.com/docs/models/
        // gemini-4-carbon + /whats-new-gemini-4-carbon: 1,048,576 tokens shared
        // by input, thinking and output; 65,536 output per synchronous request.
        // Google's migration note from Argon: no request schema changes, same
        // per-token price. Carbon is Google's strongest reasoning model and
        // Argon its efficient sibling: Carbon spends more thinking tokens per
        // turn, so per-request cost and latency are higher, and Google
        // recommends a maxOutputTokens of at least 32,768 because thinking
        // shares that limit. Verified against Google's pages on 2026-11-15.
        // Smoke-tested against the live API on 2026-11-17 (`npm run
        // smoke-model`): PASS, HTTP 200, finishReason STOP, {"ok": true} via
        // responseSchema; 206 prompt / 21 output tokens, no thinking tokens
        // reported at maxOutputTokens 1024. Feature certification on The
        // Tidewater Ledger, 2026-11-17: PASS 7/7, $0.32, Inquiry found 2/3
        // planted faults, missed death-month (commit b33807e6). Pride &
        // Prejudice, 2026-11-17: PASS 7/7, $1.01; Inquiry took 219 s
        // (docs/audits/feature-certification/gemini-4-carbon.md).
        // Request-shape facts (unchanged from Argon):
        //   - Explicit caching (cachedContents) is NOT supported; implicit
        //     caching is on for prompts >= 4,096 tokens at 95% off. RT skips
        //     the cache manager and reads hits from cachedContentTokenCount.
        //   - temperature/top_p/top_k are ignored; sampling is provider-managed.
        //   - thinking_level low/medium/high, default medium; editorial
        //     tasks request high effort. maxOutputTokens caps thinking + answer together.
        // No releasedAt: Gemini 4 Hydrogen stays the Google latest-stable
        // default (the depth lane is an explicit pick, as 3.1 Pro was).
        // Standard pricing since 2026-12-01 (the launch price ended); see pricing.json.
        // From 2027-01-12 Google bills a write to the implicit cache at 1.25×
        // input on every Gemini 4 model (Google AI Studio notice, 2026-12-10).
        // A request may opt out with cacheControl: { mode: 'OFF' }. The live
        // API accepted it on 2026-12-10 (`npm run smoke-model`: PASS, HTTP
        // 200, on Carbon and Hydrogen; an unknown mode returns 400).
        // supportsCacheWriteOptOut lets the adapter send it. From that date
        // it goes on every request (modelCacheSwitchedOff; Eric, 2026-12-10):
        // a live test read none of 13 repeated prompts back from the cache,
        // so a paid write would buy nothing.
        provider: 'google',
        id: 'gemini-4-carbon',
        alias: 'gemini-4-carbon',
        label: 'Gemini 4 Carbon',
        line: 'gemini-pro',
        tier: 'DEEP',
        capabilities: ['longContext', 'jsonStrict', 'reasoningStrong', 'highOutputCap', 'streaming'],
        personality: { reasoning: 9, writing: 8, determinism: 8 },
        contextWindow: 1048576,
        maxOutput: 65536,
        status: 'stable',
        constraints: {
            cacheVsCitationsExclusive: true,
            supportsTemperature: false,
            supportsTopP: false,
            supportsExplicitCache: false,
            supportsReasoningEffort: true,
            supportsCacheWriteOptOut: true
        }
    },
    {
        // Gemini 4 Hydrogen (GA 2026-11-12, promoted 2026-11-17, replacing
        // Gemini 3.8 Flash on the speed lane; Google lines have no continuity
        // slot, so 3.8 Flash retired in the same change). Google's "What's new
        // in Gemini 4 Hydrogen" page recommends it as the upgrade from 3.8
        // Flash. aistudio.google.com/docs/models/gemini-4-hydrogen: 1,048,576
        // tokens shared by input, thinking and output; 65,536 output per
        // synchronous request. $1.50 / $7.50 per MTok, cached input $0.075 —
        // the same as 3.8 Flash's standard rate, with no launch promo.
        // Request-shape deltas from 3.8 Flash, each a place a past onboarding
        // broke:
        //   - Explicit caching (cachedContents) is NOT supported; implicit
        //     caching is on for prompts >= 4,096 tokens at 95% off. 3.8 Flash
        //     used explicit caches, so supportsExplicitCache: false moves this
        //     lane off the cache manager, as for Carbon.
        //   - temperature/top_p/top_k: in-range values are ignored, out-of-range
        //     values 400. The Google family regex in modelRequestProfiles.ts
        //     (2.5 / 3.x) does not match gemini-4-*, so the constraints below
        //     carry the sampling facts.
        //   - thinking_level low/medium/high/xhigh, default HIGH (3.8 Flash
        //     defaulted to medium); 'minimal' returns an error. The plugin requests
        //     high for editorial tasks. The high default can mean more output
        //     tokens and latency per call than 3.8 Flash. maxOutputTokens caps
        //     thinking and answer together.
        //   - Thought signatures in client-managed histories must be returned
        //     unchanged (the plugin sends single-turn requests).
        // releasedAt keeps Hydrogen the Google latest-stable default, as 3.8
        // Flash was; Carbon stays undated. Verified against Google's model,
        // what's-new, pricing, changelog and deprecations pages on 2026-11-17.
        // Smoke-tested against the live API on 2026-11-19 (`npm run
        // smoke-model`): PASS, HTTP 200, finishReason STOP; 206 prompt / 21
        // output / 178 thinking tokens. Feature certification on The Tidewater
        // Ledger, 2026-11-19: PASS 7/7, $0.31, Inquiry found 2/3 planted
        // faults, missed death-month; one Summary ran 9 words against a
        // 200-word target. Pride & Prejudice, 2026-11-19: PASS 7/7, $0.81,
        // Summaries 238 and 247 words (docs/audits/feature-certification/
        // gemini-4-hydrogen.md).
        // Paid cache writes from 2027-01-12 and the cacheControl opt-out: as
        // for Carbon above.
        provider: 'google',
        id: 'gemini-4-hydrogen',
        alias: 'gemini-4-hydrogen',
        label: 'Gemini 4 Hydrogen',
        line: 'gemini-flash',
        tier: 'FAST',
        capabilities: ['longContext', 'jsonStrict', 'reasoningStrong', 'highOutputCap', 'streaming'],
        personality: { reasoning: 8, writing: 8, determinism: 8 },
        contextWindow: 1048576,
        maxOutput: 65536,
        releasedAt: '2026-11-12',
        status: 'stable',
        constraints: {
            cacheVsCitationsExclusive: true,
            supportsTemperature: false,
            supportsTopP: false,
            supportsExplicitCache: false,
            supportsReasoningEffort: true,
            supportsCacheWriteOptOut: true
        }
    },
    {
        provider: 'ollama',
        id: 'llama3',
        alias: 'ollama-llama3',
        label: 'Ollama Llama 3',
        line: 'ollama-llama',
        tier: 'LOCAL',
        capabilities: [...LOCAL_CAPS],
        personality: { reasoning: 6, writing: 6, determinism: 5 },
        contextWindow: 32000,
        maxOutput: 4000,
        status: 'stable'
    },
    {
        provider: 'ollama',
        id: 'local-model',
        alias: 'ollama-local-model',
        label: 'Local Model',
        line: 'ollama-local',
        tier: 'LOCAL',
        capabilities: [...LOCAL_CAPS],
        personality: { reasoning: 5, writing: 5, determinism: 4 },
        contextWindow: 32000,
        maxOutput: 4000,
        status: 'stable'
    },
    {
        provider: 'none',
        id: 'none',
        alias: 'none',
        label: 'None',
        tier: 'FAST',
        capabilities: [...FAST_CAPS],
        personality: { reasoning: 0, writing: 0, determinism: 10 },
        contextWindow: 0,
        maxOutput: 0,
        status: 'legacy'
    }
];

export function findBuiltinByAlias(alias: string): ModelInfo | undefined {
    return BUILTIN_MODELS.find(model => model.alias === alias);
}

export function findBuiltinByProviderModel(provider: ModelInfo['provider'], modelId: string): ModelInfo | undefined {
    return BUILTIN_MODELS.find(model => model.provider === provider && model.id === modelId);
}
