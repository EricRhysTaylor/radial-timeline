import { destination, type StudioItem } from './reviewModel';

export type CheckedItem = { item: StudioItem; blocked?: 'missing' | 'repeated' | 'formatting' | 'changed' | 'unsupported'; formatted?: boolean };

// Keep offsets into the source instead of searching raw Markdown for rendered
// words. A selection crossing only part of a wrapper is unsafe to replace.
interface Span {
    start: number;
    end: number;
    innerStart: number;
    innerEnd: number;
    wikiTarget: boolean;
}

function project(raw: string) {
    const spans: Span[] = [];
    const hidden = new Set<number>();
    // Plain inline links, wiki links, emphasis and strong. Leave unfamiliar
    // markup alone. No approximate matches or substitutions in the scene.
    const tokens = /\[\[([^\]\n|]+)(?:\|([^\]\n]+))?\]\]|\[([^\]\n]+)\]\([^()\n]+\)|(\*{1,3}|_{1,3})(?=\S)([^\n*_]+?)(?<!\s)\4/g;
    for (const m of raw.matchAll(tokens)) {
        const start = m.index;
        const end = start + m[0].length;
        const inner = m[2] ?? m[1] ?? m[3] ?? m[5];
        const innerStart = start + (m[4]?.length ?? (m[1] ? m[2] ? m[1].length + 3 : 2 : 1));
        const innerEnd = innerStart + inner.length;
        spans.push({ start, end, innerStart, innerEnd, wikiTarget: !!m[1] && !m[2] });
        for (let i = start; i < innerStart; i++) hidden.add(i);
        for (let i = innerEnd; i < end; i++) hidden.add(i);
    }
    const offsets: number[] = [];
    let text = '';
    for (let i = 0; i < raw.length; i++) {
        if (hidden.has(i) || (raw[i] === '\r' && raw[i + 1] === '\n')) continue;
        offsets.push(i);
        text += raw[i];
    }
    return { spans, text, offsets };
}

export function checkSource(raw: string) {
    const { spans, text, offsets } = project(raw);
    return (item: StudioItem): CheckedItem => {
        if ([item.note, item.replacement, item.quote, ...item.tags].some(s => /`{3}|~{3}|^===/m.test(s))) {
            return { item, blocked: 'unsupported' };
        }
        if (!item.quote) return { item };
        const index = text.indexOf(item.quote);
        if (index < 0) return { item, blocked: /[[\]*_`<>]/.test(raw) ? 'formatting' : 'changed' };
        if (text.indexOf(item.quote, index + 1) >= 0) return { item, blocked: 'repeated' };
        let from = offsets[index], to = offsets[index + item.quote.length - 1] + 1;
        for (const s of spans) {
            if (s.innerEnd <= from || s.innerStart >= to) continue;
            if (from >= s.innerStart && to <= s.innerEnd) {
                // A cut would leave the empty Markdown wrapper in the note.
                if (s.wikiTarget && item.kind === 'edit') return { item, blocked: 'formatting' };
                if (item.kind !== 'cut' || from !== s.innerStart || to !== s.innerEnd) continue;
            }
            if (from > s.innerStart || to < s.innerEnd) return { item, blocked: 'formatting' };
            from = Math.min(from, s.start);
            to = Math.max(to, s.end);
        }
        const quote = raw.slice(from, to);
        if (!quote || raw.indexOf(quote) !== from || raw.indexOf(quote, from + 1) >= 0) return { item, blocked: 'repeated' };
        if (/`{3}|~{3}|^===/m.test(quote)) return { item, blocked: 'unsupported' };
        const formatted = quote !== item.quote && destination(item.kind) === 'batch';
        return { item: { ...item, quote }, formatted };
    };
}
