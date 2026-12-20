import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { apply, ROUTE_PREFIX } from '../lib/index.js'

function createHarness(t, config = {}) {
  const home = mkdtempSync(join(tmpdir(), 'dsh-pet-bubble-host-'))
  t.after(() => rmSync(home, { recursive: true, force: true }))
  const routes = []
  const listeners = new Map()
  let cleanup = null
  let routeDisposed = 0

  const ctx = {
    effect(fn) {
      cleanup = fn()
    },
    on(name, handler) {
      if (!listeners.has(name)) listeners.set(name, new Set())
      listeners.get(name).add(handler)
      return () => listeners.get(name)?.delete(handler)
    },
    get(name) {
      if (name === 'homePaths') return { home }
      if (name === 'webServer') {
        return {
          register(spec) {
            routes.push(spec)
            return () => {
              routeDisposed += 1
              const index = routes.indexOf(spec)
              if (index !== -1) routes.splice(index, 1)
            }
          },
        }
      }
      return undefined
    },
  }

  apply(ctx, {
    enabled: false,
    // Host route tests never touch the real Coopanion extension discovery file.
    preferBridge: false,
    minIntervalMs: 25_000,
    doneMinGapMs: 6_000,
    includeDone: true,
    consoleUrl: 'ws://127.0.0.1:9/test',
    reporterName: '测试播报',
    ...config,
  })

  assert.equal(routes.length, 1)
  assert.equal(routes[0].kind, 'prefix')
  assert.equal(routes[0].path, ROUTE_PREFIX)

  async function call(method, path, options = {}) {
    const route = routes[0]
    assert.ok(route, 'route should still be registered')
    const headers = { ...(options.headers || {}) }
    const req = {
      method,
      url: ROUTE_PREFIX + path,
      headers,
      socket: { remoteAddress: options.remoteAddress || '127.0.0.1' },
    }
    if (options.body !== undefined || options.rawBody !== undefined) {
      const raw = options.rawBody !== undefined ? options.rawBody : JSON.stringify(options.body)
      req[Symbol.asyncIterator] = async function* () {
        yield Buffer.from(raw, 'utf8')
      }
    }
    const res = {
      statusCode: 200,
      headers: {},
      headersSent: false,
      setHeader(key, value) { this.headers[key.toLowerCase()] = value },
      end(chunk) {
        this.body = chunk === undefined ? '' : String(chunk)
        this.headersSent = true
      },
    }
    await route.handler(req, res)
    let json = null
    if (res.body) {
      try { json = JSON.parse(res.body) } catch {}
    }
    return { status: res.statusCode, headers: res.headers, json, raw: res.body }
  }

  return {
    home,
    ctx,
    routes,
    listeners,
    call,
    settingsPath: join(home, 'pet-bubble', 'settings.json'),
    cleanup() {
      cleanup?.()
      cleanup = null
    },
    get routeDisposed() { return routeDisposed },
  }
}

const postHeaders = {
  'content-type': 'application/json',
  'x-dsh-pet-bubble': '1',
}

test('apply subscribes to session events and exposes the loopback settings API', async (t) => {
  const harness = createHarness(t)
  t.after(() => harness.cleanup())
  assert.equal(harness.listeners.get('session/event')?.size, 1)
  assert.equal(harness.listeners.get('session/disposed')?.size, 1)

  const initial = await harness.call('GET', '/settings')
  assert.equal(initial.status, 200)
  assert.equal(initial.headers['content-type'], 'application/json; charset=utf-8')
  assert.equal(initial.headers['cache-control'], 'no-store')
  assert.deepEqual(initial.json.settings, {
    enabled: false,
    minIntervalMs: 25_000,
    doneMinGapMs: 6_000,
    includeDone: true,
  })
  assert.deepEqual(initial.json.meta.defaults, initial.json.settings)
  assert.deepEqual(initial.json.meta.limits, { minIntervalMs: [3_000, 600_000], doneMinGapMs: [1_000, 60_000] })
  assert.equal(initial.json.meta.filePath, harness.settingsPath)
  assert.equal(initial.json.meta.updatedAt, null)
  assert.equal(initial.json.meta.warning, null)
  assert.equal(initial.json.meta.runtime.enabled, false)
  assert.equal(initial.json.meta.runtime.connected, false)
  assert.equal(initial.json.meta.runtime.queued, false)
  assert.equal(initial.json.meta.runtime.configError, null)
  assert.equal(initial.json.settings.consoleUrl, undefined)
  assert.equal(fs.existsSync(harness.settingsPath), false)

  const saved = await harness.call('POST', '/settings', {
    headers: postHeaders,
    body: { minIntervalMs: 12_000, doneMinGapMs: 4_000, includeDone: false, enabled: false },
  })
  assert.equal(saved.status, 200)
  assert.deepEqual(saved.json.settings, {
    enabled: false,
    minIntervalMs: 12_000,
    doneMinGapMs: 4_000,
    includeDone: false,
  })
  assert.match(saved.json.meta.updatedAt, /^\d{4}-\d{2}-\d{2}T/)
  assert.equal(saved.json.meta.runtime.enabled, false)
  const onDisk = JSON.parse(readFileSync(harness.settingsPath, 'utf8'))
  assert.equal(onDisk.settings.minIntervalMs, 12_000)
  assert.equal(onDisk.settings.consoleUrl, undefined)

  const reloaded = await harness.call('GET', '/settings')
  assert.equal(reloaded.status, 200)
  assert.deepEqual(reloaded.json.settings, saved.json.settings)
  assert.equal(reloaded.json.meta.updatedAt, saved.json.meta.updatedAt)
})

test('enabling, testing and resetting go through the owning runtime', async (t) => {
  const harness = createHarness(t)
  t.after(() => harness.cleanup())

  assert.equal(harness.routes.length, 1)
  const disabledTest = await harness.call('POST', '/test', { headers: postHeaders })
  assert.equal(disabledTest.status, 409)
  assert.match(disabledTest.json.error, /没有启用/)

  const enabled = await harness.call('POST', '/settings', {
    headers: postHeaders,
    body: { enabled: true, includeDone: true, minIntervalMs: 3_000, doneMinGapMs: 1_000 },
  })
  assert.equal(enabled.status, 200)
  assert.equal(enabled.json.settings.enabled, true)
  assert.equal(enabled.json.meta.runtime.enabled, true)
  assert.equal(harness.routes.length, 1, 'runtime updates do not tear down the settings routes')

  const testBubble = await harness.call('POST', '/test', { headers: postHeaders })
  assert.equal(testBubble.status, 200)
  assert.equal(testBubble.json.ok, true)
  assert.equal(testBubble.json.accepted, true)
  assert.equal(testBubble.json.runtime.enabled, true)

  // Saving while enabled keeps one live runtime and the same route.
  const tuned = await harness.call('POST', '/settings', {
    headers: postHeaders,
    body: { minIntervalMs: 30_000 },
  })
  assert.equal(tuned.status, 200)
  assert.equal(tuned.json.settings.minIntervalMs, 30_000)
  assert.equal(tuned.json.meta.runtime.enabled, true)
  assert.equal(harness.routes.length, 1)

  const reset = await harness.call('POST', '/settings/reset', { headers: postHeaders })
  assert.equal(reset.status, 200)
  assert.deepEqual(reset.json.settings, {
    enabled: false,
    minIntervalMs: 25_000,
    doneMinGapMs: 6_000,
    includeDone: true,
  })
  assert.equal(reset.json.meta.runtime.enabled, false)
  assert.equal(reset.json.meta.updatedAt, null)
  assert.equal(fs.existsSync(harness.settingsPath), false)
  assert.equal((await harness.call('POST', '/test', { headers: postHeaders })).status, 409)
})

test('POST routes require the same-origin marker, JSON and a loopback peer', async (t) => {
  const harness = createHarness(t)
  t.after(() => harness.cleanup())

  const noMarker = await harness.call('POST', '/settings', {
    headers: { 'content-type': 'application/json' },
    body: { minIntervalMs: 12_000 },
  })
  assert.equal(noMarker.status, 403)
  assert.match(noMarker.json.error, /同源请求标记/)
  assert.equal(fs.existsSync(harness.settingsPath), false)

  const wrongContent = await harness.call('POST', '/settings', {
    headers: { 'x-dsh-pet-bubble': '1', 'content-type': 'text/plain' },
  })
  assert.equal(wrongContent.status, 415)
  assert.match(wrongContent.json.error, /application\/json/)

  // Reset and test need no request body, but still require the marker.
  const resetNoMarker = await harness.call('POST', '/settings/reset', {
    headers: { 'content-type': 'text/plain' },
  })
  assert.equal(resetNoMarker.status, 403)
  const testNoMarker = await harness.call('POST', '/test', {
    headers: { 'content-type': 'text/plain' },
  })
  assert.equal(testNoMarker.status, 403)
  const resetWithMarker = await harness.call('POST', '/settings/reset', {
    headers: { 'x-dsh-pet-bubble': '1', 'content-type': 'text/plain' },
  })
  assert.equal(resetWithMarker.status, 200)

  const remote = await harness.call('POST', '/settings', {
    headers: postHeaders,
    body: { minIntervalMs: 12_000 },
    remoteAddress: '192.168.1.9',
  })
  assert.equal(remote.status, 403)
  assert.match(remote.json.error, /仅允许本机/)
  const remoteGet = await harness.call('GET', '/settings', { remoteAddress: '::ffff:192.168.1.9' })
  assert.equal(remoteGet.status, 403)
  for (const address of ['::1', '::ffff:127.0.0.1', '127.0.0.1']) {
    const local = await harness.call('GET', '/settings', { remoteAddress: address })
    assert.equal(local.status, 200, address)
  }
})

test('bad POST payloads return 400 and leave the stored settings untouched', async (t) => {
  const harness = createHarness(t)
  t.after(() => harness.cleanup())
  const ok = await harness.call('POST', '/settings', {
    headers: postHeaders,
    body: { minIntervalMs: 18_000 },
  })
  assert.equal(ok.status, 200)
  const before = readFileSync(harness.settingsPath, 'utf8')

  const badBodies = [
    [{ minIntervalMs: 1_000 }, /需在 3–600 秒之间/],
    [{ minIntervalMs: 600_001 }, /需在 3–600 秒之间/],
    [{ doneMinGapMs: 500 }, /需在 1–60 秒之间/],
    [{ doneMinGapMs: 70_000 }, /需在 1–60 秒之间/],
    [{ minIntervalMs: 'fast' }, /有限数字/],
    [{ enabled: 'yes' }, /布尔值/],
    [{ consoleUrl: 'ws://attacker.invalid' }, /不支持通过设置页修改/],
    [{}, /没有提供任何可保存的设置项/],
    [[], /JSON 对象/],
  ]
  for (const [body, pattern] of badBodies) {
    const result = await harness.call('POST', '/settings', { headers: postHeaders, body })
    assert.equal(result.status, 400, JSON.stringify(body))
    assert.match(result.json.error, pattern)
  }

  const malformed = await harness.call('POST', '/settings', {
    headers: postHeaders,
    rawBody: '{oops',
  })
  assert.equal(malformed.status, 400)
  assert.match(malformed.json.error, /不是有效的 JSON/)

  const empty = await harness.call('POST', '/settings', {
    headers: postHeaders,
    rawBody: '   ',
  })
  assert.equal(empty.status, 400)
  assert.match(empty.json.error, /不能为空/)

  assert.equal(readFileSync(harness.settingsPath, 'utf8'), before)
  assert.equal((await harness.call('GET', '/settings')).json.settings.minIntervalMs, 18_000)
})

test('unknown routes return JSON 404 and cleanup detaches routes and listeners', async (t) => {
  const harness = createHarness(t)
  const unknownGet = await harness.call('GET', '/nope')
  assert.equal(unknownGet.status, 404)
  assert.match(unknownGet.json.error, /没有这个设置接口/)
  const unknownPost = await harness.call('POST', '/nope', { headers: postHeaders })
  assert.equal(unknownPost.status, 404)

  // GET is not a valid method for the mutating routes.
  assert.equal((await harness.call('GET', '/test')).status, 404)

  harness.cleanup()
  assert.equal(harness.routes.length, 0)
  assert.equal(harness.routeDisposed, 1)
  assert.equal(harness.listeners.get('session/event')?.size, 0)
  assert.equal(harness.listeners.get('session/disposed')?.size, 0)
})

test('a malformed Cordis transport config keeps the page up and reports configError', async (t) => {
  const harness = createHarness(t, { enabled: true, consoleUrl: 'ws://example.com/not-loopback' })
  t.after(() => harness.cleanup())
  const state = await harness.call('GET', '/settings')
  assert.equal(state.status, 200)
  assert.equal(state.json.settings.enabled, false)
  assert.equal(state.json.meta.runtime.enabled, false)
  assert.match(state.json.meta.runtime.configError, /127\.0\.0\.1|本机|loopback/i)
  const testBubble = await harness.call('POST', '/test', { headers: postHeaders })
  assert.equal(testBubble.status, 409)
})
