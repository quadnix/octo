import { dirname, join } from 'path';
import { fileURLToPath } from 'url';
import rootConfig from '../../eslint.config.js';

const __dirname = dirname(fileURLToPath(import.meta.url));

export default [
  ...rootConfig,
  {
    ignores: [
      'test/journeys/fixtures/**',
      'test/journeys/results/**',
      'test/knowledge-eval/project/**',
      'test/knowledge-eval/results/**',
    ],
  },
  {
    // The knowledge eval's questions are users' words and recorded ids, not prose of ours.
    files: ['test/knowledge-eval/questions.ts'],
    rules: {
      'spellcheck/spell-checker': 'off',
    },
  },
  {
    files: ['**/*.{ts,tsx}'],
    languageOptions: {
      parserOptions: {
        project: join(__dirname, 'tsconfig.json'),
        tsconfigRootDir: __dirname,
      },
    },
    rules: {
      '@nx/enforce-module-boundaries': [
        'error',
        {
          allow: [],
          depConstraints: [
            {
              onlyDependOnLibsWithTags: [
                'scope:octo',
                'scope:octo-build',
                'scope:octo-event-listeners',
                'scope:octo-mcp',
              ],
              sourceTag: 'scope:octo-mcp',
            },
          ],
        },
      ],
      'boundaries/element-types': [
        'error',
        {
          default: 'allow',
          rules: [],
        },
      ],
      'boundaries/external': ['off'],
      'import/no-unresolved': ['error', { ignore: ['^@modelcontextprotocol/sdk/'] }],
    },
    settings: {
      'boundaries/elements': [
        {
          pattern: 'src',
          type: 'src',
        },
      ],
    },
  },
];
