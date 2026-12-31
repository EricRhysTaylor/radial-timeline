/*
 * Radial Timeline (tm) Plugin for Obsidian
 * Copyright (c) 2025 Eric Rhys Taylor
 * Licensed under the Radial Timeline Source-Available License. See LICENSE file for details.
 */
import { normalizePath } from 'obsidian';

/**
 * Sanitize a vault-relative source path using Obsidian's normalizePath.
 */
export function sanitizeSourcePath(sourcePath: string | undefined | null): string {
  const p = (sourcePath || '').trim();
  return p ? normalizePath(p) : '';
}
