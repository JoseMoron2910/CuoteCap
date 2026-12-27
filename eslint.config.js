import js from '@eslint/js';

// ESLint 9 flat config. Quality gate: 0 errors, 0 warnings
// (package.json runs: eslint . --max-warnings 0).
export default [
  {
    // Runtime directory for SQLite files and sessions; never linted.
    ignores: ['data/**'],
  },
  js.configs.recommended,
  {
    languageOptions: {
      ecmaVersion: 'latest',
      sourceType: 'module',
      globals: {
        console: 'readonly',
        Intl: 'readonly',
        process: 'readonly',
        URL: 'readonly',
      },
    },
    rules: {
      // Basic style, all reported as errors to keep the quality gate strict.
      camelcase: ['error', { properties: 'never' }],
      curly: ['error', 'multi-line'],
      eqeqeq: ['error', 'smart'],
      'no-throw-literal': 'error',
      'no-unused-vars': ['error', { argsIgnorePattern: '^_', varsIgnorePattern: '^_' }],
      'no-var': 'error',
      'object-shorthand': 'error',
      'prefer-const': 'error',
      'prefer-template': 'error',
    },
  },
];
