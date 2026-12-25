# Phase 6: smooth, better looking, actually used

Plan `mar-plans/PHASE6.md`, decision D-203. Milestones: M54 performance, M55 visuals, M56 panel v2 (direction B,
"Harita Masası"), M57 features. A task gets its full brief here when its wave starts.

**Every brief.** Own worktree, own `--port=418N --tag=tNNN`. Commit often; never commit the `node_modules` symlink.
Leave no waiter loop, server or browser behind. Do not touch `app.ts`, `budgets.ts`, `package.json`, `DECISIONS.md`
or `task-index.md` beyond what the task names: the orchestrator merges those. Done = typecheck + lint + targeted
tests green, visual work also judged on frames you opened.

## Wave 1

### TASK-704: `pnpm bench`, frame times on the real GPU (devops)
Counts (`shots --assert`) cannot see a hitch: a first run on an M5 read medium p50 10 ms and p95 66.8 ms.
- `scripts/bench.ts`: builds, starts a strict-port preview, opens the installed Chrome (`channel: 'chrome'`, Metal
  ANGLE; the Playwright headless shell has no GPU), runs low / medium / high one after another at 1920×1080, DPR 1,
  vsync and frame limit off. Fails if the renderer string is SwiftShader.
- Three flights: today's `PERF_PATH`, the same at night, and a close one through tiers 2–3 over the horseshoe bay.
  Path data lives in `content/`.
- Per run: p50 / p95 / p99 / max, frames over 16.7, 33 and 50 ms, GPU p50 / p95, JS heap, ready time, and for each
  frame over 33 ms its path time and camera distance, so TASK-705 can find the cause.
- Load guard: read `loadavg` before and after; above 8 the result is marked `unreliable` and `--assert` refuses to
  pass or fail on it. `--runs=N` reports the median and the spread.
- Default run (three qualities, one flight) ends in about a minute; `--full` does all flights.
- Frame-time limits as data next to `BUDGETS` (medium and high: p95 16.7 ms, no frame over 50 ms).
- Accept: JSON + a printed table; unit tests for the statistics, the guard and the argument parsing; the server and
  the browser are gone after success, failure and Ctrl-C.

### TASK-711: Sea floor patches (shader)
- `W1` shows dark patches with sharp corners between the shelf rings (about 500,500 / 720,820 / 1235,600 at
  1920×1080); `W5` shows a straight-edged turquoise reef quad (about 230,850).
- First name the cause of each (distance field union, reef mask, texture resolution or clamp), then fix it there.
- Accept: no straight edge or sharp corner in the open sea on `W1`, `W5`, `W11` for seeds 1001, 42 and 3003; shallow
  ring colours unchanged; programs, calls and memory unchanged; before / after crops.

### TASK-720: Panel v2 shell, "Harita Masası" (engine)
Reference: direction B in `mar-plans/study/phase6.html`.
- Bottom timeline dock: one lane per island, a bar per session, bar length = duration, live bars grow, waiting bars
  amber. Overlapping sessions in one lane stack; a lane that runs out of room says how many are hidden.
- One right-hand inspector replaces the fleet card and the admin window: "Seni bekliyor" strip, session view, and
  Projeler / Hafıza / Bilgi / Raporlar as its wide mode. Everything the two panels do today stays reachable.
- The HUD buttons keep a place that never overlaps the dock. The world stays pannable outside the cards.
- Split by responsibility: layout maths and timeline maths are pure modules with tests; `createAdminWin` (one
  function over 900 lines) is broken up on the way. Numbers and labels in `content/`.
- Deep links (`admin=`, `fleet=`, `fleetCard`) and Esc order keep working; courier cards still open.
- Accept: at 960×540, 1280×720 and 1920×1080 no text or button is cut, waiting work is visible without scrolling;
  keyboard reaches every control with a visible focus ring; `?fleet=mock` shots; the 3D budgets do not change.

## Later waves (short form)

| Task | Work | Depends on |
|---|---|---|
| 705 | Hitch hunt from bench traces, cause table in ms, fixes | 704 |
| 706 | World generation in a Web Worker, hashes unchanged | 705 |
| 707 | GPU cost per pass, two most expensive made cheaper | 704 |
| 708 | Bundle split: admin / edit / fleet / debug on demand | 720 |
| 709 | JS heap down to budget | 705 |
| 712 | Ground pattern scale, slope stretch, contact shading under props | 711 |
| 713 | Coast remnants: breakwater humps, grass teeth, sand wedges | – |
| 714 | Empty slopes on HQ and DevOps; cypress pairs on the Star Stair (D-201 b) | 713 |
| 715 / 716 | Night readability; QA palette, soil and tar edges | 712 |
| 721 | Session view: terminal, chain, prompt box in the inspector | 720 |
| 722 / 723 | "Seni bekliyor" inbox (absorbs 633); cost and time counters (634), KB follow-ups (619) | 721 |
| 724 | Panel QA at three sizes + keyboard | 722, 723 |
| 730 | Terminal bridge, server: reads `~/.claude/projects` read-only, field allowlist, no raw line leaves the server, test with planted account / credential fields | 720 |
| 731 | Terminal sessions and subagents as bots; one resident Research bot (573) | 730 |
| 732 | Reports: daily / weekly per island and fleet, numbers from data, prose on demand | 730 |
| 733 | Scheduled tasks: per island, off by default, daily cap, log of every start | 722 |
| 734 | Agent and skill studio: edit under the island's `.claude/`, HQ approval, `fleet:lint` before write | 722 |
