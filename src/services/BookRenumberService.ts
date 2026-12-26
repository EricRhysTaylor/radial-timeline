/*
 * Radial Timeline (tm) Plugin for Obsidian
 * Copyright (c) 2025 Eric Rhys Taylor
 * Licensed under the Radial Timeline Source-Available License. See LICENSE file for details.
 */

import { Notice } from 'obsidian';
import type RadialTimelinePlugin from '../main';
import { t, tCount } from '../i18n';
import { DragConfirmModal } from '../modals/DragConfirmModal';
import { resolveBeatModelForBook, resolveSelectedBeatModelFromSettings } from '../utils/beatSystemState';
import type { BookProfile } from '../types/settings';
import { fileStem } from '../utils/paths';
import {
    applySceneNumberUpdates,
    buildRippleRenamePlan,
    renamedBasename,
    SceneRenameTargetTakenError,
    SceneReorderVerificationError,
    type RippleRenamePlan,
    type SceneReorderProgress,
} from './SceneReorderService';

/*
 * Renumbering a book: every scene becomes a whole number in book order (1, 2,
 * 3) and every active beat a minor of the scene before it (1.01, 1.02). This
 * is the one ripple renumber. A drag runs it afterwards when Ripple rename is
 * on; the author runs it any time from Settings, the export window or the
 * command. Filenames only; no note's content changes.
 */

/** One progress line for a running rename, e.g. "Ripple rename: renamed 3/7". */
export function formatRenameProgressLine(prefix: string, progress: SceneReorderProgress): string {
    if (progress.phase === 'scan') {
        if (progress.totalFiles === 0) return t('ui.outerRingDragController.progressNoRenames', { prefix });
        return t('ui.outerRingDragController.progressPlanning', { prefix, count: progress.totalFiles });
    }
    if (progress.phase === 'rename') {
        return t('ui.outerRingDragController.progressRenamed', { prefix, renamed: progress.renamedFiles, total: progress.totalFiles });
    }
    if (progress.totalFiles === 0) {
        return t('ui.outerRingDragController.progressNoRenames', { prefix });
    }
    return t('ui.outerRingDragController.progressRenamed', { prefix, renamed: progress.totalFiles, total: progress.totalFiles });
}

/**
 * A book's renumber plan: the active book's, or the given book's. A book
 * other than the active one is read from its own folder with its own beat
 * system, so its beats are the ones numbered.
 */
export async function planBookRenumber(plugin: RadialTimelinePlugin, book?: BookProfile): Promise<RippleRenamePlan> {
    const sceneData = await plugin.getSceneData(book ? { sourcePath: book.sourceFolder, beatBook: book } : undefined);
    return buildRippleRenamePlan(sceneData, {
        beatModel: book ? resolveBeatModelForBook(book) : resolveSelectedBeatModelFromSettings(plugin.settings)
    });
}

/** Rename the plan's notes and check the result. Throws when a rename fails or the check finds a problem. */
async function applyBookRenumber(
    plugin: RadialTimelinePlugin,
    plan: RippleRenamePlan,
    onStatus?: (message: string) => void
): Promise<void> {
    await applySceneNumberUpdates(plugin.app, plan.updates, {
        onProgress: (progress) => {
            onStatus?.(formatRenameProgressLine(t('ui.outerRingDragController.rippleRenamePrefix'), progress));
        },
        verification: {
            expectedOrderedPaths: plan.orderedPaths,
            expectedNumbersByPath: plan.expectedNumbersByPath,
        },
        onWarning: () => {
            new Notice(t('ui.outerRingDragController.potentialIssueNotice'), 8000);
        },
    });
}

function describeRenumberFailure(error: unknown): string {
    if (error instanceof SceneRenameTargetTakenError) {
        console.warn('Renumber stopped before renaming:', error);
        return t('ui.bookRenumber.targetTaken', { names: error.takenPaths.map(fileStem).join(', ') });
    }
    if (error instanceof SceneReorderVerificationError) {
        console.warn('Ripple rename verification warning:', error);
        return t('ui.outerRingDragController.rippleVerificationIssue');
    }
    console.error('Ripple rename failed:', error);
    return t('ui.outerRingDragController.rippleFailed');
}

/**
 * The renumber that follows a drag: no confirmation of its own (the drag's
 * already counted it). Status goes to the drag's window, or to a Notice.
 */
export async function runRippleRenumber(plugin: RadialTimelinePlugin, onStatus?: (message: string) => void): Promise<void> {
    const say = (message: string, noticeMs: number) => {
        if (onStatus) onStatus(message);
        else new Notice(message, noticeMs);
    };
    try {
        const plan = await planBookRenumber(plugin);
        if (plan.needRename === 0) {
            say(t('ui.outerRingDragController.rippleAlreadyNormalized'), 2600);
            return;
        }
        say(t('ui.outerRingDragController.rippleNeedRename', { count: plan.needRename, checked: plan.checked }), 3200);
        await applyBookRenumber(plugin, plan, onStatus);
    } catch (error) {
        say(describeRenumberFailure(error), 5000);
    }
}

export interface OpenBookRenumberOptions {
    /** A book other than the active one. */
    book?: BookProfile;
    /** After the window closes on a finished renumber. */
    onDone?: () => void;
}

/**
 * Renumber the book on demand: list every rename, ask, then rename. Works
 * whether or not Ripple rename is on, since the author asked for it.
 */
/** True while a Renumber window is open. */
let renumberOpen = false;

export async function openBookRenumber(plugin: RadialTimelinePlugin, options: OpenBookRenumberOptions = {}): Promise<void> {
    // One renumber window at a time: two would rename the same notes.
    if (renumberOpen) {
        new Notice(t('ui.bookRenumber.alreadyOpen'), 3000);
        return;
    }
    renumberOpen = true;
    try {
        await reviewAndRenumber(plugin, options);
    } finally {
        renumberOpen = false;
    }
}

/** Two plans rename the same notes to the same numbers. */
function samePlan(a: RippleRenamePlan, b: RippleRenamePlan): boolean {
    return a.updates.length === b.updates.length
        && a.updates.every((update, index) => update.path === b.updates[index]?.path && update.newNumber === b.updates[index]?.newNumber);
}

async function reviewAndRenumber(plugin: RadialTimelinePlugin, options: OpenBookRenumberOptions): Promise<void> {
    // Callers fire this with `void`, so a failed count must surface here, not as an unhandled rejection.
    let plan: Awaited<ReturnType<typeof planBookRenumber>>;
    try {
        plan = await planBookRenumber(plugin, options.book);
    } catch (error) {
        new Notice(describeRenumberFailure(error), 5000);
        return;
    }
    if (plan.needRename === 0) {
        new Notice(t('ui.bookRenumber.alreadyInOrder'), 3000);
        return;
    }

    const renames = plan.updates.map(update => ({
        from: fileStem(update.path),
        to: renamedBasename(update.path, update.newNumber),
    }));
    const modal = new DragConfirmModal(
        plugin.app,
        {
            badge: t('ui.bookRenumber.badge'),
            title: t('ui.bookRenumber.title'),
            sectionTitle: t('ui.bookRenumber.sectionTitle'),
            actionSummary: t('ui.bookRenumber.summary', { checked: tCount('note', plan.checked) }),
            renameCount: plan.needRename,
            renames,
        },
        []
    );
    if (!await modal.waitForBegin()) return;

    try {
        // The list was made when the window opened. If the book changed
        // since, the author has not seen what would happen now.
        const current = await planBookRenumber(plugin, options.book);
        if (!samePlan(plan, current)) {
            await modal.finishWithDismiss(t('ui.bookRenumber.changedSinceListed'), true);
            return;
        }
        await applyBookRenumber(plugin, plan, (message) => modal.updateProgress(message));
        plugin.refreshTimelineIfNeeded(null);
        await modal.finishWithDismiss(t('ui.bookRenumber.done', { notes: tCount('note', plan.needRename) }));
    } catch (error) {
        plugin.refreshTimelineIfNeeded(null);
        await modal.finishWithDismiss(describeRenumberFailure(error), true);
    }
    options.onDone?.();
}
