import type { ElementTable, RenderElement } from 'claude-code'

import type { AgentRun, Mode } from '../types'

import { GREY, TONE, heat, heatOfDegrees, paint, scaleStops } from './color'
import type { Strings } from './i18n'

// What the panel draws rather than writes: rings, bars, small signs. As Svg
// where the surface has it, in characters in the terminal. Every drawing has a
// fixed height, so nothing moves while it loads, and an alt text: the desktop
// app shows none without one

export type Els = ElementTable<'desktop'>
export type Slice = { p: number; color: string }

export type Art = {
  // A ring cut into slices, a figure in its middle
  ring: (slices: readonly Slice[], text: string, color: string, alt: string) => RenderElement
  // A full-width bar filled to `p` percent, with a notch at `mark` percent
  meter: (p: number, alt: string, mark?: number) => RenderElement
  // One bar a day, its weekday under it, today last
  week: (days: readonly { p: number; letter: string }[], alt: string, isSlim?: boolean) => RenderElement
  status: (status: AgentRun['status'], alt: string) => RenderElement
  // A running time that counts on by itself
  clock: (ms: number, text: string, color: string) => RenderElement
  thermometer: (degrees: number, alt: string) => RenderElement
  dot: (color: string) => RenderElement
  wheel: (color: string, alt: string) => RenderElement
}

const FONT = "-apple-system, BlinkMacSystemFont, 'SF Pro Text', 'Segoe UI', Inter, system-ui, sans-serif"
export const esc = (t: string) => t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
const f = (n: number) => String(Math.round(n * 100) / 100)
const doc = (w: number | '100%', h: number, body: string) => `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}">${body}</svg>`

// ---- Drawings

const R = 25
const RING = 60
export const ringSvg = (slices: readonly Slice[], text: string, color: string) => {
  const c = 2 * Math.PI * R
  const at = RING / 2
  const base = `cx="${at}" cy="${at}" r="${R}" fill="none" stroke-width="6.5"`
  const drawn = slices.filter(s => s.p > 0)
  const gap = drawn.length > 1 ? 2 : 0
  let from = 0
  let body = `<circle ${base} stroke="${GREY}" stroke-opacity=".2"/>`
  for (const s of drawn) {
    const length = Math.min(c - from, (s.p / 100) * c)
    if (length <= 0) break
    body += `<circle ${base} stroke="${s.color}" stroke-dasharray="${f(Math.max(0.8, length - gap))} ${f(c)}" stroke-dashoffset="${f(-from)}" transform="rotate(-90 ${at} ${at})"/>`
    from += length
  }
  return doc(RING, RING, `${body}<text x="${at}" y="${at + 5}" text-anchor="middle" font-family="${FONT}" font-size="14" font-weight="650" fill="${color}">${esc(text)}</text>`)
}

// The scale spans the whole bar, so the fill shows it up to where it stops.
// The mark is cut out of the bar, a fine line in the gap
const BAR = 10
export const meterSvg = (p: number, mode: Mode, mark?: number) => {
  const stops = scaleStops(paint(mode))
    .map((s, i) => `<stop offset="${i * 10}%" stop-color="${s}"/>`)
    .join('')
  const x = mark === undefined ? undefined : Math.min(99, Math.max(1, mark))
  const cut = x === undefined ? '' : ` mask="url(#c)"`
  return doc(
    '100%',
    BAR,
    `<defs><linearGradient id="s" gradientUnits="userSpaceOnUse" x1="0" y1="0" x2="100%" y2="0">${stops}</linearGradient>` +
      `<mask id="f" maskUnits="userSpaceOnUse" x="0" y="0" width="100%" height="${BAR}"><svg x="${f(Math.min(100, Math.max(0, p)))}%" overflow="visible"><rect x="-4000" y="2" width="4000" height="6" rx="3" fill="#fff"/></svg></mask>` +
      (x === undefined
        ? ''
        : `<mask id="c" maskUnits="userSpaceOnUse" x="0" y="0" width="100%" height="${BAR}"><rect width="100%" height="${BAR}" fill="#fff"/><svg x="${f(x)}%" overflow="visible"><rect x="-3" width="6" height="${BAR}" fill="#000"/></svg></mask>`) +
      `</defs><g${cut}><rect y="2" width="100%" height="6" rx="3" fill="${GREY}" fill-opacity=".2"/>` +
      (p > 0 ? `<rect y="2" width="100%" height="6" rx="3" fill="url(#s)" mask="url(#f)"/>` : '') +
      `</g>` +
      (x === undefined ? '' : `<svg x="${f(x)}%" overflow="visible"><rect x="-1" width="2" height="${BAR}" rx="1" fill="${TONE[mode].ink}" fill-opacity=".8"/></svg>`),
  )
}

const TALL = 32
const WEEK_H = 47
export const weekSvg = (days: readonly { p: number; letter: string }[], mode: Mode, isSlim = false) => {
  const [wide, gap] = isSlim ? [9, 4] : [12, 6]
  const w = days.length * wide + (days.length - 1) * gap
  return {
    w,
    h: WEEK_H,
    svg: doc(
      w,
      WEEK_H,
      days
        .map((d, i) => {
          const x = i * (wide + gap)
          const h = Math.max(3, (d.p / 100) * TALL)
          const isToday = i === days.length - 1
          return (
            `<rect x="${x}" y="${f(TALL - h)}" width="${wide}" height="${f(h)}" rx="${f(Math.min(3, h / 2))}" fill="${d.p > 0 ? heat(d.p, paint(mode)) : GREY}" fill-opacity="${d.p > 0 ? (isToday ? 1 : 0.72) : 0.25}"/>` +
            `<text x="${x + wide / 2}" y="${WEEK_H - 3}" text-anchor="middle" font-family="${FONT}" font-size="10" font-weight="${isToday ? 700 : 500}" fill="${isToday ? TONE[mode].ink : GREY}">${esc(d.letter)}</text>`
          )
        })
        .join(''),
    ),
  }
}

// Running, a dot in a thin ring; done, a check mark; stopped or failed, a cross
export const statusSvg = (status: AgentRun['status'], mode: Mode) => {
  const { green, red } = TONE[mode]
  return doc(
    15,
    15,
    status === 'running'
      ? `<circle cx="7.5" cy="7.5" r="6.5" fill="none" stroke="${green}" stroke-opacity=".4" stroke-width="1.5"/><circle cx="7.5" cy="7.5" r="3.5" fill="${green}"/>`
      : status === 'done'
        ? `<circle cx="7.5" cy="7.5" r="7.2" fill="${GREY}" fill-opacity=".18"/><path d="M4.5 7.8 l2.1 2.1 l4 -4.5" fill="none" stroke="${GREY}" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/>`
        : `<circle cx="7.5" cy="7.5" r="7.2" fill="${red}" fill-opacity=".16"/><path d="M5 5 l5 5 M10 5 l-5 5" stroke="${red}" stroke-width="1.6" stroke-linecap="round"/>`,
  )
}

// A running time: each digit drawn with all its values, an animation showing
// the one of the moment, started at the time already gone by. The panel is not
// drawn again every second, so the buttons under the pointer stay steady. The
// layout changes at one minute and at each hour: the panel is drawn again then
const digit = (values: readonly string[], step: number, gone: number) => {
  const n = values.length
  const fine = (x: number) => String(Math.round(x * 1e5) / 1e5)
  return values
    .map((v, k) => {
      const [shown, times] =
        k === 0 ? ['inline;none', `0;${fine(1 / n)}`] : k === n - 1 ? ['none;inline', `0;${fine(k / n)}`] : ['none;inline;none', `0;${fine(k / n)};${fine((k + 1) / n)}`]
      return `<tspan display="none">${v}<animate attributeName="display" values="${shown}" keyTimes="${times}" calcMode="discrete" dur="${n * step}s" begin="-${fine(gone % (n * step))}s" repeatCount="indefinite"/></tspan>`
    })
    .join('')
}
const TENS = ['0', '1', '2', '3', '4', '5']
const UNITS = [...TENS, '6', '7', '8', '9']
// A leading ten that is zero is not written: 7s, 9min 05s
const LEAD = ['', '1', '2', '3', '4', '5']
export const running = (ms: number, u: Strings['units']) => {
  const s = Math.max(0, ms / 1000)
  if (s < 60) return `${digit(LEAD, 10, s)}${digit(UNITS, 1, s)}${esc(u.s)}`
  if (s < 3600) return `${digit(LEAD, 600, s)}${digit(UNITS, 60, s)}${esc(u.m)} ${digit(TENS, 10, s)}${digit(UNITS, 1, s)}${esc(u.s)}`
  return `${Math.floor(s / 3600)}${esc(u.h)} ${digit(TENS, 600, s)}${digit(UNITS, 60, s)}${esc(u.m)}`
}
const CLOCK_H = 17
export const clockSvg = (ms: number, text: string, color: string, u: Strings['units']) => {
  // As wide as its text: drawn again before it gains a digit (nextLayout)
  const w = Math.ceil([...text].reduce((n, ch) => n + (ch === ' ' ? 3.3 : ch === 'm' ? 10.8 : ch === 'i' ? 3.2 : 7.5), 1.5))
  return { w, svg: doc(w, CLOCK_H, `<text x="${w}" y="13" text-anchor="end" font-family="${FONT}" font-size="12" font-weight="500" font-variant-numeric="tabular-nums" fill="${color}">${running(ms, u)}</text>`) }
}

// A small thermometer filled up to how hot it runs
export const thermometerSvg = (degrees: number, mode: Mode) => {
  const color = heatOfDegrees(degrees, mode)
  const top = 9.5 - Math.min(1, Math.max(0.15, (degrees - 30) / 75)) * 7.5
  return doc(
    8,
    14,
    `<g fill="${GREY}" fill-opacity=".35"><rect x="2" y=".5" width="4" height="9.5" rx="2"/><circle cx="4" cy="10.5" r="3.2"/></g>` +
      `<g fill="${color}"><rect x="3.1" y="${f(top)}" width="1.8" height="${f(10.5 - top)}" rx=".9"/><circle cx="4" cy="10.5" r="2.1"/></g>`,
  )
}

export const dotSvg = (color: string) => doc(8, 8, `<circle cx="4" cy="4" r="3.5" fill="${color}"/>`)

export const wheelSvg = (color: string) =>
  doc(
    12,
    12,
    `<g transform="translate(6 6)"><circle r="4.5" fill="none" stroke="${GREY}" stroke-opacity=".25" stroke-width="1.6"/>` +
      `<circle r="4.5" fill="none" stroke="${color}" stroke-width="1.6" stroke-linecap="round" stroke-dasharray="9 30"><animateTransform attributeName="transform" type="rotate" from="0" to="360" dur=".8s" repeatCount="indefinite"/></circle></g>`,
  )

export const drawn = (els: Els, mode: Mode, t: Strings): Art => ({
  ring: (slices, text, color, alt) => <els.Svg source={ringSvg(slices, text, color)} alt={alt} width={RING} height={RING} />,
  meter: (p, alt, mark) => <els.Svg source={meterSvg(p, mode, mark)} alt={alt} height={BAR} />,
  week: (days, alt, isSlim) => {
    const d = weekSvg(days, mode, isSlim)
    return <els.Svg source={d.svg} alt={alt} width={d.w} height={d.h} />
  },
  status: (status, alt) => <els.Svg source={statusSvg(status, mode)} alt={alt} width={15} height={15} />,
  clock: (ms, text, color) => {
    const d = clockSvg(ms, text, color, t.units)
    return <els.Svg source={d.svg} alt={text} width={d.w} height={CLOCK_H} />
  },
  thermometer: (degrees, alt) => <els.Svg source={thermometerSvg(degrees, mode)} alt={alt} width={8} height={14} />,
  dot: color => <els.Svg source={dotSvg(color)} alt="●" width={8} height={8} />,
  wheel: (color, alt) => <els.Svg source={wheelSvg(color)} alt={alt} width={12} height={12} />,
})

// ---- The same in characters, for a surface with no Svg

const CELLS = 24
const BLOCKS = '▁▂▃▄▅▆▇█'
export const typed = (els: Els, mode: Mode): Art => ({
  ring: (_, text, color) => (
    <els.Text weight="semibold" color={color}>
      {text}
    </els.Text>
  ),
  meter: (p, _, mark) => {
    const on = p <= 0 ? 0 : Math.max(1, Math.min(CELLS, Math.round((p * CELLS) / 100)))
    const at = mark === undefined ? -1 : Math.min(CELLS - 1, Math.floor((mark * CELLS) / 100))
    const cell = (i: number) => (i === at ? '╋' : '━')
    const run = (from: number, to: number) => Array.from({ length: to - from }, (_x, i) => cell(from + i)).join('')
    return (
      <els.Text>
        <els.Text color={heat(p, mode)}>{run(0, on)}</els.Text>
        <els.Text color="subtle">{run(on, CELLS)}</els.Text>
      </els.Text>
    )
  },
  week: days => (
    <els.Text>
      {days.map(d => (
        <els.Text color={d.p > 0 ? heat(d.p, mode) : 'subtle'}>{`${BLOCKS[Math.min(7, Math.floor((d.p / 100) * 7.99))]} `}</els.Text>
      ))}
    </els.Text>
  ),
  status: status => <els.Text color={status === 'running' ? 'success' : status === 'done' ? 'subtle' : 'error'}>{status === 'running' ? '●' : status === 'done' ? '✓' : '✕'}</els.Text>,
  clock: (_, text, color) => <els.Text color={color}>{text}</els.Text>,
  thermometer: () => <els.Text color="subtle">°</els.Text>,
  dot: color => <els.Text color={color}>●</els.Text>,
  wheel: color => <els.Text color={color}>…</els.Text>,
})
