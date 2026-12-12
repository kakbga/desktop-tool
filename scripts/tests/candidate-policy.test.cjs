'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const { classifyCandidate, isReviewCandidate, findProtectedTerms } = require('../candidate-policy.cjs')

function category(text, options) {
  return classifyCandidate(text, options).category
}

test('日志记录不会被当作界面文案', () => {
  for (const text of [
    'App ready time: ',
    'Load time: ',
    'Renderer ready time: ',
    'createRepository: unable to write README at ',
    'RepositorySettings: unable to read root .gitignore file for ',
    'Executing ',
    ' (took ',
    'URL action ',
  ]) {
    assert.equal(classifyCandidate(text).kind, 'technical', text)
  }
})

test('报错记录不会被当作界面文案', () => {
  for (const text of [
    'Unable to resolve repository creation destination',
    "Couldn't parse licenses!",
    'No account found for endpoint',
    'Invalid selected rows that contained a negative number passed to List component. This will cause keyboard navigation and focus problems.',
    'Tip is not in a valid state, which is required to start the cherry-pick flow',
  ]) {
    assert.equal(classifyCandidate(text).kind, 'technical', text)
  }
})

test('语法树标记的报错和日志上下文优先于文案内容', () => {
  assert.equal(category('Something went wrong', { context: 'error' }), 'error-record')
  assert.equal(category('create branch', { context: 'log' }), 'log-record')
  assert.equal(category('Click here to continue', { context: 'code' }), 'code-snippet')
})

test('代码片段不会被当作界面文案', () => {
  for (const text of [
    ':scope > div.dialog-header button.close',
    '#repository-sidebar button.commit-button',
    'div.dialog-header button.close',
    '# Auto detect text files and perform LF normalization\n* text=auto\n',
    'ResizeObserver loop completed with undelivered notifications.',
    "SFMono-Regular, Consolas, Liberation Mono, Menlo, monospace, 'Apple Color Emoji'",
    'branch-name-warning branch-name-error',
    'The regex (',
  ]) {
    assert.equal(classifyCandidate(text).kind, 'technical', text)
  }
})

test('文件名和仓库路径不会被当作界面文案', () => {
  for (const text of ['README.md', '.gitignore', '.gitattributes', 'hubot/cool-repo', '.git/description']) {
    assert.equal(category(text), 'file-name', text)
  }
})

test('快捷键不会被当作界面文案', () => {
  for (const text of ['Ctrl', 'Shift', 'Enter', 'Esc', 'Ctrl+Shift+P']) {
    assert.equal(category(text), 'keyboard-shortcut', text)
  }
  assert.equal(classifyCandidate('⌘').kind, 'technical')
})

test('产品名和内部标识不会被当作界面文案', () => {
  for (const text of ['GitHub Desktop', 'GitHub Copilot', 'GitHub Enterprise', 'Git LFS', 'Git Credential Manager', 'Git', 'Atom', 'Azure', 'Anthropic', 'Arm64']) {
    assert.equal(category(text), 'product-name', text)
  }
  for (const text of ['main', 'master', 'gpt-4o', 'llama3', 'URL', 'support@github.com', 'ghe.com']) {
    assert.equal(classifyCandidate(text).kind, 'technical', text)
  }
})

test('半句话和孤立的单词留给人工审核', () => {
  for (const text of ['create branch', 'create tag', 'stash and checkout', "' as it is outside the bounds", ') returned from ', ' account on', ' database', 'Name: ', 'Path: ']) {
    assert.equal(classifyCandidate(text).kind, 'technical', text)
  }
  assert.equal(category('Database'), 'single-word')
})

test('图标路径等数据不会被当作界面文案', () => {
  assert.equal(classifyCandidate('M10.68 11.74a6 6 0 0 1-7.922-8.982ZM11.5 7Z').kind, 'technical')
  assert.equal(category('M 0,5 10,5 10,6 0,6 Z'), 'no-letters')
})

test('汉化范围外的源码不会进入候选', () => {
  const text = 'Clone this repository to your computer.'
  assert.equal(category(text, { source: 'app/src/lib/foo.ts' }), 'out-of-scope')
  assert.equal(category(text, { source: 'app/src/ui/stores/foo.ts' }), 'out-of-scope')
  assert.equal(category(text, { source: 'app/src/ui/foo.tsx' }), 'ui-copy')
})

test('普通的界面文案可以自动翻译', () => {
  for (const text of [
    'The account used for GitHub API requests and HTTPS authentication.',
    ' This also selects the commit identity used by GitHub Desktop.',
    'This does not change your Git author name or email.',
    'Clone this repository to your computer.',
  ]) {
    assert.equal(classifyCandidate(text).kind, 'ui-copy', JSON.stringify(text))
  }
  assert.equal(category('Options', { context: 'ui' }), 'ui-copy')
})

test('人工排除清单优先于其他判定', () => {
  const skipTexts = new Set(['Clone this repository to your computer.'])
  assert.equal(category('Clone this repository to your computer.', { skipTexts }), 'skip-list')
})

test('已含中文的文本不会重复翻译', () => {
  assert.equal(category('这已经是中文'), 'non-english')
  assert.equal(category('GitHub Desktop 汉化'), 'non-english')
})

test('含变量的半句不会被当作完整文案', () => {
  assert.equal(category(' unable to write ${file} at '), 'code-snippet')
  assert.equal(category('Copy of %s'), 'placeholder')
})

test('待审核清单沿用宽松筛选，技术文本也会列出来', () => {
  assert.equal(isReviewCandidate('Unable to resolve repository creation destination', { source: 'app/src/ui/a.tsx' }), true)
  assert.equal(isReviewCandidate('.gitignore', { source: 'app/src/ui/a.tsx', displayFragment: true }), true)
  assert.equal(isReviewCandidate('Ctrl', { source: 'app/src/ui/a.tsx', displayFragment: true }), true)
  assert.equal(isReviewCandidate(' (', { source: 'app/src/ui/a.tsx', displayFragment: true }), false)
  assert.equal(isReviewCandidate('Clone this repository.', { source: 'app/src/lib/a.ts' }), false)
  assert.equal(isReviewCandidate('M10.68 11.74a6 6 0 0 1-7.922-8.982', { source: 'app/src/ui/a.tsx' }), false)
})

test('产品名在译文中必须保留', () => {
  assert.deepEqual(findProtectedTerms('Open GitHub Desktop with Git.'), ['GitHub Desktop', 'GitHub', 'Git'])
  assert.deepEqual(findProtectedTerms('Clone this repository.'), [])
})
