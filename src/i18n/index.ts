/*
 * Radial Timeline (tm) Plugin for Obsidian
 * Copyright (c) 2025 Eric Rhys Taylor
 * Licensed under the Radial Timeline Source-Available License. See LICENSE file for details.
 */

/**
 * i18n - Internationalization for Radial Timeline
 * 
 * Design principles:
 * - English is always complete (the source of truth)
 * - Other languages fall back to English for missing keys
 * - New features only need English strings added
 * - Translators can incrementally add translations
 * 
 * Usage:
 *   import { t } from '../i18n';
 *   .setName(t('settings.general.sourcePath.name'))
 */

import { getLanguage } from 'obsidian';
import { en, type TranslationKeys } from './locales/en';
import { ja } from './locales/ja';
import { zh } from './locales/zh';
import { ko } from './locales/ko';
import { de } from './locales/de';
import { es } from './locales/es';
import { fr } from './locales/fr';
import { th } from './locales/th';
import { vi } from './locales/vi';

// Helper type for deep partial (allows partial translations at any nesting level)
type DeepPartial<T> = {
    [P in keyof T]?: T[P] extends object ? DeepPartial<T[P]> : T[P];
};

export const SUPPORTED_LOCALES = ['en', 'ja', 'zh', 'ko', 'de', 'es', 'fr', 'th', 'vi'] as const;
export type SupportedLocale = typeof SUPPORTED_LOCALES[number];

const localeAliases: Record<string, SupportedLocale> = {
    'zh-cn': 'zh',
    'zh-hans': 'zh',
    'zh-sg': 'zh',
};

// All available locales - add new languages here and to SUPPORTED_LOCALES.
const locales: Record<SupportedLocale, DeepPartial<TranslationKeys>> = {
    en,
    ja,
    zh,
    ko,
    de,
    es,
    fr,
    th,
    vi,
};

function isSupportedLocale(locale: string): locale is SupportedLocale {
    return locale in locales;
}

// Cache the current locale to avoid repeated lookups
let cachedLocale: string | null = null;
let cachedTranslations: TranslationKeys | null = null;

/**
 * Get the current Obsidian locale code
 */
function getCurrentLocale(): string {
    const locale = getLanguage().toLowerCase();
    if (isSupportedLocale(locale)) return locale;
    if (locale in localeAliases) return localeAliases[locale];

    const baseLocale = locale.split('-')[0];
    if (baseLocale !== 'zh' && isSupportedLocale(baseLocale)) {
        return baseLocale;
    }

    return locale;
}

/** Whether a text saved earlier is this string, in any language the plugin has: Obsidian's language may have changed since. */
export function isTextInAnyLanguage(text: string, key: string): boolean {
    return Object.values(locales).some(locale => key.split('.')
        .reduce<unknown>((node, part) => (node as Record<string, unknown> | undefined)?.[part], locale) === text);
}

/**
 * Deep merge translations, with source overriding target for defined values.
 * Uses loose typing since we know the structures are compatible at runtime.
 */
function deepMerge(
    target: Record<string, unknown>,
    source: Record<string, unknown>
): Record<string, unknown> {
    const result = { ...target };
    
    for (const key of Object.keys(source)) {
        const sourceVal = source[key];
        const targetVal = target[key];
        
        if (sourceVal !== undefined) {
            if (
                typeof sourceVal === 'object' && 
                sourceVal !== null && 
                !Array.isArray(sourceVal) &&
                typeof targetVal === 'object' && 
                targetVal !== null
            ) {
                // Recursively merge objects
                result[key] = deepMerge(
                    targetVal as Record<string, unknown>,
                    sourceVal as Record<string, unknown>
                );
            } else {
                // Use the source value directly
                result[key] = sourceVal;
            }
        }
    }
    
    return result;
}

/**
 * Get merged translations for current locale (with English fallback)
 */
function getTranslations(): TranslationKeys {
    const locale = getCurrentLocale();
    
    // Return cached if locale hasn't changed
    if (cachedLocale === locale && cachedTranslations) {
        return cachedTranslations;
    }
    
    cachedLocale = locale;
    
    // Start with English (complete), overlay locale-specific translations
    if (locale === 'en' || !isSupportedLocale(locale)) {
        cachedTranslations = en;
    } else {
        // Merge: English base + locale overrides
        // Cast through unknown is safe because English provides all keys, locale just overrides some
        cachedTranslations = deepMerge(en, locales[locale]) as unknown as TranslationKeys;
    }
    
    return cachedTranslations;
}

/**
 * Get a translated string by dot-notation key
 * 
 * @param key - Dot-notation path like 'settings.general.sourcePath.name'
 * @param vars - Optional variable substitutions: { count: '5' } replaces {{count}}
 * @returns The translated string, or the key itself if not found
 * 
 * @example
 * t('settings.ai.provider.name') // "AI provider"
 */
export function t(key: string, vars?: Record<string, string | number>): string {
    const translations = getTranslations();
    
    // Navigate the nested object by key path
    const keys = key.split('.');
    let value: unknown = translations;
    
    for (const k of keys) {
        if (value && typeof value === 'object' && k in value) {
            value = (value as Record<string, unknown>)[k];
        } else {
            // Key not found - return a bracketed marker for debugging
            console.warn(`[i18n] Missing translation key: ${key}`);
            return `[missing: ${key}]`;
        }
    }
    
    if (typeof value !== 'string') {
        console.warn(`[i18n] Translation key "${key}" is not a string`);
        return `[missing: ${key}]`;
    }
    
    // Variable substitution: {{name}} -> value, in one pass over the template.
    // Values are inserted literally: a `$&` or a `{{other}}` inside a book
    // title, folder name or error message is never re-read as syntax.
    if (vars) {
        return value.replace(/\{\{(\w+)\}\}/g, (placeholder, name: string) =>
            Object.prototype.hasOwnProperty.call(vars, name) ? String(vars[name]) : placeholder);
    }
    
    return value;
}

export type CountedNoun = keyof TranslationKeys['common']['counts'];

/**
 * A counted noun phrase in the current language, e.g. "1 scene" / "3 scenes".
 * Pass the result into a sentence as one placeholder rather than appending
 * a plural ending, which only works in English.
 */
export function tCount(noun: CountedNoun, count: number): string {
    // The shipped languages use singular/other noun forms. French includes
    // zero in its singular category; Thai and Vietnamese always use other.
    const locale = getCurrentLocale();
    const category = new Intl.PluralRules(isSupportedLocale(locale) ? getFormattingLocale() : 'en').select(count);
    const form = category === 'one' ? 'one' : 'other';
    return t(`common.counts.${noun}.${form}`, {
        count: new Intl.NumberFormat(getFormattingLocale()).format(count),
    });
}

/**
 * Clear the locale cache (call when locale might have changed)
 */
export function clearLocaleCache(): void {
    cachedLocale = null;
    cachedTranslations = null;
}

/**
 * Get a BCP-47 locale tag suitable for Intl.DateTimeFormat / Intl.RelativeTimeFormat.
 * Returns the full Obsidian locale (e.g. 'en-US', 'ja', 'de') so date/number
 * formatting respects the user's language setting.
 */
export function getFormattingLocale(): string {
    return getLanguage();
}

/**
 * Get the current locale code (useful for debugging)
 */
export function getLocale(): string {
    return getCurrentLocale();
}
