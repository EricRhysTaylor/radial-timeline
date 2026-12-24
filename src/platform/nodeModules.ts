/*
 * Radial Timeline (tm) Plugin for Obsidian
 * Copyright (c) 2025 Eric Rhys Taylor
 * Licensed under a Source-Available, Non-Commercial License. See LICENSE file for details.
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
    return require('fs') as typeof NodeFs; // SAFE: desktop-only, loaded when a desktop feature runs; never on iPad.
}

export function nodeFsPromises(): typeof NodeFsPromises {
    assertDesktop('fs/promises');
    return require('fs/promises') as typeof NodeFsPromises; // SAFE: desktop-only, loaded when a desktop feature runs.
}

export function nodePath(): typeof NodePath {
    assertDesktop('path');
    return require('path') as typeof NodePath; // SAFE: desktop-only, loaded when a desktop feature runs; never on iPad.
}

export function nodeOs(): typeof NodeOs {
    assertDesktop('os');
    return require('os') as typeof NodeOs; // SAFE: desktop-only, loaded when a desktop feature runs; never on iPad.
}

export function nodeChildProcess(): typeof NodeChildProcess {
    assertDesktop('child_process');
    return require('child_process') as typeof NodeChildProcess; // SAFE: desktop-only Pandoc and toolchain launcher; never on iPad.
}

export function nodeCrypto(): typeof NodeCrypto {
    assertDesktop('crypto');
    return require('crypto') as typeof NodeCrypto; // SAFE: desktop-only fingerprints, loaded when a desktop feature runs.
}

export function nodeHttp(): typeof NodeHttp {
    assertDesktop('http');
    return require('http') as typeof NodeHttp; // SAFE: desktop-only Local LLM endpoints; never on iPad.
}

export function nodeHttps(): typeof NodeHttps {
    assertDesktop('https');
    return require('https') as typeof NodeHttps; // SAFE: desktop-only AI streaming and cancel; never on iPad.
}

export function nodeStringDecoder(): typeof NodeStringDecoder {
    assertDesktop('string_decoder');
    return require('string_decoder') as typeof NodeStringDecoder; // SAFE: desktop-only AI streaming text.
}
