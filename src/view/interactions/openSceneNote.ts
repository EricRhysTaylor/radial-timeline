import { Keymap, Notice, type TFile } from 'obsidian';
import type { RadialTimelineView } from '../TimeLineView';
import { t } from '../../i18n';
import { buildSearchHighlight, type Passage } from '../../services/searchHighlight';
import { pulseHighlight } from '../../services/pulsePassage';
import type { OpenMatchHighlight } from '../../utils/fileUtils';
import { openFromWheel } from '../../timetable/readingPane';
import { maybeHandleZeroDraftClick } from './ZeroDraftHandler';

/** Wedges, pinned titles and passages all honor the same Zero Draft and reading-pane choices. */
export async function openSceneNote(
    view: RadialTimelineView, file: TFile, from: Element, event: MouseEvent,
    selected?: Passage | { quote: string; context?: string; verify?: (content: string) => Promise<boolean>; retire: () => void; select: () => void }, current?: () => boolean
) {
    const { app, plugin } = view;
    const isScene = (from.getAttribute('data-item-type') ?? 'Scene') === 'Scene';
    const open = async () => {
        if (current && !current()) return;
        let highlight: OpenMatchHighlight | undefined;
        if (selected && 'quote' in selected) {
            // Resolve after any Zero Draft prompt, independently of the current search.
            let content: string;
            try {
                content = await app.vault.read(file);
                if (selected.verify && !await selected.verify(content)) {
                    if (!current || current()) {
                        selected.retire();
                        new Notice(t('ui.sceneDetails.pulseChanged'));
                    }
                    return;
                }
            } catch {
                if (!current || current()) new Notice(t('ui.sceneDetails.pulseReadFailed'));
                return;
            }
            if (current && !current()) return;
            highlight = pulseHighlight(content, selected.quote, selected.context);
            if (!highlight) {
                selected.retire();
                new Notice(t('ui.sceneDetails.pulseChanged'));
                return;
            }
            selected.select();
            highlight.staleMessage = t('ui.sceneDetails.pulseChanged');
            highlight.readingMessage = t('ui.sceneDetails.pulseReading');
        } else {
            highlight = await buildSearchHighlight(app, file, plugin.searchState, selected);
            if (current && !current()) return;
            if (selected && !highlight) { new Notice(t('ui.sceneDetails.stale')); return; }
        }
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
