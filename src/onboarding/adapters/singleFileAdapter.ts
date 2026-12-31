/*
 * Single-file ingest adapter — the "one big file" flow.
 *
 * Takes ONE file holding a whole book (a classic as .txt/.md or a Gutenberg-style
 * .html) and produces a Manuscript Model whose scenes are the book's internal
 * divisions (BOOK I, CHAPTER 1, …). Downstream, AI auto-split breaks each
 * division into its scenes — the 1-click "single file → ~60 scenes" path.
 *
 * Deterministic and Obsidian-free (pure) so it is fully unit-testable. PDF is a
 * later format (V2); text and HTML are handled here.
 */

import type { ManuscriptModel, ManuscriptScene } from './manuscriptModel';

/** A detected top-level division of the manuscript (a book/chapter). */
export interface DetectedDivision {
  /** Heading text, normalized (e.g. "Book IV"), or null for an undivided file. */
  title: string | null;
  /** The division's prose (its argument line + text), divisions' headings removed. */
  body: string;
}

// --- Format extraction ------------------------------------------------------

/** Extract plain text from a source file by extension (.html stripped; text as-is). */
export function extractPlainText(fileName: string, content: string): string {
  return /\.html?$/i.test(fileName) ? htmlToText(content) : content;
}

/** Trim Project Gutenberg license/boilerplate to the actual work, when present. */
export function trimGutenbergBoilerplate(text: string): string {
  let out = text;
  const start = out.match(/\*\*\*\s*START OF (?:THE|THIS) PROJECT GUTENBERG EBOOK[^*]*\*\*\*/i);
  if (start && typeof start.index === 'number') out = out.slice(start.index + start[0].length);
  const end = out.match(/\*\*\*\s*END OF (?:THE|THIS) PROJECT GUTENBERG EBOOK[^*]*\*\*\*/i);
  if (end && typeof end.index === 'number') out = out.slice(0, end.index);
  return out.trim();
}

const HTML_ENTITIES: Record<string, string> = {
  amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ',
  mdash: '—', ndash: '–', hellip: '…', ldquo: '“', rdquo: '”',
  lsquo: '‘', rsquo: '’',
};

function decodeEntities(text: string): string {
  return text.replace(/&(#x?[0-9a-f]+|[a-z]+);/gi, (whole, body: string) => {
    if (body[0] === '#') {
      const code = body[1] === 'x' || body[1] === 'X'
        ? parseInt(body.slice(2), 16)
        : parseInt(body.slice(1), 10);
      return Number.isFinite(code) ? String.fromCodePoint(code) : whole;
    }
    return HTML_ENTITIES[body.toLowerCase()] ?? whole;
  });
}

/** Convert HTML to paragraph-preserving plain text (Gutenberg boilerplate trimmed). */
export function htmlToText(html: string): string {
  let text = html
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<(script|style)[\s\S]*?<\/\1>/gi, '');
  // Gutenberg uses div.verse (new editions) and span.i0/i2 (older editions).
  // Their closes are LINE breaks; the enclosing stanza remains a paragraph.
  // Inline emphasis and footnote anchors are stripped by the normal pass below.
  text = text.replace(
    /<(div|span)\b[^>]*\bclass\s*=\s*["'][^"']*\b(?:verse|i\d+)\b[^"']*["'][^>]*>([\s\S]*?)<\/\1>\s*/gi,
    (_whole, _tag: string, line: string) => `${line.trim()}\n`
  );
  // Block-level tags become paragraph breaks; <br> a single newline.
  text = text
    .replace(/<br\s*\/?>(?!\n)/gi, '\n')
    .replace(/<\/(p|div|h[1-6]|li|tr|blockquote|section|article)>/gi, '\n\n')
    .replace(/<[^>]+>/g, '');
  text = decodeEntities(text)
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n');
  return trimGutenbergBoilerplate(text);
}

// --- Chapter / book detection ----------------------------------------------

/** A standalone division heading line: BOOK/CHAPTER/PART/CANTO/LETTER + numeral. */
const HEADING_RE =
  /^\s*(?:BOOK|CHAPTER|PART|CANTO|CANT\.|LETTER)\s+(?:[IVXLCDM]+|\d+|ONE|TWO|THREE|FOUR|FIVE|SIX|SEVEN|EIGHT|NINE|TEN|ELEVEN|TWELVE)\b[.:]?\s*$/i;
/** A Markdown division heading (# / ## / ###). */
const MD_HEADING_RE = /^\s{0,3}#{1,3}\s+\S/;

export function isDivisionHeading(line: string): boolean {
  return HEADING_RE.test(line) || MD_HEADING_RE.test(line);
}

/** Title-case a heading typed in capitals, keeping Roman numerals: "BOOK IV." → "Book IV". Any other keeps the author's own letters. */
export function normalizeHeading(line: string): string {
  const cleaned = line.replace(/^\s{0,3}#{1,3}\s+/, '').replace(/[.:]\s*$/, '').trim().replace(/^cant\.\s+/i, 'Canto ');
  if (/\p{Ll}/u.test(cleaned)) return cleaned;
  return cleaned
    .split(/\s+/)
    .map((word) => {
      if (/^[IVXLCDM]+$/i.test(word)) return word.toUpperCase();
      return word.charAt(0).toUpperCase() + word.slice(1).toLowerCase();
    })
    .join(' ');
}

/** Explicit heading hierarchy; repeated child numbers belong to their parent. */
function divisionLevel(line: string): number {
  const markdown = line.match(/^\s{0,3}(#{1,3})\s/);
  if (markdown) return markdown[1].length;
  if (/^\s*PART\b/i.test(line)) return 1;
  if (/^\s*BOOK\b/i.test(line)) return 2;
  return 3; // Chapters, cantos, and letters are peer divisions within a book.
}

/** A piece of a file's text, and why it may not be a chapter. */
export interface FileText extends DetectedDivision {
  /** Text above the first heading, or text whose heading comes round again later. */
  doubt: 'before' | 'repeat' | null;
}

/**
 * All of a manuscript's text in order, split on standalone heading lines. A file
 * with no detectable headings yields a single undivided piece (title null).
 */
export function allDivisions(text: string): FileText[] {
  const before: string[] = [];
  const divisions: Array<{ title: string; lines: string[] }> = [];
  const parents: Array<{ level: number; title: string }> = [];
  for (const line of text.split(/\r?\n/)) {
    if (isDivisionHeading(line)) {
      const level = divisionLevel(line);
      while (parents.length > 0 && parents[parents.length - 1].level >= level) parents.pop();
      parents.push({ level, title: normalizeHeading(line) });
      divisions.push({ title: parents.map((parent) => parent.title).join(' — '), lines: [] });
    } else {
      (divisions.length > 0 ? divisions[divisions.length - 1].lines : before).push(line);
    }
  }
  const above = before.join('\n').trim();
  // No headings — the whole file is one undivided division (AI splits it all).
  if (divisions.length === 0) return [{ title: null, body: above, doubt: null }];

  const withBody = divisions.map(({ title, lines }) => ({ title, body: lines.join('\n').trim() })).filter(({ body }) => body.length > 0);
  const lastIndex = new Map(withBody.map(({ title }, i) => [title, i]));
  return [
    ...(above ? [{ title: null, body: above, doubt: 'before' as const }] : []),
    ...withBody.map((division, i) => ({ ...division, doubt: lastIndex.get(division.title) === i ? null : 'repeat' as const })),
  ];
}

/**
 * The divisions today's import takes. Text before the first heading (license,
 * TOC, preface) is dropped. A Gutenberg table of contents repeats every heading
 * ("BOOK I" … "BOOK XXIV") before the real text, and its last entry swallows the
 * preface, so of a heading that repeats only the last is kept.
 */
export function detectDivisions(text: string): DetectedDivision[] {
  return allDivisions(text).filter(({ doubt }) => doubt === null).map(({ title, body }) => ({ title, body }));
}

// --- Model assembly ---------------------------------------------------------

/** One scene per division. */
export function divisionsToModel(sourceKind: ManuscriptModel['sourceKind'], fileName: string, divisions: DetectedDivision[]): ManuscriptModel {
  const scenes: ManuscriptScene[] = divisions.map((division, index) => ({
    title: division.title,
    rawText: division.body,
    knownMetadata: {},
    knownSynopsis: null,
    sourceRef: `${fileName}#${index + 1}`,
  }));
  return { sourceKind, chapters: [{ title: null, scenes }], customFields: [] };
}

/** Ingest one manuscript file into a Manuscript Model (one scene per division). */
export function ingestSingleFile(fileName: string, content: string): ManuscriptModel {
  return divisionsToModel('md', fileName, detectDivisions(extractPlainText(fileName, content)));
}
