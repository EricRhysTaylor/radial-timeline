/*
 * Radial Timeline (tm) Plugin for Obsidian
 * Copyright (c) 2025 Eric Rhys Taylor
 * Licensed under the Radial Timeline Source-Available License. See LICENSE file for details.
 */

import { Notice } from 'obsidian';
import { t } from '../i18n';

/** A timetable write that failed: show the error long enough to read it. */
export function showWriteFailedNotice(error: unknown): void {
    new Notice(t('ui.timetable.writeFailed', { message: error instanceof Error ? error.message : String(error) }), 8000);
}
