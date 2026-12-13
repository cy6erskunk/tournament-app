import { defineConfig } from 'eslint/config';
import nextConfig from 'eslint-config-next/core-web-vitals';
import i18next from 'eslint-plugin-i18next';
import tseslint from 'typescript-eslint';

// Report every enabled rule as a warning, so the existing backlog shows up
// without failing CI. Promote rules to errors as their warnings are fixed.
// Only rewrites the preset: rules set explicitly below keep their severity.
const asWarnings = (configs) =>
  configs.map((config) => ({
    ...config,
    rules: Object.fromEntries(
      Object.entries(config.rules ?? {}).map(([name, value]) => {
        const [severity, ...options] = Array.isArray(value) ? value : [value];
        return severity === 'off' || severity === 0
          ? [name, value]
          : [name, ['warn', ...options]];
      }),
    ),
  }));

export default defineConfig(
  ...nextConfig,
  {
    files: ['**/*.{ts,tsx}'],
    extends: asWarnings(tseslint.configs.recommendedTypeChecked),
    languageOptions: {
      parserOptions: {
        projectService: true,
        tsconfigRootDir: import.meta.dirname,
      },
    },
    rules: {
      '@typescript-eslint/no-floating-promises': 'error',
      // React ignores the promise an async event handler returns, so a
      // rejection goes unhandled: call it as `() => void handler()` and catch
      // inside the handler. `void` only satisfies this rule; it can't check
      // that the handler catches
      '@typescript-eslint/no-misused-promises': 'error',
    },
  },
  {
    // Server actions must be async even when they don't await anything
    files: ['src/actions/**'],
    rules: {
      '@typescript-eslint/require-await': 'off',
    },
  },
  {
    // Vitest mocks are loosely typed by nature
    files: ['**/*.test.{ts,tsx}'],
    rules: {
      '@typescript-eslint/require-await': 'off',
      '@typescript-eslint/no-explicit-any': 'off',
      '@typescript-eslint/no-unsafe-argument': 'off',
      '@typescript-eslint/no-unsafe-assignment': 'off',
      '@typescript-eslint/no-unsafe-call': 'off',
      '@typescript-eslint/no-unsafe-member-access': 'off',
      '@typescript-eslint/no-unsafe-return': 'off',
      '@typescript-eslint/unbound-method': 'off',
    },
  },
  {
    plugins: {
      i18next,
    },
    rules: {
      'i18next/no-literal-string': 1,
    },
  },
);
