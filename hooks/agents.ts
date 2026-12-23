import type { AgentRun, Mode } from '../types'

import { TONE, heat } from './color'
import type { Strings } from './i18n'

// The session's agents as the panel tells them: names, levels, order

// claude-opus-5-6 → Opus 5.6; an alias or an unknown name stays as it is
export const modelName = (id: string | undefined) => {
  if (!id) return ''
  const m = /claude-(opus|sonnet|haiku|fable|mythos)-(\d+)(?:-(\d+))?/i.exec(id)
  if (!m || !m[1] || !m[2]) return id.replace(/^claude-/, '')
  const family = m[1][0]!.toUpperCase() + m[1].slice(1).toLowerCase()
  return `${family} ${m[2]}${m[3] && m[3].length <= 2 ? `.${m[3]}` : ''}`
}

// Each family its color; Fable in red, the one that costs the most
export const modelColor = (model: string, mode: Mode) =>
  /fable|mythos/i.test(model)
    ? TONE[mode].red
    : /opus/i.test(model)
      ? TONE[mode].violet
      : /sonnet/i.test(model)
        ? TONE[mode].blue
        : /haiku/i.test(model)
          ? TONE[mode].teal
          : undefined

// mcp__issue_tracker__list_issues → list issues: the server's name
// would fill the line. A built-in tool keeps its name
export const toolName = (tool: string) => (tool.startsWith('mcp__') ? (tool.split('__').pop() || tool).replace(/_/g, ' ') : tool)

const LEVEL: Record<string, number> = { low: 1, medium: 2, high: 3, xhigh: 4, max: 5 }

// The effort in two parts: the level, in a color from green to red, and the
// word "effort", in the language's order. A thinking budget or a level Conso
// does not know comes in one part
export const effortParts = (e: string | number | undefined, t: Strings, mode: Mode) => {
  if (e === undefined) return undefined
  if (typeof e === 'number') return { level: `${t.thinking} ${Math.round(e / 1000)}k`, color: heat((Math.min(5, Math.max(1, Math.ceil(e / 8000))) - 1) * 25, mode) }
  const rank = LEVEL[e]
  if (rank === undefined) return { level: e, color: undefined }
  return { level: t.effort[e as 'low' | 'medium' | 'high' | 'xhigh' | 'max'], word: t.effort.word, color: heat((rank - 1) * 25, mode) }
}

// When a running time next changes its width, in ms: at 10 seconds, a minute,
// 10 minutes, an hour, then every hour. The panel is drawn again then
const STEPS = [10, 60, 600, 3600]
export const nextLayout = (ms: number) => {
  const s = Math.max(0, ms / 1000)
  return ((STEPS.find(at => s < at) ?? (Math.floor(s / 3600) + 1) * 3600) - s) * 1000
}

// Rows drawn at first, and what one press of Show more adds
export const MAX_ROWS = 10
export const MORE_ROWS = 20

// A record an event left a field out of (a workflow's agent, a step with no
// model, a record from an older version): every field a row is drawn by
const sound = (a: AgentRun, now: number): AgentRun => ({
  ...a,
  id: String(a.id),
  description: typeof a.description === 'string' ? a.description : '',
  type: typeof a.type === 'string' && a.type ? a.type : 'Agent',
  model: typeof a.model === 'string' ? a.model : '',
  startedAt: Number.isFinite(a.startedAt) ? a.startedAt : now,
  steps: Number.isFinite(a.steps) ? a.steps : 0,
  outputTokens: Number.isFinite(a.outputTokens) ? a.outputTokens : 0,
  usd: Number.isFinite(a.usd) ? a.usd : 0,
})

// The rows to draw: the running ones first, then the latest finished, up to a
// panel's worth unless Show more was pressed
export const agentRowsOf = (list: readonly AgentRun[], now: number, limit = MAX_ROWS) => {
  const agents = list.filter(a => a && typeof a === 'object').map(a => sound(a, now))
  const running = agents.filter(a => a.status === 'running')
  const finished = agents.filter(a => a.status !== 'running').reverse()
  const cap = Number.isFinite(limit) ? Math.max(MAX_ROWS, Math.floor(limit)) : MAX_ROWS
  const rows = [...running, ...finished].slice(0, cap)
  return { rows, running: running.length, finished: finished.length, more: agents.length - rows.length, canLess: rows.length > MAX_ROWS }
}

// What the engine says of its agents: what each one cost to the cent, its
// tokens, and whether it still runs. An engine that does not give the cost
// leaves Conso's own estimate
export type EngineAgent = {
  id: string
  status?: string
  model?: string
  usage?: readonly { output_tokens: number }[]
  cost?: { usd: number }
}
const ENDED: Record<string, AgentRun['status']> = { completed: 'done', failed: 'failed', killed: 'aborted' }

export const reconcile = (runs: readonly AgentRun[], told: readonly EngineAgent[], now: number): AgentRun[] => {
  const byId = new Map(told.map(a => [a.id, a]))
  return runs.map(run => {
    const a = byId.get(run.id)
    if (!a) return run
    const output = a.usage?.reduce((n, u) => n + (u.output_tokens || 0), 0)
    const ended = run.status === 'running' && a.status !== undefined ? ENDED[a.status] : undefined
    return {
      ...run,
      model: run.model || a.model || '',
      ...(a.cost && Number.isFinite(a.cost.usd) ? { usd: a.cost.usd } : {}),
      ...(output ? { outputTokens: output } : {}),
      // Ended without a word (its turn cut short): it no longer counts on
      ...(ended ? { status: run.isStopping ? ('aborted' as const) : ended, endedAt: now, isStopping: false, lastTool: undefined } : {}),
    }
  })
}
