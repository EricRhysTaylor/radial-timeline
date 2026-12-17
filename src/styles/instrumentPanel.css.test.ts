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

    it('overrides stage colors on overdue targets without filling the marker', () => {
        for (const kind of ['tick', 'marker']) {
            const paint = (...states: string[]) => cascade([
                cascadeNode('div', 'radial-timeline-container'),
                cascadeNode('svg', 'radial-timeline-svg'),
                cascadeNode(kind === 'tick' ? 'line' : 'rect', 'target-date-' + kind, 'target-stage-house', ...states),
            ], ['stroke', 'fill']).won;
            expect(paint().stroke).toBe('var(--rt-publishStageColors-House)');
            expect(paint('target-overdue').stroke).toBe('var(--rt-color-due)');
            if (kind === 'marker') expect(paint('target-overdue').fill).toBe('none');
        }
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
        expect(border(manuscript)).toBe('var(--ert-spread-warning)');
    });
});
