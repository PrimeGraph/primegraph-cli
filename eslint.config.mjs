import js from '@eslint/js';
import prettierConfig from 'eslint-config-prettier';
import eslintPluginImport from 'eslint-plugin-import';
import eslintPluginPrettier from 'eslint-plugin-prettier';
import sonarjs from 'eslint-plugin-sonarjs';
import tseslint from 'typescript-eslint';

export default tseslint.config(
  { ignores: ['dist', 'node_modules', 'coverage'] },

  js.configs.recommended,
  ...tseslint.configs.recommended,

  {
    files: ['**/*.{ts,js,mjs}'],

    settings: {
      'import/resolver': { typescript: { alwaysTryTypes: true } },
    },

    plugins: {
      sonarjs,
      prettier: eslintPluginPrettier,
      import: eslintPluginImport,
    },

    rules: {
      'prettier/prettier': 'error',

      'no-console': 'error',
      'no-nested-ternary': 'error',
      'array-callback-return': 'error',

      '@typescript-eslint/no-explicit-any': 'error',
      '@typescript-eslint/no-non-null-assertion': 'error',

      // The SDK is addressed by its export map subpaths, which the resolver does not follow.
      'import/no-unresolved': ['error', { ignore: ['^@modelcontextprotocol/sdk/'] }],
      'import/order': [
        'error',
        {
          groups: [['builtin', 'external', 'internal']],
          alphabetize: { order: 'asc', caseInsensitive: true },
          'newlines-between': 'always',
        },
      ],

      'sonarjs/cognitive-complexity': ['error', 15],
    },
  },

  prettierConfig,

  {
    files: ['**/*.{ts,js,mjs}'],
    rules: { curly: 'error' },
  },

  {
    files: ['**/*.test.ts'],
    rules: { 'sonarjs/cognitive-complexity': 'off' },
  },
);
