import type { Mode } from '../types'

// Every color of the panel. Two palettes, tuned for the app's dark and light
// modes, and one that reads on both, for a surface that does not say its mode

// One scale for all that fills up: green at rest, then yellow and orange, red
// at the top. One stop every 10%, of even lightness within a palette
const SCALE: Record<Mode, readonly string[]> = {
  dark: ['#4bde81', '#56df7c', '#61e176', '#6be270', '#91df56', '#c3d529', '#ebbf00', '#f6a800', '#ff8e1e', '#ff7749', '#ff5b5b'],
  light: ['#008844', '#00883a', '#00882e', '#00881b', '#458100', '#6c7700', '#856b00', '#936200', '#a35500', '#ba3a00', '#c90c27'],
  any: ['#09b960', '#22b958', '#31b84f', '#3db846', '#67b320', '#97a600', '#bb9700', '#cf8c00', '#e67b00', '#f76837', '#ff5b5b'],
}

export type Tone = 'green' | 'red' | 'blue' | 'violet' | 'pink' | 'teal' | 'gold' | 'ink'
export const TONE: Record<Mode, Record<Tone, string>> = {
  dark: { green: '#54dd7d', red: '#ff6a6a', blue: '#6aaeff', violet: '#b196ff', pink: '#f47db9', teal: '#4bd7c9', gold: '#f2bf3f', ink: '#ececec' },
  light: { green: '#00893d', red: '#c52a35', blue: '#226fc3', violet: '#7657c1', pink: '#bc4b87', teal: '#00877d', gold: '#9a7400', ink: '#2b2b2b' },
  any: { green: '#22b95b', red: '#f05658', blue: '#4a94eb', violet: '#997be9', pink: '#db67a3', teal: '#09b3a6', gold: '#c69600', ink: '#8c8c8c' },
}

// Greys that sit on either background: the bare part of a bar or a ring, the
// cards' frame and fill
export const GREY = '#808080'
export const FRAME = 'rgba(128,128,128,0.24)'
export const FILL = 'rgba(128,128,128,0.08)'

const blend = (a: string, b: string, t: number) =>
  `#${[1, 3, 5]
    .map(i => {
      const [x, y] = [parseInt(a.slice(i, i + 2), 16), parseInt(b.slice(i, i + 2), 16)]
      return Math.round(x + (y - x) * t).toString(16).padStart(2, '0')
    })
    .join('')}`

// A percentage's color, from green to red
export const heat = (p: number, mode: Mode = 'any') => {
  const x = Math.min(100, Math.max(0, Number.isFinite(p) ? p : 0)) / 10
  const i = Math.min(9, Math.floor(x))
  return blend(SCALE[mode][i]!, SCALE[mode][i + 1]!, x - i)
}

// A temperature's color: green while the chip runs cool, yellow around 70 °C,
// red from 100 °C, where processors start to slow themselves down
export const heatOfDegrees = (c: number, mode: Mode = 'any') => heat(((c - 40) / 60) * 100, mode)

// What is painted rather than written may be livelier: on a light background,
// the colors that keep a small text readable would make a bar look dull
export const paint = (mode: Mode): Mode => (mode === 'light' ? 'any' : mode)

export const scaleStops = (mode: Mode) => SCALE[mode]
