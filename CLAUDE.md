# Scylla

## Running server

- After every change to code, widgets or config, rebuild (`npx next build`) and restart the running server, without asking: `launchctl kickstart -k gui/$(id -u)/io.scylla.sessions`. Then check that the page loads.
- The server is the launchd job `io.scylla.sessions`, which runs `start.sh` in the main checkout. Never start it from a Claude session: when the Claude app restarts, such a server stays up but `aws` and `glab` fail with connection and certificate errors.
- The server reads the old install's data folder, so cards and the key carry over. `widgets/personal` and `menu/personal` are gitignored: when the owner changes them in the main checkout, copy them into the worktree before the build.
