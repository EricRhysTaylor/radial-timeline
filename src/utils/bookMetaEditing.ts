import { authoredKeyOf } from './frontmatter';
import { isMap, isScalar, Lexer, parseDocument } from 'yaml';
import { applyFrontmatterEdits, frontmatterValues, insertFieldEdits, isBlankFrontmatterValue, readFrontmatterText, yamlScalar, type TextEdit } from './frontmatterText';
import type { App, TFile } from 'obsidian';
import { t } from '../i18n';

export type EditableBookMetaFieldKey =
    | 'title'
    | 'subtitle'
    | 'author'
    | 'copyright-holder'
    | 'rights-year'
    | 'isbn'
    | 'publisher'
    | 'imprint'
    | 'edition'
    | 'title-page-note'
    | 'dedication'
    | 'epigraph-quote'
    | 'epigraph-attribution'
    | 'acknowledgments'
    | 'about-author'
    | 'author-note'
    | 'other-works';

interface EditableBookMetaFieldDefinition {
    path: [group: string, key: string];
    required: boolean;
    label: string;
}

const BOOK_META_FIELD_DEFINITIONS: Record<EditableBookMetaFieldKey, EditableBookMetaFieldDefinition> = {
    title: {
        path: ['Book', 'title'],
        required: true,
        get label() { return t('ui.bookMetaEditing.titleLabel'); },
    },
    subtitle: {
        path: ['Book', 'subtitle'],
        required: false,
        get label() { return t('ui.bookMetaEditing.subtitleLabel'); },
    },
    author: {
        path: ['Book', 'author'],
        required: true,
        get label() { return t('ui.bookMetaEditing.authorLabel'); },
    },
    'copyright-holder': {
        path: ['Rights', 'copyright_holder'],
        required: true,
        get label() { return t('ui.bookMetaEditing.copyrightHolderLabel'); },
    },
    'rights-year': {
        path: ['Rights', 'year'],
        required: true,
        get label() { return t('ui.bookMetaEditing.rightsYearLabel'); },
    },
    isbn: {
        path: ['Identifiers', 'isbn_paperback'],
        required: false,
        get label() { return t('ui.bookMetaEditing.isbnLabel'); },
    },
    publisher: {
        path: ['Publisher', 'name'],
        required: false,
        get label() { return t('ui.bookMetaEditing.publisherLabel'); },
    },
    imprint: {
        path: ['Publisher', 'imprint'],
        required: false,
        get label() { return t('ui.bookMetaEditing.imprintLabel'); },
    },
    edition: {
        path: ['Publisher', 'edition'],
        required: false,
        get label() { return t('ui.bookMetaEditing.editionLabel'); },
    },
    'title-page-note': {
        path: ['Frontmatter', 'title_page_note'],
        required: false,
        get label() { return t('ui.bookMetaEditing.titlePageNoteLabel'); },
    },
    dedication: {
        path: ['Frontmatter', 'dedication'],
        required: false,
        get label() { return t('ui.bookMetaEditing.dedicationLabel'); },
    },
    'epigraph-quote': {
        path: ['Frontmatter', 'epigraph_quote'],
        required: false,
        get label() { return t('ui.bookMetaEditing.epigraphQuoteLabel'); },
    },
    'epigraph-attribution': {
        path: ['Frontmatter', 'epigraph_attribution'],
        required: false,
        get label() { return t('ui.bookMetaEditing.epigraphAttributionLabel'); },
    },
    acknowledgments: {
        path: ['Backmatter', 'acknowledgments'],
        required: false,
        get label() { return t('ui.bookMetaEditing.acknowledgmentsLabel'); },
    },
    'about-author': {
        path: ['Backmatter', 'about_author'],
        required: false,
        get label() { return t('ui.bookMetaEditing.aboutAuthorLabel'); },
    },
    'author-note': {
        path: ['Backmatter', 'author_note'],
        required: false,
        get label() { return t('ui.bookMetaEditing.authorNoteLabel'); },
    },
    'other-works': {
        path: ['Backmatter', 'other_works'],
        required: false,
        get label() { return t('ui.bookMetaEditing.otherWorksLabel'); },
    },
};

export type BookMetaEditNormalizationResult =
    | { ok: true; normalizedValue: string | number | null }
    | { ok: false; normalizedValue: string | number | null; error: string };

function isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isBlankRecord(value: unknown): boolean {
    if (!isRecord(value)) return false;
    return Object.keys(value).every((key) => {
        const candidate = value[key];
        if (candidate === null || candidate === undefined) return true;
        if (typeof candidate === 'string') return candidate.trim().length === 0;
        return false;
    });
}

export function normalizeBookMetaEditValue(
    field: EditableBookMetaFieldKey,
    rawValue: string
): BookMetaEditNormalizationResult {
    const trimmed = rawValue.trim();
    const definition = BOOK_META_FIELD_DEFINITIONS[field];

    if (field === 'rights-year') {
        if (!trimmed) {
            return definition.required
                ? { ok: false, normalizedValue: null, error: t('ui.bookMetaEditing.fieldRequired', { field: definition.label }) }
                : { ok: true, normalizedValue: null };
        }
        if (!/^\d{4}$/.test(trimmed)) {
            return { ok: false, normalizedValue: null, error: t('ui.bookMetaEditing.enterFourDigitYear') };
        }
        return { ok: true, normalizedValue: Number(trimmed) };
    }

    if (!trimmed) {
        return definition.required
            ? { ok: false, normalizedValue: null, error: t('ui.bookMetaEditing.fieldRequired', { field: definition.label }) }
            : { ok: true, normalizedValue: null };
    }

    return { ok: true, normalizedValue: trimmed };
}

export function applyBookMetaFieldUpdate(
    frontmatter: Record<string, unknown>,
    field: EditableBookMetaFieldKey,
    normalizedValue: string | number | null
): void {
    const definition = BOOK_META_FIELD_DEFINITIONS[field];
    const [groupKey, fieldKey] = definition.path;
    const existingGroup = frontmatter[groupKey];
    const currentGroup = isRecord(existingGroup) ? existingGroup : {};

    if (normalizedValue === null) {
        delete currentGroup[fieldKey];
    } else {
        currentGroup[fieldKey] = normalizedValue;
    }

    if (isBlankRecord(currentGroup)) {
        delete frontmatter[groupKey];
    } else {
        frontmatter[groupKey] = currentGroup;
    }
}

export async function updateBookMetaField(
    app: App,
    file: TFile,
    field: EditableBookMetaFieldKey,
    rawValue: string
): Promise<BookMetaEditNormalizationResult> {
    const normalized = normalizeBookMetaEditValue(field, rawValue);
    if (!normalized.ok) return normalized;

    await app.fileManager.processFrontMatter(file, (frontmatter: Record<string, unknown>) => {
        applyBookMetaFieldUpdate(frontmatter, field, normalized.normalizedValue);
    });

    return normalized;
}

/** The note with this Title, and every other character as it was. Throws when the Title can't be changed that way. */
export function withBookTitle(content: string, title: string, mappings?: Record<string, string>): string {
    const text = readFrontmatterText(content);
    if (!text) throw new Error(t('ui.timetable.noteDropInvalidYaml'));
    let value = yamlScalar(title);
    const before = frontmatterValues(text);
    // The group as the note spells it: the one the Title is read from.
    const groupKey = authoredKeyOf(before, 'Book', mappings) ?? 'Book';
    const book = text.fields.find(field => field.key === groupKey);
    let edit: TextEdit;
    if (!book) {
        [edit] = insertFieldEdits(text, [{ key: 'Book', lines: `Book:\n  title: ${value}` }]);
    } else {
        const root = parseDocument(text.raw).contents;
        const group = isMap(root) ? root.get(groupKey, true) : undefined;
        // Between braces, a comma or a bracket in plain text would end the Title there.
        if (isMap(group) && group.flow && value === title && /[,[\]{}]/.test(title)) value = JSON.stringify(title);
        const pair = isMap(group) ? group.items.find(item => isScalar(item.key) && item.key.value === 'title') : undefined;
        if (isMap(group) && pair && isScalar(pair.key) && isScalar(pair.value) && pair.value.range && pair.key.range) {
            const [start] = pair.value.range;
            // A Title over several lines ends with a line break that stays.
            const end = start + text.raw.slice(start, pair.value.range[1]).trimEnd().length;
            const colon = text.raw.indexOf(':', pair.key.range[1]) + 1;
            // An empty title has no value to replace: it goes after the colon.
            edit = end > start ? { start, end, text: value } : { start: colon, end: colon, text: ` ${value}` };
        } else if (isMap(group) && !group.flow && !pair && group.range) {
            const start = text.raw.lastIndexOf('\n', group.range[0] - 1) + 1;
            edit = { start, end: start, text: `${text.raw.slice(start, group.range[0])}title: ${value}${text.newline}` };
        } else if (isBlankFrontmatterValue(book.value)) {
            edit = { start: book.colonEnd, end: book.colonEnd, text: `${text.newline}  title: ${value}` };
        } else {
            throw new Error(t('ui.timetable.timelineDropComplexProperty'));
        }
    }
    const next = applyFrontmatterEdits(text, [edit]);
    // Nothing but the Title may read differently, and no comment may go with it (`title: >- # like this`).
    const values = before[groupKey];
    const expected = { ...before, [groupKey]: { ...(isRecord(values) ? values : {}), title } };
    const after = readFrontmatterText(next);
    if (!after || !sameValues(frontmatterValues(after), expected) || !sameValues(commentsIn(after.raw), commentsIn(text.raw))) throw new Error(t('ui.timetable.timelineDropComplexProperty'));
    return next;
}

/** The author's comments, in order. */
function commentsIn(yaml: string): string[] {
    return [...new Lexer().lex(yaml)].filter(token => token.startsWith('#'));
}

function sameValues(a: unknown, b: unknown): boolean {
    if (isRecord(a) && isRecord(b)) {
        const keys = Object.keys(a);
        return keys.length === Object.keys(b).length && keys.every(key => key in b && sameValues(a[key], b[key]));
    }
    return JSON.stringify(a) === JSON.stringify(b);
}

/**
 * Change only the Title line of a Book Details note. `allowed` is asked with
 * the file's own properties as it is written, and a no leaves the note as it is.
 */
export async function replaceBookTitle(app: App, file: TFile, title: string, allowed: (frontmatter: Record<string, unknown>) => boolean, mappings?: Record<string, string>): Promise<void> {
    await app.vault.process(file, content => {
        const text = readFrontmatterText(content);
        // Thrown, so Obsidian writes nothing at all.
        if (!text || !allowed(frontmatterValues(text))) throw new Error(t('ui.communityShareSection.bookTitleChanged'));
        return withBookTitle(content, title, mappings);
    });
}
