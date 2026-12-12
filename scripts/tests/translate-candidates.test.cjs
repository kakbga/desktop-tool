'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const {
  translate,
  collectCandidates,
  finalizeTranslation,
  mergeEntries,
  splitWhitespace,
  applyReplacements,
} = require('../translate-candidates.cjs')

test('拆分并还原首尾空白', () => {
  assert.deepEqual(splitWhitespace(' This also selects. '), { leading: ' ', core: 'This also selects.', trailing: ' ' })
  assert.deepEqual(splitWhitespace('Options'), { leading: '', core: 'Options', trailing: '' })
})

test('译文保留原有的首尾空白', () => {
  assert.deepEqual(finalizeTranslation(' This also selects GitHub Desktop.', '这也会选择 GitHub Desktop。'), {
    translation: ' 这也会选择 GitHub Desktop。',
  })
})

test('译文改动产品名时拒绝写入', () => {
  const outcome = finalizeTranslation('Open GitHub Desktop.', '打开 GitHub 桌面版。')
  assert.ok(outcome.reason.startsWith('product-name-changed'), outcome.reason)
  const viaReplacement = finalizeTranslation('Open GitHub Desktop.', '打开 GitHub Desktop。', { 'GitHub Desktop': 'GitHub 桌面版' })
  assert.ok(viaReplacement.reason.startsWith('product-name-changed'), viaReplacement.reason)
})

test('自动翻译会统一本仓库的用词', () => {
  const replacements = { '您': '你', '电子邮件地址': '邮箱', '电子邮件': '邮箱' }
  assert.deepEqual(finalizeTranslation(' This does not change your email.', ' 这不会更改您的电子邮件地址。', replacements), {
    translation: ' 这不会更改你的邮箱。',
  })
  // 更长的词先替换，避免“电子邮件地址”被“电子邮件”拆开后变成“邮箱地址”。
  assert.equal(applyReplacements('电子邮件地址', { '电子邮件': '邮箱', '电子邮件地址': '邮箱' }), '邮箱')
  assert.equal(applyReplacements('提交标识', { '提交标识': '提交身份' }), '提交身份')
  // 替换只扫描一次，替换结果不会被其他规则二次改写。
  assert.equal(applyReplacements('A', { 'A': 'B', 'B': 'C' }), 'B')
  // 配置里的正则特殊字符按普通文本处理。
  assert.equal(applyReplacements('a.b', { 'a.b': 'x' }), 'x')
})

test('无中文、空译文和未变化的译文都会被拒绝', () => {
  assert.equal(finalizeTranslation('Options', '').reason, 'empty-translation')
  assert.equal(finalizeTranslation('Options', 'Options').reason, 'unchanged')
  assert.equal(finalizeTranslation('Options', 'Choices').reason, 'no-chinese')
})

test('候选按原文去重并合并来源', () => {
  const { groups, skipped } = collectCandidates([
    { text: 'Open', source: 'app/src/ui/a.tsx', kind: 'ui-copy' },
    { text: 'Open', source: 'app/src/ui/b.tsx', kind: 'ui-copy' },
    { text: 'Ctrl', source: 'app/src/ui/c.tsx', kind: 'technical', category: 'keyboard-shortcut', label: '快捷键' },
  ])
  assert.deepEqual(groups, [{ text: 'Open', sources: ['app/src/ui/a.tsx', 'app/src/ui/b.tsx'] }])
  assert.equal(skipped.length, 1)
  assert.equal(skipped[0].category, 'keyboard-shortcut')
})

test('人工排除清单和排除规则优先', () => {
  const result = collectCandidates(
    [
      { text: 'Open', source: 'app/src/ui/a.tsx', kind: 'ui-copy' },
      { text: 'Close', source: 'app/src/ui/a.tsx', kind: 'ui-copy' },
    ],
    { skipTexts: new Set(['Open']), skipPatterns: [new RegExp('^Close$')] }
  )
  assert.equal(result.groups.length, 0)
  assert.deepEqual(result.skipped.map(item => item.category), ['skip-list', 'skip-list'])
})

test('词典合并会新增词条、补充来源并保留人工译文', () => {
  const dictionary = {
    locale: 'zh-CN',
    entries: [
      { text: 'Open', translation: '打开', sources: ['app/src/ui/a.tsx'] },
    ],
  }
  const result = mergeEntries(dictionary, [
    { text: 'Open', translation: '开启', sources: ['app/src/ui/a.tsx', 'app/src/ui/b.tsx'] },
    { text: 'Close', translation: '关闭', sources: ['app/src/ui/c.tsx'] },
  ])
  assert.equal(result.added.length, 1)
  assert.equal(result.sourcesAdded.length, 1)
  const open = dictionary.entries.find(entry => entry.text === 'Open')
  assert.equal(open.translation, '打开')
  assert.deepEqual(open.sources, ['app/src/ui/a.tsx', 'app/src/ui/b.tsx'])
  assert.deepEqual(dictionary.entries.find(entry => entry.text === 'Close'), {
    text: 'Close',
    translation: '关闭',
    sources: ['app/src/ui/c.tsx'],
    auto: true,
  })
})

test('源码路径无效时拒绝写入词典', () => {
  const dictionary = { locale: 'zh-CN', entries: [] }
  assert.throws(() => mergeEntries(dictionary, [{ text: 'Open', translation: '打开', sources: ['ui/a.tsx'] }]), /源码路径无效/)
})

function createWorkspace() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'gd-translate-'))
  const dist = path.join(root, 'dist')
  const appDirectory = path.join(dist, 'app-1.0.0')
  fs.mkdirSync(appDirectory, { recursive: true })
  const dictionaryPath = path.join(root, 'zh-CN.json')
  const reportPath = path.join(appDirectory, 'translation-report.json')
  const resultPath = path.join(root, 'result.json')
  const configPath = path.join(root, 'auto-translate.json')
  fs.writeFileSync(
    reportPath,
    JSON.stringify({
      version: '1.0.0',
      pendingCandidates: [
        { file: 'renderer.js', text: 'Improve this repository', source: 'app/src/ui/a.tsx', line: 1, kind: 'ui-copy', category: 'ui-copy', label: '界面文案' },
        { file: 'renderer.js', text: 'Improve this repository', source: 'app/src/ui/b.tsx', line: 2, kind: 'ui-copy', category: 'ui-copy', label: '界面文案' },
        { file: 'renderer.js', text: 'Open', source: 'app/src/ui/c.tsx', line: 3, kind: 'ui-copy', category: 'ui-copy', label: '界面文案' },
        { file: 'renderer.js', text: 'Ctrl', source: 'app/src/ui/d.tsx', line: 4, kind: 'technical', category: 'keyboard-shortcut', label: '快捷键' },
        { file: 'renderer.js', text: 'Unable to open', source: 'app/src/ui/e.tsx', line: 5, kind: 'technical', category: 'error-record', label: '报错信息' },
      ],
    })
  )
  fs.writeFileSync(
    dictionaryPath,
    JSON.stringify({ locale: 'zh-CN', entries: [{ text: 'Open', translation: '打开', sources: ['app/src/ui/a.tsx'] }] })
  )
  fs.writeFileSync(configPath, JSON.stringify({ targetLang: 'ZH', skipPatterns: [] }))
  return { root, dist, appDirectory, dictionaryPath, reportPath, resultPath, configPath }
}

function withMockDeepL(handler) {
  const original = global.fetch
  const calls = []
  global.fetch = async (url, init) => {
    const params = new URLSearchParams(String(init.body))
    calls.push({ url: String(url), headers: init.headers, params })
    const texts = params.getAll('text')
    return { ok: true, status: 200, json: async () => ({ translations: texts.map(text => ({ text: handler(text) })) }) }
  }
  return { calls, restore: () => { global.fetch = original } }
}

test('DeepL 自动翻译会写入词典并生成报告', async () => {
  const workspace = createWorkspace()
  const mock = withMockDeepL(text => (text === 'Open' ? '打开' : '改进此仓库'))
  try {
    const result = await translate({
      dist: workspace.dist,
      dictionaryPath: workspace.dictionaryPath,
      configPath: workspace.configPath,
      resultFile: workspace.resultPath,
      authKey: 'test-key:fx',
    })

    assert.equal(result.candidates, 2)
    assert.equal(result.translated, 2)
    assert.equal(result.added, 1)
    assert.equal(result.sourcesAdded, 1)
    assert.equal(result.dictionaryChanged, true)
    assert.equal(mock.calls.length, 1)
    assert.equal(mock.calls[0].url, 'https://api-free.deepl.com/v2/translate')
    assert.equal(mock.calls[0].headers.Authorization, 'DeepL-Auth-Key test-key:fx')
    assert.equal(mock.calls[0].params.get('source_lang'), 'EN')
    assert.equal(mock.calls[0].params.get('target_lang'), 'ZH')
    assert.equal(mock.calls[0].params.get('preserve_formatting'), '1')

    const dictionary = JSON.parse(fs.readFileSync(workspace.dictionaryPath, 'utf8'))
    const improved = dictionary.entries.find(entry => entry.text === 'Improve this repository')
    assert.equal(improved.translation, '改进此仓库')
    assert.equal(improved.auto, true)
    assert.deepEqual(improved.sources, ['app/src/ui/a.tsx', 'app/src/ui/b.tsx'])
    const open = dictionary.entries.find(entry => entry.text === 'Open')
    assert.equal(open.translation, '打开')
    assert.deepEqual(open.sources, ['app/src/ui/a.tsx', 'app/src/ui/c.tsx'])

    const autoReport = JSON.parse(fs.readFileSync(path.join(workspace.appDirectory, 'auto-translation-report.json'), 'utf8'))
    assert.equal(autoReport.provider, 'deepl')
    assert.equal(autoReport.summary.translated, 2)
    assert.equal(autoReport.summary.autoEntries, 1)
    assert.equal(autoReport.translated.length, 2)
    assert.equal(autoReport.skipped.length, 2)
    assert.equal(autoReport.autoEntries[0].text, 'Improve this repository')
    assert.equal(autoReport.autoEntries[0].translation, '改进此仓库')

    const savedResult = JSON.parse(fs.readFileSync(workspace.resultPath, 'utf8'))
    assert.equal(savedResult.dictionaryChanged, true)
  } finally {
    mock.restore()
  }
})

test('没有候选时仍会生成自动翻译报告并列出已有 auto 词条', async () => {
  const workspace = createWorkspace()
  fs.writeFileSync(
    workspace.reportPath,
    JSON.stringify({
      version: '1.0.0',
      pendingCandidates: [
        { file: 'renderer.js', text: 'Ctrl', source: 'app/src/ui/d.tsx', line: 4, kind: 'technical', category: 'keyboard-shortcut', label: '快捷键' },
      ],
    })
  )
  fs.writeFileSync(
    workspace.dictionaryPath,
    JSON.stringify({
      locale: 'zh-CN',
      entries: [
        { text: 'Open', translation: '打开', sources: ['app/src/ui/a.tsx'] },
        { text: 'Auto entry', translation: '自动词条', sources: ['app/src/ui/z.tsx'], auto: true },
      ],
    })
  )
  const mock = withMockDeepL(text => text)
  try {
    const result = await translate({
      dist: workspace.dist,
      dictionaryPath: workspace.dictionaryPath,
      configPath: workspace.configPath,
      resultFile: workspace.resultPath,
      authKey: 'test-key:fx',
    })
    assert.equal(result.candidates, 0)
    assert.equal(result.translated, 0)
    assert.equal(mock.calls.length, 0)
    const autoReport = JSON.parse(fs.readFileSync(path.join(workspace.appDirectory, 'auto-translation-report.json'), 'utf8'))
    assert.equal(autoReport.summary.translated, 0)
    assert.equal(autoReport.summary.skipped, 1)
    assert.deepEqual(autoReport.translated, [])
    assert.equal(autoReport.autoEntries.length, 1)
    assert.equal(autoReport.autoEntries[0].text, 'Auto entry')
  } finally {
    mock.restore()
  }
})

test('缺少 DEEPL_AUTH_KEY 时跳过翻译且不调用网络', async () => {
  const workspace = createWorkspace()
  const mock = withMockDeepL(text => text)
  try {
    const result = await translate({
      dist: workspace.dist,
      dictionaryPath: workspace.dictionaryPath,
      configPath: workspace.configPath,
      resultFile: workspace.resultPath,
      authKey: '',
    })
    assert.equal(mock.calls.length, 0)
    assert.equal(result.translated, 0)
    assert.equal(result.dictionaryChanged, false)
    assert.equal(result.warnings.length, 1)
    assert.match(result.warnings[0], /DEEPL_AUTH_KEY/)
    const dictionary = JSON.parse(fs.readFileSync(workspace.dictionaryPath, 'utf8'))
    assert.equal(dictionary.entries.length, 1)
    const autoReport = JSON.parse(fs.readFileSync(path.join(workspace.appDirectory, 'auto-translation-report.json'), 'utf8'))
    assert.match(autoReport.summary.warnings[0], /DEEPL_AUTH_KEY/)
  } finally {
    mock.restore()
  }
})

test('DeepL 返回非中文译文时保留候选不写入词典', async () => {
  const workspace = createWorkspace()
  const mock = withMockDeepL(() => 'Untranslated text')
  try {
    const result = await translate({
      dist: workspace.dist,
      dictionaryPath: workspace.dictionaryPath,
      configPath: workspace.configPath,
      resultFile: workspace.resultPath,
      authKey: 'test-key:fx',
    })
    assert.equal(result.translated, 0)
    assert.equal(result.dictionaryChanged, false)
    const autoReport = JSON.parse(fs.readFileSync(path.join(workspace.appDirectory, 'auto-translation-report.json'), 'utf8'))
    assert.ok(autoReport.skipped.some(item => item.reason === 'no-chinese'))
  } finally {
    mock.restore()
  }
})
