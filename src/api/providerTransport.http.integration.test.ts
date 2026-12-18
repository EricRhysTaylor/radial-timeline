import { createServer, type Server } from 'node:http';
import { createServer as createTlsServer, globalAgent } from 'node:https';
import { createServer as createTcpServer, type AddressInfo, type Socket } from 'node:net';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { once } from 'node:events';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { requestProvider } from './providerTransport';
import { bindAiNetworkGate } from '../ai/runtime/aiNetworkGate';

let server: Server | undefined;
let unbindGate: () => void = () => undefined;
beforeEach(() => { unbindGate = bindAiNetworkGate(() => true); });

afterEach(async () => {
    unbindGate();
    if (!server) return;
    server.closeAllConnections();
    await new Promise<void>((resolve, reject) => server!.close(error => error ? reject(error) : resolve()));
    server = undefined;
});

describe('whether a request ever connected, on real sockets', () => {
    const listen = async (handler: Parameters<typeof createServer>[1]): Promise<number> => {
        server = createServer(handler);
        server.listen(0, '127.0.0.1');
        await once(server, 'listening');
        const address = server.address();
        if (!address || typeof address === 'string') throw new Error('Test server has no TCP address');
        return address.port;
    };
    const send = (port: number, ended: boolean[]) => requestProvider({
        url: `http://127.0.0.1:${port}/v1/chat/completions`, method: 'POST', body: '{}', headers: { 'Content-Type': 'application/json' }
    }, {
        assertActive: () => undefined, timeoutMs: 5000, retryPolicy: { maxAttempts: 1, baseDelayMs: 0 },
        onRequestEnded: connected => { ended.push(connected); }
    }, { allowHttp: true });

    it('reports an answered request as connected', async () => {
        const port = await listen((_req, res) => { res.setHeader('Content-Type', 'application/json'); res.end('{}'); });
        const ended: boolean[] = [];
        expect((await send(port, ended)).status).toBe(200);
        expect(ended).toEqual([true]);
    });

    it('reports a request the server dropped unanswered as connected: it may have been read', async () => {
        const port = await listen(req => { req.socket.destroy(); });
        const ended: boolean[] = [];
        await expect(send(port, ended)).rejects.toThrow();
        expect(ended).toEqual([true]);
    });

    it('reports a request to an address where nothing listens as not connected', async () => {
        const port = await listen(() => undefined);
        await new Promise<void>((resolve, reject) => server!.close(error => error ? reject(error) : resolve()));
        server = undefined;
        const ended: boolean[] = [];
        await expect(send(port, ended)).rejects.toThrow('ECONNREFUSED');
        expect(ended).toEqual([false]);
    });
});

/** A certificate for 127.0.0.1 that lives for this test run only; null where openssl is not installed. */
function selfSignedCertificate(): { key: string; cert: string } | null {
    const dir = mkdtempSync(join(tmpdir(), 'rt-transport-tls-'));
    try {
        execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '1', '-subj', '/CN=127.0.0.1',
            '-addext', 'subjectAltName=IP:127.0.0.1', '-keyout', join(dir, 'key.pem'), '-out', join(dir, 'cert.pem')], { stdio: 'ignore' });
        return { key: readFileSync(join(dir, 'key.pem'), 'utf8'), cert: readFileSync(join(dir, 'cert.pem'), 'utf8') };
    } catch (error) {
        // Only a missing executable warrants a skip. A broken certificate setup must fail the suite.
        if (error instanceof Error && 'code' in error && error.code === 'ENOENT'
            && 'path' in error && error.path === 'openssl') return null;
        throw error;
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
}

const tls = selfSignedCertificate();

// Cloud calls are HTTPS only, so these are the sockets that decide whether a
// failed call may have been charged.
describe('whether an HTTPS request ever connected, on real TLS sockets', () => {
    const withCertificate = it.skipIf(!tls);
    const cleanup: Array<() => void | Promise<void>> = [];
    afterEach(async () => { for (const step of cleanup.splice(0).reverse()) await step(); });

    const trustTestCertificate = (): void => {
        const before = globalAgent.options.ca;
        globalAgent.options.ca = tls!.cert;
        cleanup.push(() => { globalAgent.options.ca = before; });
    };
    const listen = async (handler: Parameters<typeof createTlsServer>[1]): Promise<number> => {
        const tlsServer = createTlsServer({ key: tls!.key, cert: tls!.cert }, handler);
        tlsServer.listen(0, '127.0.0.1');
        await once(tlsServer, 'listening');
        cleanup.push(() => { tlsServer.closeAllConnections(); return new Promise<void>(resolve => tlsServer.close(() => resolve())); });
        return (tlsServer.address() as AddressInfo).port;
    };
    const send = (port: number, ended: boolean[], timeoutMs = 5000) => requestProvider({
        url: `https://127.0.0.1:${port}/v1/messages`, method: 'POST', body: '{"text":"fixture"}', headers: { 'Content-Type': 'application/json' }
    }, {
        assertActive: () => undefined, timeoutMs, retryPolicy: { maxAttempts: 1, baseDelayMs: 0 },
        onRequestEnded: connected => { ended.push(connected); }
    });

    withCertificate('reports an answered request as connected', async () => {
        trustTestCertificate();
        const port = await listen((_req, res) => { res.setHeader('Content-Type', 'application/json'); res.end('{}'); });
        const ended: boolean[] = [];
        expect((await send(port, ended)).status).toBe(200);
        expect(ended).toEqual([true]);
    });

    withCertificate('reports a request dropped after the handshake as connected: the server had it', async () => {
        trustTestCertificate();
        let received = 0;
        const port = await listen(req => { received++; req.socket.destroy(); });
        const ended: boolean[] = [];
        await expect(send(port, ended)).rejects.toThrow();
        expect(received).toBe(1);
        expect(ended).toEqual([true]);
    });

    withCertificate('reports a failed handshake as not connected: the server never saw the request', async () => {
        // The certificate is not trusted, as behind a sign-in page on public wifi.
        let received = 0;
        const port = await listen(() => { received++; });
        const ended: boolean[] = [];
        await expect(send(port, ended)).rejects.toThrow(/self[- ]signed certificate/i);
        expect(received).toBe(0);
        expect(ended).toEqual([false]);
    });

    it('reports a handshake that never finishes as not connected', async () => {
        // The TCP connection opens and the other end says nothing more.
        const silent = createTcpServer();
        const sockets: Socket[] = [];
        silent.on('connection', socket => { sockets.push(socket); });
        silent.listen(0, '127.0.0.1');
        await once(silent, 'listening');
        cleanup.push(() => { for (const socket of sockets) socket.destroy(); return new Promise<void>(resolve => silent.close(() => resolve())); });
        const ended: boolean[] = [];
        await expect(send((silent.address() as AddressInfo).port, ended, 300)).rejects.toThrow('timed out');
        expect(sockets).toHaveLength(1);
        expect(ended).toEqual([false]);
    });
});

describe('provider request body framing', () => {
    const manuscript = JSON.stringify({ text: 'The café lantern — 海' });
    it.each([
        { name: 'UTF-8 text', body: manuscript },
        { name: 'binary body', body: new Uint8Array(Buffer.from(manuscript)).buffer }
    ])('works with a server requiring Content-Length for $name', async ({ body }) => {
        server = createServer((req, res) => {
            if (!req.headers['content-length']) {
                res.writeHead(411);
                res.end(JSON.stringify({ error: 'Length required' }));
                return;
            }
            const chunks: Buffer[] = [];
            req.on('data', (chunk: Buffer) => chunks.push(chunk));
            req.on('end', () => {
                const received = Buffer.concat(chunks);
                res.setHeader('Content-Type', 'application/json');
                res.end(JSON.stringify({
                    text: received.toString('utf8'),
                    bytes: received.length,
                    declaredBytes: Number(req.headers['content-length']),
                    chunked: req.headers['transfer-encoding'] === 'chunked'
                }));
            });
        });
        server.listen(0, '127.0.0.1');
        await once(server, 'listening');
        const address = server.address();
        if (!address || typeof address === 'string') throw new Error('Test server has no TCP address');
        const result = await requestProvider({
            url: `http://127.0.0.1:${address.port}/v1/chat/completions`,
            method: 'POST',
            body,
            headers: { 'Content-Type': 'application/json' }
        }, undefined, { allowHttp: true });
        expect(result.status).toBe(200);
        expect(result.json).toEqual({
            text: manuscript,
            bytes: Buffer.byteLength(manuscript, 'utf8'),
            declaredBytes: Buffer.byteLength(manuscript, 'utf8'),
            chunked: false
        });
    });
});
