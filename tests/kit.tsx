import { mock } from 'claude-code/testing'

// What the tests share: a fake engine, and the panel read back as lines

export const NOW = Date.parse('2026-11-01T00:00:00Z')

export const USAGE = {
  startedAt: 0,
  context: { tokens: 107_000, window: 1_000_000, percent: 11 },
  rateLimits: [
    { kind: 'five_hour', percentUsed: 42, resetsAt: '2026-11-01T03:00:00Z' },
    { kind: 'seven_day', percentUsed: 61, resetsAt: '2026-11-05T00:00:00Z' },
  ],
  cost: { usd: 1.23 },
}

export let clock: ReturnType<typeof mock.clock>

// The store as the engine keeps it, each value with its version. `memory` holds
// what it holds; `meanwhile` runs once before the next write of a key, as
// another conversation writing in between. `isOld`: an engine with no versions;
// `hasVersions`: what the engine running these tests turned out to have
export type Memory = { values: Map<string, unknown>; meanwhile: Map<string, () => unknown>; hasVersions: boolean }
const remember = (on: any, first: Record<string, unknown> = {}, isOld = false): Memory => {
  const memory: Memory = { values: new Map(Object.entries(first)), meanwhile: new Map(), hasVersions: false }
  const versions = new Map<string, number>()
  const copy = (v: unknown) => (v === undefined ? undefined : JSON.parse(JSON.stringify(v)))
  const put = (key: string, value: unknown) => {
    memory.values.set(key, copy(value))
    versions.set(key, (versions.get(key) ?? 0) + 1)
  }
  on('store.get', (_: unknown, e: { key: string; isVersioned?: true }) => {
    const value = copy(memory.values.get(e.key))
    if (e.isVersioned) memory.hasVersions = true
    return e.isVersioned && !isOld ? { value, version: versions.get(e.key) ?? 0 } : { value }
  })
  on('store.set', (_: unknown, e: { key: string; value: unknown; ifVersion?: number }) => {
    const other = memory.meanwhile.get(e.key)
    if (other) {
      memory.meanwhile.delete(e.key)
      put(e.key, other())
    }
    if (e.ifVersion === undefined || isOld) return put(e.key, e.value), { value: undefined }
    const isSet = e.ifVersion === (versions.get(e.key) ?? 0)
    if (isSet) put(e.key, e.value)
    return { value: { isSet, version: versions.get(e.key) ?? 0 } }
  })
  on('store.delete', (_: unknown, e: { key: string }) => ({ value: void memory.values.delete(e.key) }))
  on('store.keys', () => ({ value: [...memory.values.keys()] }))
  return memory
}

type Options = { store?: Record<string, unknown>; usage?: unknown; id?: () => string; surface?: string; isOld?: boolean }
export const start = async ($: any, on: any, { store, usage = USAGE, id = () => 'session-test', surface = 'desktop', isOld }: Options = {}) => {
  clock = mock.clock(on, { now: NOW })
  const memory = remember(on, store, isOld)
  on('session.start', (_: unknown, e: { cwd: string }) => ({ cwd: e.cwd }))
  on('session.usage', () => ({ value: typeof usage === 'function' ? usage() : usage }))
  on('session.id', () => ({ value: id() }))
  on('session.measure', (_: unknown, e: { changed: string[] }) => ({ changed: e.changed }))
  on('command.register', () => ({ value: { command: 'conso' } }))
  on('ui.open', () => ({ value: { isPlaced: true } }))
  on('ui.render', ($: any, e: any) => {
    const { Text } = $.ui.resolve(e)
    return <Text>engine</Text>
  })
  await $.session.start({ cwd: '/', surface, isInteractive: true })
  return memory
}

export const pane = (props: Record<string, unknown> = {}, surface = 'desktop') =>
  ({
    plugin: 'conso-bar',
    component: 'Pane',
    requestId: 'conso',
    props: { title: 'Conso', isFocused: false, bodyColumns: 31, placement: 'dock', scroll: { offset: 0, bodyRows: 40 }, view: {}, ...props },
    surface,
  }) as never

export type Node = { type: string; props?: Record<string, any>; children?: (Node | string)[] }

export const textOf = (n: Node | string): string => (typeof n === 'string' ? n : (n.children ?? []).map(textOf).join(''))

// The panel as a person reads it, line by line: a drawing as [its alt text], a
// button as ‹its word›, what stands side by side joined by a space
export const linesOf = (n: Node | string): string[] => {
  if (typeof n === 'string') return [n]
  if (n.type === 'Svg') return [`[${n.props?.alt}]`]
  if (n.type === 'Button') return [`‹${textOf(n)}›`]
  if (n.type === 'Text') return [textOf(n)]
  const kids = (n.children ?? []).map(linesOf).filter(l => l.length > 0)
  if (n.props?.flexDirection === 'column') return kids.flat()
  return Array.from({ length: Math.max(0, ...kids.map(k => k.length)) }, (_, i) =>
    kids
      .map(k => k[i])
      .filter(x => x)
      .join(' '),
  )
}

export const nodesOf = (n: Node | string): Node[] => (typeof n === 'string' ? [] : [n, ...(n.children ?? []).flatMap(nodesOf)])

// Draws the panel once: its lines, and its nodes for what lines do not say
export const look = async ($: any, props: Record<string, unknown> = {}, surface = 'desktop') => {
  const ui = await $.ui.mount(pane(props, surface))
  const tree = (await ui.drawn()) as Node
  await ui.unmount()
  const nodes = nodesOf(tree)
  return {
    tree,
    lines: linesOf(tree),
    text: linesOf(tree).join('\n'),
    nodes,
    svgs: nodes.filter(n => n.type === 'Svg').map(n => ({ alt: String(n.props?.alt), source: String(n.props?.source) })),
    // The color a word is written in
    colorOf: (word: string) => nodes.find(n => n.type === 'Text' && textOf(n) === word)?.props?.color as string | undefined,
  }
}

export const press = async ($: any, key: string) => {
  const ui = await $.ui.mount(pane())
  await ui.press({ key })
  await ui.unmount()
}

export const has = async ($: any, key: string) => {
  const ui = await $.ui.mount(pane())
  const found = await ui.find({ key })
  await ui.unmount()
  return found?.text as string | undefined
}

// One value of the engine's state, kept as the engine would
export const hold = (on: any, key: string, first: unknown) => {
  const held = { value: first }
  let version = 1
  on('state.get', (_: unknown, e: { key: string }, next: (e: unknown) => unknown) => (e.key === key ? { value: { value: held.value, version } } : next(e)))
  on('state.set', (_: unknown, e: { key: string; value: unknown }, next: (e: unknown) => unknown) => {
    if (e.key !== key) return next(e)
    held.value = e.value
    version += 1
    return { value: { isSet: true, version } }
  })
  return held
}

// ---- Machines

// What the macOS command prints on an Apple M4 Max (trimmed)
const MAC_OUT = ` 18  7 75  10.27 17.75 15.56
@@
"Device Utilization %"=26
"model" = "Apple M4 Max"
@@
Mach Virtual Memory Statistics: (page size of 16384 bytes)
Pages active:                                1395742.
Pages wired down:                             389218.
Pages purgeable:                               26294.
Anonymous pages:                             2069093.
Pages occupied by compressor:                 899298.
@@
68719476736
16
`

// The processes and the GPU's clients that follow it; `gpu` is the GPU time of
// Claude's client, `client` that client's registry id
export const macOut = (gpu: number, client = '0x1001') => `${MAC_OUT}@@
  101  64.0  2097152 /Applications/Claude.app/Contents/MacOS/Claude
  102  32.0  1048576 /Applications/Claude.app/Contents/Frameworks/Claude Helper (Renderer).app/Contents/MacOS/Claude Helper (Renderer)
  103  16.0   524288 /Users/someone/Library/Application Support/Claude/claude-code/2.1.316/claude.app/Contents/MacOS/claude
  201  48.0  5242880 /Applications/Google Chrome.app/Contents/MacOS/Google Chrome
  301   8.0  1048576 /System/Library/CoreServices/WindowServer
  302   1.6   262144 /usr/libexec/logd
@@
+-o AGXDeviceUserClient  <class AGXDeviceUserClient, id ${client}
"accumulatedGPUTime"=${gpu}
"IOUserClientCreator" = "pid 101
+-o AGXDeviceUserClient  <class AGXDeviceUserClient, id 0x1002
"accumulatedGPUTime"=1000
"IOUserClientCreator" = "pid 301
`

type Run = { exitCode: number; stdout: string; stderr: string }
const no: Run = { exitCode: 1, stdout: '', stderr: '' }
const yes = (stdout: string): Run => ({ exitCode: 0, stdout, stderr: '' })

// `reads`: how many times the machine was measured
export const onMac = (on: any, { gpu = () => 1e9, client = () => '0x1001', sensors }: { gpu?: () => number; client?: () => string; sensors?: () => string } = {}) => {
  const seen = { reads: 0 }
  on('env.get', (_: unknown, e: { name: string }) => ({ value: e.name === 'HOME' ? '/Users/someone' : undefined }))
  on('fs.exists', () => ({ value: false }))
  on('process.run', (_: unknown, e: { argv: string[] }) => {
    if (e.argv.join(' ').includes('iostat')) {
      seen.reads++
      return { value: yes(macOut(gpu(), client())) }
    }
    return { value: e.argv[0] === 'osascript' && sensors ? yes(sensors()) : no }
  })
  return seen
}

export const onWindows = (on: any, update: Partial<Run> = {}) => {
  const ran: string[][] = []
  const out =
    '20|16777216|8388608|8|30|1|11,chrome,0.05,4294967296;12,Code,0.1,2147483648;13,svchost,0.02,1610612736;' +
    '14,game,0.4,1073741824;15,Discord,0,536870912|14=25;15=3;11=2\r\n'
  on('env.get', (_: unknown, e: { name: string }) => ({ value: e.name === 'APPDATA' ? 'C:\\Users\\x\\AppData\\Roaming' : undefined }))
  on('fs.exists', () => ({ value: false }))
  on('process.run', (_: unknown, e: { argv: string[] }) => {
    ran.push(e.argv)
    const script = e.argv.join(' ')
    if (script.includes('Get-Process')) return { value: yes(out) }
    if (script.includes('plugin update')) return { value: { ...yes(''), ...update } }
    return { value: no }
  })
  return ran
}
