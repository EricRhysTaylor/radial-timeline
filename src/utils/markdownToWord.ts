/*
 * Radial Timeline (tm) Plugin for Obsidian
 * Copyright (c) 2025 Eric Rhys Taylor
 * Licensed under a Source-Available, Non-Commercial License. See LICENSE file for details.
 */
/**
 * Scene prose as a Word document, made without Pandoc: an iPad can't run it.
 *
 * The bundled style file is the package. Its styles, page setup, page numbers
 * and comments part stay; only the body, the lists and the document details are
 * written here. So the copy looks like the one Pandoc makes on a computer.
 *
 * It reads what prose uses: paragraphs, headings, scene breaks, quotes, lists,
 * code, bold, italic, strikethrough and line breaks. An HTML formatting tag
 * goes and its words stay. Anything else (a table, a footnote, math, words in
 * angle brackets) stays in the document as the author typed it: no words are
 * ever dropped.
 */
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import { MARKDOWN_FENCE_OPEN_PATTERN, isClosingMarkdownFence } from './markdownFence';

type Mark = 'bold' | 'italic' | 'strike' | 'code';
/** A piece of text with its marks, or a line break inside a paragraph. */
export type WordRun = { text: string; marks: ReadonlySet<Mark> } | 'break';

const SCENE_BREAK = /^ {0,3}(?:(?:\*[ \t]*){3,}|(?:-[ \t]*){3,}|(?:_[ \t]*){3,})$/;
const HEADING = /^ {0,3}(#{1,6})[ \t]+(.*?)(?:[ \t]+#+)?[ \t]*$/;
const UNDERLINE = /^ {0,3}(=+|-+)[ \t]*$/;
const QUOTE = /^ {0,3}> ?/;
const LIST_ITEM = /^( {0,3})([-+*]|\d{1,9}[.)])([ \t]+)(?=\S)/;
const INDENTED = /^(?: {4}| {0,3}\t)/;
const PUNCTUATION = /[!-/:-@[-`{-~\p{P}\p{S}]/u;

const ENTITIES = new Map(Object.entries({
    amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: '\u00a0', ensp: '\u2002', emsp: '\u2003', thinsp: '\u2009',
    ndash: '–', mdash: '—', hellip: '…', lsquo: '‘', rsquo: '’', ldquo: '“', rdquo: '”', copy: '©', middot: '·',
}));

function entity(name: string): string | undefined {
    if (name[0] !== '#') return ENTITIES.get(name);
    const code = /^#x/i.test(name) ? parseInt(name.slice(2), 16) : parseInt(name.slice(1), 10);
    return code > 0 && code <= 0x10ffff && !(code >= 0xd800 && code <= 0xdfff) ? String.fromCodePoint(code) : undefined;
}

type Piece = { text: string; marks: Set<Mark>; lineBreak?: boolean };
type Delimiter = { piece: number; char: string; count: number; size: number; opens: boolean; closes: boolean };

/** `$x$` or `$$x$$`, by Pandoc's rule: no space inside the dollars, and no digit after them ("$5 or $6"). */
const MATH = /\$\$[^$]+\$\$|\$(?!\s)(?:\\[\s\S]|[^$\\])*(?:\\[\s\S]|[^\s$\\])\$(?!\d)/;
/** The tags prose is formatted with. Each attribute needs its value, so `<a whisper>` is words, not a tag. */
const TAG = new RegExp('</?(?:a|abbr|b|big|blockquote|br|center|cite|code|del|dfn|div|em|font|h[1-6]|hr|i|img|ins|kbd|li|mark|ol|p|pre|q|rp|rt|ruby|s|samp|small|span|strike|strong|sub|sup|table|tbody|td|tfoot|th|thead|tr|tt|u|ul|var|wbr)'
    + '(?:\\s+[A-Za-z_:][\\w:.-]*\\s*=\\s*(?:"[^"]*"|\'[^\']*\'|[^\\s"\'=<>`]+))*\\s*/?>');
/** What can start at a character that is not plain text, tried in this order. Tags and link schemes count in either case. */
const SPECIAL = new RegExp(/\\([!-/:-@[-`{-~])|(?:\\| {2,})\n|(`+)(?!`)([\s\S]*?[^`])\2(?!`)|&(#\d{1,7}|#[xX][\da-fA-F]{1,6}|[A-Za-z]\w{1,31});|<((?:https?|mailto):[^\s<>]+)>/.source
    + `|(${MATH.source})|${TAG.source}|` + /(\*+|_+|~~)|\n/.source, 'gi');

/** One paragraph's text as Word runs, by CommonMark's rules for emphasis. */
export function wordRuns(source: string): WordRun[] {
    const pieces: Piece[] = [];
    const delimiters: Delimiter[] = [];
    const add = (text: string, ...marks: Mark[]) => { if (text) pieces.push({ text, marks: new Set(marks) }); };
    let last = 0;
    for (const match of source.matchAll(SPECIAL)) {
        const [raw, escaped, , code, name, link, math, run] = match;
        add(source.slice(last, match.index));
        last = match.index + raw.length;
        if (escaped !== undefined) add(escaped);
        else if (code !== undefined) add(code.replace(/\n/g, ' ').replace(/^ (.*\S.*) $/, '$1'), 'code');
        else if (name !== undefined) add(entity(name) ?? raw); // SAFE: an unknown entity stays as typed
        else if (link !== undefined) add(link);
        else if (math !== undefined) add(math.replace(/\n/g, ' '));
        else if (run !== undefined) {
            const before = source.slice(0, match.index).at(-1) ?? ' '; // SAFE: the start of the text counts as a space
            const after = source.slice(last)[0] ?? ' '; // SAFE: so does its end
            const left = !/\s/.test(after) && (!PUNCTUATION.test(after) || /\s/.test(before) || PUNCTUATION.test(before));
            const right = !/\s/.test(before) && (!PUNCTUATION.test(before) || /\s/.test(after) || PUNCTUATION.test(after));
            const word = run[0] === '_';
            delimiters.push({
                piece: pieces.length, char: run[0], count: run.length, size: run.length,
                opens: left && (!word || !right || PUNCTUATION.test(before)),
                closes: right && (!word || !left || PUNCTUATION.test(after)),
            });
            add(run);
        } else if (raw === '\n') add(' ');
        else if (raw.endsWith('\n') || /^<br/i.test(raw)) pieces.push({ text: '', marks: new Set(), lineBreak: true });
        // A formatting tag goes, and the words it wraps stay.
    }
    add(source.slice(last));

    for (let c = 0; c < delimiters.length; c++) {
        const closer = delimiters[c];
        for (let o = c - 1; closer.closes && closer.count && o >= 0; o--) {
            const opener = delimiters[o];
            if (!opener.opens || !opener.count || opener.char !== closer.char) continue;
            const unequal = (opener.closes || closer.opens) && (opener.size + closer.size) % 3 === 0
                && (opener.size % 3 !== 0 || closer.size % 3 !== 0);
            if (unequal && closer.char !== '~') continue;
            const used = opener.count > 1 && closer.count > 1 ? 2 : 1;
            const mark: Mark = closer.char === '~' ? 'strike' : used === 2 ? 'bold' : 'italic';
            for (let i = opener.piece + 1; i < closer.piece; i++) pieces[i].marks.add(mark);
            // A run between the two can no longer pair with one outside them.
            for (let i = o + 1; i < c; i++) delimiters[i].opens = delimiters[i].closes = false;
            opener.count -= used;
            closer.count -= used;
            o++; // the same opener may have marks left for this closer
        }
    }
    for (const { piece, char, count } of delimiters) pieces[piece].text = char.repeat(count);

    const runs: WordRun[] = [];
    for (const { text, marks, lineBreak } of pieces) {
        const previous = runs[runs.length - 1];
        if (lineBreak) runs.push('break');
        else if (!text) continue;
        else if (previous && previous !== 'break' && previous.marks.size === marks.size && [...marks].every(m => previous.marks.has(m))) {
            previous.text += text;
        } else runs.push({ text, marks });
    }
    return runs;
}

/** Word refuses a file holding a control character, so each one goes; tabs and line ends stay. */
function xml(text: string): string {
    let out = '';
    for (const ch of text) {
        const code = ch.codePointAt(0)!; // SAFE: iterating a string yields whole characters
        if ((code < 0x20 && ch !== '\t' && ch !== '\n') || (code >= 0xd800 && code <= 0xdfff) || code === 0xfffe || code === 0xffff) continue;
        out += ch === '&' ? '&amp;' : ch === '<' ? '&lt;' : ch === '>' ? '&gt;' : ch;
    }
    return out;
}

const MARK_XML: [Mark, string][] = [
    ['code', '<w:rStyle w:val="VerbatimChar"/>'], ['bold', '<w:b/>'], ['italic', '<w:i/>'], ['strike', '<w:strike/>'],
];

function runXml(run: WordRun): string {
    if (run === 'break') return '<w:r><w:br/></w:r>';
    const marks = MARK_XML.filter(([mark]) => run.marks.has(mark)).map(([, tag]) => tag).join('');
    return `<w:r>${marks && `<w:rPr>${marks}</w:rPr>`}<w:t xml:space="preserve">${xml(run.text)}</w:t></w:r>`;
}

/** Where a block sits: inside a quote, or inside a list item at a depth. */
type Place = { quote: boolean; depth: number; number?: number };

class Body {
    out: string[] = [];
    /** Each ordered list's first number. A list's Word number is its place here plus 2; 1 is every bullet list. */
    starts: number[] = [];

    paragraph(runs: WordRun[], place: Place, style = place.quote ? 'BlockText' : 'BodyText') {
        const list = place.depth && place.number
            ? `<w:numPr><w:ilvl w:val="${Math.min(place.depth, 9) - 1}"/><w:numId w:val="${place.number}"/></w:numPr>`
            : place.depth ? `<w:ind w:left="${place.depth * 720}" w:firstLine="0"/>` : '';
        this.out.push(`<w:p><w:pPr><w:pStyle w:val="${style}"/>${list}</w:pPr>${runs.map(runXml).join('')}</w:p>`);
        place.number = undefined; // only an item's first paragraph has its bullet or number
    }

    blocks(lines: string[], place: Place) {
        let text: string[] = [];
        const flush = () => {
            if (!text.length) return;
            // A table's rows stay on their own lines.
            const row = text.every(line => line.trimStart().startsWith('|'));
            this.paragraph(wordRuns(text.map(line => line.trimStart()).join(row ? '  \n' : '\n').trimEnd()), place);
            text = [];
        };
        const verbatim = (code: string[]) => this.paragraph(code.flatMap((line, i): WordRun[] =>
            [...(i ? ['break' as const] : []), { text: line, marks: new Set<Mark>(['code']) }]), place);

        for (let i = 0; i < lines.length; i++) {
            const line = lines[i];
            const fence = MARKDOWN_FENCE_OPEN_PATTERN.exec(line);
            const underline = text.length ? UNDERLINE.exec(line) : null;
            const heading = HEADING.exec(line);
            const item = LIST_ITEM.exec(line);
            const end = fence ? lines.findIndex((l, at) => at > i && isClosingMarkdownFence(l, fence[1])) : -1;
            if (!line.trim()) flush();
            else if (end > i) {
                flush();
                verbatim(lines.slice(i + 1, end));
                i = end;
            } else if (underline) {
                const title = text.join('\n').trim();
                text = [];
                this.paragraph(wordRuns(title), place, underline[1][0] === '=' ? 'Heading1' : 'Heading2');
            } else if (SCENE_BREAK.test(line)) {
                flush();
                // The rule Pandoc draws, so both copies show a scene break alike.
                this.out.push('<w:p><w:r><w:pict><v:rect style="width:0;height:1.5pt" o:hralign="center" o:hrstd="t" o:hr="t"/></w:pict></w:r></w:p>'); // SAFE: inline style used for Word's own drawn line; this is file content, never page HTML
            } else if (heading) {
                flush();
                this.paragraph(wordRuns(heading[2]), place, `Heading${heading[1].length}`);
            } else if (QUOTE.test(line)) {
                flush();
                const from = i;
                while (i + 1 < lines.length && lines[i + 1].trim() && !SCENE_BREAK.test(lines[i + 1])) i++;
                this.blocks(lines.slice(from, i + 1).map(l => l.replace(QUOTE, '')), { ...place, quote: true, number: undefined });
            } else if (item && (!text.length || !/^\d/.test(item[2]))) {
                flush();
                i = this.list(lines, i, place) - 1;
            } else if (!text.length && INDENTED.test(line)) {
                const from = i;
                while (i + 1 < lines.length && INDENTED.test(lines[i + 1])) i++;
                verbatim(lines.slice(from, i + 1).map(l => l.replace(INDENTED, '')));
            } else text.push(line);
        }
        flush();
    }

    /** One whole list, from its first item; returns the line after it. */
    private list(lines: string[], at: number, place: Place): number {
        const kind = (mark: string) => /^\d/.test(mark) ? mark.at(-1) : mark;
        const first = LIST_ITEM.exec(lines[at])!; // SAFE: called on a line that matched
        const ordered = /^\d/.test(first[2]);
        const number = ordered ? this.starts.push(parseInt(first[2], 10)) + 1 : 1;
        while (at < lines.length) {
            const item = LIST_ITEM.exec(lines[at]);
            if (!item || kind(item[2]) !== kind(first[2]) || SCENE_BREAK.test(lines[at])) break;
            const width = item[0].length;
            const indent = new RegExp(`^(?: {1,${width}}|\\t)`);
            const inside = [lines[at++].slice(width)];
            while (at < lines.length) {
                const next = lines[at];
                const deeper = new RegExp(`^(?: {${width}}|\\t)`).test(next);
                if (!next.trim()) {
                    const after = lines.slice(at).find(l => l.trim());
                    if (!after || !new RegExp(`^(?: {${width}}|\\t)`).test(after)) break;
                } else if (!deeper && (!lines[at - 1].trim() || LIST_ITEM.test(next) || SCENE_BREAK.test(next) || HEADING.test(next))) break;
                inside.push(next.replace(indent, ''));
                at++;
            }
            this.blocks(inside, { ...place, depth: place.depth + 1, number });
            while (at < lines.length && !lines[at].trim() && LIST_ITEM.test(lines[at + 1] ?? '')) at++; // SAFE: past the last line there is no item
        }
        return at;
    }
}

const NUMBERING_NS = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"';

function numberingXml(starts: readonly number[]): string {
    const levels = (level: (i: number) => string) => Array.from({ length: 9 }, (_unused, i) =>
        `<w:lvl w:ilvl="${i}"><w:start w:val="1"/>${level(i)}<w:lvlJc w:val="left"/><w:pPr><w:ind w:left="${(i + 1) * 720}" w:hanging="360"/></w:pPr></w:lvl>`).join('');
    const restarts = (start: number) => Array.from({ length: 9 }, (_unused, i) =>
        `<w:lvlOverride w:ilvl="${i}"><w:startOverride w:val="${start}"/></w:lvlOverride>`).join('');
    return `<?xml version="1.0" encoding="UTF-8"?><w:numbering ${NUMBERING_NS}>`
        + `<w:abstractNum w:abstractNumId="1"><w:multiLevelType w:val="multilevel"/>${levels(() => '<w:numFmt w:val="bullet"/><w:lvlText w:val="•"/>')}</w:abstractNum>`
        + `<w:abstractNum w:abstractNumId="2"><w:multiLevelType w:val="multilevel"/>${levels(i => `<w:numFmt w:val="decimal"/><w:lvlText w:val="%${i + 1}."/>`)}</w:abstractNum>`
        + '<w:num w:numId="1"><w:abstractNumId w:val="1"/></w:num>'
        + starts.map((start, i) => `<w:num w:numId="${i + 2}"><w:abstractNumId w:val="2"/>${restarts(start)}</w:num>`).join('')
        + '</w:numbering>';
}

function detailsXml(now: string): string {
    return '<?xml version="1.0" encoding="UTF-8"?><cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties"'
        + ' xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">'
        + '<dc:title></dc:title><dc:creator></dc:creator>'
        + `<dcterms:created xsi:type="dcterms:W3CDTF">${now}</dcterms:created><dcterms:modified xsi:type="dcterms:W3CDTF">${now}</dcterms:modified></cp:coreProperties>`;
}

/** `markdown` as a Word file, styled by `styleFile` (the bundled reference document). */
export function markdownToWord(markdown: string, styleFile: Uint8Array): Uint8Array {
    const parts = unzipSync(styleFile);
    const sample = strFromU8(parts['word/document.xml']);
    const from = sample.indexOf('<w:body>') + '<w:body>'.length;
    const to = sample.lastIndexOf('<w:sectPr');
    if (from < '<w:body>'.length || to < from) throw new Error('The bundled Word style file is damaged.');
    const body = new Body();
    body.blocks(markdown.replace(/\r\n?/g, '\n').split('\n'), { quote: false, depth: 0 });
    parts['word/document.xml'] = strToU8(sample.slice(0, from) + body.out.join('') + sample.slice(to));
    parts['word/numbering.xml'] = strToU8(numberingXml(body.starts));
    parts['docProps/core.xml'] = strToU8(detailsXml(new Date().toISOString().replace(/\.\d+/, '')));
    return zipSync(parts);
}
