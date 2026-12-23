// Anthropic's list prices, in $ per million tokens (checked on 2026-12-23,
// platform.claude.com/docs/en/about-claude/pricing). Only for the engines that
// do not give an agent's cost themselves. The first name that matches counts.
// Claude Code caches for an hour: a cache write costs twice the input
type Price = { input: number; output: number; cacheRead: number }

const PRICES: [RegExp, Price][] = [
  [/(fable|mythos)-5-2/i, { input: 8, output: 40, cacheRead: 0.2 }],
  [/(fable|mythos)-5-1/i, { input: 10, output: 50, cacheRead: 0.25 }],
  [/fable|mythos/i, { input: 10, output: 50, cacheRead: 1 }],
  [/opus-5-[56]/i, { input: 4, output: 20, cacheRead: 0.2 }],
  [/opus/i, { input: 5, output: 25, cacheRead: 0.5 }],
  [/sonnet-5-[56]/i, { input: 2, output: 10, cacheRead: 0.1 }],
  [/sonnet-5/i, { input: 2, output: 10, cacheRead: 0.2 }],
  [/sonnet/i, { input: 3, output: 15, cacheRead: 0.3 }],
  [/haiku-5-5/i, { input: 0.1, output: 0.5, cacheRead: 0.01 }],
  [/haiku/i, { input: 1, output: 5, cacheRead: 0.1 }],
]
// Haiku 5.5 costs five times as much past this many tokens of prompt
const LONG_PROMPT = 100_000

export type Usage = {
  input_tokens: number
  output_tokens: number
  cache_read_input_tokens: number
  cache_creation_input_tokens: number
}

export const costOf = (model: string, u: Usage) => {
  const p = PRICES.find(([name]) => name.test(model))?.[1]
  if (!p) return 0
  const prompt = u.input_tokens + u.cache_read_input_tokens + u.cache_creation_input_tokens
  const usd =
    (u.input_tokens * p.input + u.output_tokens * p.output + u.cache_creation_input_tokens * p.input * 2 + u.cache_read_input_tokens * p.cacheRead) /
    1_000_000
  return /haiku-5-5/i.test(model) && prompt > LONG_PROMPT ? usd * 5 : usd
}
