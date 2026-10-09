module.exports = [
  {
    files: ['**/*.js'],
    languageOptions: {
      ecmaVersion: 'latest',
      sourceType: 'commonjs',
      globals: {
        // Node.js globals
        process: 'readonly',
        __dirname: 'readonly',
        require: 'readonly',
        module: 'readonly',
        exports: 'readonly',
        console: 'readonly',
        __filename: 'readonly',
        AbortController: 'readonly',
        AbortSignal: 'readonly',
        Headers: 'readonly',
        // Browser globals
        window: 'readonly',
        document: 'readonly',
        fetch: 'readonly',
        navigator: 'readonly',
        location: 'readonly',
        URL: 'readonly',
        URLSearchParams: 'readonly',
        setInterval: 'readonly',
        setTimeout: 'readonly',
        clearTimeout: 'readonly',
        clearInterval: 'readonly',
        // Project-specific frontend service globals (loaded via <script> tags in HTML)
        EnvironmentService: 'readonly',
        StorageService: 'readonly',
        alert: 'readonly'
      }
    },
    rules: {
      'indent': ['error', 2, { 'SwitchCase': 1 }],
      'quotes': ['error', 'single', { 'avoidEscape': true }],
      'semi': ['error', 'always'],
      'no-undef': 'error',
      'no-unused-vars': ['warn', { 'varsIgnorePattern': '^_', 'argsIgnorePattern': '^_' }],
      'no-console': 'off',
      'comma-dangle': ['error', 'never'],
      'no-multiple-empty-lines': ['error', { 'max': 1, 'maxEOF': 0 }],
      'no-trailing-spaces': 'error',
      'eol-last': ['error', 'always']
    }
  },
  {
    // Browser script globals — public/js files are loaded as <script> tags, not ES modules.
    // Functions/objects defined in one file are available as window globals in others.
    // ESLint cannot infer script-loading order, so all cross-file references must be declared here.
    files: ['public/js/**/*.js'],
    languageOptions: {
      globals: {
        // Browser storage APIs
        localStorage: 'readonly',
        sessionStorage: 'readonly',
        // External libraries loaded via CDN
        Chart: 'readonly',
        // Analytics (Google Analytics 4)
        dataLayer: 'writable',
        gtag: 'readonly',
        // Project-wide utilities (defined in utils.js, loaded first)
        escapeHtml: 'readonly',
        getFavorites: 'readonly',
        getHistory: 'readonly',
        createEl: 'readonly',
        // Project UI components (loaded as separate script files)
        CONFIG: 'readonly',
        UIController: 'readonly',
        SearchComponent: 'readonly',
        SeasonRenderer: 'readonly',
        AlertRenderer: 'readonly'
      }
    }
  },
  {
    // Jest globals — declared explicitly since eslint-plugin-jest is not installed.
    // Covers all test runner APIs used across the test suite.
    files: ['tests/**/*.js'],
    languageOptions: {
      globals: {
        describe: 'readonly',
        test: 'readonly',
        it: 'readonly',
        expect: 'readonly',
        beforeEach: 'readonly',
        afterEach: 'readonly',
        beforeAll: 'readonly',
        afterAll: 'readonly',
        jest: 'readonly',
        fail: 'readonly',
        // Browser APIs provided by jsdom in frontend test environments
        HTMLCanvasElement: 'readonly',
        Event: 'readonly',
        MouseEvent: 'readonly',
        localStorage: 'readonly',
        sessionStorage: 'readonly',
        AbortSignal: 'readonly'
      }
    }
  }
];
