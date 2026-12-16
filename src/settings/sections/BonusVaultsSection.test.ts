import { describe, expect, it, vi } from 'vitest';
import { FakeElement } from '../../../tests/mocks/fakeDom';
import type RadialTimelinePlugin from '../../main';
import { BONUS_VAULTS, type BonusVaultDef } from '../bonusVaults';
import { renderBonusVaultsSection } from './BonusVaultsSection';
import { de } from '../../i18n/locales/de';
import { es } from '../../i18n/locales/es';
import { fr } from '../../i18n/locales/fr';
import { ja } from '../../i18n/locales/ja';
import { ko } from '../../i18n/locales/ko';
import { th } from '../../i18n/locales/th';
import { vi as viLocale } from '../../i18n/locales/vi';
import { zh } from '../../i18n/locales/zh';

const opened = vi.hoisted(() => vi.fn());
vi.mock('../../modals/DemoLibraryModal', () => ({
    DemoLibraryModal: class {
        constructor(private app: unknown, private plugin: unknown, private vault: BonusVaultDef) {}
        open(): void { opened(this.vault); }
    }
}));
vi.mock('../../inquiry/InquiryArtifactStore', () => ({
    readInquirySidecarVaultIdentity: async () => ({ bookFolder: 'Pride & Prejudice' })
}));
vi.mock('../../utils/domTooltip', () => ({
    setAccessibleLabel: (el: FakeElement, text: string) => el.setAttribute('aria-label', text)
}));

function mount(edition?: string) {
    const root = new FakeElement();
    const plugin = {
        app: { vault: {
            getFolderByPath: () => ({}),
            getFileByPath: () => edition ? {} : null,
            getName: () => 'My vault',
            cachedRead: async () => JSON.stringify({ schemaVersion: 1, sampleId: 'pride-and-prejudice', edition })
        } },
        registerDomEvent: (el: FakeElement, event: string, fn: () => void) => el.addEventListener(event, fn)
    };
    renderBonusVaultsSection(root as unknown as HTMLElement, plugin as unknown as RadialTimelinePlugin);
    return root.all().filter(el => el.tag === 'article');
}

describe('Resources story rows', () => {
    it('opens the right chooser and keeps each story page, ZIP and illustration together', () => {
        const rows = mount();
        expect(rows).toHaveLength(BONUS_VAULTS.length);
        BONUS_VAULTS.forEach((vault, index) => {
            const row = rows[index];
            expect(row.all().find(el => el.tag === 'img')?.getAttribute('src')).toBe(vault.thumb);
            const actions = row.all().filter(el => el.tag === 'a' || el.tag === 'button');
            if (vault.status === 'coming-soon') {
                expect(row.content).toBe('Secret vault In preparation');
                expect(actions).toHaveLength(0);
                return;
            }
            const [page, zip, explore] = actions;
            expect(page.href).toBe(vault.pageUrl);
            expect(zip.href).toBe(vault.archive?.downloadUrl);
            expect(zip.text).toContain('MB');
            // Each name is one translated sentence that holds the visible label and names the story.
            expect(page.getAttribute('aria-label')).toBe(`${vault.title} story page`);
            expect(zip.getAttribute('aria-label')).toBe(`${zip.text}: download ${vault.title} as a separate vault`);
            expect(explore.getAttribute('aria-label')).toBe(`Explore story: ${vault.title}`);
            for (const item of [page, zip, explore]) {
                expect(item.getAttribute('aria-label')!.toLowerCase()).toContain(item.text.toLowerCase());
            }
            explore.click();
            expect(opened).toHaveBeenLastCalledWith(vault);
        });
    });

    it('keeps the cover column for a story without a cover', () => {
        const vault = BONUS_VAULTS[0];
        const original = Object.getOwnPropertyDescriptor(vault, 'thumb')!;
        Object.defineProperty(vault, 'thumb', { get: () => undefined, configurable: true });
        try {
            const [row] = mount();
            const [first] = row.children;
            expect(first.classList.contains('ert-bonus-cover--empty')).toBe(true);
            expect(first.getAttribute('aria-hidden')).toBe('true');
            expect(row.children[1].classList.contains('ert-bonus-details')).toBe(true);
        } finally {
            Object.defineProperty(vault, 'thumb', original);
        }
    });

    // Their English changed in 9.0.0, so the old translations were dropped;
    // the 9.0.0 translation pass translated them again from the new English.
    it('translates the Resources strings whose English changed from the new English', () => {
        for (const locale of [de, es, fr, ja, ko, th, viLocale, zh]) {
            const tab = locale.ui?.settingsTab as Record<string, unknown> | undefined;
            const section = locale.ui?.bonusVaultsSection as Record<string, unknown> | undefined;
            expect(tab?.resourcesWiki).toEqual(expect.any(String));
            expect(tab?.resourcesVideos).toEqual(expect.any(String));
            expect(tab?.resourcesVideos).not.toMatch(/YouTube/);
            expect(section?.viewDemoPage).toEqual(expect.any(String));
            expect(section?.viewDemoPageAria).toEqual(expect.stringContaining('{{title}}'));
            expect(section?.exploreDemoAria).toEqual(expect.stringContaining('{{title}}'));
        }
    });

    it('replaces only the matching edition and keeps the other catalog dates', async () => {
        const [pride, odyssey] = mount(BONUS_VAULTS[0].archive?.edition);
        await vi.waitFor(() => expect(pride.content).toContain('Up to date'));
        expect(pride.content).not.toContain('Edition ');
        expect(odyssey.content).toContain(`Edition ${BONUS_VAULTS[1].archive?.edition}`);
    });

    it('keeps the separate-vault update action for an older copy', async () => {
        const [pride] = mount('2026-01-01');
        await vi.waitFor(() => expect(pride.content).toContain('Your edition: 2026-01-01'));
        const update = pride.all().find(el => el.text.includes('Download new edition'));
        expect(update?.href).toBe(BONUS_VAULTS[0].archive?.downloadUrl);
        expect(pride.content).toContain('your current copy stays intact');
    });
});
