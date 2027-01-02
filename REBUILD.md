# Scylla: rebuild guide

How the dashboard in `/Users/garrefa/workspaces/dashboard` works, in enough detail to build it again. It describes the code as of 2026-12-20. The appendix copies the files that must match exactly. When this guide and the code disagree, the code is right.

## Contents

1. What it is for
2. The parts and how they fit
3. Requirements and settings
4. Folder layout
5. Data files and the card format
6. The `dashboard` command
7. The life of a card
8. HTTP API
9. Live updates
10. The page, feature by feature
11. Text formatting on cards
12. GitLab: PR tags, Unreleased, Release (12a Costs, 12b the Flow page)
13. Stuck-work alerts
14. Look and feel
15. Security
16. Running it on the Mac
17. Tests
18. Rules for the sessions that use it
19. Lessons and known limits
20. Build order and acceptance checklist
21. Appendix: exact files

## 1. What it is for

One person (the owner) runs many Claude Code sessions at once. Each session keeps **one card**. The dashboard shows the cards in three columns, and the owner answers a waiting session from the page, on a computer or a phone. The answer wakes the session.

Goals, in order:

- **The owner never has to look anything up.** A waiting card holds the situation, every question, every option with its cost and effect, a recommendation with its reason, and any commands to run.
- **An answer reaches the session within a second or two**, and the page says when it hasn't.
- **It is private.** It runs on the owner's Mac and is reachable only on the local network and Tailscale.
- **It is small.** No database, no login system, and no dependencies other than Next.js and React. Cards are JSON files.

A waiting card can instead link a decision page (a generated HTML page with the questions). The owner opens it full-screen from the card and sends its prompt from there.

## 2. The parts and how they fit

```text
Claude session                        Mac                                  Owner's browser
--------------                        ---                                  ---------------
dashboard card/set  --writes-->  data/cards/<session>.json
                                        | fs.watch
                                        v
                                 Next.js app (server.mjs)  --live stream-->  the page
                                        ^                                     |
dashboard wait  <--reads--  data/answers/<session>.txt  <--writes--  POST /api/answer/<session>
                                        |
                                        +-- glab CLI --> GitLab (PR states, unreleased list, releases)
                                        +-- Claude app and Codex files (is a working session idle?)
```

| Part | Technology | Job |
|---|---|---|
| `dashboard` | One Python file, standard library only | Sessions write cards and wait for answers |
| `data/` | JSON and text files | The only storage, shared by the command and the website |
| Website | Next.js App Router, React, TypeScript | Shows cards, takes answers, talks to GitLab |
| `server.mjs` | Node HTTP server around Next.js | Listens only on chosen private addresses |
| `start.sh` and a launchd job | Shell, macOS | Finds the addresses, starts the server, keeps it running |

The command and the website never call each other. They share only the files in `data/`, so a session can write a card while the website is down.

## 3. Requirements and settings

- macOS. launchd and the Claude desktop app's file locations are Mac-specific.
- Node 24. The tests import `.ts` files directly, which needs Node's built-in type stripping. The installed version is 24.22.2, through nvm.
- Python 3 with no packages.
- GitLab CLI (`glab`), installed with mise and signed in to gitlab.com. It needs read access to the projects, and permission to start pipelines on `stage` for the Release button.
- Tailscale, with its command at `/usr/local/bin/tailscale`.
- npm packages: the versions in the appendix's `package.json`. Nothing else.

| Variable | Default | Used by | Meaning |
|---|---|---|---|
| `DASHBOARD_DATA` | `data/` in the app folder | Both | Where cards, answers and the key live |
| `DASHBOARD_PORT` | `8792` | Both | Website port. `0` picks a free one (tests) |
| `DASHBOARD_BIND` | `127.0.0.1` | Website | Comma-separated addresses to listen on |
| `DASHBOARD_GLAB` | `~/.local/share/mise/installs/glab/latest/bin/glab` | Website | Path to `glab` (tests use a fake) |
| `LINEAR_API_KEY` | None | Website | Reads each issue's parent for "Group by parent". Without it, the page says so when grouping is on |
| `DASHBOARD_LINEAR` | `https://api.linear.app/graphql` | Website | Linear's address (tests use a fake) |
| `DASHBOARD_RELEASE_WORKSPACE` | `oh-vekt0r` | Website | The cards' workspace tag for the release project |
| `DASHBOARD_DOCS` | `../decision-docs` beside the app folder | Both | Where decision pages live: the command checks `--decision` against it, the website serves `/docs/` from it |
| `DASHBOARD_RELEASE_REPO` | `oddh/vekt0r` | Website | GitLab project for Unreleased and Release |
| `DASHBOARD_RELEASE_REF` | `stage` | Website | Branch for Unreleased and Release |
| `CLAUDE_CODE_HOST_SESSION_ID` | Set by the Claude app | Command | Which app session wrote the card |
| `CODEX_THREAD_ID` | Set by Codex in its shells | Command | Which Codex thread wrote the card; read before the Claude variable |
| `DASHBOARD_CODEX_STATE` | the highest `~/.codex/state_<n>.sqlite` | Both | Codex's state database, read only: thread titles, activity and logs |

Fixed in the code, so change them for another setup: the Deploys address (`https://infra.oddh.io/status/`), the Linear workspace (`oddh`), the pipeline name (`release`) and port 8790 for relative links.

## 4. Folder layout

```text
dashboard               the command (executable Python file)
card-example.json       a full example card; also used by the command's self-test
README.md               short instructions for sessions
server.mjs, start.sh    start the website
next.config.ts, tsconfig.json, package.json
app/
  layout.tsx            page shell, and the theme script that runs before first paint
  page.tsx              the whole page: state, boxes, windows, columns, cards
  notices.tsx           the notifications panel, and the one live stream both pages read
  parts.tsx             icons, text formatting, folds, commands, questions, theme switch
  globals.css           shared styles and the cards page's
  flow/                 the Flow page: page.tsx, layout.tsx, flow.css
  odd-humans.css        copy of the brand tokens (only the font paths differ)
  fonts/                Sora-Variable, Inter-Variable, Inter-Latin (.woff2)
  api/cards/route.ts
  api/events/route.ts
  api/answer/[session]/route.ts
  api/dismiss/[session]/route.ts
  api/done/route.ts
  api/flow/route.ts
  api/releases/route.ts
  api/release/route.ts
  api/release/log/[job]/route.ts
  docs/[...path]/route.ts  decision pages from decision-docs, on the dashboard's own origin
lib/
  store.ts              card types, reading and writing data/, the key, dismiss, done count
  questions.ts          questions of a card; the text sent as the answer
  links.ts              PR links read PR#<number>; which app a session id belongs to and its link
  codex.ts              reads Codex's state database (threads), read only
  copy.ts               copy to clipboard, with a fallback for plain http
  blocks.ts             splits card text into paragraphs, lists, quotes, tables and code fences
  releases.ts           state of each linked PR
  release.ts            unreleased list; follow and start a release; job logs
  stuck.ts              stuck-work alerts
  sessioninfo.ts        each card's session: working or idle, sessions and subagents it started, its PRs, its project
  procs.ts              the processes a session runs now, and the machine widget's samples
  procs-snap.ts         shared process types, redaction and the session id
  procs-linux.ts        Linux snapshot from /proc
  procs-win.ts          Windows snapshot, from procs_win.py
  procs_win.py          Windows process list, times, memory, I/O and session id
  steps.json            the 23 steps of the agentic flow, shared with the command
  flow.sql              the tables of data/flow.db, shared with the command
  flowdb.ts             opens data/flow.db
  flowsync.ts           fills it from GitLab and the session logs
  flow.ts               works out the queue, timelines, averages and blocked calls
  docs.ts               decision-docs folder, and the check that a page is generated
test/                   node:test files; codex-state.mjs builds a hand-made Codex database for them
data/                   created at run time; never served
```

`pr-metrics/` (a separate pull request report) and `design/` (old mockups) sit in the same folder, but the dashboard doesn't use them. The folder is the git repository `oddh/xodd/dashboard` on GitLab (private, branch `main`). `.gitignore` keeps out `data/` (cards, answers and the key), build output, local tool state, `pr-metrics/`, `.site/` and `design/`.

## 5. Data files and the card format

### Files

| Path | Content |
|---|---|
| `data/cards/<session>.json` | One card per session |
| `data/answers/<session>.txt` | Answers not read yet. A second answer is added after a blank line |
| `data/answers/done/<session>-<unix seconds>.txt` | Answers a session has read, or that a new card cleared |
| `data/dismissed/<session>.json` | Cards the owner dismissed. Nothing is deleted |
| `data/done-since` | Time of the last Reset of the done count |
| `data/flow.db` | The Flow page's history, in SQLite (section 12b), and the last good costs and unreleased list, in its `meta` table |
| `data/.key` | The owner's key. Mode 600 |
| `data/server.log` | Output of the website, without the key |

Every write goes to a `.tmp` file first and is then renamed, so a reader never sees half a file. Readers skip a card that isn't valid JSON.

Times are UTC in the form `2026-12-13T09:30:00Z`, with no fractions. Both sides must write this exact format, because times are compared as text.

Session names match `^[a-z0-9][a-z0-9-]{0,39}$`. The name becomes a file name, so both the command and every route that takes a session name check it.

### Stored card

Fields the session sends:

| Field | Type | Meaning |
|---|---|---|
| `title` | text | Starts with the issue code, such as `ODD-415: intake screen` |
| `status` | `waiting`, `working` or `done` | Any other value lands in the Done column |
| `issue` | text | Issue code |
| `workspace` | text | Filter tag. See "Workspace" below |
| `about` | text | The situation in plain words |
| `needs` | text | The headline of a waiting card |
| `context` | list of `title`, `text`, `quote`, `code` | Closed sections of extra explanation |
| `questions` | list | See below |
| `stops` | text | What the answers do **not** approve |
| `commands` | list of text | One per entry, in the order to run them |
| `background` | `checked`, `ruled_out`, `assumptions` (lists) | What was already looked at |
| `links` | list of `label`, `url` | PRs and pages |
| `subsessions` | list of `name`, `status`, `note` | Subagents and background jobs |

A **question** has `question`, `options`, `recommend` and `why`, and can have `about` and `words` (a list of `term` and `meaning`).

An **option** has `answer` and `means`, and can have `work`, `impact`, `aws_cost` (`monthly`, `one_off`), `pros`, `cons`, `use_when`, `not_when`, `example`, `code` and `note`.

Fields the system adds:

| Field | Set by | Meaning |
|---|---|---|
| `session` | command | The card's name |
| `app` | command | `id` and `title` of the Claude app session or Codex thread, or `null` |
| `updated` | command, on each save | When the session last wrote the card |
| `listening` | `dashboard wait`, when it starts | The session is waiting for an answer |
| `answered` | website | When the owner last sent an answer |
| `picked` | `dashboard wait`, when it takes the answer | The session has it |

`recommend` is counted **from 1 in what a session sends** and **from 0 in the stored file**.

Older formats still display:

- `set` stores its single question in the card's own `needs`, `options`, `recommend` and `why`. `questionsOf()` turns these into a list of one question.
- Options can be plain text.
- `decision` holds a decision page's path inside the decision-docs folder, such as `oh-vekt0r/odd-524-waiting-on-you/index.html`.

### Workspace

The default is the name of the main repository's folder, from `git rev-parse --path-format=absolute --git-common-dir`. A session in a worktree therefore gets its repository's tag. Outside a repository it's the current folder's name. A `--workspace` (or JSON `workspace`) that contains a `/` is treated as a folder and turned into its repository's name the same way, so a session that passes its worktree path still files under its repository; any other value is kept as given.

### App session

When `CLAUDE_CODE_HOST_SESSION_ID` matches `^local_[0-9a-f-]{36}$`, the command stores it. It reads the title (at most 120 characters) from `~/Library/Application Support/Claude/claude-code-sessions/*/*/<id>.json`. That isn't a public format, so a missing file only means an empty title.

When `CODEX_THREAD_ID` is a uuid, the command stores that instead, with the title from the `threads` table of Codex's state database (its `name` once Codex gives one, else `title`, the first prompt). Codex's sandbox must let the session write `data/`: see the README. A Codex thread is its own transcript, so its `cli` id is the same uuid. The page tells the two apart by the id: `local_<uuid>` opens `claude://claude.ai/epitaxy/<id>`, a bare uuid opens `codex://threads/<id>` (`appOf` in `lib/links.ts`).

## 6. The `dashboard` command

| Command | What it does |
|---|---|
| `dashboard card <session> [FILE]` | Saves a card from a JSON file, or from standard input without `FILE` |
| `dashboard set <session> ...` | Saves a card from flags: status updates, or one question |
| `dashboard wait <session> [--every 1]` | Blocks until the owner answers, prints the answer and exits |
| `dashboard list` | Prints every card, with its subsessions, sorted by status and workspace |
| `dashboard url` | Prints the page addresses with the key: `DASHBOARD_BIND` when set, otherwise `127.0.0.1` |
| `dashboard selftest` | Tests the command in a temporary folder |

### `card`

This is the main way to ask for a decision. `card-example.json` (in the appendix) shows every part. The checks are strict and name the bad field, for example `card not saved: questions[0].recommend: must be an option's number, 1 to 2`. The check is one small recursive function over a shape description, with `*` marking required fields.

It refuses:

- an unknown field, a wrong type, a missing required field or empty text
- a status other than `waiting`, `working` or `done` (the default is `waiting`)
- a waiting card without `about` or without a question
- a question with fewer than two options, or two options with the same answer
- two questions with the same text
- a `recommend` that isn't an option's number
- a command with a line break

Required fields: `title`; in a question `question`, `options`, `recommend` and `why`; in an option `answer` and `means`; in `aws_cost` `monthly`; in `words` both; in `context` `title`; in `links` both; in `subsessions` `name` and `status`.

When `needs` is missing it becomes the question's text, or `3 questions for you` when there are several, or `Answer the decision page` when the card only opens a page. A session should set a real summary when there are several questions. There are no length limits.

### `set`

```sh
dashboard set <session> --title T --status waiting|working|done
  [--issue ODD-1] [--workspace W] [--link "Label=url"]... [--sub "name:status:note"]... [--command CMD]...
  # waiting, exactly one question:
  --about TEXT --needs "QUESTION?" --option "ANSWER :: WHAT IT MEANS" (2 or more) --recommend N --why TEXT
  # details for option N, each written as 'N=text':
  --work --impact --aws-cost 'N=per month :: one-off' --use-when --not-when --example --code --note
  --pro --con                                  (repeatable)
  --checked --ruled-out --assumption           (repeatable, for the whole card)
  --stdin                                      (read the flags from standard input)
```

- A waiting card is refused without its situation, its question, two explained options, a valid recommendation and a reason. The message lists what a waiting card needs.
- `--needs` with more than one `?` is refused and points to `dashboard card`. `--decision PAGE` replaces the options: the page must be an `.html` file inside the decision-docs folder (`DASHBOARD_DOCS`, default `../decision-docs`) with `data-page-type="decision"`. The `card` JSON takes the same `decision` field instead of `questions`.
- Each per-option flag works once per option, except `--pro` and `--con`.
- `--link` splits at the first `=`. `--sub` splits at the first two `:`.
- `--stdin` reads one `--flag value` per line with nothing expanded, so quotes, `$` and backticks are safe. A line that doesn't start with `--` continues the value above, kept as typed. A line that starts with an unknown `--flag` is refused; indent it if it's part of the text.

### What every save does

1. Removes terminal colours and control characters from the text.
2. Replaces the whole card. `answered`, `listening` and `picked` disappear with the old one.
3. Moves an unread answer for the old card to `answers/done/` and prints it, so it can never be taken as the answer to a new question.
4. Prints a hint when an option lacks `work`, `impact`, `aws_cost`, `pros`, `cons` or `use_when`. This doesn't stop the save.
5. For a waiting card, prints the exact `dashboard wait` command to run in the background.

A save doesn't delete an older copy of the card in `data/dismissed/`.

### `wait`

1. Stamps `listening` on the card.
2. Looks for `data/answers/<session>.txt` every second.
3. When it's there, moves it to `answers/done/`, stamps `picked`, prints `The owner typed this answer on Scylla:` and the answer, and exits with code 0.
4. Exits with an error if its parent process ends. An orphaned wait must never swallow an answer.

The session runs it as a background command. Claude Code wakes the session when that command finishes, and that is the whole wake-up mechanism.

### `url`

Each address is its own site for the browser, so the key must be opened once on every address and every device. The key is made on first use: 24 random bytes as URL-safe text.

## 7. The life of a card

1. A session saves a waiting card and starts `dashboard wait`. The card appears in **Needs you**.
2. The owner answers. The website adds the text to `data/answers/<session>.txt` and stamps `answered`.
3. The card moves to **Working** at once, without waiting for the session. Its questions disappear.
4. `dashboard wait` takes the answer and stamps `picked`. The card says **Answer received**.
5. The session saves a new version: `working`, `done` or another question.
6. The owner dismisses a finished card. If the session saves it again, it comes back. Cards whose Claude app session is archived are dismissed by the server at start and every 10 minutes, whatever their status (`dismissArchived` in `lib/sessions.ts`).

The page works these out from the times:

| State | Rule |
|---|---|
| Answered | `answered` exists and is not older than `updated` |
| Received | Answered, and `picked` is not older than `answered` |
| Listening | `listening` is not older than `updated` |
| Not picked up | Answered, not received, and more than 15 seconds since `answered` |

| Column | Cards |
|---|---|
| Needs you | `waiting`, not answered |
| Working | `working`, and `waiting` cards that are answered |
| Done | Everything else |

## 8. HTTP API

Every response has `Cache-Control: no-store`. "Key" means the `X-Dashboard-Key` header must hold the owner's key; otherwise the answer is 403.

| Route | Key | Result |
|---|---|---|
| `GET /api/cards` | No | Every card, as JSON |
| `GET /api/events` | No | Live stream of every card. See section 9 |
| `POST /api/answer/<session>` | Yes | Saves the plain-text body as the answer. 404 unknown or bad session, 413 over 64 KB, 400 empty |
| `POST /api/dismiss/<session>` | Yes | Moves the card to `dismissed/`. 404 unknown session, 409 for a waiting or working card |
| `GET /api/done` | No | `count` and `since` |
| `POST /api/done` | Yes | Resets the count |
| `GET /api/releases` | No | `states` (by PR address), `workspace`, `unreleased` (a list, or `null` when unknown), `stuck` (reasons by session) and `info` (`{ working, sessions, agents, prs, open, project }` by card, for cards that name their session) |
| `GET /api/parents` | No | `parents` (`{ issue, title }` by sub-issue code) for the issues on cards, and `error` when Linear could not be read |
| `GET /api/procs/<card>` | Yes | `procs`: what the card's session runs now (see "Process view") |
| `GET /api/layout` | No | The widget grid's saved layout: `{ items }`, an ordered list of `{ id, span, hidden? }`, or `null` before the first save |
| `POST /api/layout` | Yes | Saves `{ items }` to `data/layout.json` after `validLayout` (`lib/layout.ts`): at most 100 items, ids like card names, `span` rounded and kept to 1–6, `hidden` a boolean; 400 otherwise |
| `GET /api/machine` | Yes | The machine widget: `times`, `cores`, `memTotal`, and the sessions' `totals` and `top` 5 for `cpu`, `mem`, `disk` and `net` (see "Usage widgets") |
| `GET /api/release` | Yes | `repo`, `ref`, `run` and `jobs`. 502 when GitLab fails |
| `POST /api/release` | Yes | Starts a release: 202. 409 when one is queued or running, 502 when GitLab fails |
| `GET /api/costs` | Yes | This month's estimated bills for GitLab, CodeRabbit and AWS (section 12a) |
| `GET /api/flow?view=` | No | `queue`, `issues`, `issue&id=ODD-1`, `averages&from=&to=&size=` or `blocked&from=&to=`. Answers from the database, and starts a read of GitLab and the logs when the last one is older than 2 minutes |
| `GET /api/release/log/<job>` | Yes | The job's log as text. 404 for a bad job id or when there is no log yet |
| `GET /docs/<path>` | No | A generated page from decision-docs, as HTML with `X-Frame-Options: SAMEORIGIN`. 404 for any other file: a path part outside `[\w-][\w.-]*`, not `.html`, outside the folder after symlinks, or not built by the generator |

All routes use the Node runtime. The ones that read live data are marked `force-dynamic`, or Next.js would save their first answer at build time.

The answer body is read in pieces and stops at 64 KB, so a huge request can't fill memory.

## 9. Live updates

`/api/events` is a server-sent event stream. It sends the full list of cards on connect and again after each change. There is no partial update: the list is small, and sending everything can't get out of step.

- It watches the `data/cards` folder with `fs.watch` and waits 150 ms after the last change, because each write makes several events.
- It sends a comment line every 25 seconds to keep the connection open.
- It closes the watcher and the timers when the browser leaves.
- **Compression must be off** (`compress: false`). Compression holds the stream back, and updates arrive late or not at all.

The browser uses `EventSource`, which reconnects by itself. The bar shows **Connecting…**, **Live** or **Reconnecting…** with a coloured dot.

Other refresh times: ages on cards every 30 seconds, GitLab data every 60 seconds and half a second after the linked addresses change, and the done count whenever cards change.

## 10. The page, feature by feature

One page, in this order: bar, boxes (CPU, Memory, Disk, Network, Costs, Deploys), workspace filter, key notice, three columns.

### Bar

The logo with its name (the page's `h1`, an image with the alt text "Scylla", and the link to the cards page from every page; `header.png`, the blackletter Scylla wordmark, 44 px tall, one-colour art that CSS tints black on the light theme and white on the dark one), the menu buttons (one numbered folder each in `menu/public/` or the gitignored `menu/personal/`, ordered by the number; `next.config.ts` lists them in the gitignored `menu/items.ts`; see `menu/README.md`), the connection state and the light/dark switch. The owner's personal buttons are `1-flow` (**Flow**, marked current on the Flow page), `2-unreleased` (**Unreleased** with a counter of merged, unreleased PRs from every workspace, which opens their list) and `3-deploys` (**Deploys** with a rocket icon; opens the deploys page in its own window). A fresh clone has no menu buttons. There is deliberately no headline such as "Nothing needs you": the column headings already count the cards. The browser tab reads `(2) Scylla` when two cards need the owner, counted across all workspaces.

### Notifications

`app/layout.tsx` puts every page inside `Shell` (`app/notices.tsx`), which shows the notifications panel on the right of the Flow page. The Cards page has none, because its Needs you column lists the same cards. `Shell` holds the only `EventSource`, and pages read the cards with `useFeed()`: on plain http a browser allows six connections to one address, so a second stream per tab would soon block the page.

- **What notifies:** each card in Needs you, from every workspace, newest first. It shows what the session needs, the session's title, the issue and the age. It goes away when you answer.
- **Click:** opens `/#card=<session>`. The Cards page removes that from the address, shows all workspaces when the filter hides the card, opens the card, scrolls to it and moves focus to it.
- **Dismiss:** the X hides one notification, and Dismiss all, above the list, hides every one. The card stays in Needs you, and the session is told nothing. The dismissal is kept in this browser with the card's `updated`, so a card its session rewrites notifies again. The rules are in `lib/notices.ts`.
- **Collapse:** 320 px open. Collapsed, the panel is hidden, and a bell with the count sits at the right end of the bar, also when the count is 0; it opens the panel again. The state is kept, and `app/layout.tsx` sets it before the first paint. Below 768 px the panel always starts collapsed, and the open panel lies over the page. Escape or a click on a notification closes it there.
- **Width:** the Flow page follows the width beside the panel (`@container`), not the window's width.

### Boxes

| Box | Shows | Click |
|---|---|---|
| Costs / month | Bills and usage bars, two columns wide, numbers in Brazilian style ($1.079,19). A use that credits or a free trial pay for shows struck through in place of the bill (`covered`): AWS "~~$149,78~~ / $1.079,19 credit", CodeRabbit "~~$911,00~~ - 272 reviews" (carrots at $1 each) until `CR_TRIAL_END`; GitLab "$0,00 · 11.841 / 50k". The total counts only what is billed. Only with a key | Each name opens its billing page; a click anywhere else asks every service again (at most once a minute; an AWS refresh costs about $0.02) |
| Deploys box: Unreleased | Changes merged but not released. The server keeps the last good list in `data/flow.db`, so a GitLab error or a restart shows it again; `–` while the page loads, `?` only when GitLab has never answered, and the page never swaps a known count for `?`. The page asks as soon as it loads, then every minute. Failures go to `data/server.log` as `unreleased: <reason>` | Opens the list |
| Deploys box: Deploys | An "open elsewhere" icon on top of the box, with the unreleased count in a small line under it | Opens the deploy status page in its own 1200 × 850 window. A click with Cmd, Ctrl or Shift behaves like a normal link |

Deploys can't be an embedded window. The status page sends `frame-ancestors 'none'`, Google refuses to show its sign-in inside another page, and browsers keep an embedded page's storage apart, so the owner would look signed out.

### Workspace filter

Pills for **all** (lowercase) and each workspace found on a card, each with its number of waiting cards when there are any. A card without a workspace counts as `other`. The choice is kept in the browser. `?workspace=<name>` in the address wins over the kept choice. When the chosen workspace has no cards once the cards load, the page shows All instead (the kept choice stays, so it comes back if that workspace gets cards again); otherwise every card would be hidden and the pill to clear it would be gone.

The filter applies to the columns and to Unreleased. Unreleased shows its list for All and for the release repository's own workspace, and 0 for any other.

### Key

`dashboard url` prints addresses ending in `#k=<key>`. The page saves the key in the browser's local storage and removes it from the address bar at once. The part after `#` is never sent to the server. Without a key the page shows a notice and is read-only: Send is disabled, and the done-count reset, Dismiss and the process view are off.

### Columns

The columns are Working, Needs you, then Done. Cards are sorted by `updated`, newest first. Empty columns say "No session is working." or "Nothing finished yet." (in Done, "All finished cards are dismissed." when its counter is above zero); an empty Needs you column says nothing. Grey placeholders show while loading.

**Group by parent**, a chip beside the workspace chips (off at first, kept in the browser as `dashboard-group`), puts sub-issue cards under their parent's card, 20 px further in for each level, up to three (`groupCards` in `lib/parents.ts`).

- Grouping stays inside each column, so the columns keep their meaning and counts. A group stands where its newest card would.
- A parent with no card in the column is a line of text, `ODD-1: title`, with `· in Working` when another column has its card.
- Several cards on one issue stay together, above its sub-issues. An indented card says "Sub-issue of ODD-1." to screen readers.
- The parents come from Linear in one request for all issues on cards, by the card's `issue`. The page asks for them only while grouping is on, when the issues change and every 5 minutes; the server reuses each answer for 5 minutes and keeps the last one when Linear fails. The page then shows the reason above the columns.

The **Done** header also has:

- Done's counter is not the cards in the column but the sessions with a `done` card saved since the last reset, dismissed ones included. Each session counts once. `POST /api/done` resets it; the page has no button for that.
- **Dismiss**, at the end of Done's heading, with the key and only while the column has cards: a hold-to-confirm button (APP-GUIDE "Hold-to-confirm button", `HoldButton` in `app/cardparts.tsx`). Held for 1.5 seconds, mouse, touch, Space or Enter, it fills from the left and then dismisses every card the column shows (the workspace filter applies). Letting go earlier cancels. A status line tells screen readers each step.

### Widget grid

The top row is a grid (`app/widgetgrid.tsx`, columns at least 11rem wide, as many as fit). Each widget sits in a cell whose width is its span in columns (1 to 6); a widget that shows nothing takes no place. Narrower screens cap the width: 3 columns under 1100 px, 2 under 768 px, the full row under 480 px. The layout lives on the server in `data/layout.json`, so every device shows the same row; the row waits for it before it draws, so it never jumps from the default order. **Edit widgets**, at the right above the grid and shown only with the key, turns on edit mode: each widget gets a dashed outline and a bar with its title and buttons to move it earlier or later, make it narrower or wider, and remove it (hidden, not deleted). It can also be dragged onto another widget to take that place; the target shows a full ultraviolet outline and tint. Widgets don't react to clicks while editing. A bar above the grid lists the hidden widgets as **+ name** chips that bring them back at the end, and **Reset layout** goes back to each widget's default order and width. Every change saves at once; a failed save says so in that bar. A widget the saved layout doesn't name (a new one) shows at the end; ids that no longer exist drop. Height is not adjustable: each widget's content sets it.

### Usage widgets

The top row starts with four shared widgets (`widgets/public/machine.tsx`), each two columns wide by default and shown with the key. They show the Claude and Codex sessions that use the most of this computer, one box per measure: CPU (percent of the whole machine), memory (footprint on macOS, resident memory elsewhere), disk and network (bytes per second, read plus written, in plus out). Network needs macOS. Each graph draws the five biggest sessions of that measure now, one line each in `--oh-graph-1` to `--oh-graph-5`, with a key below in the same order that names each session and gives its number now (the table view the brand asks for). The number beside each title is all sessions together; for memory, out of the Mac's total. CPU numbers, the total and each session's, are a share of the whole Mac (the `ps` percentage, which counts against one core, divided by the number of cores), so the five add up to at most the total. Beside each share is the number of cores it keeps busy (100% of one core is 1 core), and the heading says how many of the Mac's cores all sessions keep busy. macOS does not say which core a process runs on, so this is a count, not a list of cores. The four boxes share one request to `GET /api/machine` every 3 seconds. Clicking a session opens it in Claude or Codex (`appOf` in `lib/links.ts`). Until the first answer each box shows a skeleton in its own shape (APP-GUIDE "Loading skeleton": `.bone` blocks in `app/globals.css`, shown after 300 ms so fast loads do not flash); Costs and the unreleased count use the same blocks while they load.

`machine()` in `lib/procs.ts` measures every process the same way as the process view, at most every 2 seconds however many pages ask. Each process belongs to the session whose id is in its environment (`CLAUDE_CODE_HOST_SESSION_ID`, or `CODEX_THREAD_ID` for Codex), else to its parent's session; processes of no session are left out. Session titles come from `recentSessions()`. It keeps 3 minutes of samples in memory, so the history starts when a page first asks after a restart. Disk and network are the change since the previous sample; a process seen for the first time has none. Only session ids and titles leave the server, no command lines and nothing else of the environment.

### Process view

With the key, an open Working card whose session is known ends with what that session runs now (`ProcView` in `app/cardparts.tsx`), busiest first, with a total line: CPU, memory, disk read and written, network in and out. Disk and network are totals since each process started. It reads `GET /api/procs/<card>` (key needed) every 2 seconds while the card is open.

`lib/procs.ts` finds the processes: the ones whose environment has `CLAUDE_CODE_HOST_SESSION_ID=<id>` (the Claude app sets it on the session's `claude` process; for Codex, `CODEX_THREAD_ID` in its shells), and everything they started. On macOS, CPU and memory come from `ps`, memory as the physical footprint from `proc_pid_rusage` (a short `/usr/bin/python3` helper, `DASHBOARD_PYTHON` to change it) with `ps` RSS as the fallback, disk bytes from the same call, and network bytes from `nettop -n`. On Linux the same numbers come from `/proc` (`stat`, `status`, `io` and `environ`); CPU is the change in process ticks between samples. On Windows, `lib/procs_win.py` lists processes and reads times, working set, I/O counters and the session id; CPU is the change in process time between samples. Linux and Windows leave network bytes empty. The environment holds tokens, so only that one variable is matched and none of it is returned; command lines lose anything that looks like a secret and stop at 300 characters. A background command whose shell has ended belongs to the system's first process, so it drops out of the list. Passing a fake `exec` to `sessionProcs` or `machine` still uses the macOS commands, so the tests can run on any system.

### A closed card

The whole head is one button. On an open card its text, the option buttons and the question titles stay selectable (`user-select: text`), and a click that ends a text selection (`selecting()` in `app/parts.tsx`: `getSelection()` isn't empty) doesn't toggle the card, pick an option or fold a question. It shows:

- a status dot, the title (at most two lines) and an arrow
- for a waiting card, the question (`needs`) as the title, with the card's title under it
- a status dot before the title: red in Needs you, grey in Done; in Working, pulsing green while the session, a subagent or a session it started works, and static blue (`--oh-info`) when all of them are idle, with the state in words for screen readers
- a line of small facts split by middle dots: the project, then any of **Answered** or **Answer received**, **Answer not picked up**, **Not listening**, `3 questions` or `2 of 3 answered`, **Unreleased**, and the counts `2 sessions`, `3 agents` and `2/5 PRs` (open of total; `0/5 PRs` when none is open) when above zero. The card shows no age.
- stuck-work reasons (such as `Session idle 20 min`), in warning colour on a line of their own at the bottom of the head

**Unreleased** appears only in Done, when a linked PR is merged but not released. A card whose answer isn't picked up gets a red outline and shakes every 2 seconds (no shake when the system asks for less motion).

Ages read `now`, `5 min ago`, `3 h ago` (up to 48 hours) or `4 d ago`.

### An open card

A click opens the card's body in a window that almost fills the page (`CardModal` in `app/cardparts.tsx`: a `<dialog>` up to 1100 px wide and the page height less 48 px, the full screen under 640 px), with the title and a close button in a header that stays at the top. Escape closes it. The page remembers which column a card was opened in, so a card that moves to another column closes.

The window title is the question on a one-question waiting card. On a waiting card with several questions, or with a decision page, it is `needs` when that is a real summary, otherwise the work title. Working and done cards keep the work title.

The body of a waiting card, from top to bottom. Each part shows only when it has content:

1. **Situation**: `about`
2. **Where this stops**: `stops`
3. "Open the decision page", on waiting cards that have one, shown even when the card is collapsed. It opens a full-screen `<dialog>` with the card title, "Send answers" and a close button, and the page in an iframe from `/docs/<path>`. The route `app/docs/[...path]/route.ts` (checks in `lib/docs.ts`) serves only files under the decision-docs folder (real path checked, so symlinks out are refused) that the generator built: a `data-page-type` and a CSP starting `default-src 'none';` with no `unsafe`, `*` or remote source. Same origin, so "Send answers" reads `#page-prompt` from the iframe and posts it to `/api/answer/<session>`; it refuses when no question has an answer, and closing asks first when the page has answers. Cards start collapsed, and the open state is keyed by column and `updated`, so a move or a rewrite closes the card. A decision-page card has no questions on the card: the page holds them.
4. Questions, **only while the card waits for an answer**
5. Commands, numbered, each with its own Copy button that says **Copied** or **Copy failed** for 2 seconds. A pressed button then stays green with a check until the page reloads, for that version of the card only (`copyMark` in `lib/copy.ts`, the card from `CopyScope` in `app/parts.tsx`)
6. **More**: `context` as closed sections, "Background and what was ruled out", subsessions, links, the issue, **Open in Claude**, and the session's app title and name
7. A warning when the session isn't listening or hasn't read the answer, with a link to open it in Claude
8. The answer form

A working or done card still shows `about`, `context`, `needs`, commands, background, subsessions, links and the session, in that order. With the key, the process view comes last, below everything else.

Waiting cards not yet answered also have Dismiss beside the send button. After a confirm, it posts `NUDGE` from `lib/questions.ts` as the answer, which tells the session the owner already replied in their conversation in Claude or Codex.

### Links on a card

- A GitLab merge request link always reads `PR#<number>`, whatever label the session wrote, and has a tag with its state.
- The issue links to the card's own link containing `/issue/<ID>`, or else to `https://linear.app/oddh/issue/<ID>`.
- **Open in Claude** goes to `claude://claude.ai/epitaxy/<app session id>`, only when the id has the expected form.
- A relative link address points to the same host on port 8790 under `/board/`, where a separate server keeps decision documents. Decision pages on cards use `/docs/` instead.
- Only `http` and `https` addresses become links. Anything else is dropped.

### Questions

One question shows directly. Several become numbered sections, with the first one open. Each section's header shows the question and **No answer yet** or **Your answer: …**, and a check replaces the number once it's answered. **Next question** closes the current section, opens the next, moves the keyboard focus there and scrolls to it.

Inside a question: its `about`, a closed "Words used here" section, the recommended option first, the other options, and a text box.

Each option shows:

- a button with a circle, the answer, and the tags **Recommended** and **Your choice**. Only the chosen option has an outline. Clicking a chosen option again clears it
- what it means
- on the recommended option, the reason (`why`)
- closed sections: "Work, impact, cost, pros and cons", "Examples and use cases" (use it when, not when, example), "Sample code" with a Copy button, and "More detail"

The text box is "Or write your own answer", and becomes "Add a note (optional)" once an option is chosen. A question counts as answered with a choice, a text or both.

### Sending

- One Send button per card. It's disabled until at least one question has an answer. Cmd+Enter or Ctrl+Enter also sends.
- With several questions it reads `Send 2 of 3 answers`, and a line names the questions still open. The owner can send anyway.
- `stops` shows under **Where this stops**, after the situation, so the owner sees what isn't being approved before the questions.
- Half-finished answers are kept in the browser and survive a reload. They're stored under the session **and the question's text**, so a rewritten card never shows an answer to a different question. Sending clears them.
- After sending, the card moves to Working and says "Answer sent", with a small box "Add to your answer". Text sent before the session reads the first answer reaches it together with that answer.

What the session receives:

- **One question:** the chosen answer or the owner's text. A note goes on its own line as `Note: …`.
- **Several:** the card's title and a numbered list:

```text
ODD-415: intake configuration screen

1. When should a change on this screen take effect?
   Answer: Only when the Builder publishes
   Note: but show a reminder

2. Who can see the secret of a web address?
   Answer: No answer yet.
```

### Windows

Both are native `<dialog>` elements, closed with the X, Esc or a click outside.

**Unreleased PRs** lists each change as `PR#<number>` (or "Commit" when no PR number is found) and its title. It has its own message for "everything is released" and for "GitLab didn't answer".

**Release** shows the last run: state, start time, commit and a GitLab link. Under it are the jobs. A finished job that wasn't skipped has a Log button. A log longer than 200,000 characters shows only its end. **Start release** asks for confirmation, is disabled while a run is active, and reloads after 5 seconds because GitLab may list a new pipeline late.

**Costs / month** (shown only with the key, after the counts and before Release and Deploys, two columns wide, no window) shows the sum of the known bills and one row per service, AWS then CodeRabbit then GitLab: its name linking to the billing page, the bill and `usage`, and for GitLab and AWS a `meter`: an 8 px bar of used against total in green, yellow or red, its note in the hover text and the meter's label for screen readers. GitLab's bar has its percentage beside it. GitLab colours by the share of CI minutes used (under 1/3 green, under 2/3 yellow, else red). AWS fills with the credit spent and colours by the months the credit left lasts at this month's pace of use (6 or more green, 4 or more yellow, else red). An error shows in red under its row, and hovering a row shows its detail `lines`. The page asks every 10 minutes. See section 12a.

### Kept in the browser

| Local storage name | Content |
|---|---|
| `dashboard-key` | The key |
| `dashboard-workspace` | The chosen workspace |
| `dashboard-drafts` | Half-finished answers |
| `dashboard-notices` | `open` or `closed`: the notifications panel |
| `dashboard-notices-dismissed` | Dismissed notifications: each session with its card's `updated` |
| `oh-theme` | `light` or `dark` |

## 11. Text formatting on cards

Cards use a small, safe part of Markdown. It's turned into React elements, never into raw HTML, so text on a card can't run code.

- **In a line:** `` `code` ``, `**bold**` and `[label](https://…)`. Links must be `http` or `https`.
- **Blocks:** paragraphs (line breaks kept), `- ` and `1. ` lists, `> ` quotes, tables, and ```` ``` ```` code fences. A `---:` column is right-aligned, and `\|` is a plain bar. A fence (with or without a language after the backticks) becomes a code block styled like a command, with a Copy button; nothing inside it is read as markup, an unclosed fence runs to the end, and an empty one is dropped. The grouping is `groupLines` in `lib/blocks.ts`.

Lines are grouped by kind, and a blank line ends a group. A table needs its separator row. There are no headings, nested lists, images or diagrams. Use the `code` fields for longer code.

## 12. GitLab: PR tags, Unreleased, Release

vekt0r lives on GitLab (`gitlab.com/oddh/vekt0r`); GitHub is no longer used. Everything goes through the local `glab api` command (`lib/gitlab.ts`), signed in as the owner, so the website holds no GitLab token. `glab` comes from mise, whose shim refuses to run outside a project folder, so the website calls `~/.local/share/mise/installs/glab/latest/bin/glab` (`DASHBOARD_GLAB` overrides it).

A staging release is a successful pipeline named `release` on `stage`, started from the web or the API (vekt0r's `.gitlab-ci.yml` names it so).

The lib files import each other with a `.ts` extension (`allowImportingTsExtensions` in `tsconfig.json`), because Node's test runner loads them directly. `lib/links.ts` holds the merge request pattern, `MR_URL`, and imports nothing that runs processes, because the page uses it too.

### State of a linked merge request

A merge request link is `https://gitlab.com/<project>/-/merge_requests/<n>`, and always reads `PR#<n>`.

1. Read the merge request. Not merged: `open` or `closed`.
2. Merged: find the newest successful `release` pipeline on its target branch. None: `unknown`, and no tag shows.
3. The merged commit is the merge commit, else the squash commit, else the merge request's own head (a fast-forward merge lands that). Ask GitLab for the merge base of that commit and the release's commit: when the merge base is the merged commit, it is `released`; otherwise `unreleased`.

Results are reused for 2 minutes, and for as long as the server runs once a merge request is `released` or `closed`. When GitLab fails, the last known state stays.

### Unreleased list

It finds the newest successful `release` pipeline on the branch, then every commit on the branch after it (`repository/compare`), and asks GitLab which merge request each commit came from (`repository/commits/<sha>/merge_requests`, kept for good once known). The list has one entry per merge request, newest first, and the commit itself when none is found. The result is reused for 1 minute. On failure the answer is "unknown", never an old or empty list.

This list must not come from the cards. The first version counted only PRs linked on cards and missed the rest.

### Starting and following a release

Start: `POST projects/<project>/pipeline?ref=stage`, refused while the newest `release` pipeline isn't finished. Follow: the newest `release` pipeline on the branch and its jobs, oldest first. GitLab states are put in the page's words: `running` is `in_progress`; `success`, `failed`, `canceled`, `skipped` and `manual` are `completed` with the conclusion `success`, `failure`, `cancelled`, `skipped` or `manual`; anything else is `queued`. GitLab jobs have no steps. Logs: `projects/<project>/jobs/<id>/trace`, with each line's timestamp and stream tag, section markers, colours and control characters removed.

## 12a. Costs

`GET /api/costs` (key needed) returns `costs`: `{ name, month, lines, link, error? }` for GitLab, CodeRabbit and AWS (`lib/costs.ts`). `usage` is a short "used / total" shown beside the amount (GitLab CI minutes, AWS use against the credits left). `month` is this month's bill in US dollars (for AWS, spend so far plus the forecast), or null when it isn't known.

| Service | Source | Estimate |
|---|---|---|
| GitLab | The invoice, kept in `GITLAB_INVOICE` in `lib/costs.ts`, because it reaches us only by email (INV00705590: $0.00, Startups Program, Ultimate for 20 users until 2027-12-16). Through `glab`: `namespaces/oddh` (CI minutes used), `groups/oddh` (the quota: `shared_runners_minutes_limit` plus `extra_shared_runners_minutes_limit`) and `namespaces/<id>/gitlab_subscription` (seats in use, in the subscription and owed; end date) | The invoice total. Seats owed are called out, and so is a subscription end date that no longer matches the invoice, which means a new invoice to copy in. CI minutes past the quota aren't charged: pipelines stop unless minutes are bought |
| CodeRabbit | With an API key in `~/.config/coderabbit/api-key` (or `DASHBOARD_CODERABBIT_KEY`): `coderabbit api --api-key-file <file> request /usage`, which never expires and leaves the CLI's sign-in alone. Without the file: `coderabbit usage --agent` with the CLI's sign-in (`coderabbit auth login`), which expires. Both give `billingPeriod`; the key's answer nests the caller's numbers in `callerUsage` (`login`, `reviewsCount`, `spendCents`) and says `usageBillingActive`. Carrots (CodeRabbit's credits for its coding agent and Verify) are in neither, nor in any other API call the CLI offers, so the row estimates them as reviews × `CARROTS_PER_REVIEW` (3.35, matched to the Billing page on 2026-12-23; the real bill is $3 per started block of 50 files) and shows `carrots/reviews` and names the trial's end from `CR_TRIAL_END`, copied by hand from the Billing page (`usageBillingStatus`, `reviewsCount`, `user`, `resetsAt`) | $0 while usage billing is `inactive`, because nothing is charged beyond the plan. It reports no amounts, so usage billing on shows Unknown (then read `/usage/budget` with an API key). Seat fees aren't included |
| AWS | Cost Explorer in the organisation's management account, so every account is included, through profile `dashboard-costs`: this month so far by record type, and the forecast to month end. `aws billing get-credits --payer-account-flag` for the credits: enabled ones summed by `initialAmount`, `remainingAmount` and `estimatedAmount` (what is left after this month's charges) | Net spend so far plus the forecast, less the credits left (never below $0). Credits show on their own line |
- Cost Explorer charges $0.01 a request and updates about once a day, so a good AWS answer is kept for 12 hours (two requests, at most about $1.20 a month). GitLab answers are kept for 10 minutes and CodeRabbit's for an hour. Good answers are in the `meta` table of `data/flow.db`, so a restart asks nobody again before then; after a change to `lib/costs.ts`, click the widget to see it at once. Failures aren't kept, and the last good answer is shown with the error.
- `dashboard-costs` is IAM user `dashboard-costs` in the management account (199301650963), created 2026-12-23. Its only permission is the inline policy `read-costs`: `ce:GetCostAndUsage`, `ce:GetCostForecast` and `billing:GetCredits`. Its access key lives in `~/.aws/credentials` under `[dashboard-costs]` and doesn't expire; replace it about once a year (`aws iam create-access-key`, then delete the old one). It is not in Terraform.
- Settings: `DASHBOARD_CODERABBIT` (`/opt/homebrew/bin/coderabbit`, installed with `brew install coderabbit`), `DASHBOARD_COST_GROUP` (`oddh`), `DASHBOARD_AWS_PROFILE` (`dashboard-costs`), `DASHBOARD_AWS_ACCOUNT` (`199301650963`, the account that holds the credits), `DASHBOARD_AWS` (`/opt/homebrew/bin/aws`).

## 12b. The Flow page

`/metrics` (the Metrics page, called Flow in the code) shows where every issue stands in the agentic flow, how long each step takes and how often it runs. It has four tabs:

| Tab | Shows |
|---|---|
| Merge queue | Open pull requests into `stage` in merge order, merge groups with their parts, what blocks each one, the wait so far, links to its session, the parked ones in a list below, and what merged in the last 30 days, sorted by any column. The page only shows the order: the orchestrator sets it, and the priorities, with `dashboard queue` |
| Issues | Each issue's current step, start to ready, ready to merged, rebases, fix rounds and CI. An issue opens its timeline, pull requests with every CI run, sessions and blocked calls. Each issue has its own address, `/metrics#issues/ODD-1`, and its code links there from this list and the merge queue |
| Averages | For a period and a task size: merged issues, a graph of one step, and each step's average, median, runs per issue and change against the period before |
| Blocked calls | Tool calls stopped by auto mode, a hook, the safety check or the owner |

**Where the data comes from.** `data/flow.db` (SQLite, through `node:sqlite` and Python's `sqlite3`, nothing to install) holds all of it, so the history stays when GitLab or the logs forget.

| Data | Source |
|---|---|
| Steps inside a session, task sizes | `dashboard step` |
| Merge order and priorities | `dashboard queue` |
| Coding, fixes, reviews, docs, browser and document checks done by subagents | Each subagent's own log, from its first to its last line. Its type and description say which step and issue; without an issue in the description, the session's title says it |
| Pushes, rebases and the document check of a push | The session logs, Claude's and Codex's |
| Which app session a transcript belongs to | The desktop app's own session files; for Codex, its `threads` table, where a spawned thread belongs to its parent |
| Pull requests, drafts, CI runs, CodeRabbit rounds, rebases, merges, releases | GitLab, read at most every 2 minutes while someone looks, and once an hour |
| Blocked calls | The logs in `~/.claude/projects` of folders named after the release repository. Claude Code deletes them after about a month. Only the time, tool, kind of reason and session are kept, never the call. For Codex: the rollout logs of threads whose folder is named after the release repository, found through `threads.rollout_path`. A hook's block and the owner's rejection are matched by Codex's own message texts, which no real log has shown yet; Codex's auto review and sandbox denials are not counted |

**Rules behind the numbers**

- Every record holds its session: steps, merge order, blocked calls, pushes and subagent runs carry the transcript's id (`cli`), and the `session` table gives the app session. A pull request and its CI runs belong to the sessions that pushed its branch. The page doesn't show the ids.
- A step has a time from its start to its end. Starting a step ends the session's step before it. Opening a draft counts from the push before it, a rebase from `git rebase` to its push, "Mark ready" to the start of the pipeline, and the merge from the last thing it waited for.
- The app's session link can't carry a message, so **Nudge** copies one and opens the session, where the owner pastes it.
- The queue is sorted by priority, then by the saved order, then by the longest wait. A pull request without a saved place comes after the placed ones of its priority. One with the priority `parked` leaves the queue and its counts, and shows under "Parked".
- A recorded step wins over GitLab's version of the same step, and over a subagent's log of the same work.
- The wait in the queue starts at the recorded `queue` step, or else when the pull request last left draft. It ends at the merge.
- Each issue of a merge group gets the group's whole wait and CI time. In an average time, a shared pipeline counts once.
- Step times are clock time. A step that ends without a start has no length and stays out of the average times.
- "Start to ready" and "ready to merged" use the issue's last merged pull request.
- A group's parts come from the table in its description, with rows that start `| !166 |`.
- ODD-283 collects unrelated small updates, so it is never shown as an issue.
- The release of a merge is the first successful release pipeline that started after it.

`DASHBOARD_LOGS` and `DASHBOARD_APP_SESSIONS` point the reader at other folders, and `DASHBOARD_CODEX_STATE` at another Codex database; the tests use them. Codex subagents' times are not read: a Codex session records their steps with `dashboard step`.

## 13. Stuck-work alerts

`/api/releases` also returns reasons that a card's work has stopped. They show in the card's line of facts with a warning icon.

It also returns `info`, what each card's session is doing (`lib/sessioninfo.ts`). A Claude session is working while its app record has `turnOpenAt` (the app sets it when a turn starts and drops it when the turn ends), while a session it started has one, or while one of its subagent logs was written in the last 2 minutes (a background subagent runs on after its parent's turn ends). A Codex thread is working when it or a thread it spawned wrote in the last 2 minutes, since Codex records no open turn. `project` is the repository the session runs in, by folder name: from the app record's `originCwd` (else `cwd`), or the Codex thread's `cwd`, walking up to the folder with `.git`; a worktree's `.git` file names its main repository. A Claude session outside any repository (a coordinator) takes the repository most of the sessions it started run in. Otherwise `project` is null. The page files the card under `project` when it is known, else under the card's saved `workspace`, for the workspace chips too. Both counts show only what is still active. `sessions` counts the app records whose `spawnedFrom.sessionId` is this session and that are not archived. `agents` counts the `subagents/agent-*.jsonl` logs of its transcript written in the last 2 minutes, or for Codex the unarchived threads it spawned whose row or log moved in the last 2 minutes. `prs` counts distinct merge requests: those whose branch the session pushed (from `flow.db`) and those the card links. `open` counts the open ones among them: GitLab's state where the card links the PR and GitLab answered (the same `states` the link tags use), else `flow.db`'s `pr.state` (`opened`, drafts included). A PR in neither, or with an unknown state, doesn't count as open.

| Reason | Rule |
|---|---|
| `PR#7 has a failed check` | The open merge request's head pipeline `failed` |
| `PR#7 has a merge conflict` | GitLab says `has_conflicts` |
| `Session idle 20 min` | Card is `working` and its Claude or Codex session did nothing for more than 15 minutes |

- Merge request facts come from `projects/<project>/merge_requests/<n>`, reused for 3 minutes. There is no merge train check; vekt0r merges without one.
- Last activity is the newest of: `lastActivityAt` in the app's session file, the change time of the transcript `~/.claude/projects/*/<cliSessionId>.jsonl`, and every file in that session's own folder, which covers subagents. If the files can't be found, there's no alert. For a Codex thread it is the newest `updated_at_ms` and rollout file change time of the thread and the threads it spawned (`thread_spawn_edges`).
- One command that runs silently for 15 minutes looks idle, and so does a session that waits for another one.

## 14. Look and feel

The page follows the Odd Humans brand guide (`/Users/garrefa/workspaces/oh/oh-brand`). `app/odd-humans.css` is a copy of `tokens/odd-humans.css` with `../fonts/` changed to `./fonts/`; copy the three fonts too. The full `globals.css` is in the appendix.

- **Type:** Inter for everything; Sora only for the name in the bar.
- **Surfaces:** boxes and cards are filled with `--oh-surface`, with 16 px corners, no border and no shadow. Options, commands and closed sections inside a card use the page colour.
- **Colours:** red for needs you, green for working, amber for warnings and unreleased. Cyan (`--oh-human`) marks only a person's decision. Violet is for the main button and links. Warning states always have an icon and words.
- **Icons:** Lucide outlines drawn from one `path` each, with no icon package.
- **Spacing:** 24 px between blocks, 20 px between options, 12 px between cards. Buttons are at least 40 px high, and 44 px on touch screens.

| Width | Layout |
|---|---|
| 1024 px and up | Three columns, 1 : 1.6 : 1, with Needs you (the middle one) the widest |
| Under 1024 px | One column, Needs you first |
| Under 768 px | Tighter sides, full-width Send button, labels above values |

**Themes:** the first visit follows the system. The switch saves a choice, and a small script in `layout.tsx` applies it before the first paint so the page doesn't flash.

**Accessibility:** real buttons, `details` and `dialog` elements; `aria-expanded` and `aria-pressed` on toggles; visible keyboard focus; labels on icon buttons; announced connection state and errors; and no shake, pulse or turning arrows when the system asks for less motion.

## 15. Security

- **Where it listens.** On `127.0.0.1` when `DASHBOARD_BIND` is unset, otherwise only on the addresses in `DASHBOARD_BIND`. The server refuses `0.0.0.0`, `::` or `*`. Never use a tunnel or Tailscale Funnel.
- **Reading needs no key.** Anyone who can reach a bound address can read every card. So cards must never hold secrets, and the Mac shouldn't serve this on a network the owner doesn't trust.
- **Changing anything needs the key**, and so do the release details and logs. The key is compared by hash in constant time. It travels in a custom header, so another website can't send it from the owner's browser.
- **It is plain http.** Tailscale encrypts its own traffic. On the local network the key and the answers travel unencrypted.
- **`data/` is never served**, and a test checks this.
- **Names are checked before they become paths**, and job ids must be digits. `glab` runs with a list of arguments and no shell.
- **Text on cards is shown as text**, and addresses other than `http` and `https` are dropped.

To replace the key, delete `data/.key`, run `dashboard url` and open the new addresses on every device.

## 16. Running it on the Mac

```sh
npm install
npm test        # self-test, build, then all tests
```

`next build` must run before the server starts. `npm test` does it. `start.sh`, `server.mjs` and the launchd file are in the appendix.

- Without `DASHBOARD_BIND`, `start.sh` listens on `127.0.0.1`. With it set, it listens on those addresses.
- `server.mjs` runs Next.js once and opens one listener per address.
- It checks once a minute that its addresses still exist. If one is gone it exits, and launchd restarts it on the new one.

Install the launchd file as `~/Library/LaunchAgents/io.oddh.sessions-dashboard.plist`, then:

```sh
launchctl bootstrap gui/$(id -u) ~/Library/LaunchAgents/io.oddh.sessions-dashboard.plist
```

Restart after each change and build:

```sh
launchctl kickstart -k gui/$(id -u)/io.oddh.sessions-dashboard
```

Stop and unload it:

```sh
launchctl bootout gui/$(id -u)/io.oddh.sessions-dashboard
```

The server only runs while the owner is signed in and the Mac is awake. Back up `data/` if the history matters.

**Trying a change safely:** build, then run a second copy with its own data folder, so test cards never reach the owner:

```sh
DASHBOARD_DATA=$(mktemp -d) DASHBOARD_BIND=127.0.0.1 DASHBOARD_PORT=8793 NODE_ENV=production node server.mjs
```

The build folder is shared with the live copy, so restart the live one after building.

## 17. Tests

`npm test` runs the command's self-test, the build, and the tests with Node's own test runner.

| File | Covers |
|---|---|
| `dashboard selftest` | Every check in `set`, `--stdin` and `card`; the example card; workspace, including a worktree path given as `--workspace`; `--decision` accepting a generated page and refusing others; key file mode; unread answers cleared by a new card |
| `test/flow.test.mjs` (8) | Merge groups, recorded steps, the queue's order, averages, repeated reads of GitLab, and blocked calls without their content; Codex pushes, rebases, blocked calls and thread sessions from hand-written rollouts |
| `test/server.test.mjs` (12) | The built website with the real command, temporary data and a fake `glab`: cards, refused requests, nothing in `data/` served, an answer reaching `wait`, live updates, dismiss, unreleased list, done count, release, and `/docs/` serving only generated pages inside decision-docs |
| `test/bind.test.mjs` (2) | Unset `DASHBOARD_BIND` listens on `127.0.0.1`; a set `DASHBOARD_BIND` still limits the listen address |
| `test/notices.test.mjs` (4) | Which cards notify, dismissing one or all, a dismissal ending when the card is rewritten, and old dismissals dropped |
| `test/questions.test.mjs` (4) | The text sent for one and several questions; older cards; dictated text keeping a pick |
| `test/releases.test.mjs` (4) | Each merge request state |
| `test/procs.test.mjs` (7) | Secrets out of command lines, finding a session's processes, their numbers, the machine widget's rates, sessions and top 5, Linux `/proc` stat lines, Windows snapshot rows, and a live Linux session child |
| `test/sessioninfo.test.mjs` (1) | Working or idle (subagents and started sessions included), active started sessions (archived ones left out), active subagents (finished ones left out), PRs and open PRs (open, merged, draft, linked only, unknown state) and project of Claude and Codex sessions |
| `test/stuck.test.mjs` (4) | Merge request problems, idle sessions, last activity of a Claude session and a Codex thread |
| `test/menu.test.mjs` (1) | Header buttons: numbered folders from `menu/public/` and `menu/personal/` in order, folders without a number or `index.tsx` skipped |
| `test/links.test.mjs` (2) | `PR#<number>` names; the app and link of a session id |
| `test/blocks.test.mjs` (2) | Code fences, unclosed and empty fences, other blocks |
| `test/copy.test.mjs` (1) | A copied check belongs to one version of a card |
| `test/costs.test.mjs` (4) | AWS spend, credits and forecast, and the 1st of the month; GitLab seats and extra CI minutes; CodeRabbit at $0 with usage billing off, unknown when on |

Nothing tests what the page draws. Check that by eye: both themes, desktop and 375 px wide, a card with one question and one with several, before and after an answer.

## 18. Rules for the sessions that use it

The dashboard works only if sessions use it the same way. These rules live in the owner's `CLAUDE.md` files:

- Anything that waits for the owner goes on a card: a decision, an approval, or a command only they can run. Questions go on the card, or on a decision page that the card opens.
- Start `dashboard wait <session>` in the background in the same turn as a waiting card, and check that it runs.
- Titles start with the issue code.
- Every option gives the work, the impact on what's built, the AWS cost (per month and one-off), pros, cons and use cases. End with a recommendation and its reason.
- Commands come in order, one per entry, starting with `cd`.
- People in examples are named by role, never by name.
- A session writes only its own card, and keeps one card name throughout.
- Record each step of the flow with `dashboard step`, and the merge order with `dashboard queue`.
- After an answer, rewrite the card: `working`, `done`, or the next thing that's needed.
- No secrets on a card.

## 19. Lessons and known limits

Lessons that cost time:

- **Copying on plain http.** `navigator.clipboard` exists only on secure pages. `lib/copy.ts` falls back to selecting the text and `execCommand("copy")`.
- **Unread answers.** Without clearing them on save, an answer to the old question could be taken as the answer to the new one.
- **Orphaned waits.** A `wait` whose session ended would take the answer and tell nobody.
- **Arrows in nested sections.** Style them with child selectors (`.question[open] > summary > .icon`), or closed inner sections point the wrong way.
- **Questions after an answer.** They must disappear when the card moves to Working.

Known limits:

- The website and the command both rewrite the card file without a lock. Two writes in the same instant can lose a time stamp. Saving an answer at the very moment `wait` takes one has the same small risk.
- Times have whole seconds, so events in the same second count as "not older".
- A card doesn't show which answer the owner sent. It's only in `data/answers/done/`.
- One release repository and one branch. One Linear workspace.
- Cached GitLab answers are lost on restart.
- The app's session files, the transcript folder and the `claude://` address aren't public formats and may change. Titles, idle alerts and the link would then stop working; the rest wouldn't.
- No figures or diagrams on cards.

## 20. Build order and acceptance checklist

Build it in this order; each step works on its own:

1. `lib/store.ts` and the command's `set`, `card`, `list`, `wait` and `selftest`.
2. `server.mjs`, `/api/cards`, `/api/events` and `/api/answer`, with the server tests.
3. The page: columns, closed and open cards, questions, drafts, sending.
4. The key, `dashboard url`, `start.sh` and launchd.
5. Dismiss, done count and workspace filter.
6. PR tags, the Unreleased box and the Release window.
7. Stuck-work alerts and the Deploys box.

It's done when:

- [ ] `npm test` passes.
- [ ] `dashboard card demo card-example.json` shows a card with three questions in Needs you, without a reload.
- [ ] A half-finished answer survives a reload.
- [ ] Sending moves the card to Working, hides its questions, and `dashboard wait demo` prints the numbered answers.
- [ ] Without `dashboard wait`, the card says **Not listening**, and 15 seconds after an answer it says **Answer not picked up**.
- [ ] Saving a new card before the answer is read clears that answer and prints it.
- [ ] A phone on Tailscale can open the page, save the key and answer.
- [ ] Without the key, the page is read-only.
- [ ] The Copy button works on the plain http address.
- [ ] Unreleased matches GitLab, and shows `?` when `glab` can't reach it.
- [ ] Only a finished card can be dismissed, and it returns when its session saves it again.
- [ ] Both themes look right on a computer and at 375 px.
- [ ] The server refuses `DASHBOARD_BIND=0.0.0.0`.

## 21. Appendix: exact files

Copied from the live folder. Change the paths and the launchd name for another machine.

### `package.json`

````json
{
  "name": "scylla",
  "private": true,
  "type": "module",
  "scripts": {
    "build": "next build",
    "start": "node server.mjs",
    "test": "./dashboard selftest && next build && node --test \"test/*.test.mjs\""
  },
  "dependencies": {
    "next": "16.5.1",
    "react": "19.3.1",
    "react-dom": "19.3.1"
  },
  "devDependencies": {
    "@types/node": "26.6.12",
    "@types/react": "19.3.3",
    "@types/react-dom": "19.3.0",
    "typescript": "7.0.2"
  }
}
````

### `tsconfig.json`

````json
{
  "compilerOptions": {
    "target": "ES2022",
    "lib": [
      "dom",
      "dom.iterable",
      "esnext"
    ],
    "strict": true,
    "noEmit": true,
    "allowImportingTsExtensions": true,
    "module": "esnext",
    "moduleResolution": "bundler",
    "resolveJsonModule": true,
    "isolatedModules": true,
    "jsx": "react-jsx",
    "skipLibCheck": true,
    "plugins": [
      {
        "name": "next"
      }
    ],
    "allowJs": true,
    "incremental": true,
    "esModuleInterop": true
  },
  "include": [
    "next-env.d.ts",
    "app/**/*.ts",
    "app/**/*.tsx",
    "lib/**/*.ts",
    ".next/types/**/*.ts",
    ".next/dev/types/**/*.ts"
  ],
  "exclude": [
    "node_modules",
    "pr-metrics",
    ".site",
    "data"
  ]
}
````

### `next.config.ts`

````ts
import type { NextConfig } from "next";

// No compression: gzip would hold back the live-update stream.
const config: NextConfig = { compress: false, poweredByHeader: false };
export default config;
````

### `server.mjs`

````js
// Runs the built app on each address in DASHBOARD_BIND (comma-separated), or on 127.0.0.1 when that is unset. One process, so live updates are shared.
import { createServer } from "node:http";
import os from "node:os";
import next from "next";
import { dismissArchived } from "./lib/sessions.ts";
import { key } from "./lib/store.ts";

const binds = (process.env.DASHBOARD_BIND || "127.0.0.1").split(",").map((s) => s.trim()).filter(Boolean);
const port = Number(process.env.DASHBOARD_PORT ?? 8792);
if (!binds.length || binds.some((b) => ["0.0.0.0", "::", "*"].includes(b))) {
  console.error("DASHBOARD_BIND must list private addresses, never 0.0.0.0");
  process.exit(1);
}

const app = next({ dev: false, dir: import.meta.dirname });
const handle = app.getRequestHandler();
await app.prepare();
for (const b of binds) {
  const s = createServer((req, res) => handle(req, res));
  s.on("error", (e) => {
    console.error(`cannot listen on ${b}:${port}: ${e.message}`);
    process.exit(1); // launchd restarts us; the address may not be up yet
  });
  // In a terminal, with the key, so opening the printed address once signs the browser in. Never into a log file, which other accounts may read.
  s.listen(port, b, () => console.log(`listening http://${b.includes(":") ? `[${b}]` : b}:${s.address().port}${process.stdout.isTTY ? `/#k=${key()}` : "  (dashboard url prints it with the key)"}`));
}

// The Flow page's history grows without anyone looking at it: Claude Code deletes its logs after about a month. A read of the page's data starts the update.
const update = () => fetch(`http://${binds[0]}:${port}/api/flow`).then((r) => r.body?.cancel()).catch((e) => console.error(`flow: ${e.message}`));
if (port) setTimeout(update, 5000).unref();
if (port) setInterval(update, 3_600_000).unref();

// A session can be archived without finishing its card; nobody would update that card again.
const sweep = () => dismissArchived().forEach((c) => console.log(`dismissed ${c.session} (${c.status}): its session is archived`));
if (port) sweep();
if (port) setInterval(sweep, 600_000).unref();

// The local network address changes now and then; exit when one disappears so launchd restarts us on the new one.
const up = () => new Set(Object.values(os.networkInterfaces()).flat().map((i) => i.address));
setInterval(() => {
  const missing = binds.filter((b) => !up().has(b));
  if (missing.length) {
    console.error(`address gone: ${missing.join(", ")}; exiting for a restart`);
    process.exit(1);
  }
}, 60_000).unref();
````

### `start.sh`

````sh
#!/bin/sh
# Runs the dashboard. With DASHBOARD_BIND set, it serves there. Without it, it serves on 127.0.0.1 only.
set -eu
cd "$(dirname "$0")"
# shortcut: falls back to the last nvm node by name, so v9 would sort after v24; set DASHBOARD_NODE if that bites.
node=${DASHBOARD_NODE:-$(command -v node || ls "$HOME"/.nvm/versions/node/*/bin/node 2>/dev/null | tail -1)}
PATH="$PATH:/usr/local/bin:/opt/homebrew/bin" # for node without nvm: launchd's PATH has neither
node=${node:-$(command -v node || true)}
[ -n "$node" ] || { echo "node not found; set DASHBOARD_NODE to its full path" >&2; exit 1; }
if [ -z "${DASHBOARD_BIND:-}" ]; then
  DASHBOARD_BIND=127.0.0.1
fi
export DASHBOARD_BIND DASHBOARD_PORT="${DASHBOARD_PORT:-8792}" NEXT_TELEMETRY_DISABLED=1 NODE_ENV=production
exec "$node" server.mjs
````

### `~/Library/LaunchAgents/io.oddh.sessions-dashboard.plist`

````xml
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key><string>io.oddh.sessions-dashboard</string>
  <key>ProgramArguments</key><array><string>/Users/garrefa/workspaces/dashboard/start.sh</string></array>
  <key>WorkingDirectory</key><string>/Users/garrefa/workspaces/dashboard</string>
  <key>RunAtLoad</key><true/>
  <key>KeepAlive</key><true/>
  <key>ThrottleInterval</key><integer>15</integer>
  <key>StandardOutPath</key><string>/Users/garrefa/workspaces/dashboard/data/server.log</string>
  <key>StandardErrorPath</key><string>/Users/garrefa/workspaces/dashboard/data/server.log</string>
</dict>
</plist>
````

### `lib/store.ts`

````ts
// Card and answer files, shared with the `dashboard` CLI (same folder layout).
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";

export type Option = {
  answer: string;
  means: string;
  work?: string;
  impact?: string;
  aws_cost?: { monthly: string; one_off: string };
  pros?: string[];
  cons?: string[];
  use_when?: string;
  not_when?: string;
  example?: string;
  code?: string;
  note?: string;
};

export type Question = {
  question: string;
  about?: string;
  words?: { term: string; meaning: string }[];
  options: Option[];
  recommend?: number | null; // index into options
  why?: string;
};

export type Card = {
  session: string;
  workspace?: string;
  issue?: string;
  title?: string;
  status?: string;
  about?: string; // the situation in plain words (waiting cards)
  needs?: string; // the one question, or a summary when there are more
  questions?: Question[]; // cards from `dashboard card`; the older fields below hold one question
  context?: { title: string; text?: string; quote?: string; code?: string }[];
  stops?: string; // what the answers don't approve
  options?: (string | Option)[]; // strings: cards written before about/means
  recommend?: number | null; // index into options
  why?: string;
  decision?: string; // a decision page's path inside the decision-docs folder
  app?: { id: string; title: string } | null; // the Claude app session or Codex thread that wrote the card
  commands?: string[]; // one per line, in the order to run them
  background?: { checked: string[]; ruled_out: string[]; assumptions: string[] };
  links?: { label: string; url: string }[];
  subsessions?: { name: string; status: string; note: string }[];
  updated?: string;
  answered?: string;
  listening?: string; // `dashboard wait` started
  picked?: string; // the session read the answer
};

export const NAME = /^[a-z0-9][a-z0-9-]{0,39}$/;
export const MAX_BODY = 64 * 1024;

export const dataDir = () => process.env.DASHBOARD_DATA || path.join(process.cwd(), "data");
export const cardsDir = () => path.join(dataDir(), "cards");
const now = () => new Date().toISOString().replace(/\.\d+Z$/, "Z");

function write(file: string, text: string) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, text);
  fs.renameSync(tmp, file);
}

export const dismissedDir = () => path.join(dataDir(), "dismissed");

export function readCards(dir = cardsDir()): Card[] {
  let names: string[];
  try {
    names = fs.readdirSync(dir).filter((n) => n.endsWith(".json")).sort();
  } catch {
    return [];
  }
  const out: Card[] = [];
  for (const n of names) {
    try {
      out.push(JSON.parse(fs.readFileSync(path.join(dir, n), "utf8")));
    } catch {
      // a card being rewritten or hand-broken: skip it until the next change
    }
  }
  return out;
}

export function key(): string {
  const f = path.join(dataDir(), ".key");
  if (!fs.existsSync(f)) {
    fs.mkdirSync(dataDir(), { recursive: true });
    try {
      fs.writeFileSync(f, crypto.randomBytes(24).toString("base64url"), { flag: "wx", mode: 0o600 });
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== "EEXIST") throw e;
    }
  }
  return fs.readFileSync(f, "utf8").trim();
}

export function keyOk(given: string | null): boolean {
  const h = (s: string) => crypto.createHash("sha256").update(s).digest();
  return crypto.timingSafeEqual(h(given ?? ""), h(key()));
}

export function cardExists(session: string): boolean {
  return fs.existsSync(path.join(cardsDir(), `${session}.json`));
}

export function saveAnswer(session: string, text: string) {
  const f = path.join(dataDir(), "answers", `${session}.txt`);
  const old = fs.existsSync(f) ? fs.readFileSync(f, "utf8") + "\n\n" : "";
  write(f, old + text);
  const cf = path.join(cardsDir(), `${session}.json`);
  const card = JSON.parse(fs.readFileSync(cf, "utf8"));
  card.answered = now();
  write(cf, JSON.stringify(card, null, 1));
}

/** The body as text, or null when it is larger than `max` bytes. Stops reading at the cap. */
export async function readCapped(req: Request, max: number): Promise<string | null> {
  if (!req.body) return "";
  const reader = req.body.getReader();
  const chunks: Uint8Array[] = [];
  let n = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    n += value.length;
    if (n > max) {
      await reader.cancel();
      return null;
    }
    chunks.push(value);
  }
  return Buffer.concat(chunks).toString("utf8");
}

/** Moves a done or ready card to data/dismissed/ (kept, not deleted). A later `dashboard set` brings it back. */
export function dismiss(session: string): boolean {
  const cf = path.join(cardsDir(), `${session}.json`);
  const { status } = JSON.parse(fs.readFileSync(cf, "utf8"));
  if (status === "waiting" || status === "working") return false;
  fs.mkdirSync(dismissedDir(), { recursive: true });
  fs.renameSync(cf, path.join(dismissedDir(), `${session}.json`));
  return true;
}

const doneSinceFile = () => path.join(dataDir(), "done-since");
const stamp = () => new Date().toISOString().replace(/\.\d+Z$/, "Z"); // the CLI's format

/** Sessions that finished (status done) since the last reset, dismissed cards included. */
export function doneCount(): { count: number; since: string } {
  let since = "";
  try {
    since = fs.readFileSync(doneSinceFile(), "utf8").trim();
  } catch {}
  const done = new Set(
    [...readCards(), ...readCards(dismissedDir())]
      .filter((c) => c.status === "done" && String(c.updated ?? "") > since)
      .map((c) => c.session),
  );
  return { count: done.size, since };
}

export function resetDone() {
  fs.mkdirSync(dataDir(), { recursive: true });
  fs.writeFileSync(doneSinceFile(), stamp() + "\n");
}
````

### `lib/questions.ts`

````ts
import type { Card, Option, Question } from "./store";

export type Draft = { pick?: string; text?: string };

/** The card's questions; a card written before `questions` holds one in its own fields. */
export function questionsOf(c: Card): Question[] {
  if (c.questions?.length) return c.questions;
  if (!c.options?.length) return [];
  const options: Option[] = c.options.map((o) => (typeof o === "string" ? { answer: o, means: "" } : o));
  return [{ question: c.needs ?? "", options, recommend: c.recommend, why: c.why }];
}

/** Changes one draft and keeps the fields the change doesn't name, so dictated text can't undo a pick made while it runs. */
export const editDraft = (all: Record<string, Draft>, key: string, change: Draft): Record<string, Draft> => ({ ...all, [key]: { ...all[key], ...change } });

export const isSet = (d?: Draft) => !!(d?.pick || d?.text?.trim());

/** What the session receives: the bare answer for one question, a numbered list for more. */
export function answerText(title: string, questions: Question[], drafts: (Draft | undefined)[]): string {
  const one = (d?: Draft) => {
    const text = d?.text?.trim() ?? "";
    return d?.pick ? [d.pick, text && `Note: ${text}`].filter(Boolean).join("\n") : text;
  };
  if (questions.length < 2) return one(drafts[0]);
  const list = questions.map((q, i) => `${i + 1}. ${q.question}\n   Answer: ${(one(drafts[i]) || "No answer yet.").replace(/\n/g, "\n   ")}`);
  return [title, ...list].join("\n\n");
}

/** Sent when the owner dismisses a waiting card they already answered elsewhere: it wakes `dashboard wait` like any answer. */
export const NUDGE =
  "I already replied to this outside the dashboard, in our conversation in the Claude or Codex app. Read my latest message there and continue from it. If you can't find a reply, update this card and ask again.";
````

### `lib/copy.ts`

````ts
/** Copies text; the dashboard runs on plain http, where browsers have no navigator.clipboard, so it falls back to a selection. */
export async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const box = document.createElement("textarea");
    box.value = text;
    box.readOnly = true;
    box.style.cssText = "position:fixed;top:0;opacity:0";
    const focused = document.activeElement as HTMLElement | null;
    document.body.append(box);
    box.select();
    const ok = document.execCommand("copy");
    box.remove();
    focused?.focus({ preventScroll: true });
    return ok;
  }
}

// Copied marks live only in this page: a reload clears them.
const copied = new Set<string>();

/** One copied mark: the card version (`session|updated`) and the text, so a new or rewritten card starts unchecked. */
export const copyMark = (card: string, text: string) => `${card}\n${text}`;

export const wasCopied = (mark: string) => copied.has(mark);

export const markCopied = (mark: string) => void copied.add(mark);
````

### `app/api/events/route.ts`

````ts
// Live updates: sends every card on connect and again each time a card file changes.
import fs from "node:fs";
import { cardsDir, readCards } from "../../../lib/store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export function GET(req: Request) {
  const enc = new TextEncoder();
  let stop = () => {};
  const stream = new ReadableStream({
    start(c) {
      const push = (s: string) => {
        try {
          c.enqueue(enc.encode(s));
        } catch {
          stop();
        }
      };
      const send = () => push(`data: ${JSON.stringify(readCards())}\n\n`);
      fs.mkdirSync(cardsDir(), { recursive: true });
      let timer: NodeJS.Timeout | undefined;
      // the CLI writes a .tmp file and renames it; wait for the burst to settle, then send once
      const watcher = fs.watch(cardsDir(), () => {
        clearTimeout(timer);
        timer = setTimeout(send, 150);
      });
      const beat = setInterval(() => push(": ping\n\n"), 25_000);
      stop = () => {
        watcher.close();
        clearInterval(beat);
        clearTimeout(timer);
        try {
          c.close();
        } catch {}
      };
      req.signal.addEventListener("abort", stop);
      send();
    },
    cancel() {
      stop();
    },
  });
  return new Response(stream, {
    headers: { "Content-Type": "text/event-stream", "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" },
  });
}
````

### `app/layout.tsx`

````tsx
import type { Metadata, Viewport } from "next";
import "./odd-humans.css"; // a copy of oh-brand/tokens/odd-humans.css, with the font paths changed
import "./globals.css";
import { Shell } from "./notices";

export const metadata: Metadata = { title: "Scylla" };
export const viewport: Viewport = { width: "device-width", initialScale: 1 };

// before the first paint, so a saved theme doesn't flash and the notifications panel doesn't jump
const theme = `try{var t=localStorage.getItem("oh-theme")}catch(e){}document.documentElement.dataset.theme=t==="dark"||t==="light"?t:matchMedia("(prefers-color-scheme: dark)").matches?"dark":"light";try{var n=localStorage.getItem("dashboard-notices")}catch(e){}document.documentElement.dataset.notices=n==="closed"||matchMedia("(width < 768px)").matches?"closed":"open"`;

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <body>
        <script dangerouslySetInnerHTML={{ __html: theme }} />
        <Shell>{children}</Shell>
      </body>
    </html>
  );
}
````

### `app/globals.css`

````css
* { box-sizing: border-box; }
html { background: var(--oh-bg); color: var(--oh-text); }
body { margin: 0; font: var(--oh-body); -webkit-font-smoothing: antialiased; }
h1, h2, h3, h4, p, ul, ol, dl, dd, pre { margin: 0; }
ul, ol { padding: 0; list-style: none; }
button { font: inherit; color: inherit; }
code, pre { font: 400 .875em/1.5 var(--oh-font-mono); }
code { padding: 1px 5px; border-radius: var(--oh-radius-small); background: color-mix(in oklab, var(--oh-text) 8%, transparent); overflow-wrap: anywhere; }

:focus-visible { outline: 2px solid var(--oh-primary); outline-offset: 3px; border-radius: 6px; }
:is(a[href], button:not(.btn), .btn.quiet, summary):focus-visible { outline-color: transparent; background-image: linear-gradient(color-mix(in oklab, var(--oh-text) 12%, transparent) 0 0); }
.icon { flex: none; width: 18px; height: 18px; fill: none; stroke: currentColor; stroke-width: 2; stroke-linecap: round; stroke-linejoin: round; }

.btn { display: inline-flex; align-items: center; justify-content: center; gap: var(--oh-space-8); min-height: 40px; padding: 8px 20px; border: 0; border-radius: var(--oh-radius-pill);
  background: var(--oh-primary); color: var(--oh-on-primary); font: var(--oh-ui); text-decoration: none; cursor: pointer; }
.btn.quiet { background-color: var(--oh-surface); color: var(--oh-text); }
:is(.card, .prlist) .btn.quiet { background-color: var(--oh-bg); }
.btn:disabled { opacity: .5; cursor: default; }
.icon-btn { display: grid; flex: none; place-items: center; width: 44px; height: 44px; padding: 0; border: 0; border-radius: var(--oh-radius-pill); background: none; color: var(--oh-muted); cursor: pointer; }
.icon-btn:hover { background: var(--oh-surface); color: var(--oh-text); }
.tag { display: inline-block; padding: 1px var(--oh-space-8); border: 1px solid var(--oh-line); border-radius: var(--oh-radius-pill); font: var(--oh-caption); font-weight: 600; font-style: normal; color: var(--oh-muted); white-space: nowrap; }
.tag.human { border-color: var(--oh-human); color: var(--oh-human); }
:is(.ok, .warn) { display: inline-flex; align-items: center; gap: 6px; font-weight: 600; color: var(--oh-success); }
.warn { color: var(--oh-warning); }
:is(.ok, .warn) .icon { width: 16px; height: 16px; }
.err { color: var(--oh-danger); font: var(--oh-ui); }
.empty { color: var(--oh-muted); }
.skeleton { height: 84px; border-radius: var(--oh-radius-large); background: var(--oh-surface); }

/* bar */
.top { display: flex; flex-wrap: wrap; align-items: center; gap: var(--oh-space-12); padding: var(--oh-space-14) var(--oh-space-20); border-bottom: 1px solid var(--oh-line); }
.brand { color: var(--oh-primary); font: var(--oh-ui); font-family: var(--oh-font-display); }
.nav { display: flex; gap: var(--oh-space-12); margin-right: auto; }
.nav a { display: inline-flex; align-items: center; min-height: 44px; padding: 8px 14px; border-radius: var(--oh-radius-pill); font: var(--oh-ui); font-weight: 500; color: var(--oh-muted); text-decoration: none; }
.nav a:is(:hover, :focus-visible) { color: var(--oh-text); }
.nav a[aria-current] { background-color: var(--oh-surface); color: var(--oh-text); font-weight: 600; }
.status { font: var(--oh-ui); font-weight: 400; color: var(--oh-muted); }
.status i { display: inline-block; width: 8px; height: 8px; margin-right: 6px; border-radius: var(--oh-radius-pill); background: var(--oh-muted); }
.status.live i { background: var(--oh-success); }
.status.lost i { background: var(--oh-warning); }
.theme-switch { display: inline-flex; padding: 2px; border-radius: var(--oh-radius-pill); background: var(--oh-surface); }
.theme-switch button { display: grid; place-items: center; width: 44px; height: 32px; padding: 0; border: 0; border-radius: var(--oh-radius-pill); background-color: transparent; color: var(--oh-muted); cursor: pointer; }
.theme-switch button:is(:hover, :focus-visible) { color: var(--oh-text); }
.theme-switch button[aria-pressed="true"] { background-color: var(--oh-bg); color: var(--oh-text); box-shadow: var(--oh-shadow-control); }

/* every page; the Flow page has the notifications on its right */
.shell { display: flex; align-items: flex-start; }
.shell-main { flex: 1; min-width: 0; container-type: inline-size; }
.notices { position: sticky; top: 0; display: flex; flex: none; flex-direction: column; gap: var(--oh-space-8); width: 320px; height: 100dvh; padding: var(--oh-space-14) var(--oh-space-8); border-left: 1px solid var(--oh-line); overflow: hidden auto; background: var(--oh-bg); }
.notices-head { display: flex; flex: none; align-items: center; gap: var(--oh-space-8); }
.notices-head h2 { display: flex; flex: 1; align-items: center; gap: var(--oh-space-8); min-width: 0; padding-left: var(--oh-space-12); font: var(--oh-ui); }
.notices-empty { padding: var(--oh-space-8) var(--oh-space-12); font: var(--oh-ui); font-weight: 400; color: var(--oh-muted); }
.notices-body > .btn { display: flex; margin: 0 0 var(--oh-space-8) auto; }
.notices ul { display: grid; grid-template-columns: minmax(0, 1fr); gap: var(--oh-space-8); }
.notices li { display: flex; align-items: flex-start; border-radius: var(--oh-radius-large); background: var(--oh-surface); }
.notices li a { display: grid; flex: 1; gap: var(--oh-space-8); min-width: 0; padding: var(--oh-space-14) 0 var(--oh-space-14) var(--oh-space-14); border-radius: var(--oh-radius-large); color: var(--oh-text); text-decoration: none; }
.notices li a:is(:hover, :focus-visible) .notices-text { text-decoration: underline; }
.notices-text { display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 3; overflow: hidden; font: var(--oh-ui); overflow-wrap: anywhere; }
.notices li .icon-btn:hover { background: var(--oh-bg); }
/* collapsed: only the bell and the count, at the right end of the bar */
[data-notices="closed"] .notices { position: absolute; right: 0; width: auto; height: auto; border: 0; background: none; overflow: visible; }
[data-notices="closed"] :is(.notices-body, .notices h2) { display: none; }
[data-notices="closed"] .notices .icon-btn { display: flex; align-items: center; justify-content: center; gap: 6px; width: auto; min-width: 44px; padding: 0 var(--oh-space-8); }
[data-notices="closed"] .shell:has(.notices) .top { padding-right: 92px; }

/* page */
.page { display: grid; grid-template-columns: minmax(0, 1fr); align-content: start; /* the footer makes this fill the window: spare height must not stretch the rows */ gap: var(--oh-space-24); padding: var(--oh-space-28) var(--oh-space-20); }
.stats { display: grid; grid-template-columns: repeat(auto-fill, minmax(11rem, 1fr)); /* fill: empty tracks keep each box its size */ gap: var(--oh-space-12); } /* full width; boxes fill a line left to right before starting the next */
.stat { display: grid; justify-items: center; align-content: center; gap: var(--oh-space-8); min-height: 84px; padding: var(--oh-space-14); border: 0; border-radius: var(--oh-radius-large); background-color: var(--oh-surface); color: var(--oh-text); text-align: center; }
:is(button, a).stat { cursor: pointer; text-decoration: none; }
:is(button, a).stat:hover { background-color: color-mix(in oklab, var(--oh-text) 6%, var(--oh-surface)); }
.stat b { display: grid; place-items: center; height: 1.75rem; font: 600 1.75rem/1 var(--oh-font-body); font-variant-numeric: tabular-nums; }
.stat span { font: var(--oh-caption); letter-spacing: .06em; text-transform: uppercase; color: var(--oh-muted); }
.stat .icon { width: 26px; height: 26px; }
/* the Deploys box: Deploys on top, the unreleased count in a small line under it */
.stat.release { justify-items: stretch; gap: 4px; padding: var(--oh-space-8); }
.relhalf { display: grid; text-decoration: none; justify-items: center; align-content: center; gap: var(--oh-space-8); padding: var(--oh-space-8); border: 0; border-radius: var(--oh-radius-medium); background: none; color: inherit; font: inherit; cursor: pointer; }
.relhalf:hover { background: color-mix(in oklab, var(--oh-text) 6%, var(--oh-surface)); }
/* the unreleased count: one small line under Deploys */
.relhalf.unreleased { display: flex; justify-content: center; align-items: baseline; gap: 4px; padding: 2px var(--oh-space-8); }
.stat .relhalf.unreleased b { display: inline; height: auto; font-size: .875rem; color: var(--oh-warning); }
.stat .relhalf.unreleased span { letter-spacing: 0; text-transform: none; }
.tools { display: flex; flex-wrap: wrap; align-items: center; gap: var(--oh-space-12); }
.filters { display: flex; flex-wrap: wrap; gap: var(--oh-space-12); margin-right: auto; }
.chip { display: inline-flex; align-items: center; gap: var(--oh-space-8); min-height: 40px; padding: 0 var(--oh-space-16); border: 1px solid transparent; border-radius: var(--oh-radius-pill); background-color: transparent; color: var(--oh-muted); font: var(--oh-ui); cursor: pointer; }
.chip:hover { color: var(--oh-text); }
.chip[aria-pressed="true"] { background-color: var(--oh-surface); color: var(--oh-text); }
.notice { padding: var(--oh-space-14) var(--oh-space-16); border-radius: var(--oh-radius-large); background: var(--oh-surface); }
.board { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1.6fr) minmax(0, 1fr); gap: var(--oh-space-24); align-items: start; }
.board h2 { display: flex; flex-wrap: wrap; align-items: center; gap: var(--oh-space-12); min-height: 44px; margin-bottom: var(--oh-space-12); font: var(--oh-body); font-weight: 600; }
.board h2 .btn { min-height: 32px; padding: 4px var(--oh-space-14); }
.donecount { display: inline-flex; align-items: center; gap: var(--oh-space-12); margin-left: auto; font: var(--oh-caption); color: var(--oh-muted); }
.col { display: grid; grid-template-columns: minmax(0, 1fr); gap: var(--oh-space-12); }
.parent { font: var(--oh-ui); overflow-wrap: anywhere; } /* a parent issue with no card in this column, above its sub-issues */
.parent span { font-weight: 400; color: var(--oh-muted); }

/* card: the head is the toggle; the body shows every detail */
.card { scroll-margin-top: var(--oh-space-12); border-radius: var(--oh-radius-large); background: var(--oh-surface); }
.head { display: grid; gap: var(--oh-space-8); width: 100%; padding: var(--oh-space-14); border: 0; border-radius: var(--oh-radius-large); background-color: transparent; text-align: left; cursor: pointer; }
.head:focus-visible { border-radius: var(--oh-radius-large); }
.line { display: flex; align-items: flex-start; gap: var(--oh-space-12); }
.line .icon { margin-top: 1px; color: var(--oh-muted); transition: transform .2s; }
.open .line .icon { transform: rotate(180deg); }
.title { flex: 1; min-width: 0; font: var(--oh-ui); overflow-wrap: anywhere; }
.card:not(.open) .title { display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 2; overflow: hidden; }
.open .title { font: var(--oh-body-large); font-weight: 600; }
.open .line :is(.icon, .dot) { margin-top: 6px; }
.open .line .dot { margin-top: 11px; }
.q { font: var(--oh-ui); font-weight: 400; color: var(--oh-muted); overflow-wrap: anywhere; }
.dot { flex: none; width: 8px; height: 8px; margin-top: 5px; border-radius: var(--oh-radius-pill); background: var(--oh-muted); }
.dot.working { background: var(--oh-success); }
.dot.waiting { background: var(--oh-danger); }
.meta { display: flex; flex-wrap: wrap; align-items: center; font: var(--oh-caption); color: var(--oh-muted); overflow-wrap: anywhere; }
.meta > * + *::before { content: "·"; margin: 0 var(--oh-space-8); font-weight: 400; color: var(--oh-muted); }
.meta > :is(.ok, .warn)::before { margin-right: 2px; }

.body { display: grid; grid-template-columns: minmax(0, 1fr); gap: var(--oh-space-24); padding: var(--oh-space-8) var(--oh-space-14) var(--oh-space-20); }
.body > .btn { justify-self: start; }
.text { max-width: 68ch; white-space: pre-wrap; overflow-wrap: anywhere; }
.block { display: grid; grid-template-columns: minmax(0, 1fr); gap: var(--oh-space-8); }
.label { font: var(--oh-ui); color: var(--oh-muted); }
.quote { max-width: 68ch; padding: 2px 0 2px var(--oh-space-16); border-left: 3px solid var(--oh-muted); border-radius: 0; white-space: pre-wrap; overflow-wrap: anywhere; }

.small { font: var(--oh-ui); font-weight: 400; color: var(--oh-muted); }
.blocks { display: grid; grid-template-columns: minmax(0, 1fr); gap: var(--oh-space-12); max-width: 68ch; overflow-wrap: anywhere; }
.blocks p { white-space: pre-wrap; }
.blocks :is(ul, ol) { display: grid; gap: var(--oh-space-8); padding-left: var(--oh-space-20); list-style: disc; }
.blocks ol { list-style: decimal; }
.body a:not(.btn) { color: var(--oh-primary); }
blockquote { margin: 0; }
.table { overflow-x: auto; }
table { width: 100%; border-collapse: collapse; font: var(--oh-ui); font-weight: 400; line-height: 1.5; overflow-wrap: normal; }
:is(th, td) { padding: var(--oh-space-8) var(--oh-space-12) var(--oh-space-8) 0; border-bottom: 1px solid var(--oh-line); text-align: left; vertical-align: top; }
th { font-weight: 600; color: var(--oh-muted); }
:is(th, td).right { text-align: right; font-variant-numeric: tabular-nums; }

/* several questions in one card: numbered sections split by lines, each with its own answer */
.questions > li { border-top: 1px solid var(--oh-line); }
.questions > li:last-child { border-bottom: 1px solid var(--oh-line); }
.question > summary { display: flex; align-items: flex-start; gap: var(--oh-space-12); min-height: 44px; padding: var(--oh-space-14) 0; scroll-margin-top: var(--oh-space-12); cursor: pointer; list-style: none; }
.question > summary::-webkit-details-marker { display: none; }
.question > summary > .icon { margin-top: 3px; color: var(--oh-muted); transition: transform .2s; }
.question[open] > summary > .icon { transform: rotate(180deg); }
.num { display: grid; flex: none; place-items: center; width: 24px; height: 24px; border: 1px solid var(--oh-line); border-radius: var(--oh-radius-pill); font: var(--oh-caption); font-weight: 600; color: var(--oh-muted); }
.num .icon { width: 14px; height: 14px; }
.set .num { border-color: var(--oh-human); color: var(--oh-human); }
.qtext { display: grid; flex: 1; gap: 2px; min-width: 0; overflow-wrap: anywhere; }
.qtitle { font: var(--oh-body); font-weight: 600; }
.qanswer { font: var(--oh-ui); font-weight: 400; color: var(--oh-muted); }
.set .qanswer { color: var(--oh-human); }
.question-body { display: grid; grid-template-columns: minmax(0, 1fr); gap: var(--oh-space-24); padding: var(--oh-space-8) 0 var(--oh-space-24); }
.question-body > .btn { justify-self: end; }
.question-body > .fold { background: var(--oh-bg); }

.commands { display: grid; grid-template-columns: minmax(0, 1fr); gap: var(--oh-space-8); }
.commands :is(li, .cmd) { display: flex; align-items: center; gap: var(--oh-space-12); min-height: 48px; padding: 2px 6px 2px var(--oh-space-14); border-radius: var(--oh-radius-medium); background: var(--oh-bg); }
.commands .n { flex: none; min-width: 1ch; font: var(--oh-caption); color: var(--oh-muted); font-variant-numeric: tabular-nums; }
.commands code { flex: 1; min-width: 0; padding: var(--oh-space-8) 0; background: none; white-space: pre-wrap; }
.copy { display: inline-flex; flex: none; align-items: center; gap: var(--oh-space-8); min-height: 44px; padding: 0 var(--oh-space-12); border: 0; border-radius: var(--oh-radius-pill); background-color: transparent; color: var(--oh-muted); font: var(--oh-ui); cursor: pointer; }
.copy:hover { background-color: var(--oh-surface); color: var(--oh-text); }
.copy.done, .copy.done:hover { color: var(--oh-success); font-weight: 600; }

.options { display: grid; grid-template-columns: minmax(0, 1fr); gap: var(--oh-space-20); }
.option { display: grid; grid-template-columns: minmax(0, 1fr); gap: var(--oh-space-14); padding: var(--oh-space-8) var(--oh-space-16) var(--oh-space-16); border-radius: var(--oh-radius-large); background: var(--oh-bg); }
.option.chosen { outline: 2px solid var(--oh-human); outline-offset: -2px; }
.pick { display: flex; align-items: flex-start; gap: var(--oh-space-12); width: 100%; min-height: 44px; padding: 10px 0 0; border: 0; background-color: transparent; font: var(--oh-body); font-weight: 600; text-align: left; overflow-wrap: anywhere; }
button.pick { cursor: pointer; }
.pick .icon { width: 20px; height: 20px; margin-top: 2px; color: var(--oh-muted); }
.chosen .pick .icon { color: var(--oh-human); }
.facts { display: grid; gap: var(--oh-space-8); font: var(--oh-ui); font-weight: 400; line-height: 1.5; overflow-wrap: anywhere; }
.facts > div { display: grid; grid-template-columns: 9.5rem minmax(0, 1fr); gap: 2px var(--oh-space-12); }
.facts dt { font-weight: 600; color: var(--oh-muted); }
.facts dd { white-space: pre-wrap; }
.facts ul { display: grid; gap: var(--oh-space-8); padding-left: var(--oh-space-20); list-style: disc; }
.facts li::marker { color: var(--oh-muted); }
.facts.sides { grid-template-columns: repeat(auto-fit, minmax(min(14rem, 100%), 1fr)); gap: var(--oh-space-14) var(--oh-space-20); padding-top: var(--oh-space-14); border-top: 1px solid var(--oh-line); }
.facts:is(.sides, .stacked) > div { grid-template-columns: minmax(0, 1fr); align-content: start; gap: var(--oh-space-8); }
.facts.stacked { gap: var(--oh-space-14); }

.fold { border-radius: var(--oh-radius-large); background: var(--oh-surface); }
.body > .fold { background: var(--oh-bg); }
.fold summary { display: flex; justify-content: space-between; align-items: center; gap: var(--oh-space-12); min-height: 44px; padding: var(--oh-space-12) var(--oh-space-16); border-radius: var(--oh-radius-large); font: var(--oh-ui); cursor: pointer; list-style: none; }
.fold summary::-webkit-details-marker { display: none; }
.fold summary:focus-visible { border-radius: var(--oh-radius-large); }
.fold summary .icon { color: var(--oh-muted); transition: transform .2s; }
.fold[open] summary .icon { transform: rotate(180deg); }
.fold-body { display: grid; grid-template-columns: minmax(0, 1fr); gap: var(--oh-space-8); padding: 0 var(--oh-space-16) var(--oh-space-16); font: var(--oh-ui); font-weight: 400; line-height: 1.5; }
.fold-body pre { max-height: 60vh; overflow: auto; padding: var(--oh-space-14); border-radius: var(--oh-radius-medium); background: var(--oh-bg); }
.fold-body .copy { justify-self: end; }
.fold-body .copy:hover { background-color: var(--oh-bg); }

.subs { display: grid; gap: var(--oh-space-8); font: var(--oh-ui); font-weight: 400; color: var(--oh-muted); }
.subs li { display: flex; gap: var(--oh-space-8); }
.subs b { color: var(--oh-text); font-weight: 600; }
.links { display: flex; flex-wrap: wrap; gap: 0 var(--oh-space-20); margin-block: -8px; }
.links a { display: inline-flex; align-items: center; gap: var(--oh-space-8); min-height: 44px; font: var(--oh-ui); color: var(--oh-primary); overflow-wrap: anywhere; }
.links:empty { display: none; }
.row { display: flex; flex-wrap: wrap; justify-content: flex-end; align-items: center; gap: var(--oh-space-12); }
.row .err { margin-right: auto; }
.stuck { padding: var(--oh-space-14) var(--oh-space-16); border-radius: var(--oh-radius-large); background: var(--oh-bg); }
.stuck a { color: var(--oh-primary); }
.answer { display: grid; grid-template-columns: minmax(0, 1fr); gap: var(--oh-space-8); }
.answer label { font: var(--oh-ui); }
.answer textarea { display: block; width: 100%; min-height: 44px; padding: 10px var(--oh-space-14); border: 1px solid var(--oh-field-line); border-radius: var(--oh-radius-medium); background: var(--oh-bg); color: var(--oh-text); font: var(--oh-body); resize: vertical; }
.answer textarea::placeholder { color: var(--oh-muted); opacity: 1; }

/* windows */
.modal { width: min(560px, calc(100vw - 28px)); padding: 0 var(--oh-space-20) var(--oh-space-20); border: 1px solid var(--oh-line); border-radius: var(--oh-radius-large); background: var(--oh-bg); color: var(--oh-text); }
.modal.release { width: min(860px, calc(100vw - 28px)); }
.modal.doc { width: 100vw; height: 100dvh; max-width: none; max-height: none; margin: 0; padding: 0; border: 0; border-radius: 0; display: none; flex-direction: column; }
.modal.doc[open] { display: flex; }
.modal.doc .modal-head { gap: var(--oh-space-14); padding: var(--oh-space-8) var(--oh-space-20); border-bottom: 1px solid var(--oh-line); }
.modal.doc h2 { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.modal.doc .row { flex-wrap: nowrap; flex-shrink: 0; }
.modal.doc .row .btn { white-space: nowrap; }
.modal.doc iframe { flex: 1; width: 100%; border: 0; }
.card > .docbtn { margin: 0 14px 14px; }
.modal::backdrop { background: rgb(9 13 20 / .5); }
.modal-head { display: flex; align-items: center; justify-content: space-between; padding: var(--oh-space-8) 0; }
.modal h2 { font: var(--oh-body); font-weight: 600; }
.modal .hint { margin: var(--oh-space-8) 0 var(--oh-space-14); font: var(--oh-caption); color: var(--oh-muted); }
:is(.prlist, .jobs) { display: grid; grid-template-columns: minmax(0, 1fr); gap: var(--oh-space-8); }
:is(.prlist, .jobs) > li { display: grid; grid-template-columns: minmax(0, 1fr); gap: var(--oh-space-8); padding: var(--oh-space-14); border-radius: var(--oh-radius-large); background: var(--oh-surface); font: var(--oh-ui); font-weight: 400; overflow-wrap: anywhere; }
.modal a { font: var(--oh-ui); color: var(--oh-primary); }
/* the costs widget: twice as wide, every service inline */
.stat.costs { cursor: pointer; grid-column: span 2; justify-items: stretch; align-content: start; gap: var(--oh-space-12); text-align: left; }
.costrow { display: grid; gap: var(--oh-space-8); }
.costhead { display: flex; justify-content: space-between; align-items: baseline; gap: var(--oh-space-12); font-variant-numeric: tabular-nums; }
.costrefresh { display: inline-flex; align-items: center; gap: var(--oh-space-8); padding: 0; border: 0; background: none; font: var(--oh-caption); letter-spacing: .06em; text-transform: uppercase; color: var(--oh-muted); cursor: pointer; }
.stat.costs[aria-busy="true"] { cursor: progress; }
.stat.costs[aria-busy="true"] > :not(.costhead) { opacity: .6; }
.costrefresh [data-slot="spinner"] { width: 14px; height: 14px; fill: none; stroke: currentColor; stroke-width: 2; stroke-linecap: round; }
.stat.costs .costhead b { height: auto; font-size: 1.25rem; }
.costrow .costhead span { font: var(--oh-caption); letter-spacing: 0; text-transform: none; color: var(--oh-text); }
.costrow .costhead a { font: var(--oh-ui); color: var(--oh-primary); }
.meterrow { display: flex; align-items: center; gap: var(--oh-space-8); }
.stat .meterrow span { font: var(--oh-caption); letter-spacing: 0; color: var(--oh-text); font-variant-numeric: tabular-nums; }
.meter { flex: 1; height: 8px; border-radius: var(--oh-radius-pill); background: var(--oh-bg); overflow: hidden; }
.meter i { display: block; height: 100%; border-radius: inherit; background: var(--oh-success); }
.meter.warn i { background: var(--oh-warning); }
.meter.bad i { background: var(--oh-danger); }
.stat .meternote { display: flex; align-items: center; gap: var(--oh-space-8); letter-spacing: 0; text-transform: none; }
.stat .meternote .icon { width: 14px; height: 14px; flex: none; }
.meternote.bad .icon { color: var(--oh-danger); }
.relhead { display: flex; flex-wrap: wrap; align-items: center; gap: var(--oh-space-8); font: var(--oh-ui); font-weight: 400; }
.relhead .btn { margin-left: auto; }
.runstate { padding: 1px var(--oh-space-8); border: 1px solid currentColor; border-radius: var(--oh-radius-pill); font: var(--oh-caption); font-weight: 600; color: var(--oh-muted); }
.runstate.success { color: var(--oh-success); }
.runstate:is(.failure, .cancelled, .timed_out) { color: var(--oh-danger); }
.runstate:is(.in_progress, .queued, .waiting, .pending) { color: var(--oh-info); }
.jobline { display: flex; align-items: center; gap: var(--oh-space-8); }
.jobline .btn { margin-left: auto; background-color: var(--oh-bg); }
/* a long job name wraps on its own; the state and the Log button keep their size */
.jobline > :is(.runstate, .btn) { flex: none; white-space: nowrap; overflow-wrap: normal; }
.jobline > b { min-width: 0; }
.steps { display: grid; gap: 2px; padding-left: var(--oh-space-12); }
.steps .in_progress { font-weight: 600; }
.steps :is(.pending, .queued, .skipped) { color: var(--oh-muted); }
.log { max-height: 50vh; overflow: auto; padding: var(--oh-space-14); border-radius: var(--oh-radius-medium); background: var(--oh-bg); white-space: pre-wrap; overflow-wrap: anywhere; }

/* an answer the session hasn't picked up: a short shake every 2 s until it does */
.card.shake { outline: 2px solid var(--oh-danger); outline-offset: -2px; }
@keyframes shake { 0%, 30%, 100% { transform: none; } 5%, 15%, 25% { transform: translateX(-4px); } 10%, 20% { transform: translateX(4px); } }
@keyframes pulse { 50% { opacity: .3; } }
@media (prefers-reduced-motion: no-preference) {
  .card.shake { animation: shake 2s ease-in-out infinite; }
  .dot.working { animation: pulse 1.4s infinite; }
  .skeleton { animation: pulse 1.4s infinite; }
  .open > .body, .fold[open] > .fold-body, .question[open] > .question-body { animation: oh-fade-in var(--oh-motion) var(--oh-ease); }
}
@media (prefers-reduced-motion: reduce) { :is(.line, .fold summary, .question > summary) .icon { transition: none; } }

@media (width < 1024px) { .board { grid-template-columns: minmax(0, 1fr); gap: var(--oh-space-28); } }
@media (width < 768px), (pointer: coarse) {
  :is(.btn, .chip, .board h2 .btn) { min-height: 44px; }
  .theme-switch button { height: 44px; }
}
@media (width < 768px) {
  .top { padding-inline: var(--oh-space-14); }
  /* no room beside the page: the open panel lies over it */
  [data-notices="open"] .notices { position: fixed; right: 0; z-index: 2; width: min(320px, calc(100vw - 28px)); box-shadow: var(--oh-shadow-raised); }
  .page { padding: var(--oh-space-28) var(--oh-space-14); }
  .option { padding-inline: var(--oh-space-14); }
  .facts > div { grid-template-columns: minmax(0, 1fr); }
  .facts { gap: var(--oh-space-14); }
  .answer .btn { width: 100%; }
}

/* open cards: the header, options and question titles are buttons, but their text can still be selected and copied */
.card.open :is(.head, .pick, summary) { user-select: text; -webkit-user-select: text; }
````

### `card-example.json`

````json
{
  "title": "ODD-415: intake configuration screen",
  "issue": "ODD-415",
  "workspace": "oh-vekt0r",
  "status": "waiting",
  "about": "A Builder needs a screen to say how work reaches a workflow: by email, by a web address, or on a schedule. The engine already supports all three, but nobody can set them up from the product.\n\nYour answers decide what the first version of the screen does.",
  "stops": "Your answers approve the screen only. They don't approve a staging release.",
  "context": [
    {
      "title": "What works today",
      "text": "| Way in | Engine | Screen |\n|---|---|---|\n| Email | Ready | Missing |\n| Web address | Ready | Missing |\n| Schedule | Ready | Missing |\n\nUntil the screen exists, a Builder asks us to change the database by hand."
    },
    {
      "title": "What you asked for",
      "quote": "A Builder should never need us to connect a workflow."
    }
  ],
  "questions": [
    {
      "question": "When should a change on this screen take effect?",
      "about": "A Builder edits a workflow as a **draft** and then publishes it. The intake settings can follow the same two steps, or change at once.",
      "words": [{ "term": "Publish", "meaning": "The step that makes a draft the version that runs." }],
      "options": [
        {
          "answer": "Only when the Builder publishes",
          "means": "Changes wait in the draft, like every other change to the workflow.",
          "work": "**3 to 4 h** · 6 files · 1 PR",
          "impact": "**Low.** It uses the draft and publish steps that exist.",
          "aws_cost": { "monthly": "US$0", "one_off": "US$0" },
          "pros": ["One rule for the whole workflow", "A half-finished change never receives real work"],
          "cons": ["Turning an address off takes two steps"],
          "use_when": "Builders prepare changes before they go live.",
          "not_when": "An address must stop within seconds.",
          "example": "1. The Builder adds a schedule for Monday at 9:00.\n2. The running version doesn't change.\n3. The Builder publishes, and the schedule starts."
        },
        {
          "answer": "As soon as the Builder saves",
          "means": "The intake changes at once, and the rest of the workflow still waits for Publish.",
          "work": "**5 to 6 h** · 9 files · 1 PR",
          "impact": "**Medium.** Intake settings move out of the draft into their own table.",
          "aws_cost": { "monthly": "US$0", "one_off": "US$0" },
          "pros": ["An address can be turned off at once"],
          "cons": ["Two rules on one screen", "New work can reach an old version of the workflow"],
          "use_when": "Intake changes often and the workflow rarely does.",
          "not_when": "The new intake needs the new steps to work.",
          "example": "1. The Builder adds a schedule for Monday at 9:00.\n2. It starts at once, with the old version of the steps."
        }
      ],
      "recommend": 1,
      "why": "One rule is easier to learn, and it's less work. Choose the second if turning an address off quickly matters more."
    },
    {
      "question": "Who can see the secret of a web address?",
      "about": "Each web address has a secret that the sending system must include. Anyone with the secret can send work in.",
      "options": [
        {
          "answer": "Show it once, when it's created",
          "means": "After that, a Builder can only make a new one.",
          "work": "**1 h** · 2 files · same PR",
          "impact": "**None.** Publish already returns each new secret once.",
          "aws_cost": { "monthly": "US$0", "one_off": "US$0" },
          "pros": ["Nobody can read it later", "No new access check"],
          "cons": ["A lost secret means making a new one"],
          "use_when": "The secret goes straight into the other system.",
          "example": "The Builder publishes, copies the secret and closes the window. Opening the screen again shows only the last four characters.",
          "code": "{ \"address\": \"https://in.example.com/a1b2\", \"secret_ends_with\": \"9f3c\" }"
        },
        {
          "answer": "Let a Manager show it again",
          "means": "A Manager can show the stored secret at any time.",
          "work": "**3 h** · 5 files · same PR",
          "impact": "**Medium.** Adds a route that reads a secret, with a role check and an audit entry.",
          "aws_cost": { "monthly": "under US$1", "one_off": "US$0" },
          "pros": ["No need to change the other system after a lost secret"],
          "cons": ["One more way for a secret to leak"],
          "use_when": "The other system is hard to change.",
          "example": "The Builder loses the secret. The Manager opens the screen, selects Show, and the audit log records it."
        }
      ],
      "recommend": 1,
      "why": "It's the safer habit and it's already built. The second is better only when changing the other system is hard."
    },
    {
      "question": "Should the first version include schedules?",
      "about": "Email and web addresses share one form. A schedule needs its own, with days, times and a time zone.",
      "options": [
        {
          "answer": "Yes, include all three",
          "means": "The screen is complete in its first version.",
          "work": "**+3 h** · 3 more files",
          "impact": "**Low.** The engine already runs schedules.",
          "aws_cost": { "monthly": "US$0", "one_off": "US$0" },
          "pros": ["Builders stop asking us for any intake change"],
          "cons": ["The screen arrives a little later"],
          "use_when": "Schedules are already in use.",
          "example": "The Builder sets a workflow to run every Monday at 9:00, São Paulo time."
        },
        {
          "answer": "No, add schedules later",
          "means": "Email and web addresses first, then schedules in their own PR.",
          "work": "**+4 h** later · 1 more PR",
          "impact": "**None** now.",
          "aws_cost": { "monthly": "US$0", "one_off": "US$0" },
          "pros": ["A smaller first PR"],
          "cons": ["We keep setting schedules by hand until then"],
          "use_when": "Email is urgent and schedules can wait.",
          "example": "The Builder sets up email alone, and still asks us for the Monday schedule."
        }
      ],
      "recommend": 1,
      "why": "Three hours now avoids a second PR and the manual work in between."
    }
  ],
  "background": {
    "checked": ["The engine runs all three ways in on staging."],
    "ruled_out": ["One screen per way in. The Builder would have to look in three places."],
    "assumptions": ["Only a Builder or a Manager opens this screen."]
  },
  "links": [{ "label": "PR", "url": "https://github.com/area51/oh-vekt0r/pull/322" }]
}
````

## Brand assets

`public/brand/header.png` is the blackletter Scylla wordmark, cropped on a clear background and drawn in slate grey so the README shows it on light and dark GitHub themes. The app header still tints it black on the light theme and white on the dark one. The tab icons are the same wordmark's S, white on a dark tile: `app/favicon.ico` (16, 32 and 48 px PNGs), `app/icon.png` (512 px) and `app/apple-icon.png` (180 px), which Next.js links on its own.
