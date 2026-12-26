import type { App } from 'obsidian';
import type { ManuscriptMarker } from './model';

type Link = { bookFolder: string; markerId: string };
type Task = Link & { sceneId: string; text: string };
interface TaskProvider {
    markerTasksV1: {
        create(input: Task): Promise<void>;
        lookup(input: Link): Promise<{ status: string; sceneId: string; text: string } | null>;
    };
    openPendingEditsPanel(): Promise<void>;
}

export function taskProvider(app: App): TaskProvider | undefined {
    const host = app as App & { plugins?: { plugins?: { editorialist?: Partial<TaskProvider> } } };
    const plugin = host.plugins?.plugins?.editorialist;
    if (typeof plugin?.markerTasksV1?.create === 'function' && typeof plugin.markerTasksV1.lookup === 'function'
        && typeof plugin.openPendingEditsPanel === 'function') return plugin as TaskProvider;
}

// Capture text, context, linked scenes and paths never travel with this handoff.
export function privateTask(marker: ManuscriptMarker, text: string): Task {
    return { markerId: marker.id, sceneId: marker.sourceSceneId, bookFolder: marker.bookFolder, text: text.trim() };
}

export function sameMarker(records: ManuscriptMarker[], marker: ManuscriptMarker): boolean {
    const matches = records.filter(m => m.id === marker.id);
    return matches.length === 1 && matches[0]?.bookFolder === marker.bookFolder && matches[0].sourceSceneId === marker.sourceSceneId;
}
