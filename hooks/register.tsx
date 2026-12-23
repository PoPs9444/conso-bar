import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register, RenderChildren, RenderElement } from 'claude-code'

import type { AgentRun, AppSort, CardKey, Day, Lang, Limit, Mode, Snapshot, SystemStats, UpdateState } from '../types'

import { MAX_ROWS, MORE_ROWS, nextLayout, reconcile } from './agents'
import { drawn, typed } from './art'
import type { Els } from './art'
import { TONE, heat } from './color'
import { dollars, left, tokens } from './format'
import { STRINGS, toLang } from './i18n'
import type { Strings } from './i18n'
import { count, dayKey, lastWeek } from './ledger'
import type { Ledger, Reading as CostReading } from './ledger'
import { fresh, parseUsage } from './limits'
import { drawPanel } from './panel'
import type { Actions, Press, View } from './panel'
import { costOf } from './pricing'
import { LINUX, MAC, MAC_SENSORS, WINDOWS, keepColors, parseLinux, parseMac, parseMacSensors, parseWindows, topApps } from './system'
import type { GpuClient, Platform, Proc, Reading } from './system'

const PANE = 'conso'

// Version of this code: keep equal to `version` in .claude-plugin/plugin.json
export const VERSION = '0.33.0'
const REPO = 'PoPs9444/conso-bar'
const MARKETPLACE = 'conso-bar'
// A manual check shows its progress at least this long: a result that lands at
// once would only flicker
const MIN_CHECK_MS = 1200

const snapshot = atom({ plugin: 'conso-bar', key: 'snapshot' } as const, null)
const isCompacting = atom({ plugin: 'conso-bar', key: 'isCompacting' } as const, false)
const agents = atom({ plugin: 'conso-bar', key: 'agentRuns' } as const, [])
// The agents as the card last drew them; null until the first change, the
// card then draws the agents themselves
const agentView = atom({ plugin: 'conso-bar', key: 'agentView' } as const, null as AgentRun[] | null)
// How many agent rows the card shows: a panel's worth until Show more
const agentRows = atom({ plugin: 'conso-bar', key: 'agentRows' } as const, MAX_ROWS)
const tick = atom({ plugin: 'conso-bar', key: 'tick' } as const, 0)
const history = atom({ plugin: 'conso-bar', key: 'history' } as const, [])
const DEFAULT_ORDER: CardKey[] = ['system', 'limits', 'context', 'history', 'agents']
// The default before 0.24.0: an order nobody changed moves System to the top
const OLD_ORDER = ['limits', 'context', 'system', 'history', 'agents'].join()
const order = atom({ plugin: 'conso-bar', key: 'order' } as const, DEFAULT_ORDER)
const hidden = atom({ plugin: 'conso-bar', key: 'hidden' } as const, [] as CardKey[])
const appSort = atom({ plugin: 'conso-bar', key: 'appSort' } as const, null as AppSort | null)
const isCustomizing = atom({ plugin: 'conso-bar', key: 'isCustomizing' } as const, false)
const updateState = atom({ plugin: 'conso-bar', key: 'update' } as const, { status: 'idle' } as UpdateState)
const lang = atom({ plugin: 'conso-bar', key: 'lang' } as const, 'en' as Lang)
const mode = atom({ plugin: 'conso-bar', key: 'mode' } as const, 'any' as Mode)
const system = atom({ plugin: 'conso-bar', key: 'system' } as const, null as SystemStats | null)
// The copy of this module that last started the session. An update that lands
// while a session starts can leave the former copy's timers running: at its
// next beat, a copy that is no longer the owner stops them
const owner = atom({ plugin: 'conso-bar', key: 'owner' } as const, '')
const INSTANCE = Math.random().toString(36).slice(2)

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)

// The words in the language Claude Code is set to
const words = async ($: EngineInterface): Promise<Strings> => STRINGS[await read($, lang)]

let platform: Platform | undefined
const platformOf = async ($: EngineInterface): Promise<Platform> =>
  (platform ??= (await $.env.get('APPDATA')) ? 'windows' : (await $.fs.exists('/proc/stat')) ? 'linux' : 'mac')

// ---- Look: the language and the color mode

// Two keys of the Claude app's settings file, its language and its color mode,
// and the system's own mode, which the app may follow. Each key is extracted by
// a system tool, so nothing else in the file (the app's sign-in cache among
// others) ever reaches Conso. One key=value per line
const APP_MAC =
  'for k in locale userThemeMode; do v=$(plutil -extract $k raw -o - "$1" 2>/dev/null) && echo "$k=$v"; done; ' +
  'echo "os=$(defaults read -g AppleInterfaceStyle 2>/dev/null || echo Light)"'
const APP_LINUX =
  'for k in locale userThemeMode; do v=$(sed -n "s/.*\\"$k\\" *: *\\"\\([^\\"]*\\)\\".*/\\1/p" "$1" 2>/dev/null | head -1); [ -n "$v" ] && echo "$k=$v"; done; ' +
  'echo "os=$(gsettings get org.gnome.desktop.interface color-scheme 2>/dev/null)"'
const APP_WINDOWS =
  '$j=Get-Content -Raw -LiteralPath $env:APPDATA\\Claude\\config.json | ConvertFrom-Json; "locale=$($j.locale)"; "userThemeMode=$($j.userThemeMode)"; ' +
  "$l=(Get-ItemProperty 'HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Themes\\Personalize' -ErrorAction SilentlyContinue).AppsUseLightTheme; \"os=$(if($l -eq 0){'Dark'}else{'Light'})\""

const readApp = async ($: EngineInterface): Promise<Record<string, string>> => {
  const on = await platformOf($)
  let argv: string[]
  if (on === 'windows') argv = ['powershell', '-NoProfile', '-Command', APP_WINDOWS]
  else {
    const home = await $.env.get('HOME')
    if (!home) return {}
    const config = on === 'mac' ? `${home}/Library/Application Support/Claude/config.json` : `${home}/.config/Claude/config.json`
    if (!(await $.fs.exists(config))) return {}
    argv = ['sh', '-c', on === 'mac' ? APP_MAC : APP_LINUX, 'conso', config]
  }
  const r = await $.process.run(argv, { timeoutMs: 5000 })
  if (r.exitCode !== 0) return {}
  return Object.fromEntries([...r.stdout.matchAll(/^(\w+)=(.*\S)/gm)].map(m => [m[1]!, m[2]!]))
}

const modeOf = (app: Record<string, string>): Mode => {
  const { userThemeMode: set, os = '' } = app
  if (set === 'dark' || set === 'light') return set
  return set === 'system' && os ? (/dark/i.test(os) ? 'dark' : /light|default/i.test(os) ? 'light' : 'any') : 'any'
}

// The language: 1. Claude Code's own `language` setting, when the person set
// one (one that Conso does not speak then means English); 2. otherwise the
// Claude app's; 3. otherwise English. The mode: the Claude app's
const syncLook = async ($: EngineInterface) => {
  // The whole settings, then the key: the same answer wherever the read is served
  const setting = ((await $.settings.read().catch(() => undefined)) as { language?: unknown } | undefined)?.language
  const app = await readApp($).catch(() => ({}) as Record<string, string>)
  const speaks: Lang = typeof setting === 'string' && setting.trim() ? (toLang(setting) ?? 'en') : (toLang(app.locale) ?? 'en')
  const looks = modeOf(app)
  if ((await read($, lang)) !== speaks) await update($, lang, () => speaks)
  if ((await read($, mode)) !== looks) await update($, mode, () => looks)
}

// ---- Figures. Written only when something changed: every write redraws

const save = async ($: EngineInterface, s: Snapshot) => {
  if (same(await read($, snapshot), s)) return
  await update($, snapshot, () => s)
}

const setHistory = async ($: EngineInterface, days: Day[]) => {
  if (same(await read($, history), days)) return
  await update($, history, () => days)
}

const toSnapshot = (u: { cost?: { usd: number }; rateLimits: Limit[]; context: { tokens?: number; window: number } }): Snapshot => ({
  usd: u.cost?.usd,
  limits: u.rateLimits,
  tokens: u.context.tokens,
  window: u.context.window,
})

// ---- Memory across conversations ($.store): what each day cost

// One value for the days and the conversations, so both move together. Written
// only over the version it was read at: two conversations that count at the
// same moment never lose each other's spending. An engine from before 2.1.333
// knows no versions, and simply writes
type Held = { ledger: Ledger; version?: number }
const readLedger = async ($: EngineInterface): Promise<Held> => {
  const got = (await $.store.get('costs', { isVersioned: true }).catch(() => $.store.get('costs'))) as unknown
  const isVersioned = typeof got === 'object' && got !== null && typeof (got as { version?: unknown }).version === 'number'
  const value = (isVersioned ? (got as { value?: unknown }).value : got) as Partial<Ledger> | undefined
  const version = isVersioned ? (got as { version: number }).version : undefined
  if (value?.days && value.seen) return { ledger: { days: value.days, seen: value.seen }, version }
  // Before 0.33.0: two values of their own
  const days = ((await $.store.get('costDays')) ?? {}) as Ledger['days']
  const seen = ((await $.store.get('costSeen')) ?? {}) as Ledger['seen']
  return { ledger: { days, seen }, version }
}

// The last total read here, with the conversation it was read in
let lastCost: CostReading | undefined

const tally = async ($: EngineInterface, usd: number | undefined) => {
  if (usd === undefined) return
  const now = await $.clock.now()
  const here = { sid: await $.session.id(), usd }
  if (lastCost && lastCost.sid === here.sid && lastCost.usd === usd) return
  const before = lastCost
  lastCost = here
  let isCounted = false
  try {
    for (let tries = 0; tries < 8 && !isCounted; tries++) {
      const { ledger, version } = await readLedger($)
      const next = count(ledger, here, dayKey(now), before)
      if (next === ledger) return void (isCounted = true)
      const wrote = version === undefined ? await $.store.set('costs', next) : await $.store.set('costs', next, { ifVersion: version })
      // Another conversation wrote in between: counted again over its figures
      if (wrote && wrote.isSet === false) continue
      isCounted = true
      await setHistory($, lastWeek(next.days, now))
    }
  } finally {
    // Not written: left for the next reply to count
    if (!isCounted) lastCost = before
  }
}

// ---- Memory across conversations: the last reading of the plan's limits

type LastLimits = { limits: Limit[]; at: number }
let storedLimits = ''
const keepLimits = async ($: EngineInterface, s: Snapshot) => {
  const key = JSON.stringify(s.limits)
  if (s.limits.length === 0 || key === storedLimits) return
  await $.store.set('lastLimits', { limits: s.limits, at: s.limitsAt ?? (await $.clock.now()) })
  storedLimits = key
}

// Every minute: the last limits reading (another conversation may have a newer
// one) and what the days cost, without waiting for a message
const syncFromStore = async ($: EngineInterface) => {
  const now = await $.clock.now()
  const last = (await $.store.get('lastLimits')) as LastLimits | undefined
  const s = await read($, snapshot)
  if (s) {
    const newer = last && last.at > (s.limitsAt ?? 0)
    await save($, { ...s, limits: fresh(newer ? last.limits : s.limits, now), limitsAt: newer ? last.at : s.limitsAt })
  }
  await setHistory($, lastWeek((await readLedger($)).ledger.days, now))
}

// The plan's windows straight from Anthropic, the same request /usage makes:
// they move with every device and claude.ai, not only with this conversation's
// replies. One conversation asks for all of them, every 5 minutes at most, and
// waits longer after a refusal, not after a connection that dropped; the others
// read its answer from the store. A
// conversation that starts asks sooner: the account may have changed since
const USAGE_URL = 'https://api.anthropic.com/api/oauth/usage'
const USAGE_EVERY = 5 * 60_000
const USAGE_SOON = 60_000
const USAGE_MAX_WAIT = 60 * 60_000
type UsageAsk = { next: number; wait: number; status?: number }

// The engine's own reading of the windows (its last reply's headers), as last
// seen: one that has not moved is no newer than a reading from Anthropic
let engineLimits = ''

const refreshUsage = async ($: EngineInterface, isSoon = false) => {
  const now = await $.clock.now()
  const ask = (await $.store.get('usageAsk').catch(() => undefined)) as UsageAsk | undefined
  const wait = ask && Number.isFinite(ask.wait) ? ask.wait : USAGE_EVERY
  // A time far ahead is a clock that moved back: ask again
  if (ask && ask.next > now && ask.next - now <= USAGE_MAX_WAIT) {
    const sinceLast = now - (ask.next - wait)
    if (!isSoon || wait > USAGE_EVERY || sinceLast < USAGE_SOON) return
  }
  // Taken before the request: another conversation that looks now waits its turn
  await $.store.set('usageAsk', { next: now + wait, wait })
  const auth = await $.session.authorize().catch(() => null)
  if (!auth || auth.kind !== 'bearer') {
    // No subscription sign-in (an API key, a gateway): nothing to ask for
    await $.store.set('usageAsk', { next: now + USAGE_MAX_WAIT, wait: USAGE_MAX_WAIT })
    return
  }
  const res = await $.http
    .fetch(USAGE_URL, { auth: auth.handle, headers: { 'Content-Type': 'application/json', 'anthropic-beta': 'oauth-2025-04-20' } })
    .catch(() => undefined)
  const limits = res?.ok ? parseUsage(res.text) : []
  if (limits.length === 0) {
    const longer = res ? Math.min(USAGE_MAX_WAIT, wait * 2) : USAGE_EVERY
    await $.store.set('usageAsk', { next: now + longer, wait: longer, status: res?.status })
    return
  }
  await $.store.set('usageAsk', { next: now + USAGE_EVERY, wait: USAGE_EVERY, status: res?.status })
  await $.store.set('lastLimits', { limits, at: now })
  const s = await read($, snapshot)
  if (s) await save($, { ...s, limits: fresh(limits, now), limitsAt: now })
}

// ---- Agents

// A running agent's time counts on inside its drawing: the panel is drawn
// again only when that time changes layout (at one minute, then each hour)
let ticker: { at: number; cancel: () => void } | undefined
const syncTicker = async ($: EngineInterface, list: readonly AgentRun[]) => {
  const now = await $.clock.now()
  const waits = list.filter(a => a.status === 'running').map(a => nextLayout(now - a.startedAt))
  const at = waits.length ? now + Math.min(...waits) + 50 : undefined
  if (ticker && ticker.at === at) return
  ticker?.cancel()
  ticker = undefined
  if (at === undefined) return
  const timer = $.clock.after(at - now, () => {
    ticker = undefined
    void update($, tick, n => n + 1)
      .then(() => read($, agents))
      .then(l => syncTicker($, l))
      .catch(() => undefined)
  })
  ticker = { at, cancel: () => timer.cancel() }
}

// What the Agents card shows. Each step, tool and token of an agent would draw
// the panel again, and the app draws a button under the pointer without its
// highlight for an instant at each drawing: those details show every 5
// seconds, with the System card's reading. An agent that starts, ends or
// stops shows at once
const outline = (list: readonly AgentRun[]) => list.map(a => `${a.id} ${a.status} ${a.isStopping ? 1 : 0} ${a.description}`).join('\n')
// Always the latest list, never one an earlier write handed over: two agents
// writing at once would otherwise leave the older list on show
const showAgents = async ($: EngineInterface) => {
  const list = await read($, agents)
  const shown = await read($, agentView)
  if (shown !== null && outline(shown) === outline(list)) return
  await update($, agentView, () => [...list])
  await syncTicker($, list)
}

// Every write of the agents goes through here, then to the card
const setAgents = async ($: EngineInterface, fn: (list: AgentRun[]) => AgentRun[]) => {
  const list = await update($, agents, fn)
  await showAgents($)
  return list
}
const patch = async ($: EngineInterface, id: string, fn: (a: AgentRun) => AgentRun) => {
  await setAgents($, list => list.map(a => (a.id === id ? fn(a) : a)))
}

// The details, every 5 seconds. The engine is asked about its agents while one
// runs, and a moment after: it knows what each really cost, and says when one
// ended without a word
const SETTLED_MS = 15_000
const catchUpAgents = async ($: EngineInterface) => {
  const now = await $.clock.now()
  const isLive = (a: AgentRun) => a.status === 'running' || now - (a.endedAt ?? 0) < SETTLED_MS
  if ((await read($, agents)).some(isLive)) {
    const told = await $.agent.list().catch(() => [])
    const before = await read($, agents)
    if (told.length > 0 && !same(reconcile(before, told, now), before)) await update($, agents, cur => reconcile(cur, told, now))
  }
  const list = await read($, agents)
  const shown = await read($, agentView)
  if (shown !== null && same(shown, list)) return
  await update($, agentView, () => [...list])
  await syncTicker($, list)
}

// ---- The machine

let isReading = false
// Each GPU client's time at the last reading, to turn into a share of the interval
let lastGpu: { at: number; clients: Map<string, GpuClient> } | undefined
// The GPU is measured over 2 seconds at least: closer readings (a sort that
// reads again at once) keep the last figures
const MIN_GPU_SPAN_MS = 2000

// One reading of the machine's load; undefined when the machine would not say
const readSystem = async ($: EngineInterface): Promise<Reading | undefined> => {
  await platformOf($)
  // On a Mac the chip's sensors are read at the same time, in a tenth of a
  // second: the load's own reading takes one
  const [r, sensors] = await Promise.all([
    platform === 'windows'
      ? $.process.run(['powershell', '-NoProfile', '-Command', WINDOWS], { timeoutMs: 8000 })
      : $.process.run(['sh', '-c', platform === 'linux' ? LINUX : MAC], { timeoutMs: 8000 }),
    platform === 'mac' ? $.process.run(['osascript', '-l', 'JavaScript', '-e', MAC_SENSORS], { timeoutMs: 4000 }).catch(() => undefined) : undefined,
  ])
  if (r.exitCode !== 0 && !r.stdout.trim()) return undefined
  const reading = platform === 'windows' ? parseWindows(r.stdout) : platform === 'linux' ? parseLinux(r.stdout) : parseMac(r.stdout)
  if (reading.stats.cpu === undefined && reading.stats.ramUsed === undefined) return undefined
  const chipTemp = sensors?.exitCode === 0 ? parseMacSensors(sensors.stdout) : undefined
  return chipTemp === undefined ? reading : { ...reading, stats: { ...reading.stats, chipTemp } }
}

// The GPU over the time since the last reading, in percent: each client's GPU
// time gained over the time that passed, added up per process and in all. An
// average over seconds, steadier than the driver's own instant figure, which
// reads 0% between two frames of an app drawing in bursts. Nothing on the
// first reading, nor over too short a span
const gpuShares = (clients: Map<string, GpuClient> | undefined, at: number) => {
  if (!clients) return undefined
  const before = lastGpu
  if (before && at - before.at < MIN_GPU_SPAN_MS) return undefined
  lastGpu = { at, clients }
  if (!before) return undefined
  const ns = (at - before.at) * 1e6
  const byPid = new Map<string, number>()
  let total = 0
  for (const [id, c] of clients) {
    // A client opened since the last reading gained all of its time in between
    const gained = c.time - (before.clients.get(id)?.time ?? 0)
    if (gained <= 0) continue
    const share = (gained / ns) * 100
    byPid.set(c.pid, (byPid.get(c.pid) ?? 0) + share)
    total += share
  }
  return { byPid, total: Math.min(100, total) }
}

// The last reading, ready to be ranked again: a new sort shows the apps that
// use the most of that column at once, without waiting for a new reading
// (seconds on Windows)
let lastReading: { procs: Proc[]; stats: SystemStats; gpuByPid?: Map<string, number>; isGpuKept: boolean } | undefined

// The machine's load as drawn (whole percents, tenths of a GB), its top apps
// ranked by the column picked: what changes nothing on screen writes nothing
const showSystem = async ($: EngineInterface) => {
  const r = lastReading
  if (!r) return
  const before = await read($, system)
  const whole = (n: number | undefined) => (n === undefined ? undefined : Math.round(n))
  const tenth = (n: number | undefined) => (n === undefined ? undefined : Math.round(n * 10) / 10)
  const lastShare = new Map((before?.apps ?? []).map(a => [a.name, a.gpu]))
  const hadShares = before?.apps?.some(a => a.gpu !== undefined) ?? false
  const apps = keepColors(
    before?.apps,
    topApps(r.procs, r.stats, r.gpuByPid, 4, await read($, appSort)).map(a => ({
      name: a.name,
      cpu: whole(a.cpu),
      gpu: r.isGpuKept ? (hadShares ? (lastShare.get(a.name) ?? 0) : undefined) : whole(a.gpu),
      ram: tenth(a.ram),
    })),
  )
  const s = r.stats
  const shown: SystemStats = {
    ...s,
    cpu: whole(s.cpu),
    gpu: whole(s.gpu),
    ramUsed: tenth(s.ramUsed),
    ramTotal: tenth(s.ramTotal),
    chipTemp: whole(s.chipTemp),
    cpuTemp: whole(s.cpuTemp),
    gpuTemp: whole(s.gpuTemp),
    apps: apps.length ? apps : undefined,
  }
  if (!same(before, shown)) await update($, system, () => shown)
}

// One reading of the machine's load
const pollSystem = async ($: EngineInterface) => {
  // A hidden System card costs nothing: no reading until it comes back, and
  // the GPU is then measured afresh, not averaged over the whole pause
  if (isReading) return
  if ((await read($, hidden)).includes('system')) {
    lastGpu = undefined
    return
  }
  isReading = true
  try {
    const reading = await readSystem($)
    if (!reading) return
    const gpu = gpuShares(reading.gpuTimes, await $.clock.now())
    const before = await read($, system)
    // No span to measure the GPU over (the first reading, one right after
    // another): the GPU and each app's share stay as last shown, so the figure
    // never drops to 0% and its column never leaves
    const isGpuKept = !gpu && reading.gpuTimes !== undefined && before?.gpu !== undefined
    const stats = gpu ? { ...reading.stats, gpu: gpu.total } : isGpuKept ? { ...reading.stats, gpu: before.gpu } : reading.stats
    // macOS: each app's GPU time over the interval; Windows: the system's own
    // share by process
    lastReading = { procs: reading.procs, stats, gpuByPid: gpu?.byPid ?? reading.gpuByPid, isGpuKept }
    await showSystem($)
  } finally {
    isReading = false
  }
}

// ---- Updates from GitHub

// 0.17.4 < 0.18.0: compared number by number
const isNewer = (a: string | undefined, b: string) => {
  if (!a) return false
  const x = a.split('.').map(Number)
  const y = b.split('.').map(Number)
  for (let i = 0; i < Math.max(x.length, y.length); i++) {
    if ((x[i] ?? 0) !== (y[i] ?? 0)) return (x[i] ?? 0) > (y[i] ?? 0)
  }
  return false
}

// The connection's own failures: no address found, refused, cut, too slow. Said
// in plain words; any other failure is told as it came
const OFFLINE = /ENOTFOUND|EAI_AGAIN|ENETUNREACH|ENETDOWN|EHOSTUNREACH|ECONNREFUSED|ECONNRESET|ETIMEDOUT|timed out|fetch failed|could not resolve host|failed to connect/i
const isOffline = (err: unknown) => OFFLINE.test(err instanceof Error ? err.message : String(err))
const reasonOf = (err: unknown, t: Strings) => (isOffline(err) ? t.offline : err instanceof Error ? err.message : String(err))

// A connection may drop for a moment (a phone's hotspot, a Mac that wakes up):
// asked again twice before it counts as a failure
const RETRY_MS = [2000, 5000]
const askGitHub = async ($: EngineInterface) => {
  const ask = () => $.http.fetch(`https://raw.githubusercontent.com/${REPO}/main/.claude-plugin/plugin.json`, { timeoutMs: 10_000 })
  for (const wait of RETRY_MS) {
    try {
      return await ask()
    } catch (err) {
      if (!isOffline(err)) throw err
      await $.clock.sleep(wait)
    }
  }
  return ask()
}

// Still out of reach: checked again in ten minutes, not in six hours
const RECHECK_MS = 10 * 60_000
let recheck: { cancel: () => void } | undefined

// When this copy started. Not the conversation's own start: one continued days
// later keeps its first one
let loadedAt = 0

// Reads the version published on GitHub. The automatic check stays quiet on
// failure; the manual one (Check) says what happened
const checkUpdate = async ($: EngineInterface, isManual = false) => {
  const t = await words($)
  const startedAt = await $.clock.now()
  recheck?.cancel()
  recheck = undefined
  if (isManual) {
    const { status } = await read($, updateState)
    if (status === 'checking' || status === 'running') return
    await update($, updateState, (u): UpdateState => ({ ...u, status: 'checking', message: undefined }))
  }
  let result: (u: UpdateState) => UpdateState
  try {
    const r = await askGitHub($)
    if (!r.ok) throw new Error(t.githubAnswered(r.status))
    const latest = String((JSON.parse(r.text) as { version?: unknown }).version ?? '')
    if (!/^\d+(\.\d+)*$/.test(latest)) throw new Error(t.noVersion)
    // Installed from another conversation since this one started: it only
    // waits for the next one. Installed before, yet still not running here:
    // it did not take, and Update is offered again
    const installed = (await $.store.get('installedVersion').catch(() => undefined)) as { version?: string; at?: number } | string | undefined
    const isWaiting = typeof installed === 'object' && installed?.version === latest && (installed.at ?? 0) >= loadedAt
    const status = !isNewer(latest, VERSION) ? 'current' : isWaiting ? 'done' : 'idle'
    // An install on its way, or done with this very version, stays as it is
    result = u => (u.status === 'running' || (u.status === 'done' && u.latest === latest && isNewer(latest, VERSION)) ? u : { latest, status, message: undefined })
  } catch (err) {
    const message = reasonOf(err, t)
    result = u => (isManual ? { ...u, status: 'error', message } : u)
    if (isOffline(err)) recheck = $.clock.after(RECHECK_MS, beat($, () => checkUpdate($).catch(() => undefined)))
  }
  const wait = isManual ? MIN_CHECK_MS - ((await $.clock.now()) - startedAt) : 0
  if (wait > 0) $.clock.after(wait, () => void update($, updateState, result).catch(() => undefined))
  else await update($, updateState, result)
}

// Claude Code's own command line updates: the copy this engine runs from when
// it says so, the desktop app's own copy (the newest), then the one on the
// PATH. Someone with only the desktop app has no claude command, and the
// one on the PATH may be old: the first one found is used, whatever version
// of Conso is installed. Exit 127: none found
const STEPS = `plugin marketplace update ${MARKETPLACE} && "$c" plugin update conso-bar@${MARKETPLACE}`
const UPDATE_SH =
  'for c in "$CLAUDE_CODE_EXECPATH" ' +
  '"$(d="$HOME/Library/Application Support/Claude"; ls -td "$d"/claude-code*/*/claude.app/Contents/MacOS/claude "$d"/claude-code*/*/*/claude.app/Contents/MacOS/claude 2>/dev/null | head -1)" ' +
  '"$(command -v claude)" "$HOME/.local/bin/claude"; do ' +
  `if [ -n "$c" ] && [ -x "$c" ]; then "$c" ${STEPS}; exit $?; fi; done; exit 127`
const UPDATE_PS =
  '$c = @($env:CLAUDE_CODE_EXECPATH) + ' +
  "@(Get-ChildItem \"$env:APPDATA\\Claude\\claude-code*\" -Recurse -Filter claude.exe -ErrorAction SilentlyContinue | Sort-Object LastWriteTime -Descending | ForEach-Object { $_.FullName }) + " +
  '@(Get-Command claude -CommandType Application -ErrorAction SilentlyContinue | ForEach-Object { $_.Source }) + ' +
  "@(\"$env:USERPROFILE\\.local\\bin\\claude.exe\") | Where-Object { $_ -and (Test-Path $_) } | Select-Object -First 1; " +
  'if (-not $c) { exit 127 }; ' +
  `& $c plugin marketplace update ${MARKETPLACE}; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }; ` +
  `& $c plugin update conso-bar@${MARKETPLACE}; exit $LASTEXITCODE`

// In the background: refresh the marketplace, then the plugin. Nothing
// reloads under the conversation and nothing is posted in it: the new version
// takes effect in the next one
const runUpdate = async ($: EngineInterface) => {
  const t = await words($)
  // Taken in one write: a second press before the redraw finds it running
  let isTaken = false
  const cur = await update($, updateState, (u): UpdateState => ((isTaken = u.status !== 'running'), isTaken ? { ...u, status: 'running', message: undefined } : u))
  if (!isTaken) return
  try {
    const argv = (await platformOf($)) === 'windows' ? ['powershell', '-NoProfile', '-Command', UPDATE_PS] : ['sh', '-c', UPDATE_SH]
    const r = await $.process.run(argv, { timeoutMs: 300_000 })
    if (r.exitCode === 127) throw new Error(t.noClaude)
    if (r.exitCode !== 0) throw new Error((r.stderr || r.stdout).trim().split('\n').pop() || `code ${r.exitCode}`)
    await update($, updateState, (u): UpdateState => ({ ...u, status: 'done', message: undefined }))
    if (cur.latest) await $.store.set('installedVersion', { version: cur.latest, at: await $.clock.now() })
  } catch (err) {
    const message = reasonOf(err, t)
    await update($, updateState, (u): UpdateState => ({ ...u, status: 'error', message }))
    $.ui.toast(t.updateFailed(message))
  }
}

// What the update state comes to on screen, whatever it was left at: a version
// that is not newer than this one is this one, installed
const told = (u: UpdateState, t: Strings, tone: (typeof TONE)[Mode]): Pick<View, 'banner' | 'footer'> => {
  const next = isNewer(u.latest, VERSION) ? u.latest! : undefined
  const banner: View['banner'] =
    next === undefined || u.status === 'checking'
      ? undefined
      : u.status === 'running'
        ? { kind: 'running', text: t.updating(next) }
        : u.status === 'done'
          ? { kind: 'done', text: t.installed(next), note: t.nextConversation }
          : { kind: 'offer', text: `${t.newVersion(next)} · ${t.update}` }
  const footer: View['footer'] =
    u.status === 'checking'
      ? { text: t.checking, color: tone.blue, isBusy: true }
      : u.status === 'error'
        ? { text: t.checkFailed, color: tone.red, reason: u.message }
        : next !== undefined
          ? // The line at the top of the panel says the rest
            { text: '', color: u.status === 'done' ? tone.green : tone.blue }
          : u.latest !== undefined
            ? { text: t.upToDate, color: tone.green }
            : { text: '' }
  return { banner, footer }
}

// ---- The layout the person chose, kept across conversations

// A stored order missing a card (an older version) gets it back right after the
// card that comes before it by default
const normalizeOrder = (stored: unknown): CardKey[] => {
  if (Array.isArray(stored) && stored.join() === OLD_ORDER) return [...DEFAULT_ORDER]
  const known = Array.isArray(stored) ? stored.filter((k): k is CardKey => DEFAULT_ORDER.includes(k as CardKey)) : []
  const list = [...new Set(known)]
  DEFAULT_ORDER.forEach((k, i) => {
    if (list.includes(k)) return
    const before = DEFAULT_ORDER.slice(0, i).reverse().find(b => list.includes(b))
    list.splice(before ? list.indexOf(before) + 1 : 0, 0, k)
  })
  return list
}

const moveCard = async ($: EngineInterface, key: CardKey, by: -1 | 1) => {
  const next = await update($, order, list => {
    const i = list.indexOf(key)
    const j = i + by
    if (i < 0 || j < 0 || j >= list.length) return list
    const copy = [...list]
    ;[copy[i], copy[j]] = [copy[j]!, copy[i]!]
    return copy
  })
  await $.store.set('cardOrder', next)
}

// Hide a card, or bring it back where it was
const toggleCard = async ($: EngineInterface, key: CardKey) => {
  const next = await update($, hidden, list => (list.includes(key) ? list.filter(k => k !== key) : [...list, key]))
  await $.store.set('hiddenCards', next)
  if (key === 'system' && !next.includes(key)) $.clock.after(0, () => void pollSystem($).catch(() => undefined))
}

// Rank the System card's apps by one column; the column picked again goes back
// to all three. The last reading is ranked again at once: the apps that use
// the most of that column come first, the next reading keeps them so
const sortApps = async ($: EngineInterface, key: AppSort) => {
  const next = await update($, appSort, cur => (cur === key ? null : key))
  await $.store.set('appSort', next)
  if (lastReading) await showSystem($)
  else $.clock.after(0, () => void pollSystem($).catch(() => undefined))
}

// Exactly what typing /compact does: it shows in the conversation and runs
// as soon as Claude is idle. Started on a timer so the press returns at
// once: a compaction outlasts the time a press may take
const compact = async ($: EngineInterface) => {
  // Taken in one write: a second press before the redraw finds it taken
  let isTaken = false
  await update($, isCompacting, v => ((isTaken = !v), true))
  if (!isTaken) return
  const t = await words($)
  $.clock.after(0, () => {
    void $.command
      .run({ command: 'compact' })
      .catch((err: unknown) => $.ui.toast(t.compactFailed(err instanceof Error ? err.message : String(err))))
      .finally(() => update($, isCompacting, () => false))
  })
}

// ---- Timers

let minutePoller: { cancel: () => void } | undefined
let updatePoller: { cancel: () => void } | undefined
let beatPoller: { cancel: () => void } | undefined
const retire = () => {
  for (const t of [minutePoller, updatePoller, beatPoller, ticker, recheck]) t?.cancel()
  minutePoller = updatePoller = beatPoller = ticker = recheck = undefined
}
// Each beat runs only for the owner; a former copy retires at once
const beat = ($: EngineInterface, work: () => unknown) => () =>
  void read($, owner)
    .then(o => (o === INSTANCE ? work() : retire()))
    .catch(() => undefined)
// Nothing to measure while the panel is closed: the next beat after it
// opens again reads at once
const isPaneOpen = async ($: EngineInterface) => {
  const panes = await $.ui.panes().catch(() => undefined)
  return panes === undefined || panes.some(p => p.id === PANE && p.isPlaced)
}
// The limits are worth asking for while someone can see them: the panel, or
// the terminal's bar drawn in the last few minutes
let barDrawnAt = 0
const isLimitsShown = async ($: EngineInterface) => (await $.clock.now()) - barDrawnAt < 10 * 60_000 || (await isPaneOpen($))

// The panel's buttons as last drawn, by surface and key. The engine numbers
// each Button it is handed and the app knows a button by that number, so a
// button made again on every redraw was a new button each time: its highlight
// under the pointer blinked, and a click sent under the old number was lost. A
// button that looks the same is handed back as it was, and its press runs the
// latest drawing's handler
const kept = new Map<string, { look: string; button: RenderElement; press: () => unknown }>()

export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    const r = await next(e)
    // Cut short by a reload or a crash: neither button may stay busy
    await update($, isCompacting, () => false).catch(() => undefined)
    await update($, updateState, (u): UpdateState => (u.status === 'running' || u.status === 'checking' ? { ...u, status: 'idle' } : u)).catch(() => undefined)
    await syncLook($).catch(() => undefined)
    await $.command.register({ name: 'conso', description: (await words($)).command })
    if (e.surface !== 'terminal') void $.ui.open({ id: PANE, title: 'Conso' })
    const now = await $.clock.now()
    loadedAt ||= now
    let first = toSnapshot(await $.session.usage())
    // What the conversation comes with was spent before: counted from here on
    lastCost ??= { sid: await $.session.id(), usd: first.usd ?? 0 }
    if (first.limits.length > 0) {
      engineLimits = JSON.stringify(first.limits)
      first = { ...first, limitsAt: now }
    } else {
      // No reply yet in this conversation: show the last known reading
      const last = (await $.store.get('lastLimits').catch(() => undefined)) as LastLimits | undefined
      if (last) first = { ...first, limits: fresh(last.limits, now), limitsAt: last.at }
    }
    await save($, first)
    await keepLimits($, first).catch(() => undefined)
    await readLedger($)
      .then(l => setHistory($, lastWeek(l.ledger.days, now)))
      .catch(() => undefined)
    const storedOrder = await $.store.get('cardOrder').catch(() => undefined)
    await update($, order, () => normalizeOrder(storedOrder))
    const storedSort = await $.store.get('appSort').catch(() => undefined)
    await update($, appSort, () => (storedSort === 'cpu' || storedSort === 'gpu' || storedSort === 'ram' ? storedSort : null))
    const storedHidden = await $.store.get('hiddenCards').catch(() => undefined)
    await update($, hidden, () => (Array.isArray(storedHidden) ? storedHidden.filter((k): k is CardKey => DEFAULT_ORDER.includes(k as CardKey)) : []))
    await update($, owner, () => INSTANCE)

    retire()
    // Every minute: what other conversations read, the plan's usage, the app's
    // look, and the times left, which nothing else would move
    let minutes = 0
    minutePoller = $.clock.every(
      60_000,
      beat($, async () => {
        minutes++
        await syncFromStore($).catch(() => undefined)
        if (!(await isLimitsShown($))) return
        // PowerShell starts slowly: every ten minutes there
        if (platform !== 'windows' || minutes % 10 === 0) await syncLook($).catch(() => undefined)
        await refreshUsage($).catch(() => undefined)
        await update($, tick, n => n + 1)
      }),
    )
    // On timers, not inside this hook: work left running after the hook
    // returns is cut off, and would never land
    const later = (ms: number, work: () => Promise<unknown>) => $.clock.after(ms, beat($, () => work().catch(() => undefined)))
    later(2000, async () => ((await isLimitsShown($)) ? refreshUsage($, true) : undefined))
    // A new version on GitHub? A few seconds after start, then every 6 hours
    later(3000, () => checkUpdate($))
    updatePoller = $.clock.every(6 * 3_600_000, beat($, () => checkUpdate($).catch(() => undefined)))
    // The machine's load: a first reading right away, a second as soon as the
    // GPU can be measured, then every 5 seconds (10 on Windows, where
    // PowerShell starts slower). The agents' details catch up on the same beat,
    // after the reading: one drawing for both
    const pollOpen = async () => ((await isPaneOpen($)) ? pollSystem($) : undefined)
    later(500, pollOpen)
    later(500 + MIN_GPU_SPAN_MS + 600, pollOpen)
    let n = 0
    let wasOpen = true
    beatPoller = $.clock.every(
      5000,
      beat($, async () => {
        const isOpen = await isPaneOpen($)
        // Closed: the GPU is measured afresh when it opens, not over the pause
        if (!isOpen) lastGpu = undefined
        // Back on screen: the app may have changed its colors meanwhile
        if (isOpen && !wasOpen) await syncLook($).catch(() => undefined)
        wasOpen = isOpen
        const isSkipped = (platform === 'windows' && n++ % 2 === 1) || !isOpen
        await (isSkipped ? undefined : pollSystem($).catch(() => undefined))
        await catchUpAgents($).catch(() => undefined)
      }),
    )
    // Agents still running (after a reload): their times change layout on time
    later(0, async () => syncTicker($, await read($, agents)))
    return r
  })

  on('command.run', { command: 'conso' }, async $ => {
    await syncLook($).catch(() => undefined)
    await $.ui.open({ id: PANE, title: 'Conso' })
    // Opened again after a close: fresh readings at once, not at the next beat
    $.clock.after(0, () => void pollSystem($).catch(() => undefined))
    $.clock.after(0, () => void refreshUsage($, true).catch(() => undefined))
    return { text: (await words($)).opened }
  })

  // Any compaction of the conversation (the button, a typed /compact, the
  // automatic one): the button is free again and the context shows its new size
  on('session.compact', async ($, e, next) => {
    const r = await next(e)
    if (e.agentId === undefined) {
      await update($, isCompacting, () => false)
      const s = await read($, snapshot)
      // A compaction a hook skipped has no size afterwards
      const after = 'tokensAfter' in r ? r.tokensAfter : undefined
      if (s && after !== undefined) await save($, { ...s, tokens: after })
    }
    return r
  })

  on('ui.render', { component: 'Pane', requestId: PANE }, async ($, e) => {
    const els = $.ui.resolve(e) as unknown as Els
    try {
      const t = await words($)
      const s = await read($, snapshot)
      if (s === null) return <els.Text dimColor>{t.waiting}</els.Text>
      await read($, tick)
      const look = await read($, mode)
      const upd = await read($, updateState)
      const view: View = {
        t,
        mode: look,
        now: await $.clock.now(),
        snapshot: s,
        system: await read($, system),
        sort: await read($, appSort),
        days: await read($, history),
        agents: (await read($, agentView)) ?? (await read($, agents)),
        rowLimit: await read($, agentRows),
        isCompacting: await read($, isCompacting),
        order: await read($, order),
        hidden: await read($, hidden),
        isCustomizing: await read($, isCustomizing),
        columns: e.props.bodyColumns || 31,
        seat: e.props.placement,
        isText: e.surface === 'terminal',
        version: VERSION,
        ...told(upd, t, TONE[look]),
      }
      const act: Actions = {
        compact: () => compact($),
        sort: key => sortApps($, key),
        // Frees the room taken by finished agents, and folds the list back
        clear: async () => {
          await setAgents($, list => list.filter(a => a.status === 'running'))
          await update($, agentRows, () => MAX_ROWS)
        },
        more: () => update($, agentRows, n => Math.max(MAX_ROWS, Number.isFinite(n) ? n : MAX_ROWS) + MORE_ROWS),
        less: () => update($, agentRows, () => MAX_ROWS),
        // A clean stop: no more tools or requests for this agent, it hands back
        // at its next step (a tool already running finishes)
        stop: id => patch($, id, a => (a.status === 'running' ? { ...a, isStopping: true } : a)),
        move: (key, by) => moveCard($, key, by),
        toggle: key => toggleCard($, key),
        customize: () => update($, isCustomizing, v => !v),
        // Started on a timer, the press returns at once
        check: () => void $.clock.after(0, () => void checkUpdate($, true).catch(() => undefined)),
        install: () => void $.clock.after(0, () => void runUpdate($).catch(() => undefined)),
      }

      const site = `${e.surface}\u0000`
      const seen = new Set<string>()
      const press: Press = (key, label, run, as = {}) => {
        const id = site + key
        const sig = JSON.stringify([label, as])
        const was = kept.get(id)
        const button =
          was?.look === sig ? (
            was.button
          ) : (
            <els.Button
              key={key}
              label={as.name ?? label}
              plain
              {...(as.isLit || as.color ? {} : { dimColor: true })}
              {...(as.color ? { hover: { underline: true } } : {})}
              onPress={() => kept.get(id)?.press()}
            >
              <els.Text size="caption" weight="medium" {...(as.color ? { color: as.color } : {})}>
                {label}
              </els.Text>
            </els.Button>
          )
        kept.set(id, { look: sig, button, press: run })
        seen.add(id)
        return button
      }
      const tree = drawPanel(els, view.isText ? typed(els, look) : drawn(els, look, t), view, act, press)
      // The buttons this drawing no longer has are let go
      for (const id of kept.keys()) if (id.startsWith(site) && !seen.has(id)) kept.delete(id)
      return tree
    } catch (err) {
      // Never a blank panel: what failed is said, and kept for a bug report
      const why = err instanceof Error ? err.message : String(err)
      const where = err instanceof Error ? (err.stack ?? '').split('\n').slice(0, 6).join(' | ') : ''
      await $.store.set('drawError', { at: await $.clock.now(), version: VERSION, why, where }).catch(() => undefined)
      const t = await words($).catch(() => undefined)
      return <els.Text dimColor>{t ? t.drawFailed(why) : `Conso could not draw this panel: ${why}`}</els.Text>
    }
  })

  // Live agents
  // An agent's launch and its first step arrive in either order: every write
  // merges into the list in one pass, never a duplicate
  on('agent.spawn', async ($, e, next) => {
    const r = await next(e)
    if (r.model !== undefined) {
      const now = await $.clock.now()
      const run: AgentRun = {
        id: r.agentId ?? e.tool_use_id,
        isLinked: r.agentId !== undefined,
        prompt: (e.prompt ?? '').slice(0, 200),
        usd: 0,
        description: e.description ?? '',
        type: e.subagentType || 'Agent',
        model: r.model,
        status: 'running',
        startedAt: now,
        steps: 0,
        outputTokens: 0,
      }
      await setAgents($, cur => {
        const seen = cur.find(a => a.id === run.id)
        // Already seen through its first step: just give it its name
        if (seen) {
          // Resumed (SendMessage, a teammate woken): it runs again from now
          const again = e.resume !== undefined && seen.status !== 'running'
          return cur.map(a =>
            a === seen
              ? { ...a, description: run.description, type: run.type, prompt: run.prompt, ...(again ? { status: 'running' as const, startedAt: now, endedAt: undefined, isStopping: false } : {}) }
              : a,
          )
        }
        return [...cur, run].slice(-50)
      })
    }
    return r
  })

  // An agent starts with its prompt: that is what links it to its launch, even
  // when several agents of the same model start together
  on('turn.start', async ($, e, next) => {
    const id = e.agentId
    if (id !== undefined) {
      const head = e.text.slice(0, 200)
      const now = await $.clock.now()
      await setAgents($, list => {
        // A finished agent that starts a turn again runs again
        const known = list.find(a => a.id === id)
        if (known) {
          return known.status === 'running'
            ? list
            : list.map(a => (a === known ? { ...a, status: 'running', startedAt: now, endedAt: undefined, isStopping: false } : a))
        }
        const spawn = list.find(a => !a.isLinked && a.status === 'running' && a.prompt === head)
        return spawn ? list.map(a => (a === spawn ? { ...a, id, isLinked: true } : a)) : list
      })
    }
    return next(e)
  })

  // Agents' steps only (the matcher wants an agentId): the main conversation's
  // replies stream straight through, without ever passing through Conso
  on('turn.step', { agentId: /./ }, async function* ($, e, next) {
    const id = e.agentId
    if (id === undefined) return yield* next(e)
    const now = await $.clock.now()
    // Unknown id here (launches are linked by their prompt at turn.start): an
    // agent the engine lists, otherwise an internal engine task (compaction,
    // memory) that does not belong in the card
    const list0 = await read($, agents)
    const known = list0.some(a => a.id === id)
    const info = known ? undefined : (await $.agent.list().catch(() => [])).find(a => a.id === id)
    if (!known && !info) return yield* next(e)
    // One write per step: linked or added, then counted
    const step = (a: AgentRun): AgentRun => (a.isStopping ? a : { ...a, model: e.model || a.model, effort: e.effort ?? a.effort, steps: a.steps + 1 })
    const list = await setAgents($, cur => {
      if (cur.some(a => a.id === id)) return cur.map(a => (a.id === id ? step(a) : a))
      // Known to the engine but not linked by its prompt: take a pending launch
      // of the same model
      const pending = cur.filter(a => !a.isLinked && a.status === 'running')
      const spawn = pending.find(a => a.model === e.model) ?? pending[0]
      if (spawn) return cur.map(a => (a === spawn ? step({ ...a, id, isLinked: true }) : a))
      const run: AgentRun = {
        id,
        isLinked: true,
        usd: 0,
        description: info?.description || info?.name || '',
        type: info?.type || 'Agent',
        model: e.model,
        effort: e.effort,
        status: 'running',
        startedAt: now,
        steps: 1,
        outputTokens: 0,
      }
      return [...cur, run].slice(-50)
    })
    // Stop requested: no new request, the agent hands back cleanly
    if (list.find(a => a.id === id)?.isStopping) {
      return {
        turnId: e.turnId,
        index: e.index,
        answer: 'Stopped from the Conso panel.',
        toolUses: [],
        stopReason: 'end_turn' as const,
        usage: null,
      }
    }
    const r = yield* next(e)
    const u = r.usage
    if (u) {
      const usd = costOf(u.model || e.model, u)
      await patch($, id, a => ({ ...a, outputTokens: a.outputTokens + u.output_tokens, usd: a.usd + usd }))
    }
    return r
  })

  on('tool.call', async ($, e, next) => {
    if (e.agentId !== undefined) {
      const id = e.agentId
      const run = (await read($, agents)).find(a => a.id === id)
      if (run?.isStopping) {
        return { deny: 'Stopped by the user from the Conso panel: finish now, without any further action.' }
      }
      // Written only when the tool changes: a run of Reads redraws nothing
      if (run && run.lastTool !== e.tool) await patch($, id, a => ({ ...a, lastTool: e.tool }))
    }
    return next(e)
  })

  on('turn.complete', async ($, e, next) => {
    if (e.agentId !== undefined) {
      const id = e.agentId
      const now = await $.clock.now()
      const status: AgentRun['status'] = e.reason === 'answer' ? 'done' : e.reason === 'aborted' ? 'aborted' : 'failed'
      await patch($, id, a => ({
        ...a,
        status: a.isStopping ? 'aborted' : status,
        isStopping: false,
        endedAt: now,
        lastTool: undefined,
      }))
    }
    return next(e)
  })

  on('session.measure', async ($, e, next) => {
    const now = await $.clock.now()
    const prev = await read($, snapshot)
    const measured = toSnapshot(e)
    // Only a reading that moved is new: the context or the cost changing
    // brings the same windows again, older than one read from Anthropic since
    const key = JSON.stringify(measured.limits)
    const isNewReading = measured.limits.length > 0 && key !== engineLimits
    if (measured.limits.length > 0) engineLimits = key
    const s =
      isNewReading || !prev
        ? { ...measured, limitsAt: measured.limits.length > 0 ? now : undefined }
        : { ...measured, limits: prev.limits, limitsAt: prev.limitsAt }
    await save($, s)
    await keepLimits($, s).catch(() => undefined)
    await tally($, s.usd).catch(() => undefined)
    return next(e)
  })

  // The terminal's bar only: the desktop app has the panel, and its band is
  // never asked for
  on('ui.render', { component: 'AbovePrompt', surface: 'terminal' }, async ($, e, next) => {
    const s = await read($, snapshot)
    if (e.props.hasSurvey || s === null || e.surface !== 'terminal') return next(e)

    const t = await words($)
    const now = await $.clock.now()
    barDrawnAt = now
    const { Box, Text } = $.ui.resolve(e)

    // One segment per figure, separated by a space
    const chip = (key: string, name: string, children: RenderChildren[]) => (
      <Box key={key} flexDirection="row" gap={1} marginRight={2}>
        <Text key="label" dimColor>
          {name}
        </Text>
        {children}
      </Box>
    )
    const CELLS = 10
    const meter = (p: number) => {
      const n = p <= 0 ? 0 : Math.max(1, Math.min(CELLS, Math.round((p * CELLS) / 100)))
      return (
        <Text key="meter">
          <Text color={heat(p)}>{'━'.repeat(n)}</Text>
          <Text color="subtle">{'━'.repeat(CELLS - n)}</Text>
        </Text>
      )
    }
    const limit = (key: string, name: string, l: Limit | undefined) => {
      if (!l) return null
      const reset = left(l.resetsAt, now, t)
      return chip(key, name, [
        meter(l.percentUsed),
        <Text key="pct" bold color={heat(l.percentUsed)}>
          {Math.round(l.percentUsed)}%
        </Text>,
        reset ? (
          <Text key="reset" dimColor>
            ↻ {reset}
          </Text>
        ) : null,
      ])
    }

    const parts = [
      s.usd !== undefined
        ? chip('cost', t.band.session, [
            <Text key="usd" bold>
              {dollars(s.usd)}
            </Text>,
          ])
        : null,
      limit('h5', t.band.h5, s.limits.find(l => l.kind === 'five_hour')),
      limit('w7', t.band.week, s.limits.find(l => l.kind === 'seven_day')),
      s.tokens !== undefined && s.window > 0
        ? chip('ctx', t.band.context, [
            meter((s.tokens / s.window) * 100),
            <Text key="tok">
              <Text bold color="suggestion">
                {tokens(s.tokens, t)}
              </Text>
              <Text dimColor> / {tokens(s.window, t)}</Text>
            </Text>,
          ])
        : null,
    ].filter(x => x !== null)

    if (parts.length === 0) return next(e)

    return (
      <Box flexDirection="row" flexWrap="wrap" columnGap={1} rowGap={0}>
        {parts}
      </Box>
    )
  })
}
