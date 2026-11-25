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
    'quality/no-array-filter-map': 'off',
    'quality/no-chained-type-assertions': 'off',
    'quality/no-conditional-empty-object-spread': 'off',
    'quality/no-known-value-widening': 'off',
    'quality/no-unknown-returns': 'off',
    'quality/no-unsafe-dictionary-type': 'off',
    'react/set-state-in-effect': 'off',
    'typescript/no-non-null-assertion': 'off',
    'typescript/no-unsafe-type-assertion': 'off',
    'unicorn/consistent-function-scoping': 'off',
  },
  overrides: [
    {
      // The CLI prints its output and the server's log to the terminal.
      files: ['src/cli.ts'],
      rules: { 'no-console': 'off' },
    },
    {
      // shadcn generates these files with `import * as React`; `shadcn add` would write it back.
      files: ['ui/src/components/ui/**'],
      rules: { 'import/no-namespace': 'off' },
    },
  ],
});
