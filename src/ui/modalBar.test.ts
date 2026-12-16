import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { FakeElement } from '../../tests/mocks/fakeDom';
import { createModalBar, MODAL_BAR_MARK } from './modalBar';

const SRC = resolve(__dirname, '..');

function sourceFiles(dir: string): string[] {
    return readdirSync(dir).flatMap(name => {
        const path = join(dir, name);
        if (statSync(path).isDirectory()) return sourceFiles(path);
        return path.endsWith('.ts') && !path.endsWith('.test.ts') ? [path] : [];
    });
}

describe('A dialog\'s top bar', () => {
    it('is created in its parent, which is marked as holding one', () => {
        const content = new FakeElement();
        content.addClass('ert-modal-container');
        const bar = createModalBar(content as unknown as HTMLElement, 'ert-modal-header ert-bug-report-header') as unknown as FakeElement;
        expect(content.children).toEqual([bar]);
        expect(bar.cls).toBe('ert-modal-header ert-bug-report-header');
        expect(content.hasClass(MODAL_BAR_MARK)).toBe(true);
    });

    it('is always made by createModalBar, so no dialog misses the inset the shell gives a barred content', () => {
        const bar = /['"`](?:[\w-]+ )*(ert-modal-header|ert-onb-topbar|ert-manuscript-workspace)(?: [\w-]+)*['"`]/;
        const strays = sourceFiles(SRC)
            .filter(file => !file.endsWith(join('ui', 'modalBar.ts')))
            .flatMap(file => readFileSync(file, 'utf8').split('\n')
                .map((line, index) => ({ line, at: `${relative(SRC, file)}:${index + 1}` })))
            .filter(({ line }) => bar.test(line) && !line.includes('createModalBar(') && !line.includes('.matches('))
            .map(({ at, line }) => `${at} ${line.trim()}`);
        expect(strays).toEqual([]);
    });
});
