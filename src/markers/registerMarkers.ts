import { captureDestination } from '../markers/markerFolder';
import { Editor, MarkdownView, Notice, TFile } from 'obsidian';
import type RadialTimelinePlugin from '../main';
import { t } from '../i18n';
import { logoMenuTitle } from '../utils/nativeMenus';
import { MarkerStore } from './MarkerStore';
import { MarkerPopoverHandle, mayReplacePopover, openMarkerPopover } from './MarkerPopover';
import { MARKERS_VIEW_TYPE, MarkerNoteModal, MarkersView } from './MarkersView';
import { createMarkerId, PassageAnchor } from './model';
import { bookNotes, describeError, DuplicateSceneIdError, findEditorView, markerScene, resolveCapture, selectedPassage } from './sceneContext';
import { copiesOf, renumberCopies } from '../services/SceneIdCopies';

export function registerMarkers(plugin: RadialTimelinePlugin): MarkerStore {
    const { workspace } = plugin.app;
    const open = async (recovery = false) => {
        const leaf = await workspace.ensureSideLeaf(MARKERS_VIEW_TYPE, 'right', { reveal: true, split: false });
        if (recovery && leaf.view instanceof MarkersView) leaf.view.revealRecovery();
    };
    const openMarkers = () => { void open().catch(error => new Notice(describeError(error))); };
    let recoveryNotice: Notice | undefined;
    const store = plugin.addChild(new MarkerStore(plugin.app, () => {
        recoveryNotice?.hide();
        const notice = new Notice(t('markers.saveFailed'), 0);
        recoveryNotice = notice;
        const button = notice.messageEl.createEl('button', { text: t('markers.open') });
        button.onClickEvent(event => {
            event.stopPropagation();
            notice.hide();
            void open(true).catch(error => new Notice(describeError(error)));
        });
    }, marker => plugin.designerStore.adopt(marker).catch(error => {
        new Notice(t('designer.retry') + ' ' + describeError(error));
    }), (markers, stopped) => {
        void plugin.designerStore.migrateMarkers(markers, stopped).then(blocked => {
            if (blocked.length && !stopped()) new Notice(t('designer.retry'));
        }).catch(() => {
            if (!stopped()) new Notice(t('designer.retry'));
        });
    }));
    plugin.register(() => recoveryNotice?.hide());
    plugin.register(store.subscribe(() => {
        if (!store.failures().length) recoveryNotice?.hide();
    }));
    let popover: MarkerPopoverHandle | undefined;

    const capture = (file: TFile, editor?: Editor, useSelection = true) => {
        if (!mayReplacePopover(popover)) {
            popover?.focus();
            new Notice(t('markers.unsavedNote'));
            return;
        }
        try {
            const original = resolveCapture(plugin, file);
            captureDestination(plugin, original.bookId);
            const anchor: PassageAnchor | undefined = editor && useSelection ? selectedPassage(editor) : undefined;
            const cm = editor ? findEditorView(plugin, editor) : null;
            const save = (note: string) => {
                const { bookId, bookFolder, sourceSceneId } = resolveCapture(plugin, file);
                if (bookId !== original.bookId || sourceSceneId !== original.sourceSceneId) throw new Error(t('markers.changed'));
                const now = new Date().toISOString();
                void store.capture({
                    schemaVersion: 1, id: createMarkerId(), ...captureDestination(plugin, bookId), bookFolder, sourceSceneId, linkedSceneId: null, note, anchor,
                    createdAt: now, updatedAt: now,
                });
            };
            popover?.close();
            popover = undefined;
            if (cm) popover = openMarkerPopover(cm, anchor, save);
            else new MarkerNoteModal(plugin.app, '', save, t('markers.add')).open();
        } catch (error) {
            if (error instanceof DuplicateSceneIdError) duplicateIdNotice(plugin, error);
            else new Notice(describeError(error));
        }
    };

    plugin.register(() => popover?.close());
    plugin.registerView(MARKERS_VIEW_TYPE, leaf => new MarkersView(leaf, plugin, store, file => {
        const scene = workspace.getActiveViewOfType(MarkdownView);
        const editor = workspace.activeEditor;
        capture(file, editor?.file === file && editor.editor ? editor.editor : scene?.file === file ? scene.editor : undefined, false);
    }));
    plugin.registerEvent(workspace.on('editor-menu', (menu, editor, context) => {
        const file = context.file;
        if (!file || markerScene(plugin, file).kind !== 'Scene') return;
        const label = editor.somethingSelected() ? t('markers.markSelection') : t('markers.add');
        menu.addItem(item => item.setTitle(logoMenuTitle(plugin.app, label)).setSection('radial-timeline').setIcon('bookmark')
            .onClick(() => capture(file, editor)));
        menu.addItem(item => item.setTitle(logoMenuTitle(plugin.app, t('markers.open'))).setSection('radial-timeline').setIcon('panel-right-open')
            .onClick(openMarkers));
    }));
    plugin.addCommand({
        id: 'add-marker', name: t('commands.markerAdd'),
        editorCheckCallback: (checking, editor, context) => {
            if (!context.file || markerScene(plugin, context.file).kind !== 'Scene') return false;
            if (!checking) capture(context.file, editor);
            return true;
        },
    });
    plugin.addCommand({
        id: 'open-markers', name: t('commands.markersOpen'),
        callback: openMarkers,
    });
    return store;
}

/** The duplicate-ID error, with a button that gives the copy its own ID. The original keeps its ID. */
function duplicateIdNotice(plugin: RadialTimelinePlugin, error: DuplicateSceneIdError): void {
    const copies = copiesOf(bookNotes(plugin, error.bookFolder), error.id, error.file);
    const notice = new Notice(error.message, 0);
    if (!copies.length) return;
    const label = copies.length > 1 ? t('markers.newIdCopies')
        : copies[0] === error.file ? t('markers.newIdThis')
        : t('markers.newIdCopy');
    const button = notice.messageEl.createEl('button', { text: label });
    button.onClickEvent(event => {
        event.stopPropagation();
        notice.hide();
        void renumberCopies(plugin, error.bookFolder, error.id, error.file).then(changed => {
            new Notice(changed.length
                ? t('markers.newIdDone', { notes: changed.map(file => `“${file.basename}”`).join(', ') })
                : t('markers.newIdFailed'));
        }).catch(failure => new Notice(describeError(failure)));
    });
}
