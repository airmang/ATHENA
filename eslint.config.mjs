// 시험이 놓치기 쉬운 잘못만 본다. 글의 모양은 보지 않는다.
import js from '@eslint/js'
import globals from 'globals'

export default [
  {ignores: ['**/node_modules/**', '**/.venv/**', 'app/marked/**', 'app/xterm/**', 'app/samples/**']},
  js.configs.recommended,
  {
    languageOptions: {globals: {...globals.node, ...globals.browser, agent: 'readonly', aside: 'readonly', quick: 'readonly', athena: 'readonly', term: 'readonly'}}, // 뒤의 다섯은 preload가 창에 내놓는 것
    rules: {
      'no-empty': 'off', 'no-control-regex': 'off', 'no-regex-spaces': 'off', 'no-cond-assign': 'off', 'no-useless-escape': 'off', 'no-useless-assignment': 'off',
      'no-unused-vars': ['error', {args: 'none', caughtErrors: 'none', ignoreRestSiblings: true, varsIgnorePattern: '^_'}],
    },
  },
  {files: ['app/tests/**'], rules: {'no-unused-vars': 'off', 'no-irregular-whitespace': 'off'}},
  {files: ['app/tests/check.mjs'], languageOptions: {globals: {lines: 'readonly', gates: 'readonly', drafts: 'readonly', record: 'readonly'}}}, // 띄운 화면 안에 두는 것
  {files: ['**/*.cjs'], languageOptions: {sourceType: 'commonjs'}},
]
