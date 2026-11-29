/*
 * Word manuscript blocks: the title page and the mark between scenes, written
 * as raw Office XML that Pandoc copies into the .docx unchanged.
 *
 * Scenes in a Word manuscript are marked the standard way: a centered `#`
 * between scenes, nothing at the start of a chapter. The scene's ID goes in
 * as Word hidden text, so the editor sees only the `#`. Editorialist reads the
 * hidden ID to match tracked changes back to their scene (it treats any short
 * paragraph holding a `scn_` ID as a scene marker), so an editor round keeps
 * working without file names in the document.
 */
import { t } from '../i18n';
import type { WordSceneDivider } from '../types/settings';
import type { TimelineChapterMarker } from './timelineChapters';

/** 6.5 inches in twips: the text width of the reference document's page. */
const RIGHT_TAB_POSITION = 9360;
/** Space above the title, in twips (3 inches), so it sits a third of the way down. */
const TITLE_SPACE_BEFORE = 4320;

function escapeXml(text: string): string {
    return text
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');
}

function textRun(text: string, hidden = false): string {
    const props = hidden ? '<w:rPr><w:vanish/></w:rPr>' : '';
    return `<w:r>${props}<w:t xml:space="preserve">${escapeXml(text)}</w:t></w:r>`;
}

function rawOpenXmlBlock(xml: string): string {
    return `\`\`\`{=openxml}\n${xml}\n\`\`\`\n\n`;
}

/**
 * The mark before a scene. `sceneBreak` is false for a scene that opens the
 * book or a chapter. Returns '' when there is neither a break nor an ID.
 */
export function buildWordSceneMarker(options: { sceneBreak: boolean; sceneId?: string }): string {
    const sceneId = options.sceneId?.trim();
    if (options.sceneBreak) {
        const idRun = sceneId ? textRun(` ${sceneId}`, true) : '';
        return rawOpenXmlBlock(`<w:p><w:pPr><w:pStyle w:val="SceneBreak"/></w:pPr>${textRun('#')}${idRun}</w:p>`);
    }
    if (!sceneId) return '';
    // Hiding the paragraph mark too collapses the line, so the chapter's first
    // paragraph sits where it would without the ID.
    return rawOpenXmlBlock(`<w:p><w:pPr><w:pStyle w:val="SceneBreak"/><w:rPr><w:vanish/></w:rPr></w:pPr>${textRun(sceneId, true)}</w:p>`);
}

/*
 * Scene headings. A book without chapters gets a heading on every scene
 * ("Scene 12"), so an editor can name the scene and Word's Navigation Pane
 * lists them all. A book with chapters keeps the `#` between scenes, unless
 * the author picks a heading in the export window.
 */

/**
 * Chapter titles that frame the story rather than divide it. A book whose only
 * chapters are these (a Prologue and an Epilogue) counts as having no chapters.
 * The word starts the title, alone or with more after it: "Epilogue",
 * "EPILOGUE.", "Prologue: 1888", "Epilogue - Home".
 */
const FRAMING_CHAPTER_TITLE = /^(?:prologue|epilogue|prelude|interlude|afterword)(?![\p{L}\p{N}])/iu;

export function isFramingChapterTitle(title: string): boolean {
    return FRAMING_CHAPTER_TITLE.test(title.trim());
}

/** True when any chapter marker is a real chapter, not only a Prologue or Epilogue. */
export function hasStoryChapters(chapterMarkersByScenePath: Record<string, readonly TimelineChapterMarker[]>): boolean {
    return Object.values(chapterMarkersByScenePath)
        .some(markers => markers.some(marker => marker.title.trim() && !isFramingChapterTitle(marker.title)));
}

/**
 * The chapter markers a Word export keeps. With chapters left out, only a
 * Prologue or Epilogue stays: it names part of the story, not a trial chapter.
 */
export function wordChapterMarkers(
    chapterMarkersByScenePath: Record<string, TimelineChapterMarker[]>,
    omitChapters: boolean
): Record<string, TimelineChapterMarker[]> {
    if (!omitChapters) return chapterMarkersByScenePath;
    const kept: Record<string, TimelineChapterMarker[]> = {};
    for (const [path, markers] of Object.entries(chapterMarkersByScenePath)) {
        const framing = markers.filter(marker => isFramingChapterTitle(marker.title));
        if (framing.length) kept[path] = framing;
    }
    return kept;
}

/** The author's saved choice, or the automatic one for this book. */
export function resolveWordSceneDivider(
    saved: WordSceneDivider | undefined,
    chapterMarkersByScenePath: Record<string, readonly TimelineChapterMarker[]>
): WordSceneDivider {
    if (saved) return saved;
    return hasStoryChapters(chapterMarkersByScenePath) ? 'scene-break' : 'scene-number';
}

/**
 * A scene's heading: the scene's ID first, as a hidden paragraph Editorialist
 * reads, then the visible heading. The ID stays out of the heading so Word's
 * Navigation Pane shows only the heading text. Level 1 for a book without
 * chapters, level 2 under chapters, one lower under part headings. A scene
 * heading never starts a new page; only chapter headings do.
 */
export function buildWordSceneHeading(options: { text: string; level: 1 | 2 | 3; sceneId?: string }): string {
    const idParagraph = buildWordSceneMarker({ sceneBreak: false, sceneId: options.sceneId });
    const pageBreak = options.level === 1 ? '<w:pageBreakBefore w:val="0"/>' : '';
    const heading = `<w:p><w:pPr><w:pStyle w:val="Heading${options.level}"/>${pageBreak}</w:pPr>${textRun(options.text)}</w:p>`;
    return idParagraph + rawOpenXmlBlock(heading);
}

/** Novel word counts round to the nearest 1,000; under 1,000 words, to the nearest 100. */
export function roundManuscriptWordCount(words: number): number {
    if (words <= 0) return 0;
    if (words < 1000) return Math.max(100, Math.round(words / 100) * 100);
    return Math.round(words / 1000) * 1000;
}

function formatThousands(value: number): string {
    return String(value).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
}

export interface WordTitlePageOptions {
    /** Lines for the top-left corner, in order. Blank lines are dropped. */
    contactLines: string[];
    wordCount: number;
    title?: string;
    subtitle?: string;
    author?: string;
    /** False when the next block already starts a new page (a chapter heading). */
    pageBreak: boolean;
}

/**
 * Standard manuscript title page: contact details top left, word count top
 * right, title and byline centered a third of the way down.
 */
export function buildWordTitlePage(options: WordTitlePageOptions): string {
    const single = '<w:spacing w:before="0" w:after="0" w:line="240" w:lineRule="auto"/><w:ind w:firstLine="0"/>';
    const contact = options.contactLines.map(line => line.trim()).filter(line => line.length > 0);
    const wordCountText = t('ui.wordTitlePage.wordCount', { count: formatThousands(roundManuscriptWordCount(options.wordCount)) });
    const paragraphs: string[] = [];

    const [firstLine, ...otherLines] = contact;
    paragraphs.push(`<w:p><w:pPr><w:tabs><w:tab w:val="right" w:pos="${RIGHT_TAB_POSITION}"/></w:tabs>${single}</w:pPr>${firstLine ? textRun(firstLine) : ''}<w:r><w:tab/></w:r>${textRun(wordCountText)}</w:p>`);
    for (const line of otherLines) {
        paragraphs.push(`<w:p><w:pPr>${single}</w:pPr>${textRun(line)}</w:p>`);
    }

    const title = options.title?.trim();
    const subtitle = options.subtitle?.trim();
    const author = options.author?.trim();
    // Paragraph properties follow the schema's order (indent before alignment,
    // section last); Word refuses to open a file that breaks it.
    const centered = '<w:ind w:firstLine="0"/><w:jc w:val="center"/>';
    // The title paragraph carries the space above it even when the book has no title.
    paragraphs.push(`<w:p><w:pPr><w:pStyle w:val="Title"/><w:spacing w:before="${TITLE_SPACE_BEFORE}"/></w:pPr>${title ? textRun(title) : ''}</w:p>`);
    if (subtitle) paragraphs.push(`<w:p><w:pPr>${centered}</w:pPr>${textRun(subtitle)}</w:p>`);
    // The title page is its own section. A section with no header reference
    // gets no header, so the page number starts on page 2, as manuscripts
    // expect. Page size and margins match the reference document's.
    // A chapter heading already starts a new page, so the section ends there
    // without a second break (which would leave a blank page).
    const sectionType = options.pageBreak ? 'nextPage' : 'continuous';
    const sectionEnd = `<w:sectPr><w:type w:val="${sectionType}"/><w:pgSz w:w="12240" w:h="15840"/><w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440" w:header="720" w:footer="720" w:gutter="0"/></w:sectPr>`;
    const byline = author ? textRun(t('ui.wordTitlePage.byline', { author })) : '';
    paragraphs.push(`<w:p><w:pPr>${centered}${sectionEnd}</w:pPr>${byline}</w:p>`);

    return rawOpenXmlBlock(paragraphs.join('\n'));
}
