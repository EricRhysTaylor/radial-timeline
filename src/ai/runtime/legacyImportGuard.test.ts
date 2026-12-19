import { describe, expect, it } from 'vitest';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';

const LEGACY_IMPORT_RE = /from\s+['"](?:\.\.\/)+api\/(providerRouter|openaiApi|anthropicApi|geminiApi|localAiApi)['"]/g;

function walk(dir: string): string[] {
    const entries = readdirSync(dir);
    const files: string[] = [];
    for (const entry of entries) {
        const full = join(dir, entry);
        const stats = statSync(full);
        if (stats.isDirectory()) {
            files.push(...walk(full));
            continue;
        }
        if (full.endsWith('.ts') && !full.endsWith('.test.ts')) {
            files.push(full);
        }
    }
    return files;
}

function isAllowedLegacyImportPath(path: string): boolean {
    return path.includes('/src/api/')
        || path.includes('/src/ai/providers/')
        || path.includes('/src/settings/')
        || path.includes('/src/ai/');
}

describe('legacy AI API quarantine', () => {
    it('feature modules do not import legacy API modules directly', () => {
        const srcRoot = resolve(process.cwd(), 'src');
        const offenders: string[] = [];
        for (const file of walk(srcRoot)) {
            if (isAllowedLegacyImportPath(file)) continue;
            const source = readFileSync(file, 'utf8');
            if (LEGACY_IMPORT_RE.test(source)) {
                offenders.push(file.replace(`${process.cwd()}/`, ''));
            }
            LEGACY_IMPORT_RE.lastIndex = 0;
        }
        expect(offenders).toEqual([]);
    });
});


// A new generation entry point needs an activity owner, Stop, and a decision
// about how failures end its batch. Model lists and estimates generate nothing.
describe('AI generation entry points', () => {
    it('keeps the reviewed list of dispatch sites current, including direct local calls', () => {
        const root = resolve(process.cwd(), 'src');
        const sites: Record<string, number> = {};
        for (const file of walk(root)) {
            const source = readFileSync(file, 'utf8');
            const calls = source.match(/\b(?:aiClient|client|getAIClient\([^)]*\))\.run\s*\(|\bbackend\.complete\s*\(|\.generate(?:Text|Json)\s*\(/g);
            if (calls) sites[file.slice(root.length + 1).replaceAll('\\', '/')] = calls.length;
        }
        expect(sites).toEqual({
            'GossamerCommands.ts': 1,
            'RuntimeCommands.ts': 1,
            'ai/localLlm/client.ts': 2,
            'ai/localLlm/diagnostics.ts': 1,
            'ai/providers/ollamaProvider.ts': 2,
            'ai/runtime/aiClient.ts': 2,
            'inquiry/runner/InquiryRunnerService.ts': 1,
            'onboarding/OnboardingService.ts': 4,
            'sceneAnalysis/aiProvider.ts': 1,
            'sceneAnalysis/locatePassages.ts': 1,
            'sceneAnalysis/summaryRefresh.ts': 1,
            'services/ConceptSearchService.ts': 1,
            'timelineAudit/AuditPipeline.ts': 1
        });
    });
});
