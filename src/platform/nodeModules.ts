/*
 * Radial Timeline (tm) Plugin for Obsidian
 * Copyright (c) 2025 Eric Rhys Taylor
 * Licensed under the Radial Timeline Source-Available License. See LICENSE file for details.
 */
/**
 * The Mac and PC parts of Node, loaded only when a desktop feature runs.
 *
 * Obsidian on iPad and iPhone has no Node: no file system outside the vault,
 * no Pandoc launcher, no raw network sockets. A top-level `import ... from
 * 'fs'` runs while main.js loads, so one such import anywhere stops the whole
 * plugin on a tablet before the timeline draws.
 *
 * So plugin code never imports a Node module directly. It calls one of the
 * functions below at the moment it needs the module. On a tablet they throw,
 * which can only happen if a desktop-only feature was left reachable there.
 * `scripts/check-tablet-start.mjs` fails the build if main.js reaches Node
 * while it loads.
 */
import { Platform } from 'obsidian';

declare global {
    interface Window {
        /** Obsidian's desktop app puts Node's loader on its window. iPad and iPhone have none. */
        require(name: 'fs'): typeof import('fs');
        require(name: 'fs/promises'): typeof import('fs/promises');
        require(name: 'path'): typeof import('path');
        require(name: 'os'): typeof import('os');
        require(name: 'child_process'): typeof import('child_process');
        require(name: 'crypto'): typeof import('crypto');
        require(name: 'http'): typeof import('http');
        require(name: 'https'): typeof import('https');
        require(name: 'string_decoder'): typeof import('string_decoder');
    }
}

/**
 * True on a Mac or PC. False on iPad and iPhone, where PDF and Word
 * manuscripts, the Publish settings, AI and Inquiry are not offered.
 */
export function hasDesktopFeatures(): boolean {
    return !Platform.isMobile;
}

const notOnTablet = (name: string): Error => new Error(`Radial Timeline: "${name}" is only available on a Mac or PC.`);

export function nodeFs(): typeof import('fs') {
    if (Platform.isMobile) throw notOnTablet('fs');
    return window.require('fs'); // SAFE: desktop-only, loaded when a desktop feature runs; never on iPad.
}

export function nodeFsPromises(): typeof import('fs/promises') {
    if (Platform.isMobile) throw notOnTablet('fs/promises');
    return window.require('fs/promises'); // SAFE: desktop-only, loaded when a desktop feature runs.
}

export function nodePath(): typeof import('path') {
    if (Platform.isMobile) throw notOnTablet('path');
    return window.require('path'); // SAFE: desktop-only, loaded when a desktop feature runs; never on iPad.
}

export function nodeOs(): typeof import('os') {
    if (Platform.isMobile) throw notOnTablet('os');
    return window.require('os'); // SAFE: desktop-only, loaded when a desktop feature runs; never on iPad.
}

export function nodeChildProcess(): typeof import('child_process') {
    if (Platform.isMobile) throw notOnTablet('child_process');
    return window.require('child_process'); // SAFE: desktop-only Pandoc and toolchain launcher; never on iPad.
}

export function nodeCrypto(): typeof import('crypto') {
    if (Platform.isMobile) throw notOnTablet('crypto');
    return window.require('crypto'); // SAFE: desktop-only fingerprints, loaded when a desktop feature runs.
}

export function nodeHttp(): typeof import('http') {
    if (Platform.isMobile) throw notOnTablet('http');
    return window.require('http'); // SAFE: desktop-only Local LLM endpoints; never on iPad.
}

export function nodeHttps(): typeof import('https') {
    if (Platform.isMobile) throw notOnTablet('https');
    return window.require('https'); // SAFE: desktop-only AI streaming and cancel; never on iPad.
}

export function nodeStringDecoder(): typeof import('string_decoder') {
    if (Platform.isMobile) throw notOnTablet('string_decoder');
    return window.require('string_decoder'); // SAFE: desktop-only AI streaming text.
}
