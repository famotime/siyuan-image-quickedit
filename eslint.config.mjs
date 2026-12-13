import antfu from '@antfu/eslint-config'

export default antfu(
  {
    type: 'lib',
    stylistic: {
      indent: 2,
      quotes: 'single',
      semi: true,
    },

    typescript: true,
    markdown: false,
    yaml: false,
    jsonc: false,

    ignores: [
      'dist',
      'node_modules',
      'developer_docs',
      'docs',
    ],
  },
  {
    files: [
      '*.mjs',
      '*.js',
      '*.ts',
      'scripts/**/*.mjs',
    ],
    rules: {
      'style/semi': 'off',
    },
  },
  {
    rules: {
      'antfu/consistent-list-newline': 'off',
      'antfu/if-newline': 'off',
      'antfu/top-level-function': 'off',

      'eqeqeq': 'off',
      'no-console': 'off',
      'no-empty': 'off',

      'import/consistent-type-specifier-style': 'off',
      'import/first': 'off',
      'node/prefer-global/process': 'off',
      'perfectionist/sort-imports': 'off',
      'perfectionist/sort-named-imports': 'off',

      'regexp/no-super-linear-backtracking': 'warn',
      'regexp/no-unused-capturing-group': 'warn',
      'regexp/optimal-quantifier-concatenation': 'warn',
      'regexp/use-ignore-case': 'off',

      'style/arrow-parens': ['warn', 'always'],
      'style/brace-style': 'off',
      'style/comma-dangle': ['error', 'always-multiline'],
      'style/indent': 'off',
      'style/indent-binary-ops': 'off',
      'style/member-delimiter-style': ['error', {
        multiline: {
          delimiter: 'semi',
          requireLast: true,
        },
        singleline: {
          delimiter: 'semi',
          requireLast: false,
        },
      }],
      'style/no-multiple-empty-lines': ['warn', {
        max: 7,
      }],
      'style/operator-linebreak': ['warn', 'before', {
        overrides: {
          '=': 'ignore',
        },
      }],
      'style/padded-blocks': 'off',
      'style/quotes': 'off',

      'test/consistent-test-it': 'off',
      'test/prefer-lowercase-title': 'off',

      'ts/consistent-type-definitions': 'off',
      'ts/consistent-type-imports': 'off',
      'ts/explicit-function-return-type': 'off',
      'ts/method-signature-style': 'off',
      'ts/no-require-imports': 'off',
      'ts/no-use-before-define': 'off',
      'ts/prefer-literal-enum-member': 'off',
      'ts/strict-boolean-expressions': 'off',

      'unicorn/prefer-dom-node-text-content': 'off',
      'unused-imports/no-unused-imports': 'warn',
      'unused-imports/no-unused-vars': 'warn',
    },
  },
)
