import type { Strings } from './i18n'

// Figures as the panel writes them, in the person's language

export const num = (n: number, digits: number, t: Strings) => n.toFixed(digits).replace('.', t.decimal)

// Limits arrive as whole points: no made-up decimals
export const pct = (p: number) => `${Math.round(p)}%`

// Amounts, in US dollars as Claude Code writes them: cents under $100, whole
// dollars above ($1,803 rather than $1802.55)
export const dollars = (usd: number) =>
  usd >= 100 ? `$${String(Math.round(usd)).replace(/\B(?=(\d{3})+(?!\d))/g, ',')}` : usd > 0 && usd < 0.005 ? '<$0.01' : `$${usd.toFixed(2)}`

// A tenth only where there is one: 50.8, 64, 1.5
const tenth = (n: number, t: Strings) => num(n, Math.round(n * 10) % 10 === 0 ? 0 : 1, t)

// 850, 12k, 1M, 1.5M: never 1000k, never 0k
export const tokens = (n: number, t: Strings) =>
  n < 1000 ? String(Math.round(n)) : n < 999_500 ? `${Math.round(n / 1000)}k` : `${tenth(n / 1_000_000, t)}M`

export const gb = (n: number, t: Strings) => (n >= 100 ? String(Math.round(n)) : tenth(n, t))

const MIN = 60
const HOUR = 3600
const DAY = 86_400

// A time in its two largest units: 3d 4h, 5h 20m, 12m
const largest = (seconds: number, u: Strings['units']) => {
  const s = Math.max(0, Math.floor(seconds))
  if (s >= DAY) return `${Math.floor(s / DAY)}${u.d} ${Math.floor((s % DAY) / HOUR)}${u.h}`
  if (s >= HOUR) return `${Math.floor(s / HOUR)}${u.h} ${String(Math.floor((s % HOUR) / MIN)).padStart(2, '0')}${u.m}`
  return `${Math.floor(s / MIN)}${u.m}`
}

// The time until a window resets
export const left = (resetsAt: string | undefined, now: number, t: Strings) =>
  resetsAt === undefined ? '' : largest((Date.parse(resetsAt) - now) / 1000, t.units)

// A forecast's time, no finer than a forecast can be: whole hours from ten on
export const ahead = (ms: number, t: Strings) => {
  const s = Math.max(0, ms / 1000)
  return s >= 10 * HOUR && s < DAY ? `${Math.round(s / HOUR)}${t.units.h}` : largest(s, t.units)
}

// How long an agent ran: 42s, 9m 05s, 1h 12m
export const duration = (ms: number, t: Strings) => {
  const u = t.units
  const s = Math.max(0, Math.floor(ms / 1000))
  if (s < MIN) return `${s}${u.s}`
  if (s < HOUR) return `${Math.floor(s / MIN)}${u.m} ${String(s % MIN).padStart(2, '0')}${u.s}`
  return largest(s, u)
}
