import { request } from 'https'; // SAFE: desktop-only abortable HTTPS sockets and SSE; Obsidian requestUrl exposes neither cancellation nor response streaming
import { request as requestHttp } from 'http'; // SAFE: only explicitly configured Local LLM endpoints may use HTTP
import { StringDecoder } from 'string_decoder'; // SAFE: keep streamed Unicode text intact across socket chunks
import type { RequestUrlParam } from 'obsidian';
import type { AIRequestControl } from '../ai/types';
import { redactSensitiveValue } from '../ai/credentials/redactSensitive';
import { classifyProviderError } from './providerErrors';
import { extractBalancedObject } from '../ai/localLlm/structuredJson';
import { isLoopbackUrl } from '../ai/localLlm/networkLocality';
import { validateJsonResponse } from '../ai/runtime/jsonValidator';
import { assertAiNetworkAllowed } from '../ai/runtime/aiNetworkGate';
import { t } from '../i18n';

/**
 * How often an in-flight request checks that it may continue (AI still on,
 * run not cancelled). A Local answer can take most of an hour (issue #78),
 * so the wait checks twice a second rather than ten times; Stop still
 * closes the connection within half a second.
 */
export const PERMISSION_CHECK_INTERVAL_MS = 500;

export interface ProviderHttpResponse {
    status: number;
    headers: Record<string, string>;
    text: string;
    json: unknown;
    retryCount: number;
}

export interface ProviderTransportOptions {
    /**
     * Local LLM endpoints may use plain HTTP to this computer (localhost,
     * 127.0.0.0/8, ::1); cloud calls remain HTTPS-only.
     */
    allowHttp?: boolean;
    /**
     * Plain HTTP to a Local LLM server elsewhere on the network, only when the
     * author turned on Allow unencrypted connections. Requires allowHttp.
     */
    allowNetworkHttp?: boolean;
    signal?: AbortSignal;
    maxResponseBytes?: number;
    /** Local structured tasks may stop after their complete validated object, before model commentary. */
    streamJsonSchema?: Record<string, unknown>;
}

/** A transport failure preserves HTTP diagnostics without persisting request headers. */
export class ProviderTransportError extends Error {
    constructor(message: string, readonly status?: number, readonly headers: Record<string, string> = {}) {
        super(redactSensitiveValue(message));
    }
}

/** A streamed text field: the provider sends strings; anything else adds nothing. */
function streamText(value: unknown): string {
    return typeof value === 'string' ? value : '';
}

function requestTimeout(options: RequestUrlParam, control?: AIRequestControl): number {
    return control ? control.timeoutMs : options.method === 'GET' ? 30_000 : 600_000;
}

/** Assemble a complete streamed Message; partial streams never become successful responses. */
export function decodeAnthropicStream(text: string): unknown {
    let message: Record<string, unknown> | undefined;
    const blocks: Record<string, unknown>[] = [];
    const toolJson = new Map<number, string>();
    let completed = false;
    for (const frame of text.split(/\r?\n\r?\n/)) {
        const data = frame.split(/\r?\n/).filter(line => line.startsWith('data:')).map(line => line.slice(5).trimStart()).join('\n');
        if (!data) continue;
        const event = JSON.parse(data) as Record<string, unknown>;
        if (event.type === 'error') {
            const error = event.error as { message?: string };
            throw new ProviderTransportError(`Anthropic stream failed: ${error.message}`);
        }
        if (event.type === 'message_start') message = event.message as Record<string, unknown>;
        if (event.type === 'content_block_start') blocks[event.index as number] = event.content_block as Record<string, unknown>;
        if (event.type === 'content_block_delta') {
            const index = event.index as number;
            const block = blocks[index];
            if (!block) throw new ProviderTransportError('Anthropic stream delta has no content block.');
            const delta = event.delta as Record<string, unknown>;
            if (delta.type === 'text_delta') block.text = streamText(block.text) + streamText(delta.text);
            if (delta.type === 'thinking_delta') block.thinking = streamText(block.thinking) + streamText(delta.thinking);
            if (delta.type === 'signature_delta') block.signature = streamText(block.signature) + streamText(delta.signature);
            if (delta.type === 'input_json_delta') toolJson.set(index, (toolJson.get(index) ?? '') + streamText(delta.partial_json)); // SAFE: the first tool delta starts an empty JSON buffer
            if (delta.type === 'citations_delta') {
                if (!Array.isArray(block.citations)) block.citations = [];
                (block.citations as unknown[]).push(delta.citation);
            }
        }
        if (event.type === 'message_delta' && message) {
            Object.assign(message, event.delta);
            message.usage = { ...(message.usage as Record<string, unknown>), ...(event.usage as Record<string, unknown>) };
        }
        if (event.type === 'message_stop') completed = true;
    }
    if (!message || !completed) throw new ProviderTransportError('Anthropic response stream ended before message_stop.');
    for (const [index, json] of toolJson) blocks[index].input = JSON.parse(json);
    return { ...message, content: blocks };
}

/** Reassemble OpenAI-compatible SSE; incomplete or errored streams never succeed. */
export function decodeOpenAiStream(text: string): unknown {
    let content = '', completed = false, finishReason: string | undefined;
    let usage: unknown;
    for (const frame of text.split(/\r?\n\r?\n/)) {
        const data = frame.split(/\r?\n/).filter(line => line.startsWith('data:'))
            .map(line => line.slice(5).trimStart()).join('\n');
        if (!data) continue; // SSE comments include MLX's prefill keepalive.
        if (data.trim() === '[DONE]') { completed = true; continue; }
        const event = JSON.parse(data) as { error?: { message?: string }; usage?: unknown;
            choices?: Array<{ index?: number; delta?: { content?: string }; finish_reason?: string | null }> };
        if (event.error) throw new ProviderTransportError(`Local response stream failed: ${event.error.message}`);
        if (event.usage !== undefined) usage = event.usage;
        const choice = event.choices?.find(choice => choice.index === 0);
        if (choice?.delta?.content !== undefined) content += choice.delta.content;
        if (choice?.finish_reason) finishReason = choice.finish_reason;
    }
    if (!completed || !finishReason) throw new ProviderTransportError('Local response stream ended before completion.');
    // A token limit completes the transport too. The structured validator must
    // decide whether the JSON finished before that limit; missing DONE is always an error.
    if (finishReason !== 'stop' && finishReason !== 'length') throw new ProviderTransportError(`Local response stream did not finish normally (${finishReason}).`);
    return { choices: [{ message: { content }, finish_reason: finishReason }], usage };
}

function sendProviderRequest(options: RequestUrlParam, control: AIRequestControl | undefined, transport: ProviderTransportOptions): Promise<ProviderHttpResponse> {
    control?.assertActive();
    const url = new URL(options.url);
    if (url.protocol !== 'https:' && !(transport.allowHttp && url.protocol === 'http:')) throw new ProviderTransportError('Cloud provider requests require HTTPS.');
    if (url.protocol === 'http:' && !transport.allowNetworkHttp && !isLoopbackUrl(options.url)) {
        throw new ProviderTransportError(t('settings.ai.localLlmConfig.unencryptedRefused'));
    }
    const body = typeof options.body === 'string' ? Buffer.from(options.body, 'utf8') : options.body ? Buffer.from(options.body) : undefined;
    if (url.hostname === 'api.anthropic.com' && body && body.byteLength > 32 * 1024 * 1024) {
        throw new ProviderTransportError('Anthropic request exceeds the 32 MB request limit.', 413);
    }
    return new Promise((resolve, reject) => {
        let settled = false;
        // Nothing is written until the connection is open (for HTTPS, until
        // the TLS handshake is done). A request that ends before then sent
        // nothing, so it cannot have been charged.
        let connected = false;
        const timeoutMs = requestTimeout(options, control);
        const finish = (error?: Error, response?: ProviderHttpResponse): void => {
            if (settled) return;
            settled = true;
            window.clearTimeout(deadline);
            window.clearInterval(permissionPoll);
            if (error) reject(error);
            else if (response) resolve(response);
            // Report before the caller resumes. A reporting failure must never
            // escape a socket event or change the outcome of the request.
            try {
                control?.onRequestEnded?.(connected);
            } catch {
                console.error('[Radial Timeline] Could not record whether an AI request connected.');
            }
        };
        const send = url.protocol === 'http:' ? requestHttp : request;
        const req = send(url, { method: options.method, headers: options.headers, signal: transport.signal }, res => {
            // An answer is proof of a connection, whatever the socket reported.
            connected = true;
            const headers: Record<string, string> = {};
            for (const [key, value] of Object.entries(res.headers)) {
                if (value !== undefined) headers[key.toLowerCase()] = Array.isArray(value) ? value.join(', ') : String(value);
            }
            const chunks: Buffer[] = [];
            let responseBytes = 0;
            let terminalTail = '';
            const jsonDecoder = transport.streamJsonSchema ? new StringDecoder('utf8') : undefined;
            let jsonFrames = '', jsonContent = '';
            res.on('data', (chunk: Buffer) => {
                responseBytes += chunk.length;
                if (transport.maxResponseBytes !== undefined && responseBytes > transport.maxResponseBytes) {
                    const error = new ProviderTransportError('Provider response exceeded the response size limit.');
                    req.destroy(error);
                    finish(error);
                    return;
                }
                if (!settled) chunks.push(chunk);
                if (headers['content-type']?.includes('text/event-stream')) {
                    if (jsonDecoder && transport.streamJsonSchema && !settled && statusIsSuccess(res.statusCode)) {
                        jsonFrames += jsonDecoder.write(chunk);
                        const frames = jsonFrames.split(/\r?\n\r?\n/);
                        jsonFrames = frames.pop() ?? ''; // SAFE: split retains the last unfinished frame, including an empty fragment
                        for (const frame of frames) {
                            const data = frame.split(/\r?\n/).filter(line => line.startsWith('data:')).map(line => line.slice(5).trimStart()).join('\n');
                            if (!data || data.trim() === '[DONE]') continue;
                            try {
                                const event = JSON.parse(data) as { error?: { message?: string }; choices?: Array<{ index: number; delta?: { content?: string } }> };
                                if (event.error) throw new ProviderTransportError(`Local response stream failed: ${event.error.message}`);
                                const content = event.choices?.find(choice => choice.index === 0)?.delta?.content;
                                if (typeof content === 'string') jsonContent += content;
                                const object = extractBalancedObject(jsonContent);
                                if (!object?.endsWith('}')) continue;
                                const validation = validateJsonResponse(object, transport.streamJsonSchema, 'Local LLM');
                                if (!validation.ok) continue;
                                control?.assertActive();
                                const normalized = validation.normalizedRaw ?? object; // SAFE: preserve the canonical unwrapped object only when the validator normalized a known envelope
                                finish(undefined, { status: res.statusCode!, headers, text: Buffer.concat(chunks).toString('utf8'),
                                    json: { choices: [{ message: { content: normalized } }], clientCompletedJson: true }, retryCount: 0 });
                                req.destroy();
                                return;
                            } catch (error) {
                                finish(error instanceof Error ? error : new Error(String(error)));
                                req.destroy();
                                return;
                            }
                        }
                    }
                    terminalTail = (terminalTail + chunk.toString('utf8')).slice(-256);
                    if (/(?:^|\r?\n)data:\s*\[DONE\]\r?\n\r?\n/.test(terminalTail)) {
                        // SSE has its own terminal marker. Do not wait for a
                        // local server to close a persistent HTTP connection.
                        finishResponse();
                        req.destroy();
                    }
                }
            });
            res.on('error', error => finish(new ProviderTransportError(error.message)));
            res.on('aborted', () => finish(new ProviderTransportError('Provider response connection ended before completion.')));
            const finishResponse = (): void => {
                try {
                    control?.assertActive();
                    const text = Buffer.concat(chunks).toString('utf8');
                    const status = res.statusCode;
                    if (status === undefined) throw new ProviderTransportError('Provider returned no HTTP status.');
                    if (status >= 300 && status < 400) throw new ProviderTransportError('Provider redirect refused; credentials and manuscript were not forwarded.', status);
                    let json: unknown;
                    if (headers['content-type']?.includes('text/event-stream')) {
                        json = url.hostname === 'api.anthropic.com' || text.includes('event: message_start')
                            ? decodeAnthropicStream(text) : decodeOpenAiStream(text);
                    } else if (status >= 400) {
                        // Non-JSON gateway failures still preserve status and retry headers.
                        try { json = JSON.parse(text); }
                        catch { json = { error: { message: redactSensitiveValue(text || `HTTP ${status}`) } }; } // SAFE: error response body only; never substitutes a successful result
                    } else {
                        json = JSON.parse(text);
                    }
                    finish(undefined, { status, headers, text, json, retryCount: 0 });
                } catch (error) {
                    finish(error instanceof Error ? error : new Error(String(error)));
                }
            };
            res.on('end', finishResponse);
        });
        req.on('socket', socket => {
            // A connection kept from an earlier request is already open.
            if (!socket.connecting) connected = true;
            else socket.once(url.protocol === 'https:' ? 'secureConnect' : 'connect', () => { connected = true; });
        });
        req.on('error', error => finish(new ProviderTransportError(error.message)));
        const stop = (error: Error): void => { req.destroy(error); finish(error); };
        const deadline = window.setTimeout(() => stop(new ProviderTransportError('Provider request timed out; it was not automatically resubmitted.')), timeoutMs);
        const permissionPoll = control ? window.setInterval(() => { // SAFE: request-scoped poll cleared by finish() on completion, error, cancellation, and timeout
            try { control?.assertActive(); }
            catch (error) { stop(error instanceof Error ? error : new Error(String(error))); }
        }, PERMISSION_CHECK_INTERVAL_MS) : undefined;
        try {
            // Credential resolution and request construction may have awaited work.
            control?.assertActive();
            // Ending with the complete buffer lets Node set Content-Length.
            // MLX and other local servers can reject chunked POST bodies with 411.
            req.end(body);
        } catch (error) {
            stop(error instanceof Error ? error : new Error(String(error)));
        }
    });
}

function statusIsSuccess(status: number | undefined): boolean {
    return status !== undefined && status >= 200 && status < 300;
}

/** Retry only explicit transient HTTP rejections, never ambiguous network/timeout failures. */
export async function requestProvider(options: RequestUrlParam, control?: AIRequestControl, transport: ProviderTransportOptions = {}): Promise<ProviderHttpResponse> {
    // Cloud calls, key checks and every local server request come through
    // here: nothing leaves while AI is off.
    assertAiNetworkAllowed();
    const maxAttempts = control?.retryPolicy.maxAttempts ?? 1; // SAFE: metadata/key-validation requests make one attempt
    const started = Date.now();
    const deadlineMs = requestTimeout(options, control);
    for (let attempt = 0; ; attempt += 1) {
        control?.assertActive();
        const remaining = deadlineMs - (Date.now() - started);
        if (remaining <= 0) throw new ProviderTransportError('Provider request timed out before retry.');
        const response = await sendProviderRequest(options, control ? { ...control, timeoutMs: remaining } : undefined, transport);
        const classification = classifyProviderError({ status: response.status, responseData: response.json });
        const transient = response.status === 429 || [500, 502, 503, 529].includes(response.status);
        const terminal = classification.aiReason === 'spend_cap' || classification.aiReason === 'quota_exceeded';
        if (!transient || terminal || attempt + 1 >= maxAttempts) return { ...response, retryCount: attempt };
        const retryAfter = response.headers['retry-after'];
        const serverDelay = retryAfter ? (/^\d+(\.\d+)?$/.test(retryAfter) ? Number(retryAfter) * 1000 : Date.parse(retryAfter) - Date.now()) : 0;
        const baseDelayMs = control?.retryPolicy.baseDelayMs ?? 400; // SAFE: only managed generation retries reach this branch
        const delay = Math.max(Number.isFinite(serverDelay) ? serverDelay : 0, baseDelayMs * 2 ** attempt + Math.random() * baseDelayMs);
        if (delay >= deadlineMs - (Date.now() - started)) throw new ProviderTransportError('Provider retry would exceed the request deadline.', response.status, response.headers);
        const until = Date.now() + delay;
        while (Date.now() < until) {
            control?.assertActive();
            await new Promise<void>(resolve => window.setTimeout(resolve, Math.min(100, until - Date.now())));
        }
    }
}
