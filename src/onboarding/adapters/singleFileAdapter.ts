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

/** Extract plain text from a source file by extension (.html stripped), without a Gutenberg license. */
export function extractPlainText(fileName: string, content: string): string {
  return /\.html?$/i.test(fileName) ? htmlToText(content) : trimGutenbergBoilerplate(content);
}

/** Trim Project Gutenberg license/boilerplate to the actual work, when present. */
export function trimGutenbergBoilerplate(text: string): string {
  let out = text;
  const start = out.match(/\*\*\*\s*START OF (?:THE|THIS) PROJECT GUTENBERG EBOOK[^*]*\*\*\*/i);
  if (start && typeof start.index === 'number') {
    out = out.slice(start.index + start[0].length)
      // The volunteers' credit paragraph under the marker belongs to the license.
      .replace(/^\s*(?:produced|transcribed|e-?text prepared)\s+(?:by|from)\b[\s\S]*?\n\s*\n/i, '');
  }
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

// --- Front matter -----------------------------------------------------------

/** Title of the scene made from prose that sits before the first heading. */
const OPENING_TITLE = 'Opening';
/** Longest line that can be a title, a name or an address on a title page. */
const TITLE_LINE_WORDS = 12;
/** Most words of such lines a title page holds; more than this is unpunctuated prose or verse. */
const TITLE_PAGE_WORDS = 40;

/** Credits, notices and picture captions that are never the author's prose. */
const NOTICE_RE =
  /\b(?:project gutenberg|distributed proofread\w*|pgdp\.net)\b|\ball rights reserved\b|^(?:copyright\s*)?(?:©|\(c\)|copyright)\s*\d{4}\b|^isbn\b[\s\d:x-]*$|^\[illustration\b[^\]]*\]$/i;

/** Section names that stand alone in front matter ("Contents.", "Preface."). */
const FRONT_LABEL_RE = /^(?:(?:table of )?contents|(?:list of )?illustrations|preface|foreword|introduction|dedication)[.:]?$/i;

const wordCount = (text: string): number => text.split(/\s+/).filter(Boolean).length;

const contentLines = (text: string): string[] =>
  text.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);

/** A contents entry without its dot leaders and page number: "Chapter One ..... 3" → "Chapter One". */
const withoutPageNumber = (line: string): string => line.replace(/(?:[\s.·…]*[.·…\t]|\s)\s*\d+$/, '');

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

/** True when at least half of a line's longer words are capitalized. */
function isTitleCase(line: string): boolean {
  const longWords = line.match(/\p{L}{4,}/gu) ?? []; // SAFE: a line with no long word (an address, a phone number) has nothing in lower case to count
  return longWords.filter((word) => /^\p{Lu}/u.test(word)).length * 2 >= longWords.length;
}

const endsLikeSentence = (line: string): boolean => /[.,;:!?…—]["'”’)]*$/.test(line);

/** True for a short unpunctuated line in title case, or of four words or fewer. */
function isTitleLine(line: string): boolean {
  const words = wordCount(line);
  return words <= TITLE_LINE_WORDS && !endsLikeSentence(line) && (words <= 4 || isTitleCase(line));
}

/**
 * True for a contents entry: a page number, a section name, a bare heading, or
 * a title the text itself shows. A line that ends like a sentence must also be
 * in title case ("THE STORM.", not "The clock ticked.").
 */
function isContentsLine(line: string, titles: ReadonlySet<string>): boolean {
  if (!/\p{L}/u.test(line) || FRONT_LABEL_RE.test(line)) return true;
  const entry = withoutPageNumber(line);
  if (isDivisionHeading(entry)) return true;
  return (titles.has(titleKey(line)) || titles.has(titleKey(entry))) && (!endsLikeSentence(entry) || isTitleCase(entry));
}

/**
 * True when the text holds anything beyond a title page and a contents list.
 * Every line must be recognized for the text to count as front matter, so an
 * uncertain opening is kept.
 */
function hasProse(text: string, titles: ReadonlySet<string>): boolean {
  const unlisted = contentLines(text).filter((line) => !NOTICE_RE.test(line) && !isContentsLine(line, titles));
  const [title] = unlisted.filter(isTitleLine);
  const repeatsTitle = (line: string): boolean => title !== undefined && titleKey(line) === titleKey(title) && isTitleCase(line);
  return !unlisted.every((line) => isTitleLine(line) || repeatsTitle(line)) || wordCount(unlisted.join(' ')) > TITLE_PAGE_WORDS;
}

interface FoundDivision extends DetectedDivision {
  /** The division's own heading, without its parents'. */
  heading: string;
}

/**
 * Find the divisions that are really a contents list: entries with no prose of
 * their own, after which the first heading comes round again. An entry with
 * text must return later under the same heading, so no chapter is lost to it.
 * After three or more entries, prose under the last one is a preface that
 * follows the list. The range is [first, end); null when the first repeated
 * heading is a real chapter.
 */
function findContentsList(opening: string, divisions: FoundDivision[]): { first: number; end: number; preface: boolean } | null {
  const end = divisions.findIndex(({ title }, i) => divisions.slice(0, i).some((earlier) => earlier.title === title));
  if (end === -1) return null;
  const first = divisions.findIndex(({ title }) => title === divisions[end].title);
  const entries = divisions.slice(first, end);
  const text = divisions.slice(end);
  const bookTitle = contentLines(opening).filter((line) => !NOTICE_RE.test(line)).slice(0, 1).filter(isTitleLine);
  const titles = new Set([...bookTitle.map(titleKey), ...text.flatMap(openingTitleKeys)]);
  const returns = ({ title }: FoundDivision): boolean => text.some((division) => division.title === title);
  const isEntry = (division: FoundDivision): boolean =>
    division.body.length === 0 || (returns(division) && contentLines(division.body).every((line) => isContentsLine(line, titles)));

  const last = entries[entries.length - 1];
  if (!entries.slice(0, -1).every(isEntry)) return null;
  if (!isEntry(last)) return entries.length > 2 && returns(last) ? { first, end, preface: true } : null;
  // A single entry is a list only when it names chapters under it ("PART I.").
  if (entries.length === 1 && contentLines(last.body).length < 2) return null;
  return { first, end, preface: false };
}

/**
 * Split a manuscript into its top-level divisions on standalone heading lines.
 * Prose before the first heading becomes an "Opening" division; a title page or
 * contents list there is dropped. A repeated heading is a chapter of its own
 * unless it is an entry in a contents list. A file with no detectable headings
 * yields a single undivided division (title null).
 */
export function detectDivisions(text: string): DetectedDivision[] {
  const parents: Array<{ level: number; title: string }> = [];
  const before: string[] = [];
  const found: Array<{ title: string; heading: string; lines: string[] }> = [];
  for (const line of text.split(/\r?\n/)) {
    if (isDivisionHeading(line)) {
      const level = divisionLevel(line);
      while (parents.length > 0 && parents[parents.length - 1].level >= level) parents.pop();
      parents.push({ level, title: normalizeHeading(line) });
      found.push({ title: parents.map((parent) => parent.title).join(' — '), heading: normalizeHeading(line), lines: [] });
    } else {
      (found.length > 0 ? found[found.length - 1].lines : before).push(line);
    }
  }

  if (found.length === 0) {
    // No headings — the whole file is one undivided division (AI splits it all).
    return [{ title: null, body: text.trim() }];
  }

  const divisions: FoundDivision[] = found.map(({ title, heading, lines }) => ({ title, heading, body: lines.join('\n').trim() }));
  const opening = before.join('\n').trim();
  const contents = findContentsList(opening, divisions);
  const isListed = (i: number): boolean => contents !== null && i >= contents.first && i < contents.end;
  const titles = new Set(divisions.filter((_, i) => !isListed(i)).flatMap(openingTitleKeys));

  const kept: DetectedDivision[] = [];
  if (hasProse(opening, titles)) kept.push({ title: OPENING_TITLE, body: opening });
  divisions.forEach(({ title, body }, i) => {
    if (!isListed(i)) {
      if (body.length > 0) kept.push({ title, body });
    } else if (contents?.preface && i === contents.end - 1 && hasProse(body, titles)) {
      kept.push({ title: OPENING_TITLE, body });
    }
  });
  return kept;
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
