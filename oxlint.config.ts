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
    // Kept off: `...(x !== undefined ? { x } : {})` is how this repo leaves keys out of TOML and
    // JSON output (TOML has no undefined); 33 sites would become mutable builder statements.
    'quality/no-conditional-empty-object-spread': 'off',
    // Kept off: it flags `Record<string, T>` tables that are indexed by any string (MIME, TONE) and
    // annotated returns of exported functions, which are part of each file's exports_declared.
    'quality/no-known-value-widening': 'off',
    // Kept off: `Record<string, unknown>` holds parsed TOML and JSON before it is narrowed; a schema
    // per document (zod is already a dependency) is a redesign, not a lint fix.
    'quality/no-unsafe-dictionary-type': 'off',
    // Kept off for now: 10 effects in ui/src reset state when a prop changes. Fixing them means
    // restructuring with `key` resets or derived state, which needs checking in the browser.
    'react/set-state-in-effect': 'off',
    'typescript/no-non-null-assertion': 'off',
    'typescript/no-unsafe-type-assertion': 'off',
  },
  overrides: [
    {
      // Tests build fakes by casting through `unknown` into SDK internals.
      files: ['test/**'],
      rules: { 'quality/no-chained-type-assertions': 'off' },
    },
    {
      // Test helpers stay next to the tests that use them.
      files: ['test/**'],
      rules: { 'unicorn/consistent-function-scoping': 'off' },
    },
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
