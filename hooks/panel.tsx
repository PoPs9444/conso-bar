import type { RenderChildren, RenderElement } from 'claude-code'

import type { AgentRun, AppLoad, AppSort, CardKey, Day, Limit, Mode, Snapshot, SystemStats } from '../types'

import { agentRowsOf, effortParts, modelColor, modelName, toolName } from './agents'
import type { Art, Els } from './art'
import { FILL, FRAME, GREY, TONE, heat, heatOfDegrees, paint } from './color'
import { ahead, dollars, duration, gb, left, num, pct, tokens } from './format'
import type { Strings } from './i18n'
import { KINDS, elapsed, forecast } from './limits'

// The panel's layout. The words are the app's own text, in its font and its
// colors, cut with an ellipsis where they run out of room; art.tsx draws the
// rest. Nothing here touches the engine: what to show comes in as `v`, what a
// press does as `act`

export type View = {
  t: Strings
  mode: Mode
  now: number
  snapshot: Snapshot
  system: SystemStats | null
  sort: AppSort | null
  days: readonly Day[]
  agents: readonly AgentRun[]
  rowLimit: number
  isCompacting: boolean
  order: readonly CardKey[]
  hidden: readonly CardKey[]
  isCustomizing: boolean
  // cells across, and where the app seated the panel
  columns: number
  seat: string
  // a terminal: every figure one size, every width in whole characters
  isText: boolean
  version: string
  // a newer version to install, on its way or installed, and the footer's word
  banner?: { kind: 'offer' | 'running' | 'done'; text: string; note?: string }
  footer: { text: string; color?: string; reason?: string; isBusy?: boolean }
}

export type Actions = {
  compact: () => unknown
  sort: (key: AppSort) => unknown
  clear: () => unknown
  more: () => unknown
  less: () => unknown
  stop: (id: string) => unknown
  move: (key: CardKey, by: -1 | 1) => unknown
  toggle: (key: CardKey) => unknown
  customize: () => unknown
  check: () => unknown
  install: () => unknown
}

// A button's look: quiet until pointed at, unless it is lit or has a color
export type Look = { isLit?: boolean; color?: string; name?: string }
export type Press = (key: string, label: string, press: () => unknown, look?: Look) => RenderElement

// Lowers a small text beside a large figure to the same line
const ON_LINE = 0.3

const APP_TONES = ['blue', 'violet', 'pink', 'teal'] as const

// Cells a column of cards needs to stand beside another, and the most it takes
// in the whole window
const COLUMN = 34
const WIDEST = 48
// Each card's height, roughly, to share them out between columns
const HEIGHT: Record<Exclude<CardKey, 'agents'>, number> = { system: 28, limits: 13, context: 9, history: 10 }

export const drawPanel = (els: Els, art: Art, v: View, act: Actions, press: Press): RenderElement => {
  const { Box, Text } = els
  const { t, mode, now } = v
  const tone = TONE[mode]
  // The narrowest the app lets the panel get
  const isSlim = v.isText || v.columns < 28
  // Room between two things side by side
  const near = v.isText ? 1 : 0.6
  // A button's own padding, taken back so its word ends on the card's edge
  const own = v.isText ? 0 : -0.69

  // ---- Pieces every card is made of

  const card = (key: string, children: RenderChildren, look: { borderColor?: string; backgroundColor?: string } = {}) => (
    <Box
      key={key}
      flexDirection="column"
      borderStyle="round"
      {...(v.isText ? { paddingX: 1, borderColor: 'subtle' } : { gap: 'xs' as const, paddingX: 'lg' as const, paddingY: 'md' as const, borderColor: FRAME, backgroundColor: FILL, ...look })}
    >
      {children}
    </Box>
  )
  const quiet = (text: string) => (
    <Text size="caption" dimColor wrap="truncate-end">
      {text}
    </Text>
  )
  // What may run out of room: it shrinks, and its text ends in an ellipsis
  const room = (children: RenderChildren) => (
    <Box flexGrow={1} flexShrink={1} minWidth={0}>
      {children}
    </Box>
  )
  const flush = (button: RenderElement) => (
    <Box flexShrink={0} marginRight={own}>
      {button}
    </Box>
  )
  const head = (title: string, aside: RenderChildren) => (
    <Box height={1} justifyContent="space-between" alignItems="center" columnGap={1}>
      <Text size="footnote" weight="semibold" wrap="truncate-end">
        {title}
      </Text>
      {aside}
    </Box>
  )
  // A name and its figure, at the end of a title's line
  const fact = (name: string, value: string, color?: string) => (
    <Box flexShrink={0} columnGap={near} alignItems="center">
      {quiet(name)}
      <Text size="caption" weight="semibold" tabular {...(color ? { color } : {})}>
        {value}
      </Text>
    </Box>
  )
  const large = (text: string, color: string) => (
    <Box flexShrink={0}>
      <Text size="title" weight="semibold" tabular color={color}>
        {text}
      </Text>
    </Box>
  )
  // A figure, what goes with it at the other end of its line, and its bar
  const gauge = (percent: number, text: string, aside: string, alt: string, mark?: number) => (
    <Box flexDirection="column">
      <Box justifyContent="space-between" alignItems="flex-end" columnGap={near}>
        {large(text, heat(percent, mode))}
        <Box flexShrink={1} minWidth={0} marginBottom={ON_LINE}>
          {quiet(aside)}
        </Box>
      </Box>
      {art.meter(percent, alt, mark)}
    </Box>
  )

  // ---- The machine: three rings cut by app, then those apps in a table

  const systemCard = (s: SystemStats) => {
    const share = { cpu: (a: AppLoad) => a.cpu, gpu: (a: AppLoad) => a.gpu, ram: (a: AppLoad) => (a.ram !== undefined && s.ramTotal ? (a.ram / s.ramTotal) * 100 : undefined) }
    const sum = (xs: (number | undefined)[]) => xs.reduce<number>((n, x) => n + (x ?? 0), 0)
    const by = (a: AppLoad, key: AppSort) => a[key] ?? -1
    // Ranked again right away when the column changes; each app keeps its color
    const apps = v.sort ? [...(s.apps ?? [])].sort((x, y) => by(y, v.sort!) - by(x, v.sort!)) : (s.apps ?? [])
    const colorOf = (a: AppLoad, i: number) => TONE[paint(mode)][APP_TONES[(a.color ?? i) % APP_TONES.length]!]
    const parts = [
      { key: 'cpu' as const, name: 'CPU', p: s.cpu, detail: s.cores ? t.cores(s.cores) : t.na },
      { key: 'gpu' as const, name: 'GPU', p: s.gpu, detail: s.gpu === undefined ? t.na : (s.gpuName ?? '') },
      {
        key: 'ram' as const,
        name: 'RAM',
        p: s.ramUsed !== undefined && s.ramTotal ? (s.ramUsed / s.ramTotal) * 100 : undefined,
        detail: s.ramUsed !== undefined && s.ramTotal ? `${gb(s.ramUsed, t)}${isSlim ? '' : ` / ${gb(s.ramTotal, t)}`} ${t.gb}` : t.na,
      },
    ].map(r => ({ ...r, isSplit: r.p !== undefined && apps.some(a => share[r.key](a) !== undefined) }))

    const ring = (r: (typeof parts)[number]) => {
      const color = r.p === undefined ? GREY : heat(r.p, mode)
      const slices = r.isSplit ? apps.map((a, i) => ({ p: share[r.key](a) ?? 0, color: colorOf(a, i) })) : []
      const rest = Math.max(0, (r.p ?? 0) - sum(slices.map(x => x.p)))
      return (
        <Box key={r.key} flexDirection="column" alignItems="center" width="33%" flexShrink={1} minWidth={0}>
          {art.ring([...slices, { p: rest, color: r.isSplit ? GREY : color }], r.p === undefined ? '—' : pct(r.p), color, `${r.name} ${r.p === undefined ? t.na : pct(r.p)}, ${r.detail}`)}
          <Text size="caption" weight="semibold">
            {r.name}
          </Text>
          {quiet(r.detail)}
        </Box>
      )
    }

    const columns = parts.filter(r => r.isSplit)
    const cell = (key: AppSort, children: RenderChildren) => (
      <Box key={key} width={key === 'ram' ? (v.isText ? 8 : 5.9) : v.isText ? 5 : 4} flexShrink={0} justifyContent="flex-end">
        {children}
      </Box>
    )
    const amount = (key: AppSort, n: number | undefined) => (n === undefined ? '—' : key === 'ram' ? `${gb(n, t)} ${t.gb}` : pct(n))
    const row = (key: string, name: string, color: string, figures: (key: AppSort) => { text: string; color?: string }, isRest = false) => (
      <Box key={key} columnGap={v.isText ? 1 : 0.7} alignItems="center">
        {art.dot(color)}
        {room(isRest ? quiet(name) : <Text size="caption" wrap="truncate-end">{name}</Text>)}
        {columns.map(c => {
          const x = figures(c.key)
          return cell(
            c.key,
            <Text size="caption" weight={isRest ? 'regular' : 'medium'} tabular wrap="truncate-end" {...(x.color ? { color: x.color } : { dimColor: true })}>
              {x.text}
            </Text>,
          )
        })}
      </Box>
    )
    const temps = [
      { name: t.chip, c: s.chipTemp },
      { name: 'CPU', c: s.cpuTemp },
      { name: 'GPU', c: s.gpuTemp },
    ].flatMap(x => (x.c === undefined ? [] : [{ name: x.name, c: Math.round(x.c) }]))

    return card('system', [
      head(
        t.cards.system,
        temps.length > 0 ? (
          <Box flexShrink={0} columnGap={near} alignItems="center">
            {art.thermometer(Math.max(...temps.map(x => x.c)), `${t.temperature}: ${temps.map(x => `${x.name} ${x.c} °C`).join(', ')}`)}
            {temps.map(x => fact(x.name, `${x.c} °C`, heatOfDegrees(x.c, mode)))}
          </Box>
        ) : null,
      ),
      <Box key="rings" justifyContent="space-between">
        {parts.map(ring)}
      </Box>,
      columns.length > 0 ? (
        <Box key="apps" flexDirection="column" gap={0.3} marginTop={0.4}>
          <Box columnGap={v.isText ? 1 : 0.7} alignItems="center">
            {room(quiet(t.apps))}
            {columns.map(c =>
              cell(
                c.key,
                // One column alone ranks nothing
                columns.length > 1 ? flush(press(`sort-${c.key}`, v.sort === c.key ? `${c.name} ▾` : c.name, () => act.sort(c.key), { isLit: v.sort === c.key })) : quiet(c.name),
              ),
            )}
          </Box>
          {apps.map((a, i) =>
            row(`app-${a.name}`, a.name, colorOf(a, i), key => {
              const p = share[key](a)
              return p === undefined ? { text: '—' } : { text: amount(key, a[key]), color: heat(p, mode) }
            }),
          )}
          {row(
            'rest',
            t.other,
            GREY,
            key => {
              const whole = key === 'ram' ? s.ramUsed : s[key]
              return { text: amount(key, whole === undefined ? undefined : Math.max(0, whole - sum(apps.map(a => a[key])))) }
            },
            true,
          )}
        </Box>
      ) : null,
    ])
  }

  // ---- The plan's limits: what is used, the time to the reset, where it leads

  const limitsCard = () => {
    const limits = KINDS.flatMap(kind => {
      const l = v.snapshot.limits.find(x => x.kind === kind)
      return l ? [{ kind, l }] : []
    })
    const { usd } = v.snapshot
    if (limits.length === 0) return usd === undefined ? null : card('limits', head(t.session, <Text size="footnote" weight="semibold" tabular color={tone.gold}>{dollars(usd)}</Text>))
    const told = (l: Limit) => {
      const f = forecast(l, now)
      return !f
        ? undefined
        : f.kind === 'reached'
          ? { text: t.reached, color: heat(100, mode), isEarly: false }
          : f.kind === 'out'
            ? { text: t.runsOut(ahead(f.ms, t)), color: heat(100, mode), isEarly: false }
            : f.kind === 'reset'
              ? { text: t.atReset(Math.round(f.percent)), color: heat(f.percent, mode), isEarly: false }
              : { text: t.forecastIn(ahead(f.ms, t)), color: undefined, isEarly: true }
    }
    return card('limits', [
      head(t.cards.limits, usd === undefined ? null : fact(t.session, dollars(usd), tone.gold)),
      <Box key="limits" columnGap={2}>
        {limits.map(({ kind, l }) => {
          const next = told(l)
          return (
            <Box key={kind} flexDirection="column" flexGrow={1} flexShrink={1} width="50%" minWidth={0}>
              <Text size="caption" weight="medium" wrap="truncate-end">
                {t.limitNames[kind]}
              </Text>
              {gauge(l.percentUsed, pct(l.percentUsed), left(l.resetsAt, now, t), `${t.limitNames[kind]}: ${pct(l.percentUsed)}`, next?.isEarly ? undefined : elapsed(l, now))}
              {next ? (
                <Box marginTop={0.2}>
                  <Text size="caption" weight="medium" wrap="truncate-end" {...(next.color ? { color: next.color } : { dimColor: true })}>
                    {next.text}
                  </Text>
                </Box>
              ) : null}
            </Box>
          )
        })}
      </Box>,
    ])
  }

  // ---- The context window

  const contextCard = () => {
    const { tokens: used, window } = v.snapshot
    if (used === undefined || window <= 0) return null
    const p = (used / window) * 100
    return card('context', [
      head(t.cards.context, flush(press('compact', v.isCompacting ? t.compacting : t.compact, act.compact))),
      gauge(p, `${num(p, 1, t)}%`, `${tokens(used, t)} / ${tokens(window, t)} ${t.tokens}`, `${t.cards.context}: ${num(p, 1, t)}%`),
    ])
  }

  // ---- What the days cost, each next to the week's biggest

  const historyCard = () => {
    if (v.days.length === 0) return null
    const today = v.days[v.days.length - 1]!
    const top = Math.max(...v.days.map(d => d.usd), 0.01)
    const week = v.days.reduce((n, d) => n + d.usd, 0)
    const letter = (d: Day) => t.days[new Date(`${d.date}T12:00:00`).getDay()] ?? ''
    return card('history', [
      head(t.cards.history, fact(t.week, dollars(week))),
      <Box key="days" justifyContent="space-between" alignItems="flex-end" columnGap={1}>
        <Box flexDirection="column" flexShrink={1} minWidth={0}>
          {large(dollars(today.usd), heat((today.usd / top) * 100, mode))}
          {quiet(t.today)}
        </Box>
        <Box flexShrink={0}>
          {art.week(
            v.days.map(d => ({ p: (d.usd / top) * 100, letter: letter(d) })),
            v.days.map(d => `${d.date}: ${dollars(d.usd)}`).join(', '),
            isSlim,
          )}
        </Box>
      </Box>,
    ])
  }

  // ---- The agents, live

  const agentsCard = () => {
    const list = agentRowsOf(v.agents, now, v.rowLimit)
    const count = list.running > 0 ? <Text size="caption" weight="medium" color={tone.green}>{t.running(list.running)}</Text> : list.finished > 0 ? quiet(t.finished(list.finished)) : null
    const agent = (a: AgentRun) => {
      const isRunning = a.status === 'running'
      const time = duration((a.endedAt ?? now) - a.startedAt, t)
      const state = a.isStopping ? t.status.stopping : isRunning ? t.status.running : t.status[a.status]
      const effort = effortParts(a.effort, t, mode)
      const model = modelName(a.model) || a.type
      const color = modelColor(a.model, mode)
      // The level matters more than the word "effort": in a narrow panel, beside
      // Stop, a long one goes without
      const word = effort?.word && isRunning && v.columns < 36 && `${model}${effort.word}${effort.level}`.length > 22 ? undefined : effort?.word
      // Stopped or failed is said, done is only shown: the check mark is enough
      const isCut = a.status === 'failed' || a.status === 'aborted' || a.isStopping
      const activity = [a.lastTool ? toolName(a.lastTool) : '', `${a.steps} ${t.step(a.steps)}`, a.outputTokens > 0 ? `${tokens(a.outputTokens, t)} ${t.tokens}` : ''].filter(Boolean)
      // A finished agent steps back: its colors at rest, two lines instead of three
      const rest = isRunning ? {} : { dimColor: true }
      const cost = a.usd > 0 && (
        <Box flexShrink={0}>
          <Text size="caption" weight="medium" tabular color={tone.gold} {...rest}>
            {dollars(a.usd)}
          </Text>
        </Box>
      )
      return (
        <Box key={a.id} alignItems="flex-start" columnGap={0.9}>
          <Box flexShrink={0} marginTop={0.1}>
            {art.status(a.status, state)}
          </Box>
          <Box flexDirection="column" flexGrow={1} flexShrink={1} minWidth={0}>
            <Box alignItems="center" columnGap={near}>
              {room(
                <Text size="footnote" weight="semibold" wrap="truncate-end" {...rest}>
                  {(a.description || a.type).replace(/\s+/g, ' ')}
                </Text>,
              )}
              <Box flexShrink={0}>{isRunning ? art.clock(now - a.startedAt, time, tone.green) : quiet(time)}</Box>
            </Box>
            <Box height={isRunning ? 1 : 0.9} alignItems="center" columnGap={near}>
              {room(
                <Text size="caption" wrap="truncate-end" {...rest}>
                  {isCut ? <Text color={tone.red}>{state}</Text> : null}
                  {isCut ? <Text dimColor> · </Text> : null}
                  <Text weight="semibold" {...(color ? { color } : {})} {...rest}>
                    {model}
                  </Text>
                  {effort ? <Text dimColor> · </Text> : null}
                  {word && t.effort.isWordFirst ? `${word} ` : null}
                  {effort ? (
                    <Text weight="medium" {...(effort.color ? { color: effort.color } : {})} {...rest}>
                      {effort.level}
                    </Text>
                  ) : null}
                  {word && !t.effort.isWordFirst ? ` ${word}` : null}
                </Text>,
              )}
              {isRunning ? (a.isStopping ? null : flush(press(`stop-${a.id}`, t.stop, () => act.stop(a.id)))) : cost || null}
            </Box>
            {isRunning ? (
              <Box alignItems="center" columnGap={near}>
                {room(quiet(activity.join(' · ')))}
                {cost || null}
              </Box>
            ) : null}
          </Box>
        </Box>
      )
    }
    return card('agents', [
      <Box key="head" height={1} alignItems="center" columnGap={1}>
        <Text size="footnote" weight="semibold">
          {t.cards.agents}
        </Text>
        {room(count)}
        {list.finished > 0 ? flush(press('clear', t.clear, act.clear)) : null}
      </Box>,
      list.rows.length === 0 ? (
        quiet(t.noAgents)
      ) : (
        <Box key="list" flexDirection="column" gap="sm">
          {list.rows.map(a => {
            // A row that cannot be drawn is left out, never the whole card
            try {
              return agent(a)
            } catch {
              return null
            }
          })}
        </Box>
      ),
      list.more > 0 || list.canLess ? (
        <Box key="more" alignItems="center" columnGap={near}>
          {room(list.more > 0 ? quiet(t.moreAgents(list.more)) : null)}
          {list.canLess ? flush(press('agents-less', t.showLess, act.less)) : null}
          {list.more > 0 ? flush(press('agents-more', t.showMore, act.more)) : null}
        </Box>
      ) : null,
    ])
  }

  // ---- The cards in the person's order, a card that fails left out

  const draw: Record<CardKey, () => RenderElement | null> = {
    system: () => (v.system ? systemCard(v.system) : null),
    limits: limitsCard,
    context: contextCard,
    history: historyCard,
    agents: agentsCard,
  }
  const cards = v.order
    .filter(key => !v.hidden.includes(key))
    .flatMap(key => {
      try {
        const drawn = draw[key]()
        return drawn ? [{ key, drawn }] : []
      } catch {
        return []
      }
    })

  // Room for it, the cards stand in two or three columns, each card going to
  // the shortest one so far: the order still reads from the top left
  const across = v.isCustomizing ? 1 : Math.min(3, cards.length, Math.max(1, Math.floor((v.columns + 1) / (v.isText ? 44 : COLUMN))))
  const height = (key: CardKey) => {
    if (key !== 'agents') return HEIGHT[key]
    const { rows, running } = agentRowsOf(v.agents, now, v.rowLimit)
    return 6 + running * 7 + (rows.length - running) * 5
  }
  const columns: { tall: number; cards: RenderElement[] }[] = Array.from({ length: across }, () => ({ tall: 0, cards: [] }))
  for (const c of cards) {
    const shortest = columns.reduce((a, b) => (b.tall < a.tall ? b : a))
    shortest.tall += height(c.key)
    shortest.cards.push(c.drawn)
  }

  // Customize: the cards by name, in order, with arrows to move each one and a
  // word to hide it or bring it back; the cards themselves follow below
  const customize = () =>
    card('customize', [
      head(t.customize, flush(press('customize', t.done, act.customize, { isLit: true }))),
      <Box key="cards" flexDirection="column">
        {v.order.map((key, i) => {
          const isHidden = v.hidden.includes(key)
          return (
            <Box key={key} height={1.2} alignItems="center">
              {room(isHidden ? quiet(t.cards[key]) : <Text size="footnote">{t.cards[key]}</Text>)}
              <Box width={2.6} justifyContent="center">{i > 0 ? press(`up-${key}`, '↑', () => act.move(key, -1)) : null}</Box>
              <Box width={2.6} justifyContent="center">{i < v.order.length - 1 ? press(`down-${key}`, '↓', () => act.move(key, 1)) : null}</Box>
              <Box width={8.6} flexShrink={0} justifyContent="flex-end">{flush(press(`${isHidden ? 'show' : 'hide'}-${key}`, isHidden ? t.show : t.hide, () => act.toggle(key)))}</Box>
            </Box>
          )
        })}
      </Box>,
    ])

  // A new version: one line, the whole of it the button
  const banner = () => {
    const b = v.banner
    if (!b) return null
    const tint = { borderColor: 'rgba(96,165,250,0.4)', backgroundColor: 'rgba(96,165,250,0.1)' }
    return card(
      'update-banner',
      <Box alignItems={b.note ? 'flex-start' : 'center'} columnGap={near}>
        <Box flexShrink={0} marginTop={b.note ? 0.45 : 0}>
          {b.kind === 'running' ? art.wheel(tone.blue, b.text) : art.dot(b.kind === 'done' ? tone.green : tone.blue)}
        </Box>
        {b.kind === 'offer' ? (
          <Box marginLeft={v.isText ? 0 : -0.4} flexShrink={1} minWidth={0}>
            {press('update', b.text, act.install, { color: tone.blue })}
          </Box>
        ) : (
          <Box flexDirection="column" flexShrink={1} minWidth={0}>
            <Text size="caption" weight="semibold" color={b.kind === 'done' ? tone.green : tone.blue}>
              {b.text}
            </Text>
            {b.note ? <Text size="caption" dimColor>{b.note}</Text> : null}
          </Box>
        )}
      </Box>,
      tint,
    )
  }

  const footer = (
    <Box key="footer" flexDirection="column" paddingX={0.7}>
      <Box alignItems="center" columnGap={v.isText ? 2 : 0.4}>
        <Box flexGrow={1} flexShrink={1} minWidth={0} alignItems="center" columnGap={near}>
          {v.footer.isBusy ? art.wheel(v.footer.color ?? tone.blue, v.footer.text) : art.dot(v.footer.color ?? GREY)}
          {quiet(`v${v.version}${v.footer.text ? ` · ${v.footer.text}` : ''}`)}
        </Box>
        <Box flexShrink={0}>{press('check-updates', t.check, act.check, { name: t.checkUpdates })}</Box>
        {v.isCustomizing ? null : flush(press('customize', t.customize, act.customize))}
      </Box>
      {v.footer.reason ? <Text size="caption" dimColor>{v.footer.reason}</Text> : null}
    </Box>
  )

  // The app's small seat for a panel set aside: the figures, one line each
  if (v.seat === 'widget') {
    const line = (key: string, name: string, percent: number, text: string, mark?: number) => (
      <Box key={key} alignItems="center" columnGap={1}>
        <Box width={7.5} flexShrink={0}>
          {quiet(name)}
        </Box>
        {room(art.meter(percent, `${name}: ${text}`, mark))}
        <Box width={4.6} flexShrink={0} justifyContent="flex-end">
          <Text size="caption" weight="semibold" tabular color={heat(percent, mode)}>
            {text}
          </Text>
        </Box>
      </Box>
    )
    const { tokens: used, window } = v.snapshot
    const running = v.agents.filter(a => a.status === 'running').length
    return (
      <Box flexDirection="column" gap={0.4}>
        {KINDS.flatMap(kind => {
          const l = v.snapshot.limits.find(x => x.kind === kind)
          return l ? [line(kind, t.limitNames[kind], l.percentUsed, pct(l.percentUsed), elapsed(l, now))] : []
        })}
        {used !== undefined && window > 0 ? line('context', t.cards.context, (used / window) * 100, pct((used / window) * 100)) : null}
        <Box key="now" justifyContent="space-between" columnGap={1}>
          {running > 0 ? <Text size="caption" weight="medium" color={tone.green}>{t.running(running)}</Text> : quiet(t.session)}
          {v.snapshot.usd === undefined ? null : <Text size="caption" weight="semibold" tabular color={tone.gold}>{dollars(v.snapshot.usd)}</Text>}
        </Box>
      </Box>
    )
  }

  const isFull = v.seat === 'full'
  const body = (
    <Box flexDirection="column" gap={1} {...(isFull ? { width: Math.min(v.columns - 4, across * WIDEST) } : {})}>
      {banner()}
      {v.isCustomizing ? customize() : null}
      {across === 1 ? (
        cards.map(c => c.drawn)
      ) : (
        <Box key="columns" alignItems="flex-start" columnGap={1.2}>
          {columns.map((c, i) => (
            <Box key={`column-${i}`} flexDirection="column" gap={1} flexGrow={1} flexShrink={1} width={`${Math.floor(100 / across)}%`} minWidth={0}>
              {c.cards}
            </Box>
          ))}
        </Box>
      )}
      {footer}
    </Box>
  )
  // The whole window: the app leaves no margin there, and no line is that wide
  return isFull ? (
    <Box flexDirection="column" alignItems="center" paddingX={2} paddingY={2}>
      {body}
    </Box>
  ) : (
    body
  )
}
