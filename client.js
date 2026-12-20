/**
 * dsh-pet-bubble settings page (classic DSH client bundle).
 *
 * The shell evaluates this file as an external classic script, so everything
 * lives inside one IIFE and registers through window.__ModuleLoader__.load.
 * The page only edits the four pacing fields exposed by the host's loopback
 * API; transport details stay in the user-managed Cordis patch.
 */
(function () {
  'use strict'

  var STYLE_ID = 'dsh-pet-bubble-style'
  var API = '/.dsh-pet-bubble'
  var POLL_MS = 6000
  var MIN_INTERVAL_SECONDS = 3
  var MAX_INTERVAL_SECONDS = 600
  var MIN_DONE_GAP_SECONDS = 1
  var MAX_DONE_GAP_SECONDS = 60
  var PRESETS = [
    { name: '活跃', seconds: 12, desc: '12 秒一句' },
    { name: '均衡', seconds: 25, desc: '25 秒一句' },
    { name: '安静', seconds: 60, desc: '60 秒一句' },
    { name: '很安静', seconds: 120, desc: '120 秒一句' },
  ]

  var CSS = `
.dpb-root {
  --dpb-brand: var(--dsw-alias-brand-primary, #4d6bfe);
  --dpb-green: var(--dsw-alias-state-success-primary, #1f9d6b);
  --dpb-warn: var(--dsw-alias-state-warn-primary, #b7791f);
  --dpb-red: var(--dsw-alias-state-error-primary, #d64545);
  max-width: 720px;
  padding: 4px 2px 36px;
  color: var(--dsw-alias-label-primary);
  font-size: 13px;
  line-height: 1.5;
  display: flex;
  flex-direction: column;
  gap: 16px;
}
.dpb-root *, .dpb-root *::before, .dpb-root *::after { box-sizing: border-box; }
.dpb-hero { display: flex; align-items: center; gap: 13px; padding: 2px 2px 0; }
.dpb-mark {
  width: 40px; height: 40px; flex: none; position: relative;
  border-radius: 14px;
  background: linear-gradient(145deg, var(--dpb-brand), color-mix(in srgb, var(--dpb-brand) 68%, #9b7bff));
  box-shadow: 0 4px 12px color-mix(in srgb, var(--dpb-brand) 26%, transparent);
}
.dpb-mark::before {
  content: ''; position: absolute; left: 8px; top: 9px;
  width: 17px; height: 13px; border-radius: 8px;
  background: rgba(255, 255, 255, 0.95);
}
.dpb-mark::after {
  content: ''; position: absolute; right: 7px; bottom: 8px;
  width: 8px; height: 8px; border-radius: 50%;
  background: rgba(255, 255, 255, 0.68);
  box-shadow: -11px 2px 0 -2px rgba(255, 255, 255, 0.55);
}
.dpb-title { margin: 0; font-size: 19px; line-height: 1.3; font-weight: 650; letter-spacing: 0.2px; }
.dpb-subtitle { margin: 3px 0 0; color: var(--dsw-alias-label-secondary); font-size: 12.5px; }
.dpb-status { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; padding: 0 2px; }
.dpb-pill {
  display: inline-flex; align-items: center; gap: 6px;
  height: 26px; padding: 0 10px; border-radius: 999px;
  border: 0.5px solid var(--dsw-alias-border-l2);
  background: var(--dsw-alias-bg-layer-2);
  color: var(--dsw-alias-label-secondary);
  font-size: 12px; white-space: nowrap;
}
.dpb-dot { width: 6px; height: 6px; border-radius: 50%; background: var(--dsw-alias-label-tertiary); flex: none; }
.dpb-pill.is-ok { color: var(--dpb-green); border-color: color-mix(in srgb, var(--dpb-green) 30%, transparent); background: color-mix(in srgb, var(--dpb-green) 9%, transparent); }
.dpb-pill.is-ok .dpb-dot { background: var(--dpb-green); }
.dpb-pill.is-soft { color: var(--dpb-brand); border-color: color-mix(in srgb, var(--dpb-brand) 28%, transparent); background: color-mix(in srgb, var(--dpb-brand) 8%, transparent); }
.dpb-pill.is-soft .dpb-dot { background: var(--dpb-brand); }
.dpb-pill.is-warn { color: var(--dpb-warn); }
.dpb-pill.is-warn .dpb-dot { background: var(--dpb-warn); }
.dpb-pill.is-off { color: var(--dsw-alias-label-tertiary); }
.dpb-linkbtn {
  margin-left: auto; border: 0; background: transparent; color: var(--dpb-brand);
  font: inherit; font-size: 12px; padding: 4px 7px; border-radius: 6px; cursor: pointer;
}
.dpb-linkbtn:hover:not(:disabled) { background: var(--dsw-alias-interactive-bg-hover); }
.dpb-linkbtn:disabled { opacity: 0.5; cursor: default; }
.dpb-banner {
  padding: 10px 12px; border-radius: 10px; font-size: 12.5px; line-height: 1.55;
  border: 0.5px solid transparent; overflow-wrap: anywhere;
}
.dpb-banner.is-error { color: var(--dpb-red); background: color-mix(in srgb, var(--dpb-red) 8%, transparent); border-color: color-mix(in srgb, var(--dpb-red) 28%, transparent); }
.dpb-banner.is-warn { color: var(--dpb-warn); background: color-mix(in srgb, var(--dpb-warn) 8%, transparent); border-color: color-mix(in srgb, var(--dpb-warn) 28%, transparent); }
.dpb-banner.is-ok { color: var(--dpb-green); background: color-mix(in srgb, var(--dpb-green) 8%, transparent); border-color: color-mix(in srgb, var(--dpb-green) 26%, transparent); }
.dpb-stack { display: flex; flex-direction: column; gap: 16px; }
.dpb-card {
  background: var(--dsw-alias-bg-layer-2);
  border: 0.5px solid var(--dsw-alias-border-l2);
  border-radius: var(--dsw-radius-lg, 12px);
  padding: 4px 16px;
}
.dpb-card-title {
  margin: 12px 0 2px; font-size: 12px; font-weight: 600; line-height: 1.5;
  color: var(--dsw-alias-label-tertiary); letter-spacing: 0.04em;
}
.dpb-row { display: flex; align-items: center; justify-content: space-between; gap: 20px; padding: 14px 0; }
.dpb-row + .dpb-row { border-top: 0.5px solid var(--dsw-alias-border-l2); }
.dpb-row-text { min-width: 0; flex: 1; }
.dpb-label { display: block; font-size: 13px; font-weight: 500; color: var(--dsw-alias-label-primary); line-height: 1.5; }
.dpb-hint { margin: 3px 0 0; font-size: 12px; line-height: 1.6; color: var(--dsw-alias-label-secondary); }
.dpb-row.is-disabled .dpb-label { color: var(--dsw-alias-label-tertiary); }
.dpb-row.is-disabled .dpb-hint { color: var(--dsw-alias-label-tertiary); }
.dpb-switch {
  flex: none; position: relative; width: 38px; height: 22px; padding: 0;
  border: 0; border-radius: 999px; cursor: pointer;
  background: var(--dsw-alias-border-l3, rgba(128, 128, 128, 0.38));
  transition: background 0.16s ease;
}
.dpb-switch.is-on { background: var(--dpb-brand); }
.dpb-switch:disabled { opacity: 0.5; cursor: default; }
.dpb-thumb {
  position: absolute; left: 3px; top: 3px; width: 16px; height: 16px;
  border-radius: 50%; background: #fff; box-shadow: 0 1px 2px rgba(0, 0, 0, 0.25);
  transition: transform 0.16s ease;
}
.dpb-switch.is-on .dpb-thumb { transform: translateX(16px); }
.dpb-block { padding: 14px 0 15px; }
.dpb-block + .dpb-block { border-top: 0.5px solid var(--dsw-alias-border-l2); }
.dpb-block.is-disabled .dpb-label, .dpb-block.is-disabled .dpb-hint, .dpb-block.is-disabled .dpb-value { opacity: 0.58; }
.dpb-block-head { display: flex; align-items: center; justify-content: space-between; gap: 12px; margin-bottom: 6px; }
.dpb-value {
  flex: none; padding: 2px 8px; border-radius: 6px;
  color: var(--dpb-brand); background: color-mix(in srgb, var(--dpb-brand) 10%, transparent);
  font-size: 12px; font-weight: 600; font-variant-numeric: tabular-nums; white-space: nowrap;
}
.dpb-presets { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 8px; margin: 11px 0 16px; }
.dpb-preset {
  display: flex; flex-direction: column; align-items: flex-start; gap: 1px;
  padding: 9px 11px; border-radius: 10px; cursor: pointer; text-align: left;
  border: 0.5px solid var(--dsw-alias-border-l2);
  background: var(--dsw-alias-bg-layer-3, var(--dsw-alias-bg-layer-2));
  color: var(--dsw-alias-label-primary); font-family: inherit;
  transition: border-color 0.12s ease, background 0.12s ease;
}
.dpb-preset:hover:not(:disabled) { background: var(--dsw-alias-interactive-bg-hover); }
.dpb-preset.is-active {
  border-color: var(--dpb-brand);
  background: color-mix(in srgb, var(--dpb-brand) 9%, var(--dsw-alias-bg-layer-2));
  box-shadow: inset 0 0 0 0.5px var(--dpb-brand);
}
.dpb-preset:disabled { opacity: 0.55; cursor: default; }
.dpb-preset-name { font-size: 13px; font-weight: 600; line-height: 1.5; }
.dpb-preset-desc { font-size: 11.5px; color: var(--dsw-alias-label-tertiary); white-space: nowrap; }
.dpb-preset.is-active .dpb-preset-name { color: var(--dpb-brand); }
.dpb-slider-row { display: flex; align-items: center; gap: 10px; }
.dpb-edge { flex: none; font-size: 11.5px; color: var(--dsw-alias-label-tertiary); white-space: nowrap; }
.dpb-range { flex: 1; min-width: 0; height: 20px; margin: 0; accent-color: var(--dpb-brand); cursor: pointer; }
.dpb-range:disabled { opacity: 0.5; cursor: default; }
.dpb-scale { display: flex; justify-content: space-between; gap: 10px; margin-top: 3px; font-size: 11.5px; color: var(--dsw-alias-label-tertiary); }
.dpb-scale > span:nth-child(2) { text-align: center; }
.dpb-savebar { display: flex; align-items: center; justify-content: space-between; gap: 14px; flex-wrap: wrap; padding: 0 2px; }
.dpb-save-state { display: inline-flex; align-items: center; gap: 7px; color: var(--dsw-alias-label-tertiary); font-size: 12px; }
.dpb-save-state.is-dirty { color: var(--dpb-warn); }
.dpb-save-state.is-dirty .dpb-dot { background: var(--dpb-warn); }
.dpb-save-state.is-saved .dpb-dot { background: var(--dpb-green); }
.dpb-actions { display: flex; align-items: center; gap: 8px; }
.dpb-btn {
  height: 32px; padding: 0 14px; border-radius: 8px; cursor: pointer;
  display: inline-flex; align-items: center; justify-content: center; gap: 6px;
  border: 0.5px solid var(--dsw-alias-border-l3, var(--dsw-alias-border-l2));
  background: transparent; color: var(--dsw-alias-label-primary);
  font: inherit; font-size: 13px; font-weight: 500; white-space: nowrap;
  transition: background 0.12s ease, opacity 0.12s ease, border-color 0.12s ease;
}
.dpb-btn:hover:not(:disabled) { background: var(--dsw-alias-interactive-bg-hover); }
.dpb-btn:active:not(:disabled) { background: var(--dsw-alias-interactive-bg-active); }
.dpb-btn.is-primary {
  border-color: transparent; font-weight: 600;
  background: var(--dsw-alias-button-primary-fill, var(--dpb-brand));
  color: var(--dsw-alias-label-primary-foreground, #fff);
}
.dpb-btn.is-primary:hover:not(:disabled) { background: var(--dsw-alias-button-primary-hover, var(--dpb-brand)); }
.dpb-btn.is-soft {
  border-color: transparent; color: var(--dpb-brand);
  background: color-mix(in srgb, var(--dpb-brand) 10%, transparent);
}
.dpb-btn.is-soft:hover:not(:disabled) { background: color-mix(in srgb, var(--dpb-brand) 16%, transparent); }
.dpb-btn.is-danger-armed { color: var(--dpb-red); border-color: var(--dpb-red); }
.dpb-btn:disabled { opacity: 0.42; cursor: default; }
.dpb-btn:focus-visible, .dpb-linkbtn:focus-visible, .dpb-preset:focus-visible, .dpb-switch:focus-visible, .dpb-range:focus-visible {
  outline: 2px solid var(--dpb-brand); outline-offset: 2px;
}
.dpb-footer { margin: 0 2px; color: var(--dsw-alias-label-tertiary); font-size: 11.5px; line-height: 1.65; }
.dpb-footer code { font-family: ui-monospace, SFMono-Regular, Consolas, monospace; font-size: 11px; }
.dpb-empty { padding: 26px 16px; text-align: center; color: var(--dsw-alias-label-secondary); border: 0.5px dashed var(--dsw-alias-border-l2); border-radius: var(--dsw-radius-lg, 12px); display: flex; flex-direction: column; align-items: center; gap: 10px; }
.dpb-spinner {
  width: 16px; height: 16px; border-radius: 50%;
  border: 2px solid color-mix(in srgb, var(--dpb-brand) 22%, transparent);
  border-top-color: var(--dpb-brand); animation: dpb-spin 0.8s linear infinite;
}
@keyframes dpb-spin { to { transform: rotate(360deg); } }
@media (prefers-reduced-motion: reduce) {
  .dpb-spinner { animation-duration: 2.4s; }
  .dpb-switch, .dpb-thumb, .dpb-btn, .dpb-preset { transition: none; }
}
@media (max-width: 520px) {
  .dpb-presets { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .dpb-row { gap: 12px; }
}
`

  function installStyles() {
    if (typeof document === 'undefined') return function () {}
    var style = document.createElement('style')
    style.id = STYLE_ID
    style.textContent = CSS
    var previous = document.getElementById(STYLE_ID)
    if (previous && previous.parentNode) previous.parentNode.replaceChild(style, previous)
    else (document.head || document.documentElement).appendChild(style)
    return function () {
      if (style.parentNode) style.parentNode.removeChild(style)
    }
  }

  window.__ModuleLoader__.load({
    id: 'dsh-pet-bubble',
    factory: function (require) {
      var React = require('react')
      var h = React.createElement

      function editable(settings) {
        return {
          enabled: Boolean(settings && settings.enabled),
          minIntervalMs: Number(settings && settings.minIntervalMs),
          doneMinGapMs: Number(settings && settings.doneMinGapMs),
          includeDone: Boolean(settings && settings.includeDone),
        }
      }

      function sameEditable(a, b) {
        return Boolean(a && b) &&
          a.enabled === b.enabled &&
          a.minIntervalMs === b.minIntervalMs &&
          a.doneMinGapMs === b.doneMinGapMs &&
          a.includeDone === b.includeDone
      }

      function errorMessage(error) {
        return error && error.message ? error.message : String(error)
      }

      function formatSeconds(ms) {
        var seconds = Number(ms) / 1000
        if (!Number.isFinite(seconds)) return '—'
        var rounded = Math.round(seconds)
        return (Math.abs(seconds - rounded) < 0.05 ? String(rounded) : seconds.toFixed(1)) + ' 秒'
      }

      function secondsToPosition(ms) {
        var seconds = Math.min(MAX_INTERVAL_SECONDS, Math.max(MIN_INTERVAL_SECONDS, Number(ms) / 1000))
        var position = 100 * Math.log(seconds / MIN_INTERVAL_SECONDS) / Math.log(MAX_INTERVAL_SECONDS / MIN_INTERVAL_SECONDS)
        return Math.round(Math.min(100, Math.max(0, position)) * 10) / 10
      }

      function positionToMs(position) {
        var clamped = Math.min(100, Math.max(0, Number(position)))
        var seconds = MIN_INTERVAL_SECONDS * Math.pow(MAX_INTERVAL_SECONDS / MIN_INTERVAL_SECONDS, clamped / 100)
        return Math.round(seconds) * 1000
      }

      function request(method, path, body) {
        var headers = { Accept: 'application/json' }
        var options = { method: method, credentials: 'same-origin', headers: headers, cache: 'no-store' }
        if (method === 'POST') headers['X-DSH-Pet-Bubble'] = '1'
        if (body !== undefined) {
          headers['Content-Type'] = 'application/json'
          options.body = JSON.stringify(body)
        }
        return fetch(API + path, options).then(function (response) {
          return response.json().catch(function () { return null }).then(function (payload) {
            if (!response.ok) {
              var message = payload && payload.error ? payload.error : '请求失败（HTTP ' + response.status + '）'
              throw new Error(message)
            }
            if (!payload || typeof payload !== 'object') throw new Error('设置接口返回的内容无法识别')
            return payload
          })
        })
      }

      function ToggleRow(props) {
        var labelId = props.id + '-label'
        var hintId = props.id + '-hint'
        return h('div', { className: 'dpb-row' + (props.disabled ? ' is-disabled' : '') },
          h('div', { className: 'dpb-row-text' },
            h('label', { id: labelId, htmlFor: props.id, className: 'dpb-label' }, props.label),
            h('p', { id: hintId, className: 'dpb-hint' }, props.hint)
          ),
          h('button', {
            id: props.id,
            type: 'button',
            role: 'switch',
            'aria-checked': props.checked,
            'aria-labelledby': labelId,
            'aria-describedby': hintId,
            className: 'dpb-switch' + (props.checked ? ' is-on' : ''),
            disabled: props.disabled,
            onClick: function () { props.onChange(!props.checked) },
          }, h('span', { className: 'dpb-thumb', 'aria-hidden': true }))
        )
      }

      function PetBubbleSettings() {
        var dataState = React.useState(null)
        var data = dataState[0]
        var setData = dataState[1]
        var draftState = React.useState(null)
        var draft = draftState[0]
        var setDraft = draftState[1]
        var errorState = React.useState('')
        var error = errorState[0]
        var setError = errorState[1]
        var noticeState = React.useState('')
        var notice = noticeState[0]
        var setNotice = noticeState[1]
        var busyState = React.useState(null)
        var busyAction = busyState[0]
        var setBusyAction = busyState[1]
        var confirmState = React.useState(false)
        var confirmReset = confirmState[0]
        var setConfirmReset = confirmState[1]

        var busy = busyAction !== null
        var dirty = Boolean(data && draft && !sameEditable(draft, editable(data.settings)))
        var runtime = data && data.meta && data.meta.runtime ? data.meta.runtime : {}
        var savedEnabled = Boolean(data && data.meta && data.settings && data.settings.enabled)
        var canTest = Boolean(data && savedEnabled && runtime.enabled)
        var warning = data && data.meta ? data.meta.warning : null
        var configError = runtime.configError || null
        var updatedAt = data && data.meta ? data.meta.updatedAt : null

        var aliveRef = React.useRef(true)
        var dirtyRef = React.useRef(false)
        var busyRef = React.useRef(null)
        var resetTimerRef = React.useRef(null)
        dirtyRef.current = dirty
        busyRef.current = busyAction

        function beginBusy(action) {
          busyRef.current = action
          setBusyAction(action)
        }

        function endBusy() {
          busyRef.current = null
          setBusyAction(null)
        }

        function cancelResetConfirm() {
          if (resetTimerRef.current !== null) {
            window.clearTimeout(resetTimerRef.current)
            resetTimerRef.current = null
          }
          setConfirmReset(false)
        }

        function clearMessages() {
          setError('')
          setNotice('')
          cancelResetConfirm()
        }

        function refresh(silent) {
          if (busyRef.current !== null) return
          if (!silent) {
            beginBusy('refresh')
            setError('')
          }
          request('GET', '/settings').then(function (next) {
            if (!aliveRef.current) return
            setData(next)
            if (!dirtyRef.current) setDraft(editable(next.settings))
            if (!silent) setError('')
          }).catch(function (cause) {
            if (!aliveRef.current) return
            if (!silent) setError('读取设置失败：' + errorMessage(cause))
          }).then(function () {
            if (!aliveRef.current || silent) return
            busyRef.current = null
            setBusyAction(null)
          })
        }

        React.useEffect(function () {
          aliveRef.current = true
          refresh(false)
          function onFocus() {
            if (!dirtyRef.current) refresh(true)
          }
          window.addEventListener('focus', onFocus)
          var poll = window.setInterval(function () {
            if (!dirtyRef.current && busyRef.current === null) refresh(true)
          }, POLL_MS)
          return function () {
            aliveRef.current = false
            window.clearInterval(poll)
            window.removeEventListener('focus', onFocus)
            if (resetTimerRef.current !== null) window.clearTimeout(resetTimerRef.current)
          }
        }, [])

        function patchDraft(patch) {
          setDraft(function (previous) {
            return previous ? Object.assign({}, previous, patch) : previous
          })
          clearMessages()
        }

        function discard() {
          if (!data || busy) return
          setDraft(editable(data.settings))
          clearMessages()
          setNotice('已撤销未保存的修改。')
        }

        function save() {
          if (!draft || !dirty || busy) return
          clearMessages()
          beginBusy('save')
          request('POST', '/settings', draft).then(function (next) {
            if (!aliveRef.current) return
            setData(next)
            setDraft(editable(next.settings))
            setNotice('设置已保存并立即生效，不用重启 DSH。')
          }).catch(function (cause) {
            if (aliveRef.current) setError('保存失败：' + errorMessage(cause))
          }).then(function () {
            if (!aliveRef.current) return
            busyRef.current = null
            setBusyAction(null)
          })
        }

        function sendTest() {
          if (busy || !canTest) return
          clearMessages()
          beginBusy('test')
          request('POST', '/test').then(function (result) {
            if (!aliveRef.current) return
            var connected = Boolean(result && result.runtime && result.runtime.connected)
            setNotice(connected
              ? '试播消息已发出去啦，稍等几秒看看桌宠有没有冒泡~'
              : '桌宠现在没连上，试播消息已经排好队；等桌宠上线会自动发出。')
          }).catch(function (cause) {
            if (aliveRef.current) setError('发送试播气泡失败：' + errorMessage(cause))
          }).then(function () {
            if (!aliveRef.current) return
            busyRef.current = null
            setBusyAction(null)
          })
        }

        function resetSettings() {
          if (busy || !data) return
          if (!confirmReset) {
            setConfirmReset(true)
            if (resetTimerRef.current !== null) window.clearTimeout(resetTimerRef.current)
            resetTimerRef.current = window.setTimeout(function () {
              resetTimerRef.current = null
              if (aliveRef.current) setConfirmReset(false)
            }, 4000)
            return
          }
          cancelResetConfirm()
          clearMessages()
          beginBusy('reset')
          request('POST', '/settings/reset').then(function (next) {
            if (!aliveRef.current) return
            setData(next)
            setDraft(editable(next.settings))
            setNotice('已恢复初始设置并立即生效。')
          }).catch(function (cause) {
            if (aliveRef.current) setError('恢复初始设置失败：' + errorMessage(cause))
          }).then(function () {
            if (!aliveRef.current) return
            busyRef.current = null
            setBusyAction(null)
          })
        }

        var banners = []
        if (error) banners.push(h('div', { key: 'error', className: 'dpb-banner is-error', role: 'alert' }, error))
        if (configError) {
          banners.push(h('div', { key: 'config-error', className: 'dpb-banner is-error', role: 'alert' }, '连接配置有误：' + configError))
        }
        if (warning) banners.push(h('div', { key: 'warning', className: 'dpb-banner is-warn' }, warning))
        if (notice) banners.push(h('div', { key: 'notice', className: 'dpb-banner is-ok', role: 'status' }, notice))

        var status = null
        if (data) {
          var statusPills = [
            h('span', { key: 'enabled', className: 'dpb-pill ' + (savedEnabled ? 'is-ok' : 'is-off') },
              h('span', { className: 'dpb-dot', 'aria-hidden': true }),
              savedEnabled ? '气泡播报已启用' : '气泡播报已停用'
            ),
          ]
          if (savedEnabled) {
            statusPills.push(h('span', { key: 'pet', className: 'dpb-pill ' + (runtime.connected ? 'is-ok' : 'is-off') },
              h('span', { className: 'dpb-dot', 'aria-hidden': true }),
              runtime.connected ? '桌宠已连接' : '等待桌宠上线'
            ))
            if (runtime.queued) {
              statusPills.push(h('span', { key: 'queued', className: 'dpb-pill is-warn' },
                h('span', { className: 'dpb-dot', 'aria-hidden': true }), '有更新排队中'
              ))
            }
          }
          statusPills.push(h('button', {
            key: 'refresh',
            type: 'button',
            className: 'dpb-linkbtn',
            disabled: busy,
            onClick: function () { refresh(false) },
          }, busyAction === 'refresh' ? '刷新中…' : '刷新状态'))
          status = h('div', { className: 'dpb-status', 'aria-label': '当前状态' }, statusPills)
        }

        var hero = h('div', { className: 'dpb-hero' },
          h('span', { className: 'dpb-mark', 'aria-hidden': true }),
          h('div', null,
            h('h2', { className: 'dpb-title' }, '桌宠气泡'),
            h('p', { className: 'dpb-subtitle' }, '让 DSH 查看文件、写入内容和收尾的进度，变成桌宠嘴边的一句小播报。')
          )
        )

        var content = null
        if (!data || !draft) {
          content = error
            ? h('div', { className: 'dpb-empty' },
                h('span', null, '暂时没有读到设置。确认插件已经重新加载后再试一次。'),
                h('button', { type: 'button', className: 'dpb-btn is-soft', disabled: busy, onClick: function () { refresh(false) } }, busyAction === 'refresh' ? '读取中…' : '重新读取')
              )
            : h('div', { className: 'dpb-empty', role: 'status' },
                h('span', { className: 'dpb-spinner', 'aria-hidden': true }),
                h('span', null, '正在读取桌宠气泡设置…')
              )
        } else {
          var saveStateText
          if (busyAction === 'save') saveStateText = '正在保存…'
          else if (dirty) saveStateText = '有未保存的修改'
          else if (updatedAt) {
            var when = new Date(updatedAt)
            saveStateText = Number.isNaN(when.getTime())
              ? '已保存'
              : '已保存 · ' + when.toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' })
          } else saveStateText = '当前为初始设置'
          var saveStateClass = 'dpb-save-state' + (busyAction === 'save' ? ' is-saved' : dirty ? ' is-dirty' : updatedAt ? ' is-saved' : '')

          var presetButtons = PRESETS.map(function (preset) {
            var active = Math.abs(draft.minIntervalMs - preset.seconds * 1000) < 500
            return h('button', {
              key: preset.seconds,
              type: 'button',
              className: 'dpb-preset' + (active ? ' is-active' : ''),
              'aria-pressed': active,
              disabled: busy,
              onClick: function () { patchDraft({ minIntervalMs: preset.seconds * 1000 }) },
            },
              h('span', { className: 'dpb-preset-name' }, preset.name),
              h('span', { className: 'dpb-preset-desc' }, preset.desc)
            )
          })

          var doneGapDisabled = busy || !draft.includeDone
          var resetLabel = busyAction === 'reset'
            ? '恢复中…'
            : confirmReset
              ? '再点一次确认恢复'
              : '恢复初始设置'

          content = h('div', { className: 'dpb-stack' },
            h('section', { className: 'dpb-card', 'aria-labelledby': 'dpb-content-title' },
              h('h3', { id: 'dpb-content-title', className: 'dpb-card-title' }, '播报内容'),
              h(ToggleRow, {
                id: 'dpb-setting-enabled',
                label: '启用气泡播报',
                hint: '关闭后不再读取 DSH 的工作动作，也不再发送气泡；桌宠本身的会话和其他功能不受影响。',
                checked: draft.enabled,
                disabled: busy,
                onChange: function (next) { patchDraft({ enabled: next }) },
              }),
              h(ToggleRow, {
                id: 'dpb-setting-done',
                label: '任务完成时也播报',
                hint: '这一轮任务里播报过动作，收尾时再提醒桌宠说一句（完成、暂停或出错都会告诉它）。',
                checked: draft.includeDone,
                disabled: busy,
                onChange: function (next) { patchDraft({ includeDone: next }) },
              })
            ),
            h('section', { className: 'dpb-card', 'aria-labelledby': 'dpb-pacing-title' },
              h('h3', { id: 'dpb-pacing-title', className: 'dpb-card-title' }, '播报节奏'),
              h('div', { className: 'dpb-block' },
                h('div', { className: 'dpb-block-head' },
                  h('label', { htmlFor: 'dpb-min-interval', className: 'dpb-label' }, '进度播报间隔'),
                  h('span', { className: 'dpb-value', id: 'dpb-min-interval-value' }, formatSeconds(draft.minIntervalMs))
                ),
                h('p', { className: 'dpb-hint' }, '每隔至少这么久，桌宠才会收到下一条进度，期间的新动作只保留最新一条。调小更活跃，但也会更频繁地调用桌宠模型。'),
                h('div', { className: 'dpb-presets', role: 'group', 'aria-label': '快捷节奏' }, presetButtons),
                h('div', { className: 'dpb-slider-row' },
                  h('span', { className: 'dpb-edge' }, '更活跃'),
                  h('input', {
                    id: 'dpb-min-interval',
                    type: 'range',
                    className: 'dpb-range',
                    min: 0,
                    max: 100,
                    step: 0.1,
                    value: secondsToPosition(draft.minIntervalMs),
                    'aria-valuetext': formatSeconds(draft.minIntervalMs),
                    disabled: busy,
                    onChange: function (event) { patchDraft({ minIntervalMs: positionToMs(event.target.value) }) },
                  }),
                  h('span', { className: 'dpb-edge' }, '更安静')
                ),
                h('div', { className: 'dpb-scale', 'aria-hidden': true },
                  h('span', null, '3 秒'),
                  h('span', null, '拖动滑块微调'),
                  h('span', null, '600 秒')
                )
              ),
              h('div', { className: 'dpb-block' + (draft.includeDone ? '' : ' is-disabled') },
                h('div', { className: 'dpb-block-head' },
                  h('label', { htmlFor: 'dpb-done-gap', className: 'dpb-label' }, '收尾气泡最短间隔'),
                  h('span', { className: 'dpb-value', id: 'dpb-done-gap-value' }, formatSeconds(draft.doneMinGapMs))
                ),
                h('p', { className: 'dpb-hint' }, '任务完成气泡要距上一条进度气泡至少隔这么久，避免同一秒连刷两条，也免得抢了进度的戏。'),
                h('div', { className: 'dpb-slider-row' },
                  h('span', { className: 'dpb-edge' }, '1 秒'),
                  h('input', {
                    id: 'dpb-done-gap',
                    type: 'range',
                    className: 'dpb-range',
                    min: MIN_DONE_GAP_SECONDS,
                    max: MAX_DONE_GAP_SECONDS,
                    step: 1,
                    value: Math.min(MAX_DONE_GAP_SECONDS, Math.max(MIN_DONE_GAP_SECONDS, Math.round(draft.doneMinGapMs / 1000))),
                    'aria-valuetext': formatSeconds(draft.doneMinGapMs),
                    disabled: doneGapDisabled,
                    onChange: function (event) { patchDraft({ doneMinGapMs: Number(event.target.value) * 1000 }) },
                  }),
                  h('span', { className: 'dpb-edge' }, '60 秒')
                ),
                h('p', { className: 'dpb-hint' }, draft.includeDone ? '越短收尾越及时；调大可让完成气泡多等一会儿再出现。' : '先打开上面的「任务完成时也播报」，这里才生效。')
              )
            ),
            h('div', { className: 'dpb-savebar' },
              h('div', { className: saveStateClass, role: 'status' },
                h('span', { className: 'dpb-dot', 'aria-hidden': true }),
                saveStateText
              ),
              h('div', { className: 'dpb-actions' },
                h('button', { type: 'button', className: 'dpb-btn', disabled: busy || !dirty, onClick: discard }, '撤销修改'),
                h('button', { type: 'button', className: 'dpb-btn is-primary', disabled: busy || !dirty, onClick: save }, busyAction === 'save' ? '保存中…' : '保存设置')
              )
            ),
            h('section', { className: 'dpb-card', 'aria-labelledby': 'dpb-maintenance-title' },
              h('h3', { id: 'dpb-maintenance-title', className: 'dpb-card-title' }, '试播与维护'),
              h('div', { className: 'dpb-row' },
                h('div', { className: 'dpb-row-text' },
                  h('div', { className: 'dpb-label' }, '发送试播气泡'),
                  h('p', { className: 'dpb-hint' }, '马上给桌宠发一条测试消息，让它现在就用气泡回你；桌宠没开时会先排队，上线后再发。')
                ),
                h('button', {
                  type: 'button',
                  className: 'dpb-btn is-soft',
                  disabled: busy || !canTest,
                  title: !canTest ? (savedEnabled ? '连接配置有误，暂时不能试播' : '先启用气泡播报并保存，才能试播') : undefined,
                  onClick: sendTest,
                }, busyAction === 'test' ? '发送中…' : '发送试播气泡')
              ),
              h('div', { className: 'dpb-row' },
                h('div', { className: 'dpb-row-text' },
                  h('div', { className: 'dpb-label' }, '恢复初始设置'),
                  h('p', { className: 'dpb-hint' }, '丢掉保存过的节奏设置，回到默认的 25 秒 / 6 秒，并重新开启完成播报；连接配置不受影响。')
                ),
                h('button', {
                  type: 'button',
                  className: 'dpb-btn' + (confirmReset ? ' is-danger-armed' : ''),
                  disabled: busy,
                  onClick: resetSettings,
                }, resetLabel)
              )
            )
          )
        }

        return h('div', { className: 'dpb-root', 'aria-busy': busy || !data },
          hero,
          status,
          banners.length > 0 ? banners : null,
          content,
          h('p', { className: 'dpb-footer' },
            '设置保存在本机 ',
            h('code', null, '~/.dsh/pet-bubble/settings.json'),
            '，点「保存设置」后立即生效，无需重启 DSH。连接地址仍由插件配置管理，页面不会改它。'
          )
        )
      }

      return {
        inject: ['slots'],
        apply: function (ctx) {
          ctx.effect(function () {
            var removeStyles = installStyles()
            var disposeSection = ctx.slots.inject('settings.section', function () {
              return ctx.slots.register({
                name: 'settings.section',
                id: 'pet-bubble',
                order: 45,
                label: '桌宠气泡',
              }, PetBubbleSettings)
            })
            return function () {
              try {
                disposeSection && disposeSection()
              } finally {
                removeStyles()
              }
            }
          })
        },
      }
    },
  })
})()
