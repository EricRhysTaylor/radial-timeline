export interface PassageAnchor {
    excerpt: string;
    prefix: string;
    suffix: string;
}

export interface ManuscriptMarker {
    schemaVersion: 1;
    id: string;
    bookFolder: string;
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

export function locatePassage(body: string, anchor: PassageAnchor): [number, number] | null {
    const lineBreaks: number[] = [];
    const text = body.replace(/\r\n/g, (_newline: string, offset: number) => {
        lineBreaks.push(offset - lineBreaks.length);
        return '\n';
    });
    const excerpt = anchor.excerpt.replace(/\r\n/g, '\n');
    const prefix = anchor.prefix.replace(/\r\n/g, '\n');
    const suffix = anchor.suffix.replace(/\r\n/g, '\n');
    let found: [number, number] | null = null;
    let start = text.indexOf(excerpt);
    while (start !== -1) {
        const end = start + excerpt.length;
        if (text.slice(Math.max(0, start - prefix.length), start) === prefix && text.startsWith(suffix, end)) {
            if (found) return null;
            found = [start, end];
        }
        start = text.indexOf(excerpt, start + 1);
    }
    if (!found || !lineBreaks.length) return found;
    // Obsidian's match offsets address the original text, including carriage returns.
    const originalOffset = (offset: number) => offset + lineBreaks.filter(start => start < offset).length;
    return [originalOffset(found[0]), originalOffset(found[1])];
}

export function readMarker(raw: string, fileName: string): ManuscriptMarker {
    const value = JSON.parse(raw) as Partial<ManuscriptMarker> | null;
    const nonempty = (field: unknown): field is string => typeof field === 'string' && field.trim().length > 0;
    const date = (field: unknown) => typeof field === 'string' && Number.isFinite(Date.parse(field));
    if (!value || value.schemaVersion !== 1 || value.id !== markerFilePattern.exec(fileName)?.[1]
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
