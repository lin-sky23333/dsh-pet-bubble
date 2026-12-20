// DSH host entry for dsh-pet-bubble.
// Subscribes to committed session events, applies persistent pacing settings,
// and exposes a loopback-only settings API for the companion client page.

import { createPetRuntime, sanitizeText } from './core.js'
import {
  createSettingsStore,
  editableOf,
  resolveSettingsFilePath,
  SETTING_LIMITS,
  SettingsValidationError,
} from './settings.js'

export const name = 'dsh-pet-bubble'
export const inject = []

export const ROUTE_PREFIX = '/.dsh-pet-bubble'
const MAX_BODY_BYTES = 16 * 1024

const quietLogger = {
  warn: (...args) => console.warn(...args),
  // Connection hiccups are expected when Coopanion is not open; the
  // transport already retries quietly and keeps only the latest bubble.
  debug: () => {},
}

function httpError(statusCode, message) {
  const error = new Error(message)
  error.statusCode = statusCode
  return error
}

function sendJson(res, statusCode, payload) {
  if (res.headersSent) return
  res.statusCode = statusCode
  res.setHeader('content-type', 'application/json; charset=utf-8')
  res.setHeader('cache-control', 'no-store')
  res.end(JSON.stringify(payload))
}

async function readJsonBody(req) {
  const chunks = []
  let size = 0
  for await (const chunk of req) {
    size += chunk.length
    if (size > MAX_BODY_BYTES) throw httpError(413, '请求体过大')
    chunks.push(chunk)
  }
  const raw = Buffer.concat(chunks).toString('utf8').trim()
  if (!raw) throw httpError(400, '请求体不能为空')
  try {
    return JSON.parse(raw)
  } catch {
    throw httpError(400, '请求体不是有效的 JSON')
  }
}

function isLoopbackAddress(address) {
  const value = String(address || '').toLowerCase()
  return (
    value === '::1' ||
    value === '127.0.0.1' ||
    value === '::ffff:127.0.0.1' ||
    /^127\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(value) ||
    /^::ffff:127\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(value)
  )
}

/**
 * One controller owns the runtime and the settings store so HTTP updates,
 * event subscriptions and the connection lifecycle all see the same state.
 */
function createController(ctx, config) {
  const store = createSettingsStore({
    filePath: resolveSettingsFilePath(ctx),
    config,
    logger: quietLogger,
  })
  let runtime = null

  function stopRuntime() {
    const current = runtime
    runtime = null
    try {
      current?.close()
    } catch (error) {
      quietLogger.warn(`[dsh-pet-bubble] 停止桌宠播报时出错：${sanitizeText(error?.message || error, 160)}`)
    }
  }

  function syncRuntime() {
    const effective = store.read()
    if (!effective.enabled) {
      stopRuntime()
      return effective
    }
    if (runtime) {
      runtime.updateConfig(effective)
    } else {
      const created = createPetRuntime(effective, { logger: quietLogger })
      if (created.enabled) runtime = created
      else created.close?.()
    }
    return effective
  }

  function state() {
    const snap = store.snapshot()
    const runtimeStatus = runtime?.status?.() || {
      enabled: false,
      connected: false,
      queued: false,
    }
    return {
      settings: editableOf(snap.settings),
      meta: {
        defaults: snap.defaults,
        limits: SETTING_LIMITS,
        filePath: snap.filePath,
        updatedAt: snap.updatedAt,
        warning: snap.warning,
        runtime: {
          ...runtimeStatus,
          configError: snap.settings.configError || null,
        },
      },
    }
  }

  return {
    start() {
      syncRuntime()
    },
    stop: stopRuntime,
    handleSessionEvent(session, event) {
      runtime?.handleSessionEvent(session, event)
    },
    forgetSession(session) {
      runtime?.forgetSession(session)
    },
    state,
    update(patch) {
      store.update(patch)
      syncRuntime()
      return state()
    },
    reset() {
      store.reset()
      syncRuntime()
      return state()
    },
    sendTest() {
      if (!runtime) {
        throw httpError(409, '桌宠气泡目前没有启用，先打开并保存后再试播')
      }
      const result = runtime.sendTest()
      if (!result.accepted) throw httpError(409, '桌宠气泡目前没有启用，先打开并保存后再试播')
      return { ok: true, accepted: true, runtime: runtime.status() }
    },
  }
}

function registerRoutes(ctx, controller) {
  const webServer = ctx.get('webServer')
  if (!webServer || typeof webServer.register !== 'function') {
    quietLogger.warn('[dsh-pet-bubble] 没有可用的 webServer，设置面板暂时无法读写设置')
    return () => {}
  }
  try {
    const detach = webServer.register({
      kind: 'prefix',
      path: ROUTE_PREFIX,
      handler: async (req, res) => {
        const url = new URL(req.url ?? '/', 'http://localhost')
        const route = url.pathname
        const method = String(req.method || 'GET').toUpperCase()
        try {
          if (!isLoopbackAddress(req.socket?.remoteAddress)) {
            return sendJson(res, 403, { error: '设置接口仅允许本机访问' })
          }
          if (route === `${ROUTE_PREFIX}/settings` && method === 'GET') {
            return sendJson(res, 200, controller.state())
          }
          if (method === 'POST') {
            if (req.headers['x-dsh-pet-bubble'] !== '1') {
              return sendJson(res, 403, { error: '缺少同源请求标记' })
            }
            if (route === `${ROUTE_PREFIX}/settings`) {
              if (!String(req.headers['content-type'] || '').toLowerCase().startsWith('application/json')) {
                return sendJson(res, 415, { error: '请求体必须是 application/json' })
              }
              const body = await readJsonBody(req)
              return sendJson(res, 200, controller.update(body))
            }
            if (route === `${ROUTE_PREFIX}/settings/reset`) {
              return sendJson(res, 200, controller.reset())
            }
            if (route === `${ROUTE_PREFIX}/test`) {
              return sendJson(res, 200, controller.sendTest())
            }
          }
          return sendJson(res, 404, { error: '没有这个设置接口' })
        } catch (error) {
          const statusCode =
            error instanceof SettingsValidationError
              ? 400
              : Number.isInteger(error?.statusCode)
                ? error.statusCode
                : 500
          if (statusCode >= 500) {
            quietLogger.warn(`[dsh-pet-bubble] 设置接口出错：${sanitizeText(error?.message || error, 200)}`)
          }
          return sendJson(res, statusCode, {
            error:
              statusCode >= 500
                ? `保存设置失败：${sanitizeText(error?.message || error, 200)}`
                : error?.message || '操作失败',
          })
        }
      },
    })
    return typeof detach === 'function' ? detach : () => {}
  } catch (error) {
    quietLogger.warn(`[dsh-pet-bubble] 挂载设置接口失败：${sanitizeText(error?.message || error, 200)}`)
    return () => {}
  }
}

export function apply(ctx, config = {}) {
  let controller
  try {
    controller = createController(ctx, config)
  } catch (error) {
    // A broken settings path must not take the whole DSH host down. The plugin
    // still runs from its Cordis config if the store cannot be created.
    quietLogger.warn(`[dsh-pet-bubble] 设置存储不可用，改用纯配置模式：${sanitizeText(error?.message || error, 200)}`)
    controller = {
      start() {
        const created = createPetRuntime(config, { logger: quietLogger })
        if (created.enabled) this.runtime = created
        else created.close?.()
      },
      stop() {
        this.runtime?.close?.()
        this.runtime = null
      },
      handleSessionEvent(session, event) {
        this.runtime?.handleSessionEvent(session, event)
      },
      forgetSession(session) {
        this.runtime?.forgetSession(session)
      },
      state() {
        const settings = editableOf(config)
        return {
          settings,
          meta: {
            defaults: settings,
            limits: SETTING_LIMITS,
            filePath: null,
            updatedAt: null,
            warning: '设置存储不可用，当前只读取 Cordis 配置',
            runtime: {
              enabled: Boolean(this.runtime?.enabled),
              connected: Boolean(this.runtime?.status?.().connected),
              queued: false,
              configError: null,
            },
          },
        }
      },
      update() {
        throw httpError(503, '设置存储不可用，无法保存')
      },
      reset() {
        throw httpError(503, '设置存储不可用，无法重置')
      },
      sendTest() {
        if (!this.runtime) throw httpError(409, '桌宠气泡目前没有启用')
        const result = this.runtime.sendTest()
        if (!result.accepted) throw httpError(409, '桌宠气泡目前没有启用')
        return { ok: true, accepted: true, runtime: this.runtime.status() }
      },
    }
  }

  ctx.effect(() => {
    controller.start()
    const offEvent = ctx.on('session/event', (session, event) => {
      controller.handleSessionEvent(session, event)
    })
    const offDisposed = ctx.on('session/disposed', (session) => {
      controller.forgetSession(session)
    })
    const detachRoutes = registerRoutes(ctx, controller)
    return () => {
      try {
        detachRoutes?.()
      } catch {}
      try {
        offEvent?.()
      } catch {}
      try {
        offDisposed?.()
      } catch {}
      controller.stop()
    }
  })
}

export default { name, apply }
