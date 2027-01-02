<img src="public/brand/header.png" alt="Scylla" width="360">

Scylla is a live page for your Claude Code and Codex sessions. You see what each session is doing, answer the ones that need you, and watch what they use. Open it on your computer or your phone.

Cards and answers stay on your computer. The live graphs run on macOS, Linux and Windows. CPU, memory and disk work on all three. Network graphs need macOS.

![The Cards page: usage widgets on top, then Working, Needs you, and Done](docs/screenshots/board.png)

## What you see

The top row is the usage widgets: CPU, memory, disk, and network, with the sessions using the most of each. Under that, cards sit in three columns: **Working**, **Needs you**, and **Done**.

![Waiting cards in Needs you](docs/screenshots/waiting-cards.png)

A card in **Needs you** is waiting for you. Click it to read the question and pick an answer. Your answer goes straight back to that session.

![A waiting card with one question. The situation comes first, then the recommended choice.](docs/screenshots/one-question.png)

When a card has several questions, answer them one after another, then send.

![A waiting card with three questions](docs/screenshots/questions.png)

On an answer box, the microphone lets you dictate. You can still type. The microphone shows only when the browser can dictate.

## Install

You need:

- macOS, Linux or Windows
- Node.js 24 or newer, with npm (`node -v`)
- Python 3 (`python3 -V`)
- Git, and Claude Code or Codex

Clone the repository, then run the install script. Use that script for a first install and again after every `git pull`.

```sh
git clone https://github.com/garrefa/scylla.git
cd scylla
./install.sh
```

The script installs packages, builds the site, links the Scylla skills into Claude Code and Codex, and creates the folder for decision pages.

Then start Scylla and leave that terminal open (Ctrl+C stops it):

```sh
./start.sh
```

It prints an address like `http://127.0.0.1:8792/#k=...`. Open that address in your browser. The part after `#k=` is your key. The page keeps the key and removes it from the address bar, so you need the full address only once per browser. Without `DASHBOARD_BIND`, the server listens on this computer only (`127.0.0.1`).

To print the address again later:

```sh
./dashboard url
```

To open the page from your phone, set `DASHBOARD_BIND` to the addresses to listen on. [TECHNICAL.md](TECHNICAL.md) has the bind addresses, the key, and how to run Scylla at login.

### Codex

The install script already links the skill for Codex. Codex can write only inside its own workspace, so allow the dashboard `data/` folder in `~/.codex/config.toml`, with the full path:

```toml
[sandbox_workspace_write]
writable_roots = ["/path/to/scylla/data"]
```

### Install the sc-decision-html skill

The install script links this skill for Claude Code. Decision pages let a session ask you several questions on one page that a card opens. New sessions load the skill. Sessions that are already open do not, so start a new session or ask an open one to read the skill.

## Using the page

You do not run the command-line tool yourself. Sessions do. With the skill installed, ask Claude or Codex, for example:

- "Put this on the dashboard when you need me."
- "Ask me on the dashboard which option to take, and wait for my answer."
- "Mark the dashboard card done with the PR link."

On the page:

- Cards start collapsed. Click one to read it and answer.
- A waiting card shows the situation first, then what the answer does not approve, then the question. The recommended choice is first.
- Pick an option, or write your own answer, then press **Send answer**.
- After you answer, the card moves to **Working**.
- **Dismiss** in **Done** clears that column. Nothing is deleted; a session can write the card again.

## Widgets and buttons

A fresh clone shows the four usage graphs. With your key, **Edit widgets** lets you reorder, resize, or hide them. The layout is saved, so every device shows the same row.

You can add your own widgets and header buttons. Shared ones live in git; personal ones stay on your machine. See [widgets/README.md](widgets/README.md) and [menu/README.md](menu/README.md). After you add or remove one, run `./install.sh` again and restart Scylla.

## More

[TECHNICAL.md](TECHNICAL.md) covers the server, data folders, card format, command-line tool, settings, and rebuild notes.

[REBUILD.md](REBUILD.md) describes the whole dashboard in enough detail to build it again.
