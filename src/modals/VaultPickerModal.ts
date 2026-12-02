/*
 * Radial Timeline (tm) Plugin for Obsidian
 * Copyright (c) 2025 Eric Rhys Taylor
 * Licensed under a Source-Available, Non-Commercial License. See LICENSE file for details.
 */

/**
 * "Which vault is this?" (Pick your vault). Lists the author's vaults on
 * Community, each named by its books, the likely one first and chosen, and
 * "A new vault" last. Resolves the picked connection id, 'new', or null when
 * closed (the code is then still unused).
 */

import { App, ButtonComponent } from 'obsidian';
import { t } from '../i18n';
import { ErtModal } from '../ui/ErtModal';
import { formatCommunityDate } from '../communityShare/sharingWords';
import { orderedVaults, vaultChoiceLabel, type VaultChoice, type VaultLook } from '../communityShare/pickVault';

class VaultPickerModal extends ErtModal {
    private resolved = false;
    private picked: string | 'new';

    constructor(
        app: App,
        private readonly look: VaultLook,
        private readonly onResolve: (picked: string | 'new' | null) => void
    ) {
        super(app);
        this.picked = look.suggested_connection_id ?? 'new';
    }

    onOpen(): void {
        this.contentEl.empty();
        this.applyShell({ width: 'min(520px, 92vw)' });

        const header = this.contentEl.createDiv({ cls: 'ert-modal-header' });
        header.createDiv({ cls: 'ert-modal-title', text: t('ui.communityShareSection.vaultPickerTitle') });
        header.createDiv({ cls: 'ert-modal-subtitle', text: t('ui.communityShareSection.vaultPickerSubtitle') });

        const list = this.contentEl.createDiv({ cls: 'ert-vault-picker', attr: { role: 'radiogroup' } });
        const rows: HTMLElement[] = [];
        const select = (id: string | 'new') => {
            this.picked = id;
            for (const row of rows) {
                const chosen = row.dataset.vault === id;
                row.toggleClass('is-chosen', chosen);
                row.setAttr('aria-checked', chosen ? 'true' : 'false');
            }
        };
        const addRow = (id: string | 'new', title: string, details: string[]) => {
            const row = list.createEl('button', { cls: 'ert-vault-picker__row', attr: { type: 'button', role: 'radio', 'data-vault': id } });
            row.createDiv({ cls: 'ert-vault-picker__title', text: title });
            for (const detail of details) row.createDiv({ cls: 'ert-vault-picker__detail', text: detail });
            row.addEventListener('click', () => select(id));
            rows.push(row);
        };

        for (const vault of orderedVaults(this.look)) {
            addRow(vault.connection_id, vaultChoiceLabel(vault), this.details(vault));
        }
        addRow('new', t('ui.communityShareSection.vaultPickerNew'), [t('ui.communityShareSection.vaultPickerNewDetail')]);
        select(this.picked);

        const actions = this.mountActions();
        new ButtonComponent(actions)
            .setButtonText(t('ui.communityShareSection.vaultPickerCancel'))
            .onClick(() => this.finish(null))
            .buttonEl.addClass('ert-btn', 'ert-btn--standard-pro');
        new ButtonComponent(actions)
            .setButtonText(t('ui.communityShareSection.vaultPickerConnect'))
            .setCta()
            .onClick(() => this.finish(this.picked));
    }

    private details(vault: VaultChoice): string[] {
        const lines: string[] = [];
        if (vault.connection_id === this.look.suggested_connection_id && vault.matched_scenes > 0) {
            lines.push(t('ui.communityShareSection.vaultPickerSuggested', { count: String(vault.matched_scenes) }));
        }
        const computers = vault.computers === 1
            ? t('ui.communityShareSection.vaultPickerOneComputer')
            : t('ui.communityShareSection.vaultPickerComputers', { count: String(vault.computers) });
        lines.push(vault.last_synced_at
            ? t('ui.communityShareSection.vaultPickerSynced', { computers, date: formatCommunityDate(vault.last_synced_at) })
            : computers);
        return lines;
    }

    private finish(picked: string | 'new' | null): void {
        this.resolved = true;
        this.close();
        this.onResolve(picked);
    }

    onClose(): void {
        if (!this.resolved) {
            this.resolved = true;
            this.onResolve(null);
        }
        this.contentEl.empty();
    }
}

export function pickVaultWithModal(app: App, look: VaultLook): Promise<string | 'new' | null> {
    return new Promise(resolve => new VaultPickerModal(app, look, resolve).open());
}
