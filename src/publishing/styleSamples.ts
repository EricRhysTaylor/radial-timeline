// Static sample pages generated with the bundled layouts, Pandoc and XeLaTeX.
// The Odyssey, translated by Samuel Butler (public domain). Never a vault proof.
import { Modal, setIcon, type App } from 'obsidian';
import { t } from '../i18n';
import type { DesignArchetype } from './designedStyle';
import type { ManuscriptSceneHeadingMode } from '../types';
import { setAccessibleLabel } from '../utils/domTooltip';
import { getEmbeddedAssetDataUri, type EmbeddedAssetKey } from '../utils/embeddedAssets';

const pages: Record<DesignArchetype, [EmbeddedAssetKey, EmbeddedAssetKey, EmbeddedAssetKey]> = {
    submission: ['samples/basic-1.webp', 'samples/basic-2.webp', 'samples/basic-3.webp'],
    'reading-draft': ['samples/standard-1.webp', 'samples/standard-2.webp', 'samples/standard-3.webp'],
    literary: ['samples/professional-1.webp', 'samples/professional-2.webp', 'samples/professional-3.webp'],
    structured: ['samples/signature-1.webp', 'samples/signature-2.webp', 'samples/signature-3.webp'],
};

export function starterSample(kind: DesignArchetype): string {
    return getEmbeddedAssetDataUri(pages[kind][0]);
}

export function sampleSpreads(kind: DesignArchetype, mode?: ManuscriptSceneHeadingMode) {
    const [first, second, third] = pages[kind];
    let opener = first;
    if (kind === 'literary') {
        if (mode === 'scene-number') opener = 'samples/number-1.webp';
        if (mode === 'title-only') opener = 'samples/title-1.webp';
    }
    const spreads = [
        { label: t('ui.publishPanel.opener'), images: [opener, second] },
        { label: t('ui.publishPanel.body'), images: [second, third] },
    ];
    if (kind === 'reading-draft') spreads.push({ label: t('ui.publishPanel.chapter'), images: ['samples/chapter-1.webp', first] });
    if (kind === 'structured') spreads.push({ label: t('ui.publishPanel.part'), images: ['samples/part-1.webp', 'samples/part-2.webp'] });
    return spreads;
}

export function renderSample(app: App, host: HTMLElement, kind: DesignArchetype, mode?: ManuscriptSceneHeadingMode): void {
    const spreads = sampleSpreads(kind, mode);
    let index = 0;
    const frame = host.createDiv({ cls: 'ert-pub-sample' });
    const open = frame.createEl('button', { cls: 'ert-pub-spread' });
    setAccessibleLabel(open, t('ui.publishPanel.zoom'));
    const controls = frame.createDiv({ cls: 'ert-pub-controls' });
    const prev = controls.createEl('button');
    const caption = controls.createSpan({ attr: { 'aria-live': 'polite' } });
    const next = controls.createEl('button');
    setIcon(prev, 'chevron-left');
    setIcon(next, 'chevron-right');
    setAccessibleLabel(prev, t('ui.publishPanel.previous'));
    setAccessibleLabel(next, t('ui.publishPanel.next'));
    const draw = (target: HTMLElement) => {
        target.empty();
        for (const src of spreads[index].images) target.createEl('img', { attr: { src: getEmbeddedAssetDataUri(src), alt: '' } });
        caption.setText(spreads[index].label);
    };
    const step = (delta: number) => {
        index = (index + delta + spreads.length) % spreads.length;
        draw(open);
    };
    prev.onclick = () => step(-1);
    next.onclick = () => step(1);
    open.onclick = () => {
        const zoom = new Modal(app);
        zoom.modalEl.addClass('ert-ui', 'ert-pub-zoom');
        zoom.setTitle(spreads[index].label);
        draw(zoom.contentEl.createDiv({ cls: 'ert-pub-spread' }));
        zoom.contentEl.createEl('p', { text: t('ui.publishPanel.sampleHint') });
        zoom.open();
    };
    draw(open);
}