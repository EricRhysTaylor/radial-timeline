/*
 * Radial Timeline Plugin for Obsidian
 * Copyright (c) 2025 Eric Rhys Taylor
 * Licensed under the Radial Timeline Source-Available License. See LICENSE file for details.
 *
 * Matter page preview shared with the narrative export selection.
 */

import type { TFile } from 'obsidian';
import type RadialTimelinePlugin from '../main';
import { getSceneFilesByOrder } from '../utils/manuscript';

export interface MatterPreviewItem {
    file: TFile;
    side: 'front' | 'back';
    role?: string;
    usesBookMeta?: boolean;
    modeLabel: string;
    modeTone: 'plain' | 'latex';
}

export interface MatterPreviewSummary {
    front: MatterPreviewItem[];
    back: MatterPreviewItem[];
}

/** Front/back matter notes as the narrative export would order them, for the Book Pages preview. */
export async function getMatterPreviewSummary(plugin: RadialTimelinePlugin): Promise<MatterPreviewSummary> {
    const selection = await getSceneFilesByOrder(plugin.app, plugin, 'narrative', undefined, true);
    const front: MatterPreviewItem[] = [];
    const back: MatterPreviewItem[] = [];
    for (const file of selection.files) {
        const matterMeta = selection.matterMetaByPath?.get(file.path);
        if (!matterMeta) continue;
        const side: 'front' | 'back' = matterMeta.side === 'back' ? 'back' : 'front';
        const role = typeof matterMeta.role === 'string' && matterMeta.role.trim().length > 0 ? matterMeta.role.trim() : undefined;
        const bodyMode: 'latex' | 'plain' = matterMeta.bodyMode === 'latex' ? 'latex' : 'plain';
        const item: MatterPreviewItem = {
            file,
            side,
            role,
            usesBookMeta: matterMeta.usesBookMeta === true,
            modeLabel: bodyMode === 'latex' ? 'LaTeX' : 'Plain',
            modeTone: bodyMode
        };
        (side === 'back' ? back : front).push(item);
    }
    return { front, back };
}
