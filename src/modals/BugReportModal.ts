import { setTooltip, withTooltip } from '../utils/domTooltip';
/*
 * Radial Timeline Plugin for Obsidian — Bug Report Modal
 * Copyright (c) 2025 Eric Rhys Taylor
 * Licensed under a Source-Available, Non-Commercial License. See LICENSE file for details.
 */

import { App, ButtonComponent, Notice, Platform, setIcon } from 'obsidian';
import type RadialTimelinePlugin from '../main';
import { ErtModal } from '../ui/ErtModal';
import {
    buildIssueUrl,
    buildMailtoUrl,
    captureScreenshot,
    copyImageToClipboard,
    gatherEnv,
    screenshotForCommunity,
    type BugReportSource,
} from '../utils/bugReport';
import { t } from '../i18n';
import { communityShareErrorText, fileBugReportToCommunity } from '../communityShare/communityShareClient';
import { hasCommunityConnection, normalizeCommunityShareSettings } from '../communityShare/communityShareSettings';
import { COMMUNITY_SITE_URL } from '../communityShare/communityMailbox';

const PREVIEW_MAX_BYTES = 8 * 1024 * 1024;

/** A report as Send to Radial Timeline sent it. The screenshot is compared by identity: a new capture is a new report. */
interface SentReport {
    description: string;
    errorText: string;
    screenshot: Blob | null;
}

function sameReport(a: SentReport, b: SentReport): boolean {
    return a.description === b.description && a.errorText === b.errorText && a.screenshot === b.screenshot;
}

export class BugReportModal extends ErtModal {
    private readonly plugin: RadialTimelinePlugin;
    private readonly source: BugReportSource;

    private descriptionEl?: HTMLTextAreaElement;
    private errorEl?: HTMLTextAreaElement;
    private previewEl?: HTMLDivElement;
    private statusEl?: HTMLDivElement;
    /** Buttons that need a description before they do anything. */
    private readonly sendButtons: ButtonComponent[] = [];
    private communitySending = false;
    private communityButton?: ButtonComponent;
    /** The report last sent through Community: the button stays off until the description, error text or screenshot changes, so it goes once. */
    private communitySent: SentReport | null = null;
    private dragbarEl?: HTMLDivElement;
    private screenshotBlob: Blob | null = null;
    private screenshotPreviewUrl: string | null = null;
    private dragOffset: { x: number; y: number } = { x: 0, y: 0 };
    private dragTranslate: { x: number; y: number } = { x: 0, y: 0 };
    private dragHandlers: { move: (e: MouseEvent) => void; up: () => void } | null = null;

    constructor(app: App, plugin: RadialTimelinePlugin, source: BugReportSource) {
        super(app);
        this.plugin = plugin;
        this.source = source;
    }

    onOpen(): void {
        this.contentEl.empty();
        this.applyShell({
            width: 'min(520px, 94vw)',
            shellClasses: ['ert-bug-report-shell'],
            containerClasses: ['ert-bug-report'],
        });

        this.mountDragbar();
        this.mountHeaderText();
        this.mountBody();
        this.mountActions();

        this.contentEl.ownerDocument.addEventListener('paste', this.handlePaste);
    }

    onClose(): void {
        this.contentEl.ownerDocument.removeEventListener('paste', this.handlePaste);
        this.teardownDrag();
        this.dragbarEl?.remove();
        this.dragbarEl = undefined;
        if (this.screenshotPreviewUrl) {
            URL.revokeObjectURL(this.screenshotPreviewUrl);
            this.screenshotPreviewUrl = null;
        }
        this.screenshotBlob = null;
        this.contentEl.empty();
    }

    private mountDragbar(): void {
        // Full-width drag strip on the outer modal shell (above the dark body).
        const bar = this.modalEl.createDiv({ cls: 'ert-bug-report-dragbar' });
        const grip = bar.createSpan({ cls: 'ert-bug-report-dragbar-grip' });
        setIcon(grip, 'grip-horizontal');
        bar.addEventListener('mousedown', this.handleHeaderMouseDown);
        this.modalEl.prepend(bar);
        this.dragbarEl = bar;
    }

    private mountHeaderText(): void {
        const header = this.contentEl.createDiv({ cls: 'ert-modal-header ert-bug-report-header' });
        header.createDiv({ cls: 'ert-modal-title', text: t('ui.bugReportModal.title') });
        header.createDiv({
            cls: 'ert-modal-subtitle',
            text: t('ui.bugReportModal.subtitle'),
        });
    }

    private mountBody(): void {
        const body = this.contentEl.createDiv({ cls: 'ert-bug-report-body ert-stack' });

        body.createDiv({ cls: 'ert-bug-report-label', text: t('ui.bugReportModal.descriptionLabel') });
        const description = body.createEl('textarea', {
            cls: 'ert-bug-report-textarea',
            attr: { rows: '3', placeholder: t('ui.bugReportModal.descriptionPlaceholder') },
        });
        this.descriptionEl = description;
        description.addEventListener('input', () => this.updateSendEnabled());

        body.createDiv({ cls: 'ert-bug-report-label', text: t('ui.bugReportModal.errorLabel') });
        const errorBox = body.createEl('textarea', {
            cls: 'ert-bug-report-textarea ert-bug-report-textarea--mono',
            attr: { rows: '4', placeholder: t('ui.bugReportModal.errorPlaceholder') },
        });
        this.errorEl = errorBox;
        errorBox.addEventListener('input', () => this.updateSendEnabled());

        const screenshotRow = body.createDiv({ cls: 'ert-bug-report-row' });
        const captureBtn = new ButtonComponent(screenshotRow)
            .setButtonText(t('ui.bugReportModal.captureButton'))
            .onClick(() => void this.handleCapture());
        captureBtn.buttonEl.addClass('ert-btn', 'ert-btn--standard-pro');
        const captureIcon = captureBtn.buttonEl.createSpan({ cls: 'ert-bug-report-btn-icon' });
        setIcon(captureIcon, 'camera');
        captureBtn.buttonEl.prepend(captureIcon);
        if (Platform.isMobile) {
            captureBtn.buttonEl.disabled = true;
            setTooltip(captureBtn.buttonEl, t('ui.bugReportModal.captureDesktopOnlyTooltip'));
        }

        const attachBtn = new ButtonComponent(screenshotRow)
            .setButtonText(t('ui.bugReportModal.attachButton'))
            .onClick(() => fileInput.click());
        attachBtn.buttonEl.addClass('ert-btn', 'ert-btn--standard-pro');
        const attachIcon = attachBtn.buttonEl.createSpan({ cls: 'ert-bug-report-btn-icon' });
        setIcon(attachIcon, 'paperclip');
        attachBtn.buttonEl.prepend(attachIcon);

        const fileInput = screenshotRow.createEl('input', {
            cls: 'ert-bug-report-file',
            attr: { type: 'file', accept: 'image/*' },
        });
        fileInput.addEventListener('change', () => {
            const file = fileInput.files?.[0];
            if (!file) return;
            if (file.size > PREVIEW_MAX_BYTES) {
                this.setStatus(t('ui.bugReportModal.imageTooLargeStatus'), 'error');
                fileInput.value = '';
                return;
            }
            void this.setScreenshot(file);
            fileInput.value = '';
        });

        this.previewEl = body.createDiv({ cls: 'ert-bug-report-preview' });
        this.previewEl.toggleClass('ert-bug-report-preview--empty', true);
        this.previewEl.setText(t('ui.bugReportModal.previewEmptyHint'));

        if (!this.isCommunityConnected()) {
            body.createDiv({ cls: 'ert-bug-report-hint', text: t('ui.bugReportModal.communityHint') });
        }

        this.statusEl = body.createDiv({ cls: 'ert-bug-report-status' });
    }

    private isCommunityConnected(): boolean {
        return hasCommunityConnection(normalizeCommunityShareSettings(this.plugin.settings.communityShare));
    }

    protected mountActions(): HTMLElement {
        const actions = this.contentEl.createDiv({ cls: 'ert-modal-actions ert-bug-report-actions' });

        const connected = this.isCommunityConnected();
        if (connected) {
            const community = withTooltip(new ButtonComponent(actions)
                .setButtonText(t('ui.bugReportModal.communityButton'))
                .setCta(), t('ui.bugReportModal.communityTooltip'))
                .onClick(() => void this.handleSendToCommunity());
            this.communityButton = community;
            this.sendButtons.push(community);
        }

        const github = new ButtonComponent(actions)
            .setButtonText(t('ui.bugReportModal.postGithubButton'))
            .onClick(() => void this.handleSend('github'));
        if (connected) {
            github.buttonEl.addClass('ert-btn', 'ert-btn--standard-pro', 'ert-bug-report-secondary');
        } else {
            github.setCta();
        }
        this.sendButtons.push(github);
        this.updateSendEnabled();

        const emailBtn = withTooltip(new ButtonComponent(actions)
            .setButtonText(t('ui.bugReportModal.emailButton')), t('ui.bugReportModal.emailTooltip'))
            .onClick(() => void this.handleSend('email'));
        emailBtn.buttonEl.addClass('ert-btn', 'ert-btn--standard-pro', 'ert-bug-report-secondary');

        // Connected, the row holds three sends; the window's X closes it (Eric, 2026-12-05).
        if (!connected) {
            const cancelBtn = new ButtonComponent(actions)
                .setButtonText(t('ui.bugReportModal.closeButton'))
                .onClick(() => this.close());
            cancelBtn.buttonEl.addClass('ert-btn', 'ert-btn--standard-pro');
        }

        return actions;
    }

    private updateSendEnabled(): void {
        const description = this.descriptionEl?.value.trim() ?? ''; // SAFE: before the form is built, the description is empty
        for (const button of this.sendButtons) {
            button.buttonEl.disabled = !description || this.communitySending;
        }
        if (this.communityButton && this.communitySent && sameReport(this.communitySent, this.currentReport())) {
            this.communityButton.buttonEl.disabled = true;
        }
    }

    private currentReport(): SentReport {
        return {
            description: this.descriptionEl?.value.trim() ?? '', // SAFE: before the form is built, the description is empty
            errorText: this.errorEl?.value.trim() ?? '', // SAFE: before the form is built, the error text is empty
            screenshot: this.screenshotBlob,
        };
    }

    private async handleSendToCommunity(): Promise<void> {
        const description = this.descriptionEl?.value ?? '';
        if (!description.trim()) {
            this.setStatus(t('ui.bugReportModal.describeFirstStatus'), 'error');
            return;
        }
        // What goes out is what the window holds now, before any await.
        const sending = this.currentReport();
        const errorText = this.errorEl?.value ?? '';
        this.communitySending = true;
        this.updateSendEnabled();
        this.setStatus(t('ui.bugReportModal.communitySendingStatus'), 'info');
        try {
            let screenshot: { type: string; base64: string } | null = null;
            if (sending.screenshot) {
                screenshot = await screenshotForCommunity(sending.screenshot);
                if (!screenshot) {
                    this.setStatus(t('ui.bugReportModal.communityScreenshotFailedStatus'), 'error');
                    return;
                }
            }
            const filed = await fileBugReportToCommunity(this.plugin, {
                description,
                errorText,
                view: this.source === 'inquiry' ? 'inquiry' : 'timeline',
                screenshot,
            });
            this.communitySent = sending;
            new Notice(t('ui.bugReportModal.communitySentNotice'));
            this.setStatus(t('ui.bugReportModal.communitySentStatus'), 'success');
            this.statusEl?.appendText(' ');
            this.statusEl?.createEl('a', {
                text: t('ui.bugReportModal.communityOpenRequests'),
                href: `${COMMUNITY_SITE_URL}/requests#request-${encodeURIComponent(filed.requestId)}`,
            });
        } catch (error) {
            this.setStatus(communityShareErrorText(error, t('ui.communityShareClient.bugReportFailed')), 'error');
        } finally {
            this.communitySending = false;
            this.updateSendEnabled();
        }
    }

    private async handleCapture(): Promise<void> {
        this.setStatus(t('ui.bugReportModal.capturingStatus'), 'info');
        const result = await captureScreenshot();
        if (!result.blob) {
            const message = result.failure === 'cancelled'
                ? t('ui.bugReportModal.captureCancelledStatus')
                : result.failure === 'unavailable'
                    ? t('ui.bugReportModal.captureUnavailableStatus')
                    : t('ui.bugReportModal.captureFailedStatus');
            this.setStatus(message, 'error');
            return;
        }
        await this.setScreenshot(result.blob);
        this.setStatus(t('ui.bugReportModal.screenshotReadyStatus'), 'success');
    }

    private async setScreenshot(blob: Blob): Promise<void> {
        if (this.screenshotPreviewUrl) {
            URL.revokeObjectURL(this.screenshotPreviewUrl);
            this.screenshotPreviewUrl = null;
        }
        this.screenshotBlob = blob;
        this.screenshotPreviewUrl = URL.createObjectURL(blob);
        if (this.previewEl) {
            this.previewEl.empty();
            this.previewEl.toggleClass('ert-bug-report-preview--empty', false);
            const img = this.previewEl.createEl('img', {
                cls: 'ert-bug-report-preview-img',
                attr: { src: this.screenshotPreviewUrl, alt: t('ui.bugReportModal.previewAlt') },
            });
            void img;
            const clear = this.previewEl.createEl('button', {
                cls: 'ert-bug-report-preview-clear',
                text: t('ui.bugReportModal.removeButton'),
            });
            clear.addEventListener('click', () => this.clearScreenshot());
        }
        this.updateSendEnabled();
    }

    private clearScreenshot(): void {
        if (this.screenshotPreviewUrl) {
            URL.revokeObjectURL(this.screenshotPreviewUrl);
            this.screenshotPreviewUrl = null;
        }
        this.screenshotBlob = null;
        if (this.previewEl) {
            this.previewEl.empty();
            this.previewEl.toggleClass('ert-bug-report-preview--empty', true);
            this.previewEl.setText(t('ui.bugReportModal.previewEmpty'));
        }
        this.updateSendEnabled();
        this.setStatus(t('ui.bugReportModal.screenshotRemovedStatus'), 'info');
    }

    private handlePaste = (ev: ClipboardEvent): void => {
        const items = ev.clipboardData?.items;
        if (!items) return;
        for (const item of Array.from(items)) {
            if (item.kind === 'file' && item.type.startsWith('image/')) {
                const file = item.getAsFile();
                if (file) {
                    ev.preventDefault();
                    if (file.size > PREVIEW_MAX_BYTES) {
                        this.setStatus(t('ui.bugReportModal.pastedTooLargeStatus'), 'error');
                        return;
                    }
                    void this.setScreenshot(file);
                    this.setStatus(t('ui.bugReportModal.pastedAttachedStatus'), 'success');
                }
                return;
            }
        }
    };

    private async handleSend(transport: 'github' | 'email'): Promise<void> {
        const description = this.descriptionEl?.value ?? '';
        const errorText = this.errorEl?.value ?? '';
        if (!description.trim()) {
            this.setStatus(t('ui.bugReportModal.describeFirstStatus'), 'error');
            return;
        }

        let clipboardOk = false;
        if (this.screenshotBlob) {
            clipboardOk = await copyImageToClipboard(this.screenshotBlob);
        }

        const env = gatherEnv(this.app, this.plugin.manifest.version, this.source);
        const payload = {
            description,
            errorText,
            env,
            hasScreenshot: !!this.screenshotBlob && clipboardOk,
        };

        const url = transport === 'email' ? buildMailtoUrl(payload) : buildIssueUrl(payload);
        const isEmail = transport === 'email';
        window.open(url, '_blank');

        if (this.screenshotBlob) {
            if (clipboardOk) {
                new Notice(isEmail ? t('ui.bugReportModal.emailOpenedPasteNotice') : t('ui.bugReportModal.githubOpenedPasteNotice'));
                this.setStatus(isEmail ? t('ui.bugReportModal.emailSentClipboardStatus') : t('ui.bugReportModal.githubSentClipboardStatus'), 'success');
            } else {
                new Notice(isEmail ? t('ui.bugReportModal.emailOpenedDragNotice') : t('ui.bugReportModal.githubOpenedDragNotice'));
                this.setStatus(isEmail ? t('ui.bugReportModal.emailSentDragStatus') : t('ui.bugReportModal.githubSentDragStatus'), 'info');
            }
        } else {
            new Notice(isEmail ? t('ui.bugReportModal.emailOpenedNotice') : t('ui.bugReportModal.githubOpenedNotice'));
            this.setStatus(t('ui.bugReportModal.sentStatus'), 'success');
        }
    }

    private setStatus(message: string, kind: 'info' | 'success' | 'error'): void {
        if (!this.statusEl) return;
        this.statusEl.setText(message);
        this.statusEl.removeClass('ert-bug-report-status--info', 'ert-bug-report-status--success', 'ert-bug-report-status--error');
        this.statusEl.addClass(`ert-bug-report-status--${kind}`);
    }

    private readonly handleHeaderMouseDown = (ev: MouseEvent): void => {
        if (ev.button !== 0) return;
        const target = ev.target as HTMLElement | null;
        if (target?.closest('button, input, textarea, a')) return;
        const rect = this.modalEl.getBoundingClientRect();
        this.dragOffset = {
            x: ev.clientX - rect.left,
            y: ev.clientY - rect.top,
        };
        const move = (e: MouseEvent) => this.handleDragMove(e);
        const up = () => this.teardownDrag();
        this.dragHandlers = { move, up };
        const doc = this.modalEl.ownerDocument;
        doc.addEventListener('mousemove', move);
        doc.addEventListener('mouseup', up);
        this.modalEl.classList.add('ert-bug-report-shell--dragging');
        ev.preventDefault();
    };

    private handleDragMove(ev: MouseEvent): void {
        const left = ev.clientX - this.dragOffset.x;
        const top = ev.clientY - this.dragOffset.y;
        const rect = this.modalEl.getBoundingClientRect();
        // Center-anchored: translate is delta from natural centered position,
        // inside the modal's own window (a popout's included).
        const win = this.modalEl.win;
        const centerX = (win.innerWidth - rect.width) / 2;
        const centerY = (win.innerHeight - rect.height) / 2;
        const clampedLeft = Math.max(0, Math.min(win.innerWidth - rect.width, left));
        const clampedTop = Math.max(0, Math.min(win.innerHeight - rect.height, top));
        this.dragTranslate = {
            x: clampedLeft - centerX,
            y: clampedTop - centerY,
        };
        this.modalEl.style.transform = `translate(${this.dragTranslate.x}px, ${this.dragTranslate.y}px)`; // SAFE: drag position via inline transform
    }

    private teardownDrag(): void {
        if (!this.dragHandlers) return;
        const doc = this.modalEl.ownerDocument;
        doc.removeEventListener('mousemove', this.dragHandlers.move);
        doc.removeEventListener('mouseup', this.dragHandlers.up);
        this.dragHandlers = null;
        this.modalEl.classList.remove('ert-bug-report-shell--dragging');
    }
}
