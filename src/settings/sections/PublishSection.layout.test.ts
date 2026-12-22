import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { cascade, cascadeNode } from '../../../tests/helpers/cssCascade';

describe('Publish settings Book Pages row layout', () => {
    const source = readFileSync(resolve(process.cwd(), 'src/settings/sections/PublishSection.ts'), 'utf8');
    const css = readFileSync(resolve(process.cwd(), 'src/styles/rt-ui.css'), 'utf8');

    it('keeps Book Pages title and badges inside a single responsive row cell', () => {
        expect(source).toContain("createDiv({ cls: 'ert-matter-preview-main' })");
        expect(source).toContain("main.createEl('a', {");
        expect(source).toContain("main.createSpan({ cls: 'ert-matter-preview-link'");
        expect(source).toContain("main.createDiv({ cls: 'ert-matter-preview-badges' })");
        expect(source).toContain("dMain.createDiv({ cls: 'ert-matter-preview-badges' })");
    });

    const panel = [
        cascadeNode('div', 'ert-ui', 'ert-scope--settings'),
        cascadeNode('div', 'ert-publish-panel')
    ];

    it('keeps the handle and checkbox columns when the title and badges stack', () => {
        const row = [...panel, cascadeNode('div', 'ert-matter-preview-row')];
        const main = [...row, cascadeNode('div', 'ert-matter-preview-main')];
        const grid = ['display', 'grid-template-columns'];
        // The cascade helper applies container queries, so also check the wide layout.
        expect(css).toMatch(/\.ert-matter-preview-main \{[^}]*grid-template-columns: minmax\(0, 1fr\) auto;/);
        expect(cascade(row, grid).won).toEqual({ display: 'grid', 'grid-template-columns': 'auto auto minmax(0, 1fr)' });
        expect(cascade(main, grid).won).toEqual({ display: 'grid', 'grid-template-columns': 'minmax(0, 1fr)' });
    });

    it('keeps the full inline editor resizable outside the two-line preview', () => {
        const field = cascadeNode('div', 'ert-bookmeta-matter-row');
        const editor = cascadeNode('textarea', 'ert-bookmeta-matter-value', 'ert-bookmeta-inline-input', 'ert-bookmeta-inline-input--textarea');
        const properties = ['width', 'min-width', 'min-height', 'resize', '-webkit-line-clamp'];
        expect(cascade([...panel, field, editor], properties).won).toEqual({
            width: '100%', 'min-width': '0', 'min-height': '76px', resize: 'vertical'
        });
    });

    it('starts Description and Source on the same column as Title, Subtitle and Author', () => {
        const root = [cascadeNode('div', 'ert-ui', 'ert-scope--settings', 'ert-settings-root'), cascadeNode('div', 'ert-publish-panel')];
        const grid = ['display', 'grid-template-columns'];
        const columns = { display: 'grid', 'grid-template-columns': 'minmax(6rem, 34%) minmax(0, 1fr) auto' };
        const title = [...root, cascadeNode('div', 'ert-bookmeta-primary-field')];
        const description = [...root, cascadeNode('div', 'setting-item', 'ert-bookmeta-primary-field')];
        const sourceRow = [...root, cascadeNode('div', 'ert-bookmeta-source-row')];
        for (const row of [title, description, sourceRow]) expect(cascade(row, grid).won).toEqual(columns);
        const control = [...description, cascadeNode('div', 'setting-item-control')];
        // No margin-left: auto from the shared Settings rows, which pushed the box to the far right.
        expect(cascade(control, ['grid-column', 'margin-left']).won).toEqual({ 'grid-column': '2 / -1' });
        const publicName = readFileSync(resolve(process.cwd(), 'src/settings/sections/publish/publicName.ts'), 'utf8');
        expect(publicName).toMatch(/descriptionDesc'\)\)\s*\.setClass\('ert-bookmeta-primary-field'\)/);
    });

    it('keeps tool detection in Paths and the book setup action in Export tools', () => {
        expect(source).toContain('const pandocSetting = new Setting(paths)');
        expect(source).toContain("button.setButtonText(t('ui.publishSection.autoLocateButton'))");
        expect(source).not.toContain('systemConfigHeading.controlEl.prepend(locate)');
        expect(source).toContain('new ButtonComponent(setupAction.controlEl)');
        // A missing Pandoc or LaTeX opens Paths with Auto locate focused
        // (behaviour tested in publishingProgress.test.ts).
        expect(source).toContain('autoLocateButtonEl = button.buttonEl;');
        expect(source).toContain('const revealUi = (): PublishRevealUi => ({ activate, paths, autoLocate: autoLocateButtonEl });');
        expect(source).toContain('revealSetupProblem(problem, revealUi())');
        expect(source).toContain('.onclick = () => showProblem(problem);');
        expect(source).not.toContain('activate(issue.workspace)');
    });

    it('shows page guidance and roles as text, not only in tooltips', () => {
        expect(source).not.toContain('setTooltip(label, [fieldDef.guidance, fieldDef.caption]');
        expect(source).toMatch(/cls: 'setting-item-description',\s*text: \[fieldDef\.guidance, fieldDef\.caption\]/);
        expect(source).toContain("if (page.role) badges.createSpan({ cls: 'ert-matter-preview-badge', text: formatRoleLabel(page.role) });");
        expect(source).not.toContain('text: readiness.label');
    });

    it('keeps the move arrows in one column at the row end, whatever the badges', () => {
        expect(source).toMatch(/querySelector<HTMLElement>\('\.ert-matter-preview-badges'\)\s*\?\.createSpan\(\{ cls: 'ert-pub-moves' \}\)/);
        expect(css).toMatch(/\.ert-matter-preview-badges \.ert-pub-moves \{[^}]*margin-inline-start: auto;/);
        const narrow = css.slice(css.indexOf('@container ert-publish (max-width: 380px)'));
        expect(narrow).toMatch(/\.ert-matter-preview-badges \{[^}]*justify-self: stretch;/);
    });

    it('hides Page sources when the page list cannot load, unless a newer load owns the list', () => {
        const catchBlock = source.slice(source.indexOf("t('ui.publishSection.matterPreviewUnavailable'") - 600,
            source.indexOf("t('ui.publishSection.matterPreviewUnavailable'"));
        expect(catchBlock).toContain("sources.settingEl.addClass('ert-hidden');");
        expect(catchBlock).toMatch(/catch \(e\) \{\s*\/\/[^\n]*\n\s*if \(disposed \|\| generation !== matterPreviewGeneration\) return;/);
    });

    it('opens Paths with Auto locate only when Pandoc or LaTeX is missing', () => {
        // The export dialog and template import ask for Paths itself; the settings
        // search entry "Publish" asks for the whole tab and leaves Paths closed.
        expect(source).toContain('paths.setAttr(ERT_DATA.SECTION, TOOL_PATHS_SECTION);');
        expect(source).toContain("panel.addEventListener('ert-publish-reveal', event => revealPublishWorkspace(key, event.target === paths, revealUi()));");
        const dialog = readFileSync(resolve(process.cwd(), 'src/modals/ManuscriptOptionsModal.ts'), 'utf8');
        expect(dialog).toContain("isMissingToolCode(blocker.code) ? TOOL_PATHS_SECTION : 'export-check'");
        expect(dialog).toContain("failure.category === 'missing_metadata' ? 'book-details' : TOOL_PATHS_SECTION");
        const settings = readFileSync(resolve(process.cwd(), 'src/settings/SettingsTab.ts'), 'utf8');
        expect(settings).toContain("{ name: t('ui.settingsTab.guardPublish'), tab: 'publishing', section: 'export-check' }");
        // Set up this book, when it can't find Pandoc.
        const setupMissing = source.match(/pandocRequiredNotice[\s\S]*?return;/)?.[0] ?? '';
        expect(setupMissing).toContain('openToolPaths(revealUi());');
    });

    it('names built-in page roles from the translation files', () => {
        const en = readFileSync(resolve(process.cwd(), 'src/i18n/locales/en.ts'), 'utf8');
        for (const key of ['roleTitlePage', 'roleAboutAuthor', 'roleOtherWorks']) {
            expect(source).toContain(`t('ui.publishPanel.${key}')`);
            expect(en).toContain(`${key}: '`);
        }
        expect(en).not.toContain('autoConfigureTooltip');
        expect(en).not.toContain('bookPagesDesc');
    });

    it('sends every missing-tool message to Paths → Auto locate', () => {
        const en = readFileSync(resolve(process.cwd(), 'src/i18n/locales/en.ts'), 'utf8');
        for (const key of ['noEngine', 'exportPandocMissing', 'exportLatexEngineMissing']) {
            const line = en.match(new RegExp(`^\\s*${key}: '([^']*)'`, 'm'))?.[1] ?? '';
            expect(line, key).toContain('Paths');
            expect(line, key).toContain('Auto locate');
        }
    });

    it('redraws after setup when the author declines starter notes', () => {
        const decline = source.match(/if \(!confirmed\) \{[\s\S]*?return;\s*\}/)?.[0] ?? '';
        expect(decline).toContain('rerender();');
    });

    it('uses a right-aligned action row for Page sources and flat page lists', () => {
        expect(source).toMatch(/new Setting\(publishingSetupPanel\)\s*\.setName\(t\('ui.publishPanel.sources'\)\)[^;]+\.addButton/);
        expect(source).not.toContain('ERT_CLASSES.PREVIEW_FRAME');
        expect(source).not.toContain('ert-bookmeta-module--matter');
        expect(source).not.toContain('bookMetaValueMissing');
        expect(css).toMatch(/\.ert-bookmeta-matter-value \.ert-bookmeta-preview-text \{[^}]*-webkit-line-clamp: 2/);
        expect(css).toMatch(/\.ert-publish-panel \.ert-bookmeta-preview-body \{[^}]*padding-bottom: var\(--ert-gap-xs\)/);
    });
});
