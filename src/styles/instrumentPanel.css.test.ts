import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import postcss from 'postcss';
import { describe, expect, it } from 'vitest';
import { bundleFiles, cascade, cascadeNode, modalChain } from '../../tests/helpers/cssCascade';

const settings = [
    cascadeNode('html'),
    cascadeNode('body', 'theme-light'),
    cascadeNode('div', 'ert-ui', 'ert-scope--settings', 'ert-settings-root'),
    cascadeNode('div', 'ert-settings-panel'),
];
const manuscript = modalChain('theme-light', ['ert-modal--manuscript-options'], []);

describe('Instrument Panel scope and page previews', () => {
    it('keeps shell classes on the same element as their scope', () => {
        const stale: string[] = [];
        for (const file of bundleFiles()) {
            const css = readFileSync(resolve(__dirname, file), 'utf8');
            postcss.parse(css).walkRules(rule => {
                for (const selector of rule.selectors) {
                    if (/\.ert-ui\.ert-scope--settings\s+\.ert-settings-root\b/.test(selector)
                        || /\.ert-ui\s+\.ert-[\w-]+\.modal\b/.test(selector)
                        || /\.ert-ui\s+\.ert-(?:scope--modal|modal-shell)\b/.test(selector)
                        || /\.ert-scope--modal\s+\.ert-modal--template-pack\b/.test(selector)) {
                        stale.push(file + ' ' + selector);
                    }
                }
            });
        }
        expect(stale).toEqual([]);
    });

    it('rejects direct custom property self-references', () => {
        const cycles: string[] = [];
        for (const file of bundleFiles()) {
            const css = readFileSync(resolve(__dirname, file), 'utf8');
            postcss.parse(css).walkDecls(/^--/, decl => {
                for (const [, name] of decl.value.matchAll(/var\(\s*(--[\w-]+)/g)) {
                    if (name === decl.prop) cycles.push(file + ' ' + name);
                }
            });
        }
        expect(cycles).toEqual([]);
    });

    it('sizes release details and palette cards independently of the default panel', () => {
        const root = modalChain('theme-dark', [], []);
        const radius = (tag: string, ...classes: string[]) =>
            cascade([...root, cascadeNode(tag, 'ert-panel', ...classes)], ['border-radius']).won['border-radius'];
        expect(radius('div')).toBe('var(--ert-panel-radius)');
        expect(radius('details', 'ert-panel--glass', 'ert-release-notes-details')).toBe('var(--ert-panel-radius-lg)');
        expect(radius('div', 'ert-apr-palette-card')).toBe('calc(var(--ert-panel-radius) - var(--ert-gap-xs))');
    });

    it('keeps release notes typography shared and panel geometry scoped', () => {
        const details = cascadeNode('details', 'ert-release-notes-details');
        for (const root of [settings, manuscript]) {
            const row = [...root, details, cascadeNode('summary')];
            expect(cascade(row, ['display', 'align-items', 'gap']).won).toMatchObject({
                display: 'flex', 'align-items': 'center', gap: 'var(--ert-gap-sm)',
            });
            const date = [...row, cascadeNode('span', 'ert-release-notes-details-summary-date')];
            expect(cascade(date, ['color', 'font-size']).won).toMatchObject({
                color: 'var(--text-muted)', 'font-size': '0.9em',
            });
        }
        expect(cascade([...settings, details], ['border-radius']).won['border-radius']).toBe('12px');
    });

    it('keeps scene Pulse errors solid while other processors retain their gradients', () => {
        const scene = [...manuscript, cascadeNode('div', 'ert-scene-analysis-modal')];
        const paint = (root: typeof settings, ...flags: string[]) =>
            cascade([...root, cascadeNode('div', 'ert-pulse-progress-bar', ...flags)], ['background']).won.background;
        expect(paint(scene)).toBe('var(--interactive-accent)');
        expect(paint(scene, 'ert-progress-complete')).toBe('var(--rt-grade-a-color)');
        expect(paint(scene, 'ert-progress-error')).toBe('var(--rt-grade-c-color)');
        expect(paint(manuscript)).toContain('linear-gradient');
        expect(paint(manuscript, 'ert-progress-complete')).toContain('linear-gradient');
    });

    it('keeps processing status colors and summary stripes distinct', () => {
        const scene = modalChain('theme-dark', ['ert-modal--scene-analysis-processing'], ['ert-scene-analysis-modal']);
        for (const [state, tone] of [['warning', 'warning'], ['error', 'critical']]) {
            const status = [...scene, cascadeNode('div', 'ert-pulse-run-line'),
                cascadeNode('div', 'ert-pulse-status-text', `ert-${state}-text`)];
            expect(cascade(status, ['color']).won.color).toBe(`var(--ert-alert-${tone}-color)`);
            const item = [...scene, cascadeNode('div', 'ert-glass-card', 'ert-pulse-summary'),
                cascadeNode('div', 'ert-pulse-summary-list'),
                cascadeNode('div', 'ert-pulse-summary-item', `ert-pulse-summary-item-${state}`)];
            expect(cascade(item, ['border-left-color', 'background']).won).toEqual({
                'border-left-color': `var(--ert-alert-${tone}-color)`, background: `var(--ert-alert-${tone}-bg)`,
            });
        }
    });

    it('keeps Gossamer stats flexible and the processing bar flat', () => {
        const card = modalChain('theme-light', ['ert-modal--gossamer-processing'], ['ert-gossamer-processing-modal'],
            ['ert-pulse-progress-body'], ['ert-glass-card', 'ert-pulse-progress-card']);
        const stats = [...card, cascadeNode('div', 'ert-gossamer-proc-stats')];
        expect(cascade(stats, ['flex-wrap', 'gap']).won).toEqual({ 'flex-wrap': 'wrap', gap: 'var(--ert-gap-3xs)' });
        const bar = [...card, cascadeNode('div', 'ert-pulse-progress-bg'), cascadeNode('div', 'ert-pulse-progress-bar')];
        expect(cascade(bar, ['box-shadow', 'transition']).won).toEqual({
            'box-shadow': 'none', transition: 'width 0.12s linear',
        });
    });

    it('lets planetary date fields wrap and keeps the hour and minute together', () => {
        const inputs = modalChain('theme-light', ['ert-modal--planetary-time'], ['ert-planetary-modal'], ['ert-planetary-modal-inputs']);
        const earth = [...inputs, cascadeNode('div', 'setting-item', 'ert-planetary-earth-input-setting')];
        expect(cascade(earth, ['flex-wrap']).won['flex-wrap']).toBe('wrap');
        const controls = [...earth, cascadeNode('div', 'setting-item-control')];
        expect(cascade(controls, ['flex-wrap', 'max-width']).won).toEqual({ 'flex-wrap': 'wrap', 'max-width': '100%' });
        const date = [...inputs, cascadeNode('div', 'setting-item', 'ert-planetary-input-setting'),
            cascadeNode('div', 'setting-item-control'), cascadeNode('div', 'ert-planetary-field-row')];
        const time = [...inputs, cascadeNode('div', 'setting-item', 'ert-planetary-time-input-setting'),
            cascadeNode('div', 'setting-item-control', 'ert-planetary-field-row')];
        expect(cascade(date, ['flex-wrap']).won['flex-wrap']).toBe('wrap');
        expect(cascade(time, ['flex-wrap', 'grid-column', 'gap']).won).toEqual({
            'flex-wrap': 'nowrap', 'grid-column': '2', gap: 'var(--ert-gap-xs)',
        });
        const field = cascadeNode('div', 'ert-planetary-field');
        expect(cascade([...date, field], ['max-width']).won['max-width']).toBeUndefined();
        expect(cascade([...time, field], ['max-width']).won['max-width']).toBe('var(--ert-planetary-field-width)');
    });

    it('keeps the two hover limits separate and leaves pinned text and notices unclipped', () => {
        const hover = [cascadeNode('div', 'ert-scene-details'), cascadeNode('div', 'ert-reference-body'), cascadeNode('div', 'ert-preview-section')];
        const synopsis = { ...cascadeNode('div', 'ert-reference-line'), attributes: { 'data-field': 'synopsis' } };
        const note = cascadeNode('div', 'ert-reference-note', 'ert-reference-pulse');
        const prop = [cascadeNode('div', 'ert-reference-prop'), cascadeNode('span')];
        const limit = (nodes: typeof hover) => cascade(nodes, ['-webkit-line-clamp']).won['-webkit-line-clamp'];
        expect(limit([...hover, synopsis])).toBe('5');
        expect(limit([...hover, note])).toBe('2');
        expect(limit([...hover, ...prop])).toBe('2');
        expect(limit([...hover, cascadeNode('div', 'ert-reference-notice'), cascadeNode('span', 'ert-reference-notice-copy')])).toBeUndefined();
        const pinned = [cascadeNode('div', 'ert-scene-details', 'is-pinned'), cascadeNode('div', 'ert-reference-body')];
        for (const row of [[synopsis], [note], prop]) expect(limit([...pinned, ...row])).toBeUndefined();
    });

    it('keeps the Pulse title wrappable and the shared page symbols centered in both contexts', () => {
        const pulse = [cascadeNode('div', 'ert-scene-details', 'is-pinned'), cascadeNode('div', 'ert-reference-pulse')];
        const title = [...pulse, cascadeNode('div', 'ert-pulse-title')];
        expect(cascade(title, ['display', 'gap', 'flex-wrap']).won).toEqual({
            display: 'flex', gap: 'var(--ert-gap-xs)', 'flex-wrap': 'wrap',
        });
        const chip = modalChain('theme-dark', ['ert-modal--scene-analysis-processing'], ['ert-scene-analysis-modal'], ['ert-pulse-ruler-note'], ['ert-pulse-ruler-chip']);
        for (const row of [[...pulse, cascadeNode('summary', 'ert-pulse-row')], chip]) {
            const pages = [...row, cascadeNode('span', 'ert-pulse-pages')];
            expect(cascade(pages, ['display', 'align-items', 'justify-content']).won).toEqual({
                display: 'flex', 'align-items': 'center', 'justify-content': 'center',
            });
            expect(cascade([...pages, cascadeNode('span', 'is-active')], ['opacity']).won.opacity).toBe('1');
        }
    });

    it('draws the page symbol’s folded corner with a smooth edge', () => {
        // One hard stop (86%, 86%) is drawn as steps; 9.2.0 cut the corner with a smooth edge.
        const page = [cascadeNode('div', 'ert-reference-pulse'), cascadeNode('span', 'ert-pulse-pages'), cascadeNode('span')];
        expect(cascade(page, ['background']).won.background)
            .toBe('linear-gradient(45deg, var(--ert-pulse-ink) calc(86% - 0.35px), transparent calc(86% + 0.35px))');
    });

    it('keeps expanded findings muted and quote actions separate from their text', () => {
        const pulse = [cascadeNode('div', 'ert-scene-details', 'is-pinned'), cascadeNode('div', 'ert-reference-note', 'ert-reference-pulse')];
        const finding = [...pulse, cascadeNode('details'), cascadeNode('div', 'ert-pulse-row', 'ert-pulse-finding')];
        expect(cascade(finding, ['display', 'color']).won).toEqual({ display: 'grid', color: 'var(--text-muted)' });
        const quotes = [...finding, cascadeNode('span', 'ert-pulse-copy'), cascadeNode('span', 'ert-pulse-passages')];
        expect(cascade(quotes, ['display', 'gap', 'float']).won).toEqual({
            display: 'inline-flex', gap: 'var(--ert-gap-2xs)', float: 'inline-end',
        });
        const current = { ...cascadeNode('button', 'ert-pulse-passage'), attributes: { 'aria-current': 'location' } };
        expect(cascade([...quotes, current], ['color', '--icon-size']).won).toEqual({
            color: 'var(--text-accent)', '--icon-size': 'var(--ert-control-font-size)',
        });
    });

    it('shares the pin keycap weight and clips only the hidden hint parts', () => {
        const hint = [cascadeNode('div', 'ert-scene-details'), cascadeNode('div', 'ert-reference-hint')];
        expect(cascade(hint, ['white-space', 'color']).won).toEqual({ 'white-space': 'nowrap', color: 'var(--text-muted)' });
        const key = [...hint, cascadeNode('kbd', 'ert-welcome-keycap')];
        expect(cascade(key, ['font-weight', 'font-size']).won).toEqual({ 'font-weight': 'var(--font-semibold)', 'font-size': '1em' });
        expect(cascade([...hint, cascadeNode('span', 'ert-preview-clipped')], ['visibility']).won.visibility).toBe('hidden');
    });

    it('keeps reference warnings and passage actions legible outside the modal shell', () => {
        const body = [cascadeNode('div', 'ert-scene-details', 'is-pinned'), cascadeNode('div', 'ert-reference-body')];
        const warning = [...body, cascadeNode('div', 'ert-reference-notices'), cascadeNode('div', 'ert-reference-notice', 'is-fix')];
        const icon = [...warning, cascadeNode('span', 'ert-reference-notice-icon')];
        expect(cascade(icon, ['color', 'flex']).won).toEqual({ color: 'var(--text-warning)', flex: 'none' });
        expect(cascade([...icon, cascadeNode('svg')], ['color']).won.color).toBe('currentColor');
        const action = [...body, cascadeNode('div', 'ert-reference-passage'), cascadeNode('div'), cascadeNode('button', 'clickable-icon')];
        expect(cascade(action, ['color', 'font-size']).won).toEqual({
            color: 'var(--text-accent)', 'font-size': 'var(--ert-control-font-size)',
        });
    });

    it('uses the zoned header, stack and list reset for Pulse passage previews', () => {
        const root = modalChain('theme-dark', ['ert-modal--pulse-passages'], ['ert-modal-container--zoned']);
        const header = [...root, cascadeNode('div', 'ert-modal-header')];
        expect(cascade(header, ['display', 'gap']).won).toEqual({ display: 'flex', gap: 'var(--ert-gap-xs) var(--ert-gap-md)' });
        const body = [...root, cascadeNode('div', 'ert-modal-body', 'ert-stack', 'ert-passage-preview')];
        expect(cascade(body, ['gap']).won.gap).toBe('var(--ert-group-gap)');
        const disclosure = [...body, cascadeNode('p', 'ert-passage-disclosure')];
        expect(cascade(disclosure, ['margin', 'font-size', 'line-height']).won).toEqual({
            margin: '0', 'font-size': 'var(--ert-control-font-size)', 'line-height': '1.5',
        });
        const list = [...body, cascadeNode('ul', 'ert-passage-scenes')];
        expect(cascade(list, ['list-style', 'padding', 'margin']).won).toEqual({ 'list-style': 'none', padding: '0', margin: '0' });
    });

    it('lets Pulse rows wrap while the model picker shrinks beside its refresh button', () => {
        const root = modalChain('theme-light', ['ert-modal--pulse-passages'], ['ert-modal-container--zoned'], ['ert-modal-body', 'ert-stack', 'ert-passage-preview']);
        const row = [...root, cascadeNode('ul', 'ert-passage-scenes'), cascadeNode('li')];
        expect(cascade(row, ['display', 'flex-wrap', 'gap', 'overflow-wrap']).won).toEqual({
            display: 'flex', 'flex-wrap': 'wrap', gap: 'var(--ert-gap-sm)', 'overflow-wrap': 'anywhere',
        });
        const picker = [...row, cascadeNode('div', 'ert-passage-picker')];
        for (const control of [picker, [...picker, cascadeNode('select')]]) {
            expect(cascade(control, ['min-width', 'max-width']).won).toEqual({ 'min-width': '0', 'max-width': '100%' });
        }
        expect(cascade([...row, cascadeNode('select')], ['max-width']).won['max-width']).toBe('100%');
        expect(cascade([...picker, cascadeNode('button', 'ert-passage-check')], ['flex-shrink']).won['flex-shrink']).toBe('0');
    });

    it('uses the Instrument Panel stack, full-width input and sticky footer in the marker editor', () => {
        const root = modalChain('theme-dark', ['ert-modal-shell--sm'], ['ert-stack']);
        const form = [...root, cascadeNode('form', 'ert-marker-note-form', 'ert-stack')];
        expect(cascade(form, ['display', 'flex-direction', 'gap']).won).toEqual({
            display: 'flex', 'flex-direction': 'column', gap: 'var(--ert-group-gap)',
        });
        const input = [...form, cascadeNode('input', 'ert-input', 'ert-input--full')];
        expect(cascade(input, ['width']).won.width).toBe('100%');
        expect(cascade([...form, cascadeNode('div', 'ert-modal-actions')], ['position']).won.position).toBe('sticky');
    });

    it('keeps the standalone marker popover sized and its action row aligned with recovery', () => {
        const popover = cascadeNode('form', 'ert-marker-popover');
        expect(cascade([popover], ['position', 'border-left-color', 'box-shadow']).won).toEqual({
            position: 'fixed', 'border-left-color': 'var(--ert-panel-border)', 'box-shadow': 'var(--shadow-s)',
        });
        expect(cascade([popover, cascadeNode('input')], ['width', 'min-width']).won).toEqual({ width: '100%', 'min-width': '0' });
        for (const parent of [popover, cascadeNode('div', 'ert-marker-recovery')]) {
            const actions = [parent, cascadeNode('div', 'ert-marker-actions')];
            expect(cascade(actions, ['display', 'flex-wrap', 'gap']).won).toEqual({
                display: 'flex', 'flex-wrap': 'wrap', gap: 'var(--ert-gap-xs)',
            });
        }
    });

    it('keeps the marker title in the last column as the scene link grid narrows', () => {
        const route = cascadeNode('div', 'ert-marker-route');
        expect(cascade([route], ['container']).won.container).toBe('ert-marker-route / inline-size');
        const row = [route, cascadeNode('dl', 'ert-marker-endpoints'), cascadeNode('div', 'ert-marker-endpoint')];
        expect(cascade([...row, cascadeNode('dt')], ['grid-column']).won['grid-column']).toBe('span 2');
        expect(cascade([...row, cascadeNode('dd')], ['grid-column']).won['grid-column']).toBe('-2 / -1');
        const css = postcss.parse(readFileSync(resolve(__dirname, 'markers.css'), 'utf8'));
        const columns: Record<string, string> = {};
        css.walkRules(rule => {
            if (!rule.selectors.includes('.ert-marker-endpoints')) return;
            const key = rule.parent?.type === 'atrule' ? rule.parent.params : 'default';
            rule.walkDecls('grid-template-columns', decl => { columns[key] = decl.value; });
        });
        expect(columns).toEqual({
            default: 'var(--icon-s) minmax(0, 1fr)',
            'ert-marker-route (width > 15em)': 'var(--icon-s) max-content minmax(0, 1fr)',
        });
    });

    it('wraps sketch retries but keeps unavailable marker actions hidden', () => {
        const sidebar = cascadeNode('div', 'ert-marker-sidebar');
        const retry = cascadeNode('div', 'ert-marker-sketch-retry');
        expect(cascade([sidebar, retry], ['flex-wrap', 'align-items']).won).toEqual({ 'flex-wrap': 'wrap', 'align-items': 'baseline' });
        const hidden = { ...cascadeNode('button', 'ert-marker-text-action'), attributes: { hidden: '' } };
        const quick = cascadeNode('div', 'ert-marker-quick-actions');
        expect(cascade([sidebar, quick, hidden], ['display']).won.display).toBe('none');
    });

    it('keeps the Studio wheel interactive and limits marker pointers to dots and marked scenes', () => {
        const wheel = cascadeNode('svg', 'ert-studio-wheel-svg');
        const markers = cascadeNode('svg', 'ert-studio-wheel-svg', 'ert-marker-wheel-svg');
        const chapter = cascadeNode('path', 'ert-studio-chapter');
        const wedge = cascadeNode('path', 'ert-studio-wedge');
        for (const part of [chapter, wedge]) {
            expect(cascade([wheel, part], ['cursor']).won.cursor).toBe('pointer');
            expect(cascade([markers, part], ['cursor']).won.cursor).toBe('default');
        }
        const end = cascadeNode('path', 'ert-studio-wedge', 'has-marker', 'is-marker-end');
        expect(cascade([markers, end], ['cursor', 'fill']).won).toEqual({ cursor: 'pointer', fill: 'var(--ert-marker-selected-hue)' });
        const dot = cascadeNode('g', 'ert-marker-dot', 'ert-marker-wheel-dot');
        expect(cascade([markers, dot], ['cursor']).won.cursor).toBe('pointer');
    });

    it('keeps wheel numbers transparent to clicks and the selected linked dot dashed', () => {
        const selected = cascadeNode('g', 'ert-marker-dot', 'ert-marker-wheel-dot', 'is-selected', 'is-linked');
        for (const label of [[cascadeNode('text', 'ert-studio-wheel-center')], [selected, cascadeNode('text')]]) {
            expect(cascade(label, ['pointer-events', 'font-variant-numeric']).won).toEqual({
                'pointer-events': 'none', 'font-variant-numeric': 'tabular-nums',
            });
        }
        expect(cascade([selected, cascadeNode('circle')], ['stroke-width', 'stroke-dasharray']).won).toEqual({
            'stroke-width': '2', 'stroke-dasharray': '2.4 1.6',
        });
    });

    it('keeps a hovered Studio caption outlined without changing the scene chip dimensions', () => {
        const chip = cascadeNode('span', 'ert-studio__caption-num');
        const resting = cascadeNode('div', 'ert-studio__caption');
        const hover = cascadeNode('div', 'ert-studio__caption', 'is-target');
        expect(cascade([resting, chip], ['background']).won.background).toBe('var(--ert-studio-chip-color)');
        expect(cascade([hover, chip], ['background', 'color', 'min-width']).won).toEqual({
            background: 'transparent', color: 'var(--ert-studio-chip-color)', 'min-width': '1.8em',
        });
    });

    it('anchors floating details below the compact strip and wraps long facts, synopses and actions', () => {
        const studio = { ...cascadeNode('div', 'ert-studio'), attributes: { 'data-details-open': 'true' } };
        const details = [studio, cascadeNode('aside', 'ert-studio__details')];
        expect(cascade(details, ['grid-area']).won['grid-area']).toBe('main');
        const card = [...details, cascadeNode('div', 'ert-studio__card')];
        for (const part of [cascadeNode('dl', 'ert-studio__facts'), cascadeNode('p', 'ert-studio__synopsis')]) {
            expect(cascade([...card, part], ['overflow-wrap']).won['overflow-wrap']).toBe('anywhere');
        }
        for (const action of ['ert-studio__edit-time', 'ert-studio__open']) {
            expect(cascade([...card, cascadeNode('button', action)], ['display', 'gap', 'white-space']).won).toEqual({
                display: 'inline-flex', gap: 'var(--ert-gap-tight)', 'white-space': 'normal',
            });
        }
    });

    it('keeps Studio timing actions with their facts and the source action in the footer', () => {
        const card = cascadeNode('div', 'ert-studio__scene-details');
        const timing = cascadeNode('div', 'ert-studio__timing');
        const edit = cascadeNode('button', 'ert-studio__edit-time');
        const footer = cascadeNode('div', 'ert-studio__source-footer');
        expect(cascade([card, timing, edit], ['background', 'box-shadow']).won).toEqual({
            background: 'transparent', 'box-shadow': 'none',
        });
        expect(cascade([card, footer], ['position', 'margin-top']).won).toEqual({
            position: 'sticky', 'margin-top': 'auto',
        });
    });

    it('sizes the Studio wheel against its panel and leaves a scrollable contents list', () => {
        const panel = cascadeNode('div', 'ert-studio__nav-panel');
        const wheel = cascadeNode('div', 'ert-studio__wheel');
        const list = cascadeNode('div', 'ert-studio__contents');
        expect(cascade([panel], ['container']).won.container).toBe('studio-navigation / size');
        expect(cascade([panel, wheel], ['width']).won.width).toContain('cqh');
        expect(cascade([panel, list], ['overflow-y', 'min-height']).won).toEqual({
            'overflow-y': 'auto', 'min-height': '8em',
        });
    });

    it('distinguishes the current chapter from the scene marked as the reading location', () => {
        const studio = cascadeNode('div', 'ert-studio');
        const chapter = cascadeNode('button', 'ert-studio__contents-link', 'ert-studio__contents-link--chapter', 'is-current');
        const scene = { ...cascadeNode('button', 'ert-studio__contents-link', 'is-current'), attributes: { 'aria-current': 'location' } };
        expect(cascade([studio, chapter], ['color']).won.color).toBe('var(--rt-max-publish-stage-color)');
        expect(cascade([studio, scene], ['color']).won.color).toBe('var(--ert-studio-scene-color)');
        const folded = cascadeNode('li', 'ert-studio__toc-chapter', 'is-folded');
        const children = cascadeNode('ol', 'ert-studio__toc', 'ert-studio__toc--children');
        expect(cascade([studio, folded, children], ['display']).won.display).toBe('none');
    });

    it('wraps standalone Studio controls and keeps disabled arrows distinct from the details toggle', () => {
        const studio = cascadeNode('div', 'ert-studio');
        const controls = [studio, cascadeNode('div', 'ert-studio__head-row'), cascadeNode('div', 'ert-studio__controls')];
        expect(cascade(controls, ['display', 'flex-wrap', 'gap']).won).toEqual({
            display: 'flex', 'flex-wrap': 'wrap', gap: 'var(--ert-gap-sm)',
        });
        const disabled = { ...cascadeNode('button', 'clickable-icon', 'ert-studio__stepper-button'), attributes: { 'aria-disabled': 'true' } };
        expect(cascade([...controls, cascadeNode('div', 'ert-studio__stepper'), disabled], ['opacity']).won.opacity).toBe('var(--disabled-opacity)');
        const toggle = cascadeNode('button', 'clickable-icon', 'ert-studio__details-toggle');
        expect(cascade([...controls, toggle], ['display']).won.display).toBe('inline-flex');
    });

    it('wraps unbroken Studio note names without changing prose or the compact strip', () => {
        const studio = cascadeNode('div', 'ert-studio');
        for (const name of ['contents-name', 'toc-beat-name', 'title', 'chapter-title', 'scene-label', 'prose-missing', 'card-title']) {
            const node = cascadeNode('span', 'ert-studio__' + name);
            expect(cascade([studio, node], ['overflow-wrap']).won['overflow-wrap'], name).toBe('anywhere');
        }
        expect(cascade([studio, cascadeNode('div', 'ert-studio__prose')], ['overflow-wrap']).won['overflow-wrap']).toBeUndefined();
        expect(cascade([studio, cascadeNode('span', 'ert-studio__strip-title')], ['text-overflow']).won['text-overflow']).toBe('ellipsis');
    });

    it('reserves both the Studio header extension and the prose margin only above the strip breakpoint', () => {
        const css = postcss.parse(readFileSync(resolve(__dirname, 'writing-studio.css'), 'utf8'));
        const conditions: Record<string, string[]> = {};
        css.walkRules(rule => {
            if (!rule.selector.startsWith('.ert-studio.has-time-strip ')) return;
            const parent = rule.parent;
            (conditions[rule.selector] ??= []).push(parent?.type === 'atrule' ? parent.params : 'unconditional');
        });
        expect(conditions).toEqual({
            '.ert-studio.has-time-strip .ert-studio__main': ['ert-studio (width > 719px)'],
            '.ert-studio.has-time-strip .ert-studio__head::before': ['ert-studio (width > 719px)'],
        });
    });

    it('keeps clock labels beside the tick and hides the clock dates in Time only', () => {
        const rail = (mode: string) => cascadeNode('div', 'ert-time-reading-rail', 'ert-time-strip', 'ert-time-shows-' + mode);
        const key = cascadeNode('button', 'ert-time-marker');
        for (const mode of ['both', 'time', 'clock']) {
            const marker = [rail(mode), key];
            const hidden = (part: string) => cascade([...marker, cascadeNode('span', part)], ['display']).won.display === 'none';
            expect(hidden('ert-time-key')).toBe(mode === 'clock');
            expect(hidden('ert-time-clock')).toBe(mode === 'time');
            const tick = [...marker, cascadeNode('span', 'ert-time-key-tick')];
            expect(cascade(tick, ['grid-column']).won['grid-column']).toBe('2');
            for (const parent of [[rail(mode)], [rail(mode), cascadeNode('div', 'ert-time-end')]]) {
                for (const part of ['ert-time-day', 'ert-time-carry']) {
                    expect(cascade([...parent, cascadeNode('span', part)], ['display']).won.display === 'none').toBe(mode === 'time');
                }
            }
        }
    });

    it('keeps the start and end ticks wide when the reading position changes', () => {
        const rail = cascadeNode('div', 'ert-time-reading-rail', 'ert-time-strip');
        const tick = (...flags: string[]) => cascadeNode('span', 'ert-time-para-tick', 'is-current', ...flags);
        const paint = (chain: typeof settings) => cascade(chain, ['width', 'background']).won;
        expect(paint([rail, tick('is-dialogue')])).toEqual({ width: '14px', background: 'var(--ert-time-current)' });
        expect(paint([rail, tick('is-start', 'is-cap')])).toEqual({ width: '18px', background: 'var(--ert-time-current)' });
        expect(paint([rail, cascadeNode('div', 'ert-time-end'), tick('is-cap')])).toEqual({
            width: '18px', background: 'var(--ert-time-end-color)',
        });
    });

    it('stacks all narrow time forms and keeps cue actions separate from the modal footer', () => {
        const review = modalChain('theme-light', [], ['ert-manuscript-surface', 'ert-scene-time-modal'],
            ['ert-card-stack'], ['ert-glass-card', 'ert-sub-card', 'ert-stack', 'ert-time-cue']);
        const manual = modalChain('theme-light', ['ert-modal--scene-time-assign'], ['ert-manuscript-surface', 'ert-time-assign']);
        const popup = [cascadeNode('div', 'ert-ui', 'ert-time-popover')];
        for (const surface of [manual, review, popup]) {
            const form = [...surface, cascadeNode('div', 'ert-time-form')];
            expect(cascade(form, ['container-type']).won['container-type']).toBe('inline-size');
            for (const flags of surface === manual ? [[]] : [['is-entry-only'], ['is-choice-only']]) {
                const row = [...form, cascadeNode('div', 'ert-time-form__row', ...flags)];
                expect(cascade(row, ['grid-template-columns']).won['grid-template-columns']).toBe('minmax(0, 1fr)');
                if (!flags.includes('is-choice-only')) {
                    const label = [...row, cascadeNode('label', 'ert-time-form__label')];
                    expect(cascade(label, ['white-space']).won['white-space']).not.toBe('nowrap');
                }
            }
            if (surface !== manual) {
                const actions = [...form, cascadeNode('div', 'ert-time-form__actions')];
                expect(cascade(actions, ['flex-wrap', 'justify-content', 'border-top', 'margin-top']).won).toEqual({
                    'flex-wrap': 'wrap', 'justify-content': 'flex-end', 'margin-top': 'var(--ert-gap-sm)',
                });
            }
        }
    });

    it('preserves the manual quote fade and the popover cue stripe', () => {
        const manual = modalChain('theme-dark', ['ert-modal--scene-time-assign'], ['ert-manuscript-surface', 'ert-time-assign']);
        const quote = (...flags: string[]) => cascade([...manual, cascadeNode('blockquote', 'ert-time-assign__quote', ...flags)],
            ['mask-image', 'overflow-y']).won;
        expect(quote()).toEqual({ 'overflow-y': 'auto' });
        expect(quote('is-clipped')['mask-image']).toContain('linear-gradient');
        const popup = cascadeNode('div', 'ert-ui', 'ert-time-popover', 'ert-time-confirmed');
        expect(cascade([popup], ['border-left-color', 'background']).won).toEqual({
            'border-left-color': 'var(--ert-time-color)', background: 'var(--ert-panel-bg)',
        });
    });

    it('leaves room for the Synopsis label beside the checkbox and length input', () => {
        const row = modalChain('theme-dark', ['ert-modal--scene-analysis-processing'], ['ert-scene-analysis-modal'],
            ['ert-glass-card', 'ert-synopsis-controls'], ['ert-synopsis-control', 'ert-synopsis-control--row']);
        const pair = [...row, cascadeNode('div', 'ert-synopsis-control-right')];
        expect(cascade(pair, ['width', 'flex-shrink']).won).toEqual({ 'flex-shrink': '0' });
        const input = { ...cascadeNode('input', 'ert-synopsis-control-input'), attributes: { type: 'number' } };
        expect(cascade([...pair, input], ['width', 'border-radius', 'font-size']).won).toEqual({
            width: 'var(--ert-input-width-3digit)', 'border-radius': 'var(--ert-control-radius)', 'font-size': 'var(--ert-control-font-size)',
        });
    });

    it('keeps the threshold warning conditional and gives both apply messages the mode card inset', () => {
        const scene = modalChain('theme-light', ['ert-modal--scene-analysis-processing'], ['ert-scene-analysis-modal']);
        const warning = (...state: string[]) => cascade([...scene, cascadeNode('div', 'ert-synopsis-controls'),
            cascadeNode('div', 'ert-synopsis-threshold-warning', ...state)], ['display', 'background']).won;
        expect(warning().display).toBe('none');
        expect(warning('is-visible')).toEqual({ background: 'var(--ert-alert-warning-bg)' });
        for (const kind of ['ert-apply-card', 'ert-synopsis-apply-card']) {
            const message = [...scene, cascadeNode('div', 'ert-glass-card', kind), cascadeNode('div', 'ert-apply-message')];
            expect(cascade(message, ['padding']).won.padding).toBe('var(--ert-pad-sm) var(--ert-pad-md)');
        }
    });

    it('stacks narrow Scene Time fields and preserves the active calendar and popup suggestions', () => {
        const form = modalChain('theme-light', ['ert-scene-when'], [], ['ert-scene-when__form']);
        expect(cascade(form, ['container']).won.container).toBe('ert-scene-when / inline-size');
        const row = [...form, cascadeNode('div', 'ert-scene-when__row')];
        expect(cascade(row, ['grid-template-columns']).won['grid-template-columns']).toBe('minmax(0, 1fr)');
        const calendar = [...form, cascadeNode('div', 'ert-scene-when__calendar')];
        const selected = cascadeNode('button', 'ert-scene-when__calendar-option', 'is-active');
        expect(cascade([...calendar, selected], ['border-radius', 'background']).won).toEqual({
            'border-radius': 'var(--ert-control-radius)', background: 'var(--background-modifier-hover)',
        });
        const note = [cascadeNode('div', 'suggestion-container'), cascadeNode('div', 'ert-scene-when__suggestion-note')];
        expect(cascade(note, ['color', 'font-size']).won).toEqual({ color: 'var(--text-muted)', 'font-size': 'var(--font-ui-smaller)' });
    });

    it('distinguishes Earth and world pin names without changing away dots or clock figures', () => {
        const pin = (...flags: string[]) => [cascadeNode('svg', 'ert-scene-when__svg'),
            cascadeNode('g', 'ert-scene-when__pin', 'is-away', ...flags)];
        const name = cascadeNode('text', 'ert-scene-when__pin-name');
        expect(cascade([...pin(), name], ['fill']).won.fill).toBe('var(--color-orange)');
        expect(cascade([...pin('is-world'), name], ['fill']).won.fill).toBe('var(--text-normal)');
        const dot = cascadeNode('circle', 'ert-scene-when__pin-dot');
        expect(cascade([...pin('is-world'), dot], ['fill']).won.fill).toBe('var(--color-orange)');
        const clock = cascadeNode('text', 'ert-scene-when__pin-clock');
        expect(cascade([...pin(), clock], ['font-variant-numeric']).won['font-variant-numeric']).toBe('tabular-nums');
    });


    it('keeps grade buttons aligned with the small radius of the Pulse ruler tiles', () => {
        const tile = modalChain('theme-dark', ['ert-modal--scene-analysis-processing'], ['ert-scene-analysis-modal'],
            ['ert-pulse-ruler-track'], ['ert-pulse-ruler-item', 'ert-is-pressed']);
        const grade = { ...cascadeNode('button', 'ert-pulse-mark', 'ert-pulse-symbol'), attributes: { 'data-symbol': 'B' } };
        expect(cascade([...tile, grade], ['border-radius', 'grid-row', 'width']).won).toEqual({
            'border-radius': 'var(--radius-s)', 'grid-row': '2', width: '100%',
        });
    });

    it('keeps Gossamer score errors visible over the shared text input and flat controls', () => {
        const score = modalChain('theme-dark', ['ert-modal--gossamer-score'], ['ert-gossamer-score-modal'],
            ['ert-gossamer-score-container'], ['ert-gossamer-score-entry'], ['ert-gossamer-score-row']);
        const field = (...states: string[]) => ({ ...cascadeNode('input', 'ert-gossamer-score-input', ...states), attributes: { type: 'text' } });
        const props = ['border-left-color', 'box-shadow'];
        expect(cascade([...score, field()], props).won).toEqual({ 'border-left-color': 'var(--ert-control-border)', 'box-shadow': 'none' });
        expect(cascade([...score, field('ert-input-error')], props).won).toEqual({
            'border-left-color': 'var(--text-error)', 'box-shadow': '0 0 0 1px color-mix(in srgb, var(--text-error) 25%, transparent)',
        });
    });

    it('keeps narrow score history in two columns and moves the explanation below the input', () => {
        const list = modalChain('theme-light', ['ert-modal--gossamer-score'], ['ert-gossamer-score-modal'], ['ert-gossamer-score-container']);
        expect(cascade(list, ['container']).won.container).toBe('ert-scores / inline-size');
        // The cascade helper applies the compact container query.
        const entry = [...list, cascadeNode('div', 'ert-gossamer-score-entry')];
        const history = [...entry, cascadeNode('div', 'ert-gossamer-scores-history-row'), cascadeNode('div', 'ert-gossamer-existing-scores-container')];
        expect(cascade(history, ['grid-template-columns']).won['grid-template-columns']).toBe('repeat(2, minmax(0, 1fr))');
        const copy = [...entry, cascadeNode('div', 'ert-gossamer-score-row'), cascadeNode('div', 'ert-gossamer-justification-container')];
        expect(cascade(copy, ['grid-area']).won['grid-area']).toBe('2 / 1 / auto / -1');
    });

    it('matches calendar tags to their scene colors and hides incomplete link results', () => {
        const planet = modalChain('theme-light', ['ert-modal--planetary-time'], ['ert-planetary-modal']);
        for (const kind of ['earth', 'world']) {
            const lane = [...planet, cascadeNode('div', 'ert-planet-time__lane', 'is-' + kind)];
            for (const part of ['scene', 'tag']) {
                const target = [...lane, cascadeNode('div', 'ert-planet-time__' + part)];
                expect(cascade(target, ['background']).won.background).toBe('var(--ert-planet-time-' + kind + ')');
            }
        }
        const link = [...planet, cascadeNode('div', 'ert-world-link', 'ert-world-link--panel')];
        const result = cascadeNode('div', 'ert-world-link__result', 'ert-world-link__hidden');
        expect(cascade([...link, result], ['display']).won.display).toBe('none');
    });

    it('preserves Inquiry context, target and compromised citation colors', () => {
        const head = (...flags: string[]) => cascade([
            cascadeNode('svg', 'ert-inquiry-svg'),
            cascadeNode('text', 'ert-inquiry-finding-head', ...flags),
        ], ['fill']).won.fill;
        expect(head('is-role-context')).toBe('var(--text-normal)');
        expect(head('is-role-target')).toBe('var(--ert-inquiry-target-color)');
        expect(head('is-citation-evidence-compromised')).toBe('var(--text-error, #e06666)');
    });

    it('shares file chip sizing with the adjacent actions in both layouts', () => {
        const dialog = modalChain('theme-light', ['ert-modal--import-template'], []);
        for (const root of [settings, dialog]) {
            const row = [...root, cascadeNode('div', 'ert-layout-imported-row')];
            for (const name of ['trail', 'file', 'fileAction']) {
                const chip = cascadeNode(name === 'file' ? 'span' : 'button', 'ert-layout-imported-' + name);
                expect(cascade([...row, chip], ['--ert-control-height', 'line-height']).won).toEqual({
                    '--ert-control-height': '20px', 'line-height': '1.35',
                });
            }
        }
    });

    it('wraps imported files and next steps with the same spacing in Settings and the import dialog', () => {
        const dialog = modalChain('theme-light', ['ert-modal--import-template'], []);
        for (const root of [settings, dialog]) {
            const row = [...root, cascadeNode('div', 'ert-layout-imported-row')];
            const columns = cascade(row, ['grid-template-columns']).won['grid-template-columns'];
            // The cascade helper enables container queries, so Settings uses its narrow layout here.
            expect(columns).toBe(root === settings ? 'minmax(0, 1fr)' : '112px minmax(0, 1fr)');
            for (const node of [cascadeNode('div', 'ert-layout-imported-line', 'is-steps'), cascadeNode('div', 'ert-layout-imported-next')]) {
                expect(cascade([...row, node], ['display', 'flex-wrap', 'align-items', 'gap']).won)
                    .toEqual({ display: 'flex', 'flex-wrap': 'wrap', 'align-items': 'center', gap: 'var(--ert-gap-xs)' });
            }
            expect(cascade([...row, cascadeNode('span', 'ert-layout-imported-tail')], ['white-space']).won['white-space']).toBe('nowrap');
        }
    });

    it('keeps the description editor aligned with its text and successful status messages distinct', () => {
        const description = [...settings, cascadeNode('div', 'ert-layout-feature-description')];
        const input = cascadeNode('textarea', 'ert-textarea', 'ert-editable-input', 'ert-layout-feature-description-input');
        const prose = cascade(description, ['font-size', 'line-height']).won;
        expect(prose['line-height']).toBe('1.45');
        expect(cascade([...description, input], ['width', 'font-size', 'line-height']).won)
            .toEqual({ width: '100%', 'font-size': prose['font-size'], 'line-height': 'inherit' });
        const line = cascadeNode('div', 'ert-layout-feature-status-line', 'is-status-success');
        const status = [...settings, cascadeNode('div', 'ert-layout-feature-description', 'ert-layout-feature-status')];
        expect(cascade([...status, line], ['color']).won.color).toContain('--text-success');
    });

    it('shares preview stacks across scopes and keeps selection in the manuscript dialog', () => {
        for (const root of [settings, manuscript]) {
            const spread = [...root, cascadeNode('div', 'ert-layout-spread', 'is-scene-selectable')];
            expect(cascade(spread, ['cursor']).won.cursor === 'pointer').toBe(root === manuscript);
            const body = [...spread, cascadeNode('div', 'ert-layout-page'), cascadeNode('div', 'ert-layout-page-body')];
            expect(cascade(body, ['display', 'flex-direction', 'gap']).won)
                .toEqual({ display: 'flex', 'flex-direction': 'column', gap: 'var(--ert-gap-xs)' });
            const heading = [...body, cascadeNode('span', 'ert-layout-page-special-text')];
            expect(cascade(heading, ['color', 'white-space']).won).toEqual({ color: 'var(--text-normal)', 'white-space': 'nowrap' });
        }
        const glossary = modalChain('theme-light', ['ert-style-wizard-modal'], ['ert-style-wizard'], ['ert-style-wizard__glossary-row']);
        expect(cascade(glossary, ['line-height', 'color']).won).toEqual({ 'line-height': '1.45', color: 'var(--text-muted)' });
    });

    const publish = [...settings, cascadeNode('div', 'ert-publish-panel')];

    it('wraps Publish actions like the inline controls and keeps setup warnings distinct', () => {
        const layout = ['display', 'align-items', 'flex-wrap', 'gap'];
        const inline = cascade([...settings, cascadeNode('div', 'ert-inline')], layout).won;
        for (const group of ['toolbar', 'formats', 'notices', 'controls', 'library']) {
            expect(cascade([...publish, cascadeNode('div', 'ert-pub-' + group)], layout).won, group).toEqual(inline);
        }
        const notice = [...publish, cascadeNode('div', 'ert-pub-notices'), cascadeNode('button')];
        expect(cascade(notice, ['white-space', 'color']).won)
            .toEqual({ 'white-space': 'normal', color: 'var(--text-warning)' });
    });

    it('keeps compact Publish choices in two columns and inactive workspaces and libraries hidden', () => {
        for (const group of ['tabs', 'segment']) {
            const row = [...publish, cascadeNode('div', 'ert-pub-' + group)];
            expect(cascade(row, ['display', 'grid-template-columns']).won)
                .toEqual({ display: 'grid', 'grid-template-columns': 'repeat(2, minmax(0, 1fr))' });
        }
        for (const group of ['workspace', 'library']) {
            const hidden = cascadeNode('div', 'ert-pub-' + group, 'ert-hidden');
            expect(cascade([...publish, hidden], ['display']).won.display).toBe('none');
        }
    });

    it('shows two sample pages in both views and reserves the paper shadow for zoom', () => {
        const sample = [...publish, cascadeNode('div', 'ert-pub-sample'), cascadeNode('button', 'ert-pub-spread')];
        const zoom = [cascadeNode('div', 'modal', 'ert-ui', 'ert-pub-zoom'), cascadeNode('div', 'ert-pub-spread')];
        for (const spread of [sample, zoom]) {
            expect(cascade(spread, ['display', 'grid-template-columns', 'gap']).won)
                .toEqual({ display: 'grid', 'grid-template-columns': 'repeat(2, minmax(0, 1fr))', gap: 'var(--ert-gap-2xs)' });
        }
        expect(cascade(sample, ['box-shadow', 'border-radius']).won)
            .toEqual({ 'box-shadow': 'none', 'border-radius': 'var(--ert-control-radius)' });
        expect(cascade(zoom, ['box-shadow']).won['box-shadow']).toContain('var(--ert-page-shadow-ink)');
    });

    it('keeps the layout name editable beside wrapping installation badges', () => {
        const name = [...publish, cascadeNode('div', 'setting-item-name', 'ert-layout-row-name')];
        expect(cascade(name, ['display', 'gap', 'flex-wrap']).won)
            .toEqual({ display: 'inline-flex', gap: 'var(--ert-gap-xs)', 'flex-wrap': 'wrap' });
        const title = [...name, cascadeNode('span', 'ert-layout-row-title')];
        const input = cascadeNode('input', 'ert-input', 'ert-editable-input', 'ert-layout-row-title-input');
        expect(cascade([...title, input], ['font-size', 'line-height', 'min-width']).won)
            .toEqual({ 'font-size': 'inherit', 'line-height': 'inherit', 'min-width': '14ch' });
        const badge = (state: string) => cascade([...name, cascadeNode('span', 'ert-layout-status-pill', state)], ['color']).won;
        expect(badge('is-installed').color).toBe('var(--text-success)');
        expect(badge('is-not-installed').color).toBe('var(--text-muted)');
    });

    it('keeps the special options translucent and lets the heading controls wrap', () => {
        const panel = [...publish, cascadeNode('div', 'ert-layout-special-panel')];
        expect(cascade(panel, ['background']).won.background)
            .toBe('color-mix(in srgb, var(--background-secondary) 80%, transparent)');
        const mode = [...panel, cascadeNode('div', 'ert-layout-special-mode')];
        expect(cascade(mode, ['display', 'justify-content', 'flex-wrap']).won)
            .toEqual({ display: 'flex', 'justify-content': 'space-between', 'flex-wrap': 'wrap' });
    });

    it('keeps epigraph fields shrinkable next to the Part label and the quote vertically resizable', () => {
        const rows = [...publish, cascadeNode('div', 'ert-layout-epigraph-rows')];
        const row = [...rows, cascadeNode('div', 'ert-layout-epigraph-row')];
        const fields = [...row, cascadeNode('div', 'ert-layout-epigraph-fields')];
        const quote = cascadeNode('textarea', 'ert-input', 'ert-layout-epigraph-quote');
        expect(cascade(rows, ['flex-direction', 'gap']).won).toEqual({ 'flex-direction': 'column', gap: 'var(--ert-gap-xs)' });
        expect(cascade(row, ['grid-template-columns']).won['grid-template-columns']).toBe('76px minmax(0, 1fr)');
        expect(cascade(fields, ['display', 'gap']).won).toEqual({ display: 'grid', gap: 'var(--ert-gap-xs)' });
        expect(cascade([...fields, quote], ['width', 'min-height', 'resize']).won)
            .toEqual({ width: '100%', 'min-height': '58px', resize: 'vertical' });
    });

    it('keeps audit results hidden until the audit runs, then stacks the details', () => {
        const info = [...settings, cascadeNode('div', 'setting-item', 'ert-audit-setting'),
            cascadeNode('div', 'setting-item-info', 'ert-audit-setting-info')];
        const results = (...states: string[]) => [...info, cascadeNode('div', 'ert-audit-results-row', ...states)];
        expect(cascade(results('ert-settings-hidden'), ['display']).won.display).toBe('none');
        expect(cascade(results(), ['display', 'flex-direction', 'gap']).won)
            .toEqual({ display: 'flex', 'flex-direction': 'column', gap: 'var(--ert-gap-sm)' });
    });

    it('preserves severity colors and ring strengths on active audit categories', () => {
        const chip = (kind: string) => cascade([...settings,
            cascadeNode('button', 'ert-chip', 'ert-audit-chip', 'ert-audit-chip--' + kind, 'is-active'),
        ], ['--_audit-tone', '--_audit-ring', 'border-left-color', 'box-shadow']).won;
        for (const kind of ['critical', 'unsafe']) {
            expect(chip(kind)).toMatchObject({ '--_audit-tone': 'var(--text-error)', '--_audit-ring': '20%' });
        }
        expect(chip('suspicious')).toMatchObject({ '--_audit-tone': 'var(--text-warning)', '--_audit-ring': '18%' });
        expect(chip('drift')['--_audit-tone']).toBe('var(--text-faint)');
        expect(chip('missing')['border-left-color']).toBe('var(--_audit-tone)');
        expect(chip('extra')['box-shadow']).toContain('var(--_audit-ring, 15%)');
    });

    it('wraps long note names and reasons while retaining Settings button sizing and single-line navigation', () => {
        const note = [...settings, cascadeNode('button', 'ert-audit-note-pill')];
        const nav = [...settings, cascadeNode('div', 'ert-audit-pagination'), cascadeNode('button', 'ert-audit-nav-btn')];
        const sizing = ['min-height', 'padding', 'font-size', 'border-radius'];
        const button = cascade([...settings, cascadeNode('button')], sizing).won;
        expect(cascade(note, sizing).won).toEqual(button);
        expect(cascade(nav, sizing).won).toEqual(button);
        expect(cascade(nav, ['white-space']).won['white-space']).toBe('nowrap');
        for (const field of ['ert-audit-note-pill-name', 'ert-audit-note-pill-reason']) {
            expect(cascade([...note, cascadeNode('span', field)], ['white-space', 'overflow-wrap']).won)
                .toEqual({ 'white-space': 'normal', 'overflow-wrap': 'anywhere' });
        }
    });

    const yamlModal = modalChain('theme-dark', ['ert-modal-shell--md'], [], ['ert-panel', 'ert-panel--glass']);

    it('keeps safety colors in Settings and the dialog, including the compact list of values at risk', () => {
        for (const root of [settings, yamlModal]) {
            const banner = (kind: string) => [...root, cascadeNode('div', 'ert-audit-safety-banner', 'ert-audit-safety-banner--' + kind)];
            expect(cascade(banner('danger'), ['color', 'background']).won)
                .toEqual({ color: 'var(--text-error)', background: 'color-mix(in srgb, currentColor 10%, var(--background-primary))' });
            expect(cascade(banner('warning'), ['color']).won.color).toBe('var(--text-warning)');
        }
        const list = [...yamlModal, cascadeNode('div', 'ert-audit-safety-banner', 'ert-audit-safety-banner--warning'), cascadeNode('ul')];
        expect(cascade(list, ['margin', 'padding']).won)
            .toEqual({ margin: 'var(--ert-gap-xs) 0 0 var(--ert-pad-md)', padding: '0' });
        expect(cascade([...list, cascadeNode('li')], ['font-size', 'line-height']).won)
            .toEqual({ 'font-size': '11px', 'line-height': '1.5' });
    });

    it('shares text input sizing while keeping the confirmation error ring off the acknowledgment checkbox', () => {
        const row = [...yamlModal, cascadeNode('div', 'ert-modal-confirm-type')];
        const field = (...states: string[]) => ({ ...cascadeNode('input', ...states), attributes: { type: 'text' } });
        const sizing = ['padding', 'border-radius', 'border-left-color', 'color'];
        expect(cascade([...row, field()], sizing).won).toEqual(cascade([...yamlModal, field()], sizing).won);
        expect(cascade([...row, field('ert-input-error')], ['border-left-color', 'box-shadow']).won)
            .toEqual({ 'border-left-color': 'var(--text-error)', 'box-shadow': '0 0 0 1px color-mix(in srgb, var(--text-error) 25%, transparent)' });
        const checkbox = { ...cascadeNode('input'), attributes: { type: 'checkbox' } };
        const label = cascadeNode('label');
        const props = ['width', 'font-family', 'background', 'margin-top'];
        expect(cascade([...row, label, checkbox], props).won).toEqual(cascade([...yamlModal, label, checkbox], props).won);
    });

    it('keeps both reorder columns shrinkable and accents only marked properties', () => {
        const preview = [...yamlModal, cascadeNode('div', 'ert-reorder-preview')];
        const column = [...preview, cascadeNode('div', 'ert-reorder-preview-col')];
        const list = [...column, cascadeNode('ol')];
        expect(cascade(column, ['flex', 'min-width']).won).toEqual({ flex: '1', 'min-width': '0' });
        expect(cascade(list, ['padding-left', 'color']).won).toEqual({ 'padding-left': 'var(--ert-pad-lg)', color: 'var(--text-muted)' });
        expect(cascade([...list, cascadeNode('li')], ['color']).won.color).not.toBe('var(--text-accent)');
        expect(cascade([...list, cascadeNode('li', 'ert-reorder-preview-moved')], ['color']).won.color).toBe('var(--text-accent)');
    });

    it('keeps the engine and briefing layouts separate from guidance lockout', () => {
        const panel = (name: string, ...states: string[]) => cascade([
            cascadeNode('div', 'ert-inquiry-root', ...states),
            cascadeNode('div', 'ert-ui', 'ert-inquiry-' + name + '-panel'),
        ], ['display', 'width', 'padding', 'box-shadow']).won;
        const briefing = panel('briefing');
        const engine = panel('engine');
        expect(briefing).toMatchObject({ display: 'flex', width: '260px', padding: 'var(--ert-pad-sm)' });
        expect(engine).toMatchObject({ display: 'flex', width: '320px', padding: 'var(--ert-gap-lg)' });
        expect(engine['box-shadow']).toContain('var(--rt-legacy-black)');
        expect(briefing['box-shadow']).toBe(engine['box-shadow']);
        expect(panel('briefing', 'is-guidance-lockout').display).toBe('none');
        expect(panel('engine', 'is-guidance-lockout').display).toBe('flex');
    });

    it.each(['warn', 'late', 'stalled'])('uses %s for the full projection and both estimate marks', state => {
        const table = { ...cascadeNode('div', 'ert-completion-projection'), attributes: { 'data-staleness': state } };
        const parent = [...settings, table, cascadeNode('div', 'ert-completion-projection-row')];
        const color = 'var(--rt-completion-' + state + ')';
        expect(cascade([...settings, table], ['--_pace-color', '--_pace-bar']).won).toEqual({
            '--_pace-color': color, '--_pace-bar': 'var(--rt-completion-bar-' + state + ')',
        });
        const added = cascadeNode('span', 'ert-completion-projection-added');
        const bar = cascadeNode('span', 'ert-completion-projection-bar');
        expect(cascade([...parent, added], ['color']).won.color).toContain('var(--_pace-color,');
        expect(cascade([...parent, bar], ['background']).won.background).toContain('var(--_pace-bar,');
        for (const kind of ['tick', 'dot']) {
            const mark = cascadeNode(kind === 'tick' ? 'line' : 'circle',
                'estimated-date-' + kind, 'estimate-stage-House', 'estimate-' + state);
            const wheel = cascadeNode('div', 'radial-timeline-container');
            expect(cascade([wheel, mark], ['--_estimate-ink', 'stroke', 'fill', 'color']).won).toEqual({
                '--_estimate-ink': color, stroke: 'var(--_estimate-ink)',
                fill: 'var(--_estimate-ink)', color: 'var(--_estimate-ink)',
            });
        }
    });

    it('shares control dimensions without giving the Welcome view the panel layout', () => {
        const sizes = ['--ert-control-radius', '--ert-iconBtn-size', '--ert-gap-xs'];
        const welcome = cascadeNode('div', 'radial-timeline-view', 'ert-welcome-view');
        const defaults = cascade([cascadeNode('div', 'ert-ui')], sizes).won;
        expect(cascade([welcome], sizes).won).toEqual(defaults);
        expect(sizes.map(key => defaults[key])).toEqual(['8px', '28px', '4px']);
        expect(cascade([welcome], ['--ert-iconbtn-size']).won).toEqual({});
        const cta = cascadeNode('div', 'ert-welcome-card-cta');
        const paint = (...states: string[]) => cascade([
            welcome, cascadeNode('div', 'ert-welcome-card', 'ert-welcome-card-hero', ...states), cta,
        ], ['background', 'border-radius']).won;
        expect(paint()).toMatchObject({ background: 'var(--interactive-accent)', 'border-radius': 'var(--ert-control-radius)' });
        expect(paint('ert-welcome-card-pending').background).toBe('var(--background-modifier-border)');
    });

    it.each([
        ['', '180px'], ['--narrow', '120px'], ['--narrower', '88px'],
    ])('keeps the book selector aligned with search at header size %s', (size, maxWidth) => {
        const header = cascadeNode('div', 'view-header', 'ert-timeline-header', 'ert-timeline-header' + size);
        const tools = cascadeNode('div', 'ert-timeline-tools');
        const book = cascadeNode('select', 'ert-timeline-book__select');
        const search = { ...cascadeNode('input', 'ert-timeline-search__input'), attributes: { type: 'search' } };
        const keys = ['height', 'font-size', 'border-radius'];
        const field = (name: string, el: typeof book) => cascade([header, tools, cascadeNode('div', name), el], keys).won;
        expect(field('ert-timeline-book', book)).toEqual(field('ert-timeline-search', search));
        expect(field('ert-timeline-book', book).height).toBe('24px');
        expect(cascade([header, tools, book], ['max-width']).won['max-width']).toBe(maxWidth);
    });

    it('keeps search options on the panel scale when rendered in the timeline header', () => {
        const shell = cascadeNode('div', 'ert-timeline-search');
        const panel = cascadeNode('div', 'ert-timeline-search-panel');
        const steps = ['--ert-gap-2xs', '--ert-card-space-md', '--ert-panel-border', '--ert-control-font-size'];
        expect(cascade([shell], steps).won).toEqual(cascade([cascadeNode('div', 'ert-ui')], steps).won);
        const option = (part: string) => cascade([shell, panel, cascadeNode('div', 'ert-timeline-search-panel__' + part)],
            ['margin-bottom', 'padding-top', 'border-top', 'font-size', 'color']).won;
        expect(option('legend')).toMatchObject({ 'margin-bottom': 'var(--ert-gap-2xs)', color: 'var(--text-muted)' });
        for (const section of ['assist', 'status']) {
            expect(option(section)).toMatchObject({ 'padding-top': 'var(--ert-card-space-md)', 'border-top': '1px solid var(--ert-panel-border)' });
        }
        expect(cascade([shell, { ...panel, attributes: { hidden: '' } }], ['display']).won.display).toBe('none');
    });

    it('keeps Bases help sized outside Timetable and keeps the layout menu visible in compact mode', () => {
        const help = cascadeNode('button', 'ert-timetable__bases-help');
        expect(cascade([help], ['--ert-iconBtn-size', 'width', 'height', 'color']).won).toEqual({
            '--ert-iconBtn-size': '28px', width: 'var(--ert-iconBtn-size)', height: 'var(--ert-iconBtn-size)', color: 'var(--ert-iconBtn-color)',
        });
        const viewSwitch = cascadeNode('button', 'ert-timetable-panels__view-switch');
        const display = (...classes: string[]) => cascade([cascadeNode('div', 'ert-timetable', ...classes), viewSwitch], ['display']).won.display;
        expect(display()).toBe('inline-flex');
        expect(display('ert-timetable--compact')).toBe('inline-flex');
        const caption = (...classes: string[]) => cascade([
            cascadeNode('div', 'ert-timetable', ...classes),
            cascadeNode('button', 'ert-timetable-panels__mode-label'),
            cascadeNode('span', 'ert-timetable-panels__mode-caption'),
        ], ['display']).won.display;
        expect(caption()).toBe('inline-flex');
        expect(caption('ert-timetable--compact')).toBe('none');
    });

    it('tightens the two layout controls together and leaves sort and drawer notices distinct', () => {
        const toolbar = (part: string, ...classes: string[]) => cascade([
            cascadeNode('div', 'ert-timetable', ...classes),
            cascadeNode('div', 'ert-timetable-panels__toolbar'),
            cascadeNode('button', part),
        ], ['gap']).won.gap;
        for (const part of ['ert-timetable-panels__view-switch', 'ert-outline-workspace-button']) {
            expect(toolbar(part)).toBe('var(--ert-card-space-md)');
            expect(toolbar(part, 'ert-timetable--compact')).toBe('var(--size-4-1)');
        }
        const sort = cascade([cascadeNode('span', 'ert-timetable-panels__sort-notice')], ['color', 'flex-wrap', 'font-size']).won;
        expect(sort).toEqual({ color: 'var(--text-warning)', 'flex-wrap': 'wrap', 'font-size': 'var(--ert-control-font-size)' });
        const conflict = (...classes: string[]) => cascade([cascadeNode('div', 'ert-timetable__drawer-conflict', ...classes)],
            ['display', 'padding', 'flex-wrap', 'color']).won;
        expect(conflict()).toEqual({ display: 'flex', padding: 'var(--size-4-2) var(--size-4-3)', 'flex-wrap': 'wrap', color: 'var(--text-normal)' });
        expect(conflict('is-hidden').display).toBe('none');
    });

    it('keeps Canvas hints muted and blocked color counts visible as warnings', () => {
        const modal = modalChain('theme-light', ['ert-canvas-convert'], []);
        const label = (part: string, ...classes: string[]) => cascade([
            ...modal, cascadeNode('div', 'ert-canvas-sketch-color', ...classes),
            cascadeNode('span', 'ert-canvas-sketch-' + part),
        ], ['font-size', 'color']).won;
        const hint = label('order-hint');
        expect(hint).toEqual({ 'font-size': 'var(--ert-control-font-size)', color: 'var(--text-muted)' });
        expect(label('color-count')).toEqual(hint);
        expect(label('color-count', 'is-blocked')).toEqual({ ...hint, color: 'var(--text-warning)' });
    });

    it('keeps the stronger live accent separate from completed and failed confirmations', () => {
        const status = (state: string) => cascade([
            ...modalChain('theme-dark', [], ['ert-drag-confirm-modal']),
            cascadeNode('div', 'ert-drag-confirm-row', 'is-status-row', state),
        ], ['display', 'border-left-style', 'border-left-color', 'background', '--_status-color', '--_status-edge']).won;
        expect(status('is-hidden').display).toBe('none');
        const live = status('is-live');
        expect(live).toMatchObject({
            '--_status-color': 'var(--ert-confirm-accent, var(--interactive-accent))',
            '--_status-edge': '42%', 'border-left-style': 'dashed',
        });
        for (const [state, token] of [['is-complete', 'success'], ['is-error', 'critical']]) {
            const result = status(state);
            expect(result['--_status-color']).toBe(`var(--ert-alert-${token}-color)`);
            expect(result['--_status-edge']).toBeUndefined();
            expect(result['border-left-color']).toContain('var(--_status-edge, 38%)');
            expect(result.background).toBe(live.background);
        }
    });

    it('shares Chronologue card surfaces and keeps invalid dates ahead of the selected border', () => {
        const root = modalChain('theme-dark', [], ['ert-place-modal'], ['ert-place-body'], ['ert-place-section']);
        const paint = (...classes: string[]) => cascade([...root, cascadeNode('div', ...classes)],
            ['background', 'border-left-color', 'border-radius', 'padding']).won;
        const row = paint('ert-place-row');
        expect(paint('ert-place-keep')).toEqual(row);
        expect(paint('ert-place-context-cell')).toEqual(row);
        expect(row).toMatchObject({ 'border-radius': 'var(--ert-control-radius)', 'border-left-color': 'var(--ert-panel-border)' });
        const selected = paint('ert-place-row', 'is-selected');
        const invalid = paint('ert-place-row', 'is-selected', 'is-invalid');
        expect(invalid.background).toBe(selected.background);
        expect(invalid['border-left-color']).toContain('var(--ert-alert-critical-color)');
        const followers = (...state: string[]) =>
            cascade([...root, cascadeNode('div', 'ert-place-followers', ...state)], ['color']).won.color;
        expect(followers()).toBe('var(--ert-alert-warning-color)');
        expect(followers('is-resolved')).toBe('var(--text-muted)');
    });

    it('keeps the Canvas palette on modal button geometry and rings only the chosen color at rest', () => {
        const grid = modalChain('theme-light', [], [], ['ert-canvas-subplot-palette']);
        const swatch = (...state: string[]) => cascade([
            ...grid, cascadeNode('button', 'ert-canvas-subplot-palette__swatch', ...state),
        ], ['width', 'min-height', 'border-radius', 'box-shadow']).won;
        expect(swatch()).toEqual({
            width: 'var(--ert-iconBtn-size)', 'min-height': 'var(--ert-control-height)',
            'border-radius': 'var(--ert-control-radius)', 'box-shadow': 'none',
        });
        expect(swatch('is-active')['box-shadow']).toContain('var(--ert-canvas-sketch-swatch)');
    });

    it('limits the Note Creator choice padding to the creator and preserves the shared choice layout', () => {
        const choice = (...classes: string[]) => cascade([
            ...modalChain('theme-light', classes, []),
            cascadeNode('button', 'ert-modal-choice', 'ert-note-creator-option'),
        ], ['padding', 'text-align', 'align-items', 'justify-content', 'min-height']).won;
        const regular = choice();
        expect(regular.padding).toBe('var(--ert-panel-pad)');
        expect(choice('ert-modal--template-pack')).toEqual(regular);
        expect(choice('ert-modal--note-creator')).toEqual({ ...regular, padding: 'var(--ert-pad-cozy) var(--ert-pad-sm)' });
    });

    it('keeps the source fields and note list aligned with separate columns for reorder actions', () => {
        const details = [...manuscript, cascadeNode('div', 'ert-stack', 'ert-manuscript-source-details')];
        const field = [...details, cascadeNode('label', 'ert-row', 'ert-manuscript-source-field')];
        const list = [...details, cascadeNode('details'), cascadeNode('div', 'ert-stack', 'ert-manuscript-source-list')];
        const row = [...list, cascadeNode('div', 'ert-row')];
        for (const group of [field, row]) {
            expect(cascade(group, ['display', 'gap', 'align-items']).won)
                .toEqual({ display: 'grid', gap: 'var(--ert-gap-sm)', 'align-items': 'center' });
        }
        expect(cascade(field, ['grid-template-columns']).won['grid-template-columns']).toBe('var(--ert-manuscript-label-width) minmax(0, 1fr)');
        expect(cascade(row, ['grid-template-columns']).won['grid-template-columns']).toBe('minmax(0, 1fr) auto');
        expect(cascade(list, ['max-height', 'overflow-y']).won).toEqual({ 'max-height': '320px', 'overflow-y': 'auto' });
        expect(cascade([...row, cascadeNode('label')], ['overflow-wrap', 'min-width']).won)
            .toEqual({ 'overflow-wrap': 'anywhere', 'min-width': '0' });
        expect(cascade([...row, cascadeNode('div', 'ert-control')], ['flex-direction']).won['flex-direction']).toBe('row');
    });

    it('aligns PDF check icons and preserves the details inset and successful status color', () => {
        const body = [...manuscript, cascadeNode('div', 'ert-manuscript-template-warning'), cascadeNode('div', 'ert-pdf-output-text')];
        for (const cls of ['ert-pdf-output-title', 'ert-pdf-output-ready-line']) {
            expect(cascade([...body, cascadeNode('div', cls)], ['display', 'align-items', 'gap', 'font-weight']).won)
                .toEqual({ display: 'flex', 'align-items': 'center', gap: 'var(--ert-gap-xs)', 'font-weight': '600' });
        }
        const details = [...body, cascadeNode('details', 'ert-pdf-output-details')];
        expect(cascade(details, ['margin-top']).won['margin-top']).toBe('var(--ert-gap-tight)');
        expect(cascade([...details, cascadeNode('div', 'ert-pdf-output-details-content')], ['margin-top', 'padding-left']).won)
            .toEqual({ 'margin-top': 'var(--ert-gap-xs)', 'padding-left': 'var(--ert-gap-xs)' });
        const status = (...state: string[]) => cascade([...body, cascadeNode('div', 'ert-pdf-output-line', 'is-status', ...state)], ['color']).won.color;
        expect(status()).toBe('var(--text-muted)');
        expect(status('is-status-success')).toContain('var(--ert-alert-success-color)');
    });

    it('wraps long Recent Exports paths without giving the file action the link sizing', () => {
        const row = modalChain('theme-dark', ['ert-modal--recent-exports'], [], ['ert-panel', 'ert-stack'], ['ert-inline', 'ert-export-history-file']);
        expect(cascade(row, ['flex-wrap', 'align-items']).won).toEqual({ 'flex-wrap': 'wrap', 'align-items': 'center' });
        expect(cascade([...row, cascadeNode('a', 'ert-delivery-file-path')], ['flex', 'min-width', 'overflow-wrap']).won)
            .toEqual({ flex: '1 1 200px', 'min-width': '0', 'overflow-wrap': 'anywhere' });
        expect(cascade([...row, cascadeNode('button', 'mod-cta')], ['flex']).won.flex).not.toBe('1 1 200px');
    });

    it('sizes the split count with the shared extra-small input and hides the single-file preview', () => {
        const card = [...manuscript, cascadeNode('div', 'ert-glass-card', 'ert-sub-card')];
        const option = [...card, cascadeNode('div', 'ert-manuscript-split-grid'),
            cascadeNode('div', 'ert-manuscript-split-col', 'ert-manuscript-split-col--parts'),
            cascadeNode('label', 'ert-manuscript-split-option', 'ert-manuscript-split-option--parts')];
        const input = cascadeNode('input', 'ert-input', 'ert-input--xs', 'ert-manuscript-split-parts-input');
        expect(cascade([...option, input], ['width', 'min-width', 'margin-left', 'flex']).won).toEqual({
            width: 'var(--ert-input-width-xs)', 'min-width': 'var(--ert-input-width-xs)',
            'margin-left': 'var(--ert-gap-tight)', flex: '0 0 auto',
        });
        const parts = (...state: string[]) => [...card, cascadeNode('div', 'ert-manuscript-split-parts', ...state)];
        expect(cascade(parts('ert-hidden'), ['display']).won.display).toBe('none');
        expect(cascade(parts(), ['display', 'grid-column']).won).toEqual({ display: 'flex' });
        expect(cascade([...parts(), cascadeNode('div', 'ert-sub-card-note', 'ert-manuscript-split-error')], ['color']).won.color)
            .toBe('var(--text-error)');
    });

    it('preserves the selected range edge and the separate muted states for cards and open scenes', () => {
        const shell = [...manuscript, cascadeNode('div', 'ert-manuscript-range-shell')];
        const card = (...state: string[]) => cascade([...shell, cascadeNode('div', 'ert-manuscript-range-cards'),
            cascadeNode('div', 'ert-manuscript-range-card', ...state)], ['border-left-color', 'opacity', 'gap']).won;
        expect(card()).toEqual({ 'border-left-color': 'var(--ert-panel-border)', gap: 'var(--ert-gap-xs)' });
        expect(card('ert-manuscript-range-card-active', 'is-muted')).toMatchObject({
            'border-left-color': 'var(--interactive-accent)', opacity: '0.55',
        });
        const chips = [...shell, cascadeNode('div', 'ert-manuscript-scene-chips')];
        expect(cascade([...chips, cascadeNode('div', 'ert-manuscript-scene-chip', 'is-muted')], ['opacity']).won.opacity).toBe('0.4');
        const track = [...shell, cascadeNode('div', 'ert-manuscript-range-track')];
        expect(cascade([...track, cascadeNode('div', 'ert-manuscript-range-fill')], ['pointer-events', 'border-radius']).won)
            .toEqual({ 'pointer-events': 'none', 'border-radius': 'inherit' });
    });

    it('keeps cleanup examples with their toggles and lets the modal hide unused rows and notes', () => {
        const block = [...manuscript, cascadeNode('div', 'ert-manuscript-advanced-body'),
            cascadeNode('div', 'ert-manuscript-rule-block', 'ert-manuscript-rule-block--separated')];
        const note = [...block, cascadeNode('div', 'ert-sub-card-note', 'ert-manuscript-cleanup-example')];
        expect(cascade(note, ['margin-top', 'margin-bottom', 'padding-left', 'color']).won).toEqual({
            'margin-top': 'calc(-1 * var(--ert-gap-xs))', 'margin-bottom': 'var(--ert-gap-cozy)',
            'padding-left': 'var(--ert-pad-loose)', color: 'var(--text-muted)',
        });
        for (const cls of ['ert-sub-card', 'ert-manuscript-toggle-row', 'ert-sub-card-note']) {
            expect(cascade([...block, cascadeNode('div', cls, 'ert-hidden')], ['display']).won.display).toBe('none');
        }
    });

    it('hides PDF checks for non-PDF output without hiding the active checks', () => {
        const status = (...classes: string[]) => cascade([
            ...manuscript, cascadeNode('div', 'ert-manuscript-preset-col'),
            cascadeNode('div', 'ert-manuscript-template-warning', 'ert-manuscript-preset-status', ...classes),
        ], ['display', 'align-items', 'color']).won;
        expect(status('ert-manuscript-preset-status--hidden').display).toBe('none');
        expect(status('ert-pdf-output-summary--ready', 'ert-warning-info')).toMatchObject({
            display: 'flex', 'align-items': 'center',
        });
        expect(status('ert-warning-error')).toMatchObject({ display: 'flex', color: 'var(--_summary-color)' });
        const layout = [...manuscript, cascadeNode('div', 'ert-manuscript-preset-col', 'ert-manuscript-preset-col--hidden')];
        expect(cascade(layout, ['display']).won.display).toBe('none');
    });

    it('uses the same imported layout badge in Settings and Manuscript', () => {
        const props = ['display', 'padding', 'color', 'border-left-style', 'border-left-color', 'font-size'];
        const badge = cascade([...manuscript, cascadeNode('span', 'ert-manuscript-layout-originTag')], props).won;
        expect(badge).toMatchObject({ display: 'inline-flex', 'border-left-style': 'dashed', 'border-left-color': 'var(--text-faint)' });
        expect(badge).toEqual(cascade([...settings, cascadeNode('span', 'ert-layout-status-pill', 'ert-layout-origin-pill')], props).won);
    });

    it('keeps the stale proof edge and the page controls in one row', () => {
        const pane = [...manuscript, cascadeNode('div', 'ert-manuscript-proof-pane', 'is-stale')];
        expect(cascade(pane, ['border-left-color']).won['border-left-color']).toBe('var(--text-warning)');
        const nav = [...pane, cascadeNode('div', 'ert-manuscript-proof-nav')];
        expect(cascade(nav, ['display', 'align-items', 'gap', 'justify-content']).won).toEqual({
            display: 'flex', 'align-items': 'center', gap: 'var(--ert-gap-sm)', 'justify-content': 'space-between',
        });
        expect(cascade([...nav, cascadeNode('input')], ['width']).won.width).toBe('5em');
    });

    it('allows long delivery paths to wrap while preserving the sign-off checkbox', () => {
        const body = modalChain('theme-dark', [], [], ['ert-stack', 'ert-delivery-signoff-body']);
        expect(cascade(body, ['gap']).won.gap).toBe('var(--ert-gap-md)');
        const label = [...body, cascadeNode('label', 'ert-delivery-review-mark')];
        expect(cascade(label, ['display', 'min-width', 'gap']).won).toEqual({
            display: 'flex', 'min-width': '0', gap: 'var(--ert-gap-sm)',
        });
        expect(cascade([...label, { ...cascadeNode('input'), attributes: { type: 'checkbox' } }], ['flex-shrink']).won['flex-shrink']).toBe('0');
        expect(cascade([...label, cascadeNode('span', 'ert-delivery-file-path')], ['overflow-wrap']).won['overflow-wrap']).toBe('anywhere');
    });

    it('wraps the manuscript save fields while keeping each set of actions together', () => {
        const strip = [...manuscript, cascadeNode('div', 'ert-manuscript-modal'), cascadeNode('div', 'ert-export-save-row')];
        for (const [row, buttons] of [
            ['ert-manuscript-source-save', 'ert-manuscript-source-save-actions'],
            ['ert-export-preset-toprow', 'ert-template-actions'],
        ]) {
            const group = [...strip, cascadeNode('div', row)];
            expect(cascade(group, ['display', 'flex-wrap', 'gap', 'grid-template-columns']).won).toEqual({
                display: 'flex', 'flex-wrap': 'wrap', gap: 'var(--ert-gap-sm)',
            });
            expect(cascade([...group, cascadeNode('div', buttons)], ['flex', 'flex-wrap']).won)
                .toEqual({ flex: '0 0 auto', 'flex-wrap': 'nowrap' });
        }
        const picker = [...strip, cascadeNode('div', 'ert-export-preset-toprow'), cascadeNode('div', 'ert-template-dropdown-row')];
        expect(cascade([...picker, cascadeNode('select', 'dropdown', 'ert-input', 'ert-input--lg')], ['width', 'min-width']).won)
            .toEqual({ width: '100%', 'min-width': '0' });
    });

    it('keeps AI Context controls full width and wraps management buttons independently', () => {
        const ai = modalChain('theme-light', ['ert-modal--ai-context'], [], ['ert-row']);
        const control = [...ai, cascadeNode('div', 'ert-control')];
        expect(cascade([...control, cascadeNode('select', 'dropdown', 'ert-input')], ['width', 'min-width']).won)
            .toEqual({ width: '100%', 'min-width': '0' });
        expect(cascade([...control, cascadeNode('textarea', 'ert-textarea')], ['width', 'resize']).won)
            .toEqual({ width: '100%', resize: 'vertical' });
        expect(cascade([...ai, cascadeNode('div', 'ert-control', 'ert-ai-context-button-row')], ['display', 'flex-flow', 'gap']).won)
            .toEqual({ display: 'flex', 'flex-flow': 'row wrap', gap: 'var(--ert-gap-xs)' });
    });

    it('uses panel spacing above full-width name fields and Note Creator search', () => {
        for (const shell of ['ert-modal--ensure-first-book', 'ert-modal-shell--sm', 'ert-modal--note-creator']) {
            const container = modalChain('theme-dark', [shell], [], ['ert-search-input-container']);
            expect(cascade(container, ['margin-top']).won['margin-top']).toBe('var(--ert-gap-xl)');
            const input = shell === 'ert-modal--note-creator' ? cascadeNode('input', 'ert-search-input')
                : cascadeNode('input', 'ert-input', 'ert-input--full');
            expect(cascade([...container, input], ['width']).won.width).toBe('100%');
        }
    });

    it('highlights template files only in the pack search and preserves import step states', () => {
        const file = (classes: string[], ...state: string[]) => cascade([
            ...modalChain('theme-light', classes, [], ['ert-template-search-results'], ['suggestion-item', ...state]),
            cascadeNode('div', 'ert-modal-choice'),
        ], ['background', 'min-height']).won;
        const pack = ['ert-modal--template-pack'];
        expect(file(pack)['min-height']).toContain('var(--ert-control-height)');
        expect(file(pack, 'is-selected').background).toContain('var(--ert-accent) 16%');
        expect(file([], 'is-selected').background).toBeUndefined();

        const step = (...state: string[]) => cascade([
            ...modalChain('theme-dark', ['ert-modal--import-template'], [], ['ert-import-template-steps']),
            cascadeNode('div', 'ert-import-template-step', ...state),
        ], ['background', 'color']).won;
        expect(step('is-active').background).toBe('var(--ert-panel-bg)');
        expect(step('is-active', 'is-ready')).toEqual({ background: 'var(--ert-alert-success-bg)', color: 'var(--text-normal)' });
        expect(step('is-complete', 'is-ready')).toEqual({ background: 'transparent', color: 'var(--text-success)' });
    });

    it('keeps the note full width and only accents the note and feed switch when sharing', () => {
        const group = (...state: string[]) => modalChain('theme-dark', ['ert-modal--writing-session', ...state], [], ['ert-writing-session-share']);
        const note = (...state: string[]) => cascade([
            ...group(...state), cascadeNode('div', 'setting-item', 'ert-writing-session-note'),
            cascadeNode('div', 'setting-item-control'), cascadeNode('textarea', 'ert-input--full'),
        ], ['width', 'min-height', 'border-left-color']).won;
        const toggle = (...state: string[]) => cascade([
            ...group(...state), cascadeNode('div', 'setting-item', 'ert-writing-session-feed-share'),
            cascadeNode('div', 'checkbox-container', 'is-enabled'),
        ], ['background']).won.background;
        expect(note()).toMatchObject({ width: '100%', 'min-height': '8.5rem' });
        expect(note('is-feed-shared')).toEqual({ ...note(), 'border-left-color': 'rgba(var(--ert-social-accent-rgb-base), 0.5)' });
        expect(toggle()).not.toBe(toggle('is-feed-shared'));
        expect(toggle('is-feed-shared')).toBe('var(--ert-social-accent-color-base)');
    });

    it('keeps Zero Draft help aligned with actions and pending edits readable even when empty', () => {
        const root = modalChain('theme-dark', [], []);
        const help = [...root, cascadeNode('div', 'ert-modal-actions'), cascadeNode('button', 'ert-iconBtn', 'ert-zero-draft-help')];
        expect(cascade(help, ['--ert-iconBtn-size', 'width', 'height']).won).toEqual({
            '--ert-iconBtn-size': 'var(--ert-control-height)', width: 'var(--ert-iconBtn-size)', height: 'var(--ert-iconBtn-size)',
        });
        const pending = (...state: string[]) => cascade([
            ...root, cascadeNode('div', 'ert-zero-draft-current'), cascadeNode('div', 'ert-zero-draft-current__text', ...state),
        ], ['font-family', 'line-height', 'max-height', 'overflow-y', 'color']).won;
        expect(pending()).toEqual({
            'font-family': 'var(--font-text)', 'line-height': '1.5', 'max-height': '8rem', 'overflow-y': 'auto', color: 'var(--text-muted)',
        });
        expect(pending('is-empty')).toEqual({ ...pending(), color: 'var(--text-faint)' });
    });

    it('mutes the session heading and reserves metadata transitions for links', () => {
        const root = modalChain('theme-dark', ['ert-modal--writing-session'], []);
        const title = cascadeNode('div', 'ert-writing-session-scenes__title');
        expect(cascade([...root, title], ['color']).won.color).toBe('var(--text-muted)');
        const meta = (tag: string) => cascade([...manuscript, cascadeNode(tag, 'ert-modal-meta-item')], ['cursor', 'transition']).won;
        expect(meta('span').cursor).not.toBe('pointer');
        expect(meta('span').transition).toBeUndefined();
        const icon = cascade([...manuscript, cascadeNode('button', 'ert-iconBtn')], ['transition']).won;
        expect(icon.transition).toBeDefined();
        expect(meta('a').transition).toBe(icon.transition);
    });

    it('shares the session list scroll limit and keeps allocation fields compact when enabled', () => {
        const root = modalChain('theme-dark', ['ert-modal--writing-session'], [], ['ert-writing-session-activity']);
        const list = cascadeNode('div', 'ert-writing-session-activity__list');
        const scroll = ['max-height', 'overflow-y', 'padding-right'];
        expect(cascade([...root, list], scroll).won).toEqual(cascade([...root, cascadeNode('div', 'ert-writing-session-scenes__list')], scroll).won);
        for (const child of [list, cascadeNode('div', 'setting-item')]) {
            expect(cascade([...root, { ...child, attributes: { hidden: '' } }], ['display']).won.display).toBe('none');
        }
        const controls = [...root, list, cascadeNode('div', 'setting-item', 'ert-writing-session-allocation-row'),
            cascadeNode('div', 'setting-item-control')];
        expect(cascade(controls, ['flex-wrap']).won['flex-wrap']).toBe('wrap');
        expect(cascade([...controls, { ...cascadeNode('input'), attributes: { type: 'number' } }], ['width', 'min-width']).won)
            .toEqual({ width: '68px', 'min-width': '0' });
    });

    it('keeps Timetable action icons independent of the active lens and number cell', () => {
        for (const part of ['promote', 'drawer-toggle']) {
            const button = cascadeNode('button', 'ert-timetable__' + part);
            expect(cascade([button], ['padding', 'color', 'background']).won).toEqual({ padding: 'var(--size-2-1)' });
        }
        for (const part of ['new-sketch', 'drawer', 'bulk', 'queries', 'badge', 'chapter-read']) {
            const icon = cascadeNode('span', 'ert-timetable__' + part + '-icon');
            expect(cascade([icon], ['display', 'gap', 'align-items']).won).toEqual({ display: 'inline-flex' });
        }
    });

    it('keeps the sketch Open action fixed and the scene reader controls larger', () => {
        const root = cascadeNode('div', 'ert-timetable');
        const list = cascadeNode('div', 'ert-timetable-panels');
        const open = cascadeNode('button', 'ert-timetable-panels__open', 'clickable-icon');
        const sketch = [root, list, cascadeNode('div', 'ert-timetable-panels__panel', 'is-sketch'),
            cascadeNode('div', 'ert-timetable-panels__sketch-actions'), open];
        expect(cascade(sketch, ['width', 'position', 'flex', 'opacity']).won).toEqual({
            width: 'var(--ert-iconBtn-size)', position: 'absolute', flex: 'none', opacity: '0',
        });
        const scene = [root, list, cascadeNode('div', 'ert-timetable-panels__panel', 'is-scene'),
            cascadeNode('div', 'ert-timetable-panels__scene-actions'), cascadeNode('button', 'ert-timetable-panels__flip', 'clickable-icon')];
        expect(cascade(scene, ['width', 'height', 'opacity']).won).toEqual({ width: '32px', height: '32px' });
    });

    it('shares Fill and Fit cropping across Timetable covers, insets and Canvas portraits', () => {
        const props = ['object-fit', 'object-position', 'width', 'height'];
        for (const fit of [false, true]) {
            const state = fit ? ['is-fit'] : [];
            const image = cascadeNode('img', ...state);
            const frames = [
                [cascadeNode('img', 'ert-timetable-panels__cover-image', ...state)],
                [cascadeNode('button', 'ert-timetable-panels__inset'), image],
                [cascadeNode('div', 'ert-canvas-story-card__art'), image],
            ];
            for (const frame of frames) {
                expect(cascade(frame, props).won).toEqual({
                    width: '100%', height: '100%', 'object-fit': fit ? 'contain' : 'cover',
                    'object-position': fit ? 'center' : 'var(--ert-image-x, 50%) var(--ert-image-y, 50%)',
                });
            }
        }
    });

    it('keeps scene actions horizontal and high contrast on small cards, including layered art', () => {
        const controls = cascadeNode('div', 'ert-timetable-panels__scene-actions');
        const more = cascadeNode('button', 'clickable-icon', 'ert-timetable-panels__more');
        const actions = (size: string) => [cascadeNode('div', 'ert-timetable'),
            cascadeNode('div', 'ert-timetable-panels', size),
            cascadeNode('div', 'ert-timetable-panels__panel', 'is-scene', 'has-place-background'), controls];
        const small = actions('is-small');
        const large = actions('is-large');
        expect(cascade(small, ['flex-direction']).won['flex-direction']).toBe('row');
        expect(cascade(large, ['flex-direction']).won['flex-direction']).toBe('column');
        expect(cascade([...small, more], ['background', 'color']).won)
            .toEqual({ background: 'rgb(0 0 0 / 55%)', color: 'white' });
        expect(cascade([...large, more], ['background']).won.background).toBe('var(--ert-place-text-surface)');
    });

    it('keeps the banner out of Outline and lets pointer events reach the drop target', () => {
        const banner = cascadeNode('div', 'ert-text-sketch-drop', 'is-visible');
        const drop = (...classes: string[]) => cascade([cascadeNode('div', ...classes), banner],
            ['display', 'position', 'pointer-events']).won;
        expect(drop('ert-timetable')).toEqual({ display: 'flex', position: 'sticky', 'pointer-events': 'none' });
        expect(drop('ert-timetable', 'is-outline-layout').display).toBe('none');
        for (const host of ['radial-timeline-view', 'ert-canvas-text-drop-host']) {
            expect(drop(host).position).toBe('absolute');
        }
        const tray = cascadeNode('div', 'ert-outline-documents__tray', 'is-empty');
        const surface = ['min-height', 'border-radius', 'background'];
        expect(cascade([tray], surface).won).toEqual(cascade([banner], surface).won);
    });

    it('only hides the Remove action when the Outline reference has a card', () => {
        const shelf = cascadeNode('div', 'ert-outline-documents__shelf');
        const card = cascadeNode('div', 'ert-outline-documents__card');
        const remove = cascadeNode('button', 'ert-outline-documents__remove', 'clickable-icon');
        const keys = ['position', 'opacity', 'top', 'right'];
        expect(cascade([shelf, remove], keys).won).toEqual({});
        expect(cascade([shelf, card, remove], keys).won).toEqual({
            position: 'absolute', opacity: '0', top: 'var(--ert-gap-2xs)', right: 'var(--ert-gap-2xs)',
        });
    });

    it('shares standalone panel defaults without applying Timetable button sizes to Canvas', () => {
        const table = cascadeNode('div', 'ert-timetable');
        const canvas = cascadeNode('div', 'ert-canvas-story-card');
        const lens = cascadeNode('div', 'ert-timeline-lens');
        const bulk = cascadeNode('div', 'ert-timetable__bulk');
        for (const root of [table, canvas, lens]) {
            expect(cascade([root], ['--ert-panel-border']).won['--ert-panel-border']).toBe('var(--background-modifier-border)');
        }
        const keys = ['border-left-width', 'border-left-color', 'border-radius', 'gap'];
        expect(cascade([table, bulk], keys).won).toEqual(cascade([lens], keys).won);
        const menu = cascadeNode('button', 'ert-canvas-story-card__image-menu');
        expect(cascade([canvas, menu], ['width', 'height', 'pointer-events']).won).toEqual({
            width: '32px', height: '32px', 'pointer-events': 'auto',
        });
    });

    it('lets long titles shrink without changing the Story Map slider or wrapping a key-only canvas', () => {
        const key = cascadeNode('div', 'ert-story-navigator');
        const map = cascadeNode('div', 'ert-story-navigator', 'is-story-map');
        expect(cascade([key], ['--ert-pad-sm', 'flex-wrap', 'box-shadow']).won).toEqual({
            '--ert-pad-sm': '12px', 'box-shadow': 'var(--shadow-s)',
        });
        expect(cascade([map], ['flex-wrap']).won['flex-wrap']).toBe('wrap');
        const label = cascadeNode('div', 'ert-story-navigator__label');
        const slider = cascadeNode('input', 'ert-story-navigator__slider');
        expect(cascade([map, label], ['min-width', 'text-overflow']).won).toEqual({ 'min-width': '0', 'text-overflow': 'ellipsis' });
        expect(cascade([map, slider], ['flex']).won.flex).toBe('0 0 160px');
    });

    it('keeps the shared panel border and shadow off unpinned scene previews', () => {
        const session = cascadeNode('div', 'ert-timeline-session-panel');
        const key = cascadeNode('div', 'ert-timeline-subplot-key');
        const preview = cascadeNode('div', 'ert-scene-details');
        const pinned = cascadeNode('div', 'ert-scene-details', 'is-pinned');
        const frame = (...nodes: typeof key[]) => cascade(nodes, ['border-left-color', 'box-shadow']).won;
        for (const root of [key, session, pinned]) {
            expect(cascade([root], ['--ert-panel-border']).won['--ert-panel-border']).toBe('var(--background-modifier-border)');
        }
        expect(frame(session)).toEqual({ 'border-left-color': 'var(--ert-panel-border)', 'box-shadow': 'var(--shadow-s)' });
        expect(frame(key, cascadeNode('div', 'ert-timeline-subplot-key__surface'))).toEqual(frame(session));
        expect(frame(pinned)).toEqual(frame(session));
        expect(frame(preview)).toEqual({});
    });

    it('keeps the detached session form on Instrument Panel control defaults', () => {
        const session = cascadeNode('div', 'ert-timeline-session-panel');
        const keys = ['--ert-input-width-md', '--ert-control-font-size', '--ert-iconBtn-color'];
        const defaults = cascade([cascadeNode('div', 'ert-ui')], keys).won;
        expect(cascade([session], keys).won).toEqual(defaults);
        expect(defaults['--ert-input-width-md']).toBe('18ch');
        const field = cascadeNode('select', 'ert-input', 'ert-input--md', 'ert-timeline-session-panel__select');
        expect(cascade([session, field], ['width', 'min-width', 'font-size']).won).toEqual({
            width: 'var(--ert-input-width-md)', 'min-width': '0', 'font-size': 'var(--ert-control-font-size)',
        });
    });

    it('keeps the Briefing group gap when printing the article outside its pane or modal', () => {
        const printRoot = cascadeNode('div', 'print', 'ert-briefing-print-root');
        const pane = cascadeNode('div', 'ert-briefing-pane', 'ert-briefing-theme-root');
        for (const host of [pane, printRoot]) {
            expect(cascade([cascadeNode('body'), host], ['--ert-pad-2xl']).won['--ert-pad-2xl']).toBe('30px');
        }
    });

    it('gives the printed briefing every spacing step the article uses, as in its pane', () => {
        const css = readFileSync(resolve(__dirname, 'briefing.css'), 'utf8');
        // --ert-gap-sm spaces only the action buttons, which print hides.
        const steps = [...new Set([...css.matchAll(/var\((--ert-(?:gap|pad)-[\w-]+)\)/g)].map(match => match[1]))].filter(step => step !== '--ert-gap-sm');
        expect(steps).toContain('--ert-gap-cozy');
        const pane = cascade([cascadeNode('body'), cascadeNode('div', 'ert-briefing-pane', 'ert-briefing-theme-root')], steps).won;
        const printed = cascade([cascadeNode('body'), cascadeNode('div', 'print', 'ert-briefing-print-root')], steps).won;
        expect(Object.keys(pane).sort()).toEqual([...steps].sort());
        expect(printed).toEqual(pane);
    });

    it('shares fixed spacing with standalone views while compact Settings retains its own density', () => {
        const fixed = ['--ert-gap-cozy', '--ert-gap-loose', '--ert-gap-roomy'];
        for (const name of ['ert-welcome-cards', 'ert-gossamer-runs', 'ert-story-navigator', 'ert-briefing-theme-root']) {
            const values = cascade([cascadeNode('div', name)], fixed).won;
            expect(fixed.map(step => values[step])).toEqual(['10px', '14px', '18px']);
        }
        const compact = cascadeNode('div', 'ert-ui', 'ert-scope--settings', 'ert-density--compact');
        expect(cascade([compact], ['--ert-gap-md', '--ert-gap-cozy']).won).toEqual({
            '--ert-gap-md': 'var(--ert-gap-cozy)', '--ert-gap-cozy': '10px',
        });
    });

    it('colors only incomplete focused targets with the warning ink', () => {
        const target = (...states: string[]) => cascade([
            cascadeNode('svg', 'ert-ui', 'ert-inquiry-svg'),
            cascadeNode('g', 'ert-inquiry-minimap-tick', 'is-target', ...states),
            cascadeNode('text', 'ert-inquiry-minimap-target-letter'),
        ], ['display', 'fill']).won;
        expect(target()).toEqual({ display: 'block', fill: 'var(--text-normal)' });
        expect(target('is-target-role-validation-warning')).toEqual({ display: 'block', fill: 'var(--ert-inquiry-ai-warning)' });
    });

    it.each([
        ['ert-modal-shell--sm', '', '440px', '92vw', '85vh'],
        ['ert-modal-shell--md', '', '580px', '92vw', '88vh'],
        ['ert-modal-shell--lg', '', '780px', '94vw', '90vh'],
        ['ert-modal-shell--md', 'ert-modal--import-template', '780px', '94vw', '90vh'],
        ['ert-modal--book-designer', '', '960px', '96vw', '92vh'],
    ])('keeps shell dimensions for %s %s', (size, dialog, width, maxWidth, maxHeight) => {
        const shell = cascadeNode('div', 'ert-ui', 'modal', 'ert-modal-shell', ...[size, dialog].filter(Boolean));
        expect(cascade([shell], ['width', 'max-width', 'max-height']).won).toEqual({
            width, 'max-width': maxWidth, 'max-height': maxHeight,
        });
    });

    it.each(['Zero', 'Author', 'House', 'Press'])('overrides %s on overdue targets without filling the marker', stage => {
        for (const kind of ['tick', 'marker']) {
            const paint = (...states: string[]) => cascade([
                cascadeNode('div', 'radial-timeline-container'),
                cascadeNode('svg', 'radial-timeline-svg'),
                cascadeNode(kind === 'tick' ? 'line' : 'rect', 'target-date-' + kind, 'target-stage-' + stage.toLowerCase(), ...states),
            ], ['stroke', 'fill']).won;
            expect(paint().stroke).toBe('var(--rt-publishStageColors-' + stage + ')');
            expect(paint('target-overdue').stroke).toBe('var(--rt-color-due)');
            if (kind === 'marker') expect(paint('target-overdue').fill).toBe('none');
        }
    });

    it('hides idle Demo Library dots and keeps the active dots at the local validation size', () => {
        const demo = modalChain('theme-dark', ['ert-modal-shell--lg'], ['ert-demo-library']);
        const status = [...demo, cascadeNode('p', 'ert-modal-subtitle', 'ert-demo-library__status')];
        const busy = (...state: string[]) => [...status, cascadeNode('span', 'ert-demo-library__busy', ...state)];
        expect(cascade(busy('ert-hidden'), ['display']).won.display).toBe('none');
        expect(cascade(busy(), ['display']).won.display).toBe('inline-flex');
        const dot = (name: string) => cascadeNode('span', 'ert-' + name + '-dot');
        const size = ['width', 'height'];
        const small = cascade([...settings, dot('ai-local-validation')], size).won;
        expect(cascade([...busy(), dot('demo-library__busy')], size).won).toEqual(small);
        expect(small.width).toBe('var(--size-2-3)');
        expect(cascade([...settings, dot('ai-resolved-preview-busy')], size).won.width).toBe('8px');
    });

    it('keeps all three busy indicators still when reduced motion is enabled', () => {
        // The cascade helper includes media rules, so later animation shorthands must not restart the pulse.
        const demo = modalChain('theme-dark', ['ert-modal-shell--lg'], ['ert-demo-library']);
        for (const dot of ['ert-demo-library__busy-dot', 'ert-ai-local-validation-dot', 'ert-ai-resolved-preview-busy-dot']) {
            const root = dot.startsWith('ert-demo') ? demo : settings;
            expect(cascade([...root, cascadeNode('span', dot)], ['animation', 'opacity']).won)
                .toEqual({ animation: 'none', opacity: '0.75' });
        }
    });


    it('lets Share tab labels wrap while keeping warning counts together', () => {
        const tabs = [...settings, cascadeNode('div', 'ert-community-navigation'),
            cascadeNode('div', 'ert-mini-tabs', 'ert-community-tabs')];
        const tab = [...tabs, cascadeNode('button', 'ert-mini-tab')];
        expect(cascade(tab, ['flex-wrap', 'min-width', 'white-space']).won)
            .toEqual({ 'flex-wrap': 'wrap', 'min-width': '0', 'white-space': 'normal' });
        const props = ['color', 'white-space', 'background'];
        const count = cascade([...tab, cascadeNode('span', 'ert-community-tab-count')], props).won;
        expect(count['white-space']).toBe('nowrap');
        expect(count.color).toContain('var(--ert-alert-warning-color) 50%');
        expect(cascade([...settings, cascadeNode('span', 'ert-community-badge--warn')], props).won).toEqual(count);
    });

    it('wraps Community headers and keeps import actions aligned with the top of the heading', () => {
        for (const [section, alignment] of [['scene-text', 'center'], ['import', 'flex-start']]) {
            const header = cascadeNode('div', 'ert-community-' + section + '__header');
            expect(cascade([...settings, header], ['flex-wrap', 'align-items', 'justify-content']).won)
                .toEqual({ 'flex-wrap': 'wrap', 'align-items': alignment, 'justify-content': 'space-between' });
        }
    });


    it('keeps the active book shortcut and wheel on the shared panel controls', () => {
        const book = [...settings, cascadeNode('div', 'ert-community-book-header')];
        const shortcut = cascadeNode('button', 'ert-community-book-header__shortcut');
        expect(cascade([...book, shortcut], ['display', 'gap', 'font-size']).won).toEqual({
            display: 'inline-flex', gap: 'var(--ert-gap-xs)', 'font-size': 'var(--ert-control-font-size)',
        });
        const wheel = [...settings, cascadeNode('div', 'ert-community-wheel-card')];
        expect(cascade(wheel, ['border-radius', 'padding']).won)
            .toEqual({ 'border-radius': 'var(--ert-panel-radius)', padding: 'var(--ert-pad-md)' });
        expect(cascade([...wheel, cascadeNode('div', 'ert-community-wheel-card__text')], ['flex-direction', 'min-width']).won)
            .toEqual({ 'flex-direction': 'column', 'min-width': '0' });
    });

    it('sizes stacked Settings labels by content without changing horizontal rows', () => {
        // The cascade helper includes container rules. Horizontal rows must still use the fallback.
        const info = (section: string, ...classes: string[]) => cascade([
            ...settings, cascadeNode('div', section), cascadeNode('div', 'setting-item', ...classes),
            cascadeNode('div', 'setting-item-info'),
        ], ['--ert-setting-info-basis', 'flex']).won;
        for (const section of ['ert-community-policy', 'ert-community-scene-text', 'ert-community-import__list', 'ert-settings-core-content']) {
            expect(info(section)).toEqual({
                '--ert-setting-info-basis': 'auto', flex: '1 1 var(--ert-setting-info-basis, 240px)',
            });
        }
        for (const kind of ['setting-item-heading', 'mod-toggle', 'mod-action', 'mod-navigable', 'ert-working-pattern-row']) {
            expect(info('ert-settings-core-content', kind)['--ert-setting-info-basis']).toBeUndefined();
        }
        expect(info('mod-list')['--ert-setting-info-basis']).toBeUndefined();
        expect(cascade(settings, ['--ert-setting-info-basis']).won['--ert-setting-info-basis']).toBeUndefined();
    });

    it('keeps empty imports distinct from resumable transfer cards', () => {
        const empty = cascadeNode('div', 'ert-community-import__empty');
        const card = cascadeNode('div', 'setting-item', 'ert-community-transfer-card');
        const props = ['border-left-style', 'border-radius', 'padding'];
        expect(cascade([...settings, empty], props).won).toEqual({
            'border-left-style': 'dashed', 'border-radius': 'var(--ert-panel-radius)', padding: 'var(--ert-pad-lg) var(--ert-pad-md)',
        });
        expect(cascade([...settings, card], props).won).toEqual({
            'border-left-style': 'solid', 'border-radius': 'var(--ert-panel-radius)', padding: 'var(--ert-pad-sm) var(--ert-pad-md)',
        });
    });

    it('keeps long scenes and consent terms scrollable within their own limits', () => {
        const scene = modalChain('theme-dark', [], ['ert-scene-text-send', 'ert-has-modal-bar']);
        const terms = modalChain('theme-light', ['ert-modal--scene-release-consent'], ['ert-has-modal-bar']);
        const props = ['max-height', 'overflow-y', 'overscroll-behavior'];
        const scrolling = { 'overflow-y': 'auto', 'overscroll-behavior': 'contain' };
        expect(cascade([...scene, cascadeNode('div', 'ert-scene-release-preview')], props).won)
            .toEqual({ ...scrolling, 'max-height': '42vh' });
        expect(cascade([...terms, cascadeNode('ol', 'ert-release-terms')], props).won)
            .toEqual({ ...scrolling, 'max-height': '60vh' });
        for (const name of ['ert-scene-text-send', 'ert-bookFromCommunity']) {
            const root = modalChain('theme-light', [], [name, 'ert-has-modal-bar']);
            expect(cascade(root, ['gap']).won.gap).toBe('var(--ert-gap-md)');
            expect(cascade([...root, cascadeNode('div', 'ert-modal-actions')], ['position']).won.position).toBe('sticky');
        }
    });

    it('keeps the vault picker selection ring on the chosen choice card', () => {
        const picker = modalChain('theme-dark', [], [], ['ert-vault-picker']);
        const row = (...state: string[]) => cascade([...picker,
            cascadeNode('button', 'ert-modal-choice', 'ert-vault-picker__row', ...state),
        ], ['box-shadow', 'white-space']).won;
        expect(row()['white-space']).toBe('normal');
        expect(row()['box-shadow']).toBe('var(--ert-panel-shadow)');
        expect(row('is-chosen')['box-shadow']).toBe('0 0 0 1px var(--interactive-accent)');
    });

    it('rings the chosen Move or Add card in the destination subplot colour', () => {
        const cards = modalChain('theme-dark', [], ['ert-drag-confirm-modal'], ['ert-drag-confirm-choices']);
        const card = (...state: string[]) => cascade([...cards,
            cascadeNode('button', 'ert-modal-choice', 'ert-drag-confirm-choice', ...state),
        ], ['box-shadow', 'white-space']).won;
        expect(card()['white-space']).toBe('normal');
        expect(card()['box-shadow']).toBe('var(--ert-panel-shadow)');
        expect(card('is-chosen')['box-shadow']).toBe('0 0 0 1px var(--ert-confirm-accent, var(--interactive-accent))');
    });

    it('stacks the metadata label above its value and aligns the release count beside its title', () => {
        const summary = (name: string) => cascade([...settings, cascadeNode('summary', 'ert-community-' + name + '__summary')],
            ['display', 'gap', 'flex-direction', 'align-items', 'justify-content', 'list-style']).won;
        expect(summary('metadata')).toMatchObject({
            display: 'flex', 'flex-direction': 'column', gap: 'var(--ert-gap-2xs)', 'list-style': 'none',
        });
        expect(summary('released')).toMatchObject({
            display: 'flex', 'align-items': 'center', 'justify-content': 'space-between', gap: 'var(--ert-gap-sm)', 'list-style': 'none',
        });
        const disabled = [...settings, cascadeNode('label', 'ert-community-checkbox', 'is-disabled')];
        expect(cascade(disabled, ['cursor', 'opacity']).won).toEqual({ cursor: 'not-allowed', opacity: '0.55' });
    });

    it('reserves the Community warning edge for requests and waiting transfers', () => {
        const edge = (...classes: string[]) => cascade([...settings, cascadeNode('div', 'setting-item', ...classes)],
            ['border-left-width', 'border-left-color']).won;
        const warning = { 'border-left-width': '3px', 'border-left-color': 'var(--ert-alert-warning-color)' };
        expect(edge('ert-community-request')).toEqual(warning);
        expect(edge('ert-community-transfer-card', 'ert-community-transfer-card--waiting')).toEqual(warning);
        expect(edge('ert-community-released__item')).not.toMatchObject(warning);
    });

    it('wraps the Writing Goals summary alongside the shared heading and chevron icons', () => {
        const summary = [...settings, cascadeNode('details', 'ert-goals-stats-details'), cascadeNode('summary', 'ert-goals-stats-summary')];
        expect(cascade([...summary, cascadeNode('span', 'ert-goals-stats-summary__copy')], ['flex-wrap', 'align-items']).won)
            .toEqual({ 'flex-wrap': 'wrap', 'align-items': 'baseline' });
        const heading = cascadeNode('span', 'ert-setting-heading-icon', 'ert-goals-stats-summary__icon');
        const toggle = cascadeNode('button', 'ert-iconBtn', 'ert-goals-stats-summary__chevron');
        const icon = (node: typeof heading) => cascade([...summary, node, cascadeNode('svg', 'svg-icon')], ['width', 'height']).won;
        expect(icon(heading)).toEqual({ width: '100%', height: '100%' });
        expect(icon(toggle)).toEqual({ width: '16px', height: '16px' });
    });

    it('matches goal metrics to the card status while preserving independent session and stage colors', () => {
        for (const [state, tone, color] of [['met', 'goal', 'var(--text-success)'], ['missed', 'warning', 'var(--ert-alert-warning-color)']]) {
            const card = [...settings, cascadeNode('div', 'ert-goals-stat-card', 'ert-goals-stat-card--' + state)];
            expect(cascade(card, ['flex-direction', '--ert-goals-card-accent']).won)
                .toEqual({ 'flex-direction': 'column', '--ert-goals-card-accent': color });
            const metric = (kind: string) => cascade([...card, cascadeNode('div', 'ert-goals-stat', 'ert-goals-stat--' + kind)],
                ['--ert-goals-stat-accent']).won['--ert-goals-stat-accent'];
            expect(metric(tone)).toBe('var(--ert-goals-card-accent)');
            expect(metric('interactive')).toBe('var(--interactive-accent)');
            const stage = [...card, cascadeNode('span', 'ert-goals-stage-pill')];
            expect(cascade(stage, ['--ert-goals-stage-accent']).won['--ert-goals-stage-accent']).toBe('var(--text-muted)');
            expect(cascade([...stage, cascadeNode('span', 'ert-goals-stage-pill__value')], ['font-weight']).won['font-weight']).toBe('700');
        }
    });

    it('stacks session history in Settings and uses host spacing for the compact timeline rows', () => {
        const preview = [...settings, cascadeNode('div', 'ert-session-log-list'), cascadeNode('div', 'ert-session-log-row')];
        const panel = [cascadeNode('div', 'ert-timeline-session-panel'),
            cascadeNode('div', 'ert-session-log-list', 'ert-session-log-list--compact')];
        const compact = [...panel, cascadeNode('div', 'ert-session-log-row', 'ert-session-log-row--compact')];
        expect(cascade(preview, ['flex-direction', 'gap']).won).toEqual({ 'flex-direction': 'column', gap: 'var(--ert-gap-xs)' });
        expect(cascade([...preview, cascadeNode('div', 'ert-session-log-row__head')], ['flex-wrap']).won['flex-wrap']).toBe('wrap');
        expect(cascade(panel, ['gap']).won.gap).toBe('var(--size-4-2)');
        expect(cascade(compact, ['flex-direction', 'gap']).won).toEqual({ 'flex-direction': 'row', gap: 'var(--size-4-2)' });
    });

    it('shares the session mode palette between preview labels and compact dots', () => {
        const modes = { drafting: 'blue', revising: 'purple', editing: 'orange', planning: 'cyan' };
        for (const [mode, color] of Object.entries(modes)) {
            const row = { ...cascadeNode('div', 'ert-session-log-row'), attributes: { 'data-mode': mode } };
            const ink = cascade([row], ['--_session-ink']).won['--_session-ink'];
            expect(ink).toBe('var(--color-' + color + ')');
        }
        const label = cascadeNode('span', 'ert-session-log-row__mode');
        const dot = cascadeNode('span', 'ert-session-log-row__mode-dot');
        expect(cascade([label], ['color']).won.color).toBe('var(--_session-ink, var(--text-accent))');
        expect(cascade([dot], ['background']).won.background).toBe('var(--_session-ink, var(--text-faint))');
    });

    it('shares wizard card spacing while keeping the layout grid adaptive and the chooser actions hidden', () => {
        const root = modalChain('theme-light', ['ert-style-wizard-modal'], ['ert-style-wizard', 'is-choosing']);
        const grid = [...root, cascadeNode('div', 'ert-style-wizard__archetype-grid')];
        expect(cascade(grid, ['grid-template-columns']).won['grid-template-columns']).toBe('repeat(auto-fit, minmax(165px, 1fr))');
        const card = [...grid, cascadeNode('button', 'ert-style-wizard__archetype-card')];
        expect(cascade(card, ['display', 'flex-direction', 'gap', 'height']).won)
            .toEqual({ display: 'flex', 'flex-direction': 'column', gap: 'var(--ert-gap-xs)', height: 'auto' });
        for (const cls of ['ert-style-wizard__col-left', 'ert-style-wizard__actions-left', 'mod-cta']) {
            expect(cascade([...root, cascadeNode('div', cls)], ['display']).won.display).toBe('none');
        }
    });

    it('allows compact wizard fields to wrap but keeps the font menu together', () => {
        const panel = modalChain('theme-dark', ['ert-style-wizard-modal'], ['ert-style-wizard'], ['ert-style-wizard__active-panel']);
        const row = (kind: string) => [...panel, cascadeNode('div', 'ert-style-wizard__field-row', 'ert-style-wizard__field-row--' + kind)];
        const value = cascadeNode('div', 'ert-style-wizard__field-value');
        expect(cascade(row('compact'), ['flex-wrap', 'gap', 'justify-content']).won)
            .toEqual({ 'flex-wrap': 'wrap', gap: 'var(--ert-gap-md)', 'justify-content': 'flex-start' });
        expect(cascade([...row('compact'), value], ['flex-wrap']).won['flex-wrap']).toBe('wrap');
        expect(cascade([...row('font'), value], ['flex-wrap', 'flex']).won).toEqual({ 'flex-wrap': 'nowrap', flex: '0 0 auto' });
    });

    it('stacks validation messages and distinguishes style errors from warnings', () => {
        const list = modalChain('theme-light', ['ert-style-wizard-modal'], ['ert-style-wizard'],
            ['ert-style-wizard__preview'], ['ert-style-wizard__validation'], ['ert-style-wizard__validation-list']);
        expect(cascade(list, ['display', 'flex-direction', 'gap']).won)
            .toEqual({ display: 'flex', 'flex-direction': 'column', gap: 'var(--ert-gap-xs)' });
        const color = (kind: string) => cascade([...list, cascadeNode('div', 'ert-style-wizard__validation-' + kind)], ['color']).won.color;
        expect(color('error')).toBe('var(--text-error)');
        expect(color('warning')).toBe('var(--text-warning, var(--text-muted))');
    });

    it('keeps both PDF footers pinned and the LaTeX source independently scrollable', () => {
        for (const name of ['ert-style-wizard', 'ert-latex-preview']) {
            const root = modalChain('theme-dark', [name + '-modal'], [name, 'ert-has-modal-bar']);
            const footer = [...root, cascadeNode('div', 'ert-modal-actions', name + '__actions')];
            expect(cascade(footer, ['display', 'position', 'bottom', 'justify-content', 'gap']).won)
                .toEqual({ display: 'flex', position: 'sticky', bottom: '0', 'justify-content': 'flex-end', gap: 'var(--ert-gap-sm)' });
        }
        const viewer = modalChain('theme-dark', ['ert-latex-preview-modal'], ['ert-latex-preview']);
        expect(cascade([...viewer, cascadeNode('pre', 'ert-latex-preview__pre')], ['overflow', 'white-space', 'font-family', 'max-height']).won)
            .toEqual({ overflow: 'auto', 'white-space': 'pre', 'font-family': 'var(--font-monospace)', 'max-height': '60vh' });
    });

    it('keeps margin inputs in the four arms of the grid when the binding labels change', () => {
        const grid = modalChain('theme-dark', ['ert-style-wizard-modal'], ['ert-style-wizard'], ['ert-style-wizard__margin-cross']);
        const cell = (side: string) => [...grid, cascadeNode('div', 'ert-style-wizard__margin-cell', 'ert-style-wizard__margin-cell--' + side)];
        expect(['top', 'left', 'center', 'right', 'bottom'].map(side => cascade(cell(side), ['grid-area']).won['grid-area']))
            .toEqual(['1 / 2', '2 / 1', '2 / 2', '2 / 3', '3 / 2']);
        const input = cascadeNode('input', 'ert-input', 'ert-style-wizard__margin-input');
        expect(cascade([...cell('left'), input], ['width']).won.width).toBe('70px');
    });

    it('shares diagram stacks but preserves the spine and the shortened final lines of a spread', () => {
        const wizard = modalChain('theme-light', ['ert-style-wizard-modal'], ['ert-style-wizard']);
        const prefix = 'ert-style-wizard__preset-';
        for (const kind of ['header-body', 'folio-body', 'scene-lines']) {
            const body = [...wizard, cascadeNode('div', prefix + kind)];
            expect(cascade(body, ['display', 'flex-direction', 'gap']).won)
                .toEqual({ display: 'flex', 'flex-direction': 'column', gap: 'var(--ert-gap-xs)' });
        }
        const bar = cascadeNode('div', prefix + 'line-bar');
        const spread = cascadeNode('div', prefix + 'header-body', prefix + 'header-body--two-page');
        expect(cascade([...wizard, cascadeNode('div', prefix + 'lines'), bar], ['width']).won.width).toBe('60%');
        const last = cascade([...wizard, spread, bar], ['width', 'height', 'background']).won;
        expect(last).toMatchObject({ width: '100%', height: '1px' });
        expect(last.background).toContain('transparent 36% 54%');
    });

    it('distinguishes font setup information from missing system fonts and keeps the Settings action styling', () => {
        const row = (state: string) => [...settings, cascadeNode('div', 'ert-layout-font-status', 'ert-layout-font-status--' + state)];
        const badge = cascadeNode('span', 'ert-layout-font-status-badge');
        const color = (state: string) => cascade([...row(state), badge], ['color']).won.color;
        expect(color('pending')).toBe('var(--text-muted)');
        expect(color('from-computer')).toBe('var(--text-muted)');
        expect(color('needs-system')).toBe('var(--ert-alert-warning-color)');
        const install = [...row('needs-system'), cascadeNode('button', 'ert-layout-font-install', 'ert-link-accent')];
        expect(cascade(install, ['font-size', 'border-radius', 'color']).won).toEqual({
            'font-size': 'var(--ert-control-font-size)', 'border-radius': 'var(--ert-control-radius)', color: 'var(--ert-accent)',
        });
    });

    it('keeps the default page margin and line gap on the preview itself', () => {
        const preset = (kind: string, variant: string, property: string) => {
            const base = 'ert-style-wizard__preset-' + kind;
            const node = cascadeNode('div', base, ...(variant ? [base + '--' + variant] : []));
            return cascade([...manuscript, node], [property]).won[property];
        };
        expect(preset('page', '', 'padding')).toBe('var(--_preset-margin)');
        expect(['compact', '', 'airy'].map(v => preset('page', v, '--_preset-margin'))).toEqual([
            'var(--ert-gap-2xs)', 'var(--ert-gap-tight)', 'var(--ert-gap-cozy)',
        ]);
        expect(['tight', '', 'airy'].map(v => preset('lines', v, 'gap'))).toEqual([
            'var(--ert-gap-3xs)', 'var(--ert-gap-xs)', 'var(--ert-gap-cozy)',
        ]);
    });

    it('hides overflow characters and subplots until their shared button reveals them', () => {
        const panel = [cascadeNode('div', 'ert-timetable'), cascadeNode('div', 'ert-timetable-panels'),
            cascadeNode('div', 'ert-timetable-panels__panel', 'is-scene')];
        for (const part of ['character', 'subplot']) {
            const chip = cascadeNode('span', 'ert-timetable-panels__' + part);
            const hidden = { ...chip, attributes: { hidden: '' } };
            expect(cascade([...panel, hidden], ['display']).won.display).toBe('none');
            expect(cascade([...panel, { ...chip, attributes: {} }], ['display']).won.display).not.toBe('none');
        }
        const more = cascadeNode('button', 'ert-timetable-panels__characters-more');
        expect(cascade([...panel, more], ['font-size', 'min-height', 'box-shadow']).won).toEqual({
            'font-size': 'var(--ert-control-font-size)', 'min-height': '24px', 'box-shadow': 'none',
        });
    });

    it('preserves scene line breaks, beat wrapping and the shorter sketch preview', () => {
        const table = cascadeNode('div', 'ert-timetable');
        const text = (tag: string, part: string) => cascade([table, cascadeNode(tag, 'ert-timetable-panels__' + part)],
            ['white-space', 'line-height', 'max-height', 'overflow-wrap']).won;
        const prose = { 'white-space': 'pre-wrap', 'line-height': '1.5' };
        expect(text('button', 'synopsis')).toEqual(prose);
        expect(text('div', 'purpose')).toEqual({ ...prose, 'overflow-wrap': 'anywhere' });
        expect(text('div', 'preview')).toEqual({ 'white-space': 'pre-wrap', 'max-height': '5em' });
    });

    it('aligns the image focus sliders and keeps vertical input direction independent of locale', () => {
        const frame = [...modalChain('theme-dark', [], []), cascadeNode('div', 'ert-panel-focus-frame')];
        for (const axis of ['horizontal', 'vertical']) {
            const label = cascadeNode('label', 'ert-panel-focus-' + axis);
            expect(cascade([...frame, label], ['display', 'align-items']).won).toEqual({ display: 'flex', 'align-items': 'center' });
        }
        const vertical = [...frame, cascadeNode('label', 'ert-panel-focus-vertical'), cascadeNode('input')];
        expect(cascade(vertical, ['writing-mode', 'direction']).won).toEqual({ 'writing-mode': 'vertical-lr', direction: 'ltr' });
    });

    it('keeps rail caps widest and gives the current paragraph priority over hover', () => {
        const tick = (...state: string[]) => cascade([
            cascadeNode('div', 'ert-timetable'), cascadeNode('div', 'ert-timetable-panels__reader-rail'),
            cascadeNode('div', 'ert-timetable-panels__reader-rail-tick', ...state),
        ], ['width', 'height', 'background', 'opacity']).won;
        expect(tick('is-dialogue')).toMatchObject({ width: '10px', opacity: '.6' });
        expect(tick('is-long', 'is-read', 'is-hovered')).toMatchObject({
            width: '14px', opacity: '1', background: 'var(--text-normal)',
        });
        const current = tick('is-dialogue', 'is-current', 'is-hovered');
        expect(current).toEqual({ width: '14px', height: '3px', opacity: '1', background: 'var(--ert-reader-rail-color)' });
        expect(tick('is-current', 'is-cap')).toEqual({ ...current, width: '18px' });
    });

    it('keeps the Outline act target larger than its icon without resizing the scene insert', () => {
        const panels = [cascadeNode('div', 'ert-timetable'), cascadeNode('div', 'ert-timetable-panels', 'is-outline')];
        const act = [...panels, cascadeNode('h3', 'ert-timetable-panels__group', 'is-act'),
            cascadeNode('button', 'ert-outline-act-insert', 'clickable-icon')];
        const size = ['width', 'height'];
        expect(cascade(act, size).won).toEqual({ width: '36px', height: '36px' });
        expect(cascade([...act, cascadeNode('svg', 'svg-icon')], size).won).toEqual({ width: '24px', height: '24px' });
        expect(cascade([...panels, cascadeNode('button', 'ert-outline-insert', 'clickable-icon')], size).won).toEqual({});
    });

    it('keeps the Outline import list scrollable and preserves line breaks in its previews', () => {
        const list = [...modalChain('theme-dark', [], []), cascadeNode('div', 'ert-stack', 'ert-outline-import-list')];
        expect(cascade(list, ['flex-direction', 'max-height', 'overflow-y']).won).toEqual({
            'flex-direction': 'column', 'max-height': '25vh', 'overflow-y': 'auto',
        });
        const row = [...list, cascadeNode('div', 'ert-outline-import-row')];
        expect(cascade(row, ['border-left-color']).won['border-left-color']).toBe('var(--ert-panel-border)');
        const details = [...row, cascadeNode('div', 'ert-outline-import-details')];
        const preview = cascadeNode('div', 'ert-outline-import-preview');
        expect(cascade([...details, preview], ['white-space']).won['white-space']).toBe('pre-wrap');
        const editor = [...details, cascadeNode('details'), cascadeNode('textarea', 'ert-outline-import-editor')];
        expect(cascade(editor, ['width', 'resize']).won).toEqual({ width: '100%', resize: 'vertical' });
    });

    it('keeps the chapter toggle and Read button aligned with separate visibility', () => {
        const chapter = [cascadeNode('tr', 'ert-timetable__chapter'), cascadeNode('td'),
            cascadeNode('div', 'ert-timetable__chapter-line')];
        const button = (part: string) => cascade([...chapter, cascadeNode('button', 'ert-timetable__chapter-' + part)],
            ['display', 'height', 'opacity', 'background', 'color']).won;
        const shared = { display: 'inline-flex', height: 'auto', background: 'transparent' };
        expect(button('toggle')).toEqual({ ...shared, color: 'var(--text-normal)' });
        expect(button('read')).toEqual({ ...shared, color: 'var(--ert-iconBtn-color)', opacity: '0' });
    });

    it('supplies panel tokens to both time-reference popovers outside the modal scope', () => {
        const tokens = ['--ert-panel-border', '--ert-control-font-size'];
        const panel = cascade([cascadeNode('div', 'ert-ui')], tokens).won;
        for (const flags of [[], ['is-choosing']]) {
            const popover = cascadeNode('div', 'ert-time-reference-popover', ...flags);
            expect(cascade([popover], [...tokens, 'pointer-events', 'font-size']).won).toEqual({
                ...panel, 'pointer-events': 'auto', 'font-size': 'var(--ert-control-font-size)',
            });
            const row = cascadeNode(flags.length ? 'button' : 'div', 'ert-time-reference-popover__row');
            const passage = cascadeNode('div', 'ert-time-reference-popover__passage');
            expect(cascade([popover, row, passage], ['white-space', '-webkit-line-clamp']).won)
                .toEqual({ 'white-space': 'normal', '-webkit-line-clamp': '2' });
        }
    });

    it('keeps time-reference dates tabular and highlights only the selected row', () => {
        const row = (...state: string[]) => cascadeNode('tr', 'ert-time-reference-row', ...state);
        expect(cascade([row()], ['background']).won).toEqual({});
        expect(cascade([row('is-reference-selected')], ['background']).won.background)
            .toBe('var(--background-modifier-hover)');
        const date = [row(), cascadeNode('td'), cascadeNode('button', 'ert-time-reference-open'),
            cascadeNode('span', 'ert-time-reference-date')];
        expect(cascade(date, ['font-variant-numeric']).won['font-variant-numeric']).toBe('tabular-nums');
    });

    it('keeps the linked wash above selection and the closed pick arrow hidden', () => {
        const pick = (states: string[]) => [
            cascadeNode('div', 'ert-timetable'), cascadeNode('table', 'ert-timetable__table'),
            cascadeNode('tbody'), cascadeNode('tr', 'ert-timetable__row', 'is-scene', ...states),
            cascadeNode('td', 'ert-timetable__pick'),
        ];
        const selected = pick(['is-selected']);
        expect(cascade(selected, ['background']).won.background).toBe('var(--background-modifier-active-hover)');
        expect(cascade(pick(['is-selected', 'is-linked']), ['background']).won.background)
            .toContain('var(--ert-timetable-link-color');
        const arrow = cascadeNode('span', 'ert-timetable__pick-icon');
        expect(cascade([...selected, arrow], ['display']).won.display).toBe('none');
    });

    it('keeps day headings in mixed case and aligns the Gap and running time digits', () => {
        const table = [cascadeNode('div', 'ert-timetable'), cascadeNode('table', 'ert-timetable__table')];
        const heading = (...flags: string[]) => cascade([...table, cascadeNode('tbody'),
            cascadeNode('tr', 'ert-timetable__act', ...flags), cascadeNode('td')], ['text-transform']).won;
        expect(heading()['text-transform']).toBe('uppercase');
        expect(heading('is-day')['text-transform']).toBe('none');
        const header = cascadeNode('th', 'ert-timetable__prop-head', 'is-micro');
        const cell = cascadeNode('td', 'ert-timetable__micro');
        for (const node of [header, cell]) {
            expect(cascade([...table, node], ['color', 'font-variant-numeric']).won).toEqual({
                color: 'var(--text-muted)', 'font-variant-numeric': 'tabular-nums',
            });
        }
    });

    it('keeps every word-count tier color even above twice the median', () => {
        const colors = { empty: 'text-faint', sketchy: 'color-orange', medium: 'color-blue', substantive: 'color-green' };
        for (const [tier, color] of Object.entries(colors)) {
            const bar = cascadeNode('span', 'ert-timetable__words-bar', 'is-tier-' + tier, 'is-over');
            const fill = cascadeNode('span', 'ert-timetable__words-fill');
            expect(cascade([bar, fill], ['background']).won.background).toBe('var(--' + color + ')');
        }
    });

    it('shares overdue and falling score ink without changing rising or unscored beats', () => {
        const ink = (part: string, ...state: string[]) =>
            cascade([cascadeNode('span', 'ert-timetable__' + part, ...state)], ['color']).won.color;
        expect(ink('progress-overdue')).toBe('var(--text-error)');
        expect(ink('due', 'is-late')).toBe(ink('progress-overdue'));
        expect(ink('gossamer-delta', 'is-down')).toBe(ink('progress-overdue'));
        expect(ink('gossamer-delta', 'is-up')).toBe('var(--text-success)');
        expect(ink('gossamer', 'is-empty')).toBe('var(--text-faint)');
    });

    it('preserves the sketch stroke and tooltip targets on a Canvas card with subplots', () => {
        const card = cascadeNode('div', 'ert-canvas-story-card', 'is-sketch', 'has-subplot');
        expect(cascade([card], ['border-left-style', 'border-left-width', 'border-left-color', '--ert-gap-sm']).won).toEqual({
            'border-left-style': 'dashed', 'border-left-width': '5px', 'border-left-color': 'var(--ert-canvas-subplot)', '--ert-gap-sm': '8px',
        });
        const marker = (part: string) => cascade([card, cascadeNode('span', 'ert-canvas-story-card__' + part)],
            ['width', 'height', 'border-radius', 'pointer-events', 'top', 'right']).won;
        expect(marker('subplot')).toMatchObject({ width: '10px', height: '10px', 'border-radius': '50%', 'pointer-events': 'auto' });
        expect(marker('subplot-more')['pointer-events']).toBe('auto');
        expect(marker('overdue')).toMatchObject({ top: 'var(--ert-gap-sm)', right: 'var(--ert-gap-sm)', 'pointer-events': 'auto' });
    });

    it('hides the decorative watermark only while the drawer is open', () => {
        const mark = (...state: string[]) => cascade([
            cascadeNode('div', 'ert-timetable'), cascadeNode('div', 'ert-timetable-panels'),
            cascadeNode('div', 'ert-timetable-panels__panel', ...state),
            cascadeNode('span', 'ert-timetable-panels__watermark'),
        ], ['display', 'pointer-events']).won;
        expect(mark('is-sketch')).toEqual({ 'pointer-events': 'none' });
        expect(mark('is-beat')).toEqual(mark('is-sketch'));
        expect(mark('is-sketch', 'has-drawer').display).toBe('none');
    });

    it('shares move and note surfaces while keeping long filenames and history arrows distinct', () => {
        const note = modalChain('theme-light', [], ['ert-drag-confirm-modal', 'ert-timeline-note-drop']);
        const move = modalChain('theme-dark', [], ['ert-drag-confirm-modal']);
        const part = (name: string) => cascadeNode('div', 'ert-drag-confirm-' + name);
        const paint = ['border-left-color', 'border-radius', 'background'];
        const surface = cascade([...note, part('impact-card')], paint).won;
        expect(surface).toEqual({
            'border-left-color': 'var(--ert-panel-border)', 'border-radius': 'var(--ert-control-radius)', background: 'var(--background-secondary)',
        });
        expect(cascade([...move, part('history-item')], paint).won).toEqual(surface);
        expect(cascade([...note, part('impact-text'), part('impact-value')], ['overflow-wrap']).won['overflow-wrap']).toBe('anywhere');
        const arrow = (name: string) => cascade([...move, part(name), cascadeNode('span', 'ert-drag-confirm-inline-icon')], ['width']).won.width;
        expect(arrow('history-summary')).toBe('14px');
        expect(arrow('row-text')).toBe('20px');
    });

    it('keeps Sketch actions in Outline and uses a two-column bar only in the card', () => {
        const drawer = (mode: string, part: string) => cascade([
            cascadeNode('div', 'ert-timetable'),
            cascadeNode('div', 'ert-timetable-panels', mode),
            cascadeNode('div', 'ert-timetable-panels__panel', 'is-sketch', 'has-drawer'),
            cascadeNode('div', 'ert-timetable__drawer-row'),
            cascadeNode('div', 'ert-timetable__drawer'),
            cascadeNode('div', 'ert-timetable__drawer-' + part),
        ], ['display']).won.display;
        expect(drawer('is-large', 'bar')).toBe('grid');
        expect(drawer('is-large', 'actions')).toBe('none');
        expect(drawer('is-outline', 'bar')).toBe('flex');
        expect(drawer('is-outline', 'actions')).toBe('flex');
    });

    it('fills selected Sketch swatches while leaving planned rings hollow', () => {
        const swatch = (...state: string[]) => cascade([
            cascadeNode('button', 'ert-timetable__drawer-ring', ...state),
            cascadeNode('span', 'ert-timetable__drawer-ring-swatch'),
        ], ['background', 'box-shadow']).won;
        const planned = cascade([cascadeNode('span', 'ert-timetable__ring', 'is-planned')],
            ['background', 'box-shadow']).won;
        expect(planned.background).toBe('transparent');
        expect(swatch()).toEqual(planned);
        expect(swatch('is-on').background).toBe('var(--ert-timetable-ring)');
    });

    it('uses the modal bar insets and keeps the Color Key list scrollable', () => {
        const root = modalChain('theme-dark', ['ert-modal-shell--md'], ['ert-color-key-editor', 'ert-has-modal-bar']);
        expect(cascade(root, ['padding', 'gap']).won).toEqual({
            padding: '0 var(--ert-modal-inset)', gap: 'var(--ert-gap-md)',
        });
        const list = [...root, cascadeNode('div', 'ert-stack', 'ert-color-key-editor__form'),
            cascadeNode('div', 'ert-color-key-editor__list')];
        expect(cascade(list, ['overflow-y', 'border-left-color']).won).toEqual({
            'overflow-y': 'auto', 'border-left-color': 'var(--ert-panel-border)',
        });
    });

    it('aligns both Formatting Key grids to the legend icon while keeping different columns', () => {
        const key = cascadeNode('div', 'ert-timeline-legend', 'ert-timetable-key', 'ert-format-key');
        const grid = (row: typeof key) => cascade([key, row], ['display', 'grid-template-columns']).won;
        expect(grid(cascadeNode('button', 'ert-format-key__row', 'clickable-icon'))).toEqual({
            display: 'grid', 'grid-template-columns': 'var(--ert-iconBtn-size) minmax(0, 1fr) auto 76px',
        });
        expect(grid(cascadeNode('div', 'ert-format-key__choices'))).toEqual({
            display: 'grid', 'grid-template-columns': 'var(--ert-iconBtn-size) auto minmax(0, 1fr)',
        });
    });

    it('provides the same small offsets on both card roots without the modal scope', () => {
        const steps = ['--ert-card-space-xs', '--ert-card-space-sm', '--ert-card-space-md'];
        for (const name of ['ert-timetable', 'ert-canvas-story-card']) {
            const root = cascadeNode('div', name);
            const values = cascade([root], steps).won;
            expect(steps.map(step => values[step])).toEqual(['3px', '5px', '7px']);
        }
    });

    it('preserves the amber and red cache expiry states separately from fresh', () => {
        const pill = (state: string) => cascade([
            cascadeNode('span', 'ert-inquiry-engine-pill', 'is-' + state),
        ], ['background', 'color', 'border-left-color']).won;
        expect(pill('ttl-soon').color).toBe('rgb(196, 134, 21)');
        expect(pill('ttl-soon')).toEqual(pill('primed'));
        expect(pill('ttl-expiring').color).toBe('rgb(176, 30, 40)');
        expect(pill('ttl-expiring')).toEqual(pill('miss'));
        expect(pill('ttl-fresh').color).toBe('rgb(37, 99, 175)');
    });

    it('keeps chapter and scene preview geometry shared and their type sizes distinct', () => {
        for (const [kind, size] of [['chapter', '0.62rem'], ['scene', '0.7rem']]) {
            const prefix = 'ert-style-wizard__preset-' + kind;
            const body = [...manuscript, cascadeNode('div', prefix + '-body')];
            expect(cascade(body, ['width', 'min-height', 'justify-content']).won).toEqual({
                width: '80px', 'min-height': '56px', 'justify-content': 'center',
            });
            expect(cascade([...body, cascadeNode('div', prefix + '-num')], ['font-size']).won['font-size']).toBe(size);
        }
    });

    it('marks overdue dates under the single Settings root', () => {
        const date = cascadeNode('input', 'ert-setting-input-overdue');
        const result = cascade([...settings, date], ['border-left-color']);
        expect(result.won['border-left-color']).toBe('var(--rt-color-due)');
    });

    it('keeps page geometry and type identical in both previews', () => {
        for (const root of [settings, manuscript]) {
            const page = [...root, cascadeNode('div', 'ert-layout-page', 'is-right')];
            expect(cascade(page, ['width', 'height', '--_picto-font-size']).won).toEqual({
                width: '86px', height: '118px', '--_picto-font-size': '7.5px',
            });
            const header = [...page, cascadeNode('div', 'ert-layout-page-header'),
                cascadeNode('span', 'ert-layout-page-hdr-right')];
            expect(cascade(header, ['font-size', 'margin-left']).won).toEqual({
                'font-size': 'var(--_picto-font-size)', 'margin-left': 'auto',
            });
        }
    });

    it('keeps the smaller feature labels and warning border local to the dialog', () => {
        const label = cascadeNode('span', 'ert-layout-feature-label');
        const warning = cascadeNode('div', 'ert-layout-spread', 'ert-layout-spread--warning');
        const page = cascadeNode('div', 'ert-layout-page');
        const font = (root: typeof settings) => cascade([...root, label], ['font-size']).won['font-size'];
        const border = (root: typeof settings) =>
            cascade([...root, warning, page], ['border-left-color']).won['border-left-color'];
        expect(font(settings)).toBe('0.74rem');
        expect(font(manuscript)).toBe('0.72rem');
        expect(border(settings)).toContain('var(--background-modifier-border)');
        expect(border(manuscript)).toBe('var(--ert-alert-warning-color)');
    });
});
