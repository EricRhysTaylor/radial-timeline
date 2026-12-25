import { describe, expect, it } from 'vitest';
import type { App, TFile } from 'obsidian';
import { DEFAULT_SETTINGS } from '../settings/defaults';
import { runYamlAudit } from './yamlAudit';

const auditNote = async (frontmatter: Record<string, unknown>, extra: Partial<typeof DEFAULT_SETTINGS> = {}) => {
    const file = { path: 'Book/1 Scene.md', basename: '1 Scene' } as TFile;
    const app = { metadataCache: { getFileCache: () => ({ frontmatter }) } } as unknown as App;
    const settings = {
        ...DEFAULT_SETTINGS,
        ...extra,
        sceneYamlTemplates: { ...DEFAULT_SETTINGS.sceneYamlTemplates!, advanced: 'Mood:' },
    };
    const result = await runYamlAudit({ app, settings, noteType: 'Scene', files: [file] });
    return result.notes[0] ?? { missingFields: [], extraKeys: [] };
};

describe('YAML audit letter case', () => {
    it('counts a property as present in any letter case, and never offers it for deletion', async () => {
        const note = await auditNote({ Class: 'Scene', mood: 'tense' });
        expect(note.missingFields).not.toContain('Mood');
        expect(note.extraKeys).not.toContain('mood');
    });

    it('still reports a property that is truly absent or foreign', async () => {
        const note = await auditNote({ Class: 'Scene', Weather: 'rain' });
        expect(note.missingFields).toContain('Mood');
        expect(note.extraKeys).toContain('Weather');
    });

    it('counts a property the author mapped to an update field as present, as Insert missing does', async () => {
        const mapped = { enableAiSceneAnalysis: true, enableCustomMetadataMapping: true, frontmatterMappings: { 'Review Note': 'Pulse Update', 'Recap': 'Summary Update' } };
        const note = await auditNote({ Class: 'Scene', 'Review Note': 'Ana read it', Recap: 'Yes' }, mapped);
        expect(note.missingFields).not.toContain('Pulse Update');
        expect(note.missingFields).not.toContain('Summary Update');
        // An older name still counts as missing: Insert missing renames it.
        expect((await auditNote({ Class: 'Scene', 'Beats Update': 'Yes' }, mapped)).missingFields).toContain('Pulse Update');
    });

    it('never reports an old name that Insert missing can\'t rename', async () => {
        const mapped = { enableAiSceneAnalysis: true, enableCustomMetadataMapping: true, frontmatterMappings: { 'Pulse Update': 'Status', Progress: 'Pulse Update' } };
        expect((await auditNote({ Class: 'Scene', 'Beats Update': 'Yes' }, mapped)).missingFields).not.toContain('Pulse Update');
        expect((await auditNote({ Class: 'Scene' }, mapped)).missingFields).toContain('Pulse Update');
        // The name Pulse Update is this author's Status, so it doesn't stand for Pulse Update.
        const draft = await auditNote({ Class: 'Scene', 'Pulse Update': 'Draft' }, mapped);
        expect(draft.missingFields).toContain('Pulse Update');
        expect(draft.missingFields).not.toContain('Status');
    });
});
