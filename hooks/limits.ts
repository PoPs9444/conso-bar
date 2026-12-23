import type { Limit } from '../types'

// The plan's two windows: what Anthropic says of them, and where they lead

const HOUR = 3_600_000
const DAY = 24 * HOUR

export const KINDS = ['five_hour', 'seven_day'] as const
export type Kind = (typeof KINDS)[number]

// Each window's length, and the least of it to go by before a forecast
const WINDOWS: Record<Kind, { length: number; hindsight: number }> = {
  five_hour: { length: 5 * HOUR, hindsight: HOUR / 2 },
  seven_day: { length: 7 * DAY, hindsight: DAY },
}
const windowOf = (l: Limit) => (l.kind in WINDOWS ? WINDOWS[l.kind as Kind] : undefined)

const sinceStart = (l: Limit, now: number) => {
  const w = windowOf(l)
  const reset = l.resetsAt === undefined ? NaN : Date.parse(l.resetsAt)
  return w && Number.isFinite(reset) ? { w, gone: Math.min(w.length, Math.max(0, now - (reset - w.length))) } : undefined
}

// How much of the window has gone by, in percent
export const elapsed = (l: Limit, now: number) => {
  const at = sinceStart(l, now)
  return at && (at.gone / at.w.length) * 100
}

export type Forecast =
  // too early to tell: ms until it can be
  | { kind: 'early'; ms: number }
  // what will be used when the window resets, in percent
  | { kind: 'reset'; percent: number }
  // used up before the reset: ms from now
  | { kind: 'out'; ms: number }
  | { kind: 'reached' }

// From the average since the window began, nights and breaks included: steady,
// and it moves with every passing minute
export const forecast = (l: Limit, now: number): Forecast | undefined => {
  if (l.percentUsed >= 100) return { kind: 'reached' }
  const at = sinceStart(l, now)
  if (!at || l.percentUsed <= 0) return undefined
  if (at.gone < at.w.hindsight) return { kind: 'early', ms: at.w.hindsight - at.gone }
  const percent = (l.percentUsed / at.gone) * at.w.length
  return percent < 100 ? { kind: 'reset', percent } : { kind: 'out', ms: ((100 - l.percentUsed) / l.percentUsed) * at.gone }
}

// A window past its reset goes back to 0%, even without a new reading
export const fresh = (limits: readonly Limit[], now: number): Limit[] =>
  limits.map(l => (l.resetsAt && Date.parse(l.resetsAt) <= now ? { kind: l.kind, percentUsed: 0 } : l))

// What Anthropic answers to /usage's own request
export const parseUsage = (text: string): Limit[] => {
  let data: unknown
  try {
    data = JSON.parse(text)
  } catch {
    return []
  }
  if (!data || typeof data !== 'object') return []
  return KINDS.flatMap(kind => {
    const w = (data as Record<string, unknown>)[kind]
    if (!w || typeof w !== 'object') return []
    const { utilization: u, resets_at: r } = w as { utilization?: unknown; resets_at?: unknown }
    if (typeof u !== 'number' || !Number.isFinite(u)) return []
    // Microseconds (.583615) cut to milliseconds, which every engine reads
    const at = typeof r === 'string' ? Date.parse(r.replace(/(\.\d{3})\d+/, '$1')) : NaN
    const limit: Limit = { kind, percentUsed: Math.min(100, Math.max(0, Math.round(u * 10) / 10)) }
    return [Number.isFinite(at) ? { ...limit, resetsAt: new Date(at).toISOString() } : limit]
  })
}
