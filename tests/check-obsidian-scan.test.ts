import { describe, expect, it } from 'vitest';
import { notAgreed, onlyReleaseChanges, scanRecord, verdict } from '../scripts/check-obsidian-scan.mjs';

const LICENSE = 'The repository does not have a recognized license.';
const ALIAS = "src/oneDrop/OneDropView.ts:382 Unexpected aliasing of 'this' to local variable.";

describe("recording Obsidian's scan", () => {
    it('passes with only the warning Eric agreed to keep', () => {
        const record = scanRecord({ warnings: 1, findings: [LICENSE] });
        expect(record.state).toBe('success');
        expect(record.description).toContain('license');
    });

    it('fails on any other warning, and names it', () => {
        const record = scanRecord({ warnings: 2, findings: [LICENSE, ALIAS] });
        expect(record.state).toBe('failure');
        expect(record.open).toEqual([ALIAS]);
        expect(record.description).toContain('OneDropView');
    });

    it('wants every warning on the page named', () => {
        expect(scanRecord({ warnings: 17, findings: [LICENSE] }).error).toMatch(/shows 17/);
        expect(scanRecord({ warnings: -1, findings: [] }).error).toMatch(/--warnings/);
    });

    it('keeps the status short enough for GitHub', () => {
        expect(scanRecord({ warnings: 1, findings: ['x'.repeat(400)] }).description?.length).toBeLessThanOrEqual(140);
        expect(notAgreed([LICENSE])).toEqual([]);
    });
});

describe('a release after the scan', () => {
    const scanned = { sha: 'a'.repeat(40), state: 'success', description: 'Read. No warnings' };

    it('goes ahead on the scanned commit, or on the version bump made from it', () => {
        expect(verdict([scanned]).ok).toBe(true);
        expect(verdict([{ sha: 'b'.repeat(40), state: undefined, description: '' }, scanned]).ok).toBe(true);
    });

    it('stops with no scan, or with one that found something', () => {
        expect(verdict([])).toMatchObject({ ok: false });
        expect(verdict([{ sha: 'b'.repeat(40), state: undefined, description: '' }]).ok).toBe(false);
        expect(verdict([{ ...scanned, state: 'failure', description: '1 to fix' }]).message).toContain('1 to fix');
        expect(verdict([{ ...scanned, sha: 'b'.repeat(40), state: 'failure' }, scanned]).ok).toBe(false);
    });

    it("allows the release's own files since the scan, and nothing else", () => {
        const version = () => ['  "version": "9.7.0",', '  "version": "9.7.1",'];
        expect(onlyReleaseChanges([], version)).toBe(true);
        expect(onlyReleaseChanges(['manifest.json', 'versions.json', 'package.json', 'package-lock.json', 'src/data/releaseNotesBundle.json', 'docs/releases/checked-9.7.1.md'], version)).toBe(true);
        expect(onlyReleaseChanges(['manifest.json', 'src/main.ts'], version)).toBe(false);
        expect(onlyReleaseChanges(['package.json'], () => ['    "obsidian": "latest",'])).toBe(false);
    });
});
