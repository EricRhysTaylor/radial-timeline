import { MarkdownView, type App, type TFile } from 'obsidian';
import { cueDescription, cueState } from './model';
import { renderCueForm } from './cueForm';
import { setAccessibleLabel } from '../utils/domTooltip';
import { SceneTimeModal } from './SceneTimeModal';
import type { SceneTimeService } from './SceneTimeService';
import { t } from '../i18n';

/**
 * A time mark's popover: the phrase, what it counts as, and its controls, next to the mark (Eric, 2026-12-01: a click on
 * one mark opened the whole scene's review). "Review all" opens the Scene time window at this phrase.
 * One popover at a time. It closes on Escape, a click outside it, a decision, or when its phrase or mark is gone.
 */
let open: { el: HTMLElement; anchor: HTMLElement; close: () => void } | null = null;

/** Close the open popover; with `within`, only one whose mark is inside it (a view that is closing). */
export function closeCuePopover(within?: Node): void {
    if (!open || (within && !within.contains(open.anchor))) return;
    open.close();
}

/**
 * The note's text as the author sees it now, for a popover to check its phrase
 * against: an open editor's text, else `saved()`, the text last read from the
 * file. A text captured once goes stale, and the popover would never see its
 * phrase go.
 */
export function liveSceneSource(app: App, file: TFile, saved: () => string): () => string {
    return () => {
        let value: string | null = null;
        app.workspace.iterateAllLeaves(leaf => {
            if (value === null && leaf.view instanceof MarkdownView && leaf.view.file === file) value = leaf.view.getViewData();
        });
        return value ?? saved();
    };
}

/** Where the popover goes: under the mark, or above it when there is no room below; kept inside the window. */
export function cuePopoverPosition(anchor: { left: number; top: number; right: number; bottom: number },
    size: { width: number; height: number }, viewport: { width: number; height: number }): { left: number; top: number } {
    const gap = 6, margin = 8;
    const below = anchor.bottom + gap;
    const top = below + size.height <= viewport.height - margin ? below : Math.max(margin, anchor.top - gap - size.height);
    const left = Math.min(Math.max(margin, anchor.right - size.width), viewport.width - size.width - margin);
    return { left, top };
}

export function openCuePopover(service: SceneTimeService, file: TFile, source: () => string, key: string, anchor: HTMLElement): void {
    closeCuePopover();
    const snapshot = service.snapshot(file, source());
    const cue = snapshot?.cues.find(item => item.key === key);
    if (!snapshot || !cue) { new SceneTimeModal(service, file, source, key).open(); return; }

    const doc = anchor.ownerDocument;
    const win = doc.defaultView;
    const el = setAccessibleLabel(doc.body.createDiv({ cls: `ert-ui ert-time-popover ert-time-${cueState(cue)}`, attr: { role: 'dialog' } }), `“${cue.quote.trim()}”`);
    const heading = el.createDiv({ cls: 'ert-time-popover__heading' });
    heading.createEl('strong', { text: `“${cue.quote.trim()}”` });
    heading.createSpan({ cls: 'ert-time-cue-meta', text: cueDescription(cue, false) });
    if (service.error) el.createDiv({ cls: 'ert-time-over', text: service.error });
    renderCueForm(el, service, file, cue, 'ert-time-popover-entry', () => close());
    if (snapshot.cues.length > 1) {
        const all = el.createEl('button', { cls: 'ert-time-popover__all', text: t('sceneTime.popover.reviewAll', { count: snapshot.cues.length }), attr: { type: 'button' } });
        all.addEventListener('click', () => { close(); new SceneTimeModal(service, file, source, key).open(); });
    }

    const at = cuePopoverPosition(anchor.getBoundingClientRect(), { width: el.offsetWidth, height: el.offsetHeight },
        { width: win?.innerWidth ?? 0, height: win?.innerHeight ?? 0 }); // SAFE: a document without a window has no viewport to fit.
    el.setCssProps({ '--ert-popover-left': `${at.left}px`, '--ert-popover-top': `${at.top}px` });

    const outside = (event: PointerEvent): void => {
        const target = event.target as Node | null; // SAFE: pointer events target DOM nodes, in this window or a popout.
        if (target && (el.contains(target) || anchor.contains(target))) return;
        close();
    };
    const keydown = (event: KeyboardEvent): void => {
        if (event.key !== 'Escape') return;
        event.preventDefault();
        event.stopPropagation();
        close(true);
    };
    // Close only when this phrase or its mark is gone.
    const unsubscribe = service.subscribe(change => {
        if (!anchor.isConnected || ((change === null || change.has(file.path)) && !service.snapshot(file, source())?.cues.some(item => item.key === key))) close();
    });
    const close = (returnFocus = false): void => {
        if (open?.el !== el) return;
        open = null;
        doc.removeEventListener('pointerdown', outside, true);
        doc.removeEventListener('keydown', keydown, true);
        unsubscribe();
        el.remove();
        if (returnFocus && anchor.isConnected) anchor.focus();
    };
    doc.addEventListener('pointerdown', outside, true);
    doc.addEventListener('keydown', keydown, true);
    open = { el, anchor, close: () => close() };
    el.querySelector<HTMLButtonElement>('.ert-time-form__actions button.mod-cta')?.focus();
}
