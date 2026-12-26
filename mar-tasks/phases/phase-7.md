# Phase 7: an agent that knows the brand, a router that hands out the work

Plan `mar-plans/PHASE7.md`, decision D-221. A task gets its full brief here when its wave starts.

**Every brief.** Own worktree, own `--port=418N --tag=tNNN`. Commit often, no attribution lines; never commit the `node_modules`
symlink. Leave no waiter loop, server or browser behind. No `git stash`. Do not touch `budgets.ts`, `package.json`, `DECISIONS.md`
or `task-index.md`. On battery (`pmset -g batt`) only typecheck, lint and targeted tests; builds and frames need AC.
No real brand, client or project name in code, tests, frames, commits or reports: the repo is public. Invented names: "Örnek Kahve",
"Deneme Berber". Never start a real `claude` run (quota); tests use the fake one the bridge tests already have.

## Wave 1

### TASK-737: private data home (engine)
Today registered projects sit in `fleet/projects.json`, which git publishes. Brands, chats and knowledge must never get there.
- `fleet/private/` ignored by git except `.gitkeep`; `FLEET_PRIVATE_DIR` moves it for tests, as `FLEET_RUNS_DIR` does for runs.
- Projects are read from and written to `fleet/private/projects.json`. First start moves an existing `fleet/projects.json` there:
  copy, verify, then use the copy; never lose an entry, never overwrite a newer private file. The tracked file becomes an empty list or goes.
- Brand: `{ id, name, color?, note?, projects: FleetProject['id'][], createdAt }` in `fleet/private/brands.json`. A project belongs to at
  most one brand. A project without one can still be used as today. Create, edit, remove (unregisters only) over the bridge, same
  guards as projects (`origin.ts`, validation, size limits); `snapshot` carries the brands, an older bridge omits them.
- Island sessions must not read or write `fleet/private/` (deny rules, bounds check); the KB view shows nothing of it unless asked by id.
- A test fails when git tracks anything under `fleet/private/` or a project entry anywhere in the repo.
- Panel: the least that is needed, a brand choice in the Projeler tab. No redesign.

### TASK-744: İşler, jobs instead of sessions (general-purpose)
Layout A of `mar-plans/study/phase7.html` ("Session'lar: 3 yön"). The tab Session'lar becomes İşler.
- A job = a `FleetRequest` with all its sessions and gates (terminal: the main thread with its subagents). Pure functions in
  `src/fleet/jobs.ts`, tested: state, steps in order (island, state), duration, cost, project, what it waits for.
- Board: "Seni bekliyor", "Çalışıyor", "Bitti" (errors marked and first). "Seni bekliyor" is decided by `fleet/inbox.ts`, never twice.
  On a narrow panel or a phone the columns become one list with headings.
- Card: title, project, steps as island chips, the question or the result in words, time. A job that waits shows its button.
- Opening a job: every step with its summary, changed files and the suggested next step from the final report (`## Özet`,
  `## Değişen dosyalar`, `## HQ'ya öneri`); each step opens the session view that exists today. The log is never needed to read a result.
- The statistics table leaves this tab; Raporlar has the numbers. Check that nothing is lost, name what moved.
- Search, island, project and period filters stay, in one row; the rest behind "Filtre". "Zamanlanmış" and "Agent · Skill" stay reachable.
- Keyboard, focus, screen reader labels, reduced motion as in today's panel. Text sizes and colours from the existing tokens.
- Shots: `F-jobs`, `F-job`, narrow, phone, empty. Existing deep links (`admin=sessionlar…`) keep working.
