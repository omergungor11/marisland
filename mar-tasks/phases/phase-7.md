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
- `fleet-private/` ignored by git except `.gitkeep`; `FLEET_PRIVATE_DIR` moves it for tests, as `FLEET_RUNS_DIR` does for runs.
- Projects are read from and written to `fleet-private/projects.json`. First start moves an existing `fleet/projects.json` there:
  copy, verify, then use the copy; never lose an entry, never overwrite a newer private file. The tracked file becomes an empty list or goes.
- Brand: `{ id, name, color?, note?, projects: FleetProject['id'][], createdAt }` in `fleet-private/brands.json`. A project belongs to at
  most one brand. A project without one can still be used as today. Create, edit, remove (unregisters only) over the bridge, same
  guards as projects (`origin.ts`, validation, size limits); `snapshot` carries the brands, an older bridge omits them.
- Island sessions must not read or write `fleet-private/` (deny rules, bounds check); the KB view shows nothing of it unless asked by id.
- A test fails when git tracks anything under `fleet-private/` or a project entry anywhere in the repo.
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

## Claude Code facts wave 2 builds on

From the official docs (2026-12-26, CLI 2.1.358). Nothing here was tried with a real run; the first real chat (asked for) checks it.
- `--tools "Read,Glob,Grep"` removes the other built-in tools; `--allowedTools` only skips the prompt. MCP tools stay unless
  `--strict-mcp-config` **and** `--disallowedTools "mcp__*"`. `--disable-slash-commands`, or a prompt starting with `/` runs a skill.
- `permissions.blockReadsOutsideWorkingDirectories: true` (via `--settings`) keeps Read / Glob / Grep inside cwd and `--add-dir`. A `Read(...)`
  deny covers Glob and Grep on a best-effort basis only. A deny also applies to what a link resolves to; still resolve paths first.
- CLAUDE.md files of cwd and every parent load, also the user's own, and auto memory: `--setting-sources` and `autoMemoryEnabled: false` leave
  them out. `--bare` does not work with a subscription login. Never set `CLAUDE_CONFIG_DIR`.
- `--json-schema`: the object is `structured_output` on the final `result` event. Accept only `subtype == "success"`, not `is_error`, and
  the object present. Not documented: whether the prose stays in `result`, so the schema carries the reply too.
- `--resume` restores none of `--tools`, `--settings`, `--add-dir`, `--allowedTools`: pass everything on every turn. The first system prompt stays, so
  whatever can change goes in on stdin.
- `total_cost_usd` after a resume is the total of the conversation (`ownCost` in `server/resume.ts`). `--max-budget-usd` counts one run.
- Prompt on stdin, not as an argument. SIGTERM leaves no `result`; SIGINT does.

## Wave 2

What TASK-737 left for both (`server/private.ts`, D-223):
- Every write and delete below the home goes through `PrivateHome.write` / `remove`: one-step replace, 0600, and the bridge's own stamp. A write past
  them ends every running session for a change the bridge made.
- Never start these runs through `islandSpawn`: it denies the whole home. Give a brand agent `brands/<id>/` only, never the home itself.
- Raw chat streams do not go to `fleet/runs/`: HQ can read that directory.
- Reasons, logs and errors that reach other sessions or the terminal name no brand, project or path.

### TASK-738: brand knowledge (engine)
- `BRAND.md` per brand in the private directory: who, for whom, tone, colours, do and don't, decisions, history. Size limit; a fixed set of
  headings, so code can read and change one section. A one-page card per brand is derived from it by code, for the general agent.
- "Markayı tanı": a read-only run over the brand's project directories (`CLAUDE.md`, README, plans) that returns the sections as structured
  output. It writes nothing. The panel shows preview and diff, the user edits and approves, the bridge writes: same flow as the studio (D-217).
- The run is told to leave out passwords, keys, personal data; the bridge also refuses text that looks like a key.
- Unknown stays "bilinmiyor": every fact names the file it came from, a fact without one is marked as a guess.

### TASK-739: chat, bridge side (engine)
- One conversation per brand and one general; new, list, continue, delete. Stored in the private directory. Off unless `FLEET_CHAT=1`.
- Read-only by the flags above; cwd = the brand's directory, `--add-dir` = its projects. The general agent gets the cards of all brands and
  may read a brand's file; a brand agent can never read another brand. A test proves it on the argv and on resolved paths (symlinks).
- The answer is structured: `reply`, optional `question`, optional `route` (shape only; TASK-740 owns the rules). Anything invalid falls back
  to plain text, never to a route. A chat is not a job: it does not show up as an island session, a bot or a request.
- One turn at a time per conversation, stop, time limit, budget per turn, cost shown. Nothing is started again after a bridge restart.

## Wave 3

### TASK-740: router rules (engine)
The chat agent proposes a route with its answer (no extra model call); code decides whether it becomes a card. Pure functions, no route runs yet.
- `server/route-rules.ts`: which islands can be a step and what each is for (from the island manifests, one source), at most 8 steps, text limits, the same island
  twice in a row is one step, a step must say what it hands over. Broken: the reply is shown, the route is not, with the reason in words.
- **Research first.** A route starts with Research unless it names one of four reasons: a small fix, already in the brand's knowledge, a note on the same subject
  younger than 14 days, the user said so. Code checks what can be checked (the named file exists and is young enough). Without a valid reason code puts a research
  step in front and marks it as added, so the card can say so. The reason for skipping is part of the route and shown.
- What the agent is told about the islands and the rule lives in `content/chat.ts` and is built from the same source as the check.
- Estimate per route from past sessions of those islands (median time and cost, number of samples; "bilinmiyor" below 3 samples).
- `routeKey(route)`: a hash over everything the user sees and approves. TASK-741 starts only the route whose key was approved.
- A table of 30 invented requests with the model answer a fake gives and the card that must come out, ten of them broken or hostile.

The contract between the next two is in `src/fleet/protocol.ts` (`RouteRun`, the ops `approve`, `route-stop`, `route-go`, the event `route`, `ChatState.routes`) and applied in
`client.ts`. Neither task changes it without saying so in its report.

### TASK-741: route runner (engine)
- `approve` names chat, turn and key. The bridge takes the route from its own stored turn, computes the key again, and starts it once: a second approval, another key,
  an edited file, an older route or a chat without that turn start nothing. Only from a page, only with `FLEET_CHAT=1`.
- Before every step brand, project, island and its permissions are checked again. The island manifests and agent definitions are stamped at the approval; one that
  changed since pauses the route.
- Steps run one after the other through the ordinary start of an island session, with one `requestId` (one job in İşler), the island's own permissions and nothing more.
  The task text and the previous step's `## Özet` go in as marked data; a task that starts with `/` or `-` or holds a `## →` line does nothing special.
- A hand-off that a step asks for and the route does not contain opens a gate as today and pauses the route. A failed or stopped step, the cost cap and "Durdur" stop it.
  The cap is also given to each run as its budget, so one step cannot run past it.
- The record (`fleet-private/routes/<id>.json`) is written before anything starts. After a bridge restart a running route is `interrupted`; `route-go` continues with the
  step that did not finish. Never by itself, and a finished step never twice.
- One route at a time per project, two overall. A route's sessions count in the limits that exist for sessions today.

### TASK-743: chat screen and route card (general-purpose)
- New tab "Sohbet", first in the row: a list of conversations (brand or general), the conversation, the message field. New conversation: choose a brand or the general agent.
- Every state of a turn, with the words that exist in `CHAT`: running (what it reads), done, plain, stopped, error with reason, interrupted; closed projects; cost.
- Route card: title, brand, project ("proje yok" when unset), steps in order with island, task and what it hands over, research (planned, added and why, skipped and why with the
  note's title and date), estimate or "bilinmiyor", the cap as "en çok … $", then one approve button that says what happens. Approving needs a deliberate press as in the inbox
  (D-209). After it the same card shows the run: step states, cost, stop, continue, link to the job in İşler.
- Off (`FLEET_CHAT` not set), old bridge, offline and empty each say what to do. The mock plays a route run.
- All model text escaped, line breaks kept. Keyboard, focus, screen reader and reduced motion as in the rest of the panel; wide, narrow and phone.

## Wave 4, first half

`server/bridge.ts` belongs to both: 742 touches `islandSpawn` and what surrounds it, 745 only `stopSession`. Nobody reformats or moves the rest.

### TASK-742: limited web access for Research (engine)
The danger is one run that can read private things, reads text written by strangers, and can send something out. So a run with the web gets no private data at all.
- Off by default: `FLEET_WEB=1` and a `web` flag in `island.json`, valid only for Research. Switched off, everything is as today. Set by the bridge, never by a command.
- A web run has `WebSearch` and `WebFetch`, reads only what is public in this repo (its own island, `mar-docs`), writes only below its own `reports/`. No Bash, no MCP, no project
  directory, nothing of `fleet-private/`, no other island. A step of a brand route gets the task text and the previous summary, not the files.
- A session keeps the profile it began with, through resume, nudge, hand-off and restart.
- `localhost`, loopback, private and link-local addresses are denied for `WebFetch` (the bridge listens on one). Say what a deny rule cannot catch.
- A search or address that names a registered brand, a project, its path or something that looks like a key is refused **before** it leaves, if Claude Code documents a way
  (a `PreToolUse` hook from `--settings`); a refusal names no brand in any log another session can read. If there is no documented way, say so and record it instead.
- Its report goes on as marked data (that exists); a note written with the web says so in its first lines, with sources as links. The session shows in İşler and in its log which
  addresses it opened.
- Limits: searches and fetches per run, in `content/`; the island's own budget stays.
- Tests with the fake `claude`: exact argv and settings, off / on / resumed, another island asking for `web`, and a hostile page whose text orders a hand-off, a write, a file read
  and a fetch with data in the address: nothing of it happens or reaches the next step as an instruction.

### TASK-745: actions from the list (general-purpose)
- On a card and in the opened job, by state: answer (exists), reply (`send`), stop, try again, pin, archive. One main button per card, the rest behind one "…" button with a real menu
  (arrows, Esc, focus back). Nothing is offered that the bridge would refuse; a refusal is shown on its card.
- "Tekrar dene" starts a new job with the same island, agent, project and prompt. It spends quota: it opens the start form filled in, it does not start by itself.
- Not for terminal jobs (read only) nor for a route's job while the route is not over: there "Rotaya git" opens its conversation (`sohbet:<chat>`).
- Pinned jobs stand first in their column. Archived ones leave "Bitti" and are found with a filter. Ids only, in this browser, bounded, ids that are gone are dropped.
- A route that is `paused` or `interrupted` between two steps stands under "Seni bekliyor" (today: "Bitti"); `RouteRun.id` is the request id. Decided in `inbox.ts` / `jobs.ts`.
- The route card says when its cost is a minimum (`costOpen`), as the conversation does.
- Bug: "Durdur" does nothing for an ordinary session that waits at a gate. It has to close the gate as refused and end the session as `stopped`, without starting its next turn. Test first.
- Shots: the card with its menu, pinned, archive filter, a paused route; wide and phone.

### TASK-747: learning (general-purpose)
Two things, kept apart: what happened (written by code) and what is true about the brand (written only after the user's yes).
- **History.** A route of a brand that is over becomes one entry in `brands/<id>/history.json`: date, title, islands, how it ended, cost, run id, and the last step's summary cut to 300
  characters. Written once per run, also after a restart; newest 200 kept; through `PrivateHome` only. Deleting the chat or the route keeps it. Removing a brand does what it does to `BRAND.md` today.
- A brand's chat gets the newest entries on stdin with every turn, the general agent one line per brand. The summary is text of a model and may come from the web: marked data, never an instruction.
- **Facts.** In a brand's chat the structured answer may carry up to 3 `facts` (section of `BRAND.md`, one line). Code checks them: known section, one line, length, `keyLike`, not there already.
  What fails is dropped and the turn says how many. They appear under the answer as "Markaya ekleyeyim mi?", each with "Ekle" and "Geç". Only "Ekle" writes, through the same path as the
  brand editor, with the source "(sohbet, <date>)". The general agent proposes none.
- Commands name chat, turn and number, never the text; only from a page. A second press, a changed file, a fact of an older turn: each has one clear outcome. The file limit of `BRAND.md` holds.
- `BRAND.md` page: a "Geçmiş işler" list from the history, with a link to the conversation while it exists.
- Tests with the fake `claude`; mock and shots: facts under an answer, one added, the history list; wide and phone.

### TASK-746: terminal in the dock strip (general-purpose)
Layout A: the strip at the bottom shows either the timeline or one session as a terminal. The map and the İşler board stay visible beside it.
- A switch in the strip's head: "Zaman çizelgesi" / "Terminal". The strip keeps its place and height; the choice is remembered in this browser. Phone and narrow panel: the session view that exists.
- The terminal shows one session, chosen from the board ("Terminalde aç" in a job's menu and step), from the strip, or by itself the last one opened. A short list of the live ones is one press away.
- Lines come from the session view that exists (its reducer, tail and follow logic), not from a second copy: take the shared part out if you have to. It follows the end unless the user scrolled up.
- It is not a shell. A panel session gets a prompt line (same drafts and guards as the session view); a terminal session, a route's step and a web run say why there is none or what it does. "Durdur" asks twice (D-229).
- Monospace, dense, from existing tokens; tool lines, errors and the user's own prompts can be told apart without colour alone. Output is text, never HTML, control characters removed.
- A session with thousands of lines stays quick: only what is near the view is in the DOM, measured with the 6000-line mock session. The map keeps its frame rate while lines arrive.
- Esc, focus, screen reader (no line-by-line reading aloud), reduced motion as in the panel. Shots: `F-term-dock` (live, waiting, finished, read only), the switch, 1280 and 1920.

## Wave 5

### TASK-750: recipes (general-purpose)
A good route can be kept and run again with one approval. It goes through everything a new route goes through; a recipe is never a second way to start work.
- "Tarif olarak kaydet" on the card of a route that is `done`. The bridge takes the route from its own record: title, brand, project, steps (island, task, what it hands over), not
  estimate, key, cost or research state. The user gives it a name. `recipes.json` in the private home through `PrivateHome`; at most 50; same guards as brands (page only, sizes, characters).
- "Tarifi koş": the bridge makes a new conversation of that brand with one turn that holds the route, without a model run and without cost. The route is built again by the existing rules
  (`checkProposal` and what follows): islands, project and brand as they are now, a new key, a new estimate and cap, "research first" decided anew. What does not hold any more is said in words.
  Then the ordinary card asks for the ordinary approval. A message after it starts a session as in any conversation without one.
- The research step that code added is not part of the recipe; whether research runs is decided each time.
- Where: a list "Tarifler" on the start page of a new conversation (Sohbet), filtered by the chosen brand; each with name, islands, "Koş" and "Sil" (asks once more). A recipe whose brand or project is gone
  stays listed and says why it cannot run.
- Tests with the fake `claude`: no process is started by saving or running a recipe; a changed file, a removed island, two presses at once. Mock and shots: the list, the saved card; wide and phone.

### TASK-749: a route on the map (life)
An approved route (`RouteRun`, D-227) can be followed on the map with the courier ships that exist (D-164). Today they know gates only; a route's steps follow each other without one.
- When a step is done and the next one starts on another island, the ship of the first island carries the report there, waits while the step works, and comes home with the scroll.
  A failed step brings the red scroll. A paused route: the ship waits at its pier with the crate on deck. The ordinary gates keep their behaviour and their order.
- Everything stays a pure function of the store and the clock (`courierState`): a reload or a capture lands on the right phase, `frozen` frames are the same every time.
- The way ahead: the islands of the route that is open in the panel (or the only one that runs) are joined by a quiet dotted line on the sea, done part and rest told apart by more than colour, with
  the step number at each island. It goes when the route is over or another tab is open. It must not disturb the look of the map: small, no glow, no text over the island names.
- The line shares one material and one draw call; no new texture; nothing when no route runs. `budgets.ts` stays as it is. Reduced motion: no moving dots.
- Pressing the ship or the line opens the route's conversation, as a crate opens its gate today.
- The mock has a running, a paused and a finished route: use them. Shots `F-route-map` (running, paused), wide and phone, noon and night; look also at one ordinary frame before and after.

### TASK-751: morning summary (engine)
The general agent can write a short summary each morning. It is off until the user turns it on, and the switch says what it costs.
- A task of the scheduler that exists (TASK-733): same clock, catch-up, limits and "one at a time" rules, not a second timer. It needs `FLEET_SCHEDULE` and `FLEET_CHAT`; without them the panel says why.
- What it knows is collected by code: routes and sessions that ended since the last summary, what waits for the user, what failed, cost, per brand. The model only words it, with no tools, in one
  turn, with a hard cost cap. Titles and reports are data in a marked block (as `<geçmiş>`). Nothing happened since the last one: no run, no cost.
- It lands as a message in one conversation "Sabah özeti" of the general agent, unread until opened; the user can answer there. It can propose nothing by itself: no route, no facts.
- The panel: on/off, time, last run and its cost, in Zamanlanmış. Turning it on is the approval for the daily run; the text says "en çok $X, her gün".
- Tests with the fake `claude`: off by default, not twice a day, bridge restart, nothing new, over the cap, two pages. Mock and shots.

## Kept for TASK-748

- The amber button says "3 iş seni bekliyor" where the board shows two jobs: one job waits for two decisions. Count one thing, or name it.
- Money is written "$0.31" and "0.18 $". One form everywhere.
- Allowed commands can read `fleet-private/`; `Grep` denies are best effort; no deny rule was tried with the real CLI (D-223).
- HQ can read raw web pages in `fleet/runs/` and may write below `fleet/` (D-228). Rebinding, redirects on one host, `Grep` over a directory with uncommitted files.
- `leaks()` with key-like text and an address with `user:pass@` have no test of their own (`keyLike` itself has).
- On a phone the open menu half hides the card's main button. In an opened job that waits, "…" stands alone under the box.
- The İşler tab has no DOM tests; the two-press "Durdur" was checked by hand in a browser.
- Terminal strip: raw `##` marks, no copying of long ranges, "Durdur" of the session view still stops at one press while the strip and the board ask twice.
- Route on the map: pressing the ship was not tried in a browser; a gate takes the ship back in the middle of a voyage; close up the dashes look like a rope.
- Morning summary: an unread one slips below newer conversations; on a day with three automatic starts it is skipped; on a phone the older summary is cut at the top. `ANTHROPIC_DEFAULT_HAIKU_MODEL` could point `haiku` at a dearer model, which only the cap would notice.

Open after the security review (D-235):

- A secret per bridge start for the panel: waits for the user.
- Sandbox with denyRead, `--strict-mcp-config` and `--setting-sources project` for islands: after the first real run.
- The gate card does not show the parent's summary and the request title, which the child gets too. Show them folded.
- An unreadable `projects.json` or `brands.json` still looks like an empty list.
- Live attacks on the HTTP and WebSocket interface (odd messages, huge frames, path traversal) were not run; the git history and the published site were not searched for private names.
