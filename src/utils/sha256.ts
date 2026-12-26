/*
 * Radial Timeline (tm) Plugin for Obsidian
 * Copyright (c) 2025 Eric Rhys Taylor
 * Licensed under the Radial Timeline Source-Available License. See LICENSE file for details.
 */

/*
 * SHA-256 of a text, for the fingerprints that scene notes and Pulse passage
 * links are compared by. Those run on iPad and iPhone too, where Node's crypto
 * is missing, and inside synchronous writes, where the browser's own (async)
 * digest can't be used. The hex is the same as Node's, so a fingerprint saved
 * on a Mac matches on an iPad.
 */

/** The first 32 bits of the fractional parts of the cube roots of the first 64 primes (FIPS 180-4). */
const ROUND_CONSTANTS = new Uint32Array([
    0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
    0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
    0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
    0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
    0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
    0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
    0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
    0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
]);

const BLOCK_BYTES = 64;

/** The SHA-256 of `text` as UTF-8, in lowercase hex. */
export function sha256Hex(text: string): string {
    const bytes = new TextEncoder().encode(text);
    // The text, one marker byte, then zeros up to the 8-byte length that ends the last block.
    const padded = new Uint8Array(Math.ceil((bytes.length + 9) / BLOCK_BYTES) * BLOCK_BYTES);
    padded.set(bytes);
    padded[bytes.length] = 0x80;
    const view = new DataView(padded.buffer);
    view.setUint32(padded.length - 8, Math.floor(bytes.length / 0x20000000));
    view.setUint32(padded.length - 4, (bytes.length << 3) >>> 0);

    const hash = new Uint32Array([0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19]);
    const words = new Uint32Array(64);
    const rotate = (value: number, by: number): number => (value >>> by) | (value << (32 - by));

    for (let start = 0; start < padded.length; start += BLOCK_BYTES) {
        for (let i = 0; i < 16; i++) words[i] = view.getUint32(start + i * 4);
        for (let i = 16; i < 64; i++) {
            const early = words[i - 15], late = words[i - 2];
            const small0 = rotate(early, 7) ^ rotate(early, 18) ^ (early >>> 3);
            const small1 = rotate(late, 17) ^ rotate(late, 19) ^ (late >>> 10);
            words[i] = words[i - 16] + small0 + words[i - 7] + small1;
        }
        let [a, b, c, d, e, f, g, h] = hash;
        for (let i = 0; i < 64; i++) {
            const big1 = rotate(e, 6) ^ rotate(e, 11) ^ rotate(e, 25);
            const first = (h + big1 + ((e & f) ^ (~e & g)) + ROUND_CONSTANTS[i] + words[i]) | 0;
            const big0 = rotate(a, 2) ^ rotate(a, 13) ^ rotate(a, 22);
            const second = (big0 + ((a & b) ^ (a & c) ^ (b & c))) | 0;
            h = g; g = f; f = e;
            e = (d + first) | 0;
            d = c; c = b; b = a;
            a = (first + second) | 0;
        }
        [a, b, c, d, e, f, g, h].forEach((value, i) => { hash[i] += value; });
    }
    return Array.from(hash, word => word.toString(16).padStart(8, '0')).join('');
}
