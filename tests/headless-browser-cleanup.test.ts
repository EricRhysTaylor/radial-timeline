import { chmodSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { openPage } from '../scripts/lib/headless-browser.mjs';

/**
 * Stands in for Chromium: answers each DevTools call, and has a helper process
 * that goes on writing in the profile for a while after the browser is killed,
 * as Chromium's own helpers do.
 */
const BROWSER = `#!${process.execPath}
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const profile = process.argv.find(argument => argument.startsWith('--user-data-dir=')).split('=')[1];
fs.writeFileSync(process.env.RT_TEST_PROFILE_NOTE, profile);
const helper = \`
    const fs = require('node:fs');
    const path = require('node:path');
    const folder = path.join(process.argv[1], 'Default');
    fs.mkdirSync(folder, { recursive: true });
    let count = 0;
    let stopAt = Infinity;
    const write = () => {
        if (stopAt === Infinity && process.ppid !== Number(process.argv[2])) stopAt = Date.now() + 2500;
        if (Date.now() > stopAt) process.exit();
        for (let i = 0; i < 20; i++) try { fs.writeFileSync(path.join(folder, 'file-' + count++), 'x'); } catch {}
        setImmediate(write);
    };
    write();
\`;
spawn(process.execPath, ['-e', helper, profile, String(process.pid)], { stdio: 'ignore' });
const input = fs.createReadStream(null, { fd: 3 });
const send = message => fs.writeSync(4, JSON.stringify(message) + '\\0');
let text = '';
input.on('data', chunk => {
    text += chunk;
    let end;
    while ((end = text.indexOf('\\0')) >= 0) {
        const { id, method } = JSON.parse(text.slice(0, end));
        text = text.slice(end + 1);
        send({ id, result: { targetId: 'page', sessionId: 'session' } });
        if (method === 'Page.navigate') {
            const ready = () => fs.existsSync(path.join(profile, 'Default')) ? send({ method: 'Page.loadEventFired', params: {} }) : setTimeout(ready, 20);
            ready();
        }
    }
});
`;

let folder: string;
beforeEach(() => {
    folder = mkdtempSync(path.join(tmpdir(), 'rt-fake-browser-'));
    writeFileSync(path.join(folder, 'browser.cjs'), BROWSER);
    chmodSync(path.join(folder, 'browser.cjs'), 0o755);
    vi.stubEnv('RT_LAYOUT_BROWSER', path.join(folder, 'browser.cjs'));
    vi.stubEnv('RT_TEST_PROFILE_NOTE', path.join(folder, 'profile'));
});
afterEach(() => {
    vi.unstubAllEnvs();
    rmSync(folder, { recursive: true, force: true });
});

it('removes the profile while the browser\'s helpers are still writing in it', async () => {
    const page = await openPage('about:blank');
    const profile = readFileSync(path.join(folder, 'profile'), 'utf8');
    expect(existsSync(profile)).toBe(true);
    await page.close();
    expect(existsSync(profile)).toBe(false);
}, 20000);
