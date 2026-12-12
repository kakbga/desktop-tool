#!/usr/bin/env node
'use strict'

// 读取生成器产出的待审核候选清单，把其中“看起来像界面文案”的条目交给 DeepL
// 翻译，合并进词典；日志、报错记录、代码片段、文件名、快捷键和产品名一律跳过，
// 既不会翻译，也不会写入词典。
//
// 用法：node scripts/translate-candidates.cjs [--dist dist] [--report 报告] [--dictionary 词典] [--dry-run]

const fs = require('node:fs')
const path = require('node:path')
const { classifyCandidate, findProtectedTerms, CATEGORY_LABELS } = require('./candidate-policy.cjs')

const projectRoot = path.resolve(__dirname, '..')
const BATCH_SIZE = 40
const BATCH_CHARACTERS = 30000
const MAX_RETRIES = 3
const CJK = /[\u3400-\u9fff\uf900-\ufaff]/

// DeepL 的用词不一定和现有词典一致，这里统一成本仓库的写法：
// 现有词典几乎都用“你”“邮箱”“提交身份”，个别译法用“作者名称”。
// 配置文件的 replacements 会覆盖同名项；更长的词先替换，避免被短词拆开。
const DEFAULT_REPLACEMENTS = {
  '您': '你',
  '电子邮件地址': '邮箱',
  '电子邮件': '邮箱',
  '提交标识': '提交身份',
  '作者姓名': '作者名称',
}

function applyReplacements(text, replacements) {
  const entries = Object.entries(replacements || {}).filter(([from]) => from.length > 0)
  if (!entries.length) return text
  // 一次扫描完成替换：长词优先，替换结果不会被后面的规则再次改写。
  entries.sort((a, b) => b[0].length - a[0].length)
  const pattern = new RegExp(entries.map(([from]) => from.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|'), 'g')
  const table = new Map(entries)
  return text.replace(pattern, match => table.get(match))
}

function compareVersions(left, right) {
  const a = left.split('.').map(Number)
  const b = right.split('.').map(Number)
  for (let i = 0; i < 3; i++) if (a[i] !== b[i]) return a[i] - b[i]
  return 0
}

function findTranslationReport(dist) {
  if (!fs.existsSync(dist)) throw new Error(`输出目录不存在：${dist}`)
  const directories = fs
    .readdirSync(dist, { withFileTypes: true })
    .filter(entry => entry.isDirectory() && /^app-\d+\.\d+\.\d+$/.test(entry.name))
    .map(entry => path.join(dist, entry.name))
  const candidates = []
  for (const directory of directories) {
    const report = path.join(directory, 'translation-report.json')
    if (!fs.existsSync(report)) continue
    candidates.push({ report, version: path.basename(directory).slice(4), modified: fs.statSync(report).mtimeMs })
  }
  if (!candidates.length) throw new Error(`在 ${dist} 中找不到 translation-report.json，请先运行生成命令。`)
  // 生成流程会先写报告再调用本脚本，优先选最近写入的报告；版本号只用于同时间的兜底排序。
  candidates.sort((a, b) => b.modified - a.modified || compareVersions(b.version, a.version))
  return candidates[0].report
}

function readJson(file, description) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, ''))
  } catch (error) {
    throw new Error(`无法读取${description}：${file}（${error.message}）`)
  }
}

function loadDictionary(file) {
  const data = readJson(file, '翻译词典')
  if (data.locale !== 'zh-CN' || !Array.isArray(data.entries)) throw new Error('翻译词典格式无效。')
  return data
}

function loadConfig(file) {
  const config = { targetLang: 'ZH', sourceLang: 'EN', skipTexts: [], skipPatterns: [], replacements: { ...DEFAULT_REPLACEMENTS } }
  if (!fs.existsSync(file)) return config
  const data = readJson(file, '自动翻译配置')
  if (data.targetLang !== undefined) config.targetLang = String(data.targetLang).toUpperCase()
  if (data.sourceLang !== undefined) config.sourceLang = String(data.sourceLang).toUpperCase()
  if (Array.isArray(data.skipTexts)) config.skipTexts = data.skipTexts.filter(item => typeof item === 'string')
  if (Array.isArray(data.skipPatterns)) config.skipPatterns = data.skipPatterns.filter(item => typeof item === 'string')
  if (data.replacements !== undefined) {
    if (typeof data.replacements !== 'object' || data.replacements === null || Array.isArray(data.replacements)) throw new Error('自动翻译配置中的 replacements 必须是“原文: 译文”的对象。')
    for (const [from, to] of Object.entries(data.replacements)) {
      if (!from || typeof to !== 'string') throw new Error(`自动翻译配置中的用词替换无效：${from}`)
      config.replacements[from] = to
    }
  }
  return config
}

function compileSkipPatterns(patterns) {
  const compiled = []
  for (const pattern of patterns) {
    try {
      compiled.push(new RegExp(pattern))
    } catch (error) {
      throw new Error(`自动翻译配置中的排除规则无效：${pattern}（${error.message}）`)
    }
  }
  return compiled
}

// 词典按每条候选的源码位置去重后写入，同一原文的不同来源合并到一条词条。
function collectCandidates(pendingCandidates, options = {}) {
  const skipTexts = options.skipTexts || new Set()
  const skipPatterns = options.skipPatterns || []
  const groups = new Map()
  const skipped = []
  for (const candidate of Array.isArray(pendingCandidates) ? pendingCandidates : []) {
    if (!candidate || typeof candidate.text !== 'string' || typeof candidate.source !== 'string') continue
    let decision
    if (skipTexts.has(candidate.text) || skipPatterns.some(pattern => pattern.test(candidate.text))) {
      decision = { kind: 'technical', category: 'skip-list', label: CATEGORY_LABELS['skip-list'] }
    } else if (candidate.kind === 'ui-copy' || candidate.kind === 'technical') {
      // 生成器已经结合语法树上下文判定过，直接沿用，避免重复推断时丢失上下文。
      decision = { kind: candidate.kind, category: candidate.category || candidate.kind, label: candidate.label || CATEGORY_LABELS[candidate.category] || candidate.category }
    } else {
      decision = classifyCandidate(candidate.text)
    }
    if (decision.kind !== 'ui-copy') {
      skipped.push({ text: candidate.text, source: candidate.source, category: decision.category, label: decision.label })
      continue
    }
    const existing = groups.get(candidate.text)
    if (existing) {
      if (!existing.sources.includes(candidate.source)) existing.sources.push(candidate.source)
      continue
    }
    groups.set(candidate.text, { text: candidate.text, sources: [candidate.source] })
  }
  return { groups: [...groups.values()], skipped }
}

function splitWhitespace(text) {
  const match = /^(\s*)([\s\S]*?)(\s*)$/.exec(text)
  return { leading: match[1], core: match[2], trailing: match[3] }
}

function buildBatches(cores) {
  const batches = []
  let batch = []
  let size = 0
  for (const core of cores) {
    if (batch.length && (batch.length >= BATCH_SIZE || size + core.length > BATCH_CHARACTERS)) {
      batches.push(batch)
      batch = []
      size = 0
    }
    batch.push(core)
    size += core.length
  }
  if (batch.length) batches.push(batch)
  return batches
}

function delay(milliseconds) {
  return new Promise(resolve => setTimeout(resolve, milliseconds))
}

async function requestTranslation(texts, options) {
  const body = new URLSearchParams()
  body.set('source_lang', options.sourceLang)
  body.set('target_lang', options.targetLang)
  body.set('preserve_formatting', '1')
  body.set('split_sentences', 'nonewlines')
  for (const text of texts) body.append('text', text)

  let lastError
  for (let attempt = 0; attempt <= MAX_RETRIES; attempt++) {
    if (attempt) await delay(1000 * 2 ** (attempt - 1))
    let response
    try {
      response = await fetch(options.apiUrl, {
        method: 'POST',
        headers: {
          Authorization: `DeepL-Auth-Key ${options.authKey}`,
          'Content-Type': 'application/x-www-form-urlencoded',
        },
        body,
      })
    } catch (error) {
      lastError = new Error(`无法连接 DeepL：${error.message}`)
      continue
    }
    if (response.ok) {
      const payload = await response.json()
      const translations = Array.isArray(payload.translations) ? payload.translations : []
      if (translations.length !== texts.length) throw new Error(`DeepL 返回的译文数量不符：期望 ${texts.length}，实际 ${translations.length}。`)
      return translations.map(item => (typeof item.text === 'string' ? item.text : ''))
    }
    const detail = (await response.text()).slice(0, 300)
    lastError = new Error(`DeepL 请求失败（HTTP ${response.status}）：${detail}`)
    if (response.status === 429 || response.status >= 500) continue
    const error = new Error(lastError.message)
    error.status = response.status
    throw error
  }
  throw lastError
}

async function translateTexts(texts, options) {
  const translations = new Map()
  const warnings = []
  const batches = buildBatches(texts)
  for (const batch of batches) {
    try {
      const results = await requestTranslation(batch, options)
      batch.forEach((text, index) => translations.set(text, results[index]))
    } catch (error) {
      if (error.status === 401 || error.status === 403) throw error
      if (error.status === 456) {
        warnings.push('DeepL 本月字符额度已用完，剩余候选本次不翻译。')
        break
      }
      warnings.push(error.message)
      break
    }
  }
  return { translations, warnings }
}

/**
 * 校验并还原译文。返回 { translation } 或 { reason }。
 */
function finalizeTranslation(text, translatedCore, replacements = DEFAULT_REPLACEMENTS) {
  const { leading, core, trailing } = splitWhitespace(text)
  if (typeof translatedCore !== 'string' || !translatedCore.trim()) return { reason: 'empty-translation' }
  const translation = leading + applyReplacements(translatedCore.trim(), replacements) + trailing
  if (translation.trim() === core.trim()) return { reason: 'unchanged' }
  if (!CJK.test(translation)) return { reason: 'no-chinese' }
  const missing = findProtectedTerms(core).filter(term => !translation.toLowerCase().includes(term.toLowerCase()))
  if (missing.length) return { reason: `product-name-changed:${missing.join(',')}` }
  return { translation }
}

function mergeEntries(dictionary, translations) {
  const byText = new Map()
  for (const entry of dictionary.entries) byText.set(entry.text, entry)
  const added = []
  const sourcesAdded = []
  for (const item of translations) {
    const invalid = item.sources.find(source => typeof source !== 'string' || !source.startsWith('app/src/'))
    if (invalid !== undefined || !item.sources.length) throw new Error(`自动翻译的源码路径无效：${item.text}`)
    let entry = byText.get(item.text)
    if (!entry) {
      entry = { text: item.text, translation: item.translation, sources: [...item.sources], auto: true }
      dictionary.entries.push(entry)
      byText.set(entry.text, entry)
      added.push({ text: item.text, translation: item.translation, sources: [...item.sources] })
      continue
    }
    const missing = item.sources.filter(source => !entry.sources.includes(source))
    if (!missing.length) continue
    entry.sources.push(...missing)
    sourcesAdded.push({ text: item.text, sources: missing })
  }
  return { added, sourcesAdded }
}

function writeJsonAtomically(file, value, lineEnding) {
  const text = (JSON.stringify(value, null, 2) + '\n').replace(/\n/g, lineEnding)
  fs.mkdirSync(path.dirname(file), { recursive: true })
  const temporary = `${file}.${process.pid}.tmp`
  fs.writeFileSync(temporary, text)
  fs.renameSync(temporary, file)
}

function detectLineEnding(file) {
  try {
    return fs.readFileSync(file, 'utf8').includes('\r\n') ? '\r\n' : '\n'
  } catch {
    return '\n'
  }
}

function writeResult(file, result) {
  if (!file) return
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.writeFileSync(file, JSON.stringify(result, null, 2) + '\n')
}

function summarizeSkipped(skipped) {
  const counts = new Map()
  for (const item of skipped) counts.set(item.label, (counts.get(item.label) || 0) + 1)
  return [...counts.entries()].sort((a, b) => b[1] - a[1])
}

function annotate(message) {
  if (process.env.GITHUB_ACTIONS === 'true') console.log(`::warning::${message}`)
  else console.warn(message)
}

async function translate({ dist, reportFile, dictionaryPath, configPath, resultFile, dryRun = false, limit = Infinity, apiUrl, authKey }) {
  const resolvedReport = reportFile || findTranslationReport(dist)
  const report = readJson(resolvedReport, '翻译统计报告')
  const pendingCandidates = Array.isArray(report.pendingCandidates) ? report.pendingCandidates : []
  const config = loadConfig(configPath)
  const skipPatterns = compileSkipPatterns(config.skipPatterns)
  const skipTexts = new Set(config.skipTexts)
  const { groups, skipped } = collectCandidates(pendingCandidates, { skipTexts, skipPatterns })

  const candidates = groups.slice(0, Number.isFinite(limit) ? limit : groups.length)
  const cores = [...new Set(candidates.map(item => splitWhitespace(item.text).core))]
  const dictionary = loadDictionary(dictionaryPath)
  const result = {
    provider: 'deepl',
    targetLang: config.targetLang,
    candidates: groups.length,
    translated: 0,
    added: 0,
    sourcesAdded: 0,
    skipped: skipped.length,
    warnings: [],
    dictionaryChanged: false,
  }

  // 报告同时记录本次翻译和词典中所有 auto 词条，这样即使某次没有候选需要翻译，
  // 发布的汉化包里也能看到哪些译文来自 DeepL。
  const writeAutoReport = (translated = [], failed = []) => {
    const autoEntries = dictionary.entries
      .filter(entry => entry.auto === true)
      .map(entry => ({ text: entry.text, translation: entry.translation, sources: [...entry.sources] }))
    const autoReport = {
      provider: 'deepl',
      targetLang: config.targetLang,
      summary: {
        candidates: pendingCandidates.length,
        uiCopy: groups.length,
        translated: translated.length,
        added: result.added,
        sourcesAdded: result.sourcesAdded,
        skipped: skipped.length + failed.length,
        autoEntries: autoEntries.length,
        warnings: result.warnings,
      },
      translated,
      skipped: [...skipped, ...failed],
      autoEntries,
    }
    writeJsonAtomically(path.join(path.dirname(resolvedReport), 'auto-translation-report.json'), autoReport, '\n')
  }

  if (dryRun) {
    console.log(`[预览] 待审核候选 ${pendingCandidates.length} 条，其中界面文案 ${groups.length} 条：`)
    for (const item of candidates) console.log(`  - ${JSON.stringify(item.text)}（${item.sources.join(', ')}）`)
    console.log(`[预览] 其余 ${skipped.length} 条按技术文本跳过：${summarizeSkipped(skipped).map(([label, count]) => `${label} ${count}`).join('，')}`)
    writeResult(resultFile, result)
    return result
  }

  if (!candidates.length) {
    console.log('没有需要自动翻译的界面文案候选。')
    writeAutoReport()
    writeResult(resultFile, result)
    return result
  }

  if (!authKey) {
    result.warnings.push('未配置 DEEPL_AUTH_KEY，跳过自动翻译。')
    annotate('未配置 DEEPL_AUTH_KEY，跳过 DeepL 自动翻译。请在仓库 Settings → Secrets and variables → Actions 中添加该密钥。')
    writeAutoReport()
    writeResult(resultFile, result)
    return result
  }

  console.log(`准备用 DeepL 翻译 ${cores.length} 条界面文案（共 ${candidates.length} 条候选）。`)
  const { translations, warnings } = await translateTexts(cores, {
    authKey,
    apiUrl: apiUrl || (authKey.endsWith(':fx') ? 'https://api-free.deepl.com/v2/translate' : 'https://api.deepl.com/v2/translate'),
    targetLang: config.targetLang,
    sourceLang: config.sourceLang,
  })
  result.warnings.push(...warnings)
  for (const warning of warnings) annotate(warning)

  const translated = []
  const failed = []
  for (const item of candidates) {
    const { core } = splitWhitespace(item.text)
    const outcome = finalizeTranslation(item.text, translations.get(core), config.replacements)
    if (outcome.translation === undefined) {
      failed.push({ text: item.text, sources: item.sources, category: 'ui-copy', label: CATEGORY_LABELS['ui-copy'], reason: outcome.reason })
      continue
    }
    translated.push({ text: item.text, translation: outcome.translation, sources: item.sources })
  }
  result.translated = translated.length

  let merge = { added: [], sourcesAdded: [] }
  if (translated.length) {
    merge = mergeEntries(dictionary, translated)
    if (merge.added.length || merge.sourcesAdded.length) {
      writeJsonAtomically(dictionaryPath, dictionary, detectLineEnding(dictionaryPath))
      result.dictionaryChanged = true
    }
  }
  result.added = merge.added.length
  result.sourcesAdded = merge.sourcesAdded.length

  writeAutoReport(translated, failed)
  writeResult(resultFile, result)

  console.log(`DeepL 自动翻译完成：新增 ${result.added} 条词条，补充 ${result.sourcesAdded} 条词条来源，跳过 ${result.skipped} 条技术文本。`)
  if (failed.length) console.log(`另有 ${failed.length} 条译文未通过校验，已保留为待审核候选。`)
  return result
}

function parseArguments(argv) {
  const options = {}
  const names = new Set(['--dist', '--report', '--dictionary', '--config', '--result', '--limit'])
  for (let i = 0; i < argv.length; i++) {
    const argument = argv[i]
    if (argument === '--dry-run') {
      options.dryRun = true
      continue
    }
    if (argument === '--help') {
      options.help = true
      continue
    }
    if (!names.has(argument) || argv[i + 1] === undefined) throw new Error('参数无效，请使用 --help 查看用法。')
    options[argument.slice(2)] = argv[++i]
  }
  return options
}

async function main() {
  const options = parseArguments(process.argv.slice(2))
  if (options.help) {
    console.log('node scripts/translate-candidates.cjs [--dist 输出目录] [--report 统计报告] [--dictionary 词典] [--config 配置] [--result 结果] [--limit 数量] [--dry-run]')
    return
  }
  if (Number(process.versions.node.split('.')[0]) < 22) throw new Error('需要 Node.js 22 或更高版本。')
  const dist = path.resolve(options.dist || path.join(projectRoot, 'dist'))
  const configPath = path.resolve(options.config || path.join(projectRoot, 'locales', 'auto-translate.json'))
  const result = await translate({
    dist,
    reportFile: options.report ? path.resolve(options.report) : undefined,
    dictionaryPath: path.resolve(options.dictionary || path.join(projectRoot, 'locales', 'zh-CN.json')),
    configPath,
    resultFile: path.resolve(options.result || path.join(dist, 'auto-translation-result.json')),
    dryRun: options.dryRun === true,
    limit: options.limit === undefined ? Infinity : Number(options.limit),
    apiUrl: process.env.DEEPL_API_URL,
    authKey: (process.env.DEEPL_AUTH_KEY || '').trim(),
  })
  return result
}

if (require.main === module) {
  main().catch(error => {
    console.error(`自动翻译失败：${error.message}`)
    process.exitCode = 1
  })
}

module.exports = {
  translate,
  collectCandidates,
  finalizeTranslation,
  mergeEntries,
  splitWhitespace,
  applyReplacements,
  DEFAULT_REPLACEMENTS,
  findTranslationReport,
  loadConfig,
  compileSkipPatterns,
}
