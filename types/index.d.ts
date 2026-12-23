export type Limit = { kind: string; percentUsed: number; resetsAt?: string }
export type Snapshot = {
  usd?: number
  limits: Limit[]
  tokens?: number
  window: number
  // when the limits were read (by this session or another one)
  limitsAt?: number
}

export type AgentRun = {
  id: string
  description: string
  type: string
  model: string
  effort?: string | number
  status: 'running' | 'done' | 'failed' | 'aborted'
  startedAt: number
  endedAt?: number
  steps: number
  outputTokens: number
  lastTool?: string
  // false while the id comes from the tool call, not yet from the agent itself
  isLinked: boolean
  // start of its prompt, to recognize it at its first turn
  prompt?: string
  // its cost as the engine counts it, or Conso's own estimate at list price
  usd: number
  // stop requested from the panel: the agent finishes at its next step
  isStopping?: boolean
}

// Cost of one day, across all sessions
export type Day = { date: string; usd: number }

// Update from GitHub
export type UpdateState = {
  // the version GitHub had at the last check
  latest?: string
  // checking: asking GitHub; current: checked, nothing newer; running:
  // installing; done: `latest` is installed, active from the next conversation;
  // error: the last check or install failed
  status: 'idle' | 'checking' | 'current' | 'running' | 'done' | 'error'
  // why the last check or install failed, shown under the panel
  message?: string
}

// The panel's blocks, in the order the person chose
export type CardKey = 'limits' | 'context' | 'system' | 'history' | 'agents'

// One app's share of the machine: CPU and GPU in percent of the whole, memory
// in GB; a figure the system does not give per app is absent
export type AppLoad = { name: string; cpu?: number; gpu?: number; ram?: number; color?: number }

// What the System card's apps are ranked by; null ranks them by all three
export type AppSort = 'cpu' | 'gpu' | 'ram'

// The machine's load at the last reading; a figure the machine would not give
// is absent
export type SystemStats = {
  cpu?: number
  gpu?: number
  gpuName?: string
  // memory in use and installed, in GB (2^30 bytes, as the OS shows it)
  ramUsed?: number
  ramTotal?: number
  cores?: number
  // temperatures in °C, where the system gives them: the whole chip on a Mac
  // (CPU and GPU share it), the processor and the graphics card elsewhere
  chipTemp?: number
  cpuTemp?: number
  gpuTemp?: number
  // the biggest consumers, each keeping its color while it stays among them
  apps?: AppLoad[]
}

// The languages the panel speaks; English unless Claude Code is set to another
export type Lang = 'en' | 'fr' | 'es' | 'de' | 'it' | 'pt'

// The app's color mode, for the figures that take a color; `any` where it is
// not known: colors that read on both
export type Mode = 'dark' | 'light' | 'any'

declare module 'claude-code' {
  interface PluginState {
    'conso-bar': {
      snapshot: Snapshot | null
      isCompacting: boolean
      agentRuns: AgentRun[]
      // the agents as the card last drew them: details catch up every 5 seconds
      agentView: AgentRun[] | null
      // how many agent rows the card shows (Show more, Show less)
      agentRows: number
      owner: string
      tick: number
      history: Day[]
      update: UpdateState
      order: CardKey[]
      // cards hidden from Customize, kept in their place in the order
      hidden: CardKey[]
      appSort: AppSort | null
      isCustomizing: boolean
      lang: Lang
      mode: Mode
      system: SystemStats | null
    }
  }
}
