// Obsidian guideline lint (eslint-plugin-obsidianmd), the whole preset.
//
// Runs via `npm run lint:obsidian:report` and in run-gates.mjs. Any finding
// fails: these are the warnings Obsidian's public scan shows on our page.
//
// Type-aware rules require parserOptions.project; tsconfig includes
// src/**/*.ts and excludes tests, so linting is scoped to non-test src files.
import tsparser from '@typescript-eslint/parser';
import { defineConfig } from 'eslint/config';
import obsidianmd from 'eslint-plugin-obsidianmd';
import { DEFAULT_BRANDS } from 'eslint-plugin-obsidianmd/dist/lib/rules/ui/brands.js';
import { DEFAULT_ACRONYMS } from 'eslint-plugin-obsidianmd/dist/lib/rules/ui/acronyms.js';

// Radial Timeline product vocabulary for obsidianmd/ui/sentence-case.
// `brands` REPLACES the plugin defaults, so the defaults are merged back in.
// Multi-word phrases go in brands (canonical casing is enforced wherever the
// phrase appears); single words that are feature names or frontmatter
// fields/values go in ignoreWords (capitalized occurrences are accepted,
// lowercase occurrences stay untouched).
const RT_BRANDS = [
  ...DEFAULT_BRANDS,
  'Radial Timeline',
  'Saga Timeline',
  'Inquiry Log',
  'Book Manager',
  'Book Details',
  'Book Pages',
  'Book profile',
  'Publishing Setup',
  'Pending Edits',
  'Progress Stage',
  'Author Progress Report',
  'Main Plot',
  'Goals & Sessions',
  'Early Access',
  'Google Fonts',
  'Export folder',
  'Brief + Log',
  'Clear chapter',
  'My Share',
  'Desk Lamps',
  'Desk Lamp',
  'Scrivener',
];

const RT_ACRONYMS = [...DEFAULT_ACRONYMS, 'RT', 'APR', 'POV', 'BETA'];

// Feature names, note/frontmatter field names, and field values that are
// intentionally capitalized mid-sentence in UI strings.
const RT_IGNORE_WORDS = [
  'Inquiry', 'Gossamer', 'Chronologue', 'Narrative', 'Planetary', 'Omnibus',
  'Pandoc', 'Kickstarter', 'Patreon', 'Earth',
  'Pro', 'Core', 'Books', 'Publish', 'Settings',
  'Zero', 'Status', 'Complete', 'Due', 'When', 'Matter', 'Working',
  'StoryLine', 'PDFs', 'IDs',
  'Community',
  // The sharing level's name ("at any level, Private included").
  'Private',
];

// Whole strings the rule should skip: URL/model-id/date/color placeholders,
// keyboard shortcuts, stylized SVG labels, and sentence fragments.
// eslint.obsidian.enforced.config.mjs imports RT_SENTENCE_CASE_OPTIONS so the
// report lane and the enforced ratchet lane agree on the vocabulary.
const RT_IGNORE_REGEX = [
  '^https?://',
  '^e\\.g\\.',
  '^YYYY-MM-DD',
  '^#[0-9a-fA-F]{3,8}$',
  '^XXXX-XXXX-XXXX-XXXX$',
  '^llama3$',
  '⌘V',
  '^"Working"$',
  '^← Prev$',
  '^↑ SHIFT$',
  '^0 TRACES$',
  'Year \\d+',
  '^advanced workflows',
  'StoryLine',
  // Scrivener's own menu path, quoted verbatim in the import help.
  'File → Export',
  // Lowercase roman-numeral samples ("ii.") drawn in the scene-opener previews.
  '^[ivxlcdm]+\\.$',
];

export const RT_SENTENCE_CASE_OPTIONS = {
  enforceCamelCaseLower: true,
  brands: RT_BRANDS,
  acronyms: RT_ACRONYMS,
  ignoreWords: RT_IGNORE_WORDS,
  ignoreRegex: RT_IGNORE_REGEX,
};

export default defineConfig([
  {
    ignores: [
      'release/**',
      'dist/**',
      'main.js',
      '**/*.js',
      '**/*.mjs',
      '**/*.cjs',
      'scripts/**',
      'tests/**',
      'src/**/*.test.ts',
    ],
  },
  ...obsidianmd.configs.recommended,
  {
    files: ['src/**/*.ts'],
    languageOptions: {
      parser: tsparser,
      parserOptions: {
        project: './tsconfig.json',
        tsconfigRootDir: import.meta.dirname,
      },
    },
    rules: {
      'obsidianmd/ui/sentence-case': ['error', RT_SENTENCE_CASE_OPTIONS],
      // Obsidian's scan runs older rules than the package above (they match
      // 0.4.2 line for line on 9.7.0). These two are what only the older ones
      // report.
      'no-restricted-syntax': ['error', {
        selector: 'CallExpression[callee.property.name=/^setCss(Props|Styles)$/] > ObjectExpression > Property[key.type="Literal"]:not([key.value=/^--/])',
        message: "Obsidian's scan warns about a quoted CSS property here. Use setCssStyles({ maxHeight: … }), or a class.",
      }, {
        selector: 'ImportDeclaration[source.value=/^(node:|(assert|buffer|child_process|crypto|events|fs|http|https|net|os|path|process|stream|string_decoder|tls|url|util|zlib)(\\/|$))/]',
        message: "Obsidian's scan warns about any import of a Node module, type imports too. Write typeof import('fs').",
      }],
    },
  },
]);
