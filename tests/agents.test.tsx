import { expect, test } from 'claude-code/testing'

import { modelName, nextLayout, reconcile, toolName } from '../hooks/agents'
import { TONE, heat } from '../hooks/color'

import { NOW, clock, has, hold, look, onMac, press, start } from './kit'

const run = (o: Record<string, unknown>) => ({ id: 'x', isLinked: true, usd: 0, description: 'Test', type: 'Explore', model: 'claude-opus-5-6', status: 'running', startedAt: NOW - 42_000, steps: 1, outputTokens: 0, ...o })
const crowd = (n: number) => Array.from({ length: n }, (_, i) => run({ id: `a${i}`, description: `Task ${i}`, status: i === 0 ? 'running' : 'done', endedAt: i === 0 ? undefined : NOW }))

test('names: models by family and version, MCP tools without their server', () => {
  expect(['claude-opus-5-6', 'claude-haiku-4-5-20251001', 'claude-fable-5', 'opus', undefined].map(modelName)).toEqual(['Opus 5.6', 'Haiku 4.5', 'Fable 5', 'opus', ''])
  expect(['Bash', 'mcp__issue_tracker__list_issues', 'mcp__x'].map(toolName)).toEqual(['Bash', 'list issues', 'x'])
})

test('a running agent: who, how hard, on what, for how much', async ($, on) => {
  hold(on, 'agentRuns', [run({ usd: 7.734, effort: 'high', steps: 84, outputTokens: 38_200, lastTool: 'mcp__issue_tracker__list_issues' })])
  await start($, on)
  const { lines, colorOf, svgs } = await look($)
  const i = lines.indexOf('[Running] Test [42s]')
  expect(lines.slice(i, i + 3)).toEqual(['[Running] Test [42s]', 'Opus 5.6 · High effort ‹Stop›', 'list issues · 84 steps · 38k tokens $7.73'])
  expect(colorOf('Opus 5.6')).toBe(TONE.any.violet)
  expect(colorOf('High')).toBe(heat(50))
  // The time is drawn with all its digits, the one of the moment animated
  expect(svgs.find(s => s.alt === '42s')?.source).toContain('<animate attributeName="display"')
})

test('a finished one in two lines; what went wrong is said', async ($, on) => {
  hold(on, 'agentRuns', [run({ id: 'a', description: 'Good', status: 'done', endedAt: NOW, usd: 0.002 }), run({ id: 'b', description: 'Bad', status: 'failed', endedAt: NOW, effort: 'max' })])
  await start($, on)
  const { lines } = await look($)
  const i = lines.indexOf('Agents 2 done ‹Clear›')
  expect(lines.slice(i + 1, i + 5)).toEqual(['[Failed] Bad 42s', 'Failed · Opus 5.6 · Max effort', '[Done] Good 42s', 'Opus 5.6 <$0.01'])
})

test('an agent recorded without a name or a model still shows', async ($, on) => {
  hold(on, 'agentRuns', [{ id: 'w', isLinked: true, status: 'running', startedAt: NOW, steps: 2 }, null, run({ id: 'x', status: 'done', endedAt: NOW })])
  await start($, on)
  const { text } = await look($)
  expect(text).toContain('[Running] Agent [0s]')
  expect(text).toContain('[Done] Test 42s')
})

test('ten rows at first, running ones on top; Show more brings the rest, Show less folds them back', async ($, on) => {
  hold(on, 'agentRuns', crowd(14))
  await start($, on)
  const rows = async () => (await look($)).lines.filter((l: string) => /\] Task /.test(l))
  expect((await rows()).length).toBe(10)
  expect((await rows()).slice(0, 2)).toEqual(['[Running] Task 0 [42s]', '[Done] Task 13 42s'])
  expect((await look($)).lines).toContain('and 4 more ‹Show more›')
  await press($, 'agents-more')
  expect((await rows()).length).toBe(14)
  expect(await has($, 'agents-more')).toBe(undefined)
  await press($, 'agents-less')
  expect((await rows()).length).toBe(10)
})

test('Clear takes the finished ones off and folds the list back', async ($, on) => {
  const runs = hold(on, 'agentRuns', crowd(14))
  await start($, on)
  await press($, 'agents-more')
  await press($, 'clear')
  expect((runs.value as { id: string }[]).map(a => a.id)).toEqual(['a0'])
  expect(await has($, 'clear')).toBe(undefined)
  expect(await has($, 'agents-less')).toBe(undefined)
})

test("Stop blocks the agent's tools", async ($, on) => {
  let ran = 0
  hold(on, 'agentRuns', [run({})])
  on('tool.call', () => {
    ran += 1
    return { result: {} }
  })
  await start($, on)
  await press($, 'stop-x')
  const r = (await $.tool.call({ tool: 'Bash', command: 'ls', agentId: 'x' } as never)) as { deny?: string }
  expect(typeof r.deny).toBe('string')
  expect(ran).toBe(0)
  const { lines } = await look($)
  expect(lines).toContain('Stopping… · Opus 5.6')
})

test("an agent's details wait for the 5-second beat; Stop shows at once", async ($, on) => {
  hold(on, 'agentRuns', [run({})])
  on('tool.call', () => ({ result: {} }))
  await start($, on)
  await $.tool.call({ tool: 'Bash', command: 'ls', agentId: 'x' } as never)
  const activity = async () => (await look($)).lines.find((l: string) => l.includes('1 step'))
  expect(await activity()).toBe('Bash · 1 step')
  // A new tool alone does not draw the panel again until the next beat
  await $.tool.call({ tool: 'Read', file_path: '/x', agentId: 'x' } as never)
  expect(await activity()).toBe('Bash · 1 step')
  await clock.advance(5000)
  expect(await activity()).toBe('Read · 1 step')
  await press($, 'stop-x')
  expect((await look($)).text).toContain('Stopping…')
})

test("the engine's own count of an agent's cost replaces the estimate, and says when it ended", async ($, on) => {
  hold(on, 'agentRuns', [run({ usd: 0.5, outputTokens: 100 }), run({ id: 'y', description: 'Gone' })])
  on('agent.list', () => ({
    value: [
      { id: 'x', status: 'running', model: 'claude-opus-5-6', cost: { usd: 0.81 }, usage: [{ output_tokens: 900 }, { output_tokens: 1200 }] },
      { id: 'y', status: 'killed', cost: { usd: 0.1 } },
    ],
  }))
  await start($, on)
  await clock.advance(5000)
  const { text } = await look($)
  expect(text).toContain('1 step · 2k tokens $0.81')
  expect(text).toContain('[Stopped] Gone')
})

test('an engine that gives no cost leaves the estimate', () => {
  const runs = [run({ usd: 0.5, outputTokens: 100 })] as never[]
  expect(reconcile(runs, [{ id: 'x', status: 'running' }], NOW)).toEqual(runs)
  expect(reconcile(runs, [], NOW)).toEqual(runs)
})

test('a running time is drawn again whenever it takes more room', () => {
  expect([0, 9_000, 59_000, 599_000, 3_599_000, 7_100_000].map(nextLayout)).toEqual([10_000, 1000, 1000, 1000, 1000, 100_000])
})

const steps = (on: any) => {
  on('turn.step', async function* () {
    return { turnId: 't', index: 0, answer: '', toolUses: [], stopReason: 'end_turn', usage: null }
  } as never)
  on('turn.start', (_: unknown, e: { turnId: string }) => ({ turnId: e.turnId }))
  on('turn.complete', () => ({ text: '' }))
}
const step = async ($: any, agentId: string) => {
  for await (const _ of $.turn.step({ turnId: 't', index: 0, model: 'claude-haiku-5-5', messageCount: 1, agentId })) {
    // nothing
  }
}

test('an internal engine task does not show up in Agents', async ($, on) => {
  on('agent.list', () => ({ value: [] }))
  steps(on)
  await start($, on)
  await step($, 'fork-1')
  expect((await look($)).lines).toContain('No agents in this session yet')
})

test("an agent's steps reach the card; one that starts a turn again runs again", async ($, on) => {
  on('agent.list', () => ({ value: [{ id: 'a1', name: 'Scout', description: 'Scout the repo', type: 'Explore' }] }))
  steps(on)
  await start($, on)
  await step($, 'a1')
  const row = async () => (await look($)).lines.find((l: string) => l.includes('Scout the repo'))
  expect(await row()).toBe('[Running] Scout the repo [0s]')
  await ($ as any).turn.complete({ turnId: 't', agentId: 'a1', reason: 'answer', answer: '' })
  expect(await row()).toBe('[Done] Scout the repo 0s')
  await ($ as any).turn.start({ turnId: 't2', agentId: 'a1', text: 'carry on' })
  expect(await row()).toBe('[Running] Scout the repo [0s]')
})

test('in a narrow panel the level stays when the word effort does not fit', async ($, on) => {
  onMac(on)
  hold(on, 'agentRuns', [run({ model: 'claude-fable-5-2', effort: 'xhigh' })])
  await start($, on)
  expect((await look($)).lines).toContain('Fable 5.2 · Extra high ‹Stop›')
  expect((await look($, { bodyColumns: 50 })).lines).toContain('Fable 5.2 · Extra high effort ‹Stop›')
})
