import { dirname, join } from 'path';
import { fileURLToPath } from 'url';
import rootConfig from '../../eslint.config.js';

const __dirname = dirname(fileURLToPath(import.meta.url));

export default [
  ...rootConfig,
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
              onlyDependOnLibsWithTags: ['scope:octo'],
              sourceTag: 'scope:octo',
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
  {
    // An error class states each kind of failure it is thrown for; a parent never thrown itself says so.
    files: ['src/errors/*.error.ts'],
    rules: {
      'jsdoc/no-missing-syntax': [
        'error',
        {
          contexts: [
            {
              comment: 'JsdocBlock:has(JsdocTag[tag="throws"])',
              context: 'ClassDeclaration',
              message: 'An error class states its @throws!',
            },
          ],
        },
      ],
    },
  },
  {
    files: ['src/index.type.ts'],
    rules: {
      'no-restricted-syntax': [
        'error',
        {
          message: 'index.type.ts publishes types only: re-export with `export type`.',
          selector: 'Program > :not(ExportNamedDeclaration[exportKind="type"])',
        },
      ],
    },
  },
];
