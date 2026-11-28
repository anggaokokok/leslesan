import { FlatCompat } from '@eslint/eslintrc'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const __filename = fileURLToPath(import.meta.url)
const __dirname = path.dirname(__filename)

// eslint-config-next@15 still ships eslintrc-style configs; bridge them for ESLint 9 flat mode.
const compat = new FlatCompat({ baseDirectory: __dirname })

const eslintConfig = [
  {
    ignores: [
      'node_modules/**',
      '.next/**',
      'output/**',
      'coverage/**',
      'next-env.d.ts',
      '*.tsbuildinfo',
    ],
  },
  ...compat.extends('next/core-web-vitals', 'next/typescript'),
  {
    rules: {
      // Prefer named exports / explicit shapes already used across the codebase.
      '@typescript-eslint/no-explicit-any': 'error',
      '@typescript-eslint/no-unused-vars': [
        'error',
        {
          argsIgnorePattern: '^_',
          varsIgnorePattern: '^_',
          caughtErrorsIgnorePattern: '^_',
        },
      ],
    },
  },
  {
    files: ['tests/**/*.{ts,tsx}', 'scripts/**/*.ts', 'playwright.config.ts', 'vitest.config.ts'],
    rules: {
      // Test fixtures intentionally use loose payloads and Prisma factories.
      '@typescript-eslint/no-explicit-any': 'off',
    },
  },
]

export default eslintConfig
