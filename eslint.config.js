// Lint and format: `npm run lint` fails on any warning, `npm run format` fixes what it can.
import js from '@eslint/js';
import stylistic from '@stylistic/eslint-plugin';
import sonarjs from 'eslint-plugin-sonarjs';
import globals from 'globals';
import tseslint from 'typescript-eslint';

// Spacing and punctuation are enforced; how lists and statements break across lines is left to the author.
const style = indent => {
  const base = stylistic.configs.customize({ indent, quotes: 'single', semi: true, arrowParens: false, braceStyle: 'stroustrup', commaDangle: 'always-multiline' });
  return { ...base, rules: { ...base.rules,
    '@stylistic/list-style': 'off', '@stylistic/max-statements-per-line': 'off', '@stylistic/quote-props': ['error', 'as-needed'],
    '@stylistic/arrow-parens': ['error', 'as-needed'], '@stylistic/quotes': ['error', 'single', { avoidEscape: true }] } };
};
export default tseslint.config(
  { ignores: ['dist/', 'coverage/', 'examples/', 'test/fixtures/', 'test/golden/', '.github/'] },
  js.configs.recommended,
  sonarjs.configs.recommended,
  { languageOptions: { globals: globals.node } },
  {
    rules: {
      // Generated files must not depend on the locale: plain sorts compare code units, as intended.
      'sonarjs/no-alphabetical-sort': 'off',
      // A command-line tool drives git, npm and the generated scripts from the user's PATH.
      'sonarjs/no-os-command-from-path': 'off',
      // Style preferences rather than bugs; the code favours dense expressions.
      'sonarjs/no-nested-conditional': 'off', 'sonarjs/no-nested-template-literals': 'off', 'sonarjs/concise-regex': 'off',
      'sonarjs/cognitive-complexity': 'off', 'sonarjs/regex-complexity': 'off',
      // Regular expressions only read the user's own repository files and configuration, line by line.
      'sonarjs/super-linear-regex': 'off',
    },
  },
  {
    files: ['src/**/*.ts'],
    extends: [...tseslint.configs.strictTypeChecked, style(4)],
    languageOptions: { parserOptions: { projectService: true } },
    rules: {
      // With noUncheckedIndexedAccess, `!` marks lookups known to succeed.
      '@typescript-eslint/no-non-null-assertion': 'off',
      '@typescript-eslint/restrict-template-expressions': ['error', { allowNumber: true }],
    },
  },
  { files: ['**/*.{js,mjs}'], extends: [style(2)], rules: { 'no-unused-vars': ['error', { ignoreRestSiblings: true }] } },
  // End-to-end tests pass functions to the browser.
  { files: ['test/e2e/**'], languageOptions: { globals: globals.browser } },
);
