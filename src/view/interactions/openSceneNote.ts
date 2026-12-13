import { Keymap, Notice, type TFile } from 'obsidian';
import type { RadialTimelineView } from '../TimeLineView';
import { t } from '../../i18n';
import { buildSearchHighlight, type Passage } from '../../services/searchHighlight';
import { openFromWheel } from '../../timetable/readingPane';
import { maybeHandleZeroDraftClick } from './ZeroDraftHandler';

/** Wedges, pinned titles and passages all honor the same Zero Draft and reading-pane choices. */
export async function openSceneNote(
    view: RadialTimelineView, file: TFile, from: Element, event: MouseEvent,
    selected?: Passage, current?: () => boolean
) {
    const { app, plugin } = view;
    const isScene = (from.getAttribute('data-item-type') ?? 'Scene') === 'Scene';
    const open = async () => {
        const highlight = await buildSearchHighlight(app, file, plugin.searchState, selected);
        if (current && !current()) return;
        if (selected && !highlight) { new Notice(t('ui.sceneDetails.stale')); return; }
        // A modifier explicitly requests another tab, even with Current tab selected.
        const destination = isScene && Keymap.isModEvent(event) ? view.leaf : view.sceneEditorSource;
        await openFromWheel(app, file, from, highlight, event, isScene ? destination : undefined);
    };
    if (await maybeHandleZeroDraftClick({
        app, file, settings: plugin.settings, sceneTitle: file.basename, onOverrideOpen: open
    })) {
        event.preventDefault();
        event.stopPropagation();
        return;
    }
    await open();
}
