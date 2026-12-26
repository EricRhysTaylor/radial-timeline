import { ButtonComponent, Notice, Setting } from 'obsidian';
import { t } from '../i18n';
import { confirmWithErtModal } from '../modals/ErtConfirmModal';
import { ErtModal } from '../ui/ErtModal';
import type { SceneTimeService } from './SceneTimeService';
import { PlaceConflict } from './journeyClock';

/** Vault-wide access even when no scene or book is open. */
export class SavedPlacesModal extends ErtModal {
    constructor(private service: SceneTimeService) { super(service.plugin.app); }

    onOpen(): void {
        this.applyShell({ size: 'md', containerClasses: ['ert-manuscript-surface'] });
        this.mountHeader({ title: t('sceneTime.travel.saved'), subtitle: t('sceneTime.travel.savedHelp') });
        const list = this.contentEl.createDiv({ cls: 'ert-card-stack' });
        const render = (): void => {
            list.empty();
            const rows = this.service.savedPlaces();
            if (!rows.length) list.createEl('p', { text: t('sceneTime.travel.empty') });
            for (const row of rows) {
                const path = row.missing ? t('sceneTime.travel.missing', { path: row.path }) : row.path;
                new Setting(list).setName(path).setDesc(`${row.name} · ${row.zone} · ${row.quote}`)
                    .addButton(button => button.setButtonText(t('sceneTime.travel.remove')).onClick(async () => {
                        const confirmed = await confirmWithErtModal(this.app, {
                            title: t('sceneTime.travel.confirmRemove', { name: row.name, path: row.path }),
                            message: t('sceneTime.travel.confirmHelp', { quote: row.quote }),
                            confirmText: t('sceneTime.travel.remove'),
                            cancelText: t('common.cancel'),
                        });
                        if (!confirmed) return;
                        button.setDisabled(true);
                        try {
                            await this.service.removeSavedPlace(row);
                        } catch (error) {
                            new Notice(error instanceof PlaceConflict ? t('sceneTime.travel.refresh') : String(error));
                        }
                        render();
                    }));
            }
        };
        render();
        new ButtonComponent(this.mountActions()).setButtonText(t('common.close')).onClick(() => this.close());
    }
}
