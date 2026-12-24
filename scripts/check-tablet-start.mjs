#!/usr/bin/env node
/**
 * Loads the built main.js the way Obsidian on iPad would: no Node modules
 * (fs, child_process, os, path, crypto, http, https), no Electron, no Buffer
 * and no process. The file must load without touching any of them.
 *
 * Mac-only parts (Publish and export, AI, Inquiry) may still use Node, but
 * only when the feature runs, through src/platform/nodeModules.ts. Anything
 * that reaches Node while main.js loads would stop the plugin on an iPad
 * before the timeline draws.
 *
 * This covers loading the file. What onload does is checked in Obsidian Test
 * with mobile emulation (see docs/engineering/tablet.md).
 *
 * Usage: node scripts/check-tablet-start.mjs [path/to/main.js]
 */
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { webcrypto } from 'node:crypto';
import { builtinModules } from 'node:module';
import { fileURLToPath } from 'node:url';

const NODE_ONLY = new Set([...builtinModules, ...builtinModules.map((name) => `node:${name}`), 'electron']);

/** A stand-in for Obsidian and CodeMirror: any property, call or `new` gives another stand-in. */
function standIn(label) {
    const target = function () {};
    return new Proxy(target, {
        get(_t, key) {
            if (key === 'prototype') return target.prototype;
            if (key === Symbol.toPrimitive) return () => label;
            if (key === Symbol.iterator) return undefined;
            if (key === 'then') return undefined;
            return standIn(`${label}.${String(key)}`);
        },
        apply() { return standIn(`${label}()`); },
        construct() { return standIn(`new ${label}`); },
    });
}

export function checkTabletStart(mainJsPath) {
    const code = fs.readFileSync(mainJsPath, 'utf8');
    const reached = [];
    const tabletRequire = (name) => {
        // Recorded rather than thrown, so one run names every module asked for.
        if (NODE_ONLY.has(name) && !reached.includes(name)) reached.push(name);
        return standIn(name);
    };
    const sandbox = {
        console: { log() {}, info() {}, warn() {}, error() {}, debug() {} },
        setTimeout, clearTimeout, setInterval, clearInterval, queueMicrotask,
        TextEncoder, TextDecoder, URL, URLSearchParams, atob, btoa, structuredClone,
        AbortController, Blob, fetch: () => Promise.reject(new Error('no network in this check')),
        crypto: webcrypto,
        document: standIn('document'),
        navigator: standIn('navigator'),
        activeDocument: standIn('activeDocument'),
        activeWindow: standIn('activeWindow'),
        localStorage: standIn('localStorage'),
        requestAnimationFrame: () => 0,
        cancelAnimationFrame: () => {},
        HTMLElement: function HTMLElement() {},
        SVGElement: function SVGElement() {},
        Element: function Element() {},
        Node: function Node() {},
        Event: function Event() {},
        CustomEvent: function CustomEvent() {},
        MutationObserver: function MutationObserver() {},
        ResizeObserver: function ResizeObserver() {},
        IntersectionObserver: function IntersectionObserver() {},
        getComputedStyle: () => standIn('style'),
        matchMedia: () => standIn('mediaQuery'),
        // An iPad's window has no loader. This one records the ask, so the failure names the module.
        require: tabletRequire,
    };
    sandbox.window = sandbox;
    sandbox.self = sandbox;
    sandbox.globalThis = sandbox;
    const context = vm.createContext(sandbox);
    const wrapped = vm.runInContext(`(function (require, module, exports) {\n${code}\n})`, context, { filename: mainJsPath });
    const module = { exports: {} };
    try {
        wrapped(tabletRequire, module, module.exports);
    } catch (error) {
        const where = reached.length > 0 ? `It asked for ${reached.join(', ')} while loading.` : '';
        return { ok: false, message: `${error instanceof Error ? error.message : String(error)}. ${where}`.trim() };
    }
    if (reached.length > 0) {
        return { ok: false, message: `It asked for ${reached.join(', ')} while loading.` };
    }
    if (typeof module.exports.default !== 'function') {
        return { ok: false, message: 'main.js loaded but gave no plugin class.' };
    }
    return { ok: true, message: 'main.js loads without Node, Electron, Buffer or process.' };
}

const isCli = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isCli) {
    const target = process.argv[2] ?? 'build/main.js';
    const result = checkTabletStart(target);
    if (result.ok) {
        if (!process.argv.includes('--quiet')) console.log(`Tablet start check: ${result.message}`);
    } else {
        console.error(`Tablet start check failed for ${target}: ${result.message}`);
        process.exit(1);
    }
}
