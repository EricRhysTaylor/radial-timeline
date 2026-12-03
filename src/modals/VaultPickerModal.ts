/*
 * Radial Timeline (tm) Plugin for Obsidian
 * Copyright (c) 2025 Eric Rhys Taylor
 * Licensed under a Source-Available, Non-Commercial License. See LICENSE file for details.
 */

/**
 * "Which vault is this?" (Pick your vault). Lists the author's vaults on
 * Community, each named by its books, the likely one first and chosen, and
 * "A new vault" last. Resolves the author's pick, or null when closed (the
 * code is then still unused).
 */

import { App, ButtonComponent } from 'obsidian';
import { t } from '../i18n';
import { ErtModal } from '../ui/ErtModal';
import { formatCommunityDate } from '../communityShare/sharingWords';
import { orderedVaults, vaultChoiceLabel, type VaultChoice, type VaultLook, type VaultPick } from '../communityShare/pickVault';

/** A row's key in the list: the vault's connection id, or 'new' for "A new vault". */
const rowKey = (pick: VaultPick): string => (pick.kind === 'join' ? pick.connectionId : 'new');

class VaultPickerModal extends ErtModal {
    private resolved = false;
    private picked: VaultPick;

    constructor(
        app: App,
        private readonly look: VaultLook,
        private readonly onResolve: (picked: VaultPick | null) => void
    ) {
        super(app);
        this.picked = look.suggested_connection_id ? { kind: 'join', connectionId: look.suggested_connection_id } : { kind: 'new' };
    }

    onOpen(): void {
        this.contentEl.empty();
        this.applyShell({ width: 'min(520px, 92vw)' });

        const header = this.contentEl.createDiv({ cls: 'ert-modal-header' });
        header.createDiv({ cls: 'ert-modal-title', text: t('ui.communityShareSection.vaultPickerTitle') });
        header.createDiv({ cls: 'ert-modal-subtitle', text: t('ui.communityShareSection.vaultPickerSubtitle') });

        const list = this.contentEl.createDiv({ cls: 'ert-vault-picker', attr: { role: 'radiogroup' } });
        const rows: HTMLElement[] = [];
        const select = (pick: VaultPick) => {
            this.picked = pick;
            for (const row of rows) {
                const chosen = row.dataset.vault === rowKey(pick);
                row.toggleClass('is-chosen', chosen);
                row.setAttr('aria-checked', chosen ? 'true' : 'false');
            }
        };
        const addRow = (pick: VaultPick, title: string, details: string[]) => {
            // ert-modal-choice: the shared choice card, with its padding and border.
            const row = list.createEl('button', { cls: 'ert-modal-choice ert-vault-picker__row', attr: { type: 'button', role: 'radio', 'data-vault': rowKey(pick) } });
            row.createDiv({ cls: 'ert-vault-picker__title', text: title });
            for (const detail of details) row.createDiv({ cls: 'ert-vault-picker__detail', text: detail });
            row.addEventListener('click', () => select(pick));
            rows.push(row);
        };

        for (const vault of orderedVaults(this.look)) {
            addRow({ kind: 'join', connectionId: vault.connection_id }, vaultChoiceLabel(vault), this.details(vault));
        }
        addRow({ kind: 'new' }, t('ui.communityShareSection.vaultPickerNew'), [t('ui.communityShareSection.vaultPickerNewDetail')]);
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

    private finish(picked: VaultPick | null): void {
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

export function pickVaultWithModal(app: App, look: VaultLook): Promise<VaultPick | null> {
    return new Promise(resolve => new VaultPickerModal(app, look, resolve).open());
}
