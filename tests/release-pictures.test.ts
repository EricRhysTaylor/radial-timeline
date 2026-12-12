import { PNG } from 'pngjs';
import { describe, expect, it } from 'vitest';
import { cornerRadii, decodePicture, pictureFormat, pictureProblems } from '../scripts/lib/release-pictures.mjs';

/** A 120 × 80 dark picture whose corners are cut on a circle of `radius` image pixels (0: square). */
function picture(radius: number): Buffer {
    const png = new PNG({ width: 120, height: 80 });
    for (let y = 0; y < png.height; y++) {
        for (let x = 0; x < png.width; x++) {
            const cx = Math.min(Math.max(x + 0.5, radius), png.width - radius);
            const cy = Math.min(Math.max(y + 0.5, radius), png.height - radius);
            const outside = radius > 0 && Math.hypot(x + 0.5 - cx, y + 0.5 - cy) > radius;
            const i = (y * png.width + x) * 4;
            png.data[i] = png.data[i + 1] = png.data[i + 2] = 30;
            png.data[i + 3] = outside ? 0 : 255;
        }
    }
    return PNG.sync.write(png);
}

/** A WebP file holding one chunk of the given kind ('VP8 ' is lossy, 'VP8L' lossless). */
function webp(chunk: 'VP8 ' | 'VP8L'): Buffer {
    const body = Buffer.alloc(10);
    const head = Buffer.alloc(8);
    head.write(chunk, 0, 'ascii');
    head.writeUInt32LE(body.length, 4);
    const riff = Buffer.alloc(12);
    riff.write('RIFF', 0, 'ascii');
    riff.writeUInt32LE(4 + head.length + body.length, 4);
    riff.write('WEBP', 8, 'ascii');
    return Buffer.concat([riff, head, body]);
}

describe('release pictures carry rounded corners (Eric, 2026-12-11)', () => {
    it('passes a picture rounded at 12 CSS px at 2x', () => {
        const bytes = picture(24);
        expect(pictureProblems('ask-all.png', bytes, decodePicture(bytes))).toEqual([]);
    });

    it('measures the radius it was cut on', () => {
        for (const r of cornerRadii(PNG.sync.read(picture(24)))) expect(r).toBeGreaterThan(20);
    });

    it('stops a square picture, as the 7.5 and Editorialist pictures were', () => {
        const bytes = picture(0);
        const [problem, ...rest] = pictureProblems('subplot-drag.png', bytes, decodePicture(bytes));
        expect(rest).toEqual([]);
        expect(problem).toContain('subplot-drag.png: all four corners are square');
        expect(problem).toContain('releaseshot');
    });

    it('stops a picture only one corner of which is rounded', () => {
        const bytes = picture(24);
        const image = PNG.sync.read(bytes);
        // Fill in every corner but the top left.
        for (let y = 0; y < 80; y++) {
            for (let x = 0; x < 120; x++) {
                if (x < 60 && y < 40) continue;
                image.data[(y * 120 + x) * 4 + 3] = 255;
            }
        }
        expect(pictureProblems('one.png', bytes, image)[0]).toContain('3 of its corners are square');
    });

    it('stops lossy WebP and passes lossless WebP', () => {
        expect(pictureFormat(webp('VP8 '))).toBe('webp-lossy');
        expect(pictureFormat(webp('VP8L'))).toBe('webp-lossless');
        expect(pictureProblems('ask-all.webp', webp('VP8 '), null)[0]).toContain('lossy WebP');
    });

    it('stops a file that is not a picture', () => {
        expect(pictureProblems('notes.md', Buffer.from('# notes'), null)[0]).toContain('not a PNG or WebP');
    });

    it('reports a damaged PNG instead of crashing the release check', () => {
        const bytes = picture(24).subarray(0, 60);
        expect(decodePicture(bytes)).toBeNull();
        expect(pictureProblems('cut.png', bytes, decodePicture(bytes))[0]).toContain('could not be read');
    });
});
