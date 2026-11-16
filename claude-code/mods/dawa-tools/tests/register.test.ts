// Copyright 2026 Anthropic PBC
// SPDX-License-Identifier: Apache-2.0

import { expect, mock, test } from 'claude-code/testing'

const TOOL = 'mcp__dawa-tools__harness_model'

test('harness_model refuses a harness that is not configured', async $ => {
  const { result } = await $.tool.call({
    tool: TOOL,
    action: 'set',
    harness: 'nope',
    model: 'x',
  })

  expect(String(result)).toContain('Unknown harness')
})

test('turn.step sends the picked effort and leaves the model to /model', async ($, on) => {
  mock.store(on, {
    selection: { model: 'claude-opus-5-5', effort: 'max' },
  })

  let sent: { model: string; effort?: unknown } | undefined
  on('turn.step', async function* (_$, e) {
    sent = e

    return { turnId: e.turnId, index: e.index, answer: '', toolUses: [] }
  })

  for await (const _ of $.turn.step({
    turnId: 't1',
    index: 0,
    model: 'claude-sonnet-5-5',
    effort: 'medium',
    messageCount: 1,
  })) {
    void _
  }

  expect(sent?.model).toBe('claude-sonnet-5-5')
  expect(sent?.effort).toBe('max')
})

test('a model or effort changed outside the panel drops the old pick', async ($, on) => {
  mock.store(on, {
    selection: { model: 'claude-sonnet-5-5', effort: 'medium' },
    incomingEffort: 'medium',
  })

  let sent: { model: string; effort?: unknown } | undefined
  on('turn.step', async function* (_$, e) {
    sent = e

    return { turnId: e.turnId, index: e.index, answer: '', toolUses: [] }
  })

  for await (const _ of $.turn.step({
    turnId: 't1',
    index: 0,
    model: 'claude-opus-5-5',
    effort: 'high',
    messageCount: 1,
  })) {
    void _
  }

  expect(sent?.model).toBe('claude-opus-5-5')
  expect(sent?.effort).toBe('high')
})

test('AbovePrompt draws the divider, the model row and the button', async ($, on) => {
  on('ui.render', async ($, e) => {
    const { Text } = $.ui.resolve(e)

    return Text({ children: 'below' })
  })
  const ui = await $.ui.mount({
    plugin: 'dawa-tools',
    surface: 'terminal',
    component: 'AbovePrompt',
    props: { hasSurvey: false, isWorking: false, maxRows: 10, bodyColumns: 100 },
    viewport: { columns: 100, rows: 30 },
  } as never)

  expect((await ui.findAll({ type: 'Button' })).length).toBeGreaterThan(0)
})

test('AbovePrompt draws the panel once opened', async ($, on) => {
  mock.env(on, { OS: 'Linux' })
  mock.store(on, {})
  on('fs.read', async () => ({
    value: JSON.stringify({
      harnesses: [
        {
          id: 'opencode',
          name: 'opencode',
          models: { command: ['opencode', 'models'], format: 'lines' },
        },
      ],
    }),
  }) as never)
  on('process.run', async (_$, e) => {
    const argv = e.argv.join(' ')
    const stdout = argv.includes('plugin list')
      ? JSON.stringify([
          { id: 'blast-radius@x', enabled: true },
          { id: 'data@y', enabled: false },
        ])
      : argv.includes('doctor')
        ? JSON.stringify({ providers: [{ models: ['deepseek-flash'] }] })
        : 'deepseek/one\ndeepseek/two\n'

    return { value: { exitCode: 0, stdout, stderr: '' } } as never
  })
  on('ui.render', async ($, e) => {
    const { Text } = $.ui.resolve(e)

    return Text({ children: 'below' })
  })
  await $.command.run({ command: 'dawa-tools' })
  await new Promise(resolve => setTimeout(resolve, 50))

  const ui = await $.ui.mount({
    plugin: 'dawa-tools',
    surface: 'terminal',
    component: 'AbovePrompt',
    props: { hasSurvey: false, isWorking: false, maxRows: 10, bodyColumns: 100 },
    viewport: { columns: 100, rows: 30 },
  } as never)

  expect((await ui.findAll({ type: 'Button' })).length).toBeGreaterThan(4)
  expect((await ui.findAll({ key: 'toggle:blast-radius@x' })).length).toBe(1)
  expect((await ui.findAll({ text: 'deepseek/one' })).length).toBeGreaterThan(0)
})
