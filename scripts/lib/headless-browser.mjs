/**
 * A hidden Chromium page for checks that need a real layout engine.
 *
 * It uses a browser that is already on the machine and adds no package: the
 * DevTools protocol runs over two pipes, so there is no port to collide with
 * another agent's Obsidian Test or Chrome, and no WebSocket (CI runs Node 20).
 * Each run gets its own empty profile, deleted afterwards; nobody's own Chrome
 * profile, tabs or sign-ins are touched.
 */
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

/** Chromium builds in a Playwright browser folder, newest first. */
function playwrightBrowsers(root) {
    if (!root || !fs.existsSync(root)) return [];
    const revision = name => Number(name.split('-').pop());
    return fs.readdirSync(root)
        .filter(name => /^chromium(_headless_shell)?-\d+$/.test(name))
        .sort((a, b) => revision(b) - revision(a) || b.length - a.length)
        .flatMap(name => fs.readdirSync(path.join(root, name))
            .filter(folder => folder.startsWith('chrome-'))
            .flatMap(folder => [
                path.join(root, name, folder, 'chrome-headless-shell'),
                path.join(root, name, folder, 'headless_shell'),
                path.join(root, name, folder, 'chrome'),
            ]));
}

/** The browser to run: RT_LAYOUT_BROWSER, a Playwright Chromium, or an installed Chrome. */
export function findBrowser() {
    if (process.env.RT_LAYOUT_BROWSER) {
        if (fs.existsSync(process.env.RT_LAYOUT_BROWSER)) return process.env.RT_LAYOUT_BROWSER;
        throw new Error(`RT_LAYOUT_BROWSER is set to ${process.env.RT_LAYOUT_BROWSER}, which does not exist.`);
    }
    const candidates = [
        ...playwrightBrowsers(process.env.PLAYWRIGHT_BROWSERS_PATH),
        ...playwrightBrowsers(path.join(os.homedir(), 'Library/Caches/ms-playwright')),
        ...playwrightBrowsers(path.join(os.homedir(), '.cache/ms-playwright')),
        ...playwrightBrowsers('/opt/pw-browsers'),
        '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
        '/usr/bin/google-chrome',
        '/usr/bin/chromium',
        '/usr/bin/chromium-browser',
    ];
    const found = candidates.find(candidate => fs.existsSync(candidate));
    if (!found) {
        throw new Error('No Chromium or Chrome on this machine. Install Google Chrome, or set RT_LAYOUT_BROWSER to a Chromium program.');
    }
    return found;
}

/**
 * Delete a killed browser's profile. Its helper processes outlive it for a
 * moment and go on writing there, which fails a removal under way with
 * ENOTEMPTY. Node's own retries don't look for new files, so each try here
 * starts the removal again.
 */
async function removeProfile(profile, { timeoutMs = 10000 } = {}) {
    const stopAt = Date.now() + timeoutMs;
    for (;;) {
        try {
            fs.rmSync(profile, { recursive: true, force: true });
            return;
        } catch (error) {
            if (error.code !== 'ENOTEMPTY' || Date.now() > stopAt) throw error;
        }
        await new Promise(resolve => setTimeout(resolve, 100));
    }
}

/** Open one page. Returns { send, evaluate, close }; send is a raw DevTools call. */
export async function openPage(url, { timeoutMs = 30000 } = {}) {
    const program = findBrowser();
    const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'rt-layout-'));
    const child = spawn(program, [
        '--headless', '--remote-debugging-pipe', `--user-data-dir=${profile}`,
        '--no-first-run', '--no-default-browser-check', '--disable-extensions', '--disable-gpu',
        '--force-device-scale-factor=1', '--hide-scrollbars', '--allow-file-access-from-files',
        // Draw each frame as soon as the last is done: same frames, no waiting for a 60 Hz clock.
        '--disable-frame-rate-limit', '--disable-gpu-vsync',
        // GitHub's Linux runners do not allow Chromium's own sandbox. The only page opened is ours.
        ...(process.platform === 'linux' ? ['--no-sandbox'] : []),
        'about:blank',
    ], { stdio: ['ignore', 'ignore', 'pipe', 'pipe', 'pipe'] });

    let stderr = '';
    child.stderr.on('data', chunk => { stderr = (stderr + chunk).slice(-4000); });
    const pending = new Map();
    const problems = [];
    let nextId = 0;
    let gone = null;
    let loaded = () => {};
    let loadFailed = () => {};
    const failAll = error => {
        gone = error;
        loadFailed(error);
        for (const { reject } of pending.values()) reject(error);
        pending.clear();
    };
    const exited = new Promise(resolve => {
        child.once('exit', code => {
            failAll(new Error(`The browser stopped (code ${code}).\n${stderr.trim()}`));
            resolve();
        });
        child.once('error', error => {
            failAll(new Error(`Could not start ${program}: ${error.message}`));
            if (child.pid === undefined) resolve(); // It never ran, so it will never exit.
        });
    });
    child.stdio[3].on('error', () => {}); // The exit handler above reports a browser that went away.

    let buffer = Buffer.alloc(0);
    child.stdio[4].on('data', chunk => {
        buffer = Buffer.concat([buffer, chunk]);
        let end;
        while ((end = buffer.indexOf(0)) >= 0) {
            const message = JSON.parse(buffer.toString('utf8', 0, end));
            buffer = buffer.subarray(end + 1);
            if (message.id !== undefined) {
                const waiting = pending.get(message.id);
                pending.delete(message.id);
                if (message.error) waiting?.reject(new Error(message.error.message));
                else waiting?.resolve(message.result);
            } else if (message.method === 'Page.loadEventFired') {
                loaded();
            } else if (message.method === 'Runtime.exceptionThrown') {
                const { exception, text } = message.params.exceptionDetails;
                problems.push(exception?.description ?? text);
            }
        }
    });

    const command = (method, params, sessionId) => new Promise((resolve, reject) => {
        if (gone) { reject(gone); return; }
        const id = ++nextId;
        const timer = setTimeout(() => {
            pending.delete(id);
            reject(new Error(`The browser did not answer ${method} within ${timeoutMs / 1000} s.`));
        }, timeoutMs);
        const settle = done => value => { clearTimeout(timer); done(value); };
        pending.set(id, { resolve: settle(resolve), reject: settle(reject) });
        child.stdio[3].write(`${JSON.stringify({ id, method, params, sessionId })}\0`);
    });

    const close = async () => {
        if (!gone) child.kill('SIGKILL');
        await exited;
        await removeProfile(profile);
    };

    try {
        const { targetId } = await command('Target.createTarget', { url: 'about:blank' });
        const { sessionId } = await command('Target.attachToTarget', { targetId, flatten: true });
        const send = (method, params = {}) => command(method, params, sessionId);
        await send('Page.enable');
        await send('Runtime.enable');
        const load = new Promise((resolve, reject) => {
            const timer = setTimeout(() => reject(new Error(`${url} did not finish loading within ${timeoutMs / 1000} s.`)), timeoutMs);
            loaded = () => { clearTimeout(timer); resolve(); };
            loadFailed = error => { clearTimeout(timer); reject(error); };
        });
        const opened = send('Page.navigate', { url }).then(({ errorText }) => {
            if (errorText) throw new Error(`Could not open ${url}: ${errorText}`);
        });
        await Promise.all([opened, load]).finally(() => loaded());
        const evaluate = async expression => {
            const { result, exceptionDetails } = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
            if (exceptionDetails) throw new Error(exceptionDetails.exception?.description ?? exceptionDetails.text);
            return result.value;
        };
        return { send, evaluate, close, problems, program };
    } catch (error) {
        await close();
        throw error;
    }
}
