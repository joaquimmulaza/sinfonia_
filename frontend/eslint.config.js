import js from '@eslint/js'
import reactHooks from 'eslint-plugin-react-hooks'
import reactRefresh from 'eslint-plugin-react-refresh'
import { defineConfig, globalIgnores } from 'eslint/config'
import globals from 'globals'

export default defineConfig([
    globalIgnores(['dist/**', 'node_modules/**', 'coverage/**']),
    {
        files: ['**/*.{js,jsx}'],
        extends: [
            js.configs.recommended,
            reactHooks.configs.flat.recommended,
            reactRefresh.configs.vite,
        ],
        languageOptions: {
            ecmaVersion: 'latest',
            sourceType: 'module',
            parserOptions: {
                ecmaFeatures: { jsx: true },
            },
            globals: {
                ...globals.browser,
            },
        },
        rules: {
            'no-unused-vars': ['error', {
                argsIgnorePattern: '^_',
                varsIgnorePattern: '^(React|_)',
                caughtErrors: 'none',
            }],
            // Existing screens reset local state when a song, list or query changes. Those updates are
            // intentional and covered by tests; the compiler rule would force a rewrite of working flows.
            'react-hooks/set-state-in-effect': 'off',
            'react-hooks/refs': 'off',
        },
    },
    {
        files: ['vite.config.js', 'tailwind.config.js', 'postcss.config.js', 'eslint.config.js'],
        languageOptions: {
            globals: {
                ...globals.node,
            },
        },
    },
    {
        files: ['api/**/*.js'],
        languageOptions: {
            globals: {
                ...globals.node,
            },
        },
    },
    {
        files: ['public/sw.js'],
        languageOptions: {
            globals: {
                ...globals.serviceworker,
            },
        },
    },
    {
        files: ['src/lib/challenge.js'],
        languageOptions: {
            globals: {
                ...globals.browser,
                Buffer: 'readonly',
            },
        },
    },
    {
        files: ['**/*.{test,spec}.{js,jsx}', 'src/test/**'],
        languageOptions: {
            globals: {
                ...globals.browser,
                ...globals.node,
                ...globals.vitest,
            },
        },
        rules: {
            'react-refresh/only-export-components': 'off',
        },
    },
    {
        files: [
            'src/components/song/Player.jsx',
            'src/components/song/Sweep.jsx',
            'src/components/song/MeaningCard.jsx',
            'src/components/SpotifyConnect.jsx',
            'src/components/brand/Encontro.jsx',
            'src/components/icons/index.jsx',
            'src/components/song/ShareSheet.jsx',
            'src/components/detect/DetectSheet.jsx',
        ],
        rules: {
            'react-refresh/only-export-components': 'off',
        },
    },
])
