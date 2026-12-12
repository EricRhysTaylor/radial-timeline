import { describe, expect, it } from 'vitest';
import type { App, TFile } from 'obsidian';
import { DEFAULT_SETTINGS } from '../settings/defaults';
import { runYamlAudit } from './yamlAudit';

const audit = async (frontmatter: Record<string, unknown>) => {
    const file = { path: 'Book/1 Scene.md', basename: '1 Scene' } as TFile;
    const app = { metadataCache: { getFileCache: () => ({ frontmatter }) } } as unknown as App;
    const result = await runYamlAudit({ app, settings: DEFAULT_SETTINGS, noteType: 'Scene', files: [file] });
    return result.notes[0];
};

describe('scene properties check: Time zone', () => {
    it('never asks an existing scene for a Time zone', async () => {
        const note = await audit({ Class: 'Scene', When: '2025-12-09 15:00' });
        expect(note?.missingFields ?? []).not.toContain('Time zone');
    });

    it('does not report a scene\'s Time zone as foreign', async () => {
        const note = await audit({ Class: 'Scene', When: '2025-12-09 22:15', 'Time zone': 'Europe/Rome' });
        expect(note?.extraKeys ?? []).not.toContain('Time zone');
    });
});
