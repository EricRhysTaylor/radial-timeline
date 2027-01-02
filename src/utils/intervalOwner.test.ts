import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const files = (dir: string): string[] => readdirSync(dir, { withFileTypes: true }).flatMap(entry =>
    entry.isDirectory() ? files(join(dir, entry.name)) : /(?<!\.test)\.ts$/.test(entry.name) ? [join(dir, entry.name)] : []);

/*
 * Component.registerInterval clears on the main window. A timer made on a popped-out window is never
 * cleared, so Manuscript Review kept posting its "active book changed" notice after it was closed.
 */
describe('registerInterval', () => {
    it('is only given timers made on the main window', () => {
        const wrong = files(join(process.cwd(), 'src')).flatMap(path =>
            [...readFileSync(path, 'utf8').matchAll(/registerInterval\(\s*([\w.]+)\.setInterval\(/g)]
                .filter(match => match[1] !== 'window').map(match => `${path}: ${match[1]}`));
        expect(wrong).toEqual([]);
    });
});
