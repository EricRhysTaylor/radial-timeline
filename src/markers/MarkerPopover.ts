import { Component, Notice } from 'obsidian';
import type { EditorView } from '@codemirror/view';
import { t } from '../i18n';
import { setAccessibleLabel } from '../utils/domTooltip';
import { cuePopoverPosition } from '../sceneTime/SceneTimePopover';
import type { PassageAnchor } from './model';
import { describeError } from './sceneContext';

/** Obsidian's layers over the editor (notices, menus, modals, suggestions): a click there is not a click away. */
export const OVERLAY_SELECTOR = '.notice-container, .menu, .modal-container, .suggestion-container';

/** Layers that answer Escape themselves. An open menu doesn't take focus, so its Escape comes from the editor. */
export const ESCAPE_LAYER_SELECTOR = '.menu, .modal-container, .suggestion-container';

/** Whether Escape cancels the note: not when it was pressed in one of Obsidian's layers or one is open. */
export function escapeCancelsNote(targetOnLayer: boolean, layerOpen: boolean): boolean {
    return !targetOnLayer && !layerOpen;
}

/**
 * What a pointer-down outside the popover does: an empty note closes; a click on one of Obsidian's layers passes;
 * otherwise the note stays open and the click does nothing else, with the reason shown once per popover.
 */
export function outsidePointerAction(note: string, onOverlay: boolean, warned: boolean): 'close' | 'pass' | 'hold' | 'warn' {
    if (!note.trim()) return 'close';
    if (onOverlay) return 'pass';
    return warned ? 'hold' : 'warn';
}

/** An open marker note: typed text stays until Save or Cancel, whatever else asks for a new note. */
export interface MarkerPopoverHandle {
    close(): void;
    /** True while the note is open with text typed in it. */
    holdsText(): boolean;
    focus(): void;
}

/**
 * Whether a new marker note may replace the open one: never while it holds typed text (a right-click menu's "Add
 * marker" or the command would drop it).
 */
export function mayReplacePopover(open: Pick<MarkerPopoverHandle, 'holdsText'> | undefined): boolean {
    return !open?.holdsText();
}

export function openMarkerPopover(
    editor: EditorView, anchor: PassageAnchor | undefined, save: (note: string) => void,
): MarkerPopoverHandle {
    const caret = editor.state.selection.main.to;
    const source = editor.state.doc;
    const scroll = { top: editor.scrollDOM.scrollTop, left: editor.scrollDOM.scrollLeft };
    const doc = editor.dom.ownerDocument;
    const win = doc.defaultView;
    const form = doc.body.createEl('form', {
        cls: 'ert-marker-popover',
        attr: { role: 'dialog' },
    });
    if (anchor) {
        const quote = anchor.excerpt.length > 160 ? anchor.excerpt.slice(0, 160) + '…' : anchor.excerpt;
        form.createEl('blockquote', { text: quote, cls: 'ert-marker-quote' });
    }
    const input = setAccessibleLabel(form.createEl('input', {
        attr: { type: 'text', placeholder: t('markers.prompt') },
    }), t('markers.prompt'));
    const label = input.getAttribute('aria-labelledby');
    if (label) form.setAttribute('aria-labelledby', label);
    const actions = form.createDiv({ cls: 'ert-marker-actions' });
    const submit = actions.createEl('button', { text: t('markers.save'), cls: 'ert-marker-submit', attr: { type: 'submit' } });
    const cancel = actions.createEl('button', { text: t('markers.cancel'), attr: { type: 'button' } });
    submit.disabled = true;
    const lifetime = new Component();
    lifetime.load();
    let closed = false;
    lifetime.registerDomEvent(input, 'input', () => { submit.disabled = !input.value.trim(); });
    function close(focus: boolean, restore = true): void {
        if (closed) return;
        closed = true;
        lifetime.unload();
        form.remove();
        if (!restore || !editor.dom.isConnected || editor.state.doc !== source) return;
        editor.dispatch({ selection: { anchor: caret }, scrollIntoView: false });
        if (focus) editor.contentDOM.focus({ preventScroll: true });
        editor.scrollDOM.scrollTop = scroll.top;
        editor.scrollDOM.scrollLeft = scroll.left;
    }
    // Obsidian closes a menu on Escape before this note hears the key, so a layer that closed during the same key
    // press still counts as open. The flag lasts until the next task. This needs a real key press: the browser runs
    // this observer between Obsidian's key listener and the note's.
    let layerClosing = false;
    const layers = new (win?.MutationObserver ?? MutationObserver)(records => {
        const layerGone = records.some(record => Array.from(record.removedNodes).some(node =>
            node instanceof (win?.Element ?? Element) && node.matches(ESCAPE_LAYER_SELECTOR)));
        if (!layerGone || layerClosing) return;
        layerClosing = true;
        (win ?? activeWindow).setTimeout(() => { layerClosing = false; }, 0);
    });
    layers.observe(doc.body, { childList: true });
    lifetime.register(() => layers.disconnect());
    function keydown(event: KeyboardEvent): void {
        if (event.key !== 'Escape') return;
        // Escape over a menu or modal is theirs: it closes that layer, not this note.
        const target = event.target;
        const onLayer = target instanceof (win?.Element ?? Element) && target.closest(OVERLAY_SELECTOR) !== null;
        const layerOpen = layerClosing || Array.from(doc.body.children).some(child => child.matches(ESCAPE_LAYER_SELECTOR));
        if (!escapeCancelsNote(onLayer, layerOpen)) return;
        event.preventDefault();
        event.stopPropagation();
        close(true);
    }
    let warned = false;
    let held = false;
    function outside(event: PointerEvent): void {
        held = false;
        const target = event.target;
        if (!(target instanceof (win?.Node ?? Node)) || form.contains(target)) return;
        const onOverlay = target instanceof (win?.Element ?? Element) && target.closest(OVERLAY_SELECTOR) !== null;
        const action = outsidePointerAction(input.value, onOverlay, warned);
        if (action === 'close') { close(true); return; }
        if (action === 'pass') return;
        event.preventDefault();
        event.stopPropagation();
        held = true;
        if (action === 'warn') new Notice(t('markers.unsavedNote'));
        warned = true;
        input.focus({ preventScroll: true });
    }
    function resize(): void {
        if (!win) return;
        const caretRect = editor.coordsAtPos(caret) ?? editor.contentDOM.getBoundingClientRect();
        const { width, height } = form.getBoundingClientRect();
        const position = cuePopoverPosition(caretRect, { width, height }, { width: win.innerWidth, height: win.innerHeight });
        // A restored editor scroll position can leave CM's coordinates outside a newly opened popout.
        const top = Math.max(8, Math.min(position.top, win.innerHeight - height - 8));
        form.setCssProps({ '--ert-marker-left': Math.max(8, position.left) + 'px', '--ert-marker-top': top + 'px' });
    }
    lifetime.registerDomEvent(cancel, 'click', () => close(true));
    lifetime.registerDomEvent(form, 'submit', event => {
        event.preventDefault();
        const note = input.value.trim();
        if (!note) return;
        try {
            save(note);
            close(true);
        } catch (error) {
            new Notice(describeError(error));
        }
    });
    lifetime.registerDomEvent(doc, 'keydown', keydown, true);
    lifetime.registerDomEvent(doc, 'pointerdown', outside, true);
    // The click that ends a held pointer-down does nothing either.
    lifetime.registerDomEvent(doc, 'click', event => {
        if (!held) return;
        held = false;
        // A held pointer-down with no click after it (a right-click) must not cancel a later Save, Enter's included.
        const target = event.target;
        if (target instanceof (win?.Node ?? Node) && form.contains(target)) return;
        event.preventDefault();
        event.stopPropagation();
    }, true);
    if (win) lifetime.registerDomEvent(win, 'resize', resize);
    resize();
    if (win) {
        const frame = win.requestAnimationFrame(resize);
        lifetime.register(() => win.cancelAnimationFrame(frame));
    }
    input.focus({ preventScroll: true });
    return {
        close: () => close(false, false),
        holdsText: () => !closed && input.value.trim() !== '',
        focus: () => input.focus({ preventScroll: true }),
    };
}
