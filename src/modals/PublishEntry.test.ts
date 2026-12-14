import { describe, expect, it, vi } from 'vitest';
import { DesignedStyleWizardModal } from './DesignedStyleWizardModal';
import { ManuscriptOptionsModal } from './ManuscriptOptionsModal';

describe('Publish entry', () => {
    it('seeds the default draft with the selected style before the preset dropdown mounts', () => {
        const modal = Object.assign(Object.create(ManuscriptOptionsModal.prototype), {
            plugin: { settings: { pandocLayouts: [] } },
            publishStart: { format: 'pdf', layoutId: 'professional', preset: 'novel' },
            selectedLayoutId: 'basic',
            getActiveBookPublishingPreferences: () => undefined,
            getStoredExportProfiles: () => [],
            buildLiveProfile() { return { templateProfileId: this.selectedLayoutId }; },
            updateExportProfileSummary: vi.fn(),
        });
        modal.refreshExportProfileState();
        expect(modal.defaultExportProfile.templateProfileId).toBe('professional');
        expect(modal.selectedExportProfile.templateProfileId).toBe('professional');
    });

    it('cancelling a format shortcut preserves the last source settings and timeline style', async () => {
        const book = { id: 'a', lastUsedPandocLayoutByPreset: { novel: 'basic' } };
        const saveSettings = vi.fn();
        const modal = Object.assign(Object.create(ManuscriptOptionsModal.prototype), {
            publishStart: { format: 'pdf', layoutId: 'professional', preset: 'novel' },
            exportCompleted: false, manuscriptPreset: 'novel',
            plugin: { settings: {}, saveSettings, refreshTimelineIfNeeded: vi.fn() },
            getSourceBook: () => book, getActiveBookReference: () => book, buildCurrentSnapshot: () => ({}),
        });
        await modal.persistCurrentSnapshot();
        await modal.rememberSelectedLayoutForTimeline('professional');
        expect(book.lastUsedPandocLayoutByPreset.novel).toBe('basic');
        expect(saveSettings).not.toHaveBeenCalled();
    });

    it('keeps Save and View LaTeX disabled until the author picks a starting layout', () => {
        const save = vi.fn();
        const view = vi.fn();
        const modal = Object.assign(Object.create(DesignedStyleWizardModal.prototype), {
            previewColumn: { empty: vi.fn(), querySelector: () => null, createDiv: () => ({ setText: vi.fn() }) },
            archetypePicked: false, saveButton: { setDisabled: save }, latexButton: { setDisabled: view },
        });
        modal.renderPreview();
        expect(save).toHaveBeenCalledWith(true);
        expect(view).toHaveBeenCalledWith(true);
    });
});
