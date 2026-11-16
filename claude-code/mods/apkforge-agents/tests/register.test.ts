import { describe, expect, test } from 'claude-code/testing'

import { cardSvg, miniRows, spriteRows } from '../hooks/avatar'
import {
  backgroundOf,
  initials,
  logPathOf,
  modelOf,
  monitorIdOf,
  parseNotification,
  parseTaskEvent,
  progressOf,
  scanLog,
  tintOf,
  titleOf,
  wasStopped,
} from '../hooks/register'

const CMD =
  'cd /c/x/apkforge && export PWD=/c/x/apkforge && opencode run --auto -m deepseek/deepseek-v4-pro "Leggi docs/m3-spec.md" > /c/Users/dawa/tmp/m3.log 2>&1; echo "[opencode exit $?]" >> /c/Users/dawa/tmp/m3.log'

describe('parsing an opencode command', () => {
  test('model, log path and title', async () => {
    expect(modelOf(CMD)).toBe('deepseek/deepseek-v4-pro')
    expect(modelOf('opencode run "x"')).toBe('default')
    expect(logPathOf(CMD)).toBe('C:/Users/dawa/tmp/m3.log')
    expect(logPathOf('opencode run "x" 2>&1')).toBeUndefined()
    expect(titleOf(CMD, 'Run DeepSeek to implement M3')).toBe('Run DeepSeek to implement M3')
    expect(titleOf(CMD)).toBe('Leggi docs/m3-spec.md')
  })
})

describe('reading the log', () => {
  test('last line, line count and exit marker', async () => {
    const running = scanLog('\x1b[32mstep 1\x1b[0m\n\nstep 2\n')
    expect(running).toEqual({ lastLine: 'step 2', exitCode: undefined, lines: 2 })
    const ended = scanLog('step 1\nfatto\n[opencode exit 0]\n')
    expect(ended.exitCode).toBe(0)
    expect(ended.lastLine).toBe('fatto')
    expect(scanLog('x\n[opencode exit 1]').exitCode).toBe(1)
  })
})

describe('task notifications', () => {
  test('completed, failed and not a notification', async () => {
    expect(parseNotification('<task-id>b3l</task-id><status>completed</status> (exit code 0)')).toEqual({
      bgId: 'b3l',
      status: 'done',
      exitCode: 0,
    })
    expect(parseNotification('<task-id>b9</task-id><status>failed</status> exit code 1')?.status).toBe('failed')
    expect(parseNotification('hello')).toBeNull()
  })
})

const PANE = { title: '', isFocused: false, bodyColumns: 60, placement: 'dock', scroll: { offset: 0, bodyRows: 40 }, view: {} } as const

for (const surface of ['terminal', 'desktop'] as const) {
  test(`${surface}: the pane draws without errors`, async $ => {
    const ui = await $.ui.mount({ plugin: 'apkforge-agents', surface, component: 'Pane', requestId: 'apkforge-agents', props: PANE })
    expect(await ui.find({ text: /Nessun task, comando, monitor o subagente/ })).toBeDefined()
  })
}

describe('shell commands, monitors and stops', () => {
  test('background id and output file of a backgrounded command', async () => {
    const text =
      'Command running in background with ID: b9eo2lpmk. Output is being written to: C:\\Users\\dawa\\AppData\\Local\\Temp\\claude\\tasks\\b9eo2lpmk.output. You will be notified when it completes'
    expect(backgroundOf(text)).toEqual({
      bgId: 'b9eo2lpmk',
      outputPath: 'C:\\Users\\dawa\\AppData\\Local\\Temp\\claude\\tasks\\b9eo2lpmk.output',
    })
    expect(backgroundOf('', 'bx1').bgId).toBe('bx1')
    expect(backgroundOf('ok')).toEqual({ bgId: undefined, outputPath: undefined })
  })

  test('monitor id, events and stopped tasks', async () => {
    expect(monitorIdOf('Monitor started (task b3ihx3jil, expires in 30m)')).toBe('b3ihx3jil')
    expect(monitorIdOf('', 'm1')).toBe('m1')
    expect(parseTaskEvent('<task-id>b3i</task-id><summary>Monitor event</summary><event>09:33:43 attiva: messaggi 12</event>')).toEqual({
      bgId: 'b3i',
      event: '09:33:43 attiva: messaggi 12',
    })
    expect(parseTaskEvent('<task-id>b3i</task-id><status>completed</status>')).toBeNull()
    expect(wasStopped('<task-id>b1</task-id><status>killed</status>')).toBe(true)
    expect(wasStopped('<task-id>b1</task-id><status>completed</status>')).toBe(false)
  })
})

describe('avatars, tints and progress', () => {
  test('initials and stable tints per family', async () => {
    expect(initials('deepseek/deepseek-v4-pro')).toBe('DP')
    expect(initials('general-purpose')).toBe('GP')
    expect(initials('Explore')).toBe('EX')
    const cool = ['#a', '#b']
    expect(tintOf('t1', cool)).toBe(tintOf('t1', cool))
    expect(cool).toContain(tintOf('anything', cool))
  })

  test('progress from the mean of finished runs, capped under 95 while running', async () => {
    const done = { status: 'done' as const, startedAt: 0, endedAt: 300_000 }
    expect(progressOf(done, [done], 1000, 0)).toBe(100)
    const running = { status: 'running' as const, startedAt: 450_000 }
    expect(progressOf(running, [done, running], 1000, 600_000)).toBe(50)
    expect(progressOf(running, [done, running], 1000, 9_000_000)).toBe(95)
    // No finished peer: the default duration is the yardstick.
    expect(progressOf(running, [running], 300_000, 600_000)).toBe(50)
  })
})

describe('the forge robot avatar', () => {
  test('frames move while running, moods change the face', async () => {
    const a = spriteRows('hammer', 'running', 0).join('|')
    const b = spriteRows('hammer', 'running', 1).join('|')
    expect(a).not.toBe(b)
    expect(spriteRows('hammer', 'failed', 0).join('')).toContain('x')
    expect(spriteRows('lens', 'done', 3).join('')).not.toContain('a')
    expect(miniRows('hammer', 'running', 0)).toHaveLength(4)
  })

  test('a card is one well-formed svg with title, bar and mark', async () => {
    const svg = cardSvg(320, {
      title: 'M3b <fetch>', role: 'opencode', roleColor: '#4fc3f7', meta: 'deepseek/deepseek-v4-pro',
      left: 'reading', right: '~50% · 2:30', pct: 50, tint: '#4fc3f7', mood: 'running', tool: 'hammer', frame: 1,
    })
    expect(svg.startsWith('<svg')).toBe(true)
    expect(svg.endsWith('</svg>')).toBe(true)
    expect(svg).toContain('M3b &lt;fetch&gt;')
    expect(svg).toContain('width="123" height="4"')
  })
})
