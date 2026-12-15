import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { FakeElement } from '../../../tests/mocks/fakeDom';

// The 'obsidian' alias resolves to this file, so the mock is keyed by its path.
vi.mock('../../../tests/mocks/obsidian', async (original) => ({
    ...await original<typeof import('../../../tests/mocks/obsidian')>(),
    setIcon: (el: FakeElement, icon: string) => el.setAttribute('data-icon', icon),
}));

import { renderResourceLinks } from './ResourceLinksSection';

describe('Resources help links', () => {
    it('gives each link its own icon, its label and the outbound arrow', () => {
        const root = new FakeElement();
        renderResourceLinks(root as unknown as HTMLElement);
        const [nav] = root.children;
        expect(nav.tag).toBe('nav');
        const heading = nav.children[0];
        expect(heading.text).toBe('Learn more');
        expect(nav.getAttribute('aria-labelledby')).toBe(heading.id);

        const links = nav.all().filter(el => el.tag === 'a');
        expect(links.map(link => [link.children[0].getAttribute('data-icon'), link.content, link.children[2].getAttribute('data-icon')])).toEqual([
            ['rocket', 'Getting started', 'arrow-up-right'],
            ['book-open', 'Wiki', 'arrow-up-right'],
            ['circle-play', 'Video tutorials', 'arrow-up-right'],
        ]);
        for (const link of links) {
            expect(link.getAttribute('target')).toBe('_blank');
            expect(link.children[0].getAttribute('aria-hidden')).toBe('true');
            expect(link.children[2].getAttribute('aria-hidden')).toBe('true');
        }
        expect(links[0].href).toContain('Getting-Started');
        expect(links[2].href).toBe('https://www.youtube.com/@RadialTimeline');
    });

    it('sits above the story vault rows in Settings → Resources', () => {
        const source = readFileSync(resolve(__dirname, '../SettingsTab.ts'), 'utf8');
        const links = source.indexOf('renderResourceLinks(resourcesStack)');
        const vaults = source.indexOf('renderBonusVaultsSection(resourcesStack');
        expect(links).toBeGreaterThan(-1);
        expect(links).toBeLessThan(vaults);
    });
});
