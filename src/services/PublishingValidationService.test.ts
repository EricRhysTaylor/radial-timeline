import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest';
import * as exportFormats from '../utils/exportFormats';
import { makeFile } from '../../tests/helpers/obsidianFixtures';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import type RadialTimelinePlugin from '../main';
import type { PandocLayoutTemplate, RadialTimelineSettings } from '../types';
import { DEFAULT_SETTINGS } from '../settings/defaults';
import {
    buildBookDetailsChecklist,
    buildBookPagesChecklist,
    describeMatterReadiness,
    PublishingValidationService
} from './PublishingValidationService';
import { getExportValidationIssues } from './PublishingValidationService';
import { hashTemplateText } from '../publishing/importedTemplateCheck';

beforeEach(() => {
    vi.spyOn(exportFormats, 'isPandocAvailable').mockReturnValue(true);
    vi.spyOn(exportFormats, 'getStructuredFontDiagnostic').mockReturnValue({ state: 'ok', primaryFontName: 'Test font', resolvedFontName: 'Test font', specDriven: true });
    vi.spyOn(exportFormats, 'getAutoPdfEngineSelection').mockReturnValue({
        engine: 'xelatex', path: '/testing/xelatex', available: [], templateNeedsUnicode: false,
    });
});
afterEach(() => vi.restoreAllMocks());

let thisComputer: unknown = null;

function writeTempTemplate(content: string): string {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rt-rtts-'));
    const filePath = path.join(dir, 'template.tex');
    fs.writeFileSync(filePath, content, 'utf8');
    return filePath;
}

function createValidationPlugin(layout: PandocLayoutTemplate | PandocLayoutTemplate[]): RadialTimelinePlugin {
    const layouts = Array.isArray(layout) ? layout : [layout];
    const metadataFile = makeFile('Book/000 BookMeta.md');
    const settings: RadialTimelineSettings = {
        ...DEFAULT_SETTINGS,
        books: [{
            id: 'book-1',
            title: 'Example Book',
            sourceFolder: 'Book',
        }],
        activeBookId: 'book-1',
        pandocLayouts: layouts,
    };

    return {
        settings,
        app: {
            // Obsidian's storage for this vault on this computer (not synced).
            loadLocalStorage: () => thisComputer,
            vault: {
                getMarkdownFiles: () => [metadataFile],
                getAbstractFileByPath: () => null,
            },
            metadataCache: {
                getFileCache: () => ({ frontmatter: { Class: 'BookMeta', Book: { title: 'Example Book', author: 'Example Author' } } }),
            },
        },
        getBookMeta: () => ({
            title: 'Example Book',
            author: 'Example Author',
            sourcePath: 'Book/000 BookMeta.md',
        }),
    } as unknown as RadialTimelinePlugin;
}

function makeNovelLayout(content: string, overrides: Partial<PandocLayoutTemplate> = {}): PandocLayoutTemplate {
    return {
        id: overrides.id || 'test-layout',
        name: overrides.name || 'Test Layout',
        preset: 'novel',
        path: writeTempTemplate(content),
        bundled: false,
        ...overrides,
    };
}

describe('deliverable readiness', () => {
    it('requires no metadata, layout or tools for Markdown', () => {
        const plugin = createValidationPlugin(makeNovelLayout('Broken layout without a body'));
        plugin.app.vault.getMarkdownFiles = () => [];
        vi.mocked(exportFormats.isPandocAvailable).mockReturnValue(false);
        const context = { exportType: 'manuscript', outputFormat: 'markdown' } as const;
        const snapshot = new PublishingValidationService(plugin).collect('book-1', context);
        expect(getExportValidationIssues(snapshot, context)).toEqual([]);
        expect(exportFormats.isPandocAvailable).not.toHaveBeenCalled();
    });

    it.each(['pdf', 'docx'] as const)('blocks %s on missing author details before generation', outputFormat => {
        const plugin = createValidationPlugin(makeNovelLayout('$body$'));
        plugin.app.vault.getMarkdownFiles = () => [];
        const context = { exportType: 'manuscript', outputFormat } as const;
        const snapshot = new PublishingValidationService(plugin).collect('book-1', context);
        expect(getExportValidationIssues(snapshot, context)).toEqual(expect.arrayContaining([
            expect.objectContaining({ field: 'Book.title', level: 'error' }),
            expect.objectContaining({ field: 'Book.author', level: 'error' }),
        ]));
    });

    it.each(['pdf', 'docx'] as const)('validates direct %s metadata without inheriting the active book', outputFormat => {
        const plugin = createValidationPlugin(makeNovelLayout('$body$'));
        const service = new PublishingValidationService(plugin);
        const resolve = vi.spyOn(service, 'resolveBookMetaForBook');
        const context = { exportType: 'manuscript', outputFormat, manuscriptMetadata: { title: 'Direct', author: '' } } as const;
        const issues = getExportValidationIssues(service.collect(undefined, context), context);
        expect(issues).toContainEqual(expect.objectContaining({ field: 'Book.author', message: 'Add author under What to export before exporting.' }));
        expect(issues).not.toContainEqual(expect.objectContaining({ field: 'Book.title' }));
        expect(resolve).not.toHaveBeenCalled();
    });

    it('names missing recommended fields as Book Details shows them, never by their keys', () => {
        const plugin = createValidationPlugin(makeNovelLayout('$body$'));
        const context = { exportType: 'manuscript', outputFormat: 'pdf', selectedLayoutId: 'test-layout' } as const;
        const warnings = new PublishingValidationService(plugin).collect('book-1', context).activeBookMetaIssues
            .filter(issue => issue.code === 'book_meta_recommended_missing');
        expect(warnings.map(issue => issue.field)).toEqual([
            'Rights.year', 'Rights.copyright_holder', 'Publisher.name', 'Identifiers.isbn_paperback',
        ]);
        const messages = warnings.map(issue => issue.message).join('\n');
        expect(messages).toContain('Rights year');
        expect(messages).toContain('Copyright holder');
        expect(messages).toContain('Publisher');
        expect(messages).toContain('ISBN');
        expect(messages).not.toMatch(/\b(Rights|Publisher|Identifiers|Book)\.[a-z_]+/);
    });

    it('blocks a PDF with no rendering engine even when metadata is complete', () => {
        const plugin = createValidationPlugin(makeNovelLayout('$body$'));
        vi.mocked(exportFormats.getAutoPdfEngineSelection).mockReturnValue({ engine: 'xelatex', path: null, available: [], templateNeedsUnicode: false });
        const context = { exportType: 'manuscript', outputFormat: 'pdf' } as const;
        expect(getExportValidationIssues(new PublishingValidationService(plugin).collect('book-1', context), context)).toEqual(expect.arrayContaining([
            expect.objectContaining({ code: 'export_latex_engine_missing', level: 'error' }),
        ]));
    });
});

describe('PublishingValidationService matter readiness', () => {
    it.each(['copyright', 'title-page', 'about-author'])(
        'marks %s as ready when UseBookMeta is true and Book Details exist',
        (role) => {
            const result = describeMatterReadiness({
                role,
                usesBookMeta: true,
                bookMetaAvailable: true
            });

            expect(result.label).toBe('Ready');
            expect(result.tone).toBe('success');
        }
    );

    it.each(['copyright', 'title-page', 'about-author'])(
        'marks %s as Needs metadata when UseBookMeta is true but Book Details are missing',
        (role) => {
            const result = describeMatterReadiness({
                role,
                usesBookMeta: true,
                bookMetaAvailable: false
            });

            expect(result.label).toBe('Needs metadata');
            expect(result.tone).toBe('error');
        }
    );

    it('marks UseBookMeta on a non-backed role as Uses page content (flag is a no-op)', () => {
        const result = describeMatterReadiness({
            role: 'foreword',
            usesBookMeta: true,
            bookMetaAvailable: true
        });

        expect(result.label).toBe('Uses page content');
        expect(result.tone).toBe('success');
    });

    it('marks unsupported roles as excluded by layout', () => {
        const result = describeMatterReadiness({
            role: 'appendix',
            usesBookMeta: false,
            bookMetaAvailable: true,
            issueCodes: ['matter_role_unsupported']
        });

        expect(result.label).toBe('Excluded by layout');
        expect(result.tone).toBe('warning');
    });

    it('marks duplicate roles as Needs repair', () => {
        const result = describeMatterReadiness({
            role: 'copyright',
            usesBookMeta: true,
            bookMetaAvailable: true,
            issueCodes: ['matter_role_duplicate']
        });

        expect(result.label).toBe('Needs repair');
        expect(result.tone).toBe('warning');
    });
});

describe('PublishingValidationService checklists', () => {
    it('summarizes missing Book Details fields', () => {
        const checklist = buildBookDetailsChecklist(null);

        expect(checklist.find(item => item.key === 'title')?.state).toBe('Needs setup');
        expect(checklist.find(item => item.key === 'author')?.state).toBe('Needs setup');
        expect(checklist.find(item => item.key === 'copyright-holder')?.state).toBe('Needs setup');
    });

    it('marks completed Book Details fields as ready', () => {
        const checklist = buildBookDetailsChecklist({
            title: 'Example Title',
            author: 'Example Author',
            rights: {
                copyright_holder: 'Example Author',
                year: 2026
            },
            identifiers: {
                isbn_paperback: '9780000000000'
            },
            publisher: {
                name: 'Example Press'
            }
        });

        expect(checklist.find(item => item.key === 'title')?.state).toBe('Ready');
        expect(checklist.find(item => item.key === 'author')?.state).toBe('Ready');
        expect(checklist.find(item => item.key === 'publisher')?.state).toBe('Ready');
    });

    it('surfaces missing Book Pages as setup needed', () => {
        const checklist = buildBookPagesChecklist({
            bookMetaAvailable: false,
            items: [],
            issueCodes: []
        });

        expect(checklist.find(item => item.key === 'title-page')?.state).toBe('Needs setup');
        expect(checklist.find(item => item.key === 'copyright')?.state).toBe('Needs setup');
    });

    it.each(['copyright', 'title-page', 'about-author'] as const)(
        'marks %s as Ready when Book Details exist',
        (role) => {
            const checklist = buildBookPagesChecklist({
                bookMetaAvailable: true,
                items: [
                    { role, usesBookMeta: true }
                ],
                issueCodes: []
            });

            const entry = checklist.find(item => item.key === role);
            expect(entry?.state).toBe('Ready');
            expect(entry?.tone).toBe('success');
        }
    );

    it('marks title-page as Needs metadata when UseBookMeta is true but Book Details missing', () => {
        const checklist = buildBookPagesChecklist({
            bookMetaAvailable: false,
            items: [
                { role: 'title-page', usesBookMeta: true }
            ],
            issueCodes: []
        });

        const entry = checklist.find(item => item.key === 'title-page');
        expect(entry?.state).toBe('Needs metadata');
        expect(entry?.tone).toBe('error');
    });

    it('labels unsupported book pages as excluded by layout', () => {
        const checklist = buildBookPagesChecklist({
            bookMetaAvailable: true,
            items: [
                { role: 'title-page', usesBookMeta: false }
            ],
            issueCodes: [
                { field: 'title-page', code: 'matter_role_unsupported', level: 'warning' }
            ]
        });

        expect(checklist.find(item => item.key === 'title-page')?.state).toBe('Excluded by layout');
    });

});

describe('PublishingValidationService template compatibility', () => {
    it('includes a Template Compatibility snapshot for selected PDF layouts', () => {
        const layout = makeNovelLayout('$title$\n$author$\n$body$');
        const plugin = createValidationPlugin(layout);
        const snapshot = new PublishingValidationService(plugin).collect('book-1', {
            exportType: 'manuscript',
            outputFormat: 'pdf',
            manuscriptPreset: 'novel',
            selectedLayoutId: layout.id,
        });

        expect(snapshot.templateCompatibility).toMatchObject({
            templateName: 'Test Layout',
            templateId: layout.id,
            level: 'legacy',
        });
        expect(snapshot.templateCompatibility?.variables.hasBody).toBe(true);
    });

    it('blocks export when RTTS validation is invalid because $body$ is missing', () => {
        const layout = makeNovelLayout('$title$\n$author$');
        const plugin = createValidationPlugin(layout);
        const snapshot = new PublishingValidationService(plugin).collect('book-1', {
            exportType: 'manuscript',
            outputFormat: 'pdf',
            manuscriptPreset: 'novel',
            selectedLayoutId: layout.id,
        });

        expect(snapshot.templateCompatibility?.level).toBe('invalid');
        expect(snapshot.templateCompatibilityIssues).toEqual(expect.arrayContaining([
            expect.objectContaining({
                level: 'error',
                code: 'rtts_missing_body',
            }),
        ]));
        expect(snapshot.preflightIssues).toEqual(expect.arrayContaining([
            expect.objectContaining({
                level: 'error',
                code: 'export_template_compatibility_invalid',
            }),
        ]));
    });

    it('allows legacy RTTS templates with $body$ and reports fallback info', () => {
        const layout = makeNovelLayout('$body$');
        const plugin = createValidationPlugin(layout);
        const snapshot = new PublishingValidationService(plugin).collect('book-1', {
            exportType: 'manuscript',
            outputFormat: 'pdf',
            manuscriptPreset: 'novel',
            selectedLayoutId: layout.id,
        });

        expect(snapshot.templateCompatibility?.level).toBe('legacy');
        // Template-side absences (no $title$, no $author$, no hooks) are not
        // user-facing problems — the snapshot should not surface warnings or
        // info entries describing template design.
        expect(snapshot.templateCompatibilityIssues || []).toEqual([]);
        expect(snapshot.preflightIssues.some(issue => issue.code === 'export_template_compatibility_invalid')).toBe(false);
    });

    it('does not surface warnings for missing $title$ or $author$ in the template', () => {
        const layout = makeNovelLayout('$body$');
        const plugin = createValidationPlugin(layout);
        const snapshot = new PublishingValidationService(plugin).collect('book-1', {
            exportType: 'manuscript',
            outputFormat: 'pdf',
            manuscriptPreset: 'novel',
            selectedLayoutId: layout.id,
        });

        const warningIssues = (snapshot.templateCompatibilityIssues || []).filter(issue => issue.level === 'warning');
        expect(warningIssues).toEqual([]);
        expect(snapshot.preflightIssues.some(issue => issue.code === 'export_template_compatibility_invalid')).toBe(false);
    });

    it('keeps Standard Manuscript-style $body$ templates exportable', () => {
        const layout = makeNovelLayout('$if(title)$$title$$endif$\n$body$', {
            id: 'bundled-fiction-classic-manuscript',
            name: 'Standard Manuscript',
            bundled: true,
            tier: 'free',
            templateKind: 'book',
        });
        const plugin = createValidationPlugin(layout);
        const snapshot = new PublishingValidationService(plugin).collect('book-1', {
            exportType: 'manuscript',
            outputFormat: 'pdf',
            manuscriptPreset: 'novel',
            selectedLayoutId: layout.id,
        });

        expect(snapshot.templateCompatibility?.level).toBe('legacy');
        expect(snapshot.templateCompatibility?.variables.hasBody).toBe(true);
        expect(snapshot.preflightIssues.some(issue => issue.level === 'error')).toBe(false);
    });

    it('validates the saved style as chosen, never a substitute', () => {
        const basic = makeNovelLayout('$body$', {
            id: 'bundled-fiction-classic-manuscript',
            name: 'Standard Manuscript',
            bundled: true,
            tier: 'free',
            templateKind: 'book',
        });
        const signature = makeNovelLayout('$title$\n$author$\n$body$', {
            id: 'bundled-fiction-signature-literary',
            name: 'Signature Literary',
            bundled: true,
            tier: 'pro',
            templateKind: 'book',
        });
        const plugin = createValidationPlugin([signature, basic]);

        const snapshot = new PublishingValidationService(plugin).collect('book-1', {
            exportType: 'manuscript',
            outputFormat: 'pdf',
            manuscriptPreset: 'novel',
            selectedLayoutId: signature.id,
        });

        expect(snapshot.templateCompatibility?.templateId).toBe(signature.id);
        expect(snapshot.preflightIssues.some(issue => issue.level === 'error')).toBe(false);
    });
});

describe('PublishingValidationService imported templates', () => {
    const TEXT = '\\documentclass{book}\n$title$\n$author$\n$body$';
    const collect = (layout: PandocLayoutTemplate) => {
        const context = { exportType: 'manuscript', outputFormat: 'pdf', manuscriptPreset: 'novel', selectedLayoutId: layout.id } as const;
        return getExportValidationIssues(new PublishingValidationService(createValidationPlugin(layout)).collect('book-1', context), context);
    };
    const imported = (overrides: Partial<PandocLayoutTemplate> = {}) => {
        const layout = makeNovelLayout(TEXT, {
            name: 'My Book', origin: 'imported',
            importCheck: { schemaVersion: 1, sha256: hashTemplateText(TEXT), checkedAt: '2026-11-19T00:00:00.000Z', pages: 3, pageWidthPt: 432, pageHeightPt: 648, samplePage: 2 },
            ...overrides,
        });
        // The test PDF was built on this computer.
        thisComputer = { schemaVersion: 1, passed: { [layout.id]: hashTemplateText(TEXT) } };
        return layout;
    };
    afterEach(() => { thisComputer = null; });

    it('lets a checked imported template export', () => {
        expect(collect(imported()).filter(issue => issue.level === 'error')).toEqual([]);
    });

    it('blocks an imported template that changed since its test PDF, and says what to do', () => {
        const layout = imported();
        fs.writeFileSync(layout.path, `${TEXT}\n% edited`);
        const blocker = collect(layout).find(issue => issue.code === 'export_template_import_changed');
        expect(blocker).toMatchObject({ level: 'error' });
        expect(blocker?.message).toContain('My Book');
        expect(blocker?.message).toContain('Check again');
    });

    it('blocks an imported template with no test PDF on record', () => {
        expect(collect(imported({ importCheck: undefined })).map(issue => issue.code)).toContain('export_template_import_unchecked');
    });

    it('blocks an imported template that built its test PDF on another computer', () => {
        const layout = imported();
        thisComputer = null;
        const blocker = collect(layout).find(issue => issue.code === 'export_template_import_unchecked');
        expect(blocker?.message).toContain('on this computer');
    });

    it('blocks an imported template whose file is gone', () => {
        const layout = imported();
        fs.rmSync(layout.path);
        expect(collect(layout).map(issue => issue.code)).toContain('export_template_import_missing');
    });

    it('asks nothing of a layout that was not imported', () => {
        const layout = makeNovelLayout(TEXT);
        fs.writeFileSync(layout.path, `${TEXT}\n% edited`);
        expect(collect(layout).some(issue => issue.code.startsWith('export_template_import_'))).toBe(false);
    });
});

describe('generated copyright page selection', () => {
    it('only requires a rights year when a selected page uses BookMeta', () => {
        const plugin = createValidationPlugin([]);
        const book = plugin.settings.books[0];
        const meta = makeFile('Book/000 BookMeta.md');
        const note = makeFile('Book/0.2 Copyright.md');
        let enabled = false;
        let useBookMeta = true;
        plugin.app.vault.getMarkdownFiles = () => [meta, note];
        plugin.app.metadataCache.getFileCache = file => ({ frontmatter: file === meta
            ? { Class: 'BookMeta', Book: { title: 'Ithaca', author: 'Homer' }, Rights: { copyright_holder: 'The editor' } }
            : { Class: 'Frontmatter', Role: 'copyright', UseBookMeta: useBookMeta, Enabled: enabled } });
        const service = new PublishingValidationService(plugin);
        const needsYear = () => service.collect(book.id, { exportType: 'manuscript', outputFormat: 'docx', includeMatter: true })
            .activeBookMetaIssues.some(issue => issue.level === 'error' && issue.field === 'Rights.year');
        expect(needsYear()).toBe(true);
        book.omittedGeneratedPages = ['bookmeta:copyright'];
        expect(needsYear()).toBe(false);
        enabled = true;
        expect(needsYear()).toBe(true);
        useBookMeta = false;
        expect(needsYear()).toBe(false);
    });
});
