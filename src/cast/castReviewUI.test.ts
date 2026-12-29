import { describe, expect, it, vi } from 'vitest';
import { FakeElement } from '../../tests/mocks/fakeDom';
import { ImportCast } from './castReview';
import { renderCastReview } from '../modals/CastAuditModal';

vi.mock('../../tests/mocks/obsidian', async original => ({
    ...await original<typeof import('obsidian')>(),
    DropdownComponent: class {
        selectEl: FakeElement;
        constructor(parent: FakeElement) {
            this.selectEl = Object.assign(parent.createEl('select'), { selectedIndex: 0 });
        }
    }
}));

function review(names: string[]) {
    const cast = new ImportCast(names.map((name, i) => ({
        sourceRef: 'test', title: 'Scene ' + i, characters: [name], body: '', flags: [], places: [],
        frontmatter: { Character: ['[[' + name + ']]'] }
    })));
    const changed = vi.fn();
    function render() {
        const root = new FakeElement();
        // SAFE: the test DOM supplies the element helpers used by the review.
        renderCastReview(root as unknown as HTMLElement, cast.members, { cast, changed });
        return root;
    }
    return { cast, render, changed };
}

describe('Bulk review controls', () => {
    it('previews exclusions and preserves them when reopening the same review', () => {
        const { cast, render, changed } = review(['Darcy', 'Mr. Darcy', 'Darcy']);
        const panel = render();
        const bulk = panel.all().filter(el => el.tag === 'select')[1];
        expect(changed).not.toHaveBeenCalled();
        bulk.typeAndLeave('alias-0');
        expect(changed).toHaveBeenCalledExactlyOnceWith([0, 2]);
        expect(panel.textContent).toContain('2 of 2 included');
        const second = panel.querySelector('.ert-cast-body')!.find('ert-cast-row')[1].querySelector('input')!;
        second.checked = false;
        second.dispatch('change');
        expect(changed).toHaveBeenLastCalledWith([2]);
        const resumed = render();
        expect(resumed.textContent).toContain('1 of 2 included');
        expect(resumed.all().filter(el => el.tag === 'code').map(el => el.textContent))
            .toEqual(['[[Mr. Darcy|Darcy]]', '[[Darcy]]']);
        expect(cast.aliasesFor('Mr. Darcy')).toEqual([]);
        const recheck = resumed.find('ert-cast-row')[1].querySelector('input')!;
        recheck.checked = true;
        recheck.dispatch('change');
        expect(cast.aliasesFor('Mr. Darcy')).toEqual(['Darcy']);
        resumed.all().filter(el => el.tag === 'select')[1].typeAndLeave('clear');
        expect(resumed.textContent).not.toContain('included');
        expect(resumed.all().filter(el => el.tag === 'code').map(el => el.textContent))
            .toEqual(['[[Darcy]]', '[[Darcy]]']);
    });

    it('starts a fresh bulk choice after the unchecked target is reassigned', () => {
        const { cast, render } = review(['Darcy', 'Mr. Darcy', 'Darcy', 'Fitzwilliam']);
        const [source, oldTarget, target] = cast.members;
        cast.chooseAll(source, { mode: 'alias', target: oldTarget });
        for (const row of source.appearances) cast.choose(source, row);
        cast.choose(oldTarget, oldTarget.appearances[0], { mode: 'merge', target });
        const panel = render();
        expect(source.bulk).toBeUndefined();
        expect(source.appearances.every(row => !row.choice)).toBe(true);
        panel.all().filter(el => el.tag === 'select')[1].typeAndLeave('alias-0');
        expect(cast.aliasesFor('Fitzwilliam')).toContain('Darcy');
    });

    it('describes duplicate audit entries without showing internal keys', () => {
        const panel = new FakeElement();
        // SAFE: the audit only uses element helpers supplied by the test DOM.
        renderCastReview(panel as unknown as HTMLElement, ['link:Darcy', 'text:Darcy'].map(key => ({
            key, name: 'Darcy', target: 'Darcy', appearances: []
        })));
        expect(panel.textContent).toContain('Darcy (link without a note)');
        expect(panel.textContent).toContain('Darcy (plain text)');
        expect(panel.textContent).not.toMatch(/(link|text):Darcy/);
    });

    it('does not offer a bulk edit on a single occurrence', () => {
        const { render } = review(['Darcy', 'Mr. Darcy']);
        expect(render().textContent).not.toContain('All scenes');
    });
});
