# Contributing to Conso

Thanks for helping make Conso better. Bug reports, ideas, translations and pull requests are all welcome.

## Before you start

- **A bug?** Open an issue with the [bug report form](https://github.com/PoPs9444/conso-bar/issues/new?template=bug_report.yml). A screenshot of the panel and your Conso and Claude Code versions make it much faster to fix.
- **An idea?** Open a [feature request](https://github.com/PoPs9444/conso-bar/issues/new?template=feature_request.yml) first, so we can agree on the shape before you write code.
- **A security issue?** Do not open a public issue: see [SECURITY.md](SECURITY.md).

## Development setup

You need a version of Claude Code that supports mods.

```bash
git clone https://github.com/PoPs9444/conso-bar.git
```

```bash
cd conso-bar
```

Run Claude Code with the plugin loaded from your clone. The session watches the folder and reloads the plugin as you edit:

```bash
claude --plugin-dir .
```

In the terminal you get the bar above the prompt. To see the panel in the desktop app, add the folder's absolute path to `CLAUDE_CODE_PLUGIN_DIRS` in the `env` block of `~/.claude/settings.json`, then start a new conversation.

## Checks

Both must pass before a pull request is merged. The CI runs them on every push and pull request.

```bash
claude plugin validate .
```

```bash
claude plugin test .
```

## Project layout

| Path | What it holds |
| --- | --- |
| `hooks/register.tsx` | The events Conso listens to, its timers, and what each button does |
| `hooks/panel.tsx` | The panel's layout: every card, Customize, the update line, the columns |
| `hooks/art.tsx` | The rings, bars and small signs, in SVG, and in characters for the terminal |
| `hooks/color.ts` | Every color, in a palette for dark, one for light, and one that reads on both |
| `hooks/format.ts` | How amounts, tokens and times are written |
| `hooks/i18n.ts` | Every text the panel shows, in every language |
| `hooks/limits.ts` | The two limits: time gone, forecast, Anthropic's answer |
| `hooks/ledger.ts` | What each day cost, across conversations |
| `hooks/agents.ts` | The agents: names, levels, which rows show |
| `hooks/pricing.ts` | Public model prices, for a version of Claude Code that does not give an agent's cost |
| `hooks/system.ts` | The commands that measure the machine on macOS, Linux and Windows, and what they print |
| `types/index.d.ts` | The values Conso keeps, and their types |
| `tests/` | The tests, by subject; `tests/kit.tsx` holds what they share |
| `docs/` | The README pictures, in light and dark |

## Design rules

The panel is tuned to the pixel. A few rules keep it that way:

- **Words are text, SVG is for drawings.** Text takes the app's own font, size and colors; only the rings, the bars and the small signs are drawn.
- **Text never overlaps.** What may run out of room goes through `room` in `panel.tsx`: it shrinks, and its text ends in an ellipsis. Figures never shrink.
- **Color is for the numbers that matter.** Percentages go from green to red as they near 100%, model names take their family's color, and everything else stays neutral. Colors come from `color.ts`, never written in place.
- **Every drawing has a fixed height and a non-empty `alt`.** Without a height, it collapses for an instant while it loads and throws the scroll back to the top; without an `alt`, the desktop app does not show it.
- **Write only what changed.** Every write to Conso's state redraws the panel, so unchanged values are never written again, and a button that looks the same is handed back as it was.
- **One wrong prop empties the whole panel.** The engine checks it after Conso has answered (a width of `33.3%` is refused, `33%` is not). `tests/panel.test.tsx` draws every state on every surface: add yours there.

## Adding a language

1. Add the language's code to `Lang` in `types/index.d.ts`.
2. In `hooks/i18n.ts`, add a `Strings` object with every text translated, add it to `STRINGS`, and list the language's names and code in `NAMES`.
3. Add a test in `tests/look.test.tsx` that sets Claude Code's `language` to it and checks a few texts.
4. Check that long words still fit: names end in an ellipsis, but buttons do not.

## Releasing

1. Bump `version` in `.claude-plugin/plugin.json` **and** the `VERSION` constant in `hooks/register.tsx` (the CI checks that they match).
2. Add the version to [CHANGELOG.md](CHANGELOG.md).
3. Push to `main`, then create a GitHub release named `Conso vX.Y.Z` with the tag `vX.Y.Z`. Every installed copy shows the update banner within 6 hours.

## Code of conduct

Everyone taking part in this project is expected to follow the [code of conduct](CODE_OF_CONDUCT.md).
