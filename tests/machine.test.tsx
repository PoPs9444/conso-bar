import { expect, test } from 'claude-code/testing'

import { heat, heatOfDegrees } from '../hooks/color'
import { appOf, gpuShort, keepColors, parseGpuClients, parseLinux, parseMac, parseMacSensors, parseWindows, pickGpu, topApps } from '../hooks/system'

import { clock, look, macOut, onMac, onWindows, press, start } from './kit'

// ---- What each system's command prints, read

test('a Mac with no GPU clients to time keeps the GPU\'s own utilization', () => {
  const out = macOut(5000).split('@@').slice(0, 5).join('@@') + '@@\n'
  const { stats, gpuTimes } = parseMac(out)
  expect(gpuTimes).toBe(undefined)
  expect(stats.gpu).toBe(26)
})

test('macOS: CPU, GPU and memory as Activity Monitor counts it', () => {
  const { stats: s, procs, gpuTimes } = parseMac(macOut(5000))
  expect(s.cpu).toBe(25)
  expect(s.gpu).toBe(26)
  expect(s.gpuName).toBe('M4 Max')
  expect(Math.round(s.ramUsed! * 10) / 10).toBe(50.8)
  expect(s.ramTotal).toBe(64)
  expect(s.cores).toBe(16)
  expect(procs.map(p => p.app)).toEqual(['Claude', 'Claude', 'claude', 'Google Chrome', 'macOS', 'macOS'])
  expect(procs[0]!.ram).toBe(2)
  expect(gpuTimes?.get('0x1001')).toEqual({ pid: '101', time: 5000 })
})

test('a process belongs to its outermost app, the system\'s own to macOS', () => {
  expect(appOf('/Applications/Visual Studio Code.app/Contents/Frameworks/Code Helper.app/Contents/MacOS/Code Helper')).toBe('Visual Studio Code')
  expect(appOf('/usr/sbin/cfprefsd')).toBe('macOS')
  expect(appOf('/opt/homebrew/bin/node')).toBe('node')
  expect(appOf('kernel_task')).toBe('kernel_task')
})

test('the GPU\'s clients are read one by one', () => {
  const head = (id: string) => `+-o AGXDeviceUserClient  <class AGXDeviceUserClient, id ${id}\n`
  const clients = parseGpuClients(
    `${head('0xa')}"accumulatedGPUTime"=10\n"accumulatedGPUTime"=2\n"IOUserClientCreator" = "pid 7\n` +
      `${head('0xb')}"accumulatedGPUTime"=5\n"IOUserClientCreator" = "pid 7\n${head('0xc')}"accumulatedGPUTime"=3\n`,
  )
  // Client by client, never one total per process; one with no process is left out
  expect([...clients]).toEqual([
    ['0xa', { pid: '7', time: 12 }],
    ['0xb', { pid: '7', time: 5 }],
  ])
})

test('the top apps: one per app, in percent of the machine, never above its total', () => {
  const { stats, procs } = parseMac(macOut(0))
  const apps = topApps(procs, stats, new Map([['101', 20]]), 3)
  // Claude, its helpers and the claude CLI count as one app; 112% of one core out of 16
  expect(apps[0]).toEqual({ name: 'Claude', cpu: 7, gpu: 20, ram: 3.5 })
  expect(apps.map(a => a.name)).toEqual(['Claude', 'Google Chrome', 'macOS'])
  // 10 GB of processes at most fit in 6 GB in use: each app is scaled down
  const tight = topApps(procs, { ...stats, ramUsed: 6 })
  expect(Math.round(tight.reduce((s, a) => s + (a.ram ?? 0), 0) * 10) / 10).toBe(6)
  // No GPU figures per app: none shown
  expect(topApps(procs, stats)[0]!.gpu).toBe(undefined)
  // By one column: the top apps for that column
  expect(topApps(procs, stats, undefined, 2, 'ram').map(a => a.name)).toEqual(['Google Chrome', 'Claude'])
})

test('an app keeps its color while it stays among the top ones', () => {
  const shown = [{ name: 'Claude', color: 0 }, { name: 'Chrome', color: 1 }, { name: 'Xcode', color: 2 }]
  expect(keepColors(shown, [{ name: 'Xcode' }, { name: 'Safari' }, { name: 'Claude' }]).map(a => [a.name, a.color])).toEqual([
    ['Xcode', 2],
    ['Safari', 1],
    ['Claude', 0],
  ])
  expect(keepColors(undefined, [{ name: 'A' }, { name: 'B' }]).map(a => a.color)).toEqual([0, 1])
})

test('Linux: CPU from two samples, memory from MemAvailable, an NVIDIA GPU', () => {
  const { stats: s, procs } = parseLinux(`cpu  100 0 100 800 0 0 0 0 0 0
cpu  160 0 140 900 0 0 0 0 0 0
@@
MemTotal:       16384000 kB
MemAvailable:    4096000 kB
@@
8
@@
37, 66, NVIDIA GeForce RTX 4070
@@
  4242  12.5  1048576 firefox
`)
  // 100 busy ticks out of 200
  expect(s.cpu).toBe(50)
  expect(s.gpu).toBe(37)
  expect(s.gpuName).toBe('RTX 4070')
  expect(Math.round(s.ramUsed! * 10) / 10).toBe(11.7)
  expect(s.cores).toBe(8)
  // ps's %cpu on Linux is an average since start: memory only
  expect(procs).toEqual([{ pid: '4242', cpu: undefined, ram: 1, app: 'firefox' }])
})

test('Linux without a GPU tool: no GPU figure', () => {
  const { stats: s } = parseLinux('cpu 1 0 1 8 0 0 0 0\ncpu 2 0 2 9 0 0 0 0\n@@\nMemTotal: 1000 kB\nMemAvailable: 500 kB\n@@\n4\n@@\n')
  expect(s.gpu).toBe(undefined)
})

test('Windows: load, memory, the 3D engines, and each app\'s CPU, GPU and memory', () => {
  // Over 1.25 s: chrome gained 0.5 s of processor time (40% of one core), the
  // GPU counters gave pid 11 two engines; a name may hold a comma
  const { stats: s, procs, gpuByPid } = parseWindows(
    '12|16777216|8388608|12|33.5|1.25|11,chrome,0.5,2147483648;12,Code,0,1073741824;13,My, App,,1073741824|11=20.5;11=3;12=1E-05\r\n',
  )
  expect(s.cpu).toBe(12)
  expect(s.gpu).toBe(33.5)
  expect(s.ramUsed).toBe(8)
  expect(s.ramTotal).toBe(16)
  expect(procs.map(p => [p.app, p.cpu, p.ram])).toEqual([['chrome', 40, 2], ['Code', 0, 1], ['My, App', 0, 1]])
  expect([...(gpuByPid ?? [])]).toEqual([['11', 23.5], ['12', 1e-5]])
  const apps = topApps(procs, s, gpuByPid)
  expect(apps[0]).toMatchObject({ name: 'chrome', gpu: 23.5, ram: 2 })
  // 40% of one core out of 12
  expect(Math.round(apps[0]!.cpu! * 100) / 100).toBe(3.33)
  // The card's name, from the last field
  expect(parseWindows('12|16777216|8388608|12|33.5|1|11,chrome,0.5,2147483648||Intel(R) UHD Graphics 770;NVIDIA GeForce RTX 3080').stats.gpuName).toBe('RTX 3080')
  // No GPU counters on this machine: no GPU column
  expect(parseWindows('12|16777216|8388608|12||1|11,chrome,0.5,2147483648|').gpuByPid).toBeUndefined()
})

test('a graphics card goes by the name people use, the dedicated one first', () => {
  expect(gpuShort('NVIDIA GeForce RTX 3080')).toBe('RTX 3080')
  expect(gpuShort('NVIDIA GeForce RTX 4090 Laptop GPU')).toBe('RTX 4090 Laptop')
  expect(gpuShort('NVIDIA RTX A4000')).toBe('RTX A4000')
  expect(gpuShort('AMD Radeon RX 6800 XT')).toBe('RX 6800 XT')
  expect(gpuShort('AMD Radeon(TM) Graphics')).toBe('Radeon Graphics')
  expect(gpuShort('AMD Radeon 780M Graphics')).toBe('Radeon 780M')
  expect(gpuShort('Intel(R) Arc(TM) A770 Graphics')).toBe('Arc A770')
  expect(gpuShort('Intel(R) Iris(R) Xe Graphics')).toBe('Iris Xe Graphics')
  expect(gpuShort('Apple M4 Max')).toBe('M4 Max')
  expect(pickGpu(['Parsec Virtual Display Adapter', 'AMD Radeon(TM) Graphics', 'NVIDIA GeForce RTX 3080'])).toBe('RTX 3080')
  expect(pickGpu(['Intel(R) UHD Graphics 770', 'AMD Radeon RX 7900 XTX'])).toBe('RX 7900 XTX')
  expect(pickGpu(['Microsoft Basic Display Adapter'])).toBeUndefined()
  expect(pickGpu([''])).toBeUndefined()
})

test('a Mac\'s chip: its hottest die sensor, nothing from a sensor that cannot be right', () => {
  expect(parseMacSensors('PMU tdie1=58.2\nPMU tdie2=61.75\nPMU2 tdie3=60\nNAND CH0 temp=33\nPMU tcal=70')).toBe(61.75)
  expect(parseMacSensors('PMU tdie1=0\nPMU tdie2=180')).toBe(undefined)
  expect(parseMacSensors('')).toBe(undefined)
})

test('Linux and Windows temperatures: the processor\'s and the graphics card\'s own sensors', () => {
  const base = 'cpu 1 0 1 8 0 0 0 0\ncpu 2 0 2 9 0 0 0 0\n@@\nMemTotal: 1000 kB\nMemAvailable: 500 kB\n@@\n4\n@@\n'
  // NVIDIA's own figure first; the processor's from its sensor chip
  let s = parseLinux(`${base}37, 66, NVIDIA GeForce RTX 4070\n@@\n  1 0.0 100 init\n@@\nacpitz 27800\ncoretemp 54000\nnvme 38850\namdgpu 49000\n`).stats
  expect([s.cpuTemp, s.gpuTemp, s.gpuName]).toEqual([54, 66, 'RTX 4070'])
  // An AMD card: its sensor chip; an AMD processor: k10temp
  s = parseLinux(`${base}\n@@\n  1 0.0 100 init\n@@\nk10temp 61250\namdgpu 47000\n`).stats
  expect([s.cpuTemp, s.gpuTemp]).toEqual([61.25, 47])
  // No sensors at all
  s = parseLinux(`${base}\n@@\n  1 0.0 100 init\n@@\n`).stats
  expect([s.cpuTemp, s.gpuTemp]).toEqual([undefined, undefined])
  // Windows: the GPU through nvidia-smi, the processor never
  const win = '12|16777216|8388608|12|33.5|1|11,chrome,0.5,2147483648||NVIDIA GeForce RTX 3080'
  expect(parseWindows(`${win}|71\r\n`).stats.gpuTemp).toBe(71)
  expect(parseWindows(`${win}|\r\n`).stats.gpuTemp).toBe(undefined)
  expect(parseWindows(`${win}\r\n`).stats.cpuTemp).toBe(undefined)
})

// ---- The System card

const apps = async ($: any) => {
  const { lines } = await look($)
  const from = lines.findIndex((l: string) => l.startsWith('Apps '))
  return lines.slice(from + 1, lines.findIndex((l: string, i: number) => i > from && l.startsWith('[●] Other'))).map((l: string) => l.replace('[●] ', ''))
}

test("each app's share of the machine, in the color of its share", async ($, on) => {
  let gpu = 1e9
  onMac(on, { gpu: () => gpu })
  await start($, on)
  await clock.advance(500)
  expect(await apps($)).toEqual(['Claude 7% 3.5 GB', 'Google Chrome 3% 5 GB', 'macOS 1% 1.3 GB'])
  // The next reading comes as soon as the GPU can be measured: 0.52 s of GPU
  // time in the 2.6 s since, so Claude used 20% of the GPU, and so did the machine
  gpu += 0.52e9
  await clock.advance(2600)
  expect(await apps($)).toEqual(['Claude 7% 20% 3.5 GB', 'Google Chrome 3% 0% 5 GB', 'macOS 1% 0% 1.3 GB'])
  const { colorOf, lines } = await look($)
  expect(colorOf('7%')).toBe(heat(7))
  expect(colorOf('5 GB')).toBe(heat((5 / 64) * 100))
  expect(lines).toContain('[●] Other 14% 0% 41 GB')
  expect(lines[1]).toBe('[CPU 25%, 16 cores] [GPU 20%, M4 Max] [RAM 79%, 50.8 / 64 GB]')
})

test('the GPU never drops to 0% for want of a measure, and its column stays', async ($, on) => {
  let gpu = 1e9
  let client = '0x1001'
  onMac(on, { gpu: () => gpu, client: () => client })
  await start($, on)
  await clock.advance(500)
  gpu += 0.52e9
  await clock.advance(2600)
  expect((await apps($))[0]).toBe('Claude 7% 20% 3.5 GB')
  // Claude closes its GPU client and opens another, which has drawn 0.38 s
  client = '0x1003'
  gpu = 0.38e9
  // The regular reading 1.9 s later is too soon to measure: the last figures stay
  await clock.advance(1900)
  expect((await apps($))[0]).toBe('Claude 7% 20% 3.5 GB')
  // The next one measures over the 6.9 s since: Claude's share is its new
  // client's 0.38 s, not a drop to 0% for the client it closed
  await clock.advance(5000)
  expect((await apps($))[0]).toBe('Claude 7% 6% 3.5 GB')
})

test('CPU, GPU or RAM ranks the apps by that column; picked again, by all three', async ($, on) => {
  onMac(on)
  await start($, on)
  await clock.advance(500)
  const names = async () => (await apps($)).map((l: string) => l.split(/ \d/)[0])
  const dots = async () => (await look($)).svgs.filter((s: { alt: string }) => s.alt === '●').slice(0, 3).map((s: { source: string }) => /fill="(#[0-9a-f]{6})"/.exec(s.source)?.[1])
  expect(await names()).toEqual(['Claude', 'Google Chrome', 'macOS'])
  const [claude, chrome, mac] = await dots()
  await press($, 'sort-ram')
  expect(await names()).toEqual(['Google Chrome', 'Claude', 'macOS'])
  // The header itself is the button, marked on the column picked
  expect((await look($)).lines).toContain('Apps ‹CPU› ‹RAM ▾›')
  // Each app keeps its color though Chrome now comes first
  expect(await dots()).toEqual([chrome, claude, mac])
  await press($, 'sort-ram')
  expect(await names()).toEqual(['Claude', 'Google Chrome', 'macOS'])
})

test('on Windows, a column picked ranks the apps at once, from the last reading', async ($, on) => {
  const ran = onWindows(on)
  await start($, on)
  await clock.advance(500)
  const names = async () => (await apps($)).map((l: string) => l.split(' ')[0])
  // By all three: Discord, light on everything, is not among the top four
  expect(await names()).toEqual(['game', 'chrome', 'Code', 'svchost'])
  const readings = ran.length
  await press($, 'sort-gpu')
  // Its GPU share brings it in, with no new reading
  expect(await names()).toEqual(['game', 'Discord', 'chrome', 'Code'])
  expect(ran.length).toBe(readings)
})

test("the chip's temperature on the title's line, in the color of its heat", async ($, on) => {
  let chip = 63.4
  onMac(on, { sensors: () => `NAND CH0 temp=32\nPMU tdie1=${chip - 1.2}\nPMU tdie4=${chip}\nPMU tcal=51.9\ngas gauge battery=30` })
  await start($, on)
  await clock.advance(500)
  let seen = await look($)
  expect(seen.lines[0]).toBe('System [Temperature: Chip 63 °C] Chip 63 °C')
  expect(seen.colorOf('63 °C')).toBe(heatOfDegrees(63))
  chip = 101
  await clock.advance(5000)
  seen = await look($)
  expect(seen.colorOf('101 °C')).toBe(heat(100))
})

test('no temperature when the machine gives none', async ($, on) => {
  onMac(on)
  await start($, on)
  await clock.advance(500)
  expect((await look($)).lines[0]).toBe('System')
})

test('no reading of the machine while the panel is closed or the card hidden, one at once when it comes back', async ($, on) => {
  let isOpen = true
  on('ui.panes', () => ({ value: isOpen ? [{ id: 'conso', title: 'Conso', isShown: true, isFocused: false, isPlaced: true }] : [] }))
  const seen = onMac(on)
  await start($, on)
  await clock.advance(10_000)
  let reads = seen.reads
  expect(reads > 0).toBe(true)
  isOpen = false
  await clock.advance(20_000)
  expect(seen.reads).toBe(reads)
  isOpen = true
  await $.command.run({ command: 'conso' })
  await clock.advance(10)
  expect(seen.reads).toBe(reads + 1)
  await press($, 'customize')
  await press($, 'hide-system')
  reads = seen.reads
  await clock.advance(20_000)
  expect(seen.reads).toBe(reads)
  await press($, 'show-system')
  await clock.advance(10)
  expect(seen.reads).toBe(reads + 1)
})
