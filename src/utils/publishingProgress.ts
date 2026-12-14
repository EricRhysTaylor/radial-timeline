import type { ManuscriptPreset } from './exportFormats';
import type { ValidationIssue } from '../types';

export type PublishStart = {
    format: 'markdown' | 'docx' | 'pdf';
    preset: ManuscriptPreset;
    layoutId?: string;
};

export type PublishWorkspace = 'pdf-style' | 'book-details' | 'book-pages' | 'export-check';

export function publishWorkspace(key: string): PublishWorkspace | undefined {
    switch (key) {
        case 'word-title-page': return 'book-details';
        case 'pandoc-advanced': return 'export-check';
        case 'pdf-style':
        case 'book-details':
        case 'book-pages':
        case 'export-check': return key;
    }
}

export function setupProblem(format: PublishStart['format'], issues: ValidationIssue[]) {
    if (format === 'markdown') return;
    const issue = issues.find(item => item.level === 'error');
    if (!issue) return;
    const workspace: PublishWorkspace = issue.scope === 'book-meta' ? 'book-details'
        : issue.scope === 'matter' ? 'book-pages'
        : ['export_latex_engine_missing', 'export_pandoc_missing'].includes(issue.code) ? 'export-check'
        : 'pdf-style';
    return { workspace, message: issue.message };
}
