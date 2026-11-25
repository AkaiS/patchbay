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
    'no-console': 'off',
    'quality/no-array-filter-map': 'off',
    'quality/no-chained-type-assertions': 'off',
    'quality/no-conditional-empty-object-spread': 'off',
    'quality/no-known-value-widening': 'off',
    'quality/no-unknown-returns': 'off',
    'quality/no-unsafe-dictionary-type': 'off',
    'react/set-state-in-effect': 'off',
    'typescript/no-floating-promises': 'off',
    'typescript/no-misused-promises': 'off',
    'typescript/no-non-null-assertion': 'off',
    'typescript/no-unsafe-argument': 'off',
    'typescript/no-unsafe-assignment': 'off',
    'typescript/no-unsafe-call': 'off',
    'typescript/no-unsafe-member-access': 'off',
    'typescript/no-unsafe-return': 'off',
    'typescript/no-unsafe-type-assertion': 'off',
    'typescript/unbound-method': 'off',
    'unicorn/consistent-function-scoping': 'off',
  },
  overrides: [
    {
      // shadcn generates these files with `import * as React`; `shadcn add` would write it back.
      files: ['ui/src/components/ui/**'],
      rules: { 'import/no-namespace': 'off' },
    },
    {
      // The preset's TypeScript override re-enables this rule under its
      // @typescript-eslint alias, so the baseline disables it here too.
      files: ['**/*.{ts,tsx,mts,cts}'],
      rules: { '@typescript-eslint/no-floating-promises': 'off' },
    },
  ],
});
