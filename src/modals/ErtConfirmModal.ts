import { App, ButtonComponent, setIcon } from 'obsidian';
import { ERT_CLASSES } from '../ui/classes';
import { ErtModal } from '../ui/ErtModal';
import { createModalBar } from '../ui/modalBar';

export interface ErtConfirmOptions {
    title: string;
    message: string | ((parent: HTMLElement) => void);
    confirmText?: string;
    cancelText?: string;
    badge?: { text: string; icon?: string };
}

class ErtConfirmModal extends ErtModal {
    private resolved = false;

    constructor(
        app: App,
        private readonly options: ErtConfirmOptions,
        private readonly onResolve: (confirmed: boolean) => void
    ) {
        super(app);
    }

    onOpen(): void {
        this.contentEl.empty();
        this.applyShell({ size: 'sm' });

        const header = createModalBar(this.contentEl, 'ert-modal-header');

        if (this.options.badge) {
            const badge = header.createSpan({ cls: ERT_CLASSES.BADGE_PILL });
            if (this.options.badge.icon) {
                const badgeIcon = badge.createSpan({ cls: ERT_CLASSES.BADGE_PILL_ICON });
                setIcon(badgeIcon, this.options.badge.icon);
            }
            badge.createSpan({ cls: ERT_CLASSES.BADGE_PILL_TEXT, text: this.options.badge.text });
        }

        header.createDiv({ cls: 'ert-modal-title', text: this.options.title });
        if (typeof this.options.message === 'string') {
            this.contentEl.createDiv({ cls: 'ert-modal-subtitle', text: this.options.message });
        } else {
            this.options.message(this.contentEl);
        }

        const actions = this.mountActions();

        new ButtonComponent(actions)
            .setButtonText(this.options.cancelText ?? 'Cancel')
            .onClick(() => {
                this.resolved = true;
                this.close();
                this.onResolve(false);
            });

        new ButtonComponent(actions)
            .setButtonText(this.options.confirmText ?? 'Continue')
            .setCta()
            .onClick(() => {
                this.resolved = true;
                this.close();
                this.onResolve(true);
            });
    }

    onClose(): void {
        if (!this.resolved) {
            this.resolved = true;
            this.onResolve(false);
        }
        this.contentEl.empty();
    }
}

/**
 * Themed replacement for `window.confirm()` using the ERT modal shell.
 * Resolves true when the user clicks confirm, false on cancel/escape/dismiss.
 */
export function confirmWithErtModal(app: App, options: ErtConfirmOptions): Promise<boolean> {
    return new Promise((resolve) => {
        new ErtConfirmModal(app, options, resolve).open();
    });
}
