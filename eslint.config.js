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
  {
    // Browser ESM of the frontend (prompt-06): public/ runs in the browser, so
    // it speaks DOM/fetch globals instead of Node ones. Style rules still apply.
    files: ['public/**/*.js'],
    languageOptions: {
      ecmaVersion: 'latest',
      sourceType: 'module',
      globals: {
        Intl: 'readonly',
        URL: 'readonly',
        URLSearchParams: 'readonly',
        clearInterval: 'readonly',
        clearTimeout: 'readonly',
        console: 'readonly',
        document: 'readonly',
        fetch: 'readonly',
        history: 'readonly',
        location: 'readonly',
        navigator: 'readonly',
        setInterval: 'readonly',
        setTimeout: 'readonly',
        window: 'readonly',
      },
    },
  },
];
