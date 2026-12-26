import js from '@eslint/js';
import svelte from 'eslint-plugin-svelte';
import globals from 'globals';

export default [
  {
    ignores: [
      '**/node_modules/',
      '**/dist/',
      '.tools/',
      '.data/',
      'ai-ml/',
      '**/test-results/',
      '**/playwright-report/',
      'driver-app/android/',
    ],
  },
  js.configs.recommended,
  ...svelte.configs['flat/recommended'],
  { languageOptions: { globals: globals.node } },
  { files: ['frontend/**'], languageOptions: { globals: globals.browser } },
  { files: ['scripts/load/*.js'], languageOptions: { globals: { __ENV: 'readonly' } } },
  {
    rules: {
      'no-unused-vars': ['error', { argsIgnorePattern: '^_' }],
      'prefer-const': 'error',
      eqeqeq: 'error',
    },
  },
  // In Svelte, values from $props() and $state() are declared with let even when this code never reassigns them.
  { files: ['**/*.svelte'], rules: { 'prefer-const': 'off' } },
];
