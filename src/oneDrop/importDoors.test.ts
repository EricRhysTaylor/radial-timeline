/* Every import button opens one drop. */
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const files = readdirSync('src', { recursive: true, encoding: 'utf8' }).filter(name => name.endsWith('.ts') && !name.endsWith('.test.ts'));
const holding = (text: string): string[] => files.filter(name => readFileSync(join('src', name), 'utf8').includes(text)).sort();

describe('the ways into an import', () => {
    it('open one drop from Welcome, Settings, Book Designer and the empty timeline', () => {
        expect(holding('plugin.openImport(')).toEqual(['settings/sections/GeneralSection.ts', 'timetable/DesignerPanel.ts', 'view/TimeLineView.ts', 'view/WelcomeScreen.ts']);
    });

    it('keep both commands together and mount folder review only in the One Drop tab', () => {
        expect(holding('new OnboardingModal(')).toEqual([]);
        expect(holding('new FolderReview(')).toEqual(['oneDrop/OneDropView.ts']);
        for (const id of ['import-manuscript', 'onboard-manuscript']) {
            expect(holding("id: '" + id + "'")).toEqual(['oneDrop/registerOneDrop.ts']);
        }
    });
});
