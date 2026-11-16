import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register } from 'claude-code'

import type { HarnessInfo, OcTask, PanelPrefs, ShellTask, SubAgent } from '../types'
import { CARD_H, cardSvg, miniCells, miniRows, type Mood, type Tool } from './avatar'

const PANE = 'apkforge-agents'
const TITLE = 'ApkForge · agenti'
const tasks = atom({ plugin: 'apkforge-agents', key: 'tasks' } as const, [] as OcTask[])
const agents = atom({ plugin: 'apkforge-agents', key: 'agents' } as const, [] as SubAgent[])
const shells = atom({ plugin: 'apkforge-agents', key: 'shells' } as const, [] as ShellTask[])
const now = atom({ plugin: 'apkforge-agents', key: 'now' } as const, 0)
const harness = atom({ plugin: 'apkforge-agents', key: 'harness' } as const, { models: [] } as HarnessInfo)
const panel = atom({ plugin: 'apkforge-agents', key: 'panel' } as const, { doneCollapsed: false } as PanelPrefs)

const OPENCODE = /\bopencode(?:\.cmd|\.exe)?\s+run\b/
const SPINNER = ['◐', '◓', '◑', '◒']

/** The model an `opencode run` command names with -m / --model. */
export function modelOf(cmd: string): string {
  const m = /(?:^|\s)(?:-m|--model)(?:\s+|=)("?)([^\s"]+)\1/.exec(cmd)
  return m?.[2] ?? 'default'
}

/** The file stdout is redirected to (`> file`, not `2>&1`), as a path the host can read. */
export function logPathOf(cmd: string): string | undefined {
  const re = /(?:^|[^0-9&>])>>?\s*("?)([^\s"';|&]+)\1/g
  for (const m of cmd.matchAll(re)) {
    const p = m[2]
    if (p === undefined || p.startsWith('&') || p === '/dev/null') continue
    return p.replace(/^\/([a-zA-Z])\//, (_s, d: string) => `${d.toUpperCase()}:/`)
  }
  return undefined
}

/** A short title: the tool call's description, else the start of the prompt. */
export function titleOf(cmd: string, description?: string): string {
  if (description && description.trim()) return description.trim()
  const quoted = /run[^"']*["']([^"']{1,80})/.exec(cmd)
  return quoted?.[1]?.trim() || 'opencode run'
}

/** Last meaningful line of a log, ANSI stripped, and the exit marker when written. */
export function scanLog(text: string): { lastLine?: string; exitCode?: number; lines: number } {
  const clean = text.replace(/\x1b\[[0-9;?]*[A-Za-z]/g, '')
  const all = clean.split(/\r?\n/).map(l => l.trim()).filter(Boolean)
  const exit = /\[opencode exit (\d+)\]/.exec(clean)
  const content = all.filter(l => !/^\[opencode exit \d+\]$/.test(l))
  const last = content[content.length - 1]
  return {
    lastLine: last ? (last.length > 160 ? last.slice(0, 157) + '…' : last) : undefined,
    exitCode: exit ? Number(exit[1]) : undefined,
    lines: content.length,
  }
}

/** Task id and status out of a `<task-notification>` text. */
export function parseNotification(text: string): { bgId: string; status: 'done' | 'failed'; exitCode?: number } | null {
  const id = /<task-id>([^<]+)<\/task-id>/.exec(text)
  const st = /<status>([^<]+)<\/status>/.exec(text)
  const bgId = id?.[1]?.trim()
  const status = st?.[1]?.trim()
  if (!bgId || !status) return null
  const code = /exit code (\d+)/.exec(text)
  const exitCode = code ? Number(code[1]) : undefined
  const ok = status === 'completed' && (exitCode === undefined || exitCode === 0)
  return { bgId, status: ok ? 'done' : 'failed', exitCode }
}

/** True when a `<task-notification>` says the task was stopped (TaskStop), not that it failed. */
export function wasStopped(text: string): boolean {
  return /<status>\s*(?:killed|stopped|cancelled)\s*<\/status>/.test(text)
}

/** A monitor's event out of a `<task-notification>`: its task id and the event line. */
export function parseTaskEvent(text: string): { bgId: string; event: string } | null {
  const bgId = /<task-id>([^<]+)<\/task-id>/.exec(text)?.[1]?.trim()
  const event = /<event>([\s\S]*?)<\/event>/.exec(text)?.[1]?.trim()
  if (!bgId || !event) return null
  return { bgId, event: event.length > 160 ? event.slice(0, 157) + '…' : event }
}

/** The background id and output file a backgrounded shell command reported. */
export function backgroundOf(text: string, backgroundTaskId?: string): { bgId?: string; outputPath?: string } {
  const bgId = backgroundTaskId ?? /background with ID: ([A-Za-z0-9_-]+)/.exec(text)?.[1]
  const outputPath = /written to: (.+?\.output)\b/.exec(text)?.[1]
  return { bgId, outputPath }
}

/** The task id a Monitor call reported. */
export function monitorIdOf(text: string, taskId?: string): string | undefined {
  return taskId ?? /Monitor started \(task ([A-Za-z0-9_-]+)/.exec(text)?.[1]
}

/** A foreground command shows only once it has run this long, and stays only if it lasted this long. */
const FOREGROUND_SHOW_MS = 3_000
const FOREGROUND_KEEP_MS = 15_000
/** Output files bigger than this are not read for their last line. */
const OUTPUT_READ_MAX = 1_000_000

/** Cool tints for opencode tasks, warm ones for subagents, earthy ones for shell work: the families never share a color. */
const TASK_TINTS = ['#4fc3f7', '#4db6ac', '#7986cb', '#64b5f6', '#81c784']
const AGENT_TINTS = ['#f06292', '#ffb74d', '#ba68c8', '#ff8a65', '#ffd54f']
const SHELL_TINTS = ['#aed581', '#90a4ae', '#bcaaa4', '#dce775', '#80cbc4']
const TASK_DEFAULT_MS = 12 * 60_000
const AGENT_DEFAULT_MS = 5 * 60_000
const SHELL_DEFAULT_MS = 2 * 60_000
const KIND_WORD = { task: 'task', agent: 'subagente', shell: 'comando', monitor: 'monitor' } as const

/** A stable tint for one id out of a family's palette. */
export function tintOf(id: string, palette: readonly string[]): string {
  let hash = 0
  for (const c of id) hash = (hash * 31 + c.charCodeAt(0)) >>> 0
  return palette[hash % palette.length] ?? palette[0] ?? 'cyan'
}

/** Two letters for an avatar: `deepseek/deepseek-v4-pro` → `DP`, `general-purpose` → `GP`. */
export function initials(name: string): string {
  const base = name.split('/').pop() ?? name
  const words = base.split(/[^A-Za-z0-9]+/).filter(Boolean)
  const first = words[0]?.[0] ?? '?'
  const last = words.length > 1 ? (words[words.length - 1]?.[0] ?? '') : (words[0]?.[1] ?? '')
  return (first + last).toUpperCase()
}

/**
 * Progress of a run, estimated: finished runs are 100; a running one is its
 * elapsed time over the mean duration of the finished runs of its kind (or a
 * default), held under 95 until it ends.
 */
export function progressOf(
  run: { status: OcTask['status']; startedAt: number; endedAt?: number },
  peers: ReadonlyArray<{ status: OcTask['status']; startedAt: number; endedAt?: number }>,
  fallbackMs: number,
  at: number,
): number {
  if (run.status !== 'running') {
    if (run.status === 'done') return 100
    return run.endedAt ? Math.min(95, Math.round(((run.endedAt - run.startedAt) / fallbackMs) * 100)) : 0
  }
  const past = peers.filter(p => p.status === 'done' && p.endedAt !== undefined).map(p => (p.endedAt ?? 0) - p.startedAt)
  const expected = past.length ? past.reduce((a, b) => a + b, 0) / past.length : fallbackMs
  return Math.max(1, Math.min(95, Math.round(((at - run.startedAt) / Math.max(1, expected)) * 100)))
}

function elapsed(from: number, to: number): string {
  const s = Math.max(0, Math.round((to - from) / 1000))
  const m = Math.floor(s / 60)
  const h = Math.floor(m / 60)
  return h > 0 ? `${h}h${String(m % 60).padStart(2, '0')}m` : `${m}:${String(s % 60).padStart(2, '0')}`
}

async function isApkforge($: EngineInterface, extra = ''): Promise<boolean> {
  if (/apkforge/i.test(extra)) return true
  try {
    return /apkforge/i.test(await $.session.cwd())
  } catch {
    return false
  }
}

async function openPane($: EngineInterface): Promise<void> {
  const up = (await $.ui.panes()).some(p => p.id === PANE)
  if (!up) void $.ui.open({ id: PANE, title: TITLE })
}

async function refreshHarness($: EngineInterface): Promise<void> {
  try {
    const res = await $.mcp.call('dawa-tools', 'harness_model', { action: 'list' })
    const text = (res.content ?? []).map(b => ('text' in b && typeof b.text === 'string' ? b.text : '')).join('\n')
    const data = JSON.parse(text) as unknown
    const list = Array.isArray(data) ? data : (data as { harnesses?: unknown[] }).harnesses ?? []
    const oc = (list as Array<Record<string, unknown>>).find(h => h.id === 'opencode')
    if (!oc) return
    const models = Array.isArray(oc.models) ? oc.models.filter((m): m is string => typeof m === 'string') : []
    const inUse = typeof oc.inUse === 'string' ? oc.inUse : typeof oc.model === 'string' ? oc.model : undefined
    await update($, harness, () => ({ inUse, models }))
  } catch {
    // dawa-tools absent or its answer not JSON: the pane shows the models seen in commands.
  }
}

async function pollLogs($: EngineInterface): Promise<void> {
  const list = await read($, tasks)
  const running = list.filter(t => t.status === 'running')
  if (running.length === 0) return
  const at = await $.clock.now()
  const scans = new Map<string, ReturnType<typeof scanLog>>()
  for (const t of running) {
    if (!t.logPath) continue
    try {
      scans.set(t.id, scanLog(await $.fs.read(t.logPath)))
    } catch {
      // Not written yet, or not readable: keep the row as it is.
    }
  }
  await update($, tasks, cur =>
    cur.map(t => {
      const s = scans.get(t.id)
      if (!s || t.status !== 'running') return t
      const ended = s.exitCode !== undefined
      return {
        ...t,
        lastLine: s.lastLine ?? t.lastLine,
        lines: s.lines,
        ...(ended ? { status: s.exitCode === 0 ? 'done' : 'failed', exitCode: s.exitCode, endedAt: at } : {}),
      }
    }),
  )
  await update($, now, () => at)
}

/** Last line and line count of each running background command's output file (small files only). */
async function pollShells($: EngineInterface): Promise<void> {
  const running = (await read($, shells)).filter(s => s.status === 'running' && s.kind === 'shell' && s.outputPath)
  if (running.length === 0) return
  const scans = new Map<string, { lastLine?: string; events: number }>()
  for (const s of running) {
    try {
      const st = await $.fs.stat(s.outputPath ?? '')
      if (st.size > OUTPUT_READ_MAX) {
        scans.set(s.id, { lastLine: `output di ${(st.size / 1_000_000).toFixed(1)} MB`, events: s.events })
        continue
      }
      const scan = scanLog(await $.fs.read(s.outputPath ?? ''))
      scans.set(s.id, { lastLine: scan.lastLine, events: scan.lines })
    } catch {
      // Not written yet, or not readable: keep the row as it is.
    }
  }
  if (scans.size === 0) return
  await update($, shells, cur =>
    cur.map(s => {
      const scan = scans.get(s.id)
      return scan && s.status === 'running' ? { ...s, lastLine: scan.lastLine ?? s.lastLine, events: scan.events } : s
    }),
  )
}

/** Close the shell rows a notification or a TaskStop speaks for. */
async function endShells(
  $: EngineInterface,
  bgId: string,
  status: ShellTask['status'],
  exitCode?: number,
): Promise<void> {
  const at = await $.clock.now()
  await update($, shells, list =>
    list.map(s => (s.bgId === bgId && s.status === 'running' ? { ...s, status, exitCode: s.exitCode ?? exitCode, endedAt: at } : s)),
  )
  await update($, now, () => at)
}

/**
 * Track one Bash/PowerShell call that is not `opencode run`: a row while it
 * runs; afterwards a background command keeps its row until its notification,
 * a foreground one keeps it only when it lasted `FOREGROUND_KEEP_MS`.
 */
async function trackShell<R extends { text?: string; deny?: string; isError?: true }>(
  $: EngineInterface,
  id: string,
  input: { command?: string; description?: string; run_in_background?: boolean },
  run: () => Promise<R>,
): Promise<R> {
  const cmd = String(input.command ?? '')
  const background = input.run_in_background === true
  await safe(async () => {
    const at = await $.clock.now()
    const row: ShellTask = {
      id,
      kind: 'shell',
      background,
      title: input.description?.trim() || cmd.slice(0, 80) || 'comando',
      status: 'running',
      startedAt: at,
      events: 0,
    }
    await update($, shells, list => [...list.filter(s => s.id !== id), row].slice(-50))
    if (background && (await isApkforge($, cmd))) await openPane($)
  })
  const res = await run()
  await safe(async () => {
    const text = typeof res.text === 'string' ? res.text : ''
    const result = (res as { result?: { backgroundTaskId?: unknown } }).result
    const bg = backgroundOf(text, typeof result?.backgroundTaskId === 'string' ? result.backgroundTaskId : undefined)
    const at = await $.clock.now()
    await update($, shells, list =>
      list.flatMap(s => {
        if (s.id !== id) return [s]
        // Started in background, or moved there by a timeout: it ends with its notification.
        if (bg.bgId && res.deny === undefined && res.isError !== true) {
          return [{ ...s, background: true, bgId: bg.bgId, outputPath: bg.outputPath }]
        }
        if (at - s.startedAt < FOREGROUND_KEEP_MS) return []
        const code = /exit code (\d+)/i.exec(text)
        const failed = res.deny !== undefined || res.isError === true
        return [{ ...s, status: failed ? 'failed' : 'done', exitCode: code ? Number(code[1]) : undefined, endedAt: at }]
      }),
    )
    await update($, now, () => at)
  })
  return res
}

/** Bookkeeping must never block the call it watches: a failure is dropped. */
async function safe(work: () => Promise<unknown>): Promise<void> {
  try {
    await work()
  } catch {
    // The pane misses one update; the tool call goes on.
  }
}

export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    const started = await next(e)
    await $.command.register({
      name: 'apkforge-agents',
      description: 'Show the ApkForge pane: opencode tasks, shell commands, monitors and subagents',
    })
    $.clock.every(2000, () => void pollLogs($).then(() => pollShells($)).catch(() => undefined))
    // Animation tick: frames move only while something runs.
    $.clock.every(700, () => {
      void (async () => {
        const busy =
          (await read($, tasks)).some(t => t.status === 'running') ||
          (await read($, agents)).some(a => a.status === 'running') ||
          (await read($, shells)).some(s => s.status === 'running')
        if (!busy) return
        const at = await $.clock.now()
        await update($, now, () => at)
      })().catch(() => undefined)
    })
    void refreshHarness($)
    if (await isApkforge($)) await openPane($)
    return started
  })

  on('command.run', { command: 'apkforge-agents' }, async $ => {
    void refreshHarness($)
    await $.ui.open({ id: PANE, title: TITLE })
    return { text: 'ApkForge pane opened.' }
  })

  on('tool.call', async ($, e, next) => {
    if (e.tool !== 'Bash' && e.tool !== 'PowerShell') return next(e)
    const input = e as unknown as { command?: string; description?: string; run_in_background?: boolean }
    const cmd = String(input.command ?? '')
    if (!OPENCODE.test(cmd)) return trackShell($, e.tool_use_id, input, () => next(e))

    const id = e.tool_use_id
    await safe(async () => {
      const at = await $.clock.now()
      const task: OcTask = {
        id,
        title: titleOf(cmd, input.description),
        model: modelOf(cmd),
        logPath: logPathOf(cmd),
        status: 'running',
        startedAt: at,
        lines: 0,
      }
      await update($, tasks, list => [...list.filter(t => t.id !== id), task].slice(-50))
      await update($, now, () => at)
      if (await isApkforge($, cmd)) await openPane($)
    })

    const res = await next(e)
    await safe(async () => {
    const text = typeof res.text === 'string' ? res.text : ''
    const bgId = /background with ID: ([A-Za-z0-9_-]+)/.exec(text)?.[1]
    const end = await $.clock.now()
    await update($, tasks, list =>
      list.map(t => {
        if (t.id !== id) return t
        if (input.run_in_background === true && bgId) return { ...t, bgId }
        if (t.status !== 'running') return t
        const failed = res.deny !== undefined || res.isError === true || /\[opencode exit [1-9]\d*\]/.test(text)
        return { ...t, status: failed ? 'failed' : 'done', endedAt: end }
      }),
    )
    })
    return res
  })

  on('tool.call', { tool: 'Monitor' }, async ($, e, next) => {
    const input = e as unknown as { description?: string; timeout_ms?: number; command?: string }
    const id = e.tool_use_id
    await safe(async () => {
      const at = await $.clock.now()
      const run: ShellTask = {
        id,
        kind: 'monitor',
        background: true,
        title: input.description?.trim() || 'monitor',
        status: 'running',
        startedAt: at,
        expectedMs: typeof input.timeout_ms === 'number' && input.timeout_ms > 0 ? input.timeout_ms : undefined,
        events: 0,
      }
      await update($, shells, list => [...list.filter(s => s.id !== id), run].slice(-50))
      await update($, now, () => at)
      if (await isApkforge($, input.command ?? '')) await openPane($)
    })
    const res = await next(e)
    await safe(async () => {
      const text = typeof res.text === 'string' ? res.text : ''
      const taskId = (res as { result?: { taskId?: unknown } }).result?.taskId
      const bgId = monitorIdOf(text, typeof taskId === 'string' ? taskId : undefined)
      const at = await $.clock.now()
      await update($, shells, list =>
        list.map(s => {
          if (s.id !== id) return s
          if (res.deny !== undefined || res.isError === true) return { ...s, status: 'failed', endedAt: at }
          return bgId ? { ...s, bgId } : s
        }),
      )
    })
    return res
  })

  on('tool.call', { tool: 'TaskStop' }, async ($, e, next) => {
    const input = e as unknown as { task_id?: string; shell_id?: string }
    const res = await next(e)
    const bgId = input.task_id ?? input.shell_id
    if (bgId && res.deny === undefined && res.isError !== true) {
      await safe(async () => {
        await endShells($, bgId, 'stopped')
        const at = await $.clock.now()
        await update($, tasks, list =>
          list.map(t => (t.bgId === bgId && t.status === 'running' ? { ...t, status: 'failed', lastLine: 'fermato', endedAt: at } : t)),
        )
      })
    }
    return res
  })

  on('session.append', async ($, e, next) => {
    await safe(async () => {
    const raw = JSON.stringify(e.message.content ?? '')
    if (raw.includes('task-notification')) {
      const text = raw.replace(/\\n/g, '\n').replace(/\\"/g, '"')
      const n = parseNotification(text)
      const ev = parseTaskEvent(text)
      if (ev) {
        await update($, shells, list =>
          list.map(s => (s.bgId === ev.bgId && s.status === 'running' ? { ...s, lastLine: ev.event, events: s.events + 1 } : s)),
        )
      }
      if (n) await endShells($, n.bgId, wasStopped(text) ? 'stopped' : n.status, n.exitCode)
      if (n) {
        const at = await $.clock.now()
        await update($, tasks, list =>
          list.map(t =>
            t.bgId === n.bgId && t.status === 'running'
              ? { ...t, status: t.exitCode !== undefined ? t.status : n.status, exitCode: t.exitCode ?? n.exitCode, endedAt: at }
              : t,
          ),
        )
        await update($, now, () => at)
      }
    }
    })
    return next(e)
  })

  on('agent.spawn', async ($, e, next) => {
    const started = await next(e)
    if (started.deny !== undefined) return started
    await safe(async () => {
    const at = await $.clock.now()
    const run: SubAgent = {
      id: started.agentId ?? e.tool_use_id,
      agentId: started.agentId,
      type: e.subagentType,
      description: e.description,
      model: started.model,
      status: 'running',
      startedAt: at,
    }
    await update($, agents, list => [...list.filter(a => a.id !== run.id), run].slice(-50))
    await update($, now, () => at)
    if (await isApkforge($, e.prompt)) await openPane($)
    })
    return started
  })

  on('turn.complete', async ($, e, next) => {
    if (e.agentId) await safe(async () => {
      const at = await $.clock.now()
      await update($, agents, list =>
        list.map(a =>
          a.agentId === e.agentId ? { ...a, status: e.reason === 'answer' ? 'done' : 'failed', endedAt: at } : a,
        ),
      )
      await update($, now, () => at)
    })
    return next(e)
  })

  on('ui.render', { component: 'Pane', requestId: PANE }, async ($, e) => {
    const ui = $.ui.resolve(e)
    const { Box, Text, Button } = ui
    const list = await read($, tasks)
    const subs = await read($, agents)
    const hs = await read($, harness)
    const prefs = await read($, panel)
    const sh = await read($, shells)
    const at = Math.max(
      await read($, now),
      ...list.map(t => t.startedAt),
      ...subs.map(a => a.startedAt),
      ...sh.map(s => s.startedAt),
      0,
    )
    const frame = Math.floor(at / 700)

    type Run = {
      key: string
      kind: 'task' | 'agent' | 'shell' | 'monitor'
      mood: Mood
      /** The word under the title when it is not the mood's own. */
      label?: string
      tool: Tool
      title: string
      role: string
      roleColor: string
      meta: string
      left: string
      right: string
      pct: number
      tint: string
      startedAt: number
    }
    const taskRuns: Run[] = list.map(t => {
      const pct = progressOf(t, list.filter(o => o.model === t.model), TASK_DEFAULT_MS, at)
      return {
        key: `t:${t.id}`,
        kind: 'task',
        mood: t.status,
        tool: 'hammer',
        title: t.title,
        role: 'opencode',
        roleColor: tintOf(t.model, TASK_TINTS),
        meta: t.model,
        left:
          t.status === 'running'
            ? (t.lastLine ?? `~${pct}%`)
            : t.status === 'done'
              ? 'completato'
              : `errore${t.exitCode !== undefined ? ` · exit ${t.exitCode}` : ''}`,
        right: `${t.lines ? `${t.lines} righe · ` : ''}${t.status === 'running' ? `~${pct}% · ` : ''}${elapsed(t.startedAt, t.endedAt ?? at)}`,
        pct,
        tint: tintOf(t.id, TASK_TINTS),
        startedAt: t.startedAt,
      }
    })
    const agentRuns: Run[] = subs.map(a => {
      const pct = progressOf(a, subs.filter(o => o.type === a.type), AGENT_DEFAULT_MS, at)
      return {
        key: `a:${a.id}`,
        kind: 'agent',
        mood: a.status,
        tool: 'lens',
        title: a.description || a.type,
        role: a.type,
        roleColor: tintOf(a.type, AGENT_TINTS),
        meta: a.model ?? '',
        left: a.status === 'running' ? `~${pct}%` : a.status === 'done' ? 'completato' : 'errore',
        right: `${a.status === 'running' ? `~${pct}% · ` : ''}${elapsed(a.startedAt, a.endedAt ?? at)}`,
        pct,
        tint: tintOf(a.id, AGENT_TINTS),
        startedAt: a.startedAt,
      }
    })
    const shellRuns: Run[] = sh
      // A foreground command appears once it has run a few seconds.
      .filter(s => s.background || s.status !== 'running' || at - s.startedAt >= FOREGROUND_SHOW_MS)
      .map(s => {
        const peers = sh.filter(o => o.kind === s.kind && o.background === s.background)
        const pct =
          s.expectedMs !== undefined && s.status === 'running'
            ? Math.max(1, Math.min(95, Math.round(((at - s.startedAt) / s.expectedMs) * 100)))
            : progressOf(s.status === 'stopped' ? { ...s, status: 'done' } : { ...s, status: s.status }, peers.map(p => ({ ...p, status: p.status === 'stopped' ? 'failed' : p.status })), SHELL_DEFAULT_MS, at)
        const ended =
          s.status === 'done'
            ? `completato${s.exitCode ? ` · exit ${s.exitCode}` : ''}`
            : s.status === 'stopped'
              ? 'fermato'
              : `errore${s.exitCode !== undefined ? ` · exit ${s.exitCode}` : ''}`
        const count = s.kind === 'monitor' ? `${s.events} eventi` : s.events ? `${s.events} righe` : ''
        return {
          key: `s:${s.id}`,
          kind: s.kind,
          mood: s.status === 'stopped' ? 'done' : s.status,
          label: s.status === 'stopped' ? 'fermato' : undefined,
          tool: s.kind === 'monitor' ? 'lens' : 'hammer',
          title: s.title,
          role: s.kind === 'monitor' ? 'monitor' : s.background ? 'shell · background' : 'shell',
          roleColor: tintOf(s.kind, SHELL_TINTS),
          meta: s.bgId ?? '',
          left: s.status === 'running' ? (s.lastLine ?? '…') : ended,
          right: `${count ? `${count} · ` : ''}${s.status === 'running' && s.expectedMs !== undefined ? `scade al ${pct}% · ` : ''}${elapsed(s.startedAt, s.endedAt ?? at)}`,
          pct,
          tint: tintOf(s.id, SHELL_TINTS),
          startedAt: s.startedAt,
        }
      })
    const all = [...taskRuns, ...agentRuns, ...shellRuns].sort((x, y) => y.startedAt - x.startedAt)
    const running = all.filter(r => r.mood === 'running')
    const finished = all.filter(r => r.mood !== 'running').slice(0, 20)

    const models = new Map<string, number>()
    for (const t of list) models.set(t.model, (models.get(t.model) ?? 0) + (t.status === 'running' ? 1 : 0))
    if (hs.inUse && !models.has(hs.inUse)) models.set(hs.inUse, 0)
    const modelLine = [...models.entries()].map(([m, n]) => `${m}${n ? ` (${n} in corso)` : ''}`).join(' · ')

    const toggleDone =
      finished.length > 0 ? (
        <Button
          key="toggle-done"
          label={`${prefs.doneCollapsed ? '▸' : '▾'} Finiti · ${finished.length}`}
          plain
          onPress={() => update($, panel, p => ({ ...p, doneCollapsed: !p.doneCollapsed }))}
        />
      ) : null

    if (e.surface !== 'terminal' && 'Svg' in ui) {
      const { Svg } = ui
      const W = Math.max(240, Math.min(900, (e.props.bodyColumns || 40) * 8 - 8))
      const card = (r: Run) => (
        <Svg
          key={r.key}
          source={cardSvg(W, { ...r, frame })}
          alt={`${KIND_WORD[r.kind]} ${r.title}: ${r.label ?? (r.mood === 'running' ? 'in corso' : r.mood === 'done' ? 'completato' : 'errore')}`}
          width={W}
          height={CARD_H}
        />
      )
      return (
        <Box flexDirection="column">
          <Text dimColor>Modelli opencode: {modelLine || 'nessuno finora'}</Text>
          {all.length === 0 ? <Text dimColor>Nessun task, comando, monitor o subagente finora.</Text> : null}
          {running.length > 0 ? <Text dimColor>In corso · {running.length}</Text> : null}
          {running.map(card)}
          {toggleDone}
          {prefs.doneCollapsed ? null : finished.map(card)}
          <Text dimColor>% stimata dal tempo dei run precedenti</Text>
        </Box>
      )
    }

    // Terminal: a two-row half-block robot, then the same fields as text.
    const width = Math.max(10, Math.min(28, (e.props.bodyColumns || 40) - 14))
    const row = (r: Run) => {
      const cells = miniCells(miniRows(r.tool, r.mood, frame), r.tint, r.mood)
      const filled = Math.round((r.pct / 100) * width)
      const barColor = r.mood === 'failed' ? 'red' : r.tint
      const mark = r.mood === 'running' ? (frame % 2 ? '●' : '○') : r.label ? '■' : r.mood === 'done' ? '✔' : '✖'
      const avatar = (i: number) =>
        (cells[i] ?? []).map((c, j) => (
          <Text key={`c${i}-${j}`} color={c.fg ?? c.bg} backgroundColor={c.fg ? c.bg : undefined}>
            {c.fg ? '▀' : c.bg ? '▄' : ' '}
          </Text>
        ))
      return (
        <Box flexDirection="column" key={r.key}>
          <Text>
            {avatar(0)}
            <Text bold> {r.title} </Text>
            <Text color={r.mood === 'failed' ? 'red' : r.label ? 'yellow' : r.mood === 'done' ? 'green' : r.tint}>{mark}</Text>
          </Text>
          <Text>
            {avatar(1)}
            <Text color={r.roleColor}> {r.role}</Text>
            <Text dimColor> {r.meta}</Text>
          </Text>
          <Text>
            {'        '}
            <Text color={barColor}>{'━'.repeat(filled)}</Text>
            <Text dimColor>{'━'.repeat(Math.max(0, width - filled))}</Text>
            <Text dimColor> {r.right}</Text>
          </Text>
          {r.left && ((r.mood === 'running' && r.kind !== 'agent') || (r.kind !== 'task' && r.kind !== 'agent' && r.mood !== 'running')) ? (
            <Text dimColor>
              {'        › '}
              {r.left}
            </Text>
          ) : null}
        </Box>
      )
    }
    return (
      <Box flexDirection="column">
        <Text dimColor>Modelli opencode: {modelLine || 'nessuno finora'}</Text>
        {all.length === 0 ? <Text dimColor>Nessun task, comando, monitor o subagente finora.</Text> : null}
        {running.length > 0 ? <Text dimColor>In corso · {running.length}</Text> : null}
        {running.map(row)}
        {toggleDone}
        {prefs.doneCollapsed ? null : finished.map(row)}
        <Text dimColor>% stimata dal tempo dei run precedenti</Text>
      </Box>
    )
  })
}
