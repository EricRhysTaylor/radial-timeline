import type RadialTimelinePlugin from '../main';
import type {
    BookMeta,
    BookMetaFieldKey,
    BookProfile,
    BookPublishingPreferences,
    OutputIntent,
    PandocLayoutTemplate,
    PublishingValidationSnapshot,
    TemplateProfile,
    UsageContext,
    ValidationIssue,
    ValidationSummary,
} from '../types';
import { assertNever } from '../utils/assertNever';
import { getAutoPdfEngineSelection, getStructuredFontDiagnostic, isPandocAvailable, readResolvedTemplateText, resolveTemplatePath, validatePandocLayout } from '../utils/exportFormats';
import { getActiveFrontmatterMappings, normalizeFrontmatterKeys } from '../utils/frontmatter';
import { resolveBookPages, type MatterNoteSummary } from '../utils/bookPagesResolver';
import { normalizeMatterBodyMode, parseMatterMetaFromFrontmatter } from '../utils/matterMeta';
import { isPathInFolderScope } from '../utils/pathScope';
import { adaptPandocLayoutsToPublishingModel } from '../utils/publishingModel';
import { BOOK_META_BACKED_ROLES } from '../utils/manuscript';
import { validateRttsTemplateContent } from '../publishing/rttsValidation';
import { describeImportedTemplateBlock } from '../publishing/importedTemplateState';
import { defaultLayoutForPreset } from '../publishing/templateTiering';
import { t } from '../i18n';

type ValidationScope = ValidationIssue['scope'];

export interface PublishingValidationContext {
    exportType?: 'manuscript' | 'outline';
    outputFormat?: 'pdf' | 'markdown' | 'docx' | 'csv' | 'json';
    manuscriptPreset?: UsageContext;
    selectedLayoutId?: string;
    includeMatter?: boolean;
    /** Direct manuscript metadata supplied in the export dialog, independent of Radial Timeline books. */
    manuscriptMetadata?: Pick<BookMeta, 'title' | 'author'>;
}

/** The issues that apply to this deliverable, shared by its UI and runner. */
export function getExportValidationIssues(snapshot: PublishingValidationSnapshot, context: PublishingValidationContext): ValidationIssue[] {
    const formatted = context.exportType === 'manuscript'
        && (context.outputFormat === 'pdf' || context.outputFormat === 'docx');
    return [
        ...snapshot.preflightIssues,
        ...(formatted ? snapshot.activeBookMetaIssues.filter(issue => issue.level === 'error') : []),
        ...(context.includeMatter ? snapshot.matterIssues : []),
    ];
}

export interface MatterReadinessDescriptor {
    label: 'Ready' | 'Needs metadata' | 'Uses page content' | 'Excluded by layout' | 'Needs repair';
    detail: string;
    tone: 'success' | 'warning' | 'error';
}

export function describeMatterReadiness(params: {
    role?: string;
    usesBookMeta?: boolean;
    bookMetaAvailable?: boolean;
    issueCodes?: string[];
}): MatterReadinessDescriptor {
    const role = (params.role || '').trim().toLowerCase();
    const issueCodes = new Set((params.issueCodes || []).map(code => code.toLowerCase()));
    const usesBookMeta = params.usesBookMeta === true;
    const bookMetaAvailable = params.bookMetaAvailable === true;

    if (issueCodes.has('matter_book_meta_missing') || issueCodes.has('book_meta_required_missing')) {
        return {
            label: 'Needs metadata',
            detail: t('ui.publishingValidationService.matterBookMetaIncomplete'),
            tone: 'error',
        };
    }
    if (issueCodes.has('matter_role_unsupported')) {
        return {
            label: 'Excluded by layout',
            detail: t('ui.publishingValidationService.matterNotStyled'),
            tone: 'warning',
        };
    }
    if (issueCodes.has('matter_role_duplicate')) {
        return {
            label: 'Needs repair',
            detail: t('ui.publishingValidationService.matterRoleShared'),
            tone: 'warning',
        };
    }
    if (usesBookMeta && BOOK_META_BACKED_ROLES.has(role)) {
        if (!bookMetaAvailable) {
            return {
                label: 'Needs metadata',
                detail: t('ui.publishingValidationService.matterBookMetaUnavailable'),
                tone: 'error',
            };
        }
        return {
            label: 'Ready',
            detail: t('ui.publishingValidationService.matterReadyFromBookDetails'),
            tone: 'success',
        };
    }
    return {
        label: 'Uses page content',
        detail: t('ui.publishingValidationService.matterUsesPageContent'),
        tone: 'success',
    };
}
function pushIssue(
    target: ValidationIssue[],
    scope: ValidationScope,
    level: ValidationIssue['level'],
    code: string,
    message: string,
    extras: Partial<Omit<ValidationIssue, 'scope' | 'level' | 'code' | 'message'>> = {}
): void {
    target.push({
        scope,
        level,
        code,
        message,
        ...extras,
    });
}

function getIssueState(issues: ValidationIssue[]): ValidationSummary['state'] {
    if (issues.some(issue => issue.level === 'error')) return 'blocked';
    if (issues.some(issue => issue.level === 'warning')) return 'warning';
    return 'ready';
}

export function summarizeValidationIssues(issues: ValidationIssue[]): ValidationSummary {
    const errorCount = issues.filter(issue => issue.level === 'error').length;
    const warningCount = issues.filter(issue => issue.level === 'warning').length;
    return {
        state: getIssueState(issues),
        errorCount,
        warningCount,
        topMessage: issues.find(issue => issue.level === 'error')?.message
            || issues.find(issue => issue.level === 'warning')?.message
            || issues[0]?.message,
    };
}

export interface BookDetailChecklistItem {
    key: 'title' | 'author' | 'copyright-holder' | 'rights-year' | 'isbn' | 'publisher';
    label: string;
    state: 'Ready' | 'Needs setup' | 'Needs metadata';
    detail: string;
    tone: 'success' | 'warning' | 'error';
    value?: string;
}

export interface BookPageChecklistItem {
    key: 'title-page' | 'copyright' | 'dedication' | 'epigraph' | 'acknowledgments' | 'about-author';
    label: string;
    state: 'Ready' | 'Uses page content' | 'Custom page' | 'Needs setup' | 'Needs metadata' | 'Excluded by layout';
    detail: string;
    tone: 'success' | 'warning' | 'error';
}

export function buildBookDetailsChecklist(bookMeta: BookMeta | null): BookDetailChecklistItem[] {
    const normalized = {
        title: (bookMeta?.title || '').trim(),
        author: (bookMeta?.author || '').trim(),
        copyrightHolder: (bookMeta?.rights?.copyright_holder || '').trim(),
        rightsYear: bookMeta?.rights?.year,
        isbn: (bookMeta?.identifiers?.isbn_paperback || '').trim(),
        publisher: (bookMeta?.publisher?.name || '').trim(),
    };

    return [
        {
            key: 'title',
            label: 'Title',
            state: normalized.title ? 'Ready' : 'Needs setup',
            detail: normalized.title ? 'Used on the title page and in export metadata.' : 'Create Book Details to add the book title.',
            tone: normalized.title ? 'success' : 'error',
            value: normalized.title || undefined,
        },
        {
            key: 'author',
            label: 'Author',
            state: normalized.author ? 'Ready' : 'Needs setup',
            detail: normalized.author ? 'Shown on the title page and in export metadata.' : 'Create Book Details to add the author name.',
            tone: normalized.author ? 'success' : 'error',
            value: normalized.author || undefined,
        },
        {
            key: 'copyright-holder',
            label: 'Copyright holder',
            state: normalized.copyrightHolder ? 'Ready' : 'Needs setup',
            detail: normalized.copyrightHolder ? 'Used on the copyright page.' : 'Add the copyright holder for the copyright page.',
            tone: normalized.copyrightHolder ? 'success' : 'warning',
            value: normalized.copyrightHolder || undefined,
        },
        {
            key: 'rights-year',
            label: 'Rights year',
            state: normalized.rightsYear ? 'Ready' : 'Needs setup',
            detail: normalized.rightsYear ? 'Used on the copyright page.' : 'Add the rights year for the copyright page.',
            tone: normalized.rightsYear ? 'success' : 'warning',
            value: normalized.rightsYear ? String(normalized.rightsYear) : undefined,
        },
        {
            key: 'isbn',
            label: 'ISBN',
            state: normalized.isbn ? 'Ready' : 'Needs setup',
            detail: normalized.isbn ? 'Included in export metadata when present.' : 'Optional, but useful for print-ready exports.',
            tone: normalized.isbn ? 'success' : 'warning',
            value: normalized.isbn || undefined,
        },
        {
            key: 'publisher',
            label: 'Publisher',
            state: normalized.publisher ? 'Ready' : 'Needs setup',
            detail: normalized.publisher ? 'Shown in the publishing details.' : 'Optional, but useful for published editions.',
            tone: normalized.publisher ? 'success' : 'warning',
            value: normalized.publisher || undefined,
        },
    ];
}

export function buildBookPagesChecklist(params: {
    bookMetaAvailable: boolean;
    items: Array<{ role?: string; usesBookMeta?: boolean }>;
    issueCodes?: Array<{ field?: string; code: string; level: ValidationIssue['level'] }>;
}): BookPageChecklistItem[] {
    const itemByRole = new Map<string, { role?: string; usesBookMeta?: boolean }>();
    for (const item of params.items || []) {
        const role = (item.role || '').trim().toLowerCase();
        if (role && !itemByRole.has(role)) {
            itemByRole.set(role, item);
        }
    }

    const issues = params.issueCodes || [];
    const getIssueCodes = (role: string): Set<string> => new Set(
        issues
            .filter(issue => (issue.field || '').trim().toLowerCase() === role)
            .map(issue => issue.code)
    );

    const pageOrder: BookPageChecklistItem['key'][] = [
        'title-page',
        'copyright',
        'dedication',
        'epigraph',
        'acknowledgments',
        'about-author',
    ];

    return pageOrder.map((key) => {
        const roleItem = itemByRole.get(key);
        const codes = getIssueCodes(key);
        const friendlyName = key === 'about-author'
            ? 'About the author'
            : key.replace(/-/g, ' ').replace(/\b\w/g, c => c.toUpperCase());
        const required = key === 'title-page' || key === 'copyright';

        if (codes.has('matter_role_unsupported')) {
            return {
                key,
                label: friendlyName,
                state: 'Excluded by layout',
                detail: 'This page is not styled by the selected PDF style.',
                tone: 'warning',
            };
        }

        if (!roleItem) {
            return {
                key,
                label: friendlyName,
                state: 'Needs setup',
                detail: required
                    ? 'Start here to make the book ready for export.'
                    : 'Add this page if the book needs it.',
                tone: required ? 'error' : 'warning',
            };
        }

        const usesBookMeta = roleItem.usesBookMeta === true;
        const isBookMetaBacked = BOOK_META_BACKED_ROLES.has(key);
        if (usesBookMeta && isBookMetaBacked) {
            if (!params.bookMetaAvailable) {
                return {
                    key,
                    label: friendlyName,
                    state: 'Needs metadata',
                    detail: 'Create Book Details to unlock this page.',
                    tone: 'error',
                };
            }
            return {
                key,
                label: friendlyName,
                state: 'Ready',
                detail: 'Ready for export. Pulls from Book Details.',
                tone: 'success',
            };
        }

        return {
            key,
            label: friendlyName,
            state: 'Uses page content',
            detail: 'This page uses the content written in the note.',
            tone: 'success',
        };
    });
}

/**
 * A Book Details property as text. YAML reads `Title: 1984`, `edition: 2` or an
 * unhyphenated ISBN as a number: those read as their digits. A list, a map or a
 * true/false is no value. YAML has already reshaped some numbers (`Title: 007`
 * reads as 7, `3.10` as 3.1); quoting the value keeps it as written.
 */
function bookMetaText(value: unknown): string | undefined {
    if (typeof value === 'string') return value || undefined;
    if (typeof value === 'number' && Number.isFinite(value)) return String(value);
    return undefined;
}

/**
 * An ISBN as text. A bare number counts only with all 10 or 13 digits: YAML
 * reads `0306406152` as 306406152, and printing that on the copyright page would
 * be a wrong ISBN. Such a number is no ISBN, so export checks ask for one.
 */
function isbnText(value: unknown): string | undefined {
    if (typeof value !== 'number') return bookMetaText(value);
    const digits = Number.isSafeInteger(value) && value > 0 ? String(value) : '';
    return digits.length === 10 || digits.length === 13 ? digits : undefined;
}

/** The one reading of a Book Details note: every reader of BookMeta goes through here. */
export function parseBookMetaFromFrontmatter(frontmatter: Record<string, unknown>, sourcePath: string): BookMeta {
    const book = frontmatter.Book as Record<string, unknown> | undefined;
    const rights = frontmatter.Rights as Record<string, unknown> | undefined;
    const identifiers = frontmatter.Identifiers as Record<string, unknown> | undefined;
    const publisher = frontmatter.Publisher as Record<string, unknown> | undefined;
    const frontmatterBlocks = frontmatter.Frontmatter as Record<string, unknown> | undefined;
    const backmatterBlocks = frontmatter.Backmatter as Record<string, unknown> | undefined;

    const rawYear = rights?.year;
    const year = typeof rawYear === 'number'
        ? rawYear
        : typeof rawYear === 'string' && rawYear.trim()
            ? Number(rawYear)
            : NaN;

    return {
        title: bookMetaText(book?.title),
        subtitle: bookMetaText(book?.subtitle),
        author: bookMetaText(book?.author),
        rights: rights ? {
            copyright_holder: bookMetaText(rights.copyright_holder),
            year: Number.isFinite(year) ? year : undefined,
        } : undefined,
        identifiers: identifiers ? {
            isbn_paperback: isbnText(identifiers.isbn_paperback),
        } : undefined,
        publisher: publisher ? {
            name: bookMetaText(publisher.name),
            imprint: bookMetaText(publisher.imprint),
            edition: bookMetaText(publisher.edition),
        } : undefined,
        frontmatter: frontmatterBlocks ? {
            title_page_note: bookMetaText(frontmatterBlocks.title_page_note),
            dedication: bookMetaText(frontmatterBlocks.dedication),
            epigraph_quote: bookMetaText(frontmatterBlocks.epigraph_quote),
            epigraph_attribution: bookMetaText(frontmatterBlocks.epigraph_attribution),
        } : undefined,
        backmatter: backmatterBlocks ? {
            acknowledgments: bookMetaText(backmatterBlocks.acknowledgments),
            about_author: bookMetaText(backmatterBlocks.about_author),
            author_note: bookMetaText(backmatterBlocks.author_note),
            other_works: bookMetaText(backmatterBlocks.other_works),
        } : undefined,
        sourcePath,
    };
}

export class PublishingValidationService {
    constructor(private readonly plugin: RadialTimelinePlugin) {}

    summarize(issues: ValidationIssue[]): ValidationSummary {
        return summarizeValidationIssues(issues);
    }

    collect(bookId?: string, context: PublishingValidationContext = {}): PublishingValidationSnapshot {
        const snapshot: PublishingValidationSnapshot = {
            assetIssues: {},
            profileIssues: {},
            exportProfileIssues: {},
            activeBookMetaIssues: [],
            matterIssues: [],
            preflightIssues: [],
            templateCompatibilityIssues: [],
        };
        // Plain manuscript and outline exports do not use publishing assets or metadata.
        if (context.exportType && context.outputFormat && context.outputFormat !== 'pdf' && context.outputFormat !== 'docx') return snapshot;

        const layouts = Array.isArray(this.plugin.settings.pandocLayouts) ? this.plugin.settings.pandocLayouts : [];
        const { assets, profiles } = adaptPandocLayoutsToPublishingModel(layouts);
        const book = context.manuscriptMetadata ? null : this.resolveBook(bookId);
        const sourceFolder = (book?.sourceFolder || '').trim();
        const selectedProfile = this.resolveSelectedProfile(layouts, profiles, book, context);
        const selectedLayout = selectedProfile
            ? layouts.find(layout => layout.id === selectedProfile.legacyLayoutId)
            : undefined;
        const bookMetaResolution: { bookMeta: BookMeta | null; warning?: string } = context.manuscriptMetadata
            ? { bookMeta: context.manuscriptMetadata }
            : sourceFolder ? this.resolveBookMetaForBook(sourceFolder) : { bookMeta: null as BookMeta | null };
        const matterFiles = sourceFolder ? this.getMatterFiles(sourceFolder) : [];

        assets.forEach(asset => {
            const issues: ValidationIssue[] = [];
            const layout = layouts.find(item => item.id === asset.id.replace(/::asset$/, ''));
            if (!layout) {
                pushIssue(issues, 'asset', 'error', 'asset_layout_missing', t('ui.publishingValidationService.assetLayoutMissing'));
                snapshot.assetIssues[asset.id] = issues;
                return;
            }

            const layoutValidation = validatePandocLayout(this.plugin, layout);
            if (!layoutValidation.valid) {
                pushIssue(issues, 'asset', 'error', 'asset_invalid', layoutValidation.error || t('ui.publishingValidationService.assetInvalid'), {
                    actionable: true,
                    field: 'path',
                });
            }
            if (!layout.path.trim().toLowerCase().endsWith('.tex')) {
                pushIssue(issues, 'asset', 'error', 'asset_extension_invalid', t('ui.publishingValidationService.assetExtensionInvalid'), {
                    actionable: true,
                    field: 'path',
                });
            }

            const resolvedPath = resolveTemplatePath(this.plugin, layout.path);
            const templateRead = readResolvedTemplateText(resolvedPath);
            if (templateRead.error && layoutValidation.valid) {
                pushIssue(issues, 'asset', 'error', 'asset_unreadable', templateRead.error, {
                    actionable: true,
                    field: 'path',
                });
            }
            if (templateRead.text && !/\$body\$/i.test(templateRead.text)) {
                pushIssue(issues, 'asset', 'error', 'asset_missing_body', t('ui.publishingValidationService.assetMissingBody'), {
                    actionable: true,
                });
            }
            if (templateRead.text && /\\usepackage\s*\{fontspec\}|\\setmainfont|\\newfontface/i.test(templateRead.text)) {
                const engineSelection = getAutoPdfEngineSelection(resolvedPath);
                if (!engineSelection.path) {
                    pushIssue(
                        issues,
                        'asset',
                        'warning',
                        'asset_unicode_engine_missing',
                        t('ui.publishingValidationService.assetUnicodeEngineMissing'),
                        { actionable: true }
                    );
                }
            }

            snapshot.assetIssues[asset.id] = issues;
        });

        profiles.forEach(profile => {
            const issues: ValidationIssue[] = [];
            const assetIssues = snapshot.assetIssues[profile.assetId] || [];
            const outputIntentAllowed = this.isOutputIntentAllowed(profile.outputIntent, profile.usageContexts[0]);

            if (!outputIntentAllowed) {
                pushIssue(issues, 'profile', 'error', 'profile_output_intent_invalid', t('ui.publishingValidationService.profileOutputIntentInvalid'));
            }
            if (profile.status === 'draft') {
                pushIssue(issues, 'profile', 'warning', 'profile_status_draft', t('ui.publishingValidationService.profileStatusDraft'));
            }
            if (profile.status === 'invalid') {
                pushIssue(issues, 'profile', 'error', 'profile_status_invalid', t('ui.publishingValidationService.profileStatusInvalid'));
            }
            if (profile.capabilities.some(capability => capability.key === 'semanticMatter') && profile.usageContexts[0] !== 'novel') {
                pushIssue(issues, 'profile', 'warning', 'profile_semantic_matter_scope', t('ui.publishingValidationService.profileSemanticMatterScope'));
            }
            if (profile.supportedMatterRoles.some(role => !role.trim())) {
                pushIssue(issues, 'profile', 'warning', 'profile_matter_role_blank', t('ui.publishingValidationService.profileMatterRoleBlank'));
            }
            if (assetIssues.some(issue => issue.level === 'error')) {
                pushIssue(issues, 'profile', 'warning', 'profile_blocked_by_asset', t('ui.publishingValidationService.profileBlockedByAsset'));
            }

            snapshot.profileIssues[profile.id] = issues;
        });

        if (bookMetaResolution.warning) {
            pushIssue(snapshot.activeBookMetaIssues, 'book-meta', 'error', 'book_meta_ambiguous', bookMetaResolution.warning);
        }

        const formattedExport = context.exportType === 'manuscript'
            && (context.outputFormat === 'pdf' || context.outputFormat === 'docx');
        if (selectedProfile || formattedExport) {
            const requiredFields: BookMetaFieldKey[] = formattedExport
                ? [...new Set<BookMetaFieldKey>(['Book.title', 'Book.author', ...(context.outputFormat === 'pdf' ? selectedProfile?.requiredBookMetaFields || [] : [])])]
                : selectedProfile?.requiredBookMetaFields || [];
            if (context.includeMatter && bookMetaResolution.bookMeta && !bookMetaResolution.bookMeta.rights?.year) {
                // A note can override even an omitted generated copyright page.
                // Only pages that actually print BookMeta need its rights year.
                const backed = new Set<string>();
                const notes: MatterNoteSummary[] = [];
                for (const file of matterFiles) {
                    const meta = parseMatterMetaFromFrontmatter(file.frontmatter);
                    if (!meta || meta.enabled === false) continue;
                    if (meta.usesBookMeta && meta.role?.toLowerCase() === 'copyright') backed.add(file.path);
                    notes.push({ path: file.path, role: meta.role ?? '', title: file.path, bodyMode: normalizeMatterBodyMode(meta.bodyMode) }); // SAFE: empty role permits filename inference
                }
                const copyright = resolveBookPages(bookMetaResolution.bookMeta, notes, book?.omittedGeneratedPages)
                    .find(page => page.role === 'copyright');
                if (copyright?.source === 'bookmeta' || (copyright?.path && backed.has(copyright.path))) {
                    requiredFields.push('Rights.year');
                }
            }
            const missingRequired = this.collectMissingBookMetaFields(bookMetaResolution.bookMeta, requiredFields);
            missingRequired.forEach(field => {
                const fieldName = field === 'Book.title' ? t('ui.publishingValidationService.requiredFieldTitle') : field === 'Book.author' ? t('ui.publishingValidationService.requiredFieldAuthor') : field === 'Rights.year' ? t('ui.publishingValidationService.requiredFieldRightsYear') : this.bookMetaFieldLabel(field);
                const message = context.manuscriptMetadata
                    ? t('ui.publishingValidationService.addFieldInWhatToExport', { field: fieldName })
                    : t('ui.publishingValidationService.addFieldInBookDetails', { field: fieldName });
                pushIssue(snapshot.activeBookMetaIssues, 'book-meta', 'error', 'book_meta_required_missing', message, {
                    actionable: true,
                    field,
                });
            });

            const missingRecommended = this.collectMissingBookMetaFields(bookMetaResolution.bookMeta, selectedProfile?.recommendedBookMetaFields || []);
            missingRecommended.forEach(field => {
                pushIssue(snapshot.activeBookMetaIssues, 'book-meta', 'warning', 'book_meta_recommended_missing', t('ui.publishingValidationService.recommendedMetadataMissing', { field: this.bookMetaFieldLabel(field) }), {
                    actionable: true,
                    field,
                });
            });
        }

        const seenRoles = new Map<string, string[]>();
        matterFiles.forEach(file => {
            const parsedMeta = parseMatterMetaFromFrontmatter(file.frontmatter);
            if (!parsedMeta || parsedMeta.enabled === false) return;

            const role = (parsedMeta.role || '').trim().toLowerCase();
            if (role) {
                const paths = seenRoles.get(role) || [];
                paths.push(file.path);
                seenRoles.set(role, paths);
            }

            const isBookMetaBacked = role && BOOK_META_BACKED_ROLES.has(role);
            if (parsedMeta.usesBookMeta && isBookMetaBacked && !bookMetaResolution.bookMeta) {
                pushIssue(snapshot.matterIssues, 'matter', 'error', 'matter_book_meta_missing', t('ui.publishingValidationService.matterNoteExpectsBookDetails', { path: file.path }), {
                    actionable: true,
                    field: role || file.path,
                });
            }

            if (
                role &&
                selectedProfile &&
                selectedProfile.supportedMatterRoles.length > 0 &&
                !selectedProfile.supportedMatterRoles.includes(role)
            ) {
                pushIssue(snapshot.matterIssues, 'matter', 'warning', 'matter_role_unsupported', t('ui.publishingValidationService.matterRoleUnsupported'), {
                    field: role,
                });
            }
        });

        for (const [role, paths] of seenRoles.entries()) {
            if (BOOK_META_BACKED_ROLES.has(role) && paths.length > 1) {
                pushIssue(snapshot.matterIssues, 'matter', 'warning', 'matter_role_duplicate', t('ui.publishingValidationService.matterRoleDuplicate', { role }), {
                    detail: paths.join('\n'),
                    field: role,
                    actionable: true,
                });
            }
        }

        if (formattedExport && !isPandocAvailable(this.plugin.settings.pandocPath)) {
            pushIssue(snapshot.preflightIssues, 'export', 'error', 'export_pandoc_missing', t('ui.publishingValidationService.exportPandocMissing'), {
                actionable: true,
                field: 'pandocPath',
            });
        }
        if (context.exportType === 'manuscript' && context.outputFormat === 'pdf') {
            if (!selectedLayout) {
                pushIssue(snapshot.preflightIssues, 'export', 'error', 'export_layout_missing', t('ui.publishingValidationService.exportLayoutMissing'), {
                    actionable: true,
                });
            }
            if (selectedProfile && snapshot.profileIssues[selectedProfile.id]?.some(issue => issue.level === 'error')) {
                pushIssue(snapshot.preflightIssues, 'export', 'error', 'export_profile_invalid', t('ui.publishingValidationService.exportProfileInvalid'), {
                    actionable: true,
                });
            }
            if (selectedLayout) {
                const assetIssues = snapshot.assetIssues[`${selectedLayout.id}::asset`] || [];
                if (assetIssues.some(issue => issue.level === 'error')) {
                    pushIssue(snapshot.preflightIssues, 'export', 'error', 'export_template_invalid', t('ui.publishingValidationService.exportTemplateInvalid'), {
                        actionable: true,
                    });
                }

                // An imported template exports only while its file is the one
                // that last built a test PDF. Say which of the three things
                // happened; the PDF style section is where it is put right.
                const importedBlock = selectedLayout.origin === 'imported'
                    ? describeImportedTemplateBlock(this.plugin, selectedLayout)
                    : null;
                if (importedBlock) {
                    pushIssue(snapshot.preflightIssues, 'export', 'error', `export_template_import_${importedBlock.state}`, importedBlock.message, {
                        actionable: true,
                        field: selectedLayout.id,
                    });
                }

                const resolvedPath = resolveTemplatePath(this.plugin, selectedLayout.path);
                const templateRead = readResolvedTemplateText(resolvedPath);
                const declaredCapabilities = (selectedProfile?.capabilities || []).map(capability => capability.key);
                const rtts = validateRttsTemplateContent(templateRead.text, {
                    declaredCapabilities,
                    readError: templateRead.error,
                });
                snapshot.templateCompatibility = {
                    templateName: selectedProfile?.name || selectedLayout.name || t('ui.publishingValidationService.selectedTemplateFallback'),
                    templateId: selectedLayout.id,
                    level: rtts.level,
                    variables: rtts.variables,
                    declaredCapabilities: rtts.declaredCapabilities,
                    detectedCapabilities: rtts.detectedCapabilities,
                };
                snapshot.templateCompatibilityIssues = rtts.issues.map(issue => ({
                    ...issue,
                    scope: 'asset',
                    actionable: issue.level === 'error' || issue.level === 'warning',
                }));
                if (rtts.level === 'invalid') {
                    const blocking = snapshot.templateCompatibilityIssues.find(issue => issue.level === 'error');
                    pushIssue(
                        snapshot.preflightIssues,
                        'export',
                        'error',
                        'export_template_compatibility_invalid',
                        blocking?.message || t('ui.publishingValidationService.exportTemplateIncompatible'),
                        {
                            actionable: true,
                            field: selectedLayout.id,
                            detail: blocking?.detail,
                        }
                    );
                }
            }
            if (selectedLayout) {
                const font = getStructuredFontDiagnostic(selectedLayout);
                if (font.state !== 'ok') {
                    pushIssue(snapshot.preflightIssues, 'export', 'error', 'export_font_missing', font.installHint?.message || t('ui.publishingValidationService.exportFontMissing', { font: font.primaryFontName }), { actionable: true });
                }
                const engineSelection = getAutoPdfEngineSelection(resolveTemplatePath(this.plugin, selectedLayout.path));
                if (!engineSelection.path) {
                    pushIssue(snapshot.preflightIssues, 'export', 'error', 'export_latex_engine_missing', t('ui.publishingValidationService.exportLatexEngineMissing'), {
                        actionable: true,
                    });
                }
            }
        }

        return snapshot;
    }

    private resolveBook(bookId?: string): BookProfile | null {
        const books = Array.isArray(this.plugin.settings.books) ? this.plugin.settings.books : [];
        if (!books.length) return null;
        if (bookId) {
            return books.find(book => book.id === bookId) || null;
        }
        const activeId = this.plugin.settings.activeBookId;
        return (activeId ? books.find(book => book.id === activeId) : books[0]) || books[0] || null;
    }

    private resolveSelectedProfile(
        layouts: PandocLayoutTemplate[],
        profiles: TemplateProfile[],
        book: BookProfile | null,
        context: PublishingValidationContext
    ): TemplateProfile | undefined {
        const selectedLayoutId = context.selectedLayoutId || undefined;
        if (selectedLayoutId) {
            return profiles.find(profile => profile.legacyLayoutId === selectedLayoutId || profile.id === selectedLayoutId);
        }

        const preferences = this.resolveBookPublishingPreferences(book?.id);
        const preferredTemplateId = context.manuscriptPreset
            ? preferences?.preferredTemplateProfileIdByContext?.[context.manuscriptPreset]
            : undefined;
        if (preferredTemplateId) {
            const preferredProfile = profiles.find(profile => profile.id === preferredTemplateId || profile.legacyLayoutId === preferredTemplateId);
            if (preferredProfile) return preferredProfile;
        }

        const exportProfiles = Array.isArray(this.plugin.settings.exportProfiles) ? this.plugin.settings.exportProfiles : [];
        const prioritizedExportProfileId = preferences?.lastUsedExportProfileId
            || this.plugin.settings.lastUsedExportProfileId
            || preferences?.defaultExportProfileId;
        if (prioritizedExportProfileId) {
            const exportProfile = exportProfiles.find(profile => profile.id === prioritizedExportProfileId);
            const templateProfileId = exportProfile?.templateProfileId;
            if (templateProfileId) {
                const byExportProfile = profiles.find(profile => profile.id === templateProfileId || profile.legacyLayoutId === templateProfileId);
                if (byExportProfile) return byExportProfile;
            }
        }

        const legacySelectedLayoutId = context.manuscriptPreset
            ? book?.lastUsedPandocLayoutByPreset?.[context.manuscriptPreset]
            : undefined;
        if (legacySelectedLayoutId) {
            const legacyProfile = profiles.find(profile => profile.legacyLayoutId === legacySelectedLayoutId || profile.id === legacySelectedLayoutId);
            if (legacyProfile) return legacyProfile;
        }

        if (context.manuscriptPreset) {
            const layout = defaultLayoutForPreset(layouts, context.manuscriptPreset);
            if (layout) return profiles.find(profile => profile.legacyLayoutId === layout.id);
        }

        return profiles[0];
    }

    private resolveBookPublishingPreferences(bookId?: string): BookPublishingPreferences | null {
        if (!bookId) return null;
        const preferences = Array.isArray(this.plugin.settings.bookPublishingPreferences)
            ? this.plugin.settings.bookPublishingPreferences
            : [];
        return preferences.find(entry => entry.bookId === bookId) || null;
    }

    private isOutputIntentAllowed(outputIntent: OutputIntent, usageContext: string): boolean {
        if (usageContext === 'screenplay') return outputIntent === 'screenplay-pdf';
        if (usageContext === 'podcast') return outputIntent === 'podcast-script';
        return outputIntent === 'print-book' || outputIntent === 'submission-manuscript';
    }

    /** The field's name as Book Details shows it, never its internal key. */
    private bookMetaFieldLabel(field: BookMetaFieldKey): string {
        switch (field) {
            case 'Book.title': return t('ui.bookMetaEditing.titleLabel');
            case 'Book.author': return t('ui.bookMetaEditing.authorLabel');
            case 'Rights.year': return t('ui.bookMetaEditing.rightsYearLabel');
            case 'Rights.copyright_holder': return t('ui.bookMetaEditing.copyrightHolderLabel');
            case 'Publisher.name': return t('ui.bookMetaEditing.publisherLabel');
            case 'Identifiers.isbn_paperback': return t('ui.bookMetaEditing.isbnLabel');
            default: return assertNever(field, 'bookMetaFieldLabel');
        }
    }

    private collectMissingBookMetaFields(bookMeta: BookMeta | null, fields: BookMetaFieldKey[]): BookMetaFieldKey[] {
        return fields.filter(field => {
            switch (field) {
                case 'Book.title':
                    return !(bookMeta?.title || '').trim();
                case 'Book.author':
                    return !(bookMeta?.author || '').trim();
                case 'Rights.year':
                    return !bookMeta?.rights?.year;
                case 'Rights.copyright_holder':
                    return !(bookMeta?.rights?.copyright_holder || '').trim();
                case 'Publisher.name':
                    return !(bookMeta?.publisher?.name || '').trim();
                case 'Identifiers.isbn_paperback':
                    return !(bookMeta?.identifiers?.isbn_paperback || '').trim();
                default:
                    return assertNever(field, 'collectMissingBookMetaFields');
            }
        });
    }

    resolveBookMetaForBook(sourceFolder: string): { bookMeta: BookMeta | null; warning?: string } {
        const mappings = getActiveFrontmatterMappings(this.plugin.settings);

        const candidates = this.plugin.app.vault.getMarkdownFiles()
            .filter(file => isPathInFolderScope(file.path, sourceFolder))
            .map(file => {
                const cache = this.plugin.app.metadataCache.getFileCache(file);
                if (!cache?.frontmatter) return null;
                const normalized = normalizeFrontmatterKeys(cache.frontmatter, mappings);
                if (normalized.Class !== 'BookMeta') return null;
                return {
                    path: file.path,
                    meta: parseBookMetaFromFrontmatter(normalized, file.path),
                };
            })
            .filter((entry): entry is { path: string; meta: BookMeta } => !!entry)
            .sort((a, b) => a.path.localeCompare(b.path));

        if (candidates.length === 0) {
            return { bookMeta: null };
        }

        if (candidates.length > 1) {
            return {
                bookMeta: null,
                warning: t('ui.publishingValidationService.multipleBookDetailsNotes'),
            };
        }

        return { bookMeta: candidates[0].meta };
    }

    private getMatterFiles(sourceFolder: string): Array<{ path: string; frontmatter: Record<string, unknown> }> {
        const mappings = getActiveFrontmatterMappings(this.plugin.settings);

        return this.plugin.app.vault.getMarkdownFiles()
            .filter(file => isPathInFolderScope(file.path, sourceFolder))
            .map(file => {
                const cache = this.plugin.app.metadataCache.getFileCache(file);
                if (!cache?.frontmatter) return null;
                const normalized = normalizeFrontmatterKeys(cache.frontmatter, mappings);
                const parsed = parseMatterMetaFromFrontmatter(normalized);
                if (!parsed) return null;
                return {
                    path: file.path,
                    frontmatter: normalized,
                };
            })
            .filter((entry): entry is { path: string; frontmatter: Record<string, unknown> } => !!entry);
    }
}
