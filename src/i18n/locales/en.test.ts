import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { en } from './en';

describe('locale placeholders', () => {
    it('uses the double-brace form t() substitutes; a single-brace {name} would ship literally', () => {
        const source = readFileSync(resolve(process.cwd(), 'src/i18n/locales/en.ts'), 'utf8');
        const singleBrace = source.split('\n').filter(line => /(?<!\{)\{[a-zA-Z]+\}(?!\})/.test(line));
        expect(singleBrace).toEqual([]);
    });
});

/*
 * The book's own clock is its Setting time zone (Eric, 2026-12-16): "Home"
 * read as the computer's time zone. Chronologue's TZ choice is Setting (the
 * book's clock) or Scene (each scene's own clock).
 */
describe('the book’s Setting time zone', () => {
    it('names the TZ choice Setting and Scene', () => {
        expect(en.ui.timeLineView.clockHome).toBe('Setting');
        expect(en.ui.timeLineView.clockLocal).toBe('Scene');
        expect(en.ui.generalSection.homeTimeZoneName).toBe('Setting time zone');
    });

    it('never calls the book’s clock home', () => {
        const source = readFileSync(resolve(process.cwd(), 'src/i18n/locales/en.ts'), 'utf8');
        const home = source.split('\n').filter(line => /:\s*'[^']*\b(home time zone|at home|book’s home|same time as home)\b/i.test(line) || /\b(clockHome|home): 'Home'/.test(line));
        expect(home).toEqual([]);
    });
});
