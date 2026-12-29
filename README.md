# Mindvault

An original money-ladder trivia game. Eleven questions, one million dollars, no second chances.

## Run it

```bash
npm install
npm run dev        # game at http://localhost:5173 (API on :3001, hot reload)
```

To run a single process, build the client and start the server:

```bash
npm run build
npm start          # game + API at http://localhost:3001
```

To share it over the internet, see "Putting it online" in [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

## Raspberry Pi (the live server)

The game runs on the Pi (`192.168.1.162`) as the `mindvault` systemd service on port 3001, starting automatically on boot. Ship any change with:

```bash
bash deploy/pi/deploy.sh
```

Players connect at https://mindvault.lol (Caddy on the Pi provides HTTPS); at home, `http://192.168.1.162:3001` also works. The game port is not forwarded from the internet. This packs the source, builds on the Pi, swaps in the new version, and restarts the service. If something breaks, the previous version is kept at `~/mindvault/releases/previous`. Player data lives in `~/mindvault/data` and is never touched by deploys. On the Pi itself, `journalctl -u mindvault -f` shows live logs.

## Other commands

| | |
|---|---|
| `npm test` | engine + scoring tests |
| `npm run typecheck` | TypeScript across client, server, shared |
| `npm run content:check` | validate question packs, find duplicates, show pool depth |
| `npm run content:import` | sync packs into the DB without starting the server |
| `npm run content:opentdb` | re-download the Open Trivia DB packs |

Player data lives in `data/mindvault.db` (SQLite). Delete it to start fresh; questions re-import automatically. Your local dev database is separate from the Pi's live one.

## Credits

Many answer explanations are adapted from [Wikipedia](https://en.wikipedia.org) articles, licensed [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/); `content/explanations/wiki-*.json` names the article for each one (`src`).

Some questions come from the [Open Trivia Database](https://opentdb.com), licensed [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/). Refresh them with `npm run content:opentdb` (takes a few minutes; the API is rate-limited).

## Docs

- [Game design](docs/DESIGN.md): the ladder, scoring, feedback and the roadmap
- [Architecture](docs/ARCHITECTURE.md): why it's built this way and how multiplayer slots in
- [Adding questions](content/AUTHORING.md): pack format, QC tools, AI-assisted workflow
