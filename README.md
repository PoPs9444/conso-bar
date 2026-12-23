<div align="center">

<img src="docs/logo.svg" alt="Conso logo" width="96">

# Conso

**The usage panel for Claude Code.**<br>
Rate limits, context, costs, live agents and your machine's load, right next to your conversation.

[![CI](https://github.com/PoPs9444/conso-bar/actions/workflows/ci.yml/badge.svg)](https://github.com/PoPs9444/conso-bar/actions/workflows/ci.yml)
[![Version](https://img.shields.io/github/v/release/PoPs9444/conso-bar?label=version&color=4ade80)](https://github.com/PoPs9444/conso-bar/releases)
[![License: MIT](https://img.shields.io/badge/license-MIT-60a5fa)](LICENSE)
[![Claude Code plugin](https://img.shields.io/badge/Claude%20Code-plugin-d97757)](#installation)
[![Languages](https://img.shields.io/badge/languages-6-a78bfa)](#languages)

[Installation](#installation) · [Features](#features) · [FAQ](#faq) · [Changelog](CHANGELOG.md) · [Contributing](CONTRIBUTING.md)

<br>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/panel-dark.png">
  <img src="docs/panel-light.png" alt="The Conso panel: system load by app, 5-hour and weekly limits, context, cost history and running agents" width="340">
</picture>

</div>

<br>

## Why Conso

Claude Code's limits usually show up when you hit them. Conso keeps them in sight: how much of your 5-hour and weekly allowance you have used, when you will run out at your current pace, how full the context is, and what every agent is doing and costing. One glance, no command to type.

## A closer look

<table>
  <tr>
    <td align="center" valign="top" width="50%">
      <picture>
        <source media="(prefers-color-scheme: dark)" srcset="docs/system-dark.png">
        <img src="docs/system-light.png" alt="The System card on an M4 Max: the chip's temperature, CPU, GPU and memory rings cut by app, and a table of the four apps that use the most" width="372">
      </picture><br>
      <sub><b>Your machine, app by app.</b> Click CPU, GPU or RAM to rank the apps by it.</sub>
    </td>
    <td align="center" valign="top" width="50%">
      <picture>
        <source media="(prefers-color-scheme: dark)" srcset="docs/limits-dark.png">
        <img src="docs/limits-light.png" alt="The Limits, Context and History cards" width="372">
      </picture><br>
      <sub><b>Limits, context and cost.</b> Where each limit stands, and where it is heading.</sub>
    </td>
  </tr>
  <tr>
    <td align="center" valign="top">
      <picture>
        <source media="(prefers-color-scheme: dark)" srcset="docs/agents-dark.png">
        <img src="docs/agents-light.png" alt="The Agents card with two running agents and a finished one" width="372">
      </picture><br>
      <sub><b>Live agents.</b> Model, effort, current tool, tokens and cost, with Stop at hand.</sub>
    </td>
    <td align="center" valign="top">
      <picture>
        <source media="(prefers-color-scheme: dark)" srcset="docs/customize-dark.png">
        <img src="docs/customize-light.png" alt="Customize: arrows to move each card, Hide and Show" width="372">
      </picture><br>
      <sub><b>Make it yours.</b> Move the cards, hide the ones you do not need.</sub>
    </td>
  </tr>
</table>

Widen the panel, or give it the whole window, and the cards stand in columns:

<div align="center">

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/wide-dark.png">
  <img src="docs/wide-light.png" alt="The Conso panel twice as wide: the cards in three columns" width="800">
</picture>

</div>

## Features

| Feature | What it does |
| --- | --- |
| **Limits at a glance** | Your 5-hour and weekly usage, how far into each window you are, the time until it resets, and a forecast at your average pace. |
| **Context and Compact** | How full the context window is, and a **Compact** button that runs `/compact` for you. |
| **Your machine** | CPU, GPU, memory and temperature, each ring cut into a colored slice for the apps using the most, sortable by any of the three, refreshed every few seconds. |
| **Cost history** | Today's cost and the last 7 days, across all your sessions. |
| **Live agents** | Model, effort, duration, current tool, tokens and cost for every agent. **Stop** ends one cleanly. |
| **At home in the app** | The app's own text and spacing, colors tuned for its light and dark modes, one to three columns depending on the room. |
| **Your language** | English, French, Spanish, German, Italian or Portuguese, picked from Claude Code's own settings. |
| **One-click updates** | A line when a new version is out: click it and it installs in the background, without touching your conversation. |
| **Private and light** | Nothing about your work leaves your machine, and the panel repaints only what changed. |

## Installation

| Requirement | Details |
| --- | --- |
| Claude Code | 2.1.316 or later |
| Plan | Pro or Max for the 5-hour and weekly limits. Without one, the panel shows the session cost instead. |

From a terminal, add this repository as a plugin source:

```bash
claude plugin marketplace add PoPs9444/conso-bar
```

Then install Conso for all your conversations:

```bash
claude plugin install conso-bar@conso-bar --scope user
```

On recent versions of Claude Code, a single command inside a session does both: `/plugin install conso-bar --marketplace PoPs9444/conso-bar`, then answer `y` and pick the **user** scope.

Restart Claude Code. The **Conso** panel opens on the right at the start of every conversation.

## Usage

### The panel

| Card | What it shows |
| --- | --- |
| **System** | Three rings for CPU, GPU and memory in use, each cut into a colored slice per app, and a table of the four apps using the most with their share of each, colored from green to red as it nears the whole machine. Click its **CPU**, **GPU** or **RAM** header to rank them by that column. The temperature sits on the title's line, from green to red as it heats up: the whole chip on a Mac, where CPU and GPU share it; the processor and the graphics card on Linux; an NVIDIA card on Windows. |
| **Limits** | Your 5-hour and weekly usage side by side, from green to red, with the time until each resets. On its bar, a small mark shows how much of the window has gone by: as long as the bar stops short of it, the limit lasts until the reset. Below, the forecast: what you will have used at the reset, or when the limit runs out. The session cost sits on the title's line. |
| **Context** | Percentage and tokens used out of the window, a green-to-red gradient bar, and the **Compact** button. |
| **History** | Today's cost, the last 7 days' total, and a bar per day, from green for a light day to red for the heaviest. |
| **Agents** | The session's agents, live: running ones first, then the latest finished. Past ten, **Show more** adds twenty at a time and **Show less** folds the list back. |

Color is kept for the numbers that matter: percentages turn from green to red as they approach 100%, each model family has its own color (Fable red, Opus violet, Sonnet blue, Haiku teal), and each app in the System card keeps its color while it stays among the top four.

The colors follow the light or dark mode of the Claude app.

In the terminal, Conso shows a compact bar above the prompt with the same figures, and `/conso` opens the whole panel, drawn in characters.

### Actions

- **`/conso`** opens the panel, or brings it back if you closed it.
- **Compact** runs `/compact` in the conversation, exactly as if you typed it. If Claude is busy, it runs as soon as the reply ends.
- **Stop**, next to a running agent, ends it cleanly: it can no longer start tools and hands back at its next step. A command already running finishes first, so nothing is left half done.
- **Clear** removes finished agents to free up space.

### Customize the layout

Click **Customize** at the bottom of the panel: every card is listed with **↑** and **↓** to move it, and **Hide** to take it off the panel. A hidden card keeps its place, and **Show** brings it back. Click **Done** at the top when you are finished. Your layout is remembered in every conversation.

## Languages

Conso follows Claude Code, with nothing to set:

1. your Claude Code `language` setting, if you set one;
2. otherwise, the language of the Claude app (Settings › Language);
3. otherwise, or for a language Conso does not speak yet, English.

| English | French | Spanish | German | Italian | Portuguese |
| :---: | :---: | :---: | :---: | :---: | :---: |
| ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |

Missing yours? [Adding a language](CONTRIBUTING.md#adding-a-language) takes one file.

## Updates

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/update-dark.png">
  <img src="docs/update-light.png" alt="The &quot;New version · Update&quot; line: click it to update" width="372">
</picture>

A few seconds after a session starts, then every 6 hours, Conso checks this repository for a newer version. When there is one, a line appears at the top of the panel: **New version v… · Update**. Click it and Conso installs the new version in the background with Claude Code's own commands, a small wheel turning meanwhile. It finds Claude Code's command line by itself, the copy inside the desktop app included, so no `claude` command is needed in your terminal. Nothing is posted in your conversation and nothing reloads under it: the new version takes effect in your next conversation.

The bottom of the panel shows your version with a status dot (green: up to date or installed, blue: new version, red: the check failed), and **Check** asks for a newer one right away.

To update by hand:

```bash
claude plugin marketplace update conso-bar
```

```bash
claude plugin update conso-bar@conso-bar
```

## How the numbers are computed

- **Limits** come from Anthropic, in whole percentages: with every model reply, and every 5 minutes while the panel or the terminal bar is on screen, through the same request as `/usage`. So they follow what you use on other devices and on claude.ai without a message. One conversation asks for all of them, and the others pick its reading up within a minute.
- **Forecast** uses your average pace since the window started, nights and breaks included, so a burst of activity does not make it run away. It appears after 30 minutes for the 5-hour limit and after 24 hours for the weekly one.
- **Session cost and history** use the total Claude Code computes at public API prices, the same figure as `/cost`. What it grew by goes to the day it grew; a conversation resumed, forked or copied counts from where it starts, so nothing is counted twice. On a subscription this is not what you pay: it is what the same usage would cost pay-as-you-go.
- **Agent cost** is the one Claude Code keeps for each agent, in the same way. Where a version does not give it, it is an estimate from the agent's tokens and the models' public prices, listed in [`hooks/pricing.ts`](hooks/pricing.ts).

## Privacy

Everything Conso computes and stores stays on your machine. It makes two network requests, both read-only, and neither carries anything about your work:

- the version number published in this repository, to offer updates;
- your plan's usage, from Anthropic (`api.anthropic.com/api/oauth/usage`, the request behind `/usage`), every 5 minutes at most while the panel or the bar is on screen. Claude Code signs it itself: Conso never sees your credentials. With an API key or a gateway, it is never sent.

For the **System** card, it runs one short command every 5 seconds in the desktop app, using only what the system ships with: `iostat`, `ioreg`, `vm_stat`, `sysctl` and `ps` on macOS, with the chip's temperature sensors read through `osascript`, no admin rights needed; `/proc`, the `/sys/class/hwmon` sensors and `ps` (and `nvidia-smi` when present) on Linux; PowerShell (and `nvidia-smi` when present) every 10 seconds on Windows. The names of the apps it lists never leave the panel.

To pick its language and its colors, it reads Claude Code's `language` setting, two keys of the Claude app's settings file (`locale` and `userThemeMode`), and the system's own light or dark setting. The two keys are extracted with the system's own tools (`plutil` on macOS, `sed` on Linux, PowerShell on Windows), so nothing else in that file ever reaches Conso.

## FAQ

<details>
<summary><b>Why do the limits have no decimals?</b></summary>
<br>
Anthropic reports them in whole percentages. Showing a decimal would mean making it up.
</details>

<details>
<summary><b>Does the percentage move when I am not typing?</b></summary>
<br>
It moves on its own: while the panel or the bar is on screen, Conso reads your usage from Anthropic every 5 minutes. A new figure can take up to 5 minutes to show, and it moves one whole point at a time.
</details>

<details>
<summary><b>Does Conso slow Claude Code down?</b></summary>
<br>
No. The conversation's replies never pass through Conso: it only follows agents' steps. It writes only when a figure changes, and when nothing moved it hands the app the very same drawing, so nothing is repainted. The System card's reading is one short command every 5 seconds, about a tenth of a second of one core's time on a Mac, and none at all if you close the panel or hide the card.
</details>

<details>
<summary><b>Why is there no GPU figure?</b></summary>
<br>
On macOS, Conso measures the GPU over the seconds between two readings, from the time each app spent on it (Apple silicon), so a game drawing in bursts never reads 0% by chance. On Linux, it needs an NVIDIA card with <code>nvidia-smi</code>. On Windows, it reads the 3D engines' load, app by app, as Task Manager does. Where none of these is available, the gauge shows n/a.
</details>

<details>
<summary><b>Which apps does the System card list?</b></summary>
<br>
The four using the most CPU, GPU and memory together, the rest grouped as Other. Other always comes last: it is everything else on the machine, so it can weigh more than the apps above it. Click the table's **CPU**, **GPU** or **RAM** header to list the four using the most of that one instead; click it again to go back. An app's helper processes count as the app, and the system's own processes as macOS. On macOS and Windows, every column is filled. On Linux, the system does not give a reliable load per app, so apps are ranked and shown by memory.
</details>

<details>
<summary><b>The panel does not appear.</b></summary>
<br>
Check that the plugin is enabled with <code>claude plugin list</code>, restart Claude Code, then type <code>/conso</code>.
</details>

<details>
<summary><b>The update does not install.</b></summary>
<br>
Since 0.28.0, Conso finds Claude Code's command line by itself. An older version needs a <code>claude</code> command in your terminal: without one, update it once by hand, and every later update is one click. In a terminal, run the two commands of <a href="#updates">Updates</a>. With the desktop app only, type these in a conversation, one at a time: <code>/plugin marketplace update conso-bar</code>, then <code>/plugin uninstall conso-bar@conso-bar</code>, then <code>/plugin install conso-bar@conso-bar</code>, and pick the <b>user</b> scope.
</details>

<details>
<summary><b>The panel is in the wrong language.</b></summary>
<br>
Conso uses your Claude Code <code>language</code> setting first. Set it to the language you want, or remove it to follow the Claude app's language.
</details>

## Uninstall

```bash
claude plugin uninstall conso-bar@conso-bar
```

## Contributing

Bug reports, ideas, translations and pull requests are welcome. [CONTRIBUTING.md](CONTRIBUTING.md) covers the setup, the design rules and how to add a language. In short:

```bash
claude plugin validate .
```

```bash
claude plugin test .
```

If Conso saves you from a surprise rate limit, a ⭐ helps others find it.

## License

[MIT](LICENSE). Conso is an independent project, not affiliated with or endorsed by Anthropic.
