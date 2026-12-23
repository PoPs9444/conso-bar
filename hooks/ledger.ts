import type { Day } from '../types'

// What each day cost, across every conversation. Claude Code gives a running
// total per conversation; what it grew by goes to the day it grew

// `seen`: each conversation's total when it was last counted
export type Ledger = { days: Record<string, number>; seen: Record<string, number> }

// The last total this process read, and the conversation it was read in
export type Reading = { sid: string; usd: number }

const DAYS_KEPT = 30
const SEEN_KEPT = 100

const pad = (n: number) => String(n).padStart(2, '0')
const keyOf = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
export const dayKey = (at: number) => keyOf(new Date(at))

// The last 7 days, today last, empty days at 0. Counted on the calendar: a day
// is not always 24 hours
export const lastWeek = (days: Record<string, number>, now: number): Day[] => {
  const d = new Date(now)
  return Array.from({ length: 7 }, (_, i) => {
    const date = keyOf(new Date(d.getFullYear(), d.getMonth(), d.getDate() - (6 - i)))
    return { date, usd: days[date] ?? 0 }
  })
}

// Where to count a conversation's spending from. One never counted may still
// come with a total: a copy of a conversation (a fork, a branch, one continued
// elsewhere) keeps the original's total under a new id, already counted there.
// So it starts from the total it came with. Two cases aside: this process read
// it before, and a total lower than the last one read, started again from zero
export const baseOf = (l: Ledger, now: Reading, last?: Reading) =>
  l.seen[now.sid] ?? (last?.sid === now.sid ? last.usd : last && now.usd < last.usd ? 0 : now.usd)

// The ledger with this reading counted in; the same ledger when nothing moved.
// A total that went down (a conversation restored from an older save) starts
// from there, and adds nothing
export const count = (l: Ledger, now: Reading, day: string, last?: Reading): Ledger => {
  const spent = now.usd - baseOf(l, now, last)
  if (l.seen[now.sid] === now.usd || (spent === 0 && l.seen[now.sid] === undefined)) return l
  const { [now.sid]: _, ...others } = l.seen
  return {
    days: spent > 0 ? Object.fromEntries(Object.entries({ ...l.days, [day]: (l.days[day] ?? 0) + spent }).sort().slice(-DAYS_KEPT)) : l.days,
    // Last in line: the ones kept are the latest seen
    seen: Object.fromEntries([...Object.entries(others), [now.sid, now.usd] as const].slice(-SEEN_KEPT)),
  }
}
