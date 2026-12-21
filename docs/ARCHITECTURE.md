# Architecture

## Choice: a single-process TypeScript web app

```
Browser (React + Vite)  ──HTTP /api──▶  Node server (Fastify)  ──▶  SQLite (node:sqlite, built in)
                         (later: WebSocket rooms on the same server)
```

**Why a web app:** friends in other cities join with a link. There's nothing to install and nothing to approve in an app store, and it runs on phones, laptops and inside a Discord-style embed later.

**Why a server even for solo:** the server is **authoritative over runs**.
- The browser never receives the correct answer until it has locked in an answer.
- The server measures the timer and the speed bonus from its own clock, and enforces all-or-nothing payouts.
- Lifetime earnings can't be edited from devtools. That matters once friends compare numbers.
- The `RunEngine` that drives a solo run is the same component a multiplayer room will drive. Multiplayer becomes a new transport (WebSocket) over existing logic, not a rewrite.

**Why SQLite (built into Node 24):** it's a real relational database with zero setup, zero native compilation and a single file to back up. It comfortably handles hundreds of thousands of questions and a friend group's traffic. If the game ever outgrows it, the SQL ports to Postgres.

**Why TypeScript end to end:** API types live once in `shared/` and are used by both sides.

## Layout

```
shared/        ladder config, scoring math, API types (used by client + server)
server/
  db.ts        schema + migrations
  content.ts   pack validation, normalization, dedupe, import
  questions.ts selection (difficulty fallback, no-repeat ordering)
  engine.ts    RunEngine — pure-ish state machine for one run (transport-agnostic)
  runs.ts      in-memory active runs + persistence of finished runs/stats
  profiles.ts  lightweight identity (id + hashed token)
  index.ts     Fastify routes, serves built client
  scripts/     content CLI (check / import)
src/           React client: screens, audio synth, effects
content/       categories.json + question packs (source of truth, git-friendly)
```

## Key decisions

| Decision | Rationale |
|---|---|
| Packs are JSON files; the DB is a build artifact of them | Content is reviewable in git diffs, easy to hand-edit or AI-generate, and the DB can be rebuilt any time. |
| Answers stored as `correct` + `incorrect[3]`, shuffled at serve time | Removes position bias from authoring and prevents memorizing "it's always B". |
| Question id = explicit `id` or hash(category + normalized text) | Stable across reimports, which keeps no-repeat history valid. |
| Lock-in suspense delay is client-side | The server answers instantly. The drama is presentation only. |
| Audio synthesized with Web Audio | No asset licensing, no download size, instant start. |
| Runs held in memory, persisted when they finish | Simple and fast. An unfinished run that times out is recorded as a loss. |
| Identity = random id + secret token (hashed on server) | No account friction, and it's the same identity multiplayer will use. |

## Path to multiplayer

1. Add `ws` to the server. A `Room` holds N players and drives one `RunEngine`-style question sequence, broadcasting `question`, `locked(playerId)`, `reveal`, `scoreboard`.
2. Invite link = `/join/<roomCode>`. Profiles already exist, so joining is one click.
3. Async challenges = store a run's question ids + seed, then let a friend replay the same sequence through the solo engine.

## Putting it online

The game is one Node process (`npm run build && npm start`, port 3001), so "online" just means giving that port a public HTTPS address.

| Option | Address | Cost | Notes |
|---|---|---|---|
| **Tailscale Funnel** (recommended) | `https://mindvault.<your-tailnet>.ts.net` | Free | Stable name, real HTTPS, no router setup. Friends don't need Tailscale. Your PC must be on. |
| Cloudflare quick tunnel | `https://<random-words>.trycloudflare.com` | Free | One command, but the address changes every time you start it. |
| Cloudflare Tunnel + your own domain | `https://mindvault.gg` (or similar) | Domain only (~$10–60/yr by ending) | The only way to get a real `name.tld` address. Same no-router-setup tunnel. |
| Small cloud host (Fly.io, etc.) | `https://mindvault.fly.dev` | A few $/month | Always on, no home PC needed. Put the SQLite file on a persistent volume. |

There is no free way to get a top-level `mindvault.com`-style name: those are sold by registries. (`mindvault.com` and `mindvault.xyz` are already registered; `mindvault.gg` was free as of Oct 2026.) Free "dynamic DNS" names such as DuckDNS also still need router port-forwarding, which tunnels avoid.

**Tailscale Funnel setup (Windows):**
1. Install Tailscale from tailscale.com and sign in (free personal plan).
2. In the Tailscale admin console → Machines, rename this PC to `mindvault`.
3. Start the game: `npm run build` then `npm start`.
4. In a terminal: `tailscale funnel --bg 3001`. The first time, it prints a link to enable Funnel for your account; open it, approve, and run the command again.
5. Share the `https://mindvault.<tailnet>.ts.net` address it prints. `tailscale funnel status` shows it again; `tailscale funnel reset` turns it off.

Before sharing publicly: anyone with the link can create a profile and play, which is what you want for friends. Rate limiting and a "friends-only invite code" are cheap to add when multiplayer lands.
