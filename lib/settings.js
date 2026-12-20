// Persistent pacing settings for dsh-pet-bubble.
// Kept separate from the Cordis patch so the settings page can apply changes
// live without rewriting user-managed profile files.

import fs from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'
import { normalizeConfig } from './core.js'

export const SETTINGS_VERSION = 1

export const EDITABLE_SETTINGS = Object.freeze([
  'enabled',
  'minIntervalMs',
  'doneMinGapMs',
  'includeDone',
])

export const SETTING_LIMITS = Object.freeze({
  minIntervalMs: Object.freeze([3_000, 600_000]),
  doneMinGapMs: Object.freeze([1_000, 60_000]),
})

export class SettingsValidationError extends Error {
  constructor(message) {
    super(message)
    this.name = 'SettingsValidationError'
  }
}

/**
 * Locate the plugin's settings file under the same DSH home the host uses.
 * An explicit DSH_HOME wins when the homePaths service is unavailable.
 */
export function resolveSettingsFilePath(ctx, options = {}) {
  const env = options.env || process.env
  const getHome = options.homedir || homedir
  let dshHome
  try {
    dshHome = ctx?.get?.('homePaths')?.home
  } catch {
    dshHome = undefined
  }
  if (typeof dshHome !== 'string' || !dshHome.trim()) dshHome = env.DSH_HOME
  if (typeof dshHome !== 'string' || !dshHome.trim()) dshHome = join(getHome(), '.dsh')
  return join(dshHome, 'pet-bubble', 'settings.json')
}

export function editableOf(config) {
  const normalized = normalizeConfig(config)
  return {
    enabled: normalized.enabled !== false,
    minIntervalMs: normalized.minIntervalMs,
    doneMinGapMs: normalized.doneMinGapMs,
    includeDone: normalized.includeDone !== false,
  }
}

/**
 * Validate a patch from the settings page. Unknown keys are rejected on
 * purpose: transport details stay in the user-managed Cordis patch and are
 * never writable from the browser route.
 */
export function validateEditablePatch(patch) {
  if (!patch || typeof patch !== 'object' || Array.isArray(patch)) {
    throw new SettingsValidationError('设置必须是一个 JSON 对象')
  }
  const result = {}
  for (const key of Object.keys(patch)) {
    if (!EDITABLE_SETTINGS.includes(key)) {
      throw new SettingsValidationError(`不支持通过设置页修改：${key}`)
    }
    const value = patch[key]
    if (key === 'enabled' || key === 'includeDone') {
      if (typeof value !== 'boolean') {
        throw new SettingsValidationError(`${key} 必须是布尔值`)
      }
      result[key] = value
      continue
    }
    if (typeof value !== 'number' || !Number.isFinite(value)) {
      throw new SettingsValidationError(`${key} 必须是有限数字（毫秒）`)
    }
    const limits = SETTING_LIMITS[key]
    if (limits && (value < limits[0] || value > limits[1])) {
      throw new SettingsValidationError(
        `${key} 需在 ${limits[0] / 1000}–${limits[1] / 1000} 秒之间`,
      )
    }
    result[key] = value
  }
  if (Object.keys(result).length === 0) {
    throw new SettingsValidationError('没有提供任何可保存的设置项')
  }
  return result
}

/**
 * Read-only validation for a settings file. A damaged file should never stop
 * the plugin from loading: valid fields are kept, invalid ones fall back to
 * the initial config, and a warning is surfaced to the settings page.
 */
function readStoredSettings(parsed) {
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return { settings: null, updatedAt: null, warning: '设置文件内容不是对象，已改用初始值' }
  }
  const source = parsed.settings
  if (!source || typeof source !== 'object' || Array.isArray(source)) {
    return { settings: null, updatedAt: null, warning: '设置文件缺少 settings 字段，已改用初始值' }
  }
  const settings = {}
  let invalid = false
  for (const key of EDITABLE_SETTINGS) {
    if (!Object.prototype.hasOwnProperty.call(source, key)) continue
    const value = source[key]
    if (key === 'enabled' || key === 'includeDone') {
      if (typeof value === 'boolean') settings[key] = value
      else invalid = true
    } else if (typeof value === 'number' && Number.isFinite(value)) {
      settings[key] = value
    } else {
      invalid = true
    }
  }
  return {
    settings,
    updatedAt: typeof parsed.updatedAt === 'string' ? parsed.updatedAt : null,
    warning: invalid ? '设置文件里有格式不正确的值，已忽略这些值' : '',
  }
}

export function createSettingsStore(options = {}) {
  const { filePath, config = {}, logger = console } = options
  const fsImpl = options.fs || fs
  const now = typeof options.now === 'function' ? options.now : () => new Date()
  if (typeof filePath !== 'string' || !filePath.trim()) {
    throw new TypeError('createSettingsStore requires a filePath')
  }

  const baseRaw = config && typeof config === 'object' && !Array.isArray(config) ? { ...config } : {}
  const baseConfig = normalizeConfig(baseRaw)
  const baseEditable = editableOf(baseConfig)

  let stored = null
  let warning = ''

  function load() {
    let raw
    try {
      raw = fsImpl.readFileSync(filePath, 'utf8')
    } catch (error) {
      if (error?.code === 'ENOENT') return
      warning = '设置文件暂时读不了，已先使用初始值'
      if (typeof logger?.warn === 'function') {
        logger.warn(`[dsh-pet-bubble] 读取设置失败，先使用初始值：${error?.message || error}`)
      }
      return
    }
    let parsed
    try {
      parsed = JSON.parse(raw)
    } catch {
      warning = '设置文件不是有效的 JSON，已改用初始值'
      return
    }
    const result = readStoredSettings(parsed)
    warning = result.warning
    if (result.settings) stored = { version: SETTINGS_VERSION, updatedAt: result.updatedAt, settings: result.settings }
  }

  function effective() {
    const raw = { ...baseRaw, ...baseEditable }
    if (stored?.settings) Object.assign(raw, stored.settings)
    return normalizeConfig(raw)
  }

  function writeStored(next) {
    const directory = dirname(filePath)
    const tempFile = `${filePath}.${process.pid}.${Date.now()}.tmp`
    try {
      fsImpl.mkdirSync(directory, { recursive: true })
      fsImpl.writeFileSync(tempFile, `${JSON.stringify(next, null, 2)}\n`, 'utf8')
      fsImpl.renameSync(tempFile, filePath)
    } catch (error) {
      try {
        fsImpl.rmSync(tempFile, { force: true })
      } catch {}
      throw error
    }
  }

  load()

  return {
    filePath,
    get warning() {
      return warning || null
    },
    get updatedAt() {
      return stored?.updatedAt || null
    },
    defaults() {
      return { ...baseEditable }
    },
    read: effective,
    snapshot() {
      return {
        settings: effective(),
        defaults: { ...baseEditable },
        filePath,
        updatedAt: stored?.updatedAt || null,
        warning: warning || null,
      }
    },
    update(patch) {
      const validated = validateEditablePatch(patch)
      const nextEditable = { ...editableOf(effective()), ...validated }
      const raw = { ...baseRaw, ...nextEditable }
      const nextConfig = normalizeConfig(raw)
      const nextStored = {
        version: SETTINGS_VERSION,
        updatedAt: now().toISOString(),
        settings: editableOf(nextConfig),
      }
      // Persist first; if the write fails, keep using the last good settings.
      writeStored(nextStored)
      stored = nextStored
      warning = ''
      return effective()
    },
    reset() {
      fsImpl.rmSync(filePath, { force: true })
      stored = null
      warning = ''
      return effective()
    },
  }
}
