# Mindvault

A web trivia game: eleven questions, a money ladder up to one million dollars, and no second chances. It is designed, hosted and maintained by one person, and built with AI coding tools.

## Features

- Solo runs and real-time co-op rooms
- A daily mystery puzzle and a weekly road-trip mode
- Name + PIN accounts with lockout after repeated wrong guesses
- Server-authoritative scoring: the browser never receives the answer before it is locked in
- In-game question reporting

## Stack

React and Vite on the client, Fastify with WebSockets on Node.js, SQLite, TypeScript throughout. Hosted on a Raspberry Pi (Linux) as a systemd service.

## Run it

Requires Node.js 24 or newer.

```bash
npm install
npm run dev                  # http://localhost:5173
npm run build && npm start   # single process on http://localhost:3001
npm test
```

## Deploy

`bash deploy/pi/deploy.sh` packages the source, builds it on the Pi, swaps in the new release and restarts the service, keeping the previous release for rollback. Set `PI=user@host` for your own machine.

## Notes

This public copy leaves out the background video and one third-party question library.

## Credits

Some questions come from the [Open Trivia Database](https://opentdb.com), licensed [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/). Generated questions are built from [Wikidata](https://www.wikidata.org) (CC0).

## Docs

- [Game design](docs/DESIGN.md)
- [Architecture](docs/ARCHITECTURE.md)
- [Adding questions](content/AUTHORING.md)
