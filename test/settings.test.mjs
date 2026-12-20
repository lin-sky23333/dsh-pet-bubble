import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { normalizeConfig } from '../lib/core.js'
import {
  createSettingsStore,
  editableOf,
  EDITABLE_SETTINGS,
  resolveSettingsFilePath,
  SETTINGS_VERSION,
  SettingsValidationError,
  validateEditablePatch,
} from '../lib/settings.js'

const quietLogger = { warn() {}, debug() {} }

function tempFile(t) {
  const dir = mkdtempSync(join(tmpdir(), 'dsh-pet-bubble-settings-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  return { dir, filePath: join(dir, 'pet-bubble', 'settings.json') }
}

function baseConfig(overrides = {}) {
  return {
    enabled: true,
    minIntervalMs: 25_000,
    doneMinGapMs: 6_000,
    includeDone: true,
    consoleUrl: 'ws://127.0.0.1:17788/ws/providers/world%3Aconsole/panels/chat',
    reporterName: '测试播报',
    ...overrides,
  }
}

test('settings default to the plugin config and do not create a file', (t) => {
  const { filePath } = tempFile(t)
  const store = createSettingsStore({ filePath, config: baseConfig(), logger: quietLogger })
  assert.deepEqual(store.snapshot().defaults, {
    enabled: true,
    minIntervalMs: 25_000,
    doneMinGapMs: 6_000,
    includeDone: true,
  })
  assert.deepEqual(editableOf(store.read()), store.snapshot().defaults)
  assert.equal(store.snapshot().updatedAt, null)
  assert.equal(store.snapshot().warning, null)
  assert.equal(fs.existsSync(filePath), false)
})

test('update validates, persists and overrides the initial values', (t) => {
  const { dir, filePath } = tempFile(t)
  let tick = 0
  const now = () => new Date(Date.UTC(2026, 11, 20, 3, 30, tick++))
  const store = createSettingsStore({ filePath, config: baseConfig(), logger: quietLogger, now })

  const after = store.update({ minIntervalMs: 12_000, includeDone: false })
  assert.equal(editableOf(after).minIntervalMs, 12_000)
  assert.equal(editableOf(after).includeDone, false)
  assert.equal(editableOf(after).enabled, true)
  assert.equal(editableOf(after).doneMinGapMs, 6_000)
  assert.equal(store.snapshot().updatedAt, '2026-12-20T03:30:00.000Z')
  assert.equal(store.snapshot().warning, null)

  const saved = JSON.parse(readFileSync(filePath, 'utf8'))
  assert.deepEqual(saved, {
    version: SETTINGS_VERSION,
    updatedAt: '2026-12-20T03:30:00.000Z',
    settings: {
      enabled: true,
      minIntervalMs: 12_000,
      doneMinGapMs: 6_000,
      includeDone: false,
    },
  })
  assert.deepEqual(Object.keys(saved.settings).sort(), [...EDITABLE_SETTINGS].sort())
  assert.deepEqual(readdirSync(join(dir, 'pet-bubble')), ['settings.json'])

  // A later store reads the saved values, while defaults stay at the initial config.
  const reloaded = createSettingsStore({ filePath, config: baseConfig(), logger: quietLogger })
  assert.equal(editableOf(reloaded.read()).minIntervalMs, 12_000)
  assert.equal(editableOf(reloaded.read()).includeDone, false)
  assert.deepEqual(reloaded.snapshot().defaults, editableOf(baseConfig()))

  // Partial updates merge with the last stored values rather than the defaults.
  const next = reloaded.update({ doneMinGapMs: 9_000 })
  assert.equal(editableOf(next).minIntervalMs, 12_000)
  assert.equal(editableOf(next).includeDone, false)
  assert.equal(editableOf(next).doneMinGapMs, 9_000)
})

test('update can change enabled and never stores transport fields', (t) => {
  const { filePath } = tempFile(t)
  const store = createSettingsStore({ filePath, config: baseConfig(), logger: quietLogger })
  const off = store.update({ enabled: false })
  assert.equal(editableOf(off).enabled, false)
  const saved = JSON.parse(readFileSync(filePath, 'utf8'))
  assert.equal('consoleUrl' in saved.settings, false)
  assert.equal('reporterName' in saved.settings, false)
  assert.equal(editableOf(store.update({ enabled: true })).enabled, true)
})

test('invalid patches are rejected without touching the saved settings', (t) => {
  const { filePath } = tempFile(t)
  const store = createSettingsStore({ filePath, config: baseConfig(), logger: quietLogger })
  store.update({ minIntervalMs: 15_000 })
  const before = readFileSync(filePath, 'utf8')

  for (const patch of [
    null,
    [],
    'fast',
    {},
    { consoleUrl: 'ws://evil.example/socket' },
    { reporterName: '冒充者' },
    { enabled: 'yes' },
    { includeDone: 1 },
    { minIntervalMs: '25000' },
    { minIntervalMs: Number.NaN },
    { doneMinGapMs: Number.POSITIVE_INFINITY },
    { minIntervalMs: 2_999 },
    { minIntervalMs: 600_001 },
    { doneMinGapMs: 999 },
    { doneMinGapMs: 60_001 },
  ]) {
    assert.throws(() => store.update(patch), SettingsValidationError, JSON.stringify(patch))
  }
  assert.equal(readFileSync(filePath, 'utf8'), before)
  assert.equal(editableOf(store.read()).minIntervalMs, 15_000)
})

test('validateEditablePatch accepts every editable field at its bounds', () => {
  assert.deepEqual(
    validateEditablePatch({
      enabled: false,
      includeDone: false,
      minIntervalMs: 3_000,
      doneMinGapMs: 60_000,
    }),
    { enabled: false, includeDone: false, minIntervalMs: 3_000, doneMinGapMs: 60_000 },
  )
  assert.deepEqual(validateEditablePatch({ minIntervalMs: 600_000, doneMinGapMs: 1_000 }), {
    minIntervalMs: 600_000,
    doneMinGapMs: 1_000,
  })
})

test('a corrupt JSON file falls back to initial values and surfaces a warning', (t) => {
  const { dir, filePath } = tempFile(t)
  fs.mkdirSync(join(dir, 'pet-bubble'), { recursive: true })
  writeFileSync(filePath, '{not json', 'utf8')
  const store = createSettingsStore({ filePath, config: baseConfig(), logger: quietLogger })
  assert.deepEqual(editableOf(store.read()), editableOf(baseConfig()))
  assert.match(store.snapshot().warning, /不是有效的 JSON/)
  assert.equal(store.snapshot().updatedAt, null)

  store.update({ minIntervalMs: 30_000 })
  assert.equal(store.snapshot().warning, null)
  assert.equal(editableOf(store.read()).minIntervalMs, 30_000)
})

test('a damaged shape keeps valid fields and ignores invalid ones', (t) => {
  const { dir, filePath } = tempFile(t)
  fs.mkdirSync(join(dir, 'pet-bubble'), { recursive: true })
  const cases = [
    { raw: [], warning: /不是对象/ },
    { raw: { updatedAt: 'yesterday' }, warning: /缺少 settings/ },
    { raw: { settings: 'fast' }, warning: /缺少 settings/ },
  ]
  for (const item of cases) {
    writeFileSync(filePath, JSON.stringify(item.raw), 'utf8')
    const store = createSettingsStore({ filePath, config: baseConfig(), logger: quietLogger })
    assert.equal(editableOf(store.read()).minIntervalMs, 25_000)
    assert.match(store.snapshot().warning, item.warning)
    assert.equal(store.snapshot().updatedAt, null)
  }

  writeFileSync(filePath, JSON.stringify({
    updatedAt: '2026-12-20T03:30:00.000Z',
    settings: {
      enabled: 'yes',
      includeDone: false,
      minIntervalMs: 12_000,
      doneMinGapMs: 'soon',
      consoleUrl: 'ws://attacker.invalid/',
    },
  }), 'utf8')
  const store = createSettingsStore({ filePath, config: baseConfig(), logger: quietLogger })
  const effective = editableOf(store.read())
  assert.equal(effective.enabled, true)
  assert.equal(effective.includeDone, false)
  assert.equal(effective.minIntervalMs, 12_000)
  assert.equal(effective.doneMinGapMs, 6_000)
  assert.match(store.snapshot().warning, /格式不正确/)
  assert.equal(store.read().consoleUrl, baseConfig().consoleUrl)
  assert.equal(store.snapshot().updatedAt, '2026-12-20T03:30:00.000Z')

  // Out-of-range numbers left in a hand-edited file are clamped by normalizeConfig.
  writeFileSync(filePath, JSON.stringify({ settings: { minIntervalMs: 1, doneMinGapMs: 999_999 } }), 'utf8')
  const clamped = createSettingsStore({ filePath, config: baseConfig(), logger: quietLogger })
  assert.equal(editableOf(clamped.read()).minIntervalMs, 3_000)
  assert.equal(editableOf(clamped.read()).doneMinGapMs, 60_000)
})

test('reset removes the stored overrides and returns to defaults', (t) => {
  const { filePath } = tempFile(t)
  const store = createSettingsStore({ filePath, config: baseConfig(), logger: quietLogger })
  store.update({ enabled: false, minIntervalMs: 9_000, doneMinGapMs: 2_000, includeDone: false })
  assert.deepEqual(editableOf(store.read()), {
    enabled: false,
    minIntervalMs: 9_000,
    doneMinGapMs: 2_000,
    includeDone: false,
  })
  const after = store.reset()
  assert.equal(fs.existsSync(filePath), false)
  assert.deepEqual(editableOf(after), editableOf(baseConfig()))
  assert.equal(store.snapshot().updatedAt, null)
  assert.equal(store.snapshot().warning, null)
  // Resetting twice is harmless.
  assert.deepEqual(editableOf(store.reset()), editableOf(baseConfig()))
})

test('a failed write keeps the previously active settings', (t) => {
  const { filePath } = tempFile(t)
  const store = createSettingsStore({ filePath, config: baseConfig(), logger: quietLogger })
  store.update({ minIntervalMs: 14_000 })
  const before = store.snapshot()

  const brokenFs = {
    readFileSync: fs.readFileSync,
    mkdirSync: fs.mkdirSync,
    writeFileSync: () => { throw Object.assign(new Error('disk full'), { code: 'ENOSPC' }) },
    renameSync: fs.renameSync,
    rmSync: fs.rmSync,
  }
  const failing = createSettingsStore({ filePath, config: baseConfig(), fs: brokenFs, logger: quietLogger })
  assert.equal(editableOf(failing.read()).minIntervalMs, 14_000)
  assert.throws(() => failing.update({ minIntervalMs: 20_000 }), /disk full/)
  assert.equal(editableOf(failing.read()).minIntervalMs, 14_000)
  assert.equal(editableOf(store.read()).minIntervalMs, 14_000)
  assert.equal(store.snapshot().updatedAt, before.updatedAt)
})

test('a read error falls back to initial values instead of throwing', (t) => {
  const { filePath } = tempFile(t)
  let warnings = 0
  const failedFs = {
    readFileSync: () => { throw Object.assign(new Error('permission denied'), { code: 'EACCES' }) },
    mkdirSync: fs.mkdirSync,
    writeFileSync: fs.writeFileSync,
    renameSync: fs.renameSync,
    rmSync: fs.rmSync,
  }
  const store = createSettingsStore({
    filePath,
    config: baseConfig(),
    fs: failedFs,
    logger: { warn() { warnings++ }, debug() {} },
  })
  assert.equal(warnings, 1)
  assert.match(store.snapshot().warning, /暂时读不了/)
  assert.equal(editableOf(store.read()).minIntervalMs, 25_000)
})

test('config normalization feeds editable defaults safely', () => {
  assert.deepEqual(editableOf(normalizeConfig({})), {
    enabled: true,
    minIntervalMs: 25_000,
    doneMinGapMs: 6_000,
    includeDone: true,
  })
  assert.deepEqual(editableOf({ enabled: false, minIntervalMs: 1, doneMinGapMs: 100_000, includeDone: false }), {
    enabled: false,
    minIntervalMs: 3_000,
    doneMinGapMs: 60_000,
    includeDone: false,
  })
})

test('resolveSettingsFilePath follows homePaths, then DSH_HOME, then the user home', () => {
  const fallbackHome = join('C:\\Users', 'someone')
  const fallbackDshHome = join(fallbackHome, '.dsh')
  assert.equal(
    resolveSettingsFilePath({ get: (name) => name === 'homePaths' ? { home: 'D:\\dsh-home' } : undefined }),
    join('D:\\dsh-home', 'pet-bubble', 'settings.json'),
  )
  assert.equal(
    resolveSettingsFilePath({ get: () => undefined }, { env: { DSH_HOME: 'E:\\env-home' }, homedir: () => 'C:\\ignored' }),
    join('E:\\env-home', 'pet-bubble', 'settings.json'),
  )
  assert.equal(
    resolveSettingsFilePath({ get: () => { throw new Error('not ready') } }, { env: {}, homedir: () => fallbackHome }),
    join(fallbackDshHome, 'pet-bubble', 'settings.json'),
  )
  assert.equal(
    resolveSettingsFilePath({ get: () => ({ home: '   ' }) }, { env: { DSH_HOME: '   ' }, homedir: () => fallbackHome }),
    join(fallbackDshHome, 'pet-bubble', 'settings.json'),
  )
  assert.throws(() => createSettingsStore({ filePath: '', config: baseConfig() }), /requires a filePath/)
})
