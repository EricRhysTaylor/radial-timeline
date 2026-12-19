import { locate, passage, type Passage } from './reviewModel';

/** Project only rendered prose into one string. Keep boundaries between paragraphs
 * and a reversible map through inline emphasis and links. Never wrap Markdown nodes. */
export function proseMap(prose: HTMLElement) {
    const nodes: Array<{ node: Text; start: number }> = [];
    const doc = prose.ownerDocument;
    let text = '';
    for (const block of Array.from(prose.children)) {
        if (block.matches('.ert-studio__time-strip, .ert-review-pins')) continue;
        const walker = doc.createTreeWalker(block, 4);
        let child: Node | null;
        const start = text.length;
        while ((child = walker.nextNode())) {
            if (child.parentElement?.closest('button, .ert-time-reading-rail, .copy-code-button, .internal-embed')) continue;
            if (text && text.length === start) text += '\n\n';
            nodes.push({ node: child as Text, start: text.length }); // SAFE: SHOW_TEXT walker.
            text += child.textContent;
        }
    }
    function capture(range: Range): Passage | null {
        if (!prose.contains(range.startContainer) || !prose.contains(range.endContainer)) return null;
        let from = -1, to = -1;
        for (const part of nodes) {
            if (!range.intersectsNode(part.node)) continue;
            if (from < 0) from = part.start + (part.node === range.startContainer ? range.startOffset : 0);
            to = part.start + (part.node === range.endContainer ? range.endOffset : part.node.length);
        }
        return from < 0 ? null : passage(text, from, to);
    }
    function rangeFor(anchor: Passage): Range | null {
        const start = locate(text, anchor);
        if (start === null) return null;
        const end = start + anchor.quote.length;
        const a = nodes.find(p => p.start <= start && start < p.start + p.node.length);
        const b = nodes.find(p => p.start < end && end <= p.start + p.node.length);
        if (!a || !b) return null;
        const range = doc.createRange();
        range.setStart(a.node, start - a.start);
        range.setEnd(b.node, end - b.start);
        return range;
    }
    return { text, capture, rangeFor };
}
