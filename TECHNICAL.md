# Scylla technical notes

This file is for setup details, the data layout, the card format, and the command-line tool. To install and use the page, start with [README.md](README.md). [REBUILD.md](REBUILD.md) describes the whole dashboard in enough detail to build it again.

## What is in the repository

Scylla has three parts:

- **The website**: a Next.js app (`app/`, `lib/`) run by `server.mjs`.
- **The `dashboard` CLI**: a Python script at the repository root that sessions use to write cards and wait for answers.
- **The skill** in [`skills/sc-dashboard/`](skills/sc-dashboard/SKILL.md): teaches Claude and Codex when and how to use the CLI.

`data/` holds the key, the cards, and the answers. It is created on first use and never committed.

The page logo is `public/brand/header.png`, the Scylla wordmark. CSS tints it black on the light theme and white on the dark one.

## Install script

[`install.sh`](install.sh) is the install path the README names. It:

1. checks for Git, Python 3, Node.js 24 or newer, and npm
2. runs `npm install` and `npm run build`
3. links `skills/sc-dashboard` into `~/.claude/skills` and `~/.codex/skills`
4. links `skills/sc-decision-html` into `~/.claude/skills`
5. creates `../decision-docs` beside the repository

Keep those skill folders as links, not copies: each skill folder holds a link to the CLI, and a `git pull` updates the skill too. Check the dashboard skill with:

```sh
~/.claude/skills/sc-dashboard/dashboard --help
```

The server runs the built app, so run `./install.sh` again after every `git pull`, then restart the server.

To install by hand instead of the script:

```sh
npm install
npm run build
```

## Start the server

```sh
./start.sh
```

It prints `listening http://127.0.0.1:8792/#k=...`. The part after `#k=` is the key, created in `data/.key` (only you can read it) on the first start. When the output is not a terminal, as at login with launchd, the line leaves the key out, so it never lands in a log: run `./dashboard url` for the full address.

- Without `DASHBOARD_BIND`, the server listens on `127.0.0.1` only.
- `DASHBOARD_BIND` lists the addresses to listen on, comma-separated. `127.0.0.1` means this computer only. To open the page from a phone or another computer, set the addresses to listen on, for example `DASHBOARD_BIND=127.0.0.1,192.168.1.20`. The server refuses `0.0.0.0`.
- `DASHBOARD_PORT` changes the port (default `8792`).

`start.sh` finds Node on `PATH`, or the newest Node under `~/.nvm`. Set `DASHBOARD_NODE` to a Node binary's full path to choose another.

To print the page addresses later, use the same bind and port as the server:

```sh
./dashboard url
```

It prints one address per host, like `http://127.0.0.1:8792/#k=...`. To make a new key, delete `data/.key` and run it again; the old key stops working at once.

The page keeps the key in the browser and removes it from the address bar.

## Settings

| Variable | Used by | Default |
| --- | --- | --- |
| `DASHBOARD_BIND` | server, `start.sh`, `dashboard url` | `127.0.0.1` |
| `DASHBOARD_PORT` | server, CLI | `8792` |
| `DASHBOARD_DATA` | server, CLI | `data/` in the repository |
| `DASHBOARD_DOCS` | server, CLI | `../decision-docs` beside the repository |
| `DASHBOARD_NODE` | `start.sh` | `node` on `PATH`, else the newest under `~/.nvm` |

## Run it at login (macOS)

launchd can start `start.sh` at login and restart it when it stops. Without `DASHBOARD_BIND`, `start.sh` serves on `127.0.0.1`. To serve on other addresses, add an `EnvironmentVariables` dict with `DASHBOARD_BIND` to the plist. When a bound address changes, the server exits and launchd restarts it on the new one.

Save this as `~/Library/LaunchAgents/dev.alexmrg.dashboard.plist`, with `/path/to/dashboard` replaced by the clone's full path:

```xml
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key><string>dev.alexmrg.dashboard</string>
  <key>ProgramArguments</key><array><string>/path/to/dashboard/start.sh</string></array>
  <key>WorkingDirectory</key><string>/path/to/dashboard</string>
  <key>RunAtLoad</key><true/>
  <key>KeepAlive</key><true/>
  <key>ThrottleInterval</key><integer>15</integer>
  <key>StandardOutPath</key><string>/path/to/dashboard/data/server.log</string>
  <key>StandardErrorPath</key><string>/path/to/dashboard/data/server.log</string>
</dict>
</plist>
```

```sh
mkdir -p data
launchctl bootstrap gui/$(id -u) ~/Library/LaunchAgents/dev.alexmrg.dashboard.plist
launchctl kickstart -k gui/$(id -u)/dev.alexmrg.dashboard   # restart after a build
launchctl bootout gui/$(id -u)/dev.alexmrg.dashboard        # stop and unload
```

## Data folders

- `data/cards/<session>.json`: one card per session.
- `data/answers/<session>.txt`: an answer that waits for `dashboard wait`. Answers already read go to `data/answers/done/`.
- `data/.key` (mode 600) holds the key.
- `data/dismissed/`: dismissed cards. Nothing is deleted.
- `data/done-since`: finished-task count since the last reset.
- `data/flow.db`: Metrics page history (SQLite).
- `data/` is never served.

## Card format

[`card-example.json`](card-example.json) shows every JSON field. A waiting card needs a title, `about` (the situation), and either `questions` or a `decision` page. Each question needs two or more options, `recommend` (1-based), and `why`.

A waiting card reads in this order: the situation (`about`), what the answers do not approve (`stops`), the question, the recommended option first, the other options, then context and background.

Sessions write cards in Simplified Technical English. The [skill](skills/sc-dashboard/SKILL.md) has the writing rules.

On the page, cards start collapsed. An open waiting card shows **Situation**, **Where this stops**, then the questions. The recommended option is shown first even when it is not first in the file.

## The `dashboard` CLI

Run it by full path (`~/.claude/skills/sc-dashboard/dashboard`, or `./dashboard` here). It needs only Python 3.

```sh
# waiting, one question: the card explains itself
dashboard set abc-412-build --title "ABC-412: Drop the unused columns" --status waiting --issue ABC-412 \
  --about "The runs table still has three columns nothing reads. Dropping them needs a migration that locks the table for about 2 seconds." \
  --needs "Ship the migration in one PR or two?" \
  --option "One PR :: Code and migration land together; one review, one deploy." \
  --option "Two PRs :: Code first, migration a day later; safer rollback, two reviews." \
  --recommend 1 --why "The columns are already unused, so there is nothing to roll back to."
# waiting, two or more questions, or a long explanation: one JSON file (card-example.json shows the format)
dashboard card abc-415-screen card.json
dashboard set <session> --title "..." --status working|done [--link "Label=url"]... [--sub "name:status:note"]...
dashboard wait <session>   # run in the background; exits with the answer
dashboard step ABC-412 code start   # the Metrics page: one step of the agentic flow; end it with done, failed or skipped
dashboard queue 172 164    # the merge order, first to merge first
dashboard queue --priority 172=parked   # out of the queue, in the list below it; 172=normal puts it back
dashboard list             # every card
dashboard url              # the page addresses with the key
```

- A waiting card needs `--about`, `--needs`, then two or more `--option "ANSWER :: WHAT IT MEANS"` with `--recommend N` (1-based) and `--why`. For two or more questions, send JSON with `dashboard card`, or pass `--decision PAGE`. `set` refuses a waiting card that misses any of this.
- `<session>`: lower-case letters, digits and hyphens, at most 40. Use the same name for the whole session. Each session writes only its own card.
- `--status`: `waiting` (needs you), `working` or `done`.
- `--workspace`: a tag the page filters by. The default is the main repository's folder name (a worktree gets its repository's name), or the current folder's name outside a repository. A folder path becomes its repository's name.
- `--link`: a full `https://` address, or a path on the decision-docs server (port 8790), such as `../abc-412-drop-columns/index.html`.
- After a waiting `set`, run `dashboard wait <session>` as a background command (in Codex, in the foreground: it has no background commands). It checks every second, marks the card listening, and marks it answer received when it hands over the answer. A waiting card without it shows **Not listening**.
- An answered card moves from Needs you to Working at once. If the session does not pick the answer up within 15 seconds, the card says so and links **Open in Claude** (or Codex).
- `set` records which Claude app session or Codex thread wrote the card (from `CODEX_THREAD_ID`, else `CLAUDE_CODE_HOST_SESSION_ID`), so the page names the session and links **Open in Claude** or **Open in Codex** (`codex://threads/<id>`).
- `--sub`: a subagent or background job as `name:status:note`.
- `set` replaces the whole card. It also clears **Answer sent**.
- No secrets on a card.

`dashboard --help` has every flag.

## How the page works

- `server.mjs` is a single process that listens on each address in `DASHBOARD_BIND`, or on `127.0.0.1` when that is unset, so live updates are shared. `/api/events` sends every card when the page connects, and again each time a card file changes. `POST /api/answer/<session>` needs the `X-Dashboard-Key` header and a card for that session, and accepts at most 64 KB.
- The page reads the key from `#k=...` in its address, keeps it in the browser and removes it from the address bar. `?workspace=<name>` opens it filtered to one workspace.
- The Cards page columns are **Working**, **Needs you**, then **Done**.
- **Dismiss:** **Dismiss** in Done's header dismisses every card in the column (needs the key). Cards in Done have no Dismiss of their own. It moves each card file to `data/dismissed/`. The card comes back if its session runs `dashboard set` again. A waiting card answered elsewhere has Dismiss beside Send answer: it tells the session to read the latest message in its conversation instead.
- **Archived sessions:** when the server starts and every 10 minutes after, cards whose Claude session is archived move to `data/dismissed/`, whatever their status, waiting included. Each move is in the server log. A card written outside the desktop app, or by a Codex thread, has no record to check, so it stays.
- **Done count:** the counter beside Done is finished tasks since the last reset, dismissed ones included, kept in `data/done-since`. `POST /api/done` with the key resets it.
- **Usage widgets:** with the key, the top row starts with four shared boxes: CPU, memory, disk and network, each a small graph with the 5 Claude or Codex sessions using the most of it, over the last 3 minutes. Click a session to open its card, with all its processes; a session without a card opens in its app. CPU, memory and disk work on macOS, Linux and Windows. Network graphs need macOS.
- **Session names:** the usage widgets name each session from the Claude desktop app's session files in `~/Library/Application Support/Claude/claude-code-sessions/` (set `DASHBOARD_CLAUDE_SESSIONS` to point elsewhere) and Codex's `threads` table in `~/.codex/state_<n>.sqlite`, read only (set `DASHBOARD_CODEX_STATE` to point elsewhere).
- **Header buttons:** every button in the header menu is a numbered folder in `menu/public/` (shared) or the gitignored `menu/personal/`; the number sets the order (see [menu/README.md](menu/README.md)).
- **Editable widget grid:** with the key, **Edit widgets** lets you reorder (buttons or drag), widen or narrow, remove and bring back the widgets in the top row. The layout is saved on the server, so every device shows the same row.
- **Widgets folders:** boxes come from `widgets/public/` (in git) first, then `widgets/personal/` (gitignored). Types are in `widgets/types.ts`. The page checks for `widgets/personal/index.tsx` at build time, so after creating or deleting it run `./install.sh` and restart. [widgets/README.md](widgets/README.md) has the contract.
- **Card window and process view:** a click opens a card in a window that almost fills the page. With the key, an open Working card also lists what its session runs now: each process with CPU, memory, disk and network, refreshed every 2 seconds. CPU, memory and disk work on macOS, Linux and Windows. Network numbers need macOS.
- **Dictation:** answer boxes can use the browser Web Speech API. The microphone shows only when that API is present and the page is a secure context (loopback counts). Typing still edits the same field. Send still posts plain text. Decision pages cannot run speech; the card window can dictate into those boxes.
- **Notifications:** a panel on the right of the Metrics page lists each card that needs you, newest first. Collapsed, it is a bell with the count in the top bar.
- **Metrics page:** `/metrics` shows the merge queue, each issue's timeline, averages for a period and blocked tool calls. Section 12b of [REBUILD.md](REBUILD.md) has its sources and rules.
- **Issue link:** the issue tag on a card links to the card's own link for that issue, or else to the Linear issue (the workspace is set in `app/page.tsx`).
- **Group by parent:** the button beside the workspace chips puts each sub-issue's card under its parent's card, slightly indented, in every column. A parent with no card in that column shows as a line of text above its sub-issues, and says which column has its card. Parents come from Linear, by each card's `--issue`, so sessions send nothing extra. It needs `LINEAR_API_KEY` in the server's environment, and Linear is read only while the button is on (each answer is reused for 5 minutes). The choice is kept in the browser.
- **Release tags and stuck alert** (need the `glab` CLI signed in; without it they show nothing): every GitLab merge request link on a card reads `PR#<number>` and shows `open`, `closed`, `unreleased` or `released`, and a card in Done with a merged, unreleased merge request gets an **Unreleased** tag. Released means the merged commit is in the newest successful pipeline named `release` on the target branch; projects without one show no release tag. A card shows a warning when an open merge request it links has a failed pipeline or a merge conflict, or when it says `working` and its session has done nothing for more than 15 minutes. `/api/releases` returns both, with GitLab answers cached for 2 to 3 minutes.
- **Session state on each card:** a card that names its session shows a pulsing green dot while it or anything it started works and a static blue one when all are idle, how many of the sessions and subagents it started are still active, and its PRs as open of total, such as `2/5 PRs`. Checked every minute.

### On the page

- Cards start collapsed; only you open them. An open card closes again when it moves to another column or its session rewrites it.
- Text on an open card can be selected and copied, including titles and options. Releasing the mouse after a selection does not close the card or pick an option.
- ```` ``` ```` fences show as code blocks with a Copy button. A pressed Copy stays green with **Copied** until you reload the page.
- Once you answer, a card moves to Working and shows only its summary.
- If the workspace chip you last picked has no cards left, the page shows all.

### Decision pages

A waiting card can link a decision page: an `.html` file inside `../decision-docs` (or `DASHBOARD_DOCS`), built by the page generator in [`skills/sc-decision-html/generator`](skills/sc-decision-html/generator). Pass it with `set --decision PAGE` or a `decision` field in `card` JSON. The card shows **Open the decision page**, which opens it full-screen. **Send answers** sends the page's prompt as the answer, and refuses when no question has an answer. Closing the window asks first when the page has answers, because the page does not save them. The dashboard serves these pages at `/docs/<path>` (`lib/docs.ts`), with the real path checked so symlinks cannot point outside, and sends them with `X-Frame-Options: SAMEORIGIN`.

The generator sets `data-page-type` and a strict CSP (`default-src 'none';`, no `unsafe`, `*` or remote source).

## Rebuild and tests

The server runs the built app. After a code, widget, or config change:

```sh
npx next build
```

Then restart the server.

```sh
npm test    # CLI selftest, next build, end-to-end tests
```

Tests import `.ts` files directly, which needs Node.js 24.
