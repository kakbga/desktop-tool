'use strict'

// 候选清单里既有真正的界面文案，也有日志、报错记录、代码片段、文件名、
// 快捷键和产品名。只有通过本模块判定的候选才允许送自动翻译并写入词典；
// 其余条目继续留在待审核清单里，由人工决定是否补充词条。

const CATEGORY_LABELS = {
  'ui-copy': '界面文案',
  'empty': '空白文本',
  'no-letters': '没有英文单词',
  'non-english': '已含中文或其他文字',
  'too-long': '过长文本',
  'log-record': '日志记录',
  'error-record': '报错信息',
  'code-snippet': '代码片段',
  'file-name': '文件名或路径',
  'keyboard-shortcut': '快捷键',
  'product-name': '产品名',
  'identifier': '内部标识或技术名词',
  'placeholder': '含变量占位符',
  'fragment': '不完整的半句',
  'single-word': '孤立的单个词',
  'out-of-scope': '不在汉化范围',
  'skip-list': '人工排除',
}

// 只有这些源码里的字符串才可能出现在待审核清单里。
const CANDIDATE_SOURCE = /^app\/src\/(?:ui|main-process\/menu)\//
const EXCLUDED_SOURCE = /(?:dispatcher|stores|build-test-menu|\/test-|dds-converter|syntax-highlighting)/

function inCandidateScope(source) {
  if (typeof source !== 'string') return true
  return CANDIDATE_SOURCE.test(source) && !EXCLUDED_SOURCE.test(source)
}

// 这些名字在翻译结果中必须原样保留，既用于判定“整条就是产品名”，
// 也用于校验译文没有把产品名译成中文。
const BRAND_NAMES = [
  'GitHub Desktop',
  'GitHub Enterprise',
  'GitHub Copilot',
  'Git Credential Manager',
  'GitHub Actions',
  'GitHub',
  'Git LFS',
  'Git',
  'Copilot',
  'Atom',
  'Azure',
  'Anthropic',
  'OpenAI',
  'DeepL',
  'Microsoft',
  'Windows',
  'macOS',
  'Linux',
  'Arm64',
]

// 较长的名字先匹配，避免 "GitHub Desktop" 被 "GitHub" 抢先切开。
const SORTED_BRANDS = [...BRAND_NAMES].sort((a, b) => b.length - a.length)

const CJK = /[\u2e80-\u9fff\uf900-\ufaff\uff00-\uffef]/
const KEYBOARD_NAMES = new Set([
  'ctrl', 'control', 'shift', 'alt', 'option', 'cmd', 'command', 'meta', 'super', 'win',
  'enter', 'return', 'esc', 'escape', 'tab', 'space', 'backspace', 'delete', 'insert',
  'home', 'end', 'pageup', 'pagedown', 'page up', 'page down', 'up', 'down', 'left', 'right',
])
const KEYBOARD_COMBO = /(?:^|\b)(?:Ctrl|Control|Cmd|Command|Alt|Option|Shift|Meta|Super|Win)\s*\+/i
const KEYBOARD_GLYPH = /[\u2318\u2325\u21e7\u2303\u232b\u23ce]/
const FILE_EXTENSION = /\.(?:md|markdown|txt|js|cjs|mjs|jsx|ts|tsx|json|jsonc|ps1|psm1|cmd|bat|sh|yml|yaml|toml|ini|cfg|conf|html|htm|css|scss|less|map|exe|msi|zip|tar|gz|dll|node|ico|svg|png|jpe?g|gif|log|lock|nupkg)$/i
const DOTFILE = /^\.[a-z][\w.-]*$/i
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
const URL_LIKE = /^(?:[a-z][a-z0-9+.-]*:\/\/|www\.)/i
const REPOSITORY_HANDLE = /^[\w.-]+\/[\w.-]+$/
const VERSION_NUMBER = /^v?\d+(?:\.\d+){1,3}$/
const HYPHENATED_TOKENS = /^(?:[a-z][a-z0-9]*(?:-[a-z0-9]+)+)(?:\s+[a-z][a-z0-9]*(?:-[a-z0-9]+)+)+$/
const CSS_SELECTOR = [
  /\s>\s/,
  /^[.#][\w-]+(?:\s+[a-z][\w-]*[.#:][\w-]+)+$/,
  /^[a-z][\w-]*\.[\w-]+(?:\s+(?:[a-z][\w-]*[.#:][\w-]+|[.#:][\w-]+))+$/,
  /^:[\w-]+(?:\s|>|$)/,
]
const FONT_STACK = /(?:SFMono|Consolas|Menlo|Monaco|monospace|Segoe UI|Liberation Mono|Apple Color Emoji)/i
const MARKUP = /<\/?[a-z][\w-]*(?:\s|\/?>)/i
const CODE_CHARACTERS = /[{}<>`]|\b(?:=>|===|!==|&&|\|\|)\b|;/
const DEV_VOCABULARY = /\b(?:ResizeObserver|MutationObserver|IntersectionObserver|SectionList|ErrorBoundary|component|props|callback|reducer|payload|schema|regex|instance|undefined|null)\b/i
const LOG_IDENTIFIER_PREFIX = /^[A-Za-z][A-Za-z0-9]*(?:[A-Z][a-z0-9]+)+:\s/
const LOG_CAMEL_PREFIX = /^[a-z][A-Za-z0-9]*[A-Z][A-Za-z0-9]*:\s/
const LOG_KEYWORD = /\b(?:ready time|load time|elapsed|took)\b/i
const LOG_ACTION_PREFIX = /^(?:URL|CLI|API)\s+action\b/
const LOG_SEPARATOR = /\s-\s/
const LOG_EXECUTION = /^(?:Executing|Running|Finished)\b/
const ERROR_PREFIX = /^(?:Unable|Could not|Couldn't|Cannot|Can't|Failed|Failure|Error|Errors|Invalid|Unexpected|Unsupported|Unknown|Missing|No|Not|Tried|Trying|Expecting|Preventing|Attempted|Warning|Refusing|Denied|Rejected|Timeout|Uncaught|Assertion)\b/i
const ERROR_KEYWORD = /\b(?:failed|failure|error|invalid|unable|cannot|couldn't|unexpected|unsupported|exception|missing|not supported|was provided|will cause|at least one|is not in a valid|only available for|does not appear)\b/i
const PLACEHOLDER = /\$\{|\{[A-Za-z0-9_]+\}|%[sd]\b|%\d+\$[sd]/
const TRAILING_FRAGMENT = /[:,'"\u2018\u2019\u201c\u201d(\[{]$/
const LEADING_FRAGMENT = /^['"\u2018\u2019\u201c\u201d(\[{]/
const SINGLE_CAPITALIZED_WORD = /^[A-Z][a-z]{2,}$/

function count(text, character) {
  return text.split(character).length - 1
}

function isBalanced(text) {
  return (
    count(text, '(') === count(text, ')') &&
    count(text, '[') === count(text, ']') &&
    count(text, '{') === count(text, '}')
  )
}

function isBrandOnly(text) {
  const lower = text.toLowerCase()
  return SORTED_BRANDS.some(brand => brand.toLowerCase() === lower)
}

function isKeyboardShortcut(text) {
  if (KEYBOARD_NAMES.has(text.toLowerCase())) return true
  if (KEYBOARD_COMBO.test(text)) return true
  return KEYBOARD_GLYPH.test(text)
}

function isFileOrPath(text) {
  if (FILE_EXTENSION.test(text)) return true
  if (DOTFILE.test(text)) return true
  if (/^(?:readme|license|changelog|notice)$/i.test(text)) return true
  if (REPOSITORY_HANDLE.test(text)) return true
  return false
}

function isIdentifier(text) {
  if (EMAIL.test(text)) return true
  if (URL_LIKE.test(text)) return true
  if (VERSION_NUMBER.test(text)) return true
  // 全大写缩写（URL、API 等）和单个小写词（main、master 等）都当内部标识处理。
  if (/^[A-Z][A-Z0-9]{1,5}$/.test(text)) return true
  if (/^[a-z][\w-]*$/.test(text)) return true
  return false
}

function isCodeSnippet(text, trimmed) {
  if (/[\r\n]/.test(text)) return true
  if (MARKUP.test(trimmed)) return true
  if (CODE_CHARACTERS.test(trimmed)) return true
  if (FONT_STACK.test(trimmed)) return true
  if (HYPHENATED_TOKENS.test(trimmed)) return true
  if (CSS_SELECTOR.some(pattern => pattern.test(trimmed))) return true
  if (DEV_VOCABULARY.test(trimmed)) return true
  return false
}

function matchesLog(text) {
  if (LOG_IDENTIFIER_PREFIX.test(text)) return true
  if (LOG_CAMEL_PREFIX.test(text)) return true
  if (LOG_KEYWORD.test(text)) return true
  if (LOG_ACTION_PREFIX.test(text)) return true
  if (LOG_EXECUTION.test(text)) return true
  if (LOG_SEPARATOR.test(text)) return true
  return false
}

function matchesError(text) {
  if (ERROR_PREFIX.test(text)) return true
  if (ERROR_KEYWORD.test(text)) return true
  return false
}

/**
 * 判定一条候选是否是可以自动翻译的界面文案。
 *
 * @param {string} value 候选原文
 * @param {{ context?: 'ui'|'error'|'log'|'code'|null, source?: string, skipTexts?: Set<string> }} [options]
 *   context 由生成器从语法树推断：'error' 表示字符串是 Error/异常上报的参数，
 *   'log' 表示是 console/计时器/日志调用的参数，'code' 表示是选择器或事件名等代码参数，
 *   'ui' 表示会直接渲染到界面。source 是源码位置，用来判断是否在汉化范围内。
 * @returns {{ kind: 'ui-copy'|'technical', category: string, label: string }}
 */
function classifyCandidate(value, options = {}) {
  const text = typeof value === 'string' ? value : ''
  const trimmed = text.trim()
  const context = options.context || null
  const skipTexts = options.skipTexts

  if (skipTexts && skipTexts.has(text)) return technical('skip-list')
  if (!inCandidateScope(options.source)) return technical('out-of-scope')
  if (!trimmed) return technical('empty')
  if (CJK.test(text)) return technical('non-english')
  // 至少有一个像英语单词的三字母以上片段。SVG 路径、图标坐标这类数据只有单字母指令。
  if (!/[A-Za-z]{3,}/.test(trimmed)) return technical('no-letters')
  if (trimmed.length > 200) return technical('too-long')

  // 语法树上下文优先：日志、异常和 DOM 选择器里的字符串即使像句子也不是界面文案。
  if (context === 'error') return technical('error-record')
  if (context === 'log') return technical('log-record')
  if (context === 'code') return technical('code-snippet')

  if (isKeyboardShortcut(trimmed)) return technical('keyboard-shortcut')
  if (isBrandOnly(trimmed)) return technical('product-name')
  if (isFileOrPath(trimmed)) return technical('file-name')
  if (isIdentifier(trimmed)) return technical('identifier')
  if (isCodeSnippet(text, trimmed)) return technical('code-snippet')
  if (matchesLog(trimmed)) return technical('log-record')
  if (matchesError(trimmed)) return technical('error-record')
  if (PLACEHOLDER.test(text)) return technical('placeholder')
  if (!isBalanced(trimmed)) return technical('fragment')
  if (LEADING_FRAGMENT.test(trimmed)) return technical('fragment')
  if (TRAILING_FRAGMENT.test(trimmed)) return technical('fragment')

  const words = trimmed.split(/\s+/).filter(Boolean)
  if (words.length === 1) {
    // 界面上完整的单个单词（例如 Options）可以翻译；带空格前缀的残句不算。
    if (context === 'ui' && text === trimmed && SINGLE_CAPITALIZED_WORD.test(trimmed)) return uiCopy()
    return technical('single-word')
  }

  // 剩下的多词文本必须像一句完整的话：以大写字母开头。
  if (!/^[A-Z]/.test(trimmed)) return technical('fragment')

  return uiCopy()
}

function technical(category) {
  return { kind: 'technical', category, label: CATEGORY_LABELS[category] || category }
}

function uiCopy() {
  return { kind: 'ui-copy', category: 'ui-copy', label: CATEGORY_LABELS['ui-copy'] }
}

/**
 * 判定一条字符串是否值得放进待审核清单。清单要覆盖“还没翻译、可能值得人工看一眼”
 * 的字符串，所以这里沿用较宽松的历史规则；是否会自动翻译仍由 classifyCandidate 决定。
 */
function isReviewCandidate(value, options = {}) {
  if (typeof value !== 'string') return false
  if (!inCandidateScope(options.source)) return false
  if (options.displayFragment && value.length <= 1200 && /[A-Za-z]/.test(value) && !/https?:|[{};]/.test(value)) return true
  if (value.length < 4 || value.length > 1200 || /https?:|[{};]|^\[|^--|^[a-z]+-\w+|^(?:Failed|Unknown|Unexpected|Unsupported|Error loading|Tried to|Expecting|Invalid .*type)/.test(value)) return false
  return /[a-z][a-z] (?:[A-Za-z]|$)|^[A-Z][a-z]+(?: [A-Z][a-z]+)*[.!?…]?$/.test(value)
}

/**
 * 找出原文中的产品名，供译后校验使用：译文必须保留这些名字。
 */
function findProtectedTerms(text) {
  return SORTED_BRANDS.filter(brand => {
    const escaped = brand.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    return new RegExp(`(?:^|[^A-Za-z0-9])${escaped}(?:$|[^A-Za-z0-9])`).test(text)
  })
}

module.exports = {
  classifyCandidate,
  isReviewCandidate,
  findProtectedTerms,
  inCandidateScope,
  CATEGORY_LABELS,
  BRAND_NAMES,
}
