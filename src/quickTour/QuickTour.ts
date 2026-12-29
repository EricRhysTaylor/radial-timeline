/*
 * Radial Timeline (tm) Plugin for Obsidian
 * Copyright (c) 2025 Eric Rhys Taylor
 * Licensed under the Radial Timeline Source-Available License. See LICENSE file for details.
 */

import { ItemView, Notice, type App, type Command, type Menu, setIcon } from 'obsidian';
import { noticeFragment } from '../utils/noticeFragment';
import { setAccessibleLabel } from '../utils/domTooltip';
import { t } from '../i18n';
import { enclosingBox, intersection, placeCard, type Box } from './tourLayout';
import { copy, type TourStep } from './tourSteps';

type Kind = 'timeline' | 'inquiry';

export function tourCommand(app: App, kind: Kind): Command {
    return {
        id: kind + '-quick-tour',
        name: copy(kind === 'timeline' ? 'titleTimeline' : 'titleInquiry'),
        checkCallback: checking => {
            const view = app.workspace.getActiveViewOfType(ItemView);
            if (!view || !('quickTour' in view) || !(view.quickTour instanceof QuickTour)
                || view.quickTour.kind !== kind) return false;
            if (!checking) view.quickTour.start();
            return true;
        }
    };
}

/** One controller per pane. Never synthesize a click or hover on a tour target. */
export class QuickTour {
    private stop?: () => void;
    private invitation?: Notice;
    private cancelOffer?: () => void;
    private cancelStart?: () => void;
    private mounted = false;

    constructor(
        private view: ItemView,
        readonly kind: Kind,
        private readSteps: () => TourStep[],
        private busy: () => boolean = () => false
    ) {}

    private get root(): HTMLElement { return this.view.containerEl; }
    private active(): boolean {
        return this.mounted && this.view.app.workspace.getActiveViewOfType(ItemView) === this.view;
    }

    addMenu(menu: Menu): void {
        menu.addItem(item => item.setTitle(copy('name')).setIcon('route')
            .setSection('pane').onClick(() => {
                // A tab context menu can target a background pane. Activate that
                // exact leaf first, so we always point at the chosen view.
                if (!this.active()) this.view.app.workspace.setActiveLeaf(this.view.leaf, { focus: true });
                this.start();
            }));
    }

    mount(): void {
        if (!this.root?.ownerDocument?.defaultView) return;
        this.mounted = true;
        const sync = () => {
            this.cancelOffer?.();
            this.cancelOffer = undefined;
            const win = this.root.ownerDocument.defaultView;
            if (!win || !this.active()) {
                this.dismiss();
                return;
            }
            // A leaf may move to another window. Timer handles belong to their creator.
            const timer = win.setTimeout(() => {
                this.cancelOffer = undefined;
                const result = this.root.ownerDocument.defaultView === win ? this.offer() : 'blocked';
                // The release notes may be open: try again.
                if (result === 'blocked') sync();
                if (result !== 'undrawn') return;
                // The timeline is empty or not drawn yet: look again when its content changes.
                const changes = new win.MutationObserver(sync);
                changes.observe(this.root, { childList: true, subtree: true, attributes: true }); // SAFE: cancelOffer disconnects it on the next look, pane change or close.
                this.cancelOffer = () => changes.disconnect();
            }, 1500);
            this.cancelOffer = () => win.clearTimeout(timer);
        };
        this.view.registerEvent(this.view.app.workspace.on('active-leaf-change', sync));
        sync();
    }

    private get seenKey(): string { return 'radial-timeline.quick-tour.' + this.kind; }

    private offer(): 'settled' | 'blocked' | 'undrawn' {
        const app = this.view.app;
        if (!this.active() || this.stop || this.invitation || app.loadLocalStorage(this.seenKey)) return 'settled';
        if (this.busy() || this.root.ownerDocument.querySelector('.modal-container,dialog[open]')) return 'blocked';
        if (this.readSteps().length < 3) return 'undrawn';
        this.invite();
        app.saveLocalStorage(this.seenKey, true);
        return 'settled';
    }

    private invite(): void {
        const fragment = noticeFragment();
        const row = fragment.createDiv({ cls: 'ert-tour-offer' });
        const start = row.createEl('button', { text: copy('start'), cls: ['ert-tour-primary', 'mod-cta'] });
        const dismiss = row.createEl('button', { cls: ['ert-tour-dismiss', 'clickable-icon'] });
        setIcon(dismiss, 'x');
        setAccessibleLabel(dismiss, copy('dismiss'));
        // SAFE: the buttons and their listeners live only inside this notice.
        start.onclick = () => this.start();
        dismiss.onclick = () => this.invitation?.hide();
        this.invitation = new Notice(fragment, 10000);
    }

    private dismiss(): void {
        this.cancelStart?.();
        this.cancelStart = undefined;
        this.invitation?.hide();
        this.invitation = undefined;
        this.stop?.();
    }

    close(): void {
        if (!this.mounted) return;
        this.mounted = false;
        this.cancelOffer?.();
        this.cancelOffer = undefined;
        this.dismiss();
    }

    start(): void {
        this.invitation?.hide();
        this.invitation = undefined;
        const doc = this.root.ownerDocument;
        // Let the pane menu or command palette restore focus before opening a dialog.
        const win = doc.defaultView;
        if (!win || !this.mounted || this.cancelStart) return;
        const frame = win.requestAnimationFrame(() => { // SAFE: dismiss cancels this on pane change or close.
            this.cancelStart = undefined;
            if (this.stop || !this.mounted || this.root.ownerDocument.defaultView !== win) return;
            if (!this.active() || this.busy() || doc.querySelector('.modal-container,dialog[open]') || !this.readSteps().length) {
                new Notice(copy('unavailable'));
                return;
            }
            this.view.app.saveLocalStorage(this.seenKey, true);
            this.open();
        });
        this.cancelStart = () => win.cancelAnimationFrame(frame);
    }

    private open(): void {
        const root = this.root;
        const doc = root.ownerDocument;
        const win = doc.defaultView;
        if (!win) return;
        const dialog = doc.win.createEl('dialog');
        dialog.className = 'ert-tour';
        setAccessibleLabel(dialog, copy(this.kind === 'timeline' ? 'titleTimeline' : 'titleInquiry'));
        doc.body.appendChild(dialog);
        const halo = dialog.createDiv({ cls: 'ert-tour-target', attr: { 'aria-hidden': 'true' } });
        const icon = halo.createDiv({ cls: 'ert-tour-icon' });
        const keyPanel = halo.createDiv({ cls: 'ert-tour-panel' });
        let preview: Element | undefined;
        // Reveal the real rendered key without clicking, pinning, changing
        // settings or taking over its normal hover and dismissal listeners.
        const showPanel = (panel?: Element) => {
            if (preview === panel) return;
            if (preview) {
                resize.unobserve(preview);
                preview.classList.remove('ert-tour-preview');
            }
            preview = panel;
            if (preview) {
                preview.classList.add('ert-tour-preview');
                resize.observe(preview);
            }
        };
        const box = dialog.createDiv({ cls: 'ert-tour-box' });
        const card = box.createDiv({ cls: 'ert-tour-card' });
        const live = card.createDiv({ attr: { 'aria-live': 'polite', 'aria-atomic': 'true' } });
        const footer = card.createDiv({ cls: 'ert-tour-footer' });
        const end = footer.createEl('button', { text: copy('end') });
        const back = footer.createEl('button', { text: copy('back') });
        const next = footer.createEl('button', { cls: ['ert-tour-primary', 'mod-cta'] });
        next.autofocus = true;
        let id = '';
        let signature = '';
        let frame = 0;
        let index = 0;
        let total = 0;
        const render = (step: TourStep) => {
            live.empty();
            live.createDiv({ cls: 'ert-tour-count', text: t('ui.quickTour.progress', { index: index + 1, total }) });
            live.createEl('h2', { text: copy(step.id) });
            live.createEl('p', { text: step.body });
            step.keys?.forEach(({ label, hint }, i) => {
                const row = live.createDiv({ cls: 'ert-tour-mode' });
                row.createEl('kbd', { text: String(i + 1) });
                row.createEl('strong', { text: label });
                row.createSpan({ text: hint });
            });
            step.gestures?.forEach(({ across, label, hint }) => {
                const row = live.createDiv({ cls: 'ert-tour-gesture' });
                const diagram = row.createSvg('svg', { attr: { viewBox: '0 0 68 54', 'aria-hidden': 'true' } });
                for (const y of [8, 26, 44]) {
                    diagram.createSvg('path', { cls: 'ert-tour-band', attr: { d: 'M4 ' + (y + 4) + ' q30 -8 60 0' } });
                }
                diagram.createSvg('circle', { attr: { cx: across ? 34 : 9, cy: across ? 8 : 11, r: 4 } });
                diagram.createSvg('path', { cls: 'ert-tour-motion', attr: { d: across
                    ? 'M34 8 V44 M27 37 L34 44 L41 37'
                    : 'M9 11 Q34 4 59 11 M53 3 L59 11 L50 16' } });
                const words = row.createDiv();
                words.createEl('strong', { text: label });
                words.createDiv({ text: hint });
            });
            back.disabled = index === 0;
            next.textContent = copy(index === total - 1 ? 'done' : 'next');
            if (back.disabled && doc.activeElement === back) next.focus();
            live.scrollTop = 0;
        };
        const draw = (delta = 0) => {
            if (!dialog.open) return;
            if (!this.active() || this.busy()) { close(); return; }
            const bounds = intersection(root.getBoundingClientRect(), dialog.getBoundingClientRect());
            if (bounds.width < 170 || bounds.height < 130) { close(); return; }
            const steps = this.readSteps().filter(s => {
                const rect = intersection(s.target.getBoundingClientRect(), bounds);
                return rect.width > 0 && rect.height > 0;
            });
            total = steps.length;
            if (!total) { close(); return; }
            const found = steps.findIndex(s => s.id === id);
            index = Math.min(total - 1, Math.max(0, (found < 0 ? index : found) + delta));
            const step = steps[index];
            id = step.id;
            const key = JSON.stringify([id, index, total, step.body, step.keys, step.gestures]);
            if (signature !== key) { render(step); signature = key; }
            showPanel(step.panel);
            const trigger = intersection(step.target.getBoundingClientRect(), bounds);
            const panel = preview && intersection(preview.getBoundingClientRect(), bounds);
            const paired = panel && panel.width > 0 && panel.height > 0;
            const target = paired ? enclosingBox(trigger, panel) : trigger;
            halo.classList.toggle('ert-tour-pair', !!paired);
            if (paired) {
                const outline = (el: HTMLElement, rect: Box) => el.setCssProps({
                    left: (rect.left - target.left) + 'px', top: (rect.top - target.top) + 'px',
                    width: (rect.width + 8) + 'px', height: (rect.height + 8) + 'px'
                });
                outline(icon, trigger);
                outline(keyPanel, panel);
                icon.classList.toggle('ert-tour-from-right', trigger.left < bounds.left + 32);
            }
            halo.setCssProps({
                left: (target.left - 4) + 'px', top: (target.top - 4) + 'px',
                width: (target.width + 8) + 'px', height: (target.height + 8) + 'px'
            });
            const pane = { left: bounds.left + 10, top: bounds.top + 10, width: bounds.width - 20, height: bounds.height - 20 };
            box.setCssProps({ width: Math.min(365, pane.width) + 'px' });
            card.setCssProps({ 'max-height': pane.height + 'px' });
            const rect = box.getBoundingClientRect();
            const position = placeCard(pane, target, rect.width, rect.height);
            box.setCssProps({
                left: position.left + 'px', top: position.top + 'px', '--ert-tour-arrow': position.tip + 'px'
            });
            box.dataset.edge = position.edge;
            card.setCssProps({ 'max-height': position.maxHeight + 'px' });
        };
        const schedule = () => {
            if (!frame) frame = win.requestAnimationFrame(() => { frame = 0; draw(); }); // SAFE: close cancels any pending frame.
        };
        const resize = new win.ResizeObserver(schedule);
        const changes = new win.MutationObserver(schedule);
        const close = () => {
            showPanel();
            resize.disconnect();
            changes.disconnect();
            win.cancelAnimationFrame(frame);
            win.removeEventListener('resize', schedule);
            root.removeEventListener('scroll', schedule, true);
            if (dialog.open) dialog.close();
            dialog.remove();
            this.stop = undefined;
        };
        this.stop = close;
        // SAFE: listeners on the temporary dialog die with it. Native modal focus
        // makes all other controls inert, including the real Ask all and AI buttons.
        dialog.oncancel = e => { e.preventDefault(); close(); };
        dialog.onclick = e => { if (e.target === dialog || e.target === halo) close(); };
        end.onclick = close;
        back.onclick = () => draw(-1);
        next.onclick = () => { if (index + 1 === total) close(); else draw(1); };
        dialog.onkeydown = e => {
            e.stopPropagation();
            if (e.key === 'Escape') { e.preventDefault(); close(); }
            if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
                e.preventDefault();
                draw(e.key === 'ArrowRight' ? 1 : -1);
            }
        };
        // SAFE: close disconnects both observers and removes both window/pane listeners.
        resize.observe(root);
        changes.observe(root, { childList: true, subtree: true });
        win.addEventListener('resize', schedule); // SAFE: close removes the listener when this temporary dialog ends.
        root.addEventListener('scroll', schedule, true); // SAFE: close removes the capturing listener with the same flag.
        dialog.showModal();
        draw();
    }
}
