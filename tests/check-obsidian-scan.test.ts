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

    it('agrees to that one sentence, not to every mention of a license', () => {
        const others = ["'license' is assigned a value but never used.", 'The LICENSE file needs the copyright holder.', 'A dependency does not have a recognized license.'];
        expect(notAgreed([LICENSE, ...others])).toEqual(others);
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
        const before = {
            'manifest.json': { id: 'radial-timeline', version: '9.7.0', minAppVersion: '1.13.0' },
            'src/manifest.json': { id: 'radial-timeline', version: '9.7.0', minAppVersion: '1.13.0' },
            'versions.json': { '9.6.0': '1.13.0', '9.7.0': '1.13.0' },
            'package.json': { version: '9.7.0', dependencies: { yaml: '2.0.0' } },
            'package-lock.json': { version: '9.7.0', packages: { '': { version: '9.7.0' }, 'node_modules/yaml': { version: '2.0.0' } } },
        };
        const bumped = {
            'manifest.json': { ...before['manifest.json'], version: '9.7.1' },
            'src/manifest.json': { ...before['src/manifest.json'], version: '9.7.1' },
            'versions.json': { ...before['versions.json'], '9.7.1': '1.13.0' },
            'package.json': { ...before['package.json'], version: '9.7.1' },
            'package-lock.json': { version: '9.7.1', packages: { '': { version: '9.7.1' }, 'node_modules/yaml': { version: '2.0.0' } } },
        };
        const allowed = (changes: Record<string, unknown>) => onlyReleaseChanges([...Object.keys(changes)], (file, when) =>
            JSON.stringify((when === 'then' ? before : { ...bumped, ...changes })[file as keyof typeof before]));
        expect(allowed({})).toBe(true);
        expect(allowed(bumped)).toBe(true);
        expect(onlyReleaseChanges(['src/data/releaseNotesBundle.json', 'docs/releases/checked-9.7.1.md'], () => '')).toBe(true);
        expect(onlyReleaseChanges(['manifest.json', 'src/main.ts'], () => '{}')).toBe(false);
        // A new smallest Obsidian, a changed older line or a new dependency is a change the scan has not read.
        expect(allowed({ 'manifest.json': { ...bumped['manifest.json'], minAppVersion: '1.16.0' } })).toBe(false);
        expect(allowed({ 'versions.json': { ...before['versions.json'], '9.7.1': '1.16.0' } })).toBe(false);
        expect(allowed({ 'versions.json': { '9.6.0': '1.12.0', '9.7.0': '1.13.0', '9.7.1': '1.13.0' } })).toBe(false);
        expect(allowed({ 'package.json': { version: '9.7.1', dependencies: { yaml: '2.0.1' } } })).toBe(false);
        expect(allowed({ 'package-lock.json': { ...bumped['package-lock.json'], packages: { '': { version: '9.7.1' }, 'node_modules/yaml': { version: '2.0.1' } } } })).toBe(false);
    });
});
