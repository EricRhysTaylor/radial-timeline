/*
 * Radial Timeline (tm) Plugin for Obsidian
 * Copyright (c) 2025 Eric Rhys Taylor
 * Licensed under the Radial Timeline Source-Available License. See LICENSE file for details.
 */
/**
 * Typed access to the binary assets embedded in `main.js`.
 *
 * Obsidian's plugin installer downloads only `manifest.json`, `main.js` and
 * `styles.css` from a release. Anything else — fonts, the Word reference
 * document, images — never reaches a user who installed through the Community
 * Plugins browser, no matter what the build copies into `./release/`.
 *
 * So the plugin carries those bytes itself. `scripts/embed-plugin-assets.mjs`
 * base64-encodes each file at build time into `src/generated/embeddedAssets.ts`;
 * this module is the only place that decodes them.
 *
 * Consumers get bytes (to write into the vault) or a data URI (to hand to an
 * `<img src>` / SVG `href`). Nothing reads a loose file from the plugin folder.
 */
import { EMBEDDED_ASSETS, type EmbeddedAssetKey } from '../generated/embeddedAssets';

export type { EmbeddedAssetKey };

/**
 * Decoded bytes for an embedded asset.
 *
 * Throws when the key is absent. That can only happen if the generated module
 * drifted from its callers, which is a build defect, not a runtime condition —
 * failing loudly here beats writing a zero-byte font into a user's vault.
 */
export function getEmbeddedAssetBytes(key: EmbeddedAssetKey): Uint8Array {
    const asset = EMBEDDED_ASSETS[key];
    if (!asset) {
        throw new Error(`Embedded asset not found: ${key}. The plugin build is incomplete.`);
    }
    // atob, not Node's Buffer: the Inquiry icon is decoded at startup, and an
    // iPad has no Buffer.
    const binary = atob(asset.base64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    if (bytes.length !== asset.bytes) {
        throw new Error(
            `Embedded asset ${key} decoded to ${bytes.length} bytes, expected ${asset.bytes}. ` +
            `The plugin build is corrupt.`
        );
    }
    return bytes;
}

/** An embedded text asset (an SVG icon, a template), decoded as UTF-8. */
export function getEmbeddedAssetText(key: EmbeddedAssetKey): string {
    return new TextDecoder('utf-8').decode(getEmbeddedAssetBytes(key));
}

/** Expected decoded size, for verifying a file after it is written to disk. */
export function getEmbeddedAssetByteLength(key: EmbeddedAssetKey): number {
    const asset = EMBEDDED_ASSETS[key];
    if (!asset) {
        throw new Error(`Embedded asset not found: ${key}. The plugin build is incomplete.`);
    }
    return asset.bytes;
}

/**
 * `data:` URI for an embedded asset, for image consumers that previously
 * resolved a plugin-folder path via `vault.adapter.getResourcePath`.
 */
export function getEmbeddedAssetDataUri(key: EmbeddedAssetKey): string {
    const asset = EMBEDDED_ASSETS[key];
    if (!asset) {
        throw new Error(`Embedded asset not found: ${key}. The plugin build is incomplete.`);
    }
    return `data:${asset.mime};base64,${asset.base64}`;
}

