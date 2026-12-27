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
import type * as NodeChildProcess from 'child_process'; // SAFE: type only; erased from main.js.
import type * as NodeCrypto from 'crypto';
import type * as NodeFs from 'fs'; // SAFE: type only; erased from main.js.
import type * as NodeFsPromises from 'fs/promises';
import type * as NodeHttp from 'http'; // SAFE: type only; erased from main.js.
import type * as NodeHttps from 'https'; // SAFE: type only; erased from main.js.
import type * as NodeOs from 'os'; // SAFE: type only; erased from main.js.
import type * as NodePath from 'path'; // SAFE: type only; erased from main.js.
import type * as NodeStringDecoder from 'string_decoder';

declare global {
    interface Window {
        /** Obsidian's desktop app puts Node's loader on its window. iPad and iPhone have none. */
        require(name: 'fs'): typeof NodeFs;
        require(name: 'fs/promises'): typeof NodeFsPromises;
        require(name: 'path'): typeof NodePath;
        require(name: 'os'): typeof NodeOs;
        require(name: 'child_process'): typeof NodeChildProcess;
        require(name: 'crypto'): typeof NodeCrypto;
        require(name: 'http'): typeof NodeHttp;
        require(name: 'https'): typeof NodeHttps;
        require(name: 'string_decoder'): typeof NodeStringDecoder;
    }
}

/**
 * True on a Mac or PC. False on iPad and iPhone, where PDF and Word
 * manuscripts, the Publish settings, AI and Inquiry are not offered.
 */
export function hasDesktopFeatures(): boolean {
    return !Platform.isMobile;
}

function assertDesktop(name: string): void {
    if (!hasDesktopFeatures()) {
        throw new Error(`Radial Timeline: "${name}" is only available on a Mac or PC.`);
    }
}

export function nodeFs(): typeof NodeFs {
    assertDesktop('fs');
    return window.require('fs'); // SAFE: desktop-only, loaded when a desktop feature runs; never on iPad.
}

export function nodeFsPromises(): typeof NodeFsPromises {
    assertDesktop('fs/promises');
    return window.require('fs/promises'); // SAFE: desktop-only, loaded when a desktop feature runs.
}

export function nodePath(): typeof NodePath {
    assertDesktop('path');
    return window.require('path'); // SAFE: desktop-only, loaded when a desktop feature runs; never on iPad.
}

export function nodeOs(): typeof NodeOs {
    assertDesktop('os');
    return window.require('os'); // SAFE: desktop-only, loaded when a desktop feature runs; never on iPad.
}

export function nodeChildProcess(): typeof NodeChildProcess {
    assertDesktop('child_process');
    return window.require('child_process'); // SAFE: desktop-only Pandoc and toolchain launcher; never on iPad.
}

export function nodeCrypto(): typeof NodeCrypto {
    assertDesktop('crypto');
    return window.require('crypto'); // SAFE: desktop-only fingerprints, loaded when a desktop feature runs.
}

export function nodeHttp(): typeof NodeHttp {
    assertDesktop('http');
    return window.require('http'); // SAFE: desktop-only Local LLM endpoints; never on iPad.
}

export function nodeHttps(): typeof NodeHttps {
    assertDesktop('https');
    return window.require('https'); // SAFE: desktop-only AI streaming and cancel; never on iPad.
}

export function nodeStringDecoder(): typeof NodeStringDecoder {
    assertDesktop('string_decoder');
    return window.require('string_decoder'); // SAFE: desktop-only AI streaming text.
}
