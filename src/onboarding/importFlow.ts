/*
 * Which reader a manuscript's files need. Pure: decided from file names and
 * whether a Scrivener outline CSV was found, so a folder in the vault and files
 * dropped from the computer are read the same way.
 */

import { isScrivenerAuxiliaryFile } from './adapters/scrivenerAdapter';

export type ImportFlow = 'single' | 'docx' | 'scrivener' | 'folder';

/** What the source folder looks like, and why (shown to the author, never hidden). */
export interface FlowDetection {
  flow: ImportFlow;
  evidence: string;
  /** Other lanes these contents could plausibly support (author may override). */
  alternatives: ImportFlow[];
}

const PROSE_EXTENSIONS = new Set(['md', 'txt', 'html', 'htm', 'docx']);

export function fileExtension(name: string): string {
  return name.includes('.') ? name.slice(name.lastIndexOf('.') + 1).toLowerCase() : '';
}

/** Text by name, and not a TOC. */
export function isTextFileName(name: string): boolean {
  return PROSE_EXTENSIONS.has(fileExtension(name)) && name.toLowerCase() !== 'toc.md';
}

/** Manuscript text by name: not a per-document Scrivener sidecar, not a TOC. */
export function isProseFileName(name: string): boolean {
  return isTextFileName(name) && !isScrivenerAuxiliaryFile(name);
}

/** Null when there is no manuscript text to read. */
export function detectFlow(proseNames: string[], outlineName: string | null): FlowDetection | null {
  const txtCount = proseNames.filter((name) => fileExtension(name) === 'txt').length;
  const mdCount = proseNames.filter((name) => fileExtension(name) === 'md').length;

  if (outlineName && (proseNames.length === 0 || txtCount + mdCount > 0)) {
    return { flow: 'scrivener', evidence: `${proseNames.length} scene files + outline sidecar (${outlineName})`, alternatives: ['folder'] };
  }

  if (proseNames.length === 0) return null;

  if (proseNames.length === 1) {
    const [only] = proseNames;
    if (fileExtension(only) === 'docx') return { flow: 'docx', evidence: `one Word file (${only})`, alternatives: [] };
    return { flow: 'single', evidence: `one manuscript file (${only})`, alternatives: [] };
  }

  if (outlineName || txtCount > 0) {
    const bits = [`${proseNames.length} scene files`];
    if (outlineName) bits.push(`outline sidecar (${outlineName})`);
    return {
      flow: 'scrivener',
      evidence: bits.join(' + '),
      // With .md notes present the folder also reads as a vault-native book.
      alternatives: mdCount > 0 ? ['folder'] : [],
    };
  }

  return { flow: 'folder', evidence: `${proseNames.length} notes`, alternatives: ['scrivener'] };
}
