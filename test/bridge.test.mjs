import test from 'node:test'
import assert from 'node:assert/strict'

import {
  createPetRuntime,
  parseBridgeDescriptor,
  PetBridgeTransport,
  PetDeliveryTransport,
  PetConsoleTransport,
  DEFAULT_BRIDGE_FILE,
} from '../lib/core.js'

const TOKEN = 'a1'.repeat(32)
const DESCRIPTOR = JSON.stringify({
  version: 1,
  worldId: 'dsh-pet-bubble',
  url: 'http://127.0.0.1:43210/v1/notify',
  token: TOKEN,
  pid: 1234,
})

function flush() {
  return new Promise((resolve) => setImmediate(resolve))
}

function response(ok, status = ok ? 202 : 500) {
  return { ok, status }
}

function fakeConsole(overrides = {}) {
  const sent = []
  const state = {
    sent,
    cancelled: 0,
    closed: false,
    connected: true,
    pending: false,
    send(text) {
      sent.push(text)
      return true
    },
    cancelPending() {
      state.cancelled += 1
      state.pending = false
      return true
    },
    status() {
      return { connected: state.connected, queued: state.pending, mode: 'console', bridgeConnected: false }
    },
    close() {
      state.closed = true
    },
  }
  return Object.assign(state, overrides)
}

test('bridge discovery accepts only loopback HTTP /v1/notify descriptors with a valid token', () => {
  const parsed = parseBridgeDescriptor(DESCRIPTOR)
  assert.equal(parsed.ok, true)
  assert.equal(parsed.token, TOKEN)
  assert.equal(parsed.url, 'http://127.0.0.1:43210/v1/notify')
  assert.equal(parseBridgeDescriptor(DESCRIPTOR.replace('127.0.0.1', 'localhost')).ok, true)
  assert.equal(parseBridgeDescriptor(DESCRIPTOR.replace('127.0.0.1', '[::1]')).ok, true)

  const rejected = [
    'not json',
    JSON.stringify({ ...JSON.parse(DESCRIPTOR), version: 2 }),
    JSON.stringify({ ...JSON.parse(DESCRIPTOR), worldId: 'another-world' }),
    JSON.stringify({ ...JSON.parse(DESCRIPTOR), token: 'short' }),
    JSON.stringify({ ...JSON.parse(DESCRIPTOR), token: `${TOKEN}aa` }),
    DESCRIPTOR.replace('http://', 'https://'),
    DESCRIPTOR.replace('http://', 'ws://'),
    DESCRIPTOR.replace('127.0.0.1', '192.168.1.10'),
    DESCRIPTOR.replace('127.0.0.1', '127.0.0.1.evil.test'),
    DESCRIPTOR.replace('/v1/notify', '/v1/other'),
    DESCRIPTOR.replace('/v1/notify', '/v1/notify?redirect=1'),
    DESCRIPTOR.replace('/v1/notify', '/v1/notify#fragment'),
    DESCRIPTOR.replace('http://', 'http://user:pass@'),
  ]
  for (const raw of rejected) assert.equal(parseBridgeDescriptor(raw).ok, false, raw)
  assert.deepEqual(parseBridgeDescriptor('{'), { ok: false, reason: 'discovery_invalid' })
})

test('bridge transport posts the complete prompt with bearer auth and reports failures without exposing the token', async () => {
  const calls = []
  const bridge = new PetBridgeTransport({
    file: '/fake/coopanion-world.json',
    readFile: async () => DESCRIPTOR,
    fetchImpl: async (url, init) => {
      calls.push({ url, init })
      return response(true)
    },
  })
  const prompt = '【DSH工作进度·请用 pet_say 转述】正在查看《a.md》。'
  const result = await bridge.send(prompt, 'done')
  assert.deepEqual(result, { ok: true, reason: null })
  assert.equal(calls.length, 1)
  assert.equal(calls[0].url, 'http://127.0.0.1:43210/v1/notify')
  assert.equal(calls[0].init.method, 'POST')
  assert.equal(calls[0].init.redirect, 'error')
  assert.equal(calls[0].init.headers.authorization, `Bearer ${TOKEN}`)
  assert.equal(calls[0].init.headers['content-type'], 'application/json')
  assert.deepEqual(JSON.parse(calls[0].init.body), {
    version: 1,
    kind: 'done',
    text: prompt,
    format: 'prompt',
  })
  assert.equal(calls[0].init.signal instanceof AbortSignal, true)
  assert.doesNotMatch(JSON.stringify(result), new RegExp(TOKEN))
  assert.equal(DEFAULT_BRIDGE_FILE.endsWith('coopanion-world.json'), true)
})

test('bridge transport classifies missing, unreadable, invalid, unauthorized, network, and timeout errors', async () => {
  let fetchCalls = 0
  const noFetch = async () => {
    fetchCalls += 1
    return response(true)
  }

  const missing = new PetBridgeTransport({
    file: '/missing',
    readFile: async () => {
      throw Object.assign(new Error('missing'), { code: 'ENOENT' })
    },
    fetchImpl: noFetch,
  })
  assert.deepEqual(await missing.send('x'), { ok: false, reason: 'discovery_missing' })

  const unreadable = new PetBridgeTransport({
    file: '/bad',
    readFile: async () => {
      throw Object.assign(new Error('denied'), { code: 'EACCES' })
    },
    fetchImpl: noFetch,
  })
  assert.deepEqual(await unreadable.send('x'), { ok: false, reason: 'discovery_unreadable' })

  const invalid = new PetBridgeTransport({ file: '/x', readFile: async () => '{}', fetchImpl: noFetch })
  assert.deepEqual(await invalid.send('x'), { ok: false, reason: 'discovery_invalid' })
  assert.equal(fetchCalls, 0)

  const statusCases = [
    [401, 'http_401'],
    [404, 'http_404'],
    [503, 'http_503'],
  ]
  for (const [status, expected] of statusCases) {
    const bridge = new PetBridgeTransport({
      file: '/x',
      readFile: async () => DESCRIPTOR,
      fetchImpl: async () => response(false, status),
    })
    assert.deepEqual(await bridge.send('x'), { ok: false, reason: expected })
  }

  const offline = new PetBridgeTransport({
    file: '/x',
    readFile: async () => DESCRIPTOR,
    fetchImpl: async () => {
      throw new TypeError('connection refused')
    },
  })
  assert.deepEqual(await offline.send('x'), { ok: false, reason: 'network' })

  const slow = new PetBridgeTransport({
    file: '/x',
    timeoutMs: 50,
    readFile: async () => DESCRIPTOR,
    fetchImpl: (_url, init) =>
      new Promise((_resolve, reject) => {
        init.signal.addEventListener('abort', () => {
          reject(Object.assign(new Error('aborted'), { name: 'AbortError' }))
        })
      }),
  })
  assert.deepEqual(await slow.send('x'), { ok: false, reason: 'timeout' })
})

test('delivery router prefers the bridge, cancels queued console text, and tracks mode', async () => {
  const consoleTransport = fakeConsole({ pending: true })
  let resolveBridge
  const bridgeCalls = []
  const bridge = {
    send(text, kind) {
      bridgeCalls.push([text, kind])
      return new Promise((resolve) => {
        resolveBridge = resolve
      })
    },
    close() {
      bridge.closed = true
    },
  }
  const router = new PetDeliveryTransport({ consoleTransport, bridge })
  assert.equal(router.send('hello', { kind: 'done' }), true)
  let status = router.status()
  assert.equal(status.mode, 'console')
  assert.equal(status.connected, false)
  assert.equal(status.queued, true)
  assert.equal(consoleTransport.sent.length, 0)

  await flush()
  assert.deepEqual(bridgeCalls, [['hello', 'done']])
  assert.equal(typeof resolveBridge, 'function')
  resolveBridge({ ok: true })
  await flush()
  assert.deepEqual(consoleTransport.sent, [])
  assert.equal(consoleTransport.cancelled, 1)
  status = router.status()
  assert.equal(status.mode, 'bridge')
  assert.equal(status.connected, true)
  assert.equal(status.queued, false)
  assert.equal(status.bridgeConnected, true)
  assert.equal(status.lastBridgeReason, null)

  router.close()
  assert.equal(consoleTransport.closed, true)
  assert.equal(bridge.closed, true)
  assert.equal(router.send('after-close'), false)
})

test('delivery router falls back to console for unavailable, rejected, and throwing bridges', async () => {
  const consoleTransport = fakeConsole({ pending: true })
  const errors = []
  const bridge = {
    async send(_text, kind) {
      if (kind === 'progress') return { ok: false, reason: 'discovery_missing' }
      if (kind === 'test') return { ok: false, reason: 'http_401' }
      throw new Error('SECRET_TOKEN_SHOULD_NOT_LEAK')
    },
  }
  const router = new PetDeliveryTransport({
    consoleTransport,
    bridge,
    onError: (error) => errors.push(error.message),
  })

  router.send('fallback-1', { kind: 'progress' })
  await flush()
  assert.deepEqual(consoleTransport.sent, ['fallback-1'])
  assert.equal(router.status().mode, 'console')
  assert.equal(router.status().bridgeConnected, false)
  assert.equal(router.status().lastBridgeReason, 'discovery_missing')
  assert.equal(router.status().connected, true)

  router.send('fallback-2', { kind: 'test' })
  await flush()
  assert.deepEqual(consoleTransport.sent, ['fallback-1', 'fallback-2'])
  assert.equal(router.status().lastBridgeReason, 'http_401')

  router.send('fallback-3', { kind: 'done' })
  await flush()
  assert.deepEqual(consoleTransport.sent, ['fallback-1', 'fallback-2', 'fallback-3'])
  assert.equal(router.status().lastBridgeReason, 'network')
  assert.deepEqual(errors, ['SECRET_TOKEN_SHOULD_NOT_LEAK'])
})

test('delivery router ignores a stale bridge failure after a newer success, and can be disabled', async () => {
  const consoleTransport = fakeConsole()
  const resolvers = []
  const bridge = {
    send() {
      return new Promise((resolve) => resolvers.push(resolve))
    },
  }
  const router = new PetDeliveryTransport({ consoleTransport, bridge })
  router.send('first')
  router.send('second')
  await flush()
  resolvers[1]({ ok: true })
  await flush()
  assert.equal(router.status().mode, 'bridge')
  resolvers[0]({ ok: false, reason: 'timeout' })
  await flush()
  assert.equal(router.status().mode, 'bridge')
  assert.deepEqual(consoleTransport.sent, [])
  assert.equal(router.status().queued, false)

  let bridgeCalls = 0
  const disabled = new PetDeliveryTransport({
    consoleTransport: fakeConsole(),
    bridge: { async send() { bridgeCalls += 1; return { ok: true } } },
    preferBridge: false,
  })
  assert.equal(disabled.send('direct'), true)
  await flush()
  assert.equal(bridgeCalls, 0)
  assert.equal(disabled.status().mode, 'console')
})

test('runtime routes real prompts through the bridge, sends test kind, and reports bridge mode', async () => {
  const clockNow = 100_000
  const bridgeCalls = []
  const bridge = {
    async send(text, kind) {
      bridgeCalls.push([text, kind])
      return { ok: true, reason: null }
    },
  }
  const consoleTransport = fakeConsole({ connected: false, pending: false })
  const runtime = createPetRuntime(
    { minIntervalMs: 3_000, doneMinGapMs: 1_000, reporterName: 'DSH测试' },
    { now: () => clockNow, consoleTransport, bridge },
  )
  const session = { id: 'bridge-session' }
  runtime.handleSessionEvent(session, { type: 'turn/start', data: { turn: 1 } })
  runtime.handleSessionEvent(session, {
    type: 'tool/call',
    data: { turn: 1, name: 'read', arguments: { file_path: 'src/local.js' } },
  })
  await flush()
  assert.equal(bridgeCalls.length, 1)
  assert.equal(bridgeCalls[0][1], 'progress')
  assert.match(bridgeCalls[0][0], /^【DSH工作进度·请用 pet_say 转述】/)
  assert.match(bridgeCalls[0][0], /正在查看《src\/local\.js》/)
  assert.equal(consoleTransport.sent.length, 0)
  assert.equal(runtime.status().connected, true)
  assert.equal(runtime.status().mode, 'bridge')
  assert.equal(runtime.status().bridgeConnected, true)

  const testResult = runtime.sendTest()
  await flush()
  assert.equal(testResult.accepted, true)
  assert.equal(bridgeCalls.length, 2)
  assert.equal(bridgeCalls[1][1], 'test')
  assert.match(bridgeCalls[1][0], /DSH桌宠联动·测试气泡/)
  runtime.close()
})

test('runtime falls back to the console for old Coopanion without an extension', async () => {
  const consoleTransport = fakeConsole({ connected: true, pending: false })
  const bridge = { async send() { return { ok: false, reason: 'discovery_missing' } } }
  const runtime = createPetRuntime(
    { minIntervalMs: 3_000, doneMinGapMs: 1_000, reporterName: 'DSH测试' },
    { now: () => 100_000, consoleTransport, bridge },
  )
  runtime.handleSessionEvent({ id: 'fallback-session' }, {
    type: 'tool/call',
    data: { turn: 1, name: 'write', arguments: { file_path: 'out/result.md', content: 'SECRET' } },
  })
  await flush()
  assert.equal(consoleTransport.sent.length, 1)
  assert.match(consoleTransport.sent[0], /正在往《out\/result\.md》里写内容/)
  assert.doesNotMatch(consoleTransport.sent[0], /SECRET/)
  assert.equal(runtime.status().mode, 'console')
  assert.equal(runtime.status().connected, true)
  assert.equal(runtime.status().bridgeConnected, false)
  runtime.close()
})

test('runtime preferBridge=false keeps the legacy console path even if a bridge is provided', async () => {
  let bridgeCalls = 0
  const consoleTransport = fakeConsole({ connected: true })
  const bridge = {
    async send() {
      bridgeCalls += 1
      return { ok: true }
    },
  }
  const runtime = createPetRuntime(
    { preferBridge: false, minIntervalMs: 3_000, doneMinGapMs: 1_000 },
    { now: () => 100_000, consoleTransport, bridge },
  )
  runtime.handleSessionEvent({ id: 'console-only' }, {
    type: 'tool/call',
    data: { turn: 1, name: 'read', arguments: { file_path: 'a.txt' } },
  })
  runtime.sendTest()
  await flush()
  assert.equal(bridgeCalls, 0)
  assert.equal(consoleTransport.sent.length, 2)
  assert.equal(runtime.status().mode, 'console')
  assert.equal(runtime.status().connected, true)
  runtime.close()
})

test('console transport cancelPending clears text and its reconnect timer', () => {
  let cleared = 0
  const timers = {
    setTimeout: () => ({ unref() {}, id: 1 }),
    clearTimeout: () => {
      cleared += 1
    },
  }
  const scheduled = []
  const transport = new PetConsoleTransport({
    url: 'ws://127.0.0.1:17788/ws',
    timers,
    createSocket: async () => {
      scheduled.push('connect')
      throw new Error('offline')
    },
  })
  transport.send('queued')
  return flush().then(() => {
    assert.ok(transport.pendingText)
    assert.ok(transport.reconnectTimer)
    transport.cancelPending()
    assert.equal(transport.pendingText, null)
    assert.equal(transport.reconnectTimer, null)
    assert.equal(cleared, 1)
    transport.close()
  })
})
