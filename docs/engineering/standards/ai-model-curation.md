# AI Model Curation Standard

Adding a provider model is an API integration, not a registry-only update.

**Read [`model-promotion.md`](model-promotion.md) first.** That document defines *when* a model is allowed to enter the catalog at all. This document defines *how* to add it once promotion has been approved. Adding a model that doesn't pass the promotion policy is not allowed even if the curation checklist below is met.

## The discipline

Every provider has quirks. They publish their own API references that name exactly which parameters each model accepts, deprecates, or constrains. **Reading those docs is step one, every time.** The Anthropic Opus 4.7 / Gemini 3.5 Flash failures both came from skipping this step and transcribing assumptions from older models instead.

## New Model Checklist

When promotion is approved for `<provider>/<model>`:

### 1. Read the provider's official API reference for this specific model

- **Anthropic** — https://docs.anthropic.com/en/docs/about-claude/models
- **OpenAI** — https://platform.openai.com/docs/models
- **Google** — https://ai.google.dev/gemini-api/docs/models

Note specifically:
- Which sampling parameters are accepted (`temperature`, `top_p`) — these change between model generations, especially for thinking-capable models
- Which thinking / reasoning controls exist (`thinking_budget`, `reasoning_effort`, `thinkingConfig`)
- Citation / structured-output / cache APIs and any model-specific constraints. **Structured-output mode is now constraint-dependent**, not one-size-fits-all: models with a forced-tool-compatible request use `record_structured_response` + `tool_choice` (Opus 4.8/4.7), but always-on-thinking models (`constraints.thinkingAlwaysOn`, e.g. Claude Fable 5) cannot use a forced `tool_choice` and must use `output_config.format` (json_schema) instead — the JSON then arrives in a text block. Note which one the model requires and set the constraint flags accordingly (`supportsAdaptiveThinking`, `thinkingAlwaysOn`)
- Context window, output budget, and any long-context tier thresholds
- Pricing (input, output, cache-read, cache-write where applicable)

If the docs disagree with what an older sibling model accepted, **the docs win**. Do not transcribe from the previous model entry's profile.

### 2. Update all four sources in lockstep

The promotion is atomic — these all change in the same PR:

- `src/ai/registry/builtinModels.ts` — add the new model, remove the entry it replaces
- `src/ai/registry/modelRequestProfiles.ts` — declare exactly the parameters from step 1; add a per-model override if it deviates from the provider default
- `scripts/models/pricing.json` — pricing entry: input/output, cache read/write/storage, long-context thresholds, promo, and a `note` with the verified source and date. It is the only price table: the plugin bundles it at build time and fetches its live copy from `main`, so never add prices anywhere else. A price the provider has announced for a date goes in the row's `scheduled` list (`effectiveFrom` plus the rates that change); the plugin switches on that date by its own clock, so the row is right before and after with no release on the day. `effectiveFrom` is a date and time with its time zone (`2027-01-12T00:00:00Z`); when the provider names a day and no hour, use the earliest instant that day could start on the provider's clocks. A model that can switch its cache off (`supportsCacheWriteOptOut`, the Gemini 4 models) sends every request with the cache off while its row has a cache-write rate above 0 in force, so the dated write rate is also the switch (`modelCacheSwitchedOff`). Never delete a `scheduled` list to undo it: a plugin that bundled the list keeps applying it under a live row that does not name it (so an old saved copy of the table cannot switch a charge off). To cancel a dated change, write `"scheduled": []`. To correct its rate, edit the dated entry, and leave the entry in place after its date. A row with a `longContext` tier or a `promo` cannot carry `scheduled`; the parser and `npm run validate:pricing` refuse it. Released versions from before `scheduled` existed (8.10.0 and earlier) ignore it
- `scripts/models/registry.json` — drift-snapshot reference (the picker reads `BUILTIN_MODELS` directly via `getPickerModelsForProvider`; there is no separate `src/data/aiModels.ts`)

### 3. Run one real call with the full RT parameter set

```
npm run smoke-model -- --provider <anthropic|openai|google> --model <model-id>
```

Required env vars: `ANTHROPIC_API_KEY`, `OPENAI_API_KEY`, or `GEMINI_API_KEY`.

**Which key.** Every smoke, certification and model-list run on the Mac uses the test keys, so test spend is counted on its own in the Anthropic Console and on the business expenses dashboard. For Anthropic that is the keychain item `anthropic-test-key` (Console name "RT model tests"). Never use `anthropic-api-key`, which belongs to the Community's edge functions. The OpenAI and Gemini keys (`openai-api-key`, `gemini-api-key`) are already used only by these scripts. No key is exported to the shell, so read it for the one command:

```
ANTHROPIC_API_KEY=$(security find-generic-password -s anthropic-test-key -a rt-llc -w) npm run smoke-model -- --provider anthropic --model <model-id>
```

The smoke sends a tiny Inquiry-shaped request including every parameter we use in production (temperature, top_p, thinking budget where applicable, JSON schema, system prompt, user prompt). One HTTP call. The provider's response is ground truth.

### 4. If the smoke fails, read the error and fix the profile

A 4xx response names the offending parameter. Update `modelRequestProfiles.ts` to mark that parameter unsupported for this model. Re-run the smoke. Repeat until it passes.

Do not skip this step. Do not assume the older sibling model's profile is correct. Do not invent fallback paths in the sanitizer to paper over a wrong profile.

### 5. Certify the features on the model onboarding test vault

```
RT_CERT_PROVIDER=<provider> RT_CERT_MODEL=<model-id> npm run certify:features
```

Runs Pulse, Summary and Synopsis, Gossamer, Inquiry, Date audit and Runtime estimates through the production builders and validators on *The Tidewater Ledger* (`tests/fixtures/model-onboarding`): a small, unpublished novella with planted faults, so a run costs cents and Inquiry cannot answer from memory. The report in `docs/audits/feature-certification/` records spend and which planted faults Inquiry found; compare it with the incumbent's report. Before a release, also run the full Pride & Prejudice book for the long-context paths. To click through the features in Obsidian, `npm run model-vault:reset` gives a fresh copy of the vault (see the fixture README).

Manuscript import has a separate, opt-in check against the 61-chapter *Pride & Prejudice* certification vault. Set the test key as above and run with the same book as the existing report.

```sh
RT_CERT_PROVIDER=anthropic RT_CERT_MODEL=claude-haiku-5-5 \
RT_CERT_VAULT="/path/to/Obsidian Vault AI Certification" RT_CERT_BOOK="Pride & Prejudice" \
RT_CERT_FEATURES=onboarding npm run certify:features
```

The import check hides chapter headings and metadata, checks unmarked scene transitions, surveys the book with the standard 30 openings, reads four chapters and builds one character and one place profile. Review the returned details in the JSON report. Each Haiku request must have thinking disabled. Only a complete pass qualifies for import. A run against a different book replaces the existing report.

### 6. Run `CI=true npm run gates` — all gates must pass

The catalog dispatch contract test auto-iterates `BUILTIN_MODELS` so the new model is exercised through the sanitizer immediately. The model coverage gate enforces cross-file consistency.

## No Silent Compatibility

Do not rely on provider rejection to discover unsupported parameters in production. The sanitizer must strip unsupported fields before dispatch, and adapter-level guards must prevent direct legacy calls from bypassing the sanitizer.

Do not silently fall back to a heuristic when a provider call fails. Per [`code-doctrine.md`](code-doctrine.md) §2 and [`inquiry-critical-path-rules.md`](inquiry-critical-path-rules.md) §8: throw, surface the error, show "unavailable" — never substitute a fabricated number labeled as authoritative.

Do not clear release-watch alerts for a new model until smoke passes, all gates pass, and the model has been exercised on a real corpus.

## See also

- [`model-promotion.md`](model-promotion.md) — when a model is allowed to enter the catalog
- [`code-doctrine.md`](code-doctrine.md) — § Prefer One Canonical Path, § Fail Clearly Instead of Falling Back
- [`inquiry-critical-path-rules.md`](inquiry-critical-path-rules.md) — capabilities, fallback, and silent-substitution rules on the AI critical path
