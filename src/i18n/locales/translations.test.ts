import { describe, expect, it } from 'vitest';
import { en } from './en';
import { de } from './de';
import { ja } from './ja';
import { ko } from './ko';
import { zh } from './zh';
import { es } from './es';
import { fr } from './fr';
import { th } from './th';
import { vi } from './vi';

type Tree = { [key: string]: unknown };

function flatten(node: Tree, prefix = '', out: Record<string, string> = {}): Record<string, string> {
    for (const [key, value] of Object.entries(node)) {
        const path = prefix ? `${prefix}.${key}` : key;
        if (typeof value === 'string') out[path] = value;
        else if (value && typeof value === 'object') flatten(value as Tree, path, out);
    }
    return out;
}

const placeholders = (value: string): string =>
    (value.match(/\{\{\s*[\w.]+\s*\}\}/g) ?? []).sort().join(',');

const english = flatten(en as unknown as Tree);
const locales: Record<string, Tree> = { de, ja, ko, zh, es, fr, th, vi } as unknown as Record<string, Tree>;

describe.each(Object.keys(locales))('%s translations', locale => {
    const translated = flatten(locales[locale]);

    it('uses exactly the placeholders of the English string', () => {
        const mismatched = Object.keys(translated).filter(key =>
            placeholders(translated[key]) !== placeholders(english[key] ?? ''));
        expect(mismatched).toEqual([]);
    });

    // New strings ship in English only; a missing key falls back to English.
    // A key English no longer has would never be shown and is out of date.
    it('has no keys English no longer has', () => {
        const stale = Object.keys(translated).filter(key => !(key in english));
        expect(stale).toEqual([]);
    });

    it('does not count copied English actions as translations', () => {
        const keys = [
            'settings.ai.localModels.copied',
            'timelineScaffoldModal.footer.applyButtonCount',
            'timelineScaffoldModal.apply.confirmButton',
            'timelineAuditModal.actions.applyAcceptedCount',
            'timelineScaffoldModal.list.was',
            'timelineScaffoldModal.list.wasText',
        ];
        expect(keys.filter(key => translated[key] === english[key])).toEqual([]);
    });

    it('does not drop source text or retain temporary translation tokens', () => {
        const invalid = Object.keys(translated).filter(key =>
            (english[key]?.trim() && !translated[key].trim()) || /[⟦⟧]|ZXQKEEP\d+ZXQ/.test(translated[key]));
        expect(invalid).toEqual([]);
    });
});

it('uses Korean in the Korean model recommendations', () => {
    const translated = flatten(locales.ko);
    const keys = ['strengthLight', 'memoryNeeded', 'contextK', 'contextM'];
    for (const key of keys) {
        const text = translated[`settings.ai.localModels.${key}`];
        if (text !== undefined) expect(text, key).toMatch(/\p{Script=Hangul}/u);
    }
    expect(translated['ui.colorsSection.colorInputHint']).toContain('16진수');
    expect(translated['ui.colorsSection.colorInputHint']).not.toContain('십진수');
});

it('references each locale’s own retrySketchLink button label in linked-sketch recovery hints', () => {
    for (const [name, locale] of Object.entries(locales)) {
        const flat = flatten(locale);
        const button = flat['markers.retrySketchLink'];
        expect(flat['markers.sketchLinkFailed'], `${name} sketchLinkFailed`).toContain(button);
        expect(flat['markers.sketchLinkRetryThisSession'], `${name} sketchLinkRetryThisSession`).toContain(button);
    }
});

describe.each(['es', 'fr', 'th', 'vi'])('%s protected author syntax', locale => {
    it('preserves inline code examples verbatim', () => {
        const translated = flatten(locales[locale]);
        // Inline code and %%…%% author markers are syntax the author types.
        const snippets = (value: string): string[] => (value.match(/`[^`]+`|%%[^%]+%%/g) ?? []).sort();
        const changed = Object.keys(translated).filter(key =>
            JSON.stringify(snippets(english[key] ?? '')) !== JSON.stringify(snippets(translated[key])));
        expect(changed).toEqual([]);
    });

    it('preserves paragraph boundaries and significant outer whitespace', () => {
        const translated = flatten(locales[locale]);
        const structure = (value: string): string => JSON.stringify([
            value.match(/^\s*/)?.[0], value.match(/\s*$/)?.[0], (value.match(/\n/g) ?? []).length,
        ]);
        const changed = Object.keys(translated).filter(key => structure(english[key] ?? '') !== structure(translated[key]));
        expect(changed).toEqual([]);
    });
});

// Code fixes 2026-12-09 (CODEFIX-2026-12-09): English shortened these two legend texts; the old translations said more.
// A new translation of the shortened text is welcome; the old wording must not come back (release review 2026-12-11).
const OUTDATED_LEGEND_TEXT = new Set([
    'Signatur neu — Signatur-Frage bereit', 'Signatur ausgeführt — Signatur-Ergebnis vorhanden',
    'Distintiva nueva — pregunta distintiva lista', 'Distintiva ejecutada — existe un resultado distintivo',
    'Signature nouvelle — question signature prête', 'Signature exécutée — un résultat signature existe',
    'シグネチャー未実行 — シグネチャー質問が準備完了', 'シグネチャー実行済み — シグネチャーの結果あり',
    '시그니처 신규 — 시그니처 질문 준비됨', '시그니처 실행됨 — 시그니처 결과 있음',
    'ซิกเนเจอร์ใหม่ — คำถามซิกเนเจอร์พร้อมแล้ว', 'ซิกเนเจอร์ทำงานแล้ว — มีผลลัพธ์ซิกเนเจอร์',
    'Đặc trưng mới — câu hỏi đặc trưng đã sẵn sàng', 'Đặc trưng đã chạy — đã có kết quả đặc trưng',
    '特色待运行 — 特色问题已就绪', '特色已运行 — 已有特色结果',
]);

describe('shortened English texts fall back to English until translated again', () => {
    it.each(Object.keys(locales))('%s has no outdated legend text', locale => {
        const translated = flatten(locales[locale]);
        expect(Object.entries(translated).filter(([key, value]) => /\.legendQuestionPro(?:Fresh|Run)$/.test(key) && OUTDATED_LEGEND_TEXT.has(String(value)))).toEqual([]);
    });
});
