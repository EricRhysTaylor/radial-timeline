import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { BUILTIN_MODELS } from '../../ai/registry/builtinModels';

describe('AI settings models table', () => {
    it('does not render a manual AI model update control in advanced diagnostics', () => {
        const source = readFileSync(resolve(process.cwd(), 'src/settings/sections/AiSection.ts'), 'utf8');
        expect(source.includes("setName('AI model updates')")).toBe(false);
        expect(source.includes("setButtonText('Update AI models')")).toBe(false);
        expect(source.includes('Last updated:')).toBe(false);
        expect(source.includes('Refresh availability')).toBe(false);
        expect(source.includes('Remote model registry')).toBe(false);
        expect(source.includes("text: 'Models'")).toBe(false);
        expect(source.includes('computeRecommendedPicks')).toBe(false);
    });

    it('keeps AI Strategy to provider and model controls, with no Access tier', () => {
        const source = readFileSync(resolve(process.cwd(), 'src/settings/sections/AiSection.ts'), 'utf8');
        expect(source.includes("setName(t('settings.ai.provider.name'))")).toBe(true);
        expect(source.includes("setName(t('settings.ai.modelOverride.name'))")).toBe(true);
        expect(source.includes('accessTier')).toBe(false);
        expect(source.includes('aiAccessProfile')).toBe(false);
        expect(source.includes(".setName('Thinking Style')")).toBe(false);
    });

    it('does not render duplicate AI Features container beneath AI Strategy', () => {
        const source = readFileSync(resolve(process.cwd(), 'src/settings/sections/AiSection.ts'), 'utf8');
        expect(source.includes('AI Features in Radial Timeline')).toBe(false);
        expect(source.includes('ert-ai-features-section')).toBe(false);
    });

    it('locks gossamer to bodies-only with no evidence mode dropdown', () => {
        const source = readFileSync(resolve(process.cwd(), 'src/settings/sections/AiSection.ts'), 'utf8');
        const previewSource = readFileSync(resolve(process.cwd(), 'src/settings/sections/aiSettingsPreview.ts'), 'utf8');
        // No gossamer evidence mode dropdown exists
        expect(source.includes('gossamerEvidenceDropdown')).toBe(false);
        expect(source.includes('GossamerEvidencePreference')).toBe(false);
        expect(source.includes('getGossamerEvidencePreference')).toBe(false);
        // Composition copy confirms bodies-only (helpers extracted to aiSettingsPreview.ts)
        expect(previewSource.includes("t('ui.aiSettingsPreview.scenesCapacityLine', { count: formatInquiryCount(sceneCount)")).toBe(true);
        expect(previewSource.includes("t('ui.aiSettingsPreview.outlineNone')")).toBe(true);
        expect(previewSource.includes("t('ui.aiSettingsPreview.referenceNone')")).toBe(true);
    });

    it('pulses the preview card for exactly as long as a check is in flight', () => {
        const source = readFileSync(resolve(process.cwd(), 'src/settings/sections/AiSection.ts'), 'utf8');
        const css = readFileSync(resolve(process.cwd(), 'src/styles/rt-ui.css'), 'utf8');

        // A ten-second local probe with no motion reads as a hung panel.
        expect(source.includes("cls: 'ert-ai-resolved-preview-busy ert-settings-hidden'")).toBe(true);
        expect(source.includes("const busy = routingUiRunCount > 0 || providerKeyStates[activeProvider] === 'checking';")).toBe(true);
        // Wrapped so the dots stop on the failure path, not only on success.
        expect(source.includes('await runRefreshRoutingUi();')).toBe(true);
        expect(source.includes('routingUiRunCount -= 1;')).toBe(true);
        // The hidden utility shares this rule's specificity and is declared
        // first, so an unqualified display would strand the dots on screen.
        expect(css.includes('.ert-ai-resolved-preview-busy:not(.ert-settings-hidden)')).toBe(true);
        expect(css.includes('@keyframes ert-ai-preview-busy-pulse')).toBe(true);
        expect(css.includes('@media (prefers-reduced-motion: reduce)')).toBe(true);
    });

    it('renders active model preview with author-facing pill signals only', () => {
        const source = readFileSync(resolve(process.cwd(), 'src/settings/sections/AiSection.ts'), 'utf8');
        expect(source.includes("t('settings.ai.preview.kicker')")).toBe(false); // no PREVIEW label over the readout
        expect(source.includes('resolvePreviewSignals')).toBe(true);
        expect(source.includes('resolveDisplayModelForLatestAlias')).toBe(true);
        expect(source.includes('displayModel: selected')).toBe(true);
        expect(source.includes('getResolvedModelId')).toBe(true);
        expect(source.includes("t('ui.aiSection.idPending'")).toBe(true);
        expect(source.includes('Context · Single-pass at this corpus')).toBe(true);
        expect(source.includes('Automatic Packaging')).toBe(false);
        expect(source.includes('Manual Selection')).toBe(false);
        expect(source.includes('Availability ·')).toBe(false);
        expect(source.includes('API lane ·')).toBe(false);
        expect(source.includes('provider-supported, not integrated')).toBe(false);
        expect(source.includes('Grounded/tool attribution')).toBe(false);
        expect(source.includes('Best for')).toBe(false);
    });

    it('keeps the model preview session certificate scoped and freshly read', () => {
        const source = readFileSync(resolve(process.cwd(), 'src/settings/sections/AiSection.ts'), 'utf8');
        expect(source.includes('const getInquirySessionStoreSnapshot = (): InquirySessionStore => new InquirySessionStore(plugin);')).toBe(true);
        expect(source.includes('getLatestSessionForEngineInScope(context.provider, context.modelId, currentCorpus.scope)')).toBe(true);
        expect(source.includes('scope: currentCorpus?.scope')).toBe(true);
        expect(source.includes("t('ui.aiSection.runCompletedAt', { scope: latestScopeLabel")).toBe(true);
        expect(source.includes('Latest Inquiry run completed at')).toBe(false);
    });

    it('the catalog has no "*-latest" alias entries after the 2026-05-22 trim', () => {
        // The latest-alias display fallback in modelResolver.ts still
        // handles "*-latest" strings if a provider returns one, but no
        // BUILTIN_MODELS entry currently carries that shape. When a
        // future model is promoted via the deliberate promotion process
        // (see docs/engineering/standards/model-promotion.md), update
        // this assertion to enumerate the latest aliases it adds.
        const latestAliases = BUILTIN_MODELS
            .filter(model => model.id.includes('latest') || model.alias.includes('latest'))
            .map(model => model.alias);
        expect(latestAliases).toEqual([]);
    });

    it('does not carry forward legacy reasoning-depth comparator copy', () => {
        const source = readFileSync(resolve(process.cwd(), 'src/settings/sections/AiSection.ts'), 'utf8');
        expect(source.includes('resolveReasoningDepthComparator')).toBe(false);
        expect(source.includes('Reasoning depth')).toBe(false);
        expect(source.includes('GPT-5.4 < GPT-5.4 Pro')).toBe(false);
    });

    it('does not carry forward legacy context-window comparison copy', () => {
        const source = readFileSync(resolve(process.cwd(), 'src/settings/sections/AiSection.ts'), 'utf8');
        expect(source.includes('OPENAI_CONTEXT_WINDOW = 1_050_000')).toBe(false);
        expect(source.includes('GOOGLE_CONTEXT_WINDOW = 1_048_576')).toBe(false);
        expect(source.includes('Context compare · OpenAI')).toBe(false);
    });

    it('does not render inquiry advisory UI in AI Strategy settings', () => {
        const source = readFileSync(resolve(process.cwd(), 'src/settings/sections/AiSection.ts'), 'utf8');
        expect(source.includes('presentInquiryAdvisory')).toBe(false);
        expect(source.includes('renderInquiryAdvisoryReasonLine')).toBe(false);
        expect(source.includes('renderInquiryAdvisoryExampleLines')).toBe(false);
        expect(source.includes('Inquiry Advisor')).toBe(false);
        expect(source.includes('Suggested engine ·')).toBe(false);
        expect(source.includes('Current engine:')).toBe(false);
        expect(source.includes('Corpus estimate:')).toBe(false);
        expect(source.includes('Snapshot captured:')).toBe(false);
    });

    it('removes inquiry advisory handoff plumbing from settings rendering', () => {
        const source = readFileSync(resolve(process.cwd(), 'src/settings/sections/AiSection.ts'), 'utf8');
        expect(source.includes('renderInquiryAdvisoryBanner(')).toBe(false);
        expect(source.includes('consumeInquiryAdvisoryHandoffContext')).toBe(false);
        expect(source.includes('clearInquiryAdvisoryHandoffContext')).toBe(false);
        expect(source.includes('params.addAiRelatedElement(inquiryAdvisoryFrame);')).toBe(false);
    });

    it('keeps Local LLM configuration conditional while Local status stays visible for the Local provider', () => {
        const source = readFileSync(resolve(process.cwd(), 'src/settings/sections/AiSection.ts'), 'utf8');
        expect(source.includes('const showLocalLlmStatusDetails = isOllama;')).toBe(true);
        expect(source.includes("const showLocalLlmConfigDetails = isOllama && getLocalLlmConfigurationMode() === 'custom';")).toBe(true);
        expect(source.includes("localLlmConfigSectionEl.toggleClass('ert-settings-hidden', !showLocalLlmConfigDetails);")).toBe(true);
        expect(source.includes("localLlmStatusSectionEl.toggleClass('ert-settings-hidden', !showLocalLlmStatusDetails);")).toBe(true);
        // "What gets sent to the AI" hides while the key is blocked; Local keeps the payload cards and drops the cloud pricing table.
        expect(source.includes("largeHandlingSection.toggleClass('ert-settings-hidden', payloadVisibility.cloudKeyBlocked);")).toBe(true);
        expect(source.includes("capacityGrid.toggleClass('ert-settings-hidden', !corpus);")).toBe(true);
        expect(source.includes("costEstimateSection.toggleClass('ert-settings-hidden', !corpus || payloadVisibility.isOllama);")).toBe(true);
    });

    it('keeps the key and the limits in a folded Advanced card that every Local setup sees and failed checks open', () => {
        const source = readFileSync(resolve(process.cwd(), 'src/settings/sections/AiSection.ts'), 'utf8');
        // Shown for Local in Auto and Custom alike.
        expect(source.includes("localLlmAdvancedSectionEl.toggleClass('ert-settings-hidden', !isOllama);")).toBe(true);
        for (const row of ['localKeySetting', 'localLlmJsonModeSetting', 'localWaitSetting', 'contextWindowSetting', 'answerLimitSetting']) {
            expect(source, row).toMatch(new RegExp(`const ${row} = new Settings\\(localLlmAdvancedBody\\)`));
        }
        // Folded until a finished check fails; the author's click wins until the next failure.
        // How the fold and the summary behave is tested in localLlmAdvanced.test.ts.
        expect(source.includes('const open = isLocalLlmAdvancedOpen(localLlmAdvancedFold);')).toBe(true);
        expect(source.includes('localLlmAdvancedFold = foldAfterLocalLlmCheck(localLlmAdvancedFold, checksFailed, localValidation.state.lastValidatedAt);')).toBe(true);
        expect(source.includes('localLlmAdvancedLimits(resolveLocalLlmModelInfoFor(localLlm))')).toBe(true);
        // A running check keeps the last result, so the card never folds mid-edit.
        expect(source).toMatch(/if \(!checksRunning\) \{\s*const checksFailed = /);
        // The long help sits behind More.
        for (const key of ['jsonModeDetails', 'contextWindowDetails', 'answerLimitDetails']) {
            expect(source.includes(`t('settings.ai.localLlmConfig.${key}')`), key).toBe(true);
        }
        expect(source.includes('capabilitiesDesc')).toBe(false);
    });

    it('uses fit-selected dropdown sizing for AI Strategy and Editorial role controls', () => {
        const source = readFileSync(resolve(process.cwd(), 'src/settings/sections/AiSection.ts'), 'utf8');
        expect(source.includes('providerDropdown = dropdown;')).toBe(true);
        expect(source.includes('modelOverrideDropdown = dropdown;')).toBe(true);
        expect(source.includes('localSetupDropdown = dropdown;')).toBe(true);
        expect(source.match(/dropdown\.selectEl\.addClass\('ert-input', 'ert-input--fit-selected'\);/g)?.length).toBe(4);
    });

    it('curates OpenAI model picker to canonical public aliases', () => {
        const source = readFileSync(resolve(process.cwd(), 'src/settings/sections/AiSection.ts'), 'utf8');
        expect(source.includes('getPickerModelsForProvider')).toBe(true);
        expect(source.includes("selectLatestModelByReleaseChannel(BUILTIN_MODELS, 'openai', 'stable')")).toBe(true);
        expect(source.includes('formatOpenAiInternalPinnedLabel')).toBe(true);
        expect(source.includes("addOption('gpt-5.5'")).toBe(false);
        expect(source.includes("addOption('gpt-5.5'")).toBe(false);
    });

    it('renders cloud transparency sections while hiding them for the Local provider path', () => {
        const source = readFileSync(resolve(process.cwd(), 'src/settings/sections/AiSection.ts'), 'utf8');
        expect(source.includes("createZone(t('settings.ai.largeHandling.name'), 'ai-setting:large-manuscript-handling')")).toBe(true);
        expect(source.includes("t('ui.aiSection.costHeaderFresh')")).toBe(true);
        expect(source.includes("t('ui.aiSection.costHeaderCached')")).toBe(true);
        expect(source.includes("appendText(t('ui.aiSection.costFootnotePricing'))")).toBe(true);
        expect(source.includes("createSpan({ text: t('ui.aiSection.costFootnoteSeePricing') })")).toBe(true);
        expect(source.includes("appendText(t('ui.aiSection.costFootnoteLocal'))")).toBe(true);
        expect(source.includes("createEl('strong', { text: t('ui.aiSection.costFootnoteGeminiLabel') })")).toBe(true);
        expect(source.includes("appendText(t('ui.aiSection.costFootnoteGeminiBody'))")).toBe(true);
        expect(source.includes('https://openai.com/api/pricing/')).toBe(true);
        expect(source.includes('https://platform.claude.com/docs/en/about-claude/pricing')).toBe(true);
        expect(source.includes('https://ai.google.dev/gemini-api/docs/pricing')).toBe(true);
        expect(source.includes('Google Gemini')).toBe(false);
        expect(source.includes("t('settings.ai.localLlm.configTitle')")).toBe(true);
        expect(source.includes("t('settings.ai.localLlm.statusTitle')")).toBe(true);
        expect(source.includes("rowEl.addClass('ert-ai-models-row--active')")).toBe(true);
        expect(source.includes('setActiveCostComparisonRow(provider, displayModel.id)')).toBe(true);
        // Local models never reach the table: listCostComparisonModels is covered in ai/cost/costComparison.test.ts.
        expect(source.includes("freshText: 'Local compute'")).toBe(false);
        expect(source.includes("cachedText: 'Local compute'")).toBe(false);
        expect(source.includes('Request composition')).toBe(false);
        expect(source.includes("createEl('details', { cls: 'ert-ai-fold ert-ai-large-handling' }")).toBe(false);
        expect(source.includes('attachAiCollapseButton(largeHandling')).toBe(false);
        expect(source.includes('ert-ai-capacity-grid')).toBe(true);
        expect(source.includes("t('ui.aiSection.costHeaderPasses')")).toBe(true);
        // 'Estimated provider input' moved into the pure panel view-model.
        const panelEstimateSource = readFileSync(resolve(process.cwd(), 'src/settings/sections/aiPanelEstimate.ts'), 'utf8');
        expect(panelEstimateSource.includes("t('ui.aiPanelEstimate.providerInput'")).toBe(true);
        // "What gets sent to the AI" hides while the key is blocked; Local keeps the payload cards and drops the cloud pricing table.
        expect(source.includes("largeHandlingSection.toggleClass('ert-settings-hidden', payloadVisibility.cloudKeyBlocked);")).toBe(true);
        expect(source.includes("capacityGrid.toggleClass('ert-settings-hidden', !corpus);")).toBe(true);
        expect(source.includes("costEstimateSection.toggleClass('ert-settings-hidden', !corpus || payloadVisibility.isOllama);")).toBe(true);
    });

    it('renders structured Inquiry and Gossamer request composition strings', () => {
        const source = readFileSync(resolve(process.cwd(), 'src/settings/sections/AiSection.ts'), 'utf8');
        const panelSource = readFileSync(resolve(process.cwd(), 'src/settings/sections/aiPanelEstimate.ts'), 'utf8');
        // Section titles now live in the pure view-model builder.
        expect(panelSource.includes("title: t('ui.aiPanelEstimate.corpusTitle')")).toBe(true);
        expect(panelSource.includes("title: t('ui.aiPanelEstimate.transformTitle')")).toBe(true);
        expect(panelSource.includes("title: t('ui.aiPanelEstimate.promptTitle')")).toBe(true);
        expect(panelSource.includes("title: t('ui.aiPanelEstimate.outputTitle')")).toBe(true);
        expect(panelSource.includes("title: t('ui.aiPanelEstimate.processingTitle')")).toBe(true);
        // Row labels live in the pure module.
        expect(panelSource.includes("t('ui.aiPanelEstimate.editorialInstructions')")).toBe(true);
        expect(panelSource.includes("t('ui.aiPanelEstimate.strictJson')")).toBe(true);
        expect(panelSource.includes("t('ui.aiPanelEstimate.roleTemplate')")).toBe(true);
        expect(panelSource.includes("t('ui.aiPanelEstimate.beatOverlay')")).toBe(true);
        expect(panelSource.includes("t('ui.aiPanelEstimate.beatScoringInstructions')")).toBe(true);
        expect(panelSource.includes("t('ui.aiPanelEstimate.perBeatScores')")).toBe(true);
        // 'Scenes (' literal moved into aiSettingsPreview.ts (legacy formatter).
        const previewSource = readFileSync(resolve(process.cwd(), 'src/settings/sections/aiSettingsPreview.ts'), 'utf8');
        expect(previewSource.includes("t('ui.aiSettingsPreview.scenesCapacityLine'")).toBe(true);
        // AiSection.ts now wires the typed view-model through the renderer
        // and uses the typed providerCount estimate (not raw ExecutionTokens).
        expect(source.includes('buildPanelViewModel')).toBe(true);
        expect(source.includes('renderPanelViewModelHeader')).toBe(true);
        expect(source.includes('renderPanelViewModelSections')).toBe(true);
        expect(source.includes('providerCount: forecasts.inquiry.providerCount')).toBe(true);
        expect(source.includes('providerCount: forecasts.gossamer.providerCount')).toBe(true);
        // Legacy false-zero / em-dash / duplicate-header behaviors are gone.
        expect(source.includes('buildInquiryCapacitySections')).toBe(false);
        expect(source.includes('buildGossamerCapacitySections')).toBe(false);
        expect(source.includes('Cleaned manuscript ·')).toBe(false);
        // Legacy local closure `formatExpectedPasses(...)` is gone (passes
        // disclosure now flows through the typed view-model). The pure
        // helper `formatExpectedPassesLabel` is allowed and intentionally
        // imported from aiPanelEstimate.
        expect(source.includes('formatExpectedPasses(')).toBe(false);
        expect(source.includes('formatExpectedPassesLabel')).toBe(true);
        // Other legacy negatives we still want to enforce.
        expect(source.includes('Multi-pass (if required)')).toBe(false);
        expect(source.includes('Fixed result fields')).toBe(false);
        expect(source.includes('Strict JSON shape')).toBe(false);
        expect(source.includes('Full manuscript (Scene bodies)')).toBe(false);
        expect(source.includes('Book ·')).toBe(false);
        expect(source.includes('response_format')).toBe(false);
        expect(source.includes('tool_choice')).toBe(false);
        expect(source.includes('providerRouter')).toBe(false);
        expect(source.includes('document blocks')).toBe(false);
        expect(source.includes('buildDisplayCorpusEstimateFromManifestEntries(currentCorpus.manifestEntries)')).toBe(false);
        expect(source.includes('resolveActiveRoleTemplate')).toBe(true);
        // The forecast arithmetic lives in ai/forecast/vaultForecast.ts.
        expect(source.includes('forecastVaultFeatures({')).toBe(true);
    });

    it('blanks the preview, forecasts, and cost table while the active cloud provider has no usable key', () => {
        const source = readFileSync(resolve(process.cwd(), 'src/settings/sections/AiSection.ts'), 'utf8');
        // The gate reads the same credential state that labels the dropdown "(No key)".
        expect(source.includes('const cloudKeyState = isOllama ? undefined : providerKeyStates[provider];')).toBe(true);
        expect(source.includes('const copy = buildKeyBlockedPreviewCopy(providerLabel[provider], cloudKeyState);')).toBe(true);
        expect(source.includes('renderPreviewUnavailable(copy.title, copy.detail);')).toBe(true);
        expect(source.includes("payloadVisibility.cloudKeyBlocked = cloudKeyBlocked;")).toBe(true);
        // A settled credential change on the active provider re-resolves the card both ways.
        expect(source.includes('const blockedBefore = isCloudKeyBlockedState(lastSettledKeyState);')).toBe(true);
        expect(source.includes('&& ensureCanonicalAiSettings().provider === options.provider) {')).toBe(true);
    });

    it('keeps the active cost row in sync with provider credential state changes', () => {
        const source = readFileSync(resolve(process.cwd(), 'src/settings/sections/AiSection.ts'), 'utf8');
        expect(source.includes('const refreshActiveCostComparisonRowState = (provider: AIProviderId, credentialState: string | null): void => {')).toBe(true);
        expect(source.includes('if (!activeCostComparisonRowKey?.startsWith(`${provider}::`)) return;')).toBe(true);
        expect(source.includes('refreshActiveCostComparisonRowState(options.provider, next);')).toBe(true);
    });

    it('uses configured cache-window settings for context-run labels instead of hardcoded provider defaults', () => {
        const source = readFileSync(resolve(process.cwd(), 'src/settings/sections/AiSection.ts'), 'utf8');
        const cacheWindowSource = readFileSync(resolve(process.cwd(), 'src/ai/settings/cacheWindows.ts'), 'utf8');
        expect(source.includes("import { formatProviderCacheWindowLabel } from '../../ai/settings/cacheWindows';")).toBe(true);
        expect(source.includes('formatProviderCacheWindowLabel(provider, ensureCanonicalAiSettings())')).toBe(true);
        expect(cacheWindowSource.includes('export function formatProviderCacheWindowLabel')).toBe(true);
        expect(cacheWindowSource.includes('normalizeGeminiCacheTtlSeconds(windows.googleTtlSeconds)')).toBe(true);
        expect(source.includes("t('ui.aiSection.costHeaderFresh'),\n            t('ui.aiSection.costHeaderCached')")).toBe(true);
    });

    it('shows pending Inquiry corpus estimates as estimating instead of a real zero-token request', () => {
        const source = readFileSync(resolve(process.cwd(), 'src/settings/sections/AiSection.ts'), 'utf8');
        expect(source.includes('const requestText = currentCorpus.requestTokens > 0')).toBe(true);
        expect(source.includes("t('ui.aiSection.fullRequestEstimating', { suffix: citationsSuffix })")).toBe(true);
        expect(source.includes('const corpusText = currentCorpus.corpus.estimatedTokens > 0')).toBe(true);
        expect(source.includes("t('ui.aiSection.corpusEstimating')")).toBe(true);
        expect(source.includes('sizeText: requestText')).toBe(true);
        // Distinct "unavailable" branch protects against the stall bug
        // where provider count failure (e.g. Gemini countTokens throws)
        // left the Cost Estimate header on "Estimating..." forever. We
        // surface failure honestly instead.
        expect(source.includes("currentCorpus.requestEstimateMethod === 'unavailable'")).toBe(true);
        expect(source.includes("t('ui.aiSection.fullRequestUnavailable', { suffix: citationsSuffix })")).toBe(true);
    });

    it('cost comparison rows are built by the shared engine, not re-implemented in the section', () => {
        const source = readFileSync(resolve(process.cwd(), 'src/settings/sections/AiSection.ts'), 'utf8');
        // The false-zero and provenance rules are behavioural tests in ai/cost/costComparison.test.ts.
        expect(source.includes("from '../../ai/cost/costComparison'")).toBe(true);
        expect(source.includes('buildCostComparisonRows(listCostComparisonModels(registryModels), {')).toBe(true);
        expect(source.includes('tokenEstimateFromMethod(')).toBe(false);
        expect(source.includes("from '../../ai/estimates'")).toBe(true);
    });

    it('renders OpenAI quota failures as quota exceeded in the preview card', () => {
        const source = readFileSync(resolve(process.cwd(), 'src/settings/sections/AiSection.ts'), 'utf8');
        // formatPreviewReasonLabel quota branch moved into aiSettingsPreview.ts.
        const previewSource = readFileSync(resolve(process.cwd(), 'src/settings/sections/aiSettingsPreview.ts'), 'utf8');
        expect(previewSource.includes("if (reason === 'quota_exceeded') return t('ui.aiSettingsPreview.reasonQuotaExceeded');")).toBe(true);
        expect(source.includes("const quotaFailure = latestSession.result.aiReason === 'quota_exceeded';")).toBe(true);
        expect(source.includes("t('ui.aiSection.runQuotaFailed', { scope: latestScopeLabel })")).toBe(true);
    });

    it('lets observed provider cache hits override static cache-off preview copy', () => {
        const source = readFileSync(resolve(process.cwd(), 'src/settings/sections/AiSection.ts'), 'utf8');
        // When an observed cache hit exists (cacheRatio > 0), the static
        // "Cache off" base pill is dropped before merge so it cannot
        // contradict the realized hit.
        expect(source.includes("typeof certificate.cacheRatio === 'number' && certificate.cacheRatio > 0")).toBe(true);
        expect(source.includes("basePreviewPills.filter(pill => !/^Cache off\\b/i.test(pill.text))")).toBe(true);
        // The warm/armed branches flag cacheArmed; the assembler turns that
        // into the single "Cache armed" pill (vs "Provider cache supported").
        expect(source.includes('cacheArmed: true')).toBe(true);
    });

    it('orders preview pills author-first: cost, single cache pill, then context/pass last', () => {
        const source = readFileSync(resolve(process.cwd(), 'src/settings/sections/AiSection.ts'), 'utf8');
        // Cost is what the author cares about most → first.
        expect(source.includes('const costPill = previewPills.find(isCostPill)')).toBe(true);
        // Exactly one cache pill, labelled by prior-run state.
        expect(source.includes("certificate.cacheArmed ? 'Cache armed' : CACHE_ARMED_PILL_TEXT")).toBe(true);
        // Single/multi-pass context pill goes last.
        expect(source.includes('const orderedPills = [costPill, cachePill, ...otherPills, passPill]')).toBe(true);
    });

    it('surfaces provider usage cost in the AI model preview when exact usage pricing is available', () => {
        const source = readFileSync(resolve(process.cwd(), 'src/settings/sections/AiSection.ts'), 'utf8');
        expect(source.includes('estimateUsageCost(context.provider, context.modelId, latestSession.result.tokenUsage, latestSession.providerCacheStatus, ANTHROPIC_REQUESTED_CACHE_TTL)')).toBe(true);
        expect(source.includes('text: `Last run cost · ${formatExactUsdCost(latestUsageCost)}`')).toBe(true);
        expect(source.includes('extraPills')).toBe(true);
    });

    it('does not substitute same-engine cache sessions when the current fingerprint is not active', () => {
        const source = readFileSync(resolve(process.cwd(), 'src/settings/sections/AiSection.ts'), 'utf8');
        expect(source.includes('const cacheSession = activeCacheSession;')).toBe(true);
        expect(source.includes('fallbackCacheSession')).toBe(false);
    });

    it('distinguishes static cache capability from an expired cache window in the preview card', () => {
        const source = readFileSync(resolve(process.cwd(), 'src/settings/sections/AiSection.ts'), 'utf8');
        // CACHE_ARMED_PILL_TEXT + mergePreviewCachePills body moved into aiSettingsPreview.ts.
        const previewSource = readFileSync(resolve(process.cwd(), 'src/settings/sections/aiSettingsPreview.ts'), 'utf8');
        // DOCTRINE: capability pill must not promise a realized benefit.
        expect(previewSource.includes("export const CACHE_ARMED_PILL_TEXT = 'Provider cache supported';")).toBe(true);
        expect(source.includes('Cache armed — second run benefits')).toBe(false);
        expect(previewSource.includes('Cache armed — second run benefits')).toBe(false);
        expect(source.includes("text: CACHE_ARMED_PILL_TEXT")).toBe(true);
        expect(source.includes("text: 'Cache window expired'")).toBe(true);
        expect(previewSource.includes('export const mergePreviewCachePills = (pills: PreviewPill[]): PreviewPill[] => {')).toBe(true);
        expect(previewSource.includes("cacheSegments.push('window expired');")).toBe(true);
        expect(previewSource.includes("const mergedText = [baseText, ...cacheSegments].join(' — ');")).toBe(true);
        expect(source.includes('mergePreviewCachePills((')).toBe(true);
    });

    it('routes disabled provider citations through the operational resolver so Gemini cache is not locked off', () => {
        const source = readFileSync(resolve(process.cwd(), 'src/settings/sections/AiSection.ts'), 'utf8');
        const capsSource = readFileSync(resolve(process.cwd(), 'src/ai/caps/computeCaps.ts'), 'utf8');
        const settingsSource = readFileSync(resolve(process.cwd(), 'src/ai/settings/aiSettings.ts'), 'utf8');
        const validateSource = readFileSync(resolve(process.cwd(), 'src/ai/settings/validateAiSettings.ts'), 'utf8');
        expect(source.includes('import { resolveCitationsEnabled }')).toBe(true);
        expect(source.includes('const citationsOn = resolveCitationsEnabled(')).toBe(true);
        expect(source.includes('citationsEnabled: resolveCitationsEnabled(')).toBe(true);
        expect(capsSource.includes('export function resolveCitationsEnabled(')).toBe(true);
        expect(settingsSource.includes('citationsEnabled: false')).toBe(true);
        expect(validateSource.includes('forcing cache-compatible citation setting off')).toBe(true);
    });

    it('uses Local LLM as the provider label and keeps backend names inside the Local LLM section only', () => {
        const source = readFileSync(resolve(process.cwd(), 'src/settings/sections/AiSection.ts'), 'utf8');
        // The option label now flows through providerOptionBaseLabels so the
        // credential-state suffix ("(No key)" / "(Not connected)") can be
        // appended without losing the i18n base string.
        expect(source.includes("dropdown.addOption('ollama', providerOptionBaseLabels.ollama)")).toBe(true);
        expect(source.includes("addOption('ollama', t('settings.ai.localLlmConfig.optionOllama'))")).toBe(true);
        expect(source.includes("t('settings.ai.localLlm.configTitle')")).toBe(true);
        expect(source.includes("setName(t('settings.ai.localLlm.serverName'))")).toBe(true);
        expect(source.includes("ollama: t('settings.ai.provider.optionLocalLlm')")).toBe(true);
        expect(source.includes('Ollama API key')).toBe(false);
        expect(source.includes('Advanced: Ollama saved key (optional)')).toBe(false);
        expect(source.includes('Ollama saved key name')).toBe(false);
        expect(source.includes('Ollama key status')).toBe(false);
        expect(source.includes('Local API key')).toBe(false);
        expect(source.includes('ert-provider-local')).toBe(false);
        expect(source.includes('ert-provider-gemini')).toBe(false);
        expect(source.includes('Advisory Note')).toBe(false);
        expect(source.includes('ert-ollama-advisory')).toBe(false);
        expect(source.includes('Custom instructions')).toBe(false);
    });

    it('shows Local LLM model loading and persistent validation messaging in the primary flow', () => {
        const source = readFileSync(resolve(process.cwd(), 'src/settings/sections/AiSection.ts'), 'utf8');
        expect(source.includes("t('settings.ai.localLlm.loadServersButton')")).toBe(false);
        expect(source.includes("t('settings.ai.localLlm.loadModelsButton')")).toBe(false);
        expect(source.includes("t('settings.ai.localLlm.loadModelsTooltip')")).toBe(true);
        expect(source.includes('Troubleshooting')).toBe(false);
        expect(source.includes('detectLocalLlmServers')).toBe(true);
        expect(source.includes("const localLlmServerSetting = new Settings(localLlmStatusSection)")).toBe(true);
        expect(source.includes("setName(t('settings.ai.localLlm.serverName'))")).toBe(true);
        expect(source.includes('shouldRevealLocalLlmActionRow')).toBe(true);
        expect(source.includes("t('ui.aiSection.allChecksPassed')")).toBe(true);
        expect(source.includes('getLocalStrategyModelOptions')).toBe(true);
        expect(source.includes("appendStatusItem(localLlmStatusCapabilityCol, t('ui.aiSection.capabilityLabel'), selectedModelId")).toBe(true);
        expect(source.includes(" — ${buildLocalFeatureLabels(selectedCapability, { inquiryNoRoomForBookText: localInquiryNoRoomForBookText }).join(' · ')}")).toBe(true);
        expect(source.includes('Likely fit for Radial Timeline tasks.')).toBe(false);
        expect(source.includes('const allChecksPassed = modelReady')).toBe(true);
        // The status card explains itself through its header; no paragraph under it.
        expect(source.includes("t('settings.ai.localLlm.statusDesc')")).toBe(false);
        // The Local preview names a no-room Inquiry from the estimate for the selected model.
        expect(source.includes('buildLocalFeatureLabels(capability, { inquiryNoRoomForBookText: localInquiryNoRoomForBookText })')).toBe(true);
        expect(source.includes('setNoRoomIfCurrent(isOllama && executionEstimate?.noRoomForBookText === true);')).toBe(true);
        expect(source.includes('if (localLlmModelText) localLlmModelText.setValue(value);')).toBe(true);
        expect(source.includes("t('settings.ai.localLlm.modelsLoading')")).toBe(true);
        expect(source.includes("t('ui.aiSection.selectedModelMissing')")).toBe(true);
        expect(source.includes("t('ui.aiSection.noHealthyServersDetected')")).toBe(true);
        expect(source.includes("t('ui.aiSection.noServerTitle')")).toBe(true);
        expect(source.includes("t('ui.aiSection.checkingServerTitle')")).toBe(true);
        expect(source.includes("t('ui.aiSection.noServerDetectedValue')")).toBe(true);
        expect(source.includes("t('settings.ai.localLlm.noModelsAuto')")).toBe(true);
        expect(source.includes("const localLlmStatusGrid = localLlmStatusSection.createDiv({ cls: 'ert-ai-local-llm-status-grid' });")).toBe(true);
        expect(source.includes('const buildLocalCheckValue = (')).toBe(true);
        expect(source.includes("const appendStatusItem = (container: HTMLElement, label: string, value: string): void => {")).toBe(true);
        expect(source.includes("appendStatusItem(localLlmStatusSummaryCol, t('ui.aiSection.statusLabel'), statusStamp ? `${statusValue} · ${statusStamp}` : statusValue);")).toBe(true);
        expect(source.includes('const validated = localStatus.validated;')).toBe(true);
        expect(source.includes("t('ui.aiSection.checkWaitingForServer')")).toBe(true);
    });

    it('auto-runs guarded Local LLM checks when Local LLM is selected or reconfigured', () => {
        const source = readFileSync(resolve(process.cwd(), 'src/settings/sections/AiSection.ts'), 'utf8');
        expect(source.includes('localValidation.queue();')).toBe(true);
        expect(source.includes('markLocalLlmConfigurationDirty();')).toBe(true);
        expect(source.includes('getLocalLlmUiOverrides()')).toBe(true);
        expect(source.includes('Math.max(4000, Math.min(getLocalLlmSettings(ensureCanonicalAiSettings()).timeoutMs, 10000))')).toBe(true);
        expect(source.includes('getLocalLlmDiagnosticTimeoutMs(configured) + (3 * getLocalLlmUiTimeoutMs()) + 5_000')).toBe(true);
        expect(source.includes('void detectLocalLlmServers({ quiet: true }).then(() => validateLocalLlm({ quiet: true }))')).toBe(false);
    });

    it('redraws the Local status line when "no room for book text" changes, and clears it when the book cannot be estimated', () => {
        const source = readFileSync(resolve(process.cwd(), 'src/settings/sections/AiSection.ts'), 'utf8');
        // The only writer of the flag is the setter, and the setter redraws the status line.
        const writes = source.match(/localInquiryNoRoomForBookText = /g) ?? [];
        expect(writes.length).toBe(2); // the declaration and the setter
        expect(source).toMatch(/localInquiryNoRoomForBookText = value;\s*renderLocalLlmStatus\(\);/);
        // No server, no book, or a failed estimate: the flag is cleared.
        expect(source).toMatch(/if \(!localLlmDetectedServers\.length\) \{\s*setNoRoomIfCurrent\(false\);/);
        expect(source).toMatch(/if \(!currentCorpus\) setNoRoomIfCurrent\(false\);/);
        expect(source).toMatch(/\} catch \(error\) \{\s*setNoRoomIfCurrent\(false\);/);
        // Only the newest of overlapping refreshes may set it.
        expect(source).toMatch(/const refreshId = \+\+routingRefreshId;/);
        expect(source).toMatch(/if \(refreshId === routingRefreshId\) setLocalInquiryNoRoom\(value\);/);
        expect((source.match(/setLocalInquiryNoRoom\(/g) ?? []).length).toBe(1); // only the guard calls it
    });

    it('shows an animated validation heartbeat and clears UI-owned timers when the section leaves', () => {
        const source = readFileSync(resolve(process.cwd(), 'src/settings/sections/AiSection.ts'), 'utf8');
        const css = readFileSync(resolve(process.cwd(), 'src/styles/rt-ui.css'), 'utf8');

        expect(source.includes("appendChecksRollup(t('ui.aiSection.runningChecks'), true)")).toBe(true);
        expect(source.includes("cls: 'ert-ai-local-validation-dots'")).toBe(true);
        expect(source.includes('dispose: () => {')).toBe(true);
        expect(css.includes('.ert-ai-local-validation-dot:nth-child(3)')).toBe(true);
        expect(css.includes('.ert-ai-local-validation-dot {')).toBe(true);
    });

    it('uses the AI Strategy model dropdown as the active Local LLM model selector', () => {
        const source = readFileSync(resolve(process.cwd(), 'src/settings/sections/AiSection.ts'), 'utf8');
        expect(source.includes("modelOverrideDropdown.addOption('—', '—');")).toBe(false);
        expect(source.includes("modelOverrideDropdown.setValue('—');")).toBe(false);
        expect(source.includes("modelOverrideDropdown.selectEl.disabled = true;")).toBe(false);
        expect(source.includes('setOllamaModelId(value);')).toBe(true);
        expect(source.includes("t('settings.ai.localLlmConfig.manualModelName')")).toBe(true);
        expect(source.includes("t('settings.ai.localLlmConfig.manualModelDesc')")).toBe(true);
    });

    it('repurposes the third Local LLM strategy card into Auto vs Custom setup mode', () => {
        const source = readFileSync(resolve(process.cwd(), 'src/settings/sections/AiSection.ts'), 'utf8');
        expect(source.includes("dropdown.addOption('auto', t('ui.aiSection.autoOption'));")).toBe(true);
        expect(source.includes("dropdown.addOption('custom', t('ui.aiSection.customOption'));")).toBe(true);
        expect(source.includes(".setName(t('ui.aiSection.setupName'))")).toBe(true);
        expect(source.includes("localSetupSetting.settingEl.toggleClass('ert-settings-hidden', !isOllama);")).toBe(true);
        // The AI switch re-shows every AI-related element, which would bring
        // Setup back for cloud providers.
        expect(source.includes('params.addAiRelatedElement(localSetupSetting.settingEl)')).toBe(false);
        expect(source.includes("t('ui.aiSection.localOverrideCopy')")).toBe(true);
        expect(source.includes('shouldRevealLocalLlmTransportSettings')).toBe(true);
    });

    it('removes the local write bypass toggle from the AI settings UI', () => {
        const source = readFileSync(resolve(process.cwd(), 'src/settings/sections/AiSection.ts'), 'utf8');
        expect(source.includes(".setName('Bypass scene hover writes')")).toBe(false);
        expect(source.includes('sendPulseToAiReport')).toBe(false);
        expect(source.includes("'ert-ai-local-llm-warning-label'")).toBe(false);
    });

    it('keeps pointer cursor off the Local status header when it cannot fold', () => {
        const aiCss = readFileSync(resolve(process.cwd(), 'src/styles/features/ai-settings.css'), 'utf8');
        const rtCss = readFileSync(resolve(process.cwd(), 'src/styles/rt-ui.css'), 'utf8');
        const headerRule = aiCss.match(/\.ert-ai-preview-section\s+\.ert-ai-local-llm-status-header\s*\{[^}]*\}/)?.[0] ?? '';
        expect(headerRule).toContain('display: flex');
        expect(headerRule).not.toContain('cursor: pointer');
        expect(rtCss).toContain('.ert-ai-local-llm-status.is-collapsible .ert-ai-local-llm-status-header');
        expect(rtCss).toContain('.ert-ai-local-models .ert-ai-local-llm-status-header');
        expect(rtCss).toContain('.ert-ai-local-llm-advanced .ert-ai-local-llm-status-header');
    });
});
