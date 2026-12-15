import type { ManuscriptPreset } from './exportFormats';
import type { ValidationIssue } from '../types';

export type PublishStart = {
    format: 'markdown' | 'docx' | 'pdf';
    preset: ManuscriptPreset;
    layoutId?: string;
};

export type PublishWorkspace = 'pdf-style' | 'book-details' | 'book-pages' | 'export-check';

/**
 * Settings section key for Export tools → Paths. The export dialog and the
 * template import dialog ask for it when Pandoc or LaTeX can't be found.
 */
export const TOOL_PATHS_SECTION = 'pandoc-paths';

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

export type SetupProblem = {
    workspace: PublishWorkspace;
    message: string;
    /** Pandoc or LaTeX can't be found: the author needs Paths → Auto locate. */
    missingTool: boolean;
};

const MISSING_TOOL_CODES = new Set(['export_latex_engine_missing', 'export_pandoc_missing']);

/** The export check could not find Pandoc or LaTeX. */
export function isMissingToolCode(code: string): boolean {
    return MISSING_TOOL_CODES.has(code);
}

export function setupProblem(format: PublishStart['format'], issues: ValidationIssue[]): SetupProblem | undefined {
    if (format === 'markdown') return;
    const issue = issues.find(item => item.level === 'error');
    if (!issue) return;
    const missingTool = isMissingToolCode(issue.code);
    const workspace: PublishWorkspace = issue.scope === 'book-meta' ? 'book-details'
        : issue.scope === 'matter' ? 'book-pages'
        : missingTool ? 'export-check'
        : 'pdf-style';
    return { workspace, message: issue.message, missingTool };
}

/**
 * Open the tab that fixes a setup problem. A missing Pandoc or LaTeX also opens
 * the Paths fold and focuses Auto locate, because every missing-tool message
 * tells the author to use it.
 */
export type PublishRevealUi = {
    activate: (key: PublishWorkspace) => void;
    paths: { open: boolean };
    autoLocate: { focus: () => void } | null;
};

/** Open the Paths fold and focus Auto locate, which finds Pandoc and LaTeX. */
export function openToolPaths(ui: Pick<PublishRevealUi, 'paths' | 'autoLocate'>): void {
    ui.paths.open = true;
    ui.autoLocate?.focus();
}

export function revealSetupProblem(problem: SetupProblem, ui: PublishRevealUi): void {
    ui.activate(problem.workspace);
    if (problem.missingTool) openToolPaths(ui);
}

/**
 * Open a Publish tab asked for from outside it (the export dialog, template
 * import, settings search). A request for Paths, sent when Pandoc or LaTeX is
 * missing, also focuses Auto locate. Any other request only opens the tab.
 */
export function revealPublishWorkspace(key: PublishWorkspace, toolPaths: boolean, ui: PublishRevealUi): void {
    ui.activate(key);
    if (toolPaths) openToolPaths(ui);
}
