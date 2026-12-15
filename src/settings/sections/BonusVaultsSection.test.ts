import { describe, expect, it, vi } from 'vitest';
import { FakeElement } from '../../../tests/mocks/fakeDom';
import type RadialTimelinePlugin from '../../main';
import { BONUS_VAULTS, type BonusVaultDef } from '../bonusVaults';
import { renderBonusVaultsSection } from './BonusVaultsSection';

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
            for (const item of actions) {
                expect(item.getAttribute('aria-label')).toBe(`${item.text} · ${vault.title}`);
            }
            explore.click();
            expect(opened).toHaveBeenLastCalledWith(vault);
        });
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
