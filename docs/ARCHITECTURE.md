# Hidden Five — architecture & team ownership

Hidden Five is an original 2-player deduction game. Each player holds 5 hidden numbered tiles, sorted in ascending order. Players use reveal, sort and compare clues to deduce their own tiles, and each player gets one guess. The game is TypeScript + Vite with no framework, and is hosted on GitHub Pages. Online play is peer-to-peer over PeerJS, and the host's browser is authoritative.

**The contract is `src/engine/types.ts`.** Code against it, and don't make breaking changes without the coordinator.

## Ownership (touch only your own files)

| Area | Owner | Files |
|---|---|---|
| Tooling, CI, e2e | Coordinator | `package.json`, configs, `.github/`, `tests/e2e/`, `src/engine/types.ts` |
| Engine, AI, networking | Engineer | `src/engine/*` (except types.ts, which takes additive changes only), `src/net/*`, `tests/engine/*`, `tests/net/*` |
| Rules spec & conformance | Rule Checker | `docs/RULES.md`, `tests/rules/*` |
| Interface | UI | `index.html`, `src/main.ts`, `src/ui/*`, `src/styles.css`, `tests/ui/*` |

## Data flow
```
UI ──Intent──▶ GameSession ──Action──▶ host: applyAction(state) ──▶ projectView(state, p) ──▶ each seat
                                         ▲                                                  │
                                AI seat: decideAI(view) ◀───────────────────────────────────┘
```
- The engine is pure and deterministic given `seed`.
- Seats (the local UI, the remote guest and the AI) only ever receive a `PlayerView`.
- Vs-AI games run the host in-page, with a local seat for the human and an AI seat.
- Online games run the host in the host's browser. The guest connects over PeerJS (`peer`), or over BroadcastChannel (`broadcast`, used for same-machine tabs and e2e tests).

## URL params
- `?join=CODE` opens straight into joining a table.
- `?seed=N` makes the deal deterministic.
- `?net=broadcast` uses BroadcastChannel instead of PeerJS.
- `?debug=1` exposes `window.__hf` for tests (it is not shown in the normal UI).

## Commands
`npm run dev` · `npm test` · `npm run typecheck` · `npm run e2e` · `npm run build`
