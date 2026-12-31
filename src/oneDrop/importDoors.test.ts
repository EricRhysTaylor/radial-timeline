/* Every import button opens one drop. Manuscript import has two doors left: its command, and one drop's own screen. */
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const files = readdirSync('src', { recursive: true, encoding: 'utf8' }).filter(name => name.endsWith('.ts') && !name.endsWith('.test.ts'));
const holding = (text: string): string[] => files.filter(name => readFileSync(join('src', name), 'utf8').includes(text)).sort();

describe('the ways into an import', () => {
    it('open one drop from Welcome, Settings, Book Designer and the empty timeline', () => {
        expect(holding('plugin.openImport(')).toEqual(['settings/sections/GeneralSection.ts', 'timetable/DesignerPanel.ts', 'view/TimeLineView.ts', 'view/WelcomeScreen.ts']);
    });

    it('open Manuscript import from its command and from one drop alone', () => {
        expect(holding('new OnboardingModal(')).toEqual(['oneDrop/dropScreen.ts', 'services/CommandRegistrar.ts']);
    });
});
