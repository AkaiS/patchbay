import cloudflare from '@cloudflare/oxlint-config';
import { defineConfig } from 'oxlint';

export default defineConfig({
  extends: [cloudflare],
  env: cloudflare.env,
  ignorePatterns: [
    ...cloudflare.ignorePatterns,
    'dist/**',
    '.claude/**',
    'test/fixtures/**',
  ],
  rules: {
    // Migration baseline: rules that failed when the preset was adopted.
    // Each one is re-enabled with its fixes, or kept off with a reason.
    '@nkzw/no-instanceof': 'off',
    'curly': 'off',
    'eqeqeq': 'off',
    'import/consistent-type-specifier-style': 'off',
    'import/no-namespace': 'off',
    'no-console': 'off',
    'no-promise-executor-return': 'off',
    'no-unused-expressions': 'off',
    'no-unused-vars': 'off',
    'prefer-const': 'off',
    'preserve-caught-error': 'off',
    'quality/no-array-filter-map': 'off',
    'quality/no-chained-type-assertions': 'off',
    'quality/no-conditional-empty-object-spread': 'off',
    'quality/no-known-value-widening': 'off',
    'quality/no-unknown-returns': 'off',
    'quality/no-unsafe-dictionary-type': 'off',
    'react/button-has-type': 'off',
    'react/no-unescaped-entities': 'off',
    'react/set-state-in-effect': 'off',
    'typescript/array-type': 'off',
    'typescript/no-floating-promises': 'off',
    'typescript/no-misused-promises': 'off',
    'typescript/no-non-null-assertion': 'off',
    'typescript/no-unnecessary-type-assertion': 'off',
    'typescript/no-unsafe-argument': 'off',
    'typescript/no-unsafe-assignment': 'off',
    'typescript/no-unsafe-call': 'off',
    'typescript/no-unsafe-member-access': 'off',
    'typescript/no-unsafe-return': 'off',
    'typescript/no-unsafe-type-assertion': 'off',
    'typescript/unbound-method': 'off',
    'typescript/use-unknown-in-catch-callback-variable': 'off',
    'unicorn/catch-error-name': 'off',
    'unicorn/consistent-function-scoping': 'off',
    'unicorn/no-useless-promise-resolve-reject': 'off',
    'unicorn/no-useless-spread': 'off',
    'unicorn/numeric-separators-style': 'off',
    'unicorn/prefer-at': 'off',
    'unicorn/prefer-string-raw': 'off',
    'unicorn/prefer-string-replace-all': 'off',
    'unicorn/prefer-structured-clone': 'off',
  },
  overrides: [
    {
      // The preset's TypeScript override re-enables this rule under its
      // @typescript-eslint alias, so the baseline disables it here too.
      files: ['**/*.{ts,tsx,mts,cts}'],
      rules: { '@typescript-eslint/no-floating-promises': 'off' },
    },
  ],
});
