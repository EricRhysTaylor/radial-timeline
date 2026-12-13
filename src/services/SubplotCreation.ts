/*
 * Subplot creation: name a subplot and give it its first scene.
 *
 * A subplot is the scenes that list it in Subplot, nothing more: there is no
 * registry of names, and a subplot with no scene does not exist. So creating
 * one is one write to one scene. An existing scene gains the membership
 * through SubplotMembership (the path the ring drag and the scene menu use,
 * with its Undo); a new scene comes from SceneInsertService (the path Add
 * scene uses, with the Core or Advanced template).
 */

import { Notice, normalizePath, type App, type TFile } from 'obsidian';
import type { RadialTimelineSettings, TimelineItem } from '../types';
import { t } from '../i18n';
import { getActiveBookSourceFolder } from '../utils/books';
import { resolveSelectedBeatModelFromSettings } from '../utils/beatSystemState';
import { getActiveFrontmatterMappings } from '../utils/frontmatter';
import { getMainPlotName } from '../utils/mainPlot';
import { fileStem } from '../utils/paths';
import { compareManuscriptTitles } from '../utils/sceneHelpers';
import { applySceneInsertionPlan, planFirstScene, planSceneInsertion } from './SceneInsertService';
import { applySubplotMembershipChange } from './SubplotMembership';

/** One scene of the book, once, with every subplot it is in. */
export interface SubplotSceneOption {
    path: string;
    title: string;
    memberships: string[];
}

/** The book's scenes in manuscript order (act, then scene number), each with its subplots. */
export function listSubplotScenes(items: readonly TimelineItem[]): SubplotSceneOption[] {
    const byPath = new Map<string, SubplotSceneOption & { act: number }>();
    for (const item of items) {
        if (item.itemType !== 'Scene' || !item.path) continue;
        const subplot = item.subplot?.trim() || getMainPlotName();
        const scene = byPath.get(item.path);
        if (!scene) byPath.set(item.path, { path: item.path, title: fileStem(item.path), memberships: [subplot], act: item.actNumber ?? 1 }); // SAFE: a scene with no Act is in Act 1, as the timeline places it
        else if (!scene.memberships.includes(subplot)) scene.memberships.push(subplot);
    }
    return [...byPath.values()]
        .sort((a, b) => a.act - b.act || compareManuscriptTitles(a.title, b.title))
        .map(({ path, title, memberships }) => ({ path, title, memberships }));
}

/** Every subplot the book has: the main plot, and each name a scene lists. */
export function listSubplotNames(scenes: readonly SubplotSceneOption[]): string[] {
    return [...new Set([getMainPlotName(), ...scenes.flatMap(scene => scene.memberships)])];
}

/** Ring names the timeline draws for its Backdrop lanes; a subplot of that name would take their place. */
const RESERVED_RING_NAMES = ['backdrop', 'microbackdrop'];

/**
 * The names a subplot may not take, in any letter case (Eric, 2026-12-12:
 * "Reserve the name"). Chronologue draws its backdrop bands under them, and a
 * subplot of the same name would lose its ring there. Every dialog that names
 * a subplot asks this: Create subplot, the Subplot Manager's rename, the
 * Timetable's new subplot, the rows of Bring ideas into your book, and Book
 * Designer. A Subplot field typed into a scene's properties is the author's
 * own text and is not checked.
 */
export function isReservedSubplotName(name: string): boolean {
    return RESERVED_RING_NAMES.includes(name.trim().toLowerCase());
}

export type SubplotNameProblem =
    | { kind: 'taken'; name: string }
    | { kind: 'reserved' };

/**
 * Why a new subplot cannot take this name, or null when it can. Names that
 * differ only by letter case read as one subplot to an author, so they count
 * as taken (the Subplot Manager's rename applies the same rule).
 */
export function subplotNameProblem(name: string, existing: readonly string[]): SubplotNameProblem | null {
    const wanted = name.trim().toLowerCase();
    if (!wanted) return null;
    const taken = existing.find(other => other.trim().toLowerCase() === wanted);
    if (taken) return { kind: 'taken', name: taken };
    return isReservedSubplotName(wanted) ? { kind: 'reserved' } : null;
}

export type SubplotFirstScene =
    | { kind: 'existing'; file: TFile; itemLabel: string }
    | { kind: 'new' };

export interface SubplotCreationHost {
    app: App;
    settings: RadialTimelineSettings;
    /** The active book's scene data. */
    getSceneData: () => Promise<TimelineItem[]>;
}

/**
 * Create the subplot by giving it its first scene. An existing scene keeps
 * every subplot it has and gains this one. A new scene goes after the book's
 * last scene; in a book with no scenes it is scene 1 and also joins the main
 * plot, so the subplot has a ring of its own under the ring of all scenes.
 * Throws when nothing was written.
 */
export async function createSubplot(
    host: SubplotCreationHost,
    name: string,
    first: SubplotFirstScene,
    onChanged: () => void
): Promise<void> {
    const { app, settings } = host;
    if (first.kind === 'existing') {
        const after = await applySubplotMembershipChange(app, first.file, { kind: 'add', to: name }, {
            mappings: getActiveFrontmatterMappings(settings),
            itemLabel: first.itemLabel,
            note: t('ui.createSubplot.createdNote', { subplot: name }),
            onChanged,
        });
        if (!after) throw new Error(t('ui.createSubplot.alreadyIn', { scene: first.itemLabel, subplot: name }));
        return;
    }

    const items = await host.getSceneData();
    const scenes = listSubplotScenes(items);
    const last = scenes[scenes.length - 1];
    let plan;
    if (last) {
        const anchorFile = app.vault.getFileByPath(last.path);
        if (!anchorFile) throw new Error(t('ui.createSubplot.sceneMissing', { scene: last.title }));
        plan = await planSceneInsertion({
            app,
            settings,
            anchorFile,
            primarySubplot: name,
            getSceneData: () => Promise.resolve(items),
            beatModel: resolveSelectedBeatModelFromSettings(settings),
        });
    } else {
        const folder = getActiveBookSourceFolder(settings);
        if (!folder) throw new Error(t('ui.createSubplot.noBookFolder'));
        plan = planFirstScene(app, settings, normalizePath(folder), [getMainPlotName(), name]);
    }
    const created = await applySceneInsertionPlan(app, plan);
    onChanged();
    new Notice(t('ui.createSubplot.createdWithNewScene', { subplot: name, scene: fileStem(created.path) }), 6000);
}
