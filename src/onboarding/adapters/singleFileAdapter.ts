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

/** Title-case a heading, keeping Roman-numeral tokens uppercase. "BOOK IV." → "Book IV". */
export function normalizeHeading(line: string): string {
  const cleaned = line.replace(/^\s{0,3}#{1,3}\s+/, '').replace(/[.:]\s*$/, '').trim().replace(/^cant\.\s+/i, 'Canto ');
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

// --- Contents lists ---------------------------------------------------------

/** Longest line that can be the book's title above the first heading. */
const TITLE_LINE_WORDS = 12;
const CONTENTS_LABEL_RE = /^(?:table of )?contents[.:]?$/i;
/** Section names that stand alone in front matter ("Contents.", "Preface."). */
const FRONT_LABEL_RE = /^(?:(?:table of )?contents|(?:list of )?illustrations|preface|foreword|introduction|dedication)[.:]?$/i;

const contentLines = (text: string): string[] =>
  text.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);

/** A contents entry without its dot leaders and page number: "Chapter One ..... 3" → "Chapter One". */
function withoutPageNumber(line: string): string {
  const page = line.match(/\d+$/);
  if (!page) return line;
  let end = line.length - page[0].length;
  while (end > 0 && /[\s.·…]/.test(line.charAt(end - 1))) end -= 1;
  return end + page[0].length === line.length ? line : line.slice(0, end);
}

/** The words of a chapter title alone, so a contents entry matches the title in the text. */
function titleKey(line: string): string {
  return line
    .toLowerCase()
    .replace(/^(?:chapter|book|part|canto|letter)\s+[\p{L}\p{N}]+\b/u, '')
    .replace(/^\s*(?:[ivxlcdm]+|\d+)[.)]\s+/, '')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
}

/** Titles a division shows where it starts: its heading and the first lines under it. */
function openingTitleKeys(division: FoundDivision): string[] {
  return [division.heading, ...contentLines(division.body).slice(0, 3)].map(titleKey).filter(Boolean);
}

/** True when a line reads as a title: it ends like one, or every longer word in it is capitalized. */
function isTitle(line: string): boolean {
  if (/[\p{L}\p{N})]$/u.test(line)) return true;
  const words = line.match(/\p{L}+/gu) ?? []; // SAFE: a line without letters has no word to judge and is not a title
  return words.length > 0 && words.every((word, i) => /^\p{Lu}/u.test(word) || (i > 0 && word.length < 4));
}

/** True for a contents entry: a page number, a section name, a bare heading, or one of `titles`. */
function isContentsLine(line: string, titles: ReadonlySet<string>): boolean {
  if (!/\p{L}/u.test(line) || FRONT_LABEL_RE.test(line)) return true;
  const entry = withoutPageNumber(line);
  if (isDivisionHeading(entry)) return true;
  return (titles.has(titleKey(line)) || titles.has(titleKey(entry))) && isTitle(entry);
}

/** Text reduced to its words, so line breaks and punctuation don't matter in a comparison. */
const sameWords = (text: string): string => `${text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim()} `;

interface FoundDivision {
  title: string;
  body: string;
  /** The division's own heading, without its parents'. */
  heading: string;
  /** True for "CHAPTER I" and its like, false for a Markdown or Word heading. */
  numbered: boolean;
}

/**
 * Find the divisions that are really a contents list: entries with no prose of
 * their own, after which the first heading comes round again. Text under the
 * last numbered entry is front matter when the list is certain: it is labelled
 * "Contents", or it has three or more entries that show titles or pages. The
 * range is [first, end); null when the first repeated heading is a real chapter.
 */
function findContentsList(before: string, divisions: FoundDivision[]): { first: number; end: number } | null {
  const end = divisions.findIndex(({ title }, i) => divisions.slice(0, i).some((earlier) => earlier.title === title));
  if (end === -1) return null;
  const first = divisions.findIndex(({ title }) => title === divisions[end].title);
  const entries = divisions.slice(first, end);
  const text = divisions.slice(end);
  const labelled = [before, ...divisions.slice(0, end - 1).map(({ body }) => body)]
    .flatMap(contentLines).some((line) => CONTENTS_LABEL_RE.test(line));
  const bookKeys = contentLines(before).filter((line) => line.split(/\s+/).length <= TITLE_LINE_WORDS).map(titleKey).filter(Boolean);
  const allKeys = new Set([...bookKeys, ...text.flatMap(openingTitleKeys)]);

  const isEntry = (division: FoundDivision): boolean => {
    if (division.body.length === 0) return true;
    const real = text.find(({ title, body }) => title === division.title && body.length > 0);
    if (!real) return false;
    const lines = contentLines(division.body);
    const ownKeys = new Set([...bookKeys, ...openingTitleKeys(real)]);
    if (lines.every((line) => isContentsLine(line, ownKeys))) return true;
    // "PART I." lists the chapters under it, so their titles are looked for in all of the text.
    if (labelled && division.numbered && lines.length > 1 && lines.every((line) => isContentsLine(line, allKeys))) return true;
    // A title that runs on or reads as a sentence, repeated where the chapter starts.
    return entries.length > 2 && sameWords(real.body).startsWith(sameWords(lines.map(withoutPageNumber).join(' ')));
  };

  const last = entries[entries.length - 1];
  const others = entries.slice(0, -1);
  if (!others.every(isEntry)) return null;
  // A single entry is a list only when it names chapters under it ("PART I.").
  if (others.length === 0) return isEntry(last) && contentLines(last.body).length > 1 ? { first, end } : null;
  const certain = labelled || (others.length > 1 && others.some(({ body }) => body.length > 0));
  return isEntry(last) || (certain && last.numbered) ? { first, end } : null;
}

/**
 * Split a manuscript into its top-level divisions on standalone heading lines.
 * Text before the first heading (license, TOC, preface) is dropped. A repeated
 * heading is a chapter of its own; only an entry in a contents list gives way
 * to the written chapter it names. A file with no detectable headings yields a
 * single undivided division (title null).
 */
export function detectDivisions(text: string): DetectedDivision[] {
  const parents: Array<{ level: number; title: string }> = [];
  const before: string[] = [];
  const found: Array<Omit<FoundDivision, 'body'> & { lines: string[] }> = [];
  for (const line of text.split(/\r?\n/)) {
    if (isDivisionHeading(line)) {
      const level = divisionLevel(line);
      while (parents.length > 0 && parents[parents.length - 1].level >= level) parents.pop();
      parents.push({ level, title: normalizeHeading(line) });
      found.push({ title: parents.map((parent) => parent.title).join(' — '), heading: normalizeHeading(line), numbered: HEADING_RE.test(line), lines: [] });
    } else {
      (found.length > 0 ? found[found.length - 1].lines : before).push(line);
    }
  }

  if (found.length === 0) {
    // No headings — the whole file is one undivided division (AI splits it all).
    return [{ title: null, body: text.trim() }];
  }

  const divisions: FoundDivision[] = found.map(({ lines, ...division }) => ({ ...division, body: lines.join('\n').trim() }));
  const contents = findContentsList(before.join('\n'), divisions);
  // A listed entry goes only when a written chapter with its heading follows, so a heading never loses all its text.
  const isListed = ({ title }: FoundDivision, i: number): boolean => contents !== null && i >= contents.first && i < contents.end
    && divisions.slice(i + 1).some((later) => later.title === title && later.body.length > 0);
  return divisions
    .filter((division, i) => division.body.length > 0 && !isListed(division, i))
    .map(({ title, body }) => ({ title, body }));
}

// --- Model assembly ---------------------------------------------------------

/** Ingest one manuscript file into a Manuscript Model (one scene per division). */
export function ingestSingleFile(fileName: string, content: string): ManuscriptModel {
  const text = extractPlainText(fileName, content);
  const divisions = detectDivisions(text);
  const scenes: ManuscriptScene[] = divisions.map((division, index) => ({
    title: division.title,
    rawText: division.body,
    knownMetadata: {},
    knownSynopsis: null,
    sourceRef: `${fileName}#${index + 1}`,
  }));
  return {
    sourceKind: 'md',
    chapters: [{ title: null, scenes }],
    customFields: [],
  };
}
