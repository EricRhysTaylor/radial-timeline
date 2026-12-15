import { setAccessibleLabel } from '../../utils/domTooltip';
import { setIcon } from 'obsidian';
import type RadialTimelinePlugin from '../../main';
import { DemoLibraryModal } from '../../modals/DemoLibraryModal';
import { getDemoEditionStatus, renderDemoEditionStatus } from '../../demoVaults/demoEdition';
import { readInquirySidecarVaultIdentity } from '../../inquiry/InquiryArtifactStore';
import { ERT_CLASSES } from '../../ui/classes';
import { t } from '../../i18n';
import { BONUS_VAULTS } from '../bonusVaults';

export function renderBonusVaultsSection(containerEl: HTMLElement, plugin: RadialTimelinePlugin): void {
    const section = containerEl.createDiv({ cls: 'ert-bonus-section' });
    section.createEl('h2', { cls: ERT_CLASSES.SECTION_TITLE, text: t('ui.bonusVaultsSection.heading') });
    section.createEl('p', { cls: ERT_CLASSES.SECTION_DESC, text: t('ui.bonusVaultsSection.description') });

    const editions = new Map<string, HTMLElement>();
    for (const vault of BONUS_VAULTS) {
        const row = section.createEl('article', { cls: 'ert-bonus-row' });
        const thumb = vault.thumb;
        if (thumb) {
            row.createEl('img', { cls: 'ert-bonus-cover', attr: { src: thumb, alt: '', loading: 'lazy' } });
        } else {
            // Keep the cover column, so the details and button stay in their columns.
            const empty = row.createDiv({ cls: 'ert-bonus-cover ert-bonus-cover--empty', attr: { 'aria-hidden': 'true' } });
            setIcon(empty, 'book-open');
        }
        const details = row.createDiv({ cls: 'ert-bonus-details' });
        const comingSoon = vault.status === 'coming-soon';
        details.createEl('h3', {
            cls: 'ert-bonus-title',
            text: comingSoon ? t('ui.bonusVaultsSection.secretVault') : vault.title
        });
        if (comingSoon) {
            row.createSpan({ cls: 'ert-bonus-status', text: vault.countLabel });
            continue;
        }
        details.createDiv({ text: `${vault.author} · ${vault.countLabel}` });
        if (vault.archive?.edition) {
            editions.set(vault.id, details.createDiv({
                text: t('ui.bonusVaults.editionAvailable', { edition: vault.archive.edition })
            }));
        }
        const links = details.createDiv({ cls: 'ert-bonus-links' });
        const title = vault.title;
        if (vault.pageUrl) {
            storyLink(links, t('ui.bonusVaultsSection.viewDemoPage'), t('ui.bonusVaultsSection.viewDemoPageAria', { title }), vault.pageUrl, 'arrow-up-right');
        }
        if (vault.archive) {
            const size = (vault.archive.bytes / 1048576).toFixed(1);
            storyLink(links, t('ui.bonusVaultsSection.zip', { size }), t('ui.bonusVaultsSection.zipAria', { size, title }), vault.archive.downloadUrl, 'arrow-down');
        }
        const button = row.createEl('button', { cls: 'ert-bonus-explore', text: t('ui.bonusVaultsSection.exploreDemo'), attr: { type: 'button' } });
        setIcon(button.createSpan({ attr: { 'aria-hidden': 'true' } }), 'chevron-right');
        setAccessibleLabel(button, t('ui.bonusVaultsSection.exploreDemoAria', { title }));
        plugin.registerDomEvent(button, 'click', () => new DemoLibraryModal(plugin.app, plugin, vault).open());
    }
    void showStandaloneEdition(editions, plugin);
}

function storyLink(parent: HTMLElement, label: string, name: string, href: string, icon: string): void {
    const link = parent.createEl('a', { href, text: label, attr: { target: '_blank', rel: 'noopener noreferrer' } });
    setIcon(link.createSpan({ attr: { 'aria-hidden': 'true' } }), icon);
    setAccessibleLabel(link, name);
}

async function showStandaloneEdition(editions: Map<string, HTMLElement>, plugin: RadialTimelinePlugin): Promise<void> {
    const bookFolder = (await readInquirySidecarVaultIdentity(plugin.app))?.bookFolder;
    if (!bookFolder || !plugin.app.vault.getFolderByPath(bookFolder)) return;
    const status = await getDemoEditionStatus(plugin.app, BONUS_VAULTS, bookFolder);
    const target = status && editions.get(status.demo.id);
    if (!status || !target) return;
    target.empty();
    renderDemoEditionStatus(target, plugin, status, { line: 'ert-bonus-edition' });
}
