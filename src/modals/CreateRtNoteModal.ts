import { App, ButtonComponent, Modal } from 'obsidian';
import { scheduleFocusAfterPaint } from '../utils/domFocus';
import { scheduleClassAfterPaint } from '../utils/domClassEffects';
import { setAccessibleLabel } from '../utils/domTooltip';
import { t } from '../i18n';
import { createModalBar } from '../ui/modalBar';

export type RtNoteFamilyId = 'scene' | 'manuscript-matter' | 'story-world';
export type RtNoteSubtypeId =
    | 'basic-scene'
    | 'advanced-scene'
    | 'screenplay-scene'
    | 'podcast-scene'
    | 'front-matter'
    | 'back-matter'
    | 'bookmeta'
    | 'backdrop'
    | 'beat'
    | 'character'
    | 'place';

interface RtNoteSubtypeOption {
    id: RtNoteSubtypeId;
    title: string;
    description: string;
}

interface RtNoteFamilyOption {
    id: RtNoteFamilyId;
    title: string;
    description: string;
    subtypes: RtNoteSubtypeOption[];
}

// Built on demand so titles and descriptions resolve in the current locale.
const getRtNoteFamilies = (): RtNoteFamilyOption[] => [
    {
        id: 'scene',
        title: t('ui.createRtNoteModal.familySceneTitle'),
        description: t('ui.createRtNoteModal.familySceneDesc'),
        subtypes: [
            { id: 'basic-scene', title: t('ui.createRtNoteModal.basicSceneTitle'), description: t('ui.createRtNoteModal.basicSceneDesc') },
            { id: 'advanced-scene', title: t('ui.createRtNoteModal.advancedSceneTitle'), description: t('ui.createRtNoteModal.advancedSceneDesc') },
            { id: 'screenplay-scene', title: t('ui.createRtNoteModal.screenplaySceneTitle'), description: t('ui.createRtNoteModal.screenplaySceneDesc') },
            { id: 'podcast-scene', title: t('ui.createRtNoteModal.podcastSceneTitle'), description: t('ui.createRtNoteModal.podcastSceneDesc') },
        ],
    },
    {
        id: 'manuscript-matter',
        title: t('ui.createRtNoteModal.familyManuscriptMatterTitle'),
        description: t('ui.createRtNoteModal.familyManuscriptMatterDesc'),
        subtypes: [
            { id: 'front-matter', title: t('ui.createRtNoteModal.frontMatterTitle'), description: t('ui.createRtNoteModal.frontMatterDesc') },
            { id: 'back-matter', title: t('ui.createRtNoteModal.backMatterTitle'), description: t('ui.createRtNoteModal.backMatterDesc') },
            { id: 'bookmeta', title: t('ui.createRtNoteModal.bookMetaTitle'), description: t('ui.createRtNoteModal.bookMetaDesc') },
        ],
    },
    {
        id: 'story-world',
        title: t('ui.createRtNoteModal.familyStoryWorldTitle'),
        description: t('ui.createRtNoteModal.familyStoryWorldDesc'),
        subtypes: [
            { id: 'beat', title: t('ui.createRtNoteModal.beatTitle'), description: t('ui.createRtNoteModal.beatDesc') },
            { id: 'backdrop', title: t('ui.createRtNoteModal.backdropTitle'), description: t('ui.createRtNoteModal.backdropDesc') },
            { id: 'character', title: t('ui.createRtNoteModal.characterTitle'), description: t('ui.createRtNoteModal.characterDesc') },
            { id: 'place', title: t('ui.createRtNoteModal.placeTitle'), description: t('ui.createRtNoteModal.placeDesc') },
        ],
    },
];

/**
 * Single-step grouped command sheet for creating any Radial Timeline note type.
 * Displays all note types grouped by family with live search and 1–9 quick keys.
 */
export class CreateRtNoteModal extends Modal {
    private searchInputEl: HTMLInputElement | null = null;
    private groupsEl: HTMLDivElement | null = null;
    private visibleIds: RtNoteSubtypeId[] = [];
    private activeIndex = 0;
    private itemButtons: HTMLButtonElement[] = [];

    constructor(app: App, private readonly onSelectSubtype: (subtypeId: RtNoteSubtypeId) => Promise<void> | void) {
        super(app);
    }

    onOpen(): void {
        const { contentEl, modalEl, titleEl } = this;
        titleEl?.setText('');
        contentEl.empty();

        if (modalEl) {
            modalEl.classList.add('ert-ui', 'ert-scope--modal', 'ert-modal-shell', 'ert-modal-shell--lg', 'ert-modal--note-creator');
            modalEl.classList.remove('is-ui-settled');
            scheduleClassAfterPaint(modalEl, 'is-ui-settled');
        }

        contentEl.addClass('ert-modal-container', 'ert-stack', 'ert-note-creator-modal');

        const header = createModalBar(contentEl, 'ert-modal-header');
        header.createSpan({ cls: 'ert-modal-badge', text: t('ui.createRtNoteModal.badge') });
        header.createDiv({ cls: 'ert-modal-title', text: t('ui.createRtNoteModal.title') });
        contentEl.createDiv({ cls: 'ert-modal-subtitle', text: t('ui.createRtNoteModal.subtitleSheet') });

        const searchWrap = contentEl.createDiv({ cls: 'ert-search-input-container' });
        this.searchInputEl = searchWrap.createEl('input', {
            type: 'text',
            cls: 'ert-search-input',
            attr: { placeholder: t('ui.createRtNoteModal.searchPlaceholder') }
        });
        setAccessibleLabel(this.searchInputEl, t('ui.createRtNoteModal.searchPlaceholder'));
        this.searchInputEl.addEventListener('input', () => {
            this.activeIndex = 0;
            this.renderGroups();
        });
        contentEl.addEventListener('keydown', (evt: KeyboardEvent) => {
            this.handleKeydown(evt);
        });

        this.groupsEl = contentEl.createDiv({ cls: 'ert-note-creator-groups' });

        const actions = contentEl.createDiv({ cls: 'ert-modal-actions' });
        actions.createSpan({
            cls: 'ert-note-creator-hint',
            text: t('ui.createRtNoteModal.shortcutHint')
        });
        new ButtonComponent(actions)
            .setButtonText(t('common.cancel'))
            .onClick(() => this.close());

        this.renderGroups();
        scheduleFocusAfterPaint(this.searchInputEl);
    }

    onClose(): void {
        this.contentEl.empty();
        this.searchInputEl = null;
        this.groupsEl = null;
        this.visibleIds = [];
        this.itemButtons = [];
        this.activeIndex = 0;
    }

    private handleKeydown(evt: KeyboardEvent): void {
        if (evt.isComposing) return;
        if (evt.key === 'ArrowDown') {
            if (this.visibleIds.length === 0) return;
            evt.preventDefault();
            this.activeIndex = (this.activeIndex + 1) % this.visibleIds.length;
            this.syncActiveButton();
            return;
        }
        if (evt.key === 'ArrowUp') {
            if (this.visibleIds.length === 0) return;
            evt.preventDefault();
            this.activeIndex = (this.activeIndex - 1 + this.visibleIds.length) % this.visibleIds.length;
            this.syncActiveButton();
            return;
        }
        if (evt.key === 'Enter' && evt.target === this.searchInputEl) {
            const target = this.visibleIds[this.activeIndex];
            if (!target) return;
            evt.preventDefault();
            void this.handleSubtypeSelection(target);
            return;
        }
        // Single-key 1–9 selection when the filter box is empty
        if (!evt.metaKey && !evt.ctrlKey && !evt.altKey && (this.searchInputEl?.value ?? '').trim() === '') {
            if (/^[1-9]$/.test(evt.key)) {
                const idx = Number(evt.key) - 1;
                const target = this.visibleIds[idx];
                if (target) {
                    evt.preventDefault();
                    void this.handleSubtypeSelection(target);
                }
            }
        }
    }

    private syncActiveButton(): void {
        this.itemButtons.forEach((btn, idx) => {
            btn.classList.toggle('is-active', idx === this.activeIndex);
        });
        this.itemButtons[this.activeIndex]?.scrollIntoView({ block: 'nearest' });
    }

    private renderGroups(): void {
        if (!this.groupsEl) return;
        this.groupsEl.empty();
        this.visibleIds = [];
        this.itemButtons = [];

        const query = (this.searchInputEl?.value ?? '').trim().toLowerCase();
        const families = getRtNoteFamilies();
        let shortcutNum = 1;

        for (const family of families) {
            const matches = query
                ? family.subtypes.filter((sub) =>
                    sub.title.toLowerCase().includes(query)
                    || sub.description.toLowerCase().includes(query)
                    || family.title.toLowerCase().includes(query)
                )
                : family.subtypes;
            if (matches.length === 0) continue;

            const section = this.groupsEl.createDiv({ cls: 'ert-note-creator-group' });
            const groupHeader = section.createDiv({ cls: 'ert-note-creator-group-header' });
            groupHeader.createSpan({ cls: 'ert-note-creator-group-title', text: family.title });
            groupHeader.createSpan({ cls: 'ert-note-creator-group-desc', text: family.description });

            const grid = section.createDiv({ cls: 'ert-note-creator-grid' });
            for (const subtype of matches) {
                const idx = this.visibleIds.length;
                this.visibleIds.push(subtype.id);
                const keyBadge = shortcutNum <= 9 ? String(shortcutNum++) : null;

                const button = grid.createEl('button', {
                    cls: `ert-modal-choice ert-note-creator-option${idx === this.activeIndex ? ' is-active' : ''}`,
                    attr: { type: 'button' }
                });
                const body = button.createDiv({ cls: 'ert-note-creator-option__body' });
                const titleRow = body.createDiv({ cls: 'ert-note-creator-option__head' });
                titleRow.createSpan({ cls: 'ert-note-creator-option__title', text: subtype.title });
                if (keyBadge && !query) {
                    titleRow.createEl('kbd', { cls: 'ert-note-creator-kbd', text: keyBadge });
                }
                body.createDiv({ cls: 'ert-note-creator-option__desc', text: subtype.description });

                button.addEventListener('click', () => {
                    void this.handleSubtypeSelection(subtype.id);
                });
                button.addEventListener('mouseenter', () => {
                    this.activeIndex = idx;
                    this.syncActiveButton();
                });
                this.itemButtons.push(button);
            }
        }

        if (this.visibleIds.length === 0) {
            this.groupsEl.createDiv({
                cls: 'ert-note-creator-empty',
                text: t('ui.createRtNoteModal.noMatches')
            });
        }
    }

    private async handleSubtypeSelection(subtypeId: RtNoteSubtypeId): Promise<void> {
        this.close();
        await this.onSelectSubtype(subtypeId);
    }
}
