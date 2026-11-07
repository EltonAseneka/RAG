const js = require('@eslint/js');
const globals = require('globals');

module.exports = [
    {
        ignores: ['node_modules/**', 'vector/**', 'vector_index/**', 'coverage/**', 'files/**', 'temp_*/**']
    },
    js.configs.recommended,
    {
        files: ['**/*.js'],
        languageOptions: {
            ecmaVersion: 'latest',
            sourceType: 'commonjs',
            globals: {
                ...globals.node
            }
        },
        linterOptions: {
            reportUnusedDisableDirectives: 'error'
        },
        rules: {
            'no-unused-vars': ['error', { argsIgnorePattern: '^_', varsIgnorePattern: '^_', caughtErrors: 'none' }],
            'no-var': 'error',
            'prefer-const': 'error',
            eqeqeq: ['error', 'always'],
            curly: ['error', 'multi-line'],
            'no-throw-literal': 'error',
            'no-shadow': 'error',
            'object-shorthand': ['error', 'always'],
            'prefer-template': 'error',
            'no-console': 'error'
        }
    },
    {
        files: ['public/app.js'],
        languageOptions: {
            sourceType: 'script',
            globals: {
                ...globals.browser
            }
        }
    },
    {
        files: ['public/service-worker.js'],
        languageOptions: {
            sourceType: 'script',
            globals: {
                ...globals.serviceworker
            }
        }
    }
];
