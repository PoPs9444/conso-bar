import { expect, test } from 'claude-code/testing'

import { VERSION } from '../hooks/register'

import { NOW, USAGE, clock, has, hold, look, onWindows, press, start } from './kit'

// What GitHub publishes; its answer may be changed along the way
const github = (on: any, version: string) => {
  const held = { version, status: 200 }
  on('http.fetch', () => ({ value: { ok: held.status === 200, status: held.status, headers: {}, text: JSON.stringify({ version: held.version }) } }))
  return held
}
const shell = (on: any, exitCode = 0) => {
  const ran: string[][] = []
  on('env.get', () => ({ value: undefined }))
  on('fs.exists', () => ({ value: false }))
  on('process.run', (_: unknown, e: { argv: string[] }) => {
    ran.push(e.argv)
    return { value: { exitCode, stdout: '', stderr: exitCode ? 'no network' : '' } }
  })
  return ran
}
const footer = async ($: any) => (await look($)).lines.find((l: string) => l.includes(`v${VERSION}`))

test('a newer version on GitHub: one line, the whole of it the button', async ($, on) => {
  github(on, '99.0.0')
  await start($, on)
  // The startup check runs 3 seconds after the session starts
  await clock.advance(3000)
  expect((await look($)).lines[0]).toBe('[●] ‹New version v99.0.0 · Update›')
  expect(await footer($)).toBe(`[●] v${VERSION} ‹Check› ‹Customize›`)
})

test('no line when GitHub has an older version', async ($, on) => {
  github(on, '0.0.1')
  await start($, on)
  await clock.advance(3000)
  expect(await has($, 'update')).toBe(undefined)
  expect(await footer($)).toBe(`[●] v${VERSION} · Up to date ‹Check› ‹Customize›`)
})

test('Check says it is checking, then up to date, or why it failed', async ($, on) => {
  const gh = github(on, '0.0.1')
  await start($, on)
  await press($, 'check-updates')
  await clock.advance(0)
  expect(await footer($)).toBe(`[Checking…] v${VERSION} · Checking… ‹Check› ‹Customize›`)
  await clock.advance(1200)
  expect(await footer($)).toBe(`[●] v${VERSION} · Up to date ‹Check› ‹Customize›`)
  gh.status = 503
  await press($, 'check-updates')
  await clock.advance(1200)
  const { lines } = await look($)
  expect(lines.slice(-2)).toEqual([`[●] v${VERSION} · Update check failed ‹Check› ‹Customize›`, 'GitHub answered 503'])
})

// GitHub out of reach while `isDown`; the check made at the start went through
const network = async ($: any, on: any) => {
  const net = { isDown: false, asked: 0 }
  on('http.fetch', () => {
    net.asked++
    return net.isDown ? { deny: 'getaddrinfo ENOTFOUND raw.githubusercontent.com' } : { value: { ok: true, status: 200, headers: {}, text: '{"version":"0.0.1"}' } }
  })
  await start($, on)
  await clock.advance(3000)
  net.isDown = true
  net.asked = 0
  return net
}

test('a connection that drops for a moment is asked again, and nothing is said', async ($, on) => {
  const net = await network($, on)
  await press($, 'check-updates')
  await clock.advance(0)
  expect(await footer($)).toContain('Checking…')
  net.isDown = false
  await clock.advance(2000)
  expect([net.asked, await footer($)]).toEqual([2, `[●] v${VERSION} · Up to date ‹Check› ‹Customize›`])
})

test('a connection that stays down is said in plain words, and checked again ten minutes later', async ($, on) => {
  const net = await network($, on)
  await press($, 'check-updates')
  await clock.advance(0)
  await clock.advance(2000)
  await clock.advance(5000)
  expect((await look($)).lines.slice(-2)).toEqual([
    `[●] v${VERSION} · Update check failed ‹Check› ‹Customize›`,
    'GitHub is out of reach. Check your connection, then try again.',
  ])
  net.isDown = false
  await clock.advance(600_000)
  expect([net.asked, await footer($)]).toEqual([4, `[●] v${VERSION} · Up to date ‹Check› ‹Customize›`])
})

test('Update installs in the background and posts nothing in the conversation', async ($, on) => {
  const commands: string[] = []
  github(on, '99.0.0')
  const ran = shell(on)
  on('command.run', (_: unknown, e: { command: string }) => {
    commands.push(e.command)
    return { text: '' }
  })
  on('ui.toast', () => ({ value: {} }))
  await start($, on)
  await clock.advance(3000)
  await press($, 'update')
  await clock.advance(0)
  // One script that finds Claude Code's command line, then its two commands
  const updates = ran.filter(a => a.join(' ').includes('plugin update'))
  expect(updates).toHaveLength(1)
  expect(updates[0]!.slice(0, 2)).toEqual(['sh', '-c'])
  expect(updates[0]![2]).toContain('"$c" plugin marketplace update conso-bar && "$c" plugin update conso-bar@conso-bar')
  expect(updates[0]![2]).toContain('/claude-code*/*/*/claude.app/Contents/MacOS/claude')
  // No /reload-plugins: the new version waits for the next conversation
  expect(commands).toEqual([])
  expect((await look($)).lines.slice(0, 2)).toEqual(['[●] v99.0.0 installed', 'Takes effect in your next conversation'])
})

test('a failed install says why, and can be tried again', async ($, on) => {
  const toasts: string[] = []
  github(on, '99.0.0')
  shell(on, 1)
  on('ui.toast', (_: unknown, e: { text: string }) => {
    toasts.push(e.text)
    return { value: {} }
  })
  await start($, on)
  await clock.advance(3000)
  await press($, 'update')
  await clock.advance(0)
  expect(toasts).toEqual(['Update failed: no network'])
  expect(await has($, 'update')).toBe('New version v99.0.0 · Update')
})

for (const [name, status] of [['an install', 'running'], ['a check', 'checking']] as const) {
  test(`${name} cut short by a reload does not stay busy`, async ($, on) => {
    const held = hold(on, 'update', { status, latest: '99.0.0' })
    await start($, on)
    expect(held.value).toMatchObject({ status: 'idle' })
    expect(await has($, 'update')).toBe('New version v99.0.0 · Update')
  })
}

test('once the new version runs, the panel is up to date, whatever the state was left at', async ($, on) => {
  hold(on, 'update', { status: 'done', latest: VERSION })
  await start($, on)
  const { lines } = await look($)
  expect(lines[0]!.startsWith('Limits')).toBe(true)
  expect(await footer($)).toBe(`[●] v${VERSION} · Up to date ‹Check› ‹Customize›`)
})

test('a version that comes out after an install is offered too', async ($, on) => {
  const gh = github(on, '99.0.0')
  hold(on, 'update', { status: 'done', latest: '99.0.0' })
  await start($, on)
  await clock.advance(3000)
  expect((await look($)).lines[0]).toBe('[●] v99.0.0 installed')
  gh.version = '99.1.0'
  await press($, 'check-updates')
  await clock.advance(1200)
  expect((await look($)).lines[0]).toBe('[●] ‹New version v99.1.0 · Update›')
})

test('another conversation sees the version already installed', async ($, on) => {
  github(on, '99.0.0')
  // Installed by another conversation after this one started
  await start($, on, { store: { installedVersion: { version: '99.0.0', at: NOW + 1 } } })
  await clock.advance(3000)
  expect((await look($)).lines[0]).toBe('[●] v99.0.0 installed')
})

test('an install that did not take offers Update again', async ($, on) => {
  github(on, '99.0.0')
  // Installed before Conso loaded here, yet the old version still runs. The
  // conversation itself is older: it was continued since
  await start($, on, { usage: { ...USAGE, startedAt: 10 }, store: { installedVersion: { version: '99.0.0', at: NOW - 1 } } })
  await clock.advance(3000)
  expect(await has($, 'update')).toBe('New version v99.0.0 · Update')
})

test('on Windows, Update finds Claude Code through PowerShell', async ($, on) => {
  github(on, '99.0.0')
  on('ui.toast', () => ({ value: {} }))
  const ran = onWindows(on)
  await start($, on)
  await clock.advance(3000)
  await press($, 'update')
  await clock.advance(0)
  const update = ran.find(a => a.join(' ').includes('plugin update'))!
  expect(update.slice(0, 3)).toEqual(['powershell', '-NoProfile', '-Command'])
  expect(update[3]).toContain('claude-code')
  expect(update[3]).toContain('& $c plugin update conso-bar@conso-bar')
})

test("Update says so when Claude Code's command line is nowhere", async ($, on) => {
  const toasts: string[] = []
  github(on, '99.0.0')
  on('ui.toast', (_: unknown, e: { text: string }) => {
    toasts.push(e.text)
    return { value: {} }
  })
  onWindows(on, { exitCode: 127 })
  await start($, on)
  await clock.advance(3000)
  await press($, 'update')
  await clock.advance(0)
  expect(toasts).toEqual(["Update failed: Claude Code's command line was not found"])
})
