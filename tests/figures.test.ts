import { expect, test } from 'claude-code/testing'

import { heat, heatOfDegrees } from '../hooks/color'
import { ahead, dollars, duration, left, tokens } from '../hooks/format'
import { STRINGS } from '../hooks/i18n'
import { count, dayKey, lastWeek } from '../hooks/ledger'
import { elapsed, forecast, fresh, parseUsage } from '../hooks/limits'
import { costOf } from '../hooks/pricing'

const { en, fr } = STRINGS
const NOW = Date.parse('2026-11-01T00:00:00Z')
const HOUR = 3_600_000

// ---- How figures are written

test('token counts: no 1000k, no 0k', () => {
  expect([850, 12_400, 999_700, 1_000_000, 1_500_000].map(n => tokens(n, en))).toEqual(['850', '12k', '1M', '1M', '1.5M'])
  expect(tokens(1_500_000, fr)).toBe('1,5M')
})

test('amounts: cents under $100, whole dollars above, a trace said as one', () => {
  expect([0, 0.0034, 0.214, 7.7, 99.99, 1802.55].map(dollars)).toEqual(['$0.00', '<$0.01', '$0.21', '$7.70', '$99.99', '$1,803'])
})

test('times: two units at most, a forecast no finer than it can be', () => {
  expect(left('2026-11-01T03:12:00Z', NOW, fr)).toBe('3h 12min')
  expect(left('2026-11-04T04:59:00Z', NOW, en)).toBe('3d 4h')
  expect(left(undefined, NOW, en)).toBe('')
  expect(ahead(20.4 * HOUR, en)).toBe('20h')
  expect(ahead(2.75 * HOUR, en)).toBe('2h 45m')
  expect([42_000, 545_000, 4_320_000].map(ms => duration(ms, en))).toEqual(['42s', '9m 05s', '1h 12m'])
})

test('one color scale, from green to red, in each palette', () => {
  for (const mode of ['dark', 'light', 'any'] as const) {
    const [r, g] = [heat(0, mode), heat(100, mode)].map(c => [parseInt(c.slice(1, 3), 16), parseInt(c.slice(3, 5), 16)] as const)
    expect(r![1] > r![0]).toBe(true)
    expect(g![0] > g![1]).toBe(true)
  }
  expect(heat(-5)).toBe(heat(0))
  expect(heat(140)).toBe(heat(100))
  expect(heat(NaN)).toBe(heat(0))
  expect(heatOfDegrees(100)).toBe(heat(100))
})

// ---- Limits

test('a forecast from the average since the window began', () => {
  // 42% in 2 hours out of 5: 105% at the reset, so used up before it
  const out = forecast({ kind: 'five_hour', percentUsed: 42, resetsAt: '2026-11-01T03:00:00Z' }, NOW)
  expect(out?.kind).toBe('out')
  expect(ahead((out as { ms: number }).ms, en)).toBe('2h 45m')
  // 20% in 3 days out of 7: 47% at the reset
  const reset = forecast({ kind: 'seven_day', percentUsed: 20, resetsAt: '2026-11-05T00:00:00Z' }, NOW) as { kind: string; percent: number }
  expect([reset.kind, Math.round(reset.percent)]).toEqual(['reset', 47])
})

test('no forecast before there is enough to tell, nor on an unused window; a full one is reached', () => {
  const l = (percentUsed: number, resetsAt: string) => ({ kind: 'five_hour', percentUsed, resetsAt })
  // 10 minutes in: 20 more to wait
  expect(forecast(l(4, '2026-11-01T04:50:00Z'), NOW)).toEqual({ kind: 'early', ms: 20 * 60_000 })
  expect(forecast(l(0, '2026-11-01T03:00:00Z'), NOW)).toBe(undefined)
  expect(forecast(l(100, '2026-11-01T03:00:00Z'), NOW)).toEqual({ kind: 'reached' })
  expect(forecast({ kind: 'spend_limit', percentUsed: 50 }, NOW)).toBe(undefined)
  expect(elapsed(l(4, '2026-11-01T03:00:00Z'), NOW)).toBe(40)
})

test('a window past its reset is back at 0%', () => {
  expect(fresh([{ kind: 'five_hour', percentUsed: 80, resetsAt: '2026-10-31T23:00:00Z' }], NOW)).toEqual([{ kind: 'five_hour', percentUsed: 0 }])
})

test('the plan usage from Anthropic reads to the limits', () => {
  const answer = { five_hour: { utilization: 12.34, resets_at: '2026-11-01T05:00:00.583615+00:00' }, seven_day: { utilization: 37, resets_at: null }, seven_day_opus: null }
  expect(parseUsage(JSON.stringify(answer))).toEqual([
    { kind: 'five_hour', percentUsed: 12.3, resetsAt: '2026-11-01T05:00:00.583Z' },
    { kind: 'seven_day', percentUsed: 37 },
  ])
  expect(parseUsage('<html>')).toEqual([])
  expect(parseUsage(JSON.stringify({ five_hour: null, seven_day: { utilization: null } }))).toEqual([])
})

// ---- What the days cost

const EMPTY = { days: {}, seen: {} }
const at = (sid: string, usd: number) => ({ sid, usd })

test('a conversation counts for what it grew by', () => {
  // New: read at $0 when it started, then $2, then $5
  let l = count(EMPTY, at('a', 2), 'd1', at('a', 0))
  l = count(l, at('a', 5), 'd2', at('a', 2))
  expect(l).toEqual({ days: { d1: 2, d2: 3 }, seen: { a: 5 } })
  expect(count(l, at('a', 5), 'd2', at('a', 5))).toBe(l)
})

test('a copy of a conversation brings its old total, and none of it counts again', () => {
  // The bug of 0.32: a $53,379 conversation continued under a new id cost $53,379 more
  const l = { days: { d1: 567 }, seen: { old: 53_379 } }
  expect(count(l, at('copy', 53_379), 'd2', at('copy', 53_379))).toBe(l)
  expect(count(l, at('copy', 53_381), 'd2', at('copy', 53_379)).days).toEqual({ d1: 567, d2: 2 })
  // Even when this process never read it before
  expect(count(l, at('copy', 53_381), 'd2').days).toEqual({ d1: 567 })
})

test('in the same window, /clear starts again from zero, /resume from the total it finds', () => {
  const l = { days: { d1: 12 }, seen: { a: 12 } }
  expect(count(l, at('b', 0.4), 'd1', at('a', 12)).days).toEqual({ d1: 12.4 })
  expect(count(l, at('c', 80), 'd1', at('a', 12)).days).toEqual({ d1: 12 })
})

test('a total that went down starts from there and adds nothing', () => {
  const l = count({ days: { d1: 10 }, seen: { a: 10 } }, at('a', 9.5), 'd1', at('a', 9.5))
  expect(l).toEqual({ days: { d1: 10 }, seen: { a: 9.5 } })
})

test('30 days and 100 conversations are kept, the latest seen', () => {
  let l = { days: Object.fromEntries(Array.from({ length: 30 }, (_, i) => [`2026-10-${String(i + 1).padStart(2, '0')}`, 1])), seen: Object.fromEntries(Array.from({ length: 100 }, (_, i) => [`s${i}`, 1])) }
  l = count(l, at('s0', 2), '2026-11-01', at('s0', 1)) as typeof l
  l = count(l, at('new', 1), '2026-11-01', at('new', 0)) as typeof l
  expect(Object.keys(l.days).length).toBe(30)
  expect(l.days['2026-11-01']).toBe(2)
  expect(Object.keys(l.seen).slice(-2)).toEqual(['s0', 'new'])
  expect('s1' in l.seen).toBe(false)
})

test('the last week has seven days of the calendar, clock changes included', () => {
  // Every hour of a year: no day twice, none missing, wherever the clocks change
  for (let h = 0; h < 366 * 24; h += 7) {
    const now = NOW + h * HOUR
    const week = lastWeek({}, now).map(d => d.date)
    expect(new Set(week).size).toBe(7)
    expect(week[6]).toBe(dayKey(now))
  }
})

// ---- Prices, where the engine does not give an agent's cost

test('each version of a model has its own price', () => {
  const u = { input_tokens: 1_000_000, output_tokens: 0, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 }
  const input = (m: string) => costOf(m, u)
  expect([input('claude-fable-5-2'), input('claude-fable-5-1'), input('claude-opus-5-6'), input('claude-opus-4-8'), input('claude-sonnet-5-6'), input('claude-sonnet-4-6'), input('claude-haiku-4-5')]).toEqual([8, 10, 4, 5, 2, 3, 1])
  const read = { ...u, input_tokens: 0, cache_read_input_tokens: 1_000_000 }
  expect([costOf('claude-sonnet-5-5', read), costOf('claude-sonnet-5', read), costOf('claude-opus-5-5', read)]).toEqual([0.1, 0.2, 0.2])
  // Haiku 5.5 past 100,000 tokens of prompt
  expect(Math.round(input('claude-haiku-5-5') * 100) / 100).toBe(0.5)
  expect(costOf('claude-haiku-5-5', { ...u, input_tokens: 50_000 })).toBe(0.005)
  expect(input('some-other-model')).toBe(0)
})
