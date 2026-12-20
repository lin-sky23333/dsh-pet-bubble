// Pure helpers and transport/scheduling for dsh-pet-bubble.
// No DSH imports here, so this file can be unit-tested with plain Node.

import { readFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join } from 'node:path'

export const DEFAULT_CONSOLE_URL =
  'ws://127.0.0.1:17788/ws/providers/world%3Aconsole/panels/chat'

/** Discovery file written by the optional Coopanion World extension. */
export const DEFAULT_BRIDGE_FILE = join(homedir(), '.dsh', 'pet-bubble', 'coopanion-world.json')
export const BRIDGE_WORLD_ID = 'dsh-pet-bubble'

export const DEFAULT_CONFIG = Object.freeze({
  enabled: true,
  consoleUrl: DEFAULT_CONSOLE_URL,
  reporterName: 'DSH工作播报',
  preferBridge: true,
  minIntervalMs: 25_000,
  doneMinGapMs: 6_000,
  includeDone: true,
})

export const DEFAULT_TERMINERS = Object.freeze({
  setTimeout: (fn, ms) => setTimeout(fn, ms),
  clearTimeout: (id) => clearTimeout(id),
})

const IGNORED_TOOLS = new Set([
  'compress',
  'decompress',
  'search_context',
  'acp_status',
  'cordis_inspect',
  'get_goal',
  'load_workspace_dependencies',
  // PTC's outer wrapper is not the real work; its nested dispatch events
  // carry the read/write/command calls we actually want to narrate.
  'run_code',
])

export function parseArguments(raw) {
  if (raw && typeof raw === 'object' && !Array.isArray(raw)) return raw
  if (typeof raw !== 'string' || !raw.trim()) return {}
  try {
    const parsed = JSON.parse(raw)
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {}
  } catch {
    return {}
  }
}

/**
 * Strip control/direction characters and prompt-shaped punctuation from any
 * value that came from tool arguments before it is shown to the pet model.
 */
export function sanitizeText(value, max = 56) {
  const text = String(value ?? '')
    .replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2066-\u2069]/g, ' ')
    .replace(/[`<>{}[\]\\【】]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
  if (text.length <= max) return text
  return text.slice(0, Math.max(1, max - 1)).trimEnd() + '…'
}

/**
 * Turn an absolute workspace path into a short, readable relative label.
 * The path is only ever used as a label, never opened or logged.
 */
export function formatTargetPath(value, max = 52) {
  if (typeof value !== 'string') return ''
  let path = value.trim().replace(/^["']|["']$/g, '')
  if (!path) return ''
  path = path.replace(/\\/g, '/').replace(/\/+/g, '/')
  path = path.replace(/^[A-Za-z]:\//, '')
  path = path.replace(/^Users\/[^/]+\//, '')
  path = path.replace(/^Desktop\//, '')
  path = path.replace(/^AppData\/Local\/Temp\//i, '临时/')
  const parts = path.split('/').filter((part) => part && part !== '.')
  path = parts.join('/')
  if (parts.length > 5 || path.length > max) path = '…/' + parts.slice(-3).join('/')
  return sanitizeText(path, max)
}

function targetFrom(args, keys) {
  for (const key of keys) {
    const value = args?.[key]
    if (typeof value === 'string' && value.trim()) return value
  }
  return ''
}

function activity(text, priority) {
  return { text, priority }
}

function parsePatchOperations(args) {
  const patch = targetFrom(args, ['input', 'patch', 'diff'])
  if (!patch) return []
  const operations = []
  for (const line of patch.split(/\r?\n/)) {
    const file = /^\*\*\* (Add|Update|Delete) File:\s*(.+?)\s*$/.exec(line)
    if (file) {
      operations.push({ op: file[1].toLowerCase(), path: file[2] })
      continue
    }
    const move = /^\*\*\* Move to:\s*(.+?)\s*$/.exec(line)
    if (move && operations.length) operations[operations.length - 1].moveTo = move[1]
  }
  return operations
}

function describeMcpTool(lower, original) {
  const server = lower.split('__')[1] || ''
  if (/lumen|photo|image/.test(lower)) return activity('正在处理图片', 2)
  if (/docx|word|office|excel|ppt|slide|pdf/.test(lower)) return activity('正在整理文档', 2)
  if (/ocr/.test(lower)) return activity('正在识别图片文字', 2)
  const label = sanitizeText(server.replace(/[-_]+/g, ' '), 24) || sanitizeText(original, 24) || '外部'
  return activity(`正在借助 ${label} 工具干活`, 1)
}

/**
 * Convert one tool invocation into a short, privacy-conscious activity line.
 * Tool bodies/commands/content are never included: only the tool kind, a
 * shortened path, and an optional sanitized human description are used.
 */
export function describeTool(rawName, rawArgs) {
  const original = String(rawName ?? '').trim()
  if (!original) return null
  const name = original.toLowerCase()
  if (IGNORED_TOOLS.has(name)) return null
  if (name.startsWith('mcp__')) return describeMcpTool(name, original)
  const args = parseArguments(rawArgs)

  if (['read', 'read_file', 'view_file', 'read_text_file'].includes(name)) {
    const target = targetFrom(args, ['file_path', 'path', 'file', 'filename', 'target_file'])
    return activity(target ? `正在查看《${formatTargetPath(target)}》` : '正在查看文件', 2)
  }
  if (['read_image', 'view_image', 'read_image_file'].includes(name)) {
    const target = targetFrom(args, ['file_path', 'path', 'file', 'filename'])
    return activity(target ? `正在看图《${formatTargetPath(target)}》` : '正在看图', 2)
  }
  if (['write', 'write_file', 'create_file', 'write_to_file'].includes(name)) {
    const target = targetFrom(args, ['file_path', 'path', 'file', 'filename', 'target_file'])
    return activity(target ? `正在往《${formatTargetPath(target)}》里写内容` : '正在写入文件', 3)
  }
  if (['edit', 'edit_file', 'replace_in_file', 'str_replace', 'str_replace_editor'].includes(name)) {
    const target = targetFrom(args, ['file_path', 'path', 'file', 'filename', 'target_file'])
    return activity(target ? `正在修改《${formatTargetPath(target)}》` : '正在修改文件', 3)
  }
  if (['apply_patch', 'patch'].includes(name)) {
    const operations = parsePatchOperations(args)
    if (!operations.length) return activity('正在应用一段文件改动', 3)
    const first = operations[0]
    const firstPath = formatTargetPath(first.moveTo || first.path)
    if (operations.length > 1) {
      return activity(`正在改动 ${operations.length} 个文件（先动《${firstPath}》）`, 3)
    }
    if (first.op === 'add') return activity(`正在写入《${firstPath}》`, 3)
    if (first.op === 'delete') return activity(`正在删除《${firstPath}》`, 3)
    if (first.moveTo) return activity(`正在把《${formatTargetPath(first.path)}》改存为《${firstPath}》`, 3)
    return activity(`正在修改《${firstPath}》`, 3)
  }
  if (['grep', 'search', 'ripgrep', 'find_in_files', 'search_files'].includes(name)) {
    const target = targetFrom(args, ['path', 'directory', 'dir', 'file_path'])
    return activity(target ? `正在《${formatTargetPath(target)}》里翻找线索` : '正在翻找线索', 2)
  }
  if (['glob', 'find_files', 'list_files', 'list_directory'].includes(name)) {
    const target = targetFrom(args, ['path', 'directory', 'dir'])
    return activity(target ? `正在翻找《${formatTargetPath(target)}》里的文件` : '正在翻找需要的文件', 2)
  }
  if (['pwsh', 'powershell', 'bash', 'shell', 'run_command', 'exec', 'terminal'].includes(name)) {
    const description = targetFrom(args, ['description', 'title', 'summary'])
    return activity(
      description ? `正在跑命令：${sanitizeText(description, 46)}` : '正在跑终端命令',
      2,
    )
  }
  if (['web_search', 'x_search'].includes(name)) return activity('正在上网查资料', 2)
  if (['web_fetch', 'read_page', 'fetch', 'fetch_url'].includes(name)) {
    let site = ''
    try {
      site = new URL(String(args.url || '')).hostname.replace(/^www\./i, '')
    } catch {
      site = ''
    }
    return activity(site ? `正在读 ${sanitizeText(site, 36)} 上的资料` : '正在读网页资料', 1)
  }
  if (['skill', 'load_skill'].includes(name)) {
    const target = targetFrom(args, ['name', 'skill'])
    return activity(target ? `正在翻看技能手册《${sanitizeText(target, 32)}》` : '正在翻看技能手册', 1)
  }
  if (name === 'job_output') return activity('正在查看后台任务的进展', 2)
  if (name === 'job_list') return activity('正在看看后台还在忙什么', 1)
  if (name === 'job_kill') return activity('正在停掉一个后台任务', 2)
  if (name === 'cua_run_code') {
    const description = targetFrom(args, ['description'])
    return activity(
      description ? `正在电脑上操作：${sanitizeText(description, 44)}` : '正在替你在电脑上操作',
      2,
    )
  }
  if (name === 'cua') {
    const method = targetFrom(args, ['method'])
    if (/^(getCapabilities|listApps|findApps|getApp|listWindows|getState|listActions|getActionSchema)$/.test(method)) {
      return activity('正在查看电脑上的窗口和应用', 2)
    }
    if (/^(screenshot)$/.test(method)) return activity('正在瞅一眼桌面画面', 2)
    if (/^(click|drag|mouseMove|toggleMouse|scroll)$/.test(method)) return activity('正在桌面界面上点一点', 2)
    if (/^(typeText|paste|pressKey|sendKeyEvent)$/.test(method)) return activity('正在桌面界面上敲字', 2)
    return activity('正在替你在电脑上操作', 2)
  }
  if (['subagent', 'subagent_fork', 'agent'].includes(name)) {
    const description = targetFrom(args, ['description', 'name'])
    return activity(
      description ? `正在分派小助手：${sanitizeText(description, 32)}` : '正在分派一个小助手',
      2,
    )
  }
  if (name === 'wait_agent') return activity('正在等协作小助手回话', 1)
  if (name === 'send_message') return activity('正在给协作小助手捎个话', 1)
  if (name === 'list_agents') return activity('正在看看小助手们忙到哪了', 1)
  if (name === 'workflow') return activity('正在编排一段多步流程', 1)
  if (name === 'todo_write') return activity('正在理一理任务清单', 1)
  if (name === 'present') return activity('正在整理要交付的文件', 2)
  if (name === 'ask_user_question') return activity('正在等主人拿个主意', 2)
  if (name === 'create_goal') return activity('正在定下这次的小目标', 1)
  if (name === 'update_goal') return activity('正在更新任务目标', 1)
  if (name === 'plugin_manager') return activity('正在调整 DSH 插件', 1)
  if (['team_task_create', 'team_task_update', 'team_task_list', 'team_task_get'].includes(name)) {
    return activity('正在安排协作任务', 1)
  }
  return activity(`正在调用 ${sanitizeText(original.replace(/[-_]+/g, ' '), 28)} 工具`, 1)
}

export function describeTurnEnd(reason) {
  const kind = String(
    typeof reason === 'string' ? reason : reason?.kind ?? 'completed',
  ).toLowerCase()
  if (kind === 'completed' || kind === 'complete' || kind === 'done') {
    return { kind: 'done', text: '这一轮任务顺利收工啦', priority: 4 }
  }
  if (['aborted', 'cancelled', 'canceled', 'interrupted'].includes(kind)) {
    return { kind: 'done', text: '这一轮被按了暂停键，先停下来了', priority: 4 }
  }
  if (kind === 'error' || kind === 'failed') {
    return { kind: 'done', text: '这一轮碰到点小状况，先停下来了', priority: 4 }
  }
  return { kind: 'done', text: '这一轮告一段落啦', priority: 4 }
}

/**
 * Turn DSH's todo list into counts only. Task titles and other task contents
 * never leave the plugin; bubbles only need to know how many items are done.
 */
export function summarizeTodos(rawTodos) {
  if (!Array.isArray(rawTodos)) return null
  const todos = rawTodos.filter((todo) => todo && typeof todo === 'object')
  if (!todos.length) return null
  const completed = todos.filter((todo) => String(todo.status || '').toLowerCase() === 'completed').length
  return {
    total: todos.length,
    completed,
    remaining: todos.length - completed,
    allDone: completed === todos.length,
  }
}

/**
 * Format the short phrase that pet bubbles can quote verbatim, e.g.
 * "任务完成 1/5". Returns an empty string when there is nothing to report.
 */
export function formatTaskProgress(progress) {
  if (!progress || typeof progress !== 'object') return ''
  const total = Number(progress.total)
  const completed = Number(progress.completed)
  if (!Number.isInteger(total) || !Number.isInteger(completed)) return ''
  if (total <= 0 || completed <= 0 || completed > total) return ''
  return `任务完成 ${completed}/${total}`
}

function progressPromptParts(progress) {
  const label = formatTaskProgress(progress)
  if (!label) return { clause: '', instruction: '' }
  return {
    clause: `（${label}）`,
    instruction: `气泡里请自然带上“${label}”，把完成进度一起告诉主人`,
  }
}

export function buildProgressPrompt(activityText, progress) {
  const text = sanitizeText(activityText, 120)
  const { clause, instruction } = progressPromptParts(progress)
  return (
    `【DSH工作进度·请用 pet_say 转述】DSH 正在替主人干活：${text}${clause}。` +
    '请用一句 12～35 字的俏皮短气泡向主人播报，可带一个【expression, motion】' +
    `${instruction ? `；${instruction}` : ''}；` +
    '不要保持沉默或只记录不发言，不要反问，也不要提及这条提示。'
  )
}

export function buildDonePrompt(activityText, progress) {
  const text = sanitizeText(activityText, 120)
  const { clause, instruction } = progressPromptParts(progress)
  return (
    `【DSH工作进度·请用 pet_say 转述】${text}${clause}。` +
    '请用一句 12～35 字的俏皮短气泡向主人报个信，可带一个【expression, motion】' +
    `${instruction ? `；${instruction}` : ''}；` +
    '不要保持沉默或只记录不发言，不要反问，也不要提及这条提示。'
  )
}

export function buildTestPrompt() {
  return (
    '【DSH桌宠联动·测试气泡】DSH 正在测试和桌宠的联动，请用 pet_say 发一句 12～35 字的俏皮短气泡向主人报个平安，可带一个【expression, motion】；' +
    '不要保持沉默或只记录不发言，不要反问，也不要提及这条提示。'
  )
}

function clampInt(value, fallback, min, max) {
  if (value === undefined || value === null || value === '') return fallback
  const number = Number(value)
  if (!Number.isFinite(number)) return fallback
  return Math.min(max, Math.max(min, Math.round(number)))
}

function isLoopbackHostname(hostname) {
  const host = String(hostname || '').toLowerCase()
  return host === 'localhost' || host === '127.0.0.1' || host === '::1' || host === '[::1]'
}

/**
 * Accept either the full websocket URL or a local http(s) base URL. The pet
 * console URL is deliberately restricted to loopback so progress never leaks
 * to a remote host through a typo in configuration.
 */
export function normalizeConsoleTarget(input) {
  if (typeof input !== 'string' || !input.trim()) {
    return { ok: true, url: DEFAULT_CONSOLE_URL }
  }
  let raw = input.trim()
  try {
    if (/^https?:\/\//i.test(raw)) {
      const base = new URL(raw)
      base.protocol = base.protocol === 'https:' ? 'wss:' : 'ws:'
      if (!base.pathname || base.pathname === '/') {
        base.pathname = '/ws/providers/world%3Aconsole/panels/chat'
      }
      raw = base.toString()
    }
    const url = new URL(raw)
    if (url.protocol !== 'ws:' && url.protocol !== 'wss:') {
      return { ok: false, url: DEFAULT_CONSOLE_URL, reason: 'consoleUrl 必须是 ws:// 或 wss:// 地址' }
    }
    if (!isLoopbackHostname(url.hostname)) {
      return {
        ok: false,
        url: DEFAULT_CONSOLE_URL,
        reason: 'consoleUrl 仅允许本机回环地址（127.0.0.1 / localhost / ::1）',
      }
    }
    return { ok: true, url: raw }
  } catch {
    return { ok: false, url: DEFAULT_CONSOLE_URL, reason: 'consoleUrl 格式不正确' }
  }
}

export function normalizeConfig(rawConfig) {
  const raw = rawConfig && typeof rawConfig === 'object' ? rawConfig : {}
  const target = normalizeConsoleTarget(raw.consoleUrl)
  let reporterName = sanitizeText(raw.reporterName ?? DEFAULT_CONFIG.reporterName, 32)
  if (!reporterName) reporterName = DEFAULT_CONFIG.reporterName
  const result = {
    enabled: raw.enabled !== false && target.ok,
    consoleUrl: target.url,
    reporterName,
    preferBridge: raw.preferBridge !== false,
    minIntervalMs: clampInt(raw.minIntervalMs, DEFAULT_CONFIG.minIntervalMs, 3_000, 600_000),
    doneMinGapMs: clampInt(raw.doneMinGapMs, DEFAULT_CONFIG.doneMinGapMs, 1_000, 60_000),
    includeDone: raw.includeDone !== false,
  }
  if (!target.ok) result.configError = target.reason
  return result
}

/**
 * Rate-limits work updates without dropping the latest meaningful one.
 * Progress updates never come faster than minIntervalMs; a turn-end note may
 * bypass that interval but keeps doneMinGapMs from the previous delivery.
 */
export class BubbleScheduler {
  constructor(options = {}) {
    this.send = typeof options.send === 'function' ? options.send : () => {}
    this.minIntervalMs = clampInt(options.minIntervalMs, DEFAULT_CONFIG.minIntervalMs, 0, 600_000)
    this.doneMinGapMs = clampInt(options.doneMinGapMs, DEFAULT_CONFIG.doneMinGapMs, 0, 60_000)
    this.includeDone = options.includeDone !== false
    this.now = typeof options.now === 'function' ? options.now : () => Date.now()
    this.timers = options.timers || DEFAULT_TERMINERS
    this.onError = typeof options.onError === 'function' ? options.onError : () => {}
    this.lastAttemptAt = -Infinity
    this.lastProgressAt = -Infinity
    this.lastDoneAt = -Infinity
    this.nextProgressAt = -Infinity
    this.pending = null
    this.timer = null
    this.disposed = false
  }

  activity({ text, priority = 1 } = {}) {
    if (typeof text !== 'string' || !text.trim()) return
    this.enqueue({ kind: 'progress', text, priority: Number(priority) || 1 })
  }

  done({ text } = {}) {
    if (!this.includeDone || typeof text !== 'string' || !text.trim()) return
    this.enqueue({ kind: 'done', text, priority: 4 })
  }

  dueAtFor(kind) {
    if (kind === 'done') return Math.max(0, this.lastAttemptAt + this.doneMinGapMs)
    return this.nextProgressAt
  }

  enqueue(item) {
    if (this.disposed) return
    const now = this.now()
    const candidate = { ...item, dueAt: this.dueAtFor(item.kind) }
    if (this.pending) {
      if (candidate.kind === 'progress') {
        if (this.pending.kind === 'done') return
        if (this.pending.priority > candidate.priority) return
      }
      // A newer write/edit (same priority) or a done marker replaces progress.
    }
    const previousDue = this.pending ? this.pending.dueAt : Infinity
    this.pending = candidate
    if (now >= candidate.dueAt) {
      this.clearTimer()
      this.flush()
      return
    }
    this.arm(Math.min(candidate.dueAt, previousDue))
  }

  arm(dueAt) {
    this.clearTimer()
    if (this.disposed) return
    const delay = Math.max(0, dueAt - this.now())
    this.timer = this.timers.setTimeout(() => {
      this.timer = null
      this.flush()
    }, delay)
    if (this.timer && typeof this.timer.unref === 'function') this.timer.unref()
  }

  clearTimer() {
    if (this.timer !== null) {
      try {
        this.timers.clearTimeout(this.timer)
      } catch {}
      this.timer = null
    }
  }

  flush() {
    if (this.disposed || !this.pending) return
    const now = this.now()
    if (now < this.pending.dueAt) {
      this.arm(this.pending.dueAt)
      return
    }
    const item = this.pending
    this.pending = null
    this.lastAttemptAt = now
    if (item.kind === 'progress') {
      this.lastProgressAt = now
      this.nextProgressAt = now + this.minIntervalMs
    } else {
      this.lastDoneAt = now
      // Leave a small breather after the closing bubble so a following turn
      // does not immediately pile another bubble on top.
      this.nextProgressAt = Math.max(
        this.nextProgressAt,
        now + Math.min(this.minIntervalMs, this.doneMinGapMs),
      )
    }
    try {
      this.send(item.text, item)
    } catch (error) {
      this.onError(error)
    }
  }

  /**
   * Apply pacing changes without dropping the newest pending update.
   * Deadlines are recomputed from the last actual sends so shortening an
   * interval can bring a queued bubble forward, and lengthening it postpones
   * one; turning off done bubbles removes only a queued done bubble.
   */
  reconfigure(options = {}) {
    if (this.disposed || !options || typeof options !== 'object') return
    if (options.minIntervalMs !== undefined) {
      this.minIntervalMs = clampInt(options.minIntervalMs, this.minIntervalMs, 0, 600_000)
    }
    if (options.doneMinGapMs !== undefined) {
      this.doneMinGapMs = clampInt(options.doneMinGapMs, this.doneMinGapMs, 0, 60_000)
    }
    if (typeof options.includeDone === 'boolean') this.includeDone = options.includeDone

    let next = -Infinity
    if (Number.isFinite(this.lastProgressAt)) next = this.lastProgressAt + this.minIntervalMs
    if (Number.isFinite(this.lastDoneAt)) {
      next = Math.max(next, this.lastDoneAt + Math.min(this.minIntervalMs, this.doneMinGapMs))
    }
    this.nextProgressAt = next

    if (!this.pending) return
    if (this.pending.kind === 'done' && !this.includeDone) {
      this.pending = null
      this.clearTimer()
      return
    }
    this.pending.dueAt = this.dueAtFor(this.pending.kind)
    this.clearTimer()
    if (this.now() >= this.pending.dueAt) this.flush()
    else this.arm(this.pending.dueAt)
  }

  dispose() {
    this.disposed = true
    this.pending = null
    this.clearTimer()
  }
}

/**
 * Minimal client for Coopanion's local console websocket.
 * It connects lazily, says hello once, keeps only the newest undelivered text,
 * and retries with capped exponential backoff while that text is pending.
 */
export class PetConsoleTransport {
  constructor(options = {}) {
    this.url = options.url || DEFAULT_CONSOLE_URL
    this.name = options.name || DEFAULT_CONFIG.reporterName
    this.timers = options.timers || DEFAULT_TERMINERS
    this.retryBaseMs = options.retryBaseMs ?? 1_000
    this.retryMaxMs = options.retryMaxMs ?? 30_000
    this.createSocket = options.createSocket || defaultCreateSocket
    this.onError = typeof options.onError === 'function' ? options.onError : () => {}
    this.ws = null
    this.ready = false
    this.helloDone = false
    this.connecting = false
    this.closed = false
    this.pendingText = null
    this.reconnectTimer = null
    this.retryDelay = this.retryBaseMs
  }

  async ensureConnected() {
    if (this.closed || this.ws || this.connecting || this.reconnectTimer !== null) return
    this.connecting = true
    let socket
    try {
      socket = await this.createSocket(this.url)
    } catch (error) {
      this.connecting = false
      this.scheduleReconnect()
      this.onError(error)
      return
    }
    this.connecting = false
    if (this.closed) {
      try {
        socket.close()
      } catch {}
      return
    }
    this.ws = socket
    try {
      socket.addEventListener('open', () => this.handleOpen(socket))
      socket.addEventListener('message', (event) => this.handleMessage(socket, event))
      socket.addEventListener('error', (event) => {
        if (this.ws !== socket) return
        this.onError(event?.error || event || new Error('websocket error'))
      })
      socket.addEventListener('close', () => this.handleClose(socket))
      if (socket.readyState === 1) this.handleOpen(socket)
    } catch (error) {
      this.onError(error)
      try {
        socket.close()
      } catch {}
      this.handleClose(socket)
    }
  }

  handleOpen(socket) {
    if (this.ws !== socket || this.closed || this.ready) return
    this.ready = true
    this.helloDone = false
    this.retryDelay = this.retryBaseMs
    this.sendRaw({ type: 'hello', name: this.name }, socket)
  }

  handleMessage(socket, event) {
    if (this.ws !== socket || this.closed) return
    let message
    try {
      message = JSON.parse(String(event?.data ?? ''))
    } catch {
      return
    }
    if (!message || typeof message !== 'object') return
    if (message.type === 'sys' && message.kind === 'rejected') {
      this.onError(new Error(`Coopanion 拒绝了消息：${sanitizeText(message.text, 120)}`))
      return
    }
    if (message.type === 'sys' || message.type === 'msg') {
      if (!this.helloDone) {
        this.helloDone = true
        this.flushPending()
      }
    }
  }

  handleClose(socket) {
    if (this.ws !== socket) return
    this.ws = null
    this.ready = false
    this.helloDone = false
    if (!this.closed && this.pendingText) this.scheduleReconnect()
  }

  sendRaw(payload, socket = this.ws) {
    if (!socket || socket.readyState !== 1) return false
    try {
      socket.send(JSON.stringify(payload))
      return true
    } catch (error) {
      this.onError(error)
      return false
    }
  }

  flushPending() {
    if (!this.pendingText || !this.ws || !this.ready || !this.helloDone) return
    const text = this.pendingText
    if (this.sendRaw({ type: 'msg', text })) this.pendingText = null
  }

  send(text) {
    if (this.closed || typeof text !== 'string' || !text.trim()) return false
    this.pendingText = text
    if (this.ready && this.helloDone) this.flushPending()
    else void this.ensureConnected()
    return true
  }

  /** Drop an undelivered fallback update once a preferred path took over. */
  cancelPending() {
    this.pendingText = null
    if (this.reconnectTimer !== null) {
      try {
        this.timers.clearTimeout(this.reconnectTimer)
      } catch {}
      this.reconnectTimer = null
    }
  }

  status() {
    return {
      connected: Boolean(this.ws && this.ready && this.helloDone),
      queued: Boolean(this.pendingText),
      mode: 'console',
      bridgeConnected: false,
    }
  }

  scheduleReconnect() {
    if (this.closed || this.reconnectTimer !== null || !this.pendingText) return
    const delay = this.retryDelay
    this.retryDelay = Math.min(this.retryMaxMs, Math.max(this.retryBaseMs, this.retryDelay * 2))
    this.reconnectTimer = this.timers.setTimeout(() => {
      this.reconnectTimer = null
      if (!this.closed && this.pendingText) void this.ensureConnected()
    }, delay)
    if (this.reconnectTimer && typeof this.reconnectTimer.unref === 'function') {
      this.reconnectTimer.unref()
    }
  }

  close() {
    this.closed = true
    this.pendingText = null
    if (this.reconnectTimer !== null) {
      try {
        this.timers.clearTimeout(this.reconnectTimer)
      } catch {}
      this.reconnectTimer = null
    }
    const socket = this.ws
    this.ws = null
    this.ready = false
    this.helloDone = false
    if (socket) {
      try {
        socket.close()
      } catch {}
    }
  }
}

/**
 * Read and validate the loopback-only discovery file written by the optional
 * Coopanion World extension. The bearer token never leaves this module except
 * in the Authorization header to the discovered loopback URL.
 */
export function parseBridgeDescriptor(raw) {
  let parsed
  try {
    parsed = JSON.parse(String(raw ?? ''))
  } catch {
    return { ok: false, reason: 'discovery_invalid' }
  }
  if (
    !parsed ||
    typeof parsed !== 'object' ||
    parsed.version !== 1 ||
    parsed.worldId !== BRIDGE_WORLD_ID ||
    typeof parsed.token !== 'string' ||
    !/^[a-f0-9]{64}$/i.test(parsed.token)
  ) {
    return { ok: false, reason: 'discovery_invalid' }
  }
  let url
  try {
    url = new URL(parsed.url)
  } catch {
    return { ok: false, reason: 'discovery_invalid' }
  }
  if (
    url.protocol !== 'http:' ||
    !isLoopbackHostname(url.hostname) ||
    url.username ||
    url.password ||
    url.pathname !== '/v1/notify' ||
    url.search ||
    url.hash
  ) {
    return { ok: false, reason: 'discovery_invalid' }
  }
  return { ok: true, url: url.toString(), token: parsed.token }
}

/**
 * Preferred transport: POST a complete pet_say instruction to the local
 * Coopanion extension. It never throws: every failure becomes a small reason
 * so the delivery router can fall back to the console websocket.
 */
export class PetBridgeTransport {
  constructor(options = {}) {
    this.file = options.file || DEFAULT_BRIDGE_FILE
    this.readFileImpl = options.readFile || ((file) => readFile(file, 'utf8'))
    this.fetchImpl = options.fetchImpl || globalThis.fetch
    this.timeoutMs = clampInt(options.timeoutMs, 1_500, 50, 30_000)
    this.closed = false
    this.controllers = new Set()
  }

  async send(text, kind = 'progress') {
    if (this.closed) return { ok: false, reason: 'closed' }
    if (typeof text !== 'string' || !text.trim()) return { ok: false, reason: 'invalid_text' }
    if (typeof this.fetchImpl !== 'function') return { ok: false, reason: 'fetch_unavailable' }
    let raw
    try {
      raw = await this.readFileImpl(this.file, 'utf8')
    } catch (error) {
      return {
        ok: false,
        reason: error?.code === 'ENOENT' ? 'discovery_missing' : 'discovery_unreadable',
      }
    }
    const descriptor = parseBridgeDescriptor(raw)
    if (!descriptor.ok) return descriptor
    const controller = new AbortController()
    this.controllers.add(controller)
    const timer = setTimeout(() => controller.abort(), this.timeoutMs)
    if (typeof timer.unref === 'function') timer.unref()
    try {
      const response = await this.fetchImpl(descriptor.url, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          authorization: `Bearer ${descriptor.token}`,
        },
        body: JSON.stringify({
          version: 1,
          kind: kind === 'done' ? 'done' : kind === 'test' ? 'test' : 'progress',
          text,
          format: 'prompt',
        }),
        signal: controller.signal,
        redirect: 'error',
      })
      if (response && response.ok) return { ok: true, reason: null }
      return { ok: false, reason: `http_${response?.status ?? 0}` }
    } catch (error) {
      if (error?.name === 'AbortError' || controller.signal.aborted) return { ok: false, reason: 'timeout' }
      return { ok: false, reason: 'network' }
    } finally {
      clearTimeout(timer)
      this.controllers.delete(controller)
    }
  }

  close() {
    this.closed = true
    for (const controller of this.controllers) {
      try {
        controller.abort()
      } catch {}
    }
    this.controllers.clear()
  }
}

/**
 * Prefer the direct local extension WebUI pipeline, falling back to the
 * console websocket whenever discovery is absent, stale, unauthorized, or
 * unreachable. The newest update wins; stale bridge results are ignored.
 */
export class PetDeliveryTransport {
  constructor(options = {}) {
    if (!options.consoleTransport || typeof options.consoleTransport.send !== 'function') {
      throw new TypeError('PetDeliveryTransport requires consoleTransport.send')
    }
    this.console = options.consoleTransport
    this.bridge = options.bridge || null
    this.preferBridge = options.preferBridge !== false && Boolean(this.bridge)
    this.onError = typeof options.onError === 'function' ? options.onError : () => {}
    this.mode = 'console'
    this.bridgeConnected = false
    this.lastBridgeReason = null
    this.inFlight = 0
    this.sequence = 0
    this.closed = false
  }

  send(text, item = {}) {
    if (this.closed || typeof text !== 'string' || !text.trim()) return false
    if (!this.preferBridge || !this.bridge) return Boolean(this.console.send(text))
    const kind = item?.kind === 'done' ? 'done' : item?.kind === 'test' ? 'test' : 'progress'
    const id = ++this.sequence
    this.inFlight += 1
    void Promise.resolve()
      .then(() => this.bridge.send(text, kind))
      .then(
        (result) => {
          if (this.closed || id !== this.sequence) return
          if (result?.ok) {
            this.bridgeConnected = true
            this.lastBridgeReason = null
            this.mode = 'bridge'
            try {
              this.console.cancelPending?.()
            } catch {}
            return
          }
          this.bridgeConnected = false
          this.lastBridgeReason = result?.reason || 'unavailable'
          this.mode = 'console'
          try {
            this.console.send(text)
          } catch (error) {
            this.onError(error)
          }
        },
        (error) => {
          if (this.closed || id !== this.sequence) return
          this.bridgeConnected = false
          this.lastBridgeReason = 'network'
          this.mode = 'console'
          this.onError(error)
          try {
            this.console.send(text)
          } catch (sendError) {
            this.onError(sendError)
          }
        },
      )
      .finally(() => {
        this.inFlight = Math.max(0, this.inFlight - 1)
      })
    return true
  }

  status() {
    const base = typeof this.console.status === 'function' ? this.console.status() : {}
    const connected =
      this.mode === 'bridge'
        ? this.bridgeConnected
        : this.inFlight > 0 && this.preferBridge
          ? false
          : Boolean(base.connected)
    return {
      connected,
      queued: Boolean(this.inFlight > 0 || base.queued),
      mode: this.mode,
      bridgeConnected: this.bridgeConnected,
      lastBridgeReason: this.lastBridgeReason,
    }
  }

  close() {
    this.closed = true
    try {
      this.console.close?.()
    } catch {}
    try {
      this.bridge?.close?.()
    } catch {}
  }
}

async function defaultCreateSocket(url) {
  if (typeof globalThis.WebSocket === 'function') return new globalThis.WebSocket(url)
  const module = await import('ws')
  const WebSocketImpl = module.default || module.WebSocket
  return new WebSocketImpl(url)
}

/**
 * The glue between DSH session events and the Coopanion console transport.
 * Kept free of DSH imports so the full event path can be tested hermetically.
 */
export function createPetRuntime(rawConfig, dependencies = {}) {
  let config = normalizeConfig(rawConfig)
  const logger = dependencies.logger || console
  const now = dependencies.now || (() => Date.now())
  const timers = dependencies.timers || DEFAULT_TERMINERS
  if (!config.enabled) {
    if (config.configError && typeof logger.warn === 'function') {
      logger.warn(`[dsh-pet-bubble] ${config.configError}，插件已停用`)
    }
    return {
      enabled: false,
      config,
      handleSessionEvent() {},
      forgetSession() {},
      close() {},
      updateConfig() {
        return config
      },
      sendTest() {
        return { accepted: false, reason: 'disabled' }
      },
      status() {
        return { enabled: false, connected: false, queued: false }
      },
    }
  }
  const logTransportError = (error) => {
    if (typeof logger.debug === 'function') {
      logger.debug(`[dsh-pet-bubble] 连接/发送暂时失败：${sanitizeText(error?.message || error, 160)}`)
    }
  }
  let transport
  if (dependencies.transport) {
    transport = dependencies.transport
  } else {
    const consoleTransport =
      dependencies.consoleTransport ||
      new PetConsoleTransport({
        url: config.consoleUrl,
        name: config.reporterName,
        timers,
        createSocket: dependencies.createSocket,
        onError: logTransportError,
      })
    if (config.preferBridge) {
      const bridge = Object.prototype.hasOwnProperty.call(dependencies, 'bridge')
        ? dependencies.bridge
        : new PetBridgeTransport({ timers, onError: logTransportError })
      transport = new PetDeliveryTransport({
        consoleTransport,
        bridge,
        preferBridge: Boolean(bridge),
        onError: logTransportError,
      })
    } else {
      transport = consoleTransport
    }
  }
  const scheduler = new BubbleScheduler({
    send: (text, item) => transport.send(text, item),
    minIntervalMs: config.minIntervalMs,
    doneMinGapMs: config.doneMinGapMs,
    includeDone: config.includeDone,
    now,
    timers,
    onError: (error) => {
      if (typeof logger.debug === 'function') {
        logger.debug(`[dsh-pet-bubble] 调度失败：${sanitizeText(error?.message || error, 160)}`)
      }
    },
  })
  const currentTurn = new Map()
  const activeTurn = new Map()
  const taskProgress = new Map()

  function sessionKey(session) {
    return String(session?.id ?? session?.sessionId ?? 'default')
  }

  function progressForTurn(key, turn) {
    const tracked = taskProgress.get(key)
    if (!tracked || tracked.turn !== turn) return null
    return tracked
  }

  function isTodoMilestone(next, previous) {
    return Boolean(
      next &&
        next.completed > 0 &&
        (next.completed > (previous?.completed ?? 0) ||
          (next.allDone && !(previous?.allDone ?? false))),
    )
  }

  function announceTodoProgress(key, turn, next) {
    const progress = { turn, ...next }
    taskProgress.set(key, progress)
    activeTurn.set(key, turn)
    scheduler.activity({
      text: buildProgressPrompt('刚刚又完成了一项任务，来报个进度', progress),
      priority: 3,
    })
  }

  // A direct todo_write call already carries the new list. Announce a fresh
  // completion from the call itself so it is not hidden behind the generic
  // "organizing the task list" update; the following todo/write event then
  // sees the same snapshot and stays quiet instead of double-announcing.
  function announceTodoCall(key, turn, name, rawArgs) {
    if (String(name ?? '').toLowerCase() !== 'todo_write') return false
    const args = parseArguments(rawArgs)
    if (!args || !Array.isArray(args.todos)) return false
    const next = summarizeTodos(args.todos)
    if (!isTodoMilestone(next, progressForTurn(key, turn))) return false
    announceTodoProgress(key, turn, next)
    return true
  }

  function handleSessionEvent(session, event) {
    try {
      if (!event || typeof event !== 'object') return
      const type = event.type
      const data = event.data && typeof event.data === 'object' ? event.data : {}
      const key = sessionKey(session)

      if (type === 'turn/start') {
        if (data.turn !== undefined) currentTurn.set(key, data.turn)
        activeTurn.delete(key)
        taskProgress.delete(key)
        return
      }
      if (type === 'tool/call') {
        if (data.turn !== undefined) currentTurn.set(key, data.turn)
        const turn = currentTurn.get(key) ?? data.turn ?? 0
        if (announceTodoCall(key, turn, data.name, data.arguments)) return
        const described = describeTool(data.name, data.arguments)
        if (!described) return
        activeTurn.set(key, turn)
        scheduler.activity({
          text: buildProgressPrompt(described.text, progressForTurn(key, turn)),
          priority: described.priority,
        })
        return
      }
      if (type === 'tool/ptc-dispatch-start') {
        const turn = currentTurn.get(key) ?? 0
        if (announceTodoCall(key, turn, data.name, data.arguments)) return
        const described = describeTool(data.name, data.arguments)
        if (!described) return
        activeTurn.set(key, turn)
        scheduler.activity({
          text: buildProgressPrompt(described.text, progressForTurn(key, turn)),
          priority: described.priority,
        })
        return
      }
      if (type === 'todo/write') {
        const next = summarizeTodos(data.todos)
        if (!next) {
          taskProgress.delete(key)
          return
        }
        const turn = currentTurn.get(key) ?? 0
        const previous = progressForTurn(key, turn)
        if (!isTodoMilestone(next, previous)) {
          taskProgress.set(key, { turn, ...next })
          return
        }
        announceTodoProgress(key, turn, next)
        return
      }
      if (type === 'turn/end') {
        const turn = data.turn ?? currentTurn.get(key) ?? 0
        const wasActive = activeTurn.get(key) === turn
        const progress = progressForTurn(key, turn)
        if (!taskProgress.has(key) || taskProgress.get(key)?.turn === turn) taskProgress.delete(key)
        activeTurn.delete(key)
        if (currentTurn.get(key) === undefined || currentTurn.get(key) === turn) currentTurn.delete(key)
        if (!wasActive) return
        const described = describeTurnEnd(data.reason)
        scheduler.done({ text: buildDonePrompt(described.text, progress) })
      }
    } catch (error) {
      if (typeof logger.warn === 'function') {
        logger.warn(`[dsh-pet-bubble] 处理事件失败：${sanitizeText(error?.message || error, 160)}`)
      }
    }
  }

  function updateConfig(rawConfig) {
    const patch = rawConfig && typeof rawConfig === 'object' ? rawConfig : {}
    const next = normalizeConfig({
      ...config,
      ...patch,
      // The settings page tunes pacing only. Keeping the transport pinned to
      // the patch config means a bad settings file can never redirect bubbles.
      consoleUrl: config.consoleUrl,
      reporterName: config.reporterName,
    })
    if (!next.enabled) return config
    config = next
    scheduler.reconfigure({
      minIntervalMs: config.minIntervalMs,
      doneMinGapMs: config.doneMinGapMs,
      includeDone: config.includeDone,
    })
    return config
  }

  function sendTest() {
    if (!config.enabled) return { accepted: false, reason: 'disabled' }
    return { accepted: Boolean(transport.send(buildTestPrompt(), { kind: 'test' })) }
  }

  function status() {
    const detail =
      typeof transport.status === 'function'
        ? transport.status()
        : {
            connected: Boolean(transport.ws && transport.ready && transport.helloDone),
            queued: Boolean(transport.pendingText),
          }
    return {
      enabled: true,
      connected: Boolean(detail.connected),
      queued: Boolean(detail.queued || scheduler.pending),
      ...(detail.mode ? { mode: detail.mode } : {}),
      ...(typeof detail.bridgeConnected === 'boolean'
        ? { bridgeConnected: detail.bridgeConnected }
        : {}),
    }
  }

  return {
    enabled: true,
    get config() {
      return config
    },
    handleSessionEvent,
    updateConfig,
    sendTest,
    status,
    forgetSession(session) {
      const key = sessionKey(session)
      currentTurn.delete(key)
      activeTurn.delete(key)
      taskProgress.delete(key)
    },
    close() {
      scheduler.dispose()
      transport.close?.()
    },
    scheduler,
    transport,
  }
}
