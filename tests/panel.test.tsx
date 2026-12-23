import { expect, test } from 'claude-code/testing'

import { heat } from '../hooks/color'
import { VERSION } from '../hooks/register'

import { NOW, USAGE, clock, has, hold, look, nodesOf, onMac, pane, press, start } from './kit'
import type { Node } from './kit'

// States laid over the engine's own, for the drawing alone
const held: { now: Record<string, unknown> } = { now: {} }

test('the panel, line by line', async ($, on) => {
  onMac(on)
  await start($, on)
  await clock.advance(500)
  const { lines } = await look($)
  expect(lines).toEqual([
    'System',
    '[CPU 25%, 16 cores] [GPU 26%, M4 Max] [RAM 79%, 50.8 / 64 GB]',
    'CPU GPU RAM',
    '16 cores M4 Max 50.8 / 64 GB',
    'Apps ‹CPU› ‹RAM›',
    '[●] Claude 7% 3.5 GB',
    '[●] Google Chrome 3% 5 GB',
    '[●] macOS 1% 1.3 GB',
    '[●] Other 14% 41 GB',
    'Limits Session $1.23',
    // 42% in 2h out of 5h, 61% in 3d out of 7d: both run out before their reset
    '5-hour Weekly',
    '42% 2h 59m 61% 3d 23h',
    '[5-hour: 42%] [Weekly: 61%]',
    'Runs out in 2h 45m Runs out in 1d 22h',
    'Context ‹Compact›',
    '10.7% 107k / 1M tokens',
    '[Context: 10.7%]',
    'History 7 days $0.00',
    '$0.00 [2026-10-26: $0.00, 2026-10-27: $0.00, 2026-10-28: $0.00, 2026-10-29: $0.00, 2026-10-30: $0.00, 2026-10-31: $0.00, 2026-11-01: $0.00]',
    'Today',
    'Agents',
    'No agents in this session yet',
    `[●] v${VERSION} ‹Check› ‹Customize›`,
  ])
})

// The engine refuses a whole panel for one wrong prop, after the hook answered:
// nothing in the hook can catch it, and the pane stays empty
const STATES: Record<string, Record<string, unknown>> = {
  plain: {},
  customizing: { isCustomizing: true, hidden: ['history', 'system'] },
  offer: { update: { status: 'idle', latest: '99.0.0' } },
  installing: { update: { status: 'running', latest: '99.0.0' } },
  installed: { update: { status: 'done', latest: '99.0.0' } },
  failed: { update: { status: 'error', message: 'no network' } },
  crowd: { agentRows: 30 },
  sorted: { appSort: 'gpu' },
}
for (const [name, state] of Object.entries(STATES)) {
  test(`every surface takes the panel: ${name}`, async ($, on) => {
    onMac(on, { sensors: () => 'PMU tdie1=61' })
    on('state.get', (_: unknown, e: { key: string }, next: (e: unknown) => unknown) => (e.key in held.now ? { value: { value: held.now[e.key], version: 1 } } : next(e)))
    await start($, on)
    await clock.advance(3200)
    const agent = (i: number, o: object) => ({ id: `a${i}`, isLinked: true, usd: i, description: `Task ${i}`, type: 'Explore', model: 'claude-opus-5-6', effort: 'high', startedAt: NOW - 1000, steps: 1, outputTokens: 10, ...o })
    const runs = Array.from({ length: name === 'crowd' ? 40 : 4 }, (_, i) => agent(i, i < 2 ? { status: 'running', isStopping: i === 1, lastTool: 'Bash' } : { status: ['done', 'failed', 'aborted'][i % 3], endedAt: NOW }))
    held.now = { agentRuns: runs, agentView: runs, history: Array.from({ length: 7 }, (_, i) => ({ date: `2026-10-2${i}`, usd: i })), ...state }
    for (const surface of ['desktop', 'vscode', 'mobile', 'terminal']) {
      for (const props of [{}, { bodyColumns: 24 }, { bodyColumns: 72 }, { bodyColumns: 150, placement: 'full' }, { placement: 'widget' }]) {
        const { text, nodes } = await look($, props, surface)
        expect(text).toContain(name === 'customizing' ? 'Weekly' : 'Context')
        for (const s of nodes.filter(n => n.type === 'Svg')) {
          // The desktop app shows no drawing without alt text, and one without a
          // height throws the scroll back to the top while it loads
          expect(String(s.props?.alt).length > 0).toBe(true)
          expect(Number(s.props?.height) > 0).toBe(true)
        }
      }
    }
    held.now = {}
  })
}

test('a wide panel stands in columns, the whole window keeps a margin, the small seat a line per figure', async ($, on) => {
  await start($, on)
  const columns = async (props: Record<string, unknown>) => (await look($, props)).nodes.filter(n => n.type === 'Box' && /^column-/.test(String(n.props?.key))).length
  expect(await columns({ bodyColumns: 31 })).toBe(0)
  expect(await columns({ bodyColumns: 70 })).toBe(2)
  expect(await columns({ bodyColumns: 140, placement: 'full' })).toBe(3)
  const { lines } = await look($, { placement: 'widget' })
  expect(lines).toEqual(['5-hour [5-hour: 42%] 42%', 'Weekly [Weekly: 61%] 61%', 'Context [Context: 11%] 11%', 'Session $1.23'])
})

test('the forecast says what matters: reached, too early to tell, nothing for an unused window', async ($, on) => {
  const limits = [
    { kind: 'five_hour', percentUsed: 100, resetsAt: '2026-11-01T00:42:00Z' },
    { kind: 'seven_day', percentUsed: 2, resetsAt: '2026-11-07T20:00:00Z' },
  ]
  await start($, on, { usage: { ...USAGE, rateLimits: limits } })
  const { lines, colorOf, svgs } = await look($)
  expect(lines).toContain('Limit reached Forecast in 20h')
  expect(colorOf('Limit reached')).toBe(heat(100))
  // The mark of the time gone by comes with the forecast
  const marks = svgs.filter(s => /^(5-hour|Weekly)/.test(s.alt)).map(s => s.source.includes('mask id="c"'))
  expect(marks).toEqual([true, false])
})

test('one limit alone takes the whole width', async ($, on) => {
  await start($, on, { usage: { ...USAGE, rateLimits: [{ kind: 'seven_day', percentUsed: 0, resetsAt: '2026-11-05T00:00:00Z' }] } })
  expect((await look($)).lines.slice(0, 5)).toEqual(['Limits Session $1.23', 'Weekly', '0% 4d 0h', '[Weekly: 0%]', 'Context ‹Compact›'])
})

test('without a plan, what the session cost', async ($, on) => {
  await start($, on, { usage: { ...USAGE, rateLimits: [] } })
  expect((await look($)).lines.slice(0, 2)).toEqual(['Session $1.23', 'Context ‹Compact›'])
})

test('percentages go from green to red', async ($, on) => {
  await start($, on)
  const { colorOf } = await look($)
  expect(colorOf('42%')).toBe(heat(42))
  expect(colorOf('10.7%')).toBe(heat(10.7))
})

test('Compact runs /compact in the conversation, once however fast it is pressed', async ($, on) => {
  let ran = 0
  on('command.run', (_: unknown, e: { command: string }) => {
    if (e.command === 'compact') ran++
    return { text: '' }
  })
  on('ui.toast', () => ({ value: {} }))
  await start($, on)
  const ui = await $.ui.mount(pane())
  await ui.press({ key: 'compact' })
  await ui.press({ key: 'compact' })
  await ui.unmount()
  // Started on a timer, so the press itself returns at once
  await clock.advance(0)
  expect(ran).toBe(1)
  expect(await has($, 'compact')).toBe('Compact')
})

test('a compaction frees the button and shows the new context size', async ($, on) => {
  const summary = [{ role: 'user', text: 'Summary', toolUses: [] }]
  on('session.compact', () => ({ messages: summary, tokensBefore: 807_000, tokensAfter: 42_000 }))
  await start($, on)
  await ($ as any).session.compact({ trigger: 'manual', messages: summary })
  expect((await look($)).lines).toContain('4.2% 42k / 1M tokens')
  expect(await has($, 'compact')).toBe('Compact')
})

test('a redraw with nothing new hands the app the same panel, its buttons with the same numbers', async ($, on) => {
  await start($, on)
  const ui = await $.ui.mount(pane())
  // All but Customize itself, whose word changed in between
  const seen = async () => nodesOf((await ui.drawn()) as Node).filter(n => (n.type === 'Button' && n.props?.key !== 'customize') || n.type === 'Svg').map(n => JSON.stringify(n))
  const before = await seen()
  // Drawn twice again, the second time as at first
  await ui.press({ key: 'customize' })
  await ui.press({ key: 'customize' })
  expect(await seen()).toEqual(before)
  await ui.unmount()
})

test('a panel that cannot be drawn says why, and never stays blank', async ($, on) => {
  on('state.get', (_: unknown, e: { key: string }, next: (e: unknown) => unknown) => (e.key === 'update' ? { value: { value: null, version: 1 } } : next(e)))
  await start($, on)
  const { text } = await look($)
  expect(text.startsWith('Conso could not draw this panel: ')).toBe(true)
})

test('a card that cannot be drawn is left out, and the rest still shows', async ($, on) => {
  hold(on, 'history', [{ date: null, usd: 'x' }])
  await start($, on)
  const { text } = await look($)
  expect(text).toContain('Context')
  expect(text).toContain('Agents')
})

// ---- Across conversations

test('the last known limits show before the first reply', async ($, on) => {
  await start($, on, {
    usage: { ...USAGE, rateLimits: [] },
    store: { lastLimits: { at: NOW - 3_600_000, limits: [{ kind: 'seven_day', percentUsed: 9, resetsAt: '2026-11-05T00:00:00Z' }] } },
  })
  expect((await look($)).lines.slice(0, 5)).toEqual(['Limits Session $1.23', 'Weekly', '9% 4d 0h', '[Weekly: 9%]', '21% at reset'])
})

test('what the days cost adds up across conversations, the week next to its biggest day', async ($, on) => {
  let usd = 0
  const memory = await start($, on, { usage: () => ({ ...USAGE, cost: { usd } }), store: { costDays: { '2026-10-31': 0.5, '2026-10-30': 10 }, costSeen: { other: 3 } } })
  usd = 1.23
  await ($ as any).session.measure({ ...USAGE, cost: { usd }, changed: ['cost'] })
  const { lines, svgs } = await look($)
  expect(lines).toContain('History 7 days $11.73')
  expect(lines.find(l => l.startsWith('$1.23 ['))).toBeDefined()
  // The heaviest day is red, a light one green
  const fills = [...svgs.find(s => s.alt.startsWith('2026-10-26'))!.source.matchAll(/<rect [^>]*fill="(#[0-9a-f]{6})"/g)].map(m => m[1])
  expect(fills.length).toBe(7)
  expect(fills[4]).toBe(heat(100))
  expect(fills[5]).toBe(heat(5))
  expect(memory.values.get('costs')).toEqual({ days: { '2026-10-30': 10, '2026-10-31': 0.5, '2026-11-01': 1.23 }, seen: { other: 3, 'session-test': 1.23 } })
})

test('a conversation continued under a new id is not counted twice', async ($, on) => {
  let usd = 53_379
  await start($, on, { usage: () => ({ ...USAGE, cost: { usd } }), id: () => 'copy', store: { costs: { days: { '2026-10-31': 567 }, seen: { original: 53_379 } } } })
  expect((await look($)).lines).toContain('History 7 days $567')
  usd = 53_380.5
  await ($ as any).session.measure({ ...USAGE, cost: { usd }, changed: ['cost'] })
  const { lines } = await look($)
  expect(lines).toContain('History 7 days $569')
  expect(lines.find(l => l.startsWith('$1.50 ['))).toBeDefined()
})

test('two conversations counting at once keep both spendings', async ($, on) => {
  const memory = await start($, on, { usage: { ...USAGE, cost: { usd: 0 } } })
  // Claude Code before 2.1.333: the last one to write wins
  if (!memory.hasVersions) return
  // The other one writes just before: this write finds the value moved, and counts again
  memory.meanwhile.set('costs', () => ({ days: { '2026-11-01': 5 }, seen: { other: 5 } }))
  await ($ as any).session.measure({ ...USAGE, cost: { usd: 2 }, changed: ['cost'] })
  expect(memory.values.get('costs')).toEqual({ days: { '2026-11-01': 7 }, seen: { other: 5, 'session-test': 2 } })
})

test('a spending that could not be written is counted with the next', async ($, on) => {
  const memory = await start($, on, { usage: { ...USAGE, cost: { usd: 1 } } })
  memory.meanwhile.set('costs', () => {
    throw new Error('disk full')
  })
  await ($ as any).session.measure({ ...USAGE, cost: { usd: 3 }, changed: ['cost'] })
  expect(memory.values.get('costs')).toBe(undefined)
  await ($ as any).session.measure({ ...USAGE, cost: { usd: 4 }, changed: ['cost'] })
  expect(memory.values.get('costs')).toEqual({ days: { '2026-11-01': 3 }, seen: { 'session-test': 4 } })
})

test('an engine that keeps no versions counts too', async ($, on) => {
  const memory = await start($, on, { usage: { ...USAGE, cost: { usd: 0 } }, isOld: true })
  await ($ as any).session.measure({ ...USAGE, cost: { usd: 2 }, changed: ['cost'] })
  await ($ as any).session.measure({ ...USAGE, cost: { usd: 3 }, changed: ['cost'] })
  expect(memory.values.get('costs')).toEqual({ days: { '2026-11-01': 3 }, seen: { 'session-test': 3 } })
})

test('the limits move without a message: one request every 5 minutes, never undone by an older reading', async ($, on) => {
  let asks = 0
  let weekly = 62
  on('session.authorize', () => ({ value: { handle: 'h', kind: 'bearer' } }))
  on('http.fetch', (_: unknown, e: { url: string; init?: { auth?: string } }) => {
    if (!e.url.endsWith('/api/oauth/usage')) return { value: { ok: false, status: 404, headers: {}, text: '' } }
    expect(e.init?.auth).toBe('h')
    asks++
    const body = { five_hour: { utilization: 44, resets_at: '2026-11-01T03:00:00Z' }, seven_day: { utilization: weekly, resets_at: '2026-11-05T00:00:00Z' } }
    return { value: { ok: true, status: 200, headers: {}, text: JSON.stringify(body) } }
  })
  await start($, on)
  await clock.advance(2000)
  expect(asks).toBe(1)
  const shown = async () => /\[Weekly: (\d+)%\]/.exec((await look($)).text)?.[1]
  expect(await shown()).toBe('62')
  // The context moving brings the engine's older windows again: they stay out
  await ($ as any).session.measure({ ...USAGE, context: { ...USAGE.context, tokens: 120_000 }, changed: ['context'] })
  expect(await shown()).toBe('62')
  // Not again before 5 minutes, then the new figure
  weekly = 64
  await clock.advance(4 * 60_000)
  expect(asks).toBe(1)
  await clock.advance(2 * 60_000)
  expect(asks).toBe(2)
  expect(await shown()).toBe('64')
  // A reply's own headers that moved are the newest reading
  await ($ as any).session.measure({ ...USAGE, rateLimits: [{ kind: 'seven_day', percentUsed: 65, resetsAt: '2026-11-05T00:00:00Z' }], changed: ['rateLimits'] })
  expect(await shown()).toBe('65')
})

test('a conversation that starts asks for the usage sooner, but never twice in a minute', async ($, on) => {
  let asks = 0
  on('session.authorize', () => ({ value: { handle: 'h', kind: 'bearer' } }))
  on('http.fetch', (_: unknown, e: { url: string }) => {
    if (e.url.endsWith('/api/oauth/usage')) asks++
    return { value: { ok: true, status: 200, headers: {}, text: JSON.stringify({ seven_day: { utilization: 3, resets_at: null } }) } }
  })
  // Another conversation asked 30 seconds ago, then this one starts
  await start($, on, { store: { usageAsk: { next: NOW + 270_000, wait: 300_000 } } })
  await clock.advance(2000)
  expect(asks).toBe(0)
  await clock.advance(58_000)
  await $.command.run({ command: 'conso' })
  await clock.advance(10)
  expect(asks).toBe(1)
})

test('a refusal makes the next request for the usage wait longer, a dropped connection does not', async ($, on) => {
  let asks = 0
  let answer: object = { value: { ok: false, status: 429, headers: {}, text: '' } }
  on('session.authorize', () => ({ value: { handle: 'h', kind: 'bearer' } }))
  on('http.fetch', (_: unknown, e: { url: string }) => {
    if (!e.url.endsWith('/api/oauth/usage')) return { value: { ok: false, status: 404, headers: {}, text: '' } }
    asks++
    return answer
  })
  await start($, on)
  await clock.advance(2000)
  await clock.advance(8 * 60_000)
  expect(asks).toBe(1)
  answer = { deny: 'getaddrinfo ENOTFOUND api.anthropic.com' }
  await clock.advance(4 * 60_000)
  expect(asks).toBe(2)
  await clock.advance(6 * 60_000)
  expect(asks).toBe(3)
})

test('no request for the plan usage without a subscription sign-in', async ($, on) => {
  let asks = 0
  on('session.authorize', () => ({ value: { handle: 'k', kind: 'api-key' } }))
  on('http.fetch', (_: unknown, e: { url: string }) => {
    if (e.url.endsWith('/api/oauth/usage')) asks++
    return { value: { ok: false, status: 404, headers: {}, text: '' } }
  })
  await start($, on)
  await clock.advance(10 * 60_000)
  expect(asks).toBe(0)
})

test('the times left move on their own, the System card hidden or not', async ($, on) => {
  await start($, on, { store: { hiddenCards: ['system'] } })
  const ui = await $.ui.mount(pane())
  expect((await ui.findAll({ type: 'Text', text: /^3h 00m$/ })).length).toBe(1)
  await clock.advance(60_000)
  expect((await ui.findAll({ type: 'Text', text: /^2h 59m$/ })).length).toBe(1)
  await ui.unmount()
})

// ---- The layout the person chose

test('Customize lists the cards: arrows move one, Hide takes it off, in every conversation', async ($, on) => {
  await start($, on)
  await press($, 'customize')
  let { lines } = await look($)
  expect(lines.slice(0, 6)).toEqual(['Customize ‹Done›', 'System ‹↓› ‹Hide›', 'Limits ‹↑› ‹↓› ‹Hide›', 'Context ‹↑› ‹↓› ‹Hide›', 'History ‹↑› ‹↓› ‹Hide›', 'Agents ‹↑› ‹Hide›'])
  await press($, 'down-system')
  await press($, 'hide-history')
  lines = (await look($)).lines
  expect(lines.slice(1, 6)).toEqual(['Limits ‹↓› ‹Hide›', 'System ‹↑› ‹↓› ‹Hide›', 'Context ‹↑› ‹↓› ‹Hide›', 'History ‹↑› ‹↓› ‹Show›', 'Agents ‹↑› ‹Hide›'])
  expect(lines.some(l => l.startsWith('History 7 days'))).toBe(false)
  await press($, 'customize')
  // Kept for the next conversation too
  await ($ as any).session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  expect((await look($)).text).not.toContain('History')
  await press($, 'customize')
  await press($, 'show-history')
  await press($, 'customize')
  expect((await look($)).text).toContain('History 7 days')
})

const savedAs = async ($: any, on: any, cardOrder: string[]) => {
  await start($, on, { store: { cardOrder } })
  await press($, 'customize')
  return (await look($)).lines.slice(1, 6).map((l: string) => l.split(' ')[0])
}

test('an order saved before the System card gets it at the top', async ($, on) => {
  expect(await savedAs($, on, ['agents', 'context', 'limits', 'history'])).toEqual(['System', 'Agents', 'Context', 'Limits', 'History'])
})

test('the former default order moves System to the top', async ($, on) => {
  expect(await savedAs($, on, ['limits', 'context', 'system', 'history', 'agents'])).toEqual(['System', 'Limits', 'Context', 'History', 'Agents'])
})

test('an order the person chose keeps System where they put it', async ($, on) => {
  expect(await savedAs($, on, ['context', 'limits', 'system', 'history', 'agents'])).toEqual(['Context', 'Limits', 'System', 'History', 'Agents'])
})

// ---- The terminal

test('the bar above the prompt shows in the terminal only', async ($, on) => {
  await start($, on)
  for (const surface of ['terminal', 'desktop']) {
    const ui = await $.ui.mount({
      plugin: 'conso-bar',
      component: 'AbovePrompt',
      props: { hasSurvey: false, isCollapsed: false, isWorking: false, maxRows: 20, bodyColumns: 80, scroll: { offset: 0, bodyRows: 20 }, view: {} },
      surface,
    } as never)
    expect((await ui.find({ type: 'Text', text: /^Context$/ })) !== undefined).toBe(surface === 'terminal')
    await ui.unmount()
  }
})
