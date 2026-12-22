import { EventEmitter } from 'node:events';
import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest';
import type { AIRequestControl } from '../ai/types';

const { requestMock } = vi.hoisted(() => ({ requestMock: vi.fn() }));
// The transport loads http and https through nodeModules with require(), which vi.mock('https') does not reach.
vi.mock('../platform/nodeModules', async importOriginal => ({
    ...(await importOriginal<typeof import('../platform/nodeModules')>()),
    nodeHttps: () => ({ request: requestMock }),
    nodeHttp: () => ({ request: requestMock }),
}));
import { requestProvider, decodeAnthropicStream } from './providerTransport';
import { AiNetworkBlockedError, bindAiNetworkGate } from '../ai/runtime/aiNetworkGate';

const options = { url: 'https://api.anthropic.com/v1/messages', method: 'POST', body: 'synthetic fixture' };
const control = (patch: Partial<AIRequestControl> = {}): AIRequestControl => ({
    assertActive: () => undefined, timeoutMs: 10000, retryPolicy: { maxAttempts: 2, baseDelayMs: 0 }, ...patch
});

function mockRequest(status?: number, body: unknown = {}, headers: Record<string, string> = {}) {
    const req = Object.assign(new EventEmitter(), {
        write: vi.fn(),
        destroy: vi.fn((error: Error) => queueMicrotask(() => req.emit('error', error))),
        end: vi.fn(() => {
            if (status === undefined) return;
            queueMicrotask(() => {
                const callback = requestMock.mock.calls.at(-1)?.[2] as (response: unknown) => void;
                const res = Object.assign(new EventEmitter(), { statusCode: status, headers });
                callback(res);
                res.emit('data', Buffer.from(JSON.stringify(body)));
                res.emit('end');
            });
        })
    });
    requestMock.mockReturnValueOnce(req);
    return req;
}

let unbindGate: () => void = () => undefined;
beforeEach(() => { requestMock.mockReset(); unbindGate = bindAiNetworkGate(() => true); });
afterEach(() => { vi.useRealTimers(); unbindGate(); });

describe('AI master switch at the transport', () => {
    it.each([
        ['cloud', options, {}],
        ['local', { ...options, url: 'http://127.0.0.1:1234/v1/models', method: 'GET' }, { allowHttp: true }]
    ] as const)('opens no %s socket while AI is off', async (_kind, requestOptions, transport) => {
        unbindGate();
        unbindGate = bindAiNetworkGate(() => false);
        await expect(requestProvider(requestOptions, control(), transport)).rejects.toBeInstanceOf(AiNetworkBlockedError);
        expect(requestMock).not.toHaveBeenCalled();
    });

    it('opens no socket before the plugin binds the gate', async () => {
        unbindGate();
        await expect(requestProvider(options)).rejects.toBeInstanceOf(AiNetworkBlockedError);
        expect(requestMock).not.toHaveBeenCalled();
    });

    it('reads the switch on every request, so turning AI off takes effect at once', async () => {
        let enabled = true;
        unbindGate();
        unbindGate = bindAiNetworkGate(() => enabled);
        mockRequest(200, { answer: 'fixture' });
        expect(await requestProvider(options, control())).toMatchObject({ status: 200 });
        enabled = false;
        await expect(requestProvider(options, control())).rejects.toBeInstanceOf(AiNetworkBlockedError);
        expect(requestMock).toHaveBeenCalledOnce();
    });
});

describe('cloud transport lifecycle', () => {
    it('allows HTTP only for an explicitly configured Local LLM transport', async () => {
        const localOptions = { ...options, url: 'http://127.0.0.1:1234/v1/chat/completions' };
        await expect(requestProvider(localOptions, control())).rejects.toThrow('require HTTPS');
        expect(requestMock).not.toHaveBeenCalled();
        mockRequest(200, { answer: 'fixture' });
        expect(await requestProvider(localOptions, control(), { allowHttp: true })).toMatchObject({ status: 200 });
    });

    it('sends plain HTTP beyond this computer only with the unencrypted-network opt-in', async () => {
        const lanOptions = { ...options, url: 'http://192.168.1.20:11434/v1/chat/completions' };
        await expect(requestProvider(lanOptions, control(), { allowHttp: true })).rejects.toThrow('only for a Local server on this computer');
        await expect(requestProvider({ ...lanOptions, url: 'http://llm.example.com/v1/models' }, control(), { allowHttp: true }))
            .rejects.toThrow('only for a Local server on this computer');
        expect(requestMock).not.toHaveBeenCalled();
        mockRequest(200, { answer: 'fixture' });
        expect(await requestProvider(lanOptions, control(), { allowHttp: true, allowNetworkHttp: true })).toMatchObject({ status: 200 });
    });

    it('closes a socket that exceeds the configured response bound', async () => {
        const req = mockRequest(200, { answer: 'long fixture response' });
        await expect(requestProvider(options, control(), { maxResponseBytes: 5 })).rejects.toThrow('response size limit');
        expect(req.destroy).toHaveBeenCalledOnce();
    });

    it('retains HTTP status and request diagnostics', async () => {
        mockRequest(401, { error: { message: 'Invalid authentication' } }, { 'request-id': 'fixture-request' });
        const result = await requestProvider(options, control());
        expect(result).toMatchObject({ status: 401, retryCount: 0, headers: { 'request-id': 'fixture-request' } });
        expect(requestMock).toHaveBeenCalledTimes(1);
    });

    it('refuses withdrawn permission before connecting or uploading', async () => {
        await expect(requestProvider(options, control({ assertActive: () => { throw new Error('AI request cancelled'); } }))).rejects.toThrow('AI request cancelled');
        expect(requestMock).not.toHaveBeenCalled();
    });

    it('destroys an active request when permission is withdrawn', async () => {
        vi.useFakeTimers();
        let allowed = true;
        const req = mockRequest();
        const result = requestProvider(options, control({ assertActive: () => { if (!allowed) throw new Error('AI request cancelled'); } }));
        const rejected = expect(result).rejects.toThrow('AI request cancelled');
        allowed = false;
        await vi.advanceTimersByTimeAsync(500);
        await rejected;
        expect(req.destroy).toHaveBeenCalledOnce();
        expect(requestMock).toHaveBeenCalledOnce();
        expect(vi.getTimerCount()).toBe(0);
    });

    // Issue #78: a Local answer can take most of an hour. Waiting for it
    // checks permission twice a second, not ten times.
    it('checks permission twice a second while a long answer is pending', async () => {
        vi.useFakeTimers();
        mockRequest();
        const assertActive = vi.fn();
        const result = requestProvider(options, control({ assertActive, timeoutMs: 60_000 }));
        const rejected = expect(result).rejects.toThrow('timed out');
        const before = assertActive.mock.calls.length;
        await vi.advanceTimersByTimeAsync(10_000);
        expect(assertActive.mock.calls.length - before).toBeLessThanOrEqual(20);
        await vi.advanceTimersByTimeAsync(50_000);
        await rejected;
    });

    it('closes a timed-out connection without resubmitting its manuscript', async () => {
        vi.useFakeTimers();
        const req = mockRequest();
        const rejected = expect(requestProvider(options, control({ timeoutMs: 50 }))).rejects.toThrow('timed out');
        await vi.advanceTimersByTimeAsync(50);
        await rejected;
        expect(req.destroy).toHaveBeenCalledOnce();
        expect(requestMock).toHaveBeenCalledOnce();
        expect(vi.getTimerCount()).toBe(0);
    });

    it('honors Retry-After on explicit transient rejections', async () => {
        vi.useFakeTimers();
        mockRequest(429, { error: { message: 'Rate limit' } }, { 'retry-after': '2' });
        mockRequest(200, { answer: 'ok' });
        const result = requestProvider(options, control());
        await vi.advanceTimersByTimeAsync(1999);
        expect(requestMock).toHaveBeenCalledOnce();
        await vi.advanceTimersByTimeAsync(1);
        expect(await result).toMatchObject({ status: 200, retryCount: 1, json: { answer: 'ok' } });
        expect(requestMock).toHaveBeenCalledTimes(2);
    });

    it('does not retry a spend cap or exhausted account quota', async () => {
        mockRequest(429, { error: { message: 'You have reached your specified API usage limits' } });
        const result = await requestProvider(options, control());
        expect(result.status).toBe(429);
        expect(requestMock).toHaveBeenCalledOnce();
    });

    it('does not follow redirects carrying credentials and manuscript data', async () => {
        mockRequest(302, {}, { location: 'https://unintended.example' });
        await expect(requestProvider(options, control())).rejects.toThrow('redirect refused');
        expect(requestMock).toHaveBeenCalledOnce();
    });
});

const frame = (data: unknown) => `data: ${JSON.stringify(data)}\n\n`;
describe('whether a cloud request ever connected', () => {
    // A request that fails after Node hands it a socket in this state.
    const failAfter = async (socketState: { connecting: boolean }, ...socketEvents: string[]) => {
        const req = mockRequest();
        const ended = vi.fn();
        const result = requestProvider(options, control({ onRequestEnded: ended }));
        const socket = Object.assign(new EventEmitter(), socketState);
        req.emit('socket', socket);
        for (const event of socketEvents) socket.emit(event);
        req.emit('error', new Error('getaddrinfo ENOTFOUND api.anthropic.com'));
        await expect(result).rejects.toThrow('ENOTFOUND');
        return ended.mock.calls;
    };

    it('reports a request that failed before any connection as not connected', async () => {
        expect(await failAfter({ connecting: true })).toEqual([[false]]);
    });

    it('does not count the TCP connection alone: nothing is written before the TLS handshake', async () => {
        expect(await failAfter({ connecting: true }, 'connect')).toEqual([[false]]);
        expect(await failAfter({ connecting: true }, 'connect', 'secureConnect')).toEqual([[true]]);
    });

    it('counts a connection kept from an earlier request as open', async () => {
        expect(await failAfter({ connecting: false })).toEqual([[true]]);
    });

    it('counts an answer as proof of a connection, even from a socket that never said it connected', async () => {
        mockRequest(200, { answer: 'fixture' });
        const ended = vi.fn();
        expect(await requestProvider(options, control({ onRequestEnded: ended }))).toMatchObject({ status: 200 });
        expect(ended.mock.calls).toEqual([[true]]);
    });

    it('settles the request before it reports, so a report that throws cannot leave it hanging', async () => {
        mockRequest(200, { answer: 'fixture' });
        const result = requestProvider(options, control({ onRequestEnded: () => { throw new Error('report failed'); } }));
        await expect(result).resolves.toMatchObject({ status: 200 });
    });

    it('keeps a reporting failure from escaping the socket error handler', async () => {
        const req = mockRequest();
        const report = vi.fn(() => { throw new Error('report failed'); });
        const result = requestProvider(options, control({ onRequestEnded: report }));
        expect(() => req.emit('error', new Error('ECONNRESET'))).not.toThrow();
        await expect(result).rejects.toThrow('ECONNRESET');
        expect(report.mock.calls).toEqual([[false]]);
    });

    it('reports a request stopped before it connected as not connected', async () => {
        vi.useFakeTimers();
        let allowed = true;
        const req = mockRequest();
        const ended = vi.fn();
        const result = requestProvider(options, control({ onRequestEnded: ended, assertActive: () => { if (!allowed) throw new Error('AI request cancelled'); } }));
        req.emit('socket', Object.assign(new EventEmitter(), { connecting: true }));
        const rejected = expect(result).rejects.toThrow('AI request cancelled');
        allowed = false;
        await vi.advanceTimersByTimeAsync(600);
        await rejected;
        expect(ended.mock.calls).toEqual([[false]]);
    });
});

describe('Anthropic streamed response integrity', () => {
    it('assembles text, citations, stop reason, and input/output usage', () => {
        const stream = [
            { type: 'message_start', message: { id: 'm', usage: { input_tokens: 20 } } },
            { type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } },
            { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: 'Answer' } },
            { type: 'content_block_delta', index: 0, delta: { type: 'citations_delta', citation: { type: 'char_location', cited_text: 'Fixture' } } },
            { type: 'message_delta', delta: { stop_reason: 'end_turn' }, usage: { output_tokens: 8 } },
            { type: 'message_stop' }
        ].map(frame).join('');
        expect(decodeAnthropicStream(stream)).toMatchObject({
            stop_reason: 'end_turn', usage: { input_tokens: 20, output_tokens: 8 },
            content: [{ type: 'text', text: 'Answer', citations: [{ cited_text: 'Fixture' }] }]
        });
    });

    it('assembles structured tool arguments', () => {
        const stream = [
            { type: 'message_start', message: { id: 'm' } },
            { type: 'content_block_start', index: 0, content_block: { type: 'tool_use', input: {} } },
            { type: 'content_block_delta', index: 0, delta: { type: 'input_json_delta', partial_json: '{"answer":' } },
            { type: 'content_block_delta', index: 0, delta: { type: 'input_json_delta', partial_json: '"ok"}' } },
            { type: 'message_stop' }
        ].map(frame).join('');
        expect(decodeAnthropicStream(stream)).toMatchObject({ content: [{ input: { answer: 'ok' } }] });
    });

    it('rejects a partial stream or server error even after receiving text', () => {
        const partial = frame({ type: 'message_start', message: { id: 'm' } });
        expect(() => decodeAnthropicStream(partial)).toThrow('before message_stop');
        expect(() => decodeAnthropicStream(partial + frame({ type: 'error', error: { message: 'overloaded' } }))).toThrow('overloaded');
    });
});
