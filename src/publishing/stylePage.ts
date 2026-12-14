import { getEffectiveHeaderField, type DesignedHeaderField, type DesignedStyleSpec } from './designedStyle';
import { t } from '../i18n';
import { setAccessibleLabel } from '../utils/domTooltip';

const fonts = {
    'sorts-mill-goudy': 'Sorts Mill Goudy', 'source-serif': 'Source Serif 4',
    'latin-modern': 'Latin Modern Roman', 'eb-garamond': 'EB Garamond',
    crimson: 'Crimson Text', 'system-serif': 'TeX Gyre Pagella', 'system-sans': 'Arial',
    'tex-gyre-heros': 'TeX Gyre Heros',
};

// Public domain sample, The Odyssey (Samuel Butler). No book notes are read.
const paragraphs = [
    'Tell me, O Muse, of that ingenious hero who travelled far and wide after he had sacked the famous town of Troy. Many cities did he visit, and many were the nations with whose manners and customs he was acquainted.',
    'Moreover he suffered much by sea while trying to save his own life and bring his men safely home. But do what he might he could not save his men, for they perished through their own sheer folly in eating the cattle of the Sun-god Hyperion.',
    'Now all who had escaped death in battle or by shipwreck had got safely home except Ulysses, and he, though he was longing to return to his wife and country, was detained by the goddess Calypso, who had got him into a large cave and wanted to marry him.',
    'But as years went by, there came a time when the gods settled that he should go back to Ithaca. Even then, however, when he was among his own people, his troubles were not yet over.',
];

function headerText(field: DesignedHeaderField | undefined): string {
    if (!field || field === 'empty') return '';
    if (typeof field === 'object') return 'literal' in field ? field.literal : field.join.map(headerText).join(' | ');
    return { page: '17', author: 'Homer', title: 'The Odyssey', 'scene-context': 'Ithaca', chapter: 'Book I' }[field];
}

/** Fast type sketch in points. LaTeX remains authoritative for pagination and fonts. */
export function renderStylePage(host: HTMLElement, spec: DesignedStyleSpec, category: string): void {
    const { paperSize, body, margins, scene, chapters, parts, epigraph } = spec;
    const [width, height] = typeof paperSize === 'object' ? [paperSize.widthIn, paperSize.heightIn]
        : paperSize === 'us-trade-6x9' ? [6, 9] : paperSize === 'a4' ? [8.27, 11.69] : [8.5, 11];
    const page = host.createEl('canvas', { cls: 'ert-style-page', attr: { role: 'img' } });
    setAccessibleLabel(page, t('ui.publishPanel.previewHint'));
    const scale = Math.min(3, 1600 / (72 * Math.max(width, height)));
    page.width = Math.round(width * 72 * scale);
    page.height = Math.round(height * 72 * scale);
    const ctx = page.getContext('2d');
    if (!ctx) return;
    ctx.scale(scale, scale);
    const left = margins.leftIn * 72;
    const right = (width - margins.rightIn) * 72;
    const span = right - left;
    const mid = (right + left) / 2;
    let y = margins.topIn * 72;
    const bottom = (height - margins.bottomIn) * 72;
    if (span <= 0 || y >= bottom) return;
    const family = body.font === 'custom' ? body.customFontName : fonts[body.font];
    const type = family ? `"${family.replace(/["\\]/g, '')}", Georgia, serif` : 'Georgia, serif';
    const size = body.sizePt;
    const leading = size * body.lineSpacing * 1.2;
    ctx.fillStyle = '#282521';
    ctx.textAlign = 'center';
    ctx.font = `${size * 0.85}px ${spec.runningHeader.font === 'sans' ? 'Arial' : type}`;
    const opener = category === 'scenes' && scene.suppressHeaderFooterOnOpener;
    if (!opener) {
        if (spec.folio.position === 'bottom-center') ctx.fillText('17', mid, (height * 72 + bottom) / 2);
        for (const key of ['oddLeft', 'oddCenter', 'oddRight'] as const) {
            ctx.textAlign = key === 'oddLeft' ? 'left' : key === 'oddCenter' ? 'center' : 'right';
            ctx.fillText(headerText(getEffectiveHeaderField(spec, key)), key === 'oddLeft' ? left : key === 'oddCenter' ? mid : right, y * 0.64, span * 0.65);
        }
    }
    ctx.textAlign = 'center';
    ctx.font = `${size * 1.55}px ${type}`;
    const space = bottom - y;
    if (category === 'parts' && parts.mode !== 'off') {
        y += space * 0.32;
        ctx.fillText('Part ' + ({ roman: 'I', arabic: '1', word: 'One' }[parts.mode]), mid, y, span);
        if (parts.title) ctx.fillText('Ithaca', mid, y += leading * 2, span);
        y += leading * 3;
    } else if (category === 'chapters' && chapters.mode !== 'off') {
        y += space * (chapters.spacing?.topFraction ?? 0.15); // SAFE: approximate opener spacing
        ctx.fillText(({ numbered: '1', titled: 'Ithaca', 'numbered-titled': '1   Ithaca' })[chapters.mode], mid, y, span);
        y += space * (chapters.spacing?.bottomFraction ?? 0.12); // SAFE: approximate opener spacing
    } else if (category === 'scenes') {
        y += space * (scene.openerSpacing?.topFraction ?? 0.2); // SAFE: default opener spacing
        const title = { 'scene-number': '1', 'scene-number-title': '1   Ithaca', 'title-only': 'Ithaca' }[scene.headingMode];
        ctx.fillText(scene.opener === 'inline-separator' ? scene.separatorGlyph ?? '' : scene.opener === 'roman-with-rule' ? '—  I  —' : title, mid, y, span); // SAFE: absent separator is blank
        y += space * (scene.openerSpacing?.bottomFraction ?? 0.2); // SAFE: default opener spacing
    }
    if ((category === 'epigraph' && epigraph.enabled) || (category === 'parts' && parts.mode !== 'off' && parts.epigraph)) {
        if (category === 'epigraph') y += space * 0.33;
        ctx.font = `${epigraph.italic ? 'italic ' : ''}${size}px ${type}`;
        ctx.fillText('Tell me, O Muse, of that ingenious hero', mid, y, span);
        ctx.fillText(epigraph.attributionStyle === 'plain' ? 'Homer' : '— HOMER', mid, y + leading * 2, span);
        if (category === 'epigraph') return;
        y += leading * 4;
    }
    if (category === 'parts' && parts.mode !== 'off' && parts.pageBreak) return;
    ctx.textAlign = 'left';
    ctx.font = `${size}px ${type}`;
    y += size;
    for (const paragraph of paragraphs) {
        let x = left + (paragraph === paragraphs[0] && body.firstLineIndentSuppressedAfterBreak ? 0 : (body.paragraphIndentEm ?? 0) * size); // SAFE: omitted indent means zero
        let line = '';
        for (const word of paragraph.split(' ')) {
            const joined = line ? `${line} ${word}` : word;
            if (line && ctx.measureText(joined).width > right - x) {
                if (y > bottom) return;
                ctx.fillText(line, x, y, right - x);
                x = left;
                y += leading;
                line = word;
            } else line = joined;
        }
        if (y > bottom) break;
        ctx.fillText(line, x, y, right - x);
        y += leading;
    }
}