import { describe, expect, it } from 'vitest';
import { isMissingToolCode, publishWorkspace, revealPublishWorkspace, revealSetupProblem, setupProblem, TOOL_PATHS_SECTION } from './publishingProgress';
import type { ValidationIssue } from '../types';

describe('Publish destinations', () => {
    it.each([
        ['pdf-style', 'pdf-style'], ['book-details', 'book-details'], ['word-title-page', 'book-details'],
        ['book-pages', 'book-pages'], ['export-check', 'export-check'], ['pandoc-advanced', 'export-check'],
    ])('reveals %s in %s', (key, target) => {
        expect(publishWorkspace(key)).toBe(target);
    });

    const error: ValidationIssue = { code: 'export_pandoc_missing', scope: 'export', level: 'error', message: 'Locate Pandoc' };
    it('keeps Markdown independent of missing tools, metadata and styles', () => {
        expect(setupProblem('markdown', [error])).toBeUndefined();
        expect(setupProblem('docx', [error])?.workspace).toBe('export-check');
        expect(setupProblem('pdf', [{ ...error, code: 'export_latex_engine_missing' }])?.workspace).toBe('export-check');
    });
    it('routes required fields to details while leaving rights year recommendations nonblocking', () => {
        const year: ValidationIssue = { ...error, scope: 'book-meta', code: 'book_meta_recommended_missing', level: 'warning' };
        expect(setupProblem('pdf', [year])).toBeUndefined();
        expect(setupProblem('docx', [year, { ...year, code: 'book_meta_required_missing', level: 'error' }])?.workspace).toBe('book-details');
    });
    it('routes changed templates to styles and matter errors to pages', () => {
        expect(setupProblem('pdf', [{ ...error, code: 'export_template_import_changed' }])?.workspace).toBe('pdf-style');
        expect(setupProblem('pdf', [{ ...error, scope: 'matter' }])?.workspace).toBe('book-pages');
    });

    const reveal = (problem: NonNullable<ReturnType<typeof setupProblem>>) => {
        const opened: string[] = [];
        let focused = 0;
        const paths = { open: false };
        revealSetupProblem(problem, {
            activate: key => opened.push(key),
            paths,
            autoLocate: { focus: () => { focused++; } },
        });
        return { opened, pathsOpen: paths.open, focused };
    };
    it.each(['export_latex_engine_missing', 'export_pandoc_missing'])(
        'opens Paths and focuses Auto locate when %s sends the author to Export tools',
        code => {
            const problem = setupProblem('pdf', [{ ...error, code }]);
            expect(problem).toBeDefined();
            expect(reveal(problem!)).toEqual({ opened: ['export-check'], pathsOpen: true, focused: 1 }); // SAFE: asserted defined above
        }
    );
    const revealFromOutside = (key: Parameters<typeof revealPublishWorkspace>[0], toolPaths: boolean) => {
        const opened: string[] = [];
        let focused = 0;
        const paths = { open: false };
        revealPublishWorkspace(key, toolPaths, {
            activate: target => opened.push(target),
            paths,
            autoLocate: { focus: () => { focused++; } },
        });
        return { opened, pathsOpen: paths.open, focused };
    };
    it('opens Paths and focuses Auto locate when the export dialog or template import asks for Paths', () => {
        expect(revealFromOutside('export-check', true)).toEqual({ opened: ['export-check'], pathsOpen: true, focused: 1 });
    });
    it('only opens the tab for any other request, the settings search entry included', () => {
        expect(revealFromOutside('export-check', false)).toEqual({ opened: ['export-check'], pathsOpen: false, focused: 0 });
    });
    it('sends a missing Pandoc or LaTeX to Paths, and nothing else', () => {
        expect(TOOL_PATHS_SECTION).toBe('pandoc-paths');
        expect(isMissingToolCode('export_pandoc_missing')).toBe(true);
        expect(isMissingToolCode('export_latex_engine_missing')).toBe(true);
        expect(isMissingToolCode('export_template_import_changed')).toBe(false);
    });
    it('leaves Paths closed for problems Auto locate cannot fix', () => {
        const problem = setupProblem('pdf', [{ ...error, code: 'export_template_import_changed' }]);
        expect(reveal(problem!)).toEqual({ opened: ['pdf-style'], pathsOpen: false, focused: 0 }); // SAFE: this code always returns a problem
    });
});
