# Up the Leagues

A football management game with an entirely fictional world: 100 clubs in five tiers, from the National Division to the Top Flight.

## Run it

```bash
cd up-the-leagues
npm install
npm run dev        # serves on your network too (vite --host)
```

To play on your phone, connect it to the same Wi-Fi as your computer and open the `Network:` address Vite prints (for example `http://192.168.1.20:5173`). You can use "Add to Home Screen" for a full-screen app. Saves live in that browser's IndexedDB (5 slots, autosaved after every matchday).

## Other commands

| Command | What it does |
| --- | --- |
| `npm test` | Unit tests (world generation, fixtures, tables, season flow, match engine) |
| `npm run balance -- [seasons] [seed]` | Simulates seasons with no input and prints a balance report (default 20 seasons) |
| `npm run build` | Type-check and build a static bundle into `dist/` |

## Layout

- `src/game/` – all game logic in plain TypeScript, no UI code (world generation, ratings, match simulation, season flow, economy)
- `src/storage/` – IndexedDB save slots
- `src/ui/` – React screens
- `tests/` – Vitest unit tests
- `scripts/balance.ts` – headless multi-season simulation report
