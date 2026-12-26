export interface PassageAnchor {
    excerpt: string;
    prefix: string;
    suffix: string;
}

export interface ManuscriptMarker {
    schemaVersion: 1;
    id: string;
    bookFolder: string;
    /** Absent on older records, which always used the book folder. */
    markerFolder?: string;
    sourceSceneId: string;
    linkedSceneId: string | null;
    note: string;
    anchor?: PassageAnchor;
    createdAt: string;
    updatedAt: string;
}

export const markerFilePattern = /^(mrk_[a-f0-9]{8}|mrk_[a-f0-9]{32})\.json$/;
const contextLength = 40;
const excerptLength = 200;

export function createMarkerId(): string {
    return 'mrk_' + crypto.randomUUID().replace(/-/g, '');
}

export function capturePassage(body: string, from: number, to: number): PassageAnchor | undefined {
    if (from < 0 || to <= from || to > body.length) return;
    const selection = body.slice(from, to);
    const start = from + selection.length - selection.trimStart().length;
    const excerpt = selection.trim().slice(0, excerptLength).trimEnd();
    if (!excerpt) return;
    const end = start + excerpt.length;
    return {
        excerpt,
        prefix: body.slice(Math.max(0, start - contextLength), start),
        suffix: body.slice(end, end + contextLength),
    };
}

// Compare formatting variants without losing the original editor offsets.
function passageText(text: string): string {
    return text.replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/\s+/g, ' ');
}

export function locatePassage(body: string, anchor: PassageAnchor): [number, number] | null {
    const excerpt = passageText(anchor.excerpt);
    if (!excerpt) return null;
    const prefix = passageText(anchor.prefix);
    const suffix = passageText(anchor.suffix);
    const text = passageText(body);
    let found: number | undefined;
    let exactMatch: number | undefined;
    let ambiguous = false;
    let unique: number | undefined;
    let count = 0;
    for (let start = text.indexOf(excerpt); start !== -1; start = text.indexOf(excerpt, start + 1)) {
        const end = start + excerpt.length;
        // A changed word can still contain the old spelling ("key" in "keyhole").
        const word = /[\p{L}\p{N}]/u;
        if (word.test(excerpt[0]) && !word.test(prefix.slice(-1)) && word.test(text.charAt(start - 1))) continue;
        if (word.test(excerpt.slice(-1)) && !word.test(suffix.charAt(0)) && word.test(text.charAt(end))) continue;
        count++;
        unique = start;
        // A substantial unchanged flank can disambiguate a repeated quotation.
        let left = 0, right = 0;
        while (left < prefix.length && text[start - 1 - left] === prefix[prefix.length - 1 - left]) left++;
        while (right < suffix.length && text[end + right] === suffix[right]) right++;
        const exact = left === prefix.length && right === suffix.length;
        if (exact) {
            if (exactMatch !== undefined) return null;
            exactMatch = start;
        } else if (left >= 12 || right >= 12 || left + right >= 16) {
            if (found !== undefined) ambiguous = true;
            found = start;
        }
    }
    if (exactMatch !== undefined) found = exactMatch;
    else if (ambiguous) return null;
    // A lone short phrase could be a different occurrence left behind after a cut.
    if (found === undefined && count === 1 && excerpt.replace(/\s/g, '').length >= 16) found = unique;
    if (found === undefined) return null;
    const end = found + excerpt.length;
    if (text.length === body.length) return [found, end];
    let startOffset = found, endOffset = end;
    for (const run of body.matchAll(/\s{2,}/g)) {
        if (run.index >= endOffset) break;
        const extra = run[0].length - 1;
        if (run.index < startOffset) startOffset += extra;
        endOffset += extra;
    }
    return [startOffset, endOffset];
}

export function readMarker(raw: string, fileName: string): ManuscriptMarker {
    const value = JSON.parse(raw) as Partial<ManuscriptMarker> | null;
    const nonempty = (field: unknown): field is string => typeof field === 'string' && field.trim().length > 0;
    const date = (field: unknown) => typeof field === 'string' && Number.isFinite(Date.parse(field));
    if (!value || value.schemaVersion !== 1 || value.id !== markerFilePattern.exec(fileName)?.[1]
        || (value.markerFolder !== undefined && !nonempty(value.markerFolder))
        || !nonempty(value.id) || !nonempty(value.bookFolder) || !nonempty(value.sourceSceneId)
        || (value.linkedSceneId !== null && (!nonempty(value.linkedSceneId) || value.linkedSceneId === value.sourceSceneId))
        || !nonempty(value.note) || /[\r\n]/.test(value.note)
        || !date(value.createdAt) || !date(value.updatedAt)) {
        throw new Error('Invalid marker data');
    }
    const anchor = value.anchor;
    if (anchor !== undefined && (!anchor || !nonempty(anchor.excerpt) || anchor.excerpt.length > excerptLength
        || typeof anchor.prefix !== 'string' || anchor.prefix.length > contextLength
        || typeof anchor.suffix !== 'string' || anchor.suffix.length > contextLength)) {
        throw new Error('Invalid passage anchor');
    }
    return value as ManuscriptMarker;
}

export function uniqueScene<T extends { id: string | undefined }>(scenes: readonly T[], id: string): T | undefined {
    const matches = scenes.filter(scene => scene.id === id);
    return matches.length === 1 ? matches[0] : undefined;
}

export function formatMarkerExport(
    heading: string, stamp: string, linkedLabel: string,
    rows: { marker: ManuscriptMarker; source: string; linked?: string }[],
): string {
    const escape = (value: string) => value.replace(/[!-/:-@[-`{-~]/g, '\\$&');
    const sections = rows.map(({ marker, source, linked }) => [
        '## ' + escape(source),
        marker.anchor?.excerpt.split(/\r?\n/).map(line => '> ' + escape(line)).join('\n'),
        escape(marker.note),
        linked ? escape(linkedLabel) + ' · ' + escape(linked) : undefined,
    ].filter(Boolean).join('\n\n'));
    return ['# ' + escape(heading), stamp, ...sections].join('\n\n') + '\n';
}
