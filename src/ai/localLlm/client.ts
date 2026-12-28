import type RadialTimelinePlugin from '../../main';
import { classifyProviderError } from '../../api/providerErrors';
import { getCredential } from '../credentials/credentials';
import { shouldRecordCompletion } from './transport';
import { getLocalLlmBackend } from './backends';
import { runLocalLlmDiagnostics } from './diagnostics';
import {
    getCanonicalLocalLlmSettings,
    LOCAL_LLM_BACKEND_LABELS
} from './settings';
import { runStructuredJsonPipeline, stoppedAtAnswerLimit } from './structuredJson';
import type {
    GenerateJsonRequest,
    GenerateTextRequest,
    LocalLlmSettings,
    AIRequestControl,
    ProviderExecutionResult
} from '../types';

export class LocalLlmClient {
    private diagnosticsQueue: Promise<unknown> = Promise.resolve();
    private diagnosticsByConfiguration = new Map<string, Promise<Awaited<ReturnType<typeof runLocalLlmDiagnostics>>>>();

    constructor(private plugin: RadialTimelinePlugin) {}

    private async buildTransport(overrides?: Partial<LocalLlmSettings>, requestControl?: AIRequestControl) {
        const localLlm = {
            ...getCanonicalLocalLlmSettings(this.plugin),
            ...(overrides || {})
        };
        const apiKey = await getCredential(this.plugin, 'ollama', requestControl?.credential);
        requestControl?.assertActive();
        return {
            localLlm,
            backend: getLocalLlmBackend(localLlm.backend),
            transport: {
                baseUrl: localLlm.baseUrl,
                timeoutMs: localLlm.timeoutMs,
                apiKey,
                requestControl,
                allowUnencryptedNetwork: localLlm.allowUnencryptedNetwork
            }
        };
    }

    async listModels(overrides?: Partial<LocalLlmSettings>) {
        const { backend, transport } = await this.buildTransport(overrides);
        return backend.listModels(transport);
    }

    runDiagnostics(overrides?: Partial<LocalLlmSettings>) {
        const localLlm = {
            ...getCanonicalLocalLlmSettings(this.plugin),
            ...(overrides || {})
        };
        const key = JSON.stringify({
            backend: localLlm.backend,
            baseUrl: localLlm.baseUrl,
            defaultModelId: localLlm.defaultModelId,
            maxRetries: localLlm.maxRetries,
            jsonMode: localLlm.jsonMode,
            allowUnencryptedNetwork: localLlm.allowUnencryptedNetwork
        });
        const existing = this.diagnosticsByConfiguration.get(key);
        if (existing) return existing;

        // MLX can continue computing after its HTTP client disconnects. Keep one
        // plugin-owned queue so closing/reopening Settings attaches to the same
        // generation instead of launching competing work against the model.
        const promise = this.diagnosticsQueue
            .catch(() => undefined)
            .then(() => runLocalLlmDiagnostics(this.plugin, overrides));
        this.diagnosticsQueue = promise;
        this.diagnosticsByConfiguration.set(key, promise);
        void promise.finally(() => {
            if (this.diagnosticsByConfiguration.get(key) === promise) {
                this.diagnosticsByConfiguration.delete(key);
            }
        }).catch(() => undefined);
        return promise;
    }

    private async measuredCompletion(backend: ReturnType<typeof getLocalLlmBackend>,
        params: Parameters<typeof backend.complete>[0]) {
        const result = await backend.complete(params);
        if (params.requestControl?.recordLocalTokens && shouldRecordCompletion(params, result)) {
            params.requestControl.recordLocalTokens(backend.id, params.modelId, params.maxOutputTokens,
                result.responseData, result.success, result.error);
        }
        return result;
    }

    async generateText(req: GenerateTextRequest): Promise<ProviderExecutionResult> {
        req.requestControl?.assertActive();
        const { localLlm, backend, transport } = await this.buildTransport(undefined, req.requestControl);
        const modelId = localLlm.defaultModelId.trim() || req.modelId;
        const result = await this.measuredCompletion(backend, {
            ...transport,
            modelId,
            systemPrompt: req.systemPrompt ?? null,
            userPrompt: req.userPrompt,
            maxOutputTokens: req.maxOutputTokens,
            temperature: req.temperature,
            topP: req.topP
        });
        req.requestControl?.assertActive();
        const classification = classifyProviderError(result);
        return {
            success: result.success,
            content: result.content,
            responseData: result.responseData,
            requestPayload: result.requestPayload,
            aiStatus: result.success ? 'success' : classification.aiStatus,
            aiReason: result.success ? undefined : classification.aiReason,
            aiProvider: 'ollama',
            aiModelRequested: req.modelId,
            aiModelResolved: modelId,
            error: result.error
        };
    }

    async generateJson(req: GenerateJsonRequest): Promise<ProviderExecutionResult> {
        req.requestControl?.assertActive();
        const { localLlm, backend, transport } = await this.buildTransport(undefined, req.requestControl);
        const modelId = localLlm.defaultModelId.trim() || req.modelId;
        const structured = await runStructuredJsonPipeline({
            providerLabel: LOCAL_LLM_BACKEND_LABELS[localLlm.backend],
            schema: req.jsonSchema,
            jsonMode: localLlm.jsonMode,
            maxRetries: localLlm.maxRetries,
            runner: {
                run: ({ systemPrompt, userPrompt, useResponseFormat }) => this.measuredCompletion(backend, {
                    ...transport,
                    modelId,
                    systemPrompt,
                    userPrompt,
                    maxOutputTokens: req.maxOutputTokens,
                    temperature: req.temperature,
                    topP: req.topP,
                    responseFormat: useResponseFormat ? { type: 'json_object' } : undefined
                })
            },
            systemPrompt: req.systemPrompt ?? null,
            userPrompt: req.userPrompt
        });
        req.requestControl?.assertActive();
        if (structured.ok) {
            return {
                success: true,
                content: structured.content,
                responseData: structured.responseData,
                requestPayload: structured.requestPayload,
                aiStatus: 'success',
                aiProvider: 'ollama',
                aiModelRequested: req.modelId,
                aiModelResolved: modelId,
                retryCount: structured.repairCount
            };
        }

        const classification = classifyProviderError({
            error: structured.error,
            responseData: structured.responseData
        });
        // A reasoning model can spend the whole Answer limit thinking. Say so,
        // rather than blame the JSON: the author can raise the limit.
        const cutOff = stoppedAtAnswerLimit(structured.responseData);
        return {
            success: false,
            content: structured.content,
            responseData: structured.responseData,
            requestPayload: structured.requestPayload,
            diagnostics: {
                structuredJson: {
                    stage: structured.stage,
                    repairCount: structured.repairCount,
                    validationError: structured.error,
                    initialContent: structured.initialContent,
                    latestContent: structured.content,
                    repairedContent: structured.repairedContent ?? null
                }
            },
            aiStatus: cutOff ? 'rejected' : classification.aiStatus,
            aiReason: cutOff ? 'answer_limit' : classification.aiReason ?? 'invalid_response',
            aiProvider: 'ollama',
            aiModelRequested: req.modelId,
            aiModelResolved: modelId,
            error: cutOff ? answerLimitMessage(req.maxOutputTokens) : structured.error,
            retryCount: structured.repairCount
        };
    }
}

function answerLimitMessage(maxOutputTokens: number | undefined): string {
    const limit = typeof maxOutputTokens === 'number' ? ` (limit: ${maxOutputTokens} tokens)` : '';
    // The limit sent is the smaller of Answer limit and half the Context
    // window; a server whose own context is smaller also stops with "length".
    return `The model ran out of room before it finished its answer${limit}. In Settings → AI → Local LLM Configuration, raise Answer limit. An answer can use at most half of Context window, so you may need to raise that too, but never past the server's own context size.`;
}

export function getLocalLlmClient(plugin: RadialTimelinePlugin): LocalLlmClient {
    const target = plugin as unknown as { _localLlmClient?: LocalLlmClient };
    if (!target._localLlmClient) {
        target._localLlmClient = new LocalLlmClient(plugin);
    }
    return target._localLlmClient;
}
