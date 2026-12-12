/*
 * Release pictures carry their own rounded corners, cut along the same curve the UI draws (Eric, 2026-12-11,
 * after Community's What's new showed a dark sliver where a page border and a picture's corner disagreed).
 * GitHub shows a picture as it is, so the corners have to be in the file: transparent outside the curve.
 * Text has to stay sharp, so the file is PNG or lossless WebP.
 *
 * Rule: docs/engineering/standards/release-notes-guide.md, "Screenshots". Capture: Video/tools/capture,
 * `cdp.mjs <port> releaseshot`.
 */
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { PNG } from 'pngjs';

/** The smallest corner radius, in image pixels, that counts as rounded: 5 CSS px at 2x. */
export const MIN_CORNER_RADIUS_PX = 10;
/** Alpha below this is the page showing through. */
const SOLID = 128;

/** 'png', 'webp-lossless', 'webp-lossy', 'webp-animated', or null for anything else. */
export function pictureFormat(bytes) {
    if (bytes.length >= 8 && bytes.readUInt32BE(0) === 0x89504e47 && bytes.readUInt32BE(4) === 0x0d0a1a0a) return 'png';
    if (bytes.length < 12 || bytes.toString('ascii', 0, 4) !== 'RIFF' || bytes.toString('ascii', 8, 12) !== 'WEBP') return null;
    let lossy = false;
    let lossless = false;
    let animated = false;
    for (let at = 12; at + 8 <= bytes.length;) {
        const id = bytes.toString('ascii', at, at + 4);
        const size = bytes.readUInt32LE(at + 4);
        if (id === 'VP8 ') lossy = true;
        if (id === 'VP8L') lossless = true;
        if (id === 'ANIM' || id === 'ANMF') animated = true;
        at += 8 + size + (size & 1);
    }
    if (animated) return 'webp-animated';
    if (lossy) return 'webp-lossy';
    return lossless ? 'webp-lossless' : null;
}

/**
 * Each corner's radius in image pixels (top left, top right, bottom left, bottom right), from how far along
 * its diagonal the picture starts: a circle of radius r leaves r(1 − 1/√2) clear on the diagonal. 0 is square.
 */
export function cornerRadii({ width, height, data }) {
    const alpha = (x, y) => data[(y * width + x) * 4 + 3];
    const limit = Math.floor(Math.min(width, height) / 2);
    const corners = [[0, 0, 1, 1], [width - 1, 0, -1, 1], [0, height - 1, 1, -1], [width - 1, height - 1, -1, -1]];
    return corners.map(([x, y, dx, dy]) => {
        let clear = 0;
        while (clear < limit && alpha(x + dx * clear, y + dy * clear) < SOLID) clear++;
        return clear / (1 - Math.SQRT1_2);
    });
}

const RULE = 'take it with cdp.mjs releaseshot, which cuts the corners on the UI\'s own curve (release-notes-guide.md, "Screenshots")';

/** What is wrong with one release picture, from its file's bytes and its decoded pixels (null when it can't be read). */
export function pictureProblems(name, bytes, image) {
    const format = pictureFormat(bytes);
    if (format === 'webp-lossy') return [`${name} is lossy WebP, which blurs text. Save it as PNG or lossless WebP (cwebp -lossless).`];
    if (format === 'webp-animated') return [`${name} is an animated WebP. A release picture is one still frame, PNG or lossless WebP.`];
    if (!format) return [`${name} is not a PNG or WebP file.`];
    if (!image) return [`${name} could not be read to check its corners.`];
    const square = cornerRadii(image).filter(r => r < MIN_CORNER_RADIUS_PX).length;
    if (square === 0) return [];
    const which = square === 4 ? 'all four corners are square' : `${square} of its corners are square`;
    return [`${name}: ${which}. A release picture has rounded corners in the file: ${RULE}.`];
}

/** The picture's pixels. A WebP goes through macOS's sips; the release runs on the Mac. */
export function decodePicture(bytes) {
    const format = pictureFormat(bytes);
    if (format === 'png') {
        try {
            return PNG.sync.read(bytes);
        } catch {
            return null;
        }
    }
    if (format !== 'webp-lossless') return null;
    const dir = mkdtempSync(path.join(os.tmpdir(), 'rt-release-picture-'));
    try {
        writeFileSync(path.join(dir, 'in.webp'), bytes);
        execFileSync('sips', ['-s', 'format', 'png', path.join(dir, 'in.webp'), '--out', path.join(dir, 'out.png')], { stdio: 'ignore' });
        return PNG.sync.read(readFileSync(path.join(dir, 'out.png')));
    } catch {
        return null;
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
}
