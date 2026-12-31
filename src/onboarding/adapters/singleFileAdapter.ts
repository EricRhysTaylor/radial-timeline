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
  return /\.html?$/i.test(fileName) ? htmlToText(content) : withoutGutenbergLicense(content);
}

const START_MARKER_RE = /\*\*\*\s*START OF (?:THE|THIS) PROJECT GUTENBERG EBOOK[^*]*\*\*\*/i;
/** The END marker and the license under it, from its first sentence to its last. */
const GUTENBERG_LICENSE_RE =
  /\*\*\*\s*END OF (?:THE|THIS) PROJECT GUTENBERG EBOOK[^*]*\*\*\*\s*Updated editions will replace the previous one[\s\S]*?\bhear\s+about\s+new\s+eBooks\.?/gi;
/** A paragraph of catalog details in the header above the START marker. */
const GUTENBERG_DETAIL_RE =
  /^(?:(?:(?:alternate )?title|(?:dubious )?author|translator|editor|compiler|commentator|annotator|adapter|photographer|illustrator|contributor|release date|posting date|most recently updated|last updated|language|character set encoding|original publication|other information[^:\n]*|credits)\s*:|produced by\b|\[)/i;

/** True when the text is Project Gutenberg's own header and nothing else. */
function isGutenbergHeader(text: string): boolean {
  const [name, terms, ...details] = text.trim().split(/\r?\n(?:[ \t]*\r?\n)+/).map((paragraph) => paragraph.trim());
  return /^(?:the )?project gutenberg(?:'s|’s)? e-?book\b/i.test(name)
    && /^this ebook is for the use of anyone anywhere\b/i.test(terms ?? '') // SAFE: a header of one paragraph has no terms, so it is not Gutenberg's
    && details.every((paragraph) => GUTENBERG_DETAIL_RE.test(paragraph));
}

/**
 * Drop the header and license of a text or Markdown file from Project
 * Gutenberg. Only its own words go: a manuscript may quote a book with its
 * markers, so the text around a marker is not assumed to be a license.
 */
function withoutGutenbergLicense(text: string): string {
  const start = text.match(START_MARKER_RE);
  const book = start?.index !== undefined && isGutenbergHeader(text.slice(0, start.index))
    ? withoutCredit(text.slice(start.index + start[0].length))
    : text;
  return book.replace(GUTENBERG_LICENSE_RE, (license) => (START_MARKER_RE.test(license) || hasHeading(license) ? license : ''));
}

const hasHeading = (text: string): boolean => text.split(/\r?\n/).some(isDivisionHeading);

/**
 * Trim a Project Gutenberg web page to the actual work, when the markers are present.
 * A marker with chapters on its far side is not the edge of the book (an
 * excerpt in an appendix, two books in one file), so nothing is cut there.
 */
export function trimGutenbergBoilerplate(text: string): string {
  let out = text;
  const start = out.match(START_MARKER_RE);
  if (start && typeof start.index === 'number' && !hasHeading(out.slice(0, start.index))) {
    out = withoutCredit(out.slice(start.index + start[0].length));
  }
  const end = out.match(/\*\*\*\s*END OF (?:THE|THIS) PROJECT GUTENBERG EBOOK[^*]*\*\*\*/i);
  if (end && typeof end.index === 'number' && !hasHeading(out.slice(end.index + end[0].length))) out = out.slice(0, end.index);
  return out.trim();
}

/** Drop the volunteers' credit paragraph under the START marker; it belongs to the license. */
function withoutCredit(text: string): string {
  const lines = text.trimStart().split(/\r?\n/);
  if (!/^(?:produced|transcribed|e-?text prepared)\s+(?:by|from)\b/i.test(lines[0])) return text;
  const end = lines.findIndex((line) => line.trim() === '' || isDivisionHeading(line));
  return end === -1 ? text : lines.slice(end).join('\n');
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
/** Longest line that can be a title, a name, an address or a notice on a title page. */
const TITLE_LINE_WORDS = 12;
/** Most words of such lines a title page holds; more than this is unpunctuated prose or verse. */
const TITLE_PAGE_WORDS = 40;

/** How far into the text before the first heading a title page's details are looked for, in words. */
const TITLE_PAGE_REACH = 100;

/** Lines a title page carries that are not in title case: rights, credits, contact details, length. */
const TITLE_PAGE_NOTICE_RE =
  /^(?:copyright\s*)?(?:©|\(c\)|copyright)\s*\d{4}\b|^all rights reserved\.?$|^isbn\b[\s\d:x-]*$|^\S+@\S+\.\S+$|^(?:about |approx(?:imately|\.)? )?[\d,.]+ words$|^an? (?:novel|novella|memoir|story)$/i;
/** An email address, a web address or a phone number. */
const CONTACT_RE =
  /\S+@\S+\.\w+|(?:https?:\/\/|www\.)\S+|\b[\w-]+\.(?:com|net|org|co\.uk)\b|\+?\(?\d(?:[\s().-]{0,2}\d){9,}|\b\d{3}[-. ]\d{4}\b/gi;
/** The last line of a postal address: a town with its postal code. */
const POSTAL_RE =
  /\p{Lu}\p{L}*\.?\s+\d{5}(?:-\d{4})?$|^\d{5}\s+\p{Lu}[\p{L} -]+$|\b[A-Z]{1,2}\d[A-Z\d]?\s+\d[A-Z]{2}$|\b[A-Z]\d[A-Z]\s?\d[A-Z]\d$|\b(?:NSW|VIC|QLD|WA|SA|TAS|ACT|NT)\s+\d{4}$|^\d{4}\s?[A-Z]{2}\s+\p{Lu}/u;
const STREET_RE =
  /^(?:flat|apt\.?|apartment|unit|suite|p\.?\s?o\.? box)\s+\S*\d|^\d+[a-z]?,?\s.*\b(?:street|st|road|rd|lane|ln|avenue|ave|drive|dr|court|ct|way|boulevard|blvd|place|pl|terrace|close|square)[.,]*$|(?:straße|strasse|str\.)\s+\d+[a-z]?$/i;
const BYLINE_RE = /^(?:[Ww]ritten )?(?:by|By|BY)\s+\p{Lu}/u;
/** Project Gutenberg's own lines. */
const GUTENBERG_NOTICE_RE = /\b(?:distributed proofreading|pgdp\.net)\b|^\[illustration\b[^\]]*\]$/i;

/** Section names that stand alone in front matter ("Contents.", "Preface."). */
const FRONT_LABEL_RE = /^(?:(?:table of )?contents|(?:list of )?illustrations|preface|foreword|introduction|dedication)[.:]?$/i;

const wordCount = (text: string): number => text.split(/\s+/).filter(Boolean).length;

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

/**
 * True when a line is capitalized like a title: every longer word is. A script
 * without capitals never qualifies, so its text is kept.
 */
function isTitleCase(line: string): boolean {
  const words = line.replace(/^(?:by|(?:written|translated|illustrated|edited) by)\s/i, '').match(/\p{L}+/gu) ?? []; // SAFE: a line without letters has no word to judge and is not a title
  return words.length > 0 && words.every((word, i) => /^\p{Lu}/u.test(word) || (i > 0 && word.length < 4));
}

/** True when a line ends in a letter, a number or a bracket; anything else may close a sentence. */
const endsLikeTitle = (line: string): boolean => /[\p{L}\p{N})]$/u.test(line);

/** True for a line that only a title page would carry. */
function isTitlePageLine(line: string): boolean {
  if (GUTENBERG_NOTICE_RE.test(line)) return true;
  if (wordCount(line) > TITLE_LINE_WORDS) return false;
  return TITLE_PAGE_NOTICE_RE.test(line) || (endsLikeTitle(line) && isTitleCase(line));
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
  return (titles.has(titleKey(line)) || titles.has(titleKey(entry))) && (endsLikeTitle(entry) || isTitleCase(entry));
}

const PROPERTY_KEY_RE = /^[^\s#].*?:(?:\s|$)/;

/** Drop the note properties at the top of a Markdown file: a "---" block that `isProperties` recognizes. */
function withoutProperties(text: string, isProperties: (lines: string[]) => boolean): string {
  const lines = text.replace(/^\uFEFF/, '').split(/\r?\n/);
  if (lines[0].trim() !== '---') return text;
  const end = lines.findIndex((line, i) => i > 0 && line.trim() === '---');
  return end > 1 && isProperties(lines.slice(1, end)) ? lines.slice(end + 1).join('\n') : text;
}

/** True when a block opens with a key, below any comments. */
function opensWithKey(lines: string[]): boolean {
  const first = lines.find((line) => line.trim() !== '' && !line.startsWith('#'));
  return first !== undefined && PROPERTY_KEY_RE.test(first);
}

/** True when every line of a block is a key, a value under one, or a comment; a chapter between two "---" breaks is not. */
function isAllProperties(lines: string[]): boolean {
  return opensWithKey(lines) && lines.every((line, i) => {
    if (isDivisionHeading(line) && i > 0 && lines[i - 1].trim() === '') return false;
    return PROPERTY_KEY_RE.test(line) || /^(?:#|\s|-\s|-$|[\]}]|$)/.test(line);
  });
}

/** True for a line that is little more than an email address, a web address or a phone number. */
function isContactLine(line: string): boolean {
  const rest = line.replace(CONTACT_RE, ' ');
  return rest !== line && (rest.match(/[\p{L}\p{N}]+/gu) ?? []).length <= 3; // SAFE: no match means the line held nothing but the contact detail
}

/** True for a line that marks a title page: a contact detail, an address, a byline or a notice. */
function isTitlePageDetail(line: string, i: number): boolean {
  if (wordCount(line) > TITLE_LINE_WORDS) return false;
  return isContactLine(line) || POSTAL_RE.test(line) || TITLE_PAGE_NOTICE_RE.test(line)
    || (i > 0 && STREET_RE.test(line)) // a first line such as "221 Baker Street" sets a scene
    || (BYLINE_RE.test(line) && isTitlePageLine(line));
}

/**
 * Drop the title page above an opening, so an author's address never travels
 * with the prose. It ends at its last detail; a title under that stays.
 */
function withoutTitlePage(opening: string): string {
  const lines = opening.split(/\r?\n/);
  let words = 0;
  let seen = 0;
  let end = 0;
  for (let i = 0; i < lines.length && words < TITLE_PAGE_REACH; i += 1) {
    const line = lines[i].trim();
    if (line === '') continue;
    if (isTitlePageDetail(line, seen)) end = i + 1;
    seen += 1;
    words += wordCount(line);
  }
  return lines.slice(end).join('\n').trim();
}

/**
 * True when the text holds anything beyond a title page and a contents list.
 * Every line must be recognized for the text to count as front matter, so an
 * uncertain opening is kept.
 */
function hasProse(text: string, titles: ReadonlySet<string>): boolean {
  const unlisted = contentLines(text).filter((line) => !isContentsLine(line, titles));
  const title = unlisted.find(isTitlePageLine);
  const repeatsTitle = (line: string): boolean => title !== undefined && titleKey(line) === titleKey(title) && isTitleCase(line);
  const counted = unlisted.filter((line) => !GUTENBERG_NOTICE_RE.test(line));
  return !unlisted.every((line) => isTitlePageLine(line) || repeatsTitle(line)) || wordCount(counted.join(' ')) > TITLE_PAGE_WORDS;
}

/** Text reduced to its words, so line breaks and punctuation don't matter in a comparison. */
const sameWords = (text: string): string => `${text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim()} `;

interface FoundDivision extends DetectedDivision {
  /** The division's own heading, without its parents'. */
  heading: string;
  /** True for "CHAPTER I" and its like, false for a Markdown or Word heading. */
  numbered: boolean;
}

/**
 * Find the divisions that are really a contents list: entries with no prose of
 * their own, after which the first heading comes round again. An entry with
 * text must return later under the same heading, with that text at its start,
 * so no chapter is lost to it. Prose under the last numbered entry is a preface
 * when the list is certain: it is labelled "Contents", or it has three or more
 * entries that show titles or pages. The range is [first, end); null when the
 * first repeated heading is a real chapter.
 */
function findContentsList(opening: string, divisions: FoundDivision[]): { first: number; end: number; preface: boolean } | null {
  const end = divisions.findIndex(({ title }, i) => divisions.slice(0, i).some((earlier) => earlier.title === title));
  if (end === -1) return null;
  const first = divisions.findIndex(({ title }) => title === divisions[end].title);
  const entries = divisions.slice(first, end);
  const text = divisions.slice(end);
  const bookTitle = contentLines(opening).filter((line) => !GUTENBERG_NOTICE_RE.test(line)).slice(0, 1).filter(isTitlePageLine);
  const bookKeys = bookTitle.map(titleKey);
  const titles = new Set([...bookKeys, ...text.flatMap(openingTitleKeys)]);
  const written = ({ title }: FoundDivision): FoundDivision | undefined =>
    text.find((division) => division.title === title && division.body.length > 0);
  const isEntry = (division: FoundDivision): boolean => {
    if (division.body.length === 0) return true;
    const lines = contentLines(division.body);
    // "PART I." lists the chapters under it, so their titles are looked for in all of the text.
    if (division.numbered && /^(?:part|book)\b/i.test(division.heading) && lines.length > 1) {
      return text.some(({ title }) => title === division.title) && lines.every((line) => isContentsLine(line, titles));
    }
    const real = written(division);
    if (!real) return false;
    const own = new Set([...bookKeys, ...openingTitleKeys(real)]);
    if (lines.every((line) => isContentsLine(line, own))) return true;
    // A title that runs on or reads as a sentence, repeated where the chapter starts.
    return entries.length > 2 && sameWords(real.body).startsWith(sameWords(lines.map(withoutPageNumber).join(' ')));
  };

  const last = entries[entries.length - 1];
  const others = entries.slice(0, -1);
  if (!others.every(isEntry)) return null;
  if (!isEntry(last)) {
    const above = [opening, ...divisions.slice(0, end - 1).map(({ body }) => body)];
    const labelled = above.flatMap(contentLines).some((line) => /^(?:table of )?contents[.:]?$/i.test(line));
    const certain = labelled ? others.length > 0 : others.length > 1 && others.some(({ body }) => body.length > 0);
    return certain && last.numbered && written(last) ? { first, end, preface: true } : null;
  }
  // A single entry is a list only when it names chapters under it ("PART I.").
  if (entries.length === 1 && contentLines(last.body).length < 2) return null;
  return { first, end, preface: false };
}

/**
 * Split a manuscript into its top-level divisions on standalone heading lines.
 * Prose before the first heading becomes an "Opening" division; note properties,
 * a title page or a contents list there is dropped. A repeated heading is a chapter of its own
 * unless it is an entry in a contents list. A file with no detectable headings
 * yields a single undivided division (title null).
 */
export function detectDivisions(text: string): DetectedDivision[] {
  const parents: Array<{ level: number; title: string }> = [];
  const before: string[] = [];
  const found: Array<{ title: string; heading: string; numbered: boolean; lines: string[] }> = [];
  const manuscript = withoutProperties(text, isAllProperties);
  for (const line of manuscript.split(/\r?\n/)) {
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
    return [{ title: null, body: manuscript.trim() }];
  }

  const divisions: FoundDivision[] = found.map(({ title, heading, numbered, lines }) => ({ title, heading, numbered, body: lines.join('\n').trim() }));
  const front = withoutProperties(before.join('\n').trim(), opensWithKey).trim();
  const opening = withoutTitlePage(front);
  const contents = findContentsList(front, divisions);
  const isListed = (i: number): boolean => contents !== null && i >= contents.first && i < contents.end;
  const titles = new Set(divisions.filter((_, i) => !isListed(i)).flatMap(openingTitleKeys));

  const kept: DetectedDivision[] = [];
  if (hasProse(front, titles) && hasProse(opening, titles)) kept.push({ title: OPENING_TITLE, body: opening });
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
