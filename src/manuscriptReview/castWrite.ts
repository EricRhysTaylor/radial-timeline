import { isMap, isScalar, isSeq, parseDocument } from 'yaml';
import { applyFrontmatterEdits, frontmatterValues, readFrontmatterText } from '../utils/frontmatterText';
import { normalizeFrontmatterKeys } from '../utils/frontmatter';
import { readSceneId } from '../utils/sceneIds';
import { sha256Hex } from '../utils/sha256';
import { castField, revise } from './cast';
import type { Change, Mapping, Selection } from './duration';

/** Keep every other property, list comment, untouched item and the scene body byte-for-byte. */
export function planCast(content: string, choice: Selection, mapping: Mapping): Change | null {
    if (!choice.cast?.length || sha256Hex(content) !== choice.before) return null;
    const text = readFrontmatterText(content);
    if (!text) return null;
    const fields = frontmatterValues(text);
    const fm = normalizeFrontmatterKeys(fields, mapping);
    if ((readSceneId(fm) ?? null) !== choice.id || String(fm.Class).toLowerCase() !== 'scene') return null;
    const place = choice.cast[0].place;
    if (choice.cast.some(e => e.place !== place)) return null;
    const cast = castField(fields, mapping, false, place ? 'Place' : 'Character');
    if (!cast) return null;
    const { key, entries } = cast;
    const next = revise(entries, choice.cast);
    if (!next) return null;
    const field = text.fields.find(f => f.key === key);
    const nl = text.newline;
    const raw = text.raw;
    let start = raw.length;
    let end = start;
    let replacement = JSON.stringify(key) + ': ' + JSON.stringify(next) + nl;
    if (field) {
        const doc = parseDocument(raw);
        if (!isMap(doc.contents) || field.anchored) return null;
        const node = doc.contents.get(key, true);
        if (!node || (!isScalar(node) && !isSeq(node)) || node.anchor || node.tag || !node.range) return null;
        start = field.valueStart;
        end = field.valueEnd;
        if (isSeq(node)) {
            const items = node.items;
            if (items.some(v => !isScalar(v) || v.anchor || v.tag || !v.range)) return null;
            const added = next.slice(entries.length).map(s => JSON.stringify(s));
            if (!node.flow && items.length) {
                const last = items[items.length - 1];
                if (!isScalar(last) || !last.range) return null;
                end = last.range[1];
            }
            replacement = raw.slice(start, end);
            if (added.length && node.flow) {
                const closing = replacement.lastIndexOf(']');
                if (closing < 0) return null;
                const before = replacement.slice(0, closing);
                replacement = before + (items.length && !before.trimEnd().endsWith(',') ? ', ' : '') +
                    added.join(', ') + replacement.slice(closing);
            } else if (added.length) {
                const indent = raw.slice(raw.lastIndexOf('\n', start - 1) + 1, start);
                if (indent.trim()) return null;
                // Include a last-item comment before appending another list item.
                const eol = raw.indexOf('\n', end);
                if (eol !== -1) {
                    const stop = raw[eol - 1] === '\r' ? eol - 1 : eol;
                    replacement += raw.slice(end, stop);
                    end = stop;
                }
                replacement += added.map(s => nl + indent + '- ' + s).join('');
            }
            for (let i = items.length - 1; i >= 0; --i) {
                const item = items[i];
                if (!isScalar(item) || !item.range || typeof item.value !== 'string') return null;
                if (item.value === next[i]) continue;
                replacement = replacement.slice(0, item.range[0] - start) + JSON.stringify(next[i]) +
                    replacement.slice(item.range[1] - start);
            }
        } else if (isScalar(node) && !/[\r\n]/.test(raw.slice(start, end))) {
            if (start === end) start = end = field.colonEnd;
            replacement = (start === field.colonEnd ? ' ' : '') + JSON.stringify(next);
        } else return null;
    }
    const result = applyFrontmatterEdits(text, [{ start, end, text: replacement }]);
    const updated = readFrontmatterText(result);
    if (!updated || JSON.stringify(frontmatterValues(updated)) !== JSON.stringify({ ...fields, [key]: next })) return null;
    return { ...choice, key, offset: text.open.length + start, original: raw.slice(start, end),
        absent: !field, replacement, after: sha256Hex(result) };
}
