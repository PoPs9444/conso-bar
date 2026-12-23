import { expect, test } from 'claude-code/testing'

import { heat } from '../hooks/color'
import { STRINGS } from '../hooks/i18n'

import { NOW, clock, has, hold, look, start } from './kit'

// ---- Language: English by default, Claude Code's own when it is set, else the
// Claude app's. Color mode: the Claude app's, which may follow the system's

type App = { setting?: string; locale?: string; mode?: string; os?: string; on?: 'mac' | 'linux' | 'windows' }
const open = async ($: any, on: any, app: App) => {
  const asked: string[][] = []
  // A read of one key is the read of the whole settings, projected
  on('settings.read', () => ({ value: app.setting === undefined ? {} : { language: app.setting } }))
  on('env.get', (_: unknown, e: { name: string }) => ({
    value: e.name === 'HOME' ? '/home/someone' : e.name === 'APPDATA' && app.on === 'windows' ? 'C:\\Users\\someone\\AppData\\Roaming' : undefined,
  }))
  on('fs.exists', (_: unknown, e: { path: string }) => ({ value: e.path === '/proc/stat' ? app.on === 'linux' : app.locale !== undefined || app.mode !== undefined }))
  on('process.run', (_: unknown, e: { argv: string[] }) => {
    if (!e.argv.join(' ').includes('userThemeMode')) return { value: { exitCode: 1, stdout: '', stderr: '' } }
    asked.push(e.argv)
    const lines = [app.locale && `locale=${app.locale}`, app.mode && `userThemeMode=${app.mode}`, `os=${app.os ?? 'Dark'}`].filter(Boolean)
    return { value: { exitCode: 0, stdout: `${lines.join('\n')}\n`, stderr: '' } }
  })
  await start($, on)
  return asked
}

test('English when nothing says otherwise', async ($, on) => {
  await open($, on, {})
  expect(await has($, 'compact')).toBe('Compact')
})

test('the Claude app in French: the panel in French, figures included', async ($, on) => {
  hold(on, 'agentRuns', [{ id: 'x', isLinked: true, usd: 0.21, description: 'Test', type: 'Explore', model: 'claude-opus-5-6', effort: 'high', status: 'running', startedAt: NOW, steps: 2, outputTokens: 128, lastTool: 'Bash' }])
  const asked = await open($, on, { locale: 'fr-FR' })
  const { lines } = await look($)
  expect(lines).toContain('Limites Session $1.23')
  expect(lines).toContain('Épuisée dans 2h 45min Épuisée dans 1j 22h')
  expect(lines).toContain('10,7% 107k / 1M tokens')
  expect(lines).toContain('Agents 1 en cours')
  expect(lines).toContain('Opus 5.6 · Effort élevé ‹Arrêter›')
  expect(lines).toContain('Bash · 2 étapes · 128 tokens $0.21')
  // Two keys of the app's settings, extracted by the system's own tool
  expect(asked[0]![2]).toContain('for k in locale userThemeMode; do v=$(plutil -extract $k raw')
})

test('on Windows, through PowerShell', async ($, on) => {
  const asked = await open($, on, { locale: 'es-ES', on: 'windows' })
  expect(await has($, 'compact')).toBe('Compactar')
  expect(asked[0]![0]).toBe('powershell')
})

test('on Linux, through sed', async ($, on) => {
  const asked = await open($, on, { locale: 'it-IT', on: 'linux' })
  expect(await has($, 'compact')).toBe('Compatta')
  expect(asked[0]!.slice(-1)).toEqual(['/home/someone/.config/Claude/config.json'])
})

test("Claude Code's language setting comes first", async ($, on) => {
  await open($, on, { setting: 'english', locale: 'fr-FR' })
  expect(await has($, 'compact')).toBe('Compact')
})

test('a language setting by name: Deutsch', async ($, on) => {
  await open($, on, { setting: 'Deutsch' })
  expect(await has($, 'compact')).toBe('Komprimieren')
})

test('a language Conso does not speak: English', async ($, on) => {
  await open($, on, { setting: 'japanese', locale: 'fr-FR' })
  expect(await has($, 'compact')).toBe('Compact')
})

test("the figures take the app's mode: its own, the system's, or colors that read on both", async ($, on) => {
  const app: App = { mode: 'system', os: 'Light' }
  await open($, on, app)
  const color = async () => (await look($)).colorOf('42%')
  expect(await color()).toBe(heat(42, 'light'))
  // Changed in the app: the panel follows within a minute
  app.mode = 'dark'
  await clock.advance(60_000)
  expect(await color()).toBe(heat(42, 'dark'))
  app.mode = undefined
  app.locale = 'en-US'
  await clock.advance(60_000)
  expect(await color()).toBe(heat(42, 'any'))
})

test('back on screen, the panel takes the colors the app has by then', async ($, on) => {
  const app: App = { mode: 'light' }
  let isPlaced = true
  on('ui.panes', () => ({ value: [{ id: 'conso', title: 'Conso', isPlaced }] }))
  const asked = await open($, on, app)
  const color = async () => (await look($)).colorOf('42%')
  isPlaced = false
  await clock.advance(5000)
  const before = asked.length
  app.mode = 'dark'
  await clock.advance(120_000)
  // Off screen, nothing is asked
  expect([asked.length, await color()]).toEqual([before, heat(42, 'light')])
  isPlaced = true
  await clock.advance(5000)
  expect(await color()).toBe(heat(42, 'dark'))
})

test('every language says everything', () => {
  const shape = (o: object): string => JSON.stringify(Object.entries(o).map(([k, v]) => [k, typeof v === 'object' && v && !Array.isArray(v) ? shape(v) : typeof v]).sort())
  for (const s of Object.values(STRINGS)) {
    expect(shape(s)).toBe(shape(STRINGS.en))
    expect(s.days.length).toBe(7)
  }
})
