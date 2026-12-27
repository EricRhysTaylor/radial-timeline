/*
 * Radial Timeline (tm) Plugin for Obsidian
 * Copyright (c) 2025 Eric Rhys Taylor
 * Licensed under the Radial Timeline Source-Available License. See LICENSE file for details.
 */

/**
 * A fragment for a Notice with links in it. Obsidian's Notice draws a
 * fragment only when the main window made it: one made in a pop-out
 * (activeWindow while a pop-out has focus) shows as the words
 * "[object DocumentFragment]". Checked in Obsidian 1.15.1 on 2026-11-30, with
 * Settings open in a pop-out.
 */
export function noticeFragment(): DocumentFragment {
    return window.createFragment();
}
