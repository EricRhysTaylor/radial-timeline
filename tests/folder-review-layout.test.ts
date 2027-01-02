import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

/*
 * Import steps keep their actions in view. Confirm scenes once put Continue
 * below the fold at 1920×1080 and 110%: the dialog grew past the window and
 * scrolled as a whole. It now stops at the window's height and the scene
 * list scrolls inside it.
 */
describe('folder review layout', () => {
    const source = readFileSync(resolve(process.cwd(), 'src/oneDrop/FolderReview.ts'), 'utf8');
    const css = readFileSync(resolve(process.cwd(), 'src/styles/features/onboarding.css'), 'utf8');
    const block = (selector: string): string => {
        const start = css.indexOf(`${selector} {`);
        expect(start, selector).toBeGreaterThanOrEqual(0);
        return css.slice(start, css.indexOf('}', start));
    };

    it('fits inside the tab and keeps the step header when busy', () => {
        const shell = block('.ert-ui.ert-folder-review');
        expect(shell).toContain('min-height: 0');
        expect(shell).toContain('width: 100%');
        expect(shell).toContain('overflow: hidden');
        expect(source).not.toContain('extends Modal');
        const busy = source.slice(source.indexOf('private renderBusy('), source.indexOf('private renderMessage('));
        expect(busy).toContain(".ert-onb-topbar, .ert-onb-stage, .ert-modal-header");
        expect(busy).not.toContain('contentEl.empty()');
    });

    it('lets only the scene list give up height, so the actions stay in view', () => {
        const container = block('.ert-ui.ert-folder-review .ert-modal-container');
        expect(container).toContain('min-height: 0');
        expect(container).toContain('overflow-y: auto');
        expect(block('.ert-ui.ert-folder-review .ert-onb-list')).toContain('flex: 1 1 auto');
        expect(block('.ert-ui.ert-folder-review .ert-modal-container > :not(.ert-onb-list)')).toContain('flex-shrink: 0');
    });
});
