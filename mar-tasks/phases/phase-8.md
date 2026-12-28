# Phase 8: an interface that is clear at first sight

Plan `mar-plans/PHASE8.md` (Turkish: read it whole, the glossary and "Nasıl görünür" are binding), picture `mar-plans/study/phase8.jpg`, decision D-243.
A task gets its full brief here when its wave starts.

**Every brief.** Own worktree; first `git merge main`; symlink `node_modules` from the main checkout, never commit it. Own `--port=418N --tag=tNNN`, never 4173, 4198 or 5174.
Commit often, stage by name, no attribution lines, no `git stash`, no push. Leave no waiter loop, server or browser behind. Do not touch `budgets.ts`, `package.json`, `DECISIONS.md`,
`task-index.md`. No real brand, client or project name anywhere: "Örnek Kahve", "Deneme Berber". Never start a real `claude` run (quota). The user may be presenting on this Mac:
no `pnpm bench`, no `wow` set, one browser at a time, tests with `--maxWorkers=2`. Slow commands: split them, each under a few minutes with a hard time limit.
Turkish copy: plain, correct characters, no jargon. Copy and sizes live in `src/content/`. New text is at least 13 px, new targets at least 32 px.
Look at your own frames at 1512×860 before you say it is done, and report what is not good yet.

## Wave 1

### TASK-755: one count, one glossary (general-purpose)
Today the panel answers "how many jobs run" with 20, 15 and 18 at the same time.
- `src/fleet/counts.ts`, pure and tested: waiting, running, finished today, counted in **jobs** (`fleet/jobs.ts`, `waitingJobs` in `fleet/inbox.ts`); a job is in exactly one group, waiting wins
  over running. Failed and stopped jobs are in finished, with their own sub-count. Say in the file what a terminal session whose turn ended counts as.
- Dock, İşler, Raporlar, the project cards and the list use it. A number that counts something else (sessions, steps) says so in words, or goes. A test takes the mock store and
  checks that every place shows the same three numbers.
- The waiting list shows as many entries as the number says: several questions of one job are one entry with its questions under it. Approval stays per question, bound to its content.
- The glossary of the plan in every Turkish string the user can see, screen reader labels included. Search the strings, do not guess; list what you left and why. Technical words may stay
  only in the terminal view and in detail folds. Ids, URL parameters, protocol fields and file names do not change.
- "Hata: exit 1" becomes "Yarıda kaldı" with the known reason in words; the raw text stays reachable.
- **Not yours (TASK-756):** `hud.ts`, `desk.ts`, `desk-layout.ts`, `board.ts`, `inspector.ts`, `styles.ts`, `desk-styles.ts`, `content/desk.ts` layout numbers. In `content/desk.ts` change only `copy`.

### TASK-756: the new frame (engine)
Only the frame: today's screens work inside it unchanged; TASK-757 to 760 rebuild them one by one.
- **Closed:** whole map, no timeline dock. Bottom centre: a card with three count buttons (waiting, running, finished) and a text box "Ne yapılmasını istiyorsun?" with "İş ver". For now the box
  opens Sohbet with a new general conversation and the text in its field, nothing is sent: TASK-758 connects it. The counts open the inbox and İşler. Take the numbers through one function argument;
  use `waitingJobs` and `fleet/jobs.ts` until TASK-755 is merged.
- **Open:** a card on the right at full height, named menu on its left: Bugün, İşler, Sohbet, Dosyalar, and Ayarlar at the bottom. The card opens on Bugün, which for now is the inbox and, under it, today's
  board. İşler: board, plus a "Zaman çizelgesi" button that shows today's dock in the card or below it. Dosyalar: Projeler, Hafıza, Bilgi, Raporlar as a second row. Ayarlar: Zamanlanmış, Agent · Skill.
  The word "Admin" and the "Filo" switch go. The waiting count stands in the menu only, not again in a header strip.
- The narrow card (island list, one job, inbox) stays for clicks on the map, with the same header and a way to the full panel. Terminal: "Terminalde aç" still opens the strip at the bottom.
- **HUD:** one button "Harita araçları" with a labelled list (hava, yeni dünya, tur, düzenle, fotoğraf, ses, görüntü ayarları), Turkish, keyboard shortcuts unchanged. Time dial and compass stay.
  Turkish also for photo mode, the edit panel and the settings sheet, labels and tips. The public page without a fleet has the HUD and no command box.
- Every old link (`panel=admin&admin=…`, all shots) opens its place in the new frame; a table in the report says which. Phone: the menu is a row at the bottom or top of the sheet.
- Keyboard: one Tab stop for the menu with arrows, Esc steps back then closes, focus returns. Reduced motion. No per-frame layout reads, no allocation in the loop; D-242 holds
  (30 fps while the wide card is open, `panelOpen` event).
- Camera insets, island labels and the courier card keep clear of the new boxes. `deskLayout` stays pure and tested, at 1512×860, 1280×720, 1920×1080 and phone sizes.
- Shots: update the sets that show the panel; `F-closed` and `F-open` new.
- **Not yours (TASK-755):** counting, wording of the screens inside, `src/fleet/*`, `inbox.ts`, `board-*.ts` beyond what the frame needs. Say in the report which of these you had to touch.

## Wave 2

Approved clickable draft (read-only, tabs A and B): `/private/tmp/claude-501/s/261867107412/scratchpad/ux/arayuz/index.html`. Our screens follow its order and its amount of text, with our real data.
Two agents at once. Shared files: `board.ts` (757: `render`, `todayEl`, `back`; 758: `compose`, a new "Yeni iş ver" view), `desk-styles.ts` (each adds one own block at the end; better: an own
`*-styles.ts`). Everything else has one owner below. Counts come from `src/fleet/counts.ts` only.

### TASK-757: Bugün (general-purpose, port 4186, tag t757)
The first page answers "what do I have to do now". Today it is the inbox with the whole old board under it: filters, project menus, crowded cards.
- **Order.** The page title is the sentence "3 iş seni bekliyor" (or "Seni bekleyen iş yok"), "Yeni iş ver" beside it. Then the waiting jobs. Then two columns: "Sürüyor · 15" and "Bugün bitti · 15",
  at most 5 rows each, and "Hepsini gör" that opens İşler. No filter row, no project menu, no search here: they stay in İşler.
- **Waiting job.** One card per job: island, how long it waits, job title once, the question in words, the answer buttons under it. With several questions the job title is not repeated in each
  (today it stands twice). Cost, turns and agent name go into a "Ayrıntı" fold. The first job is open, the others are one-line rows that open on a click. A held plan and a terminal question
  look the same way, with the one action they have.
- **Row.** Running: island, title, what it does now in words, how long. Finished: title, one-line result, when; "Yarıda kaldı" ones first with their reason and "Tekrar dene". One click opens the job page.
  "Durdur" is on the job page, not on every row.
- **"2 açık terminalde sıra sende"** stays one quiet line under the waiting jobs.
- **Empty.** Nothing waits, nothing runs, first day: each says in one sentence what to do next, with the button for it. Bridge gone: says so instead of zeros.
- **Safety is not redesigned.** One question per click, `fleet/approve.ts` guard, nodes kept per item, focus never on "İzin ver", one inbox element in the page (it moves between the narrow card and
  Bugün). The existing inbox tests stay green; a changed test is named in the report with its reason.
- The job page opened from Bugün has "‹ Bugün" as its way back (today "‹ İşler"). Esc does the same.
- The narrow card on the map shows the same waiting cards: the two places read alike.
- **Yours:** `inbox.ts`, `board-jobs.ts` (only what Bugün needs), a new `src/ui/today.ts` with its pure model in `src/fleet/today.ts` + test, their styles, `content/inbox.ts`.
  **Not yours:** `command.ts`, `desk.ts`, `desk-layout.ts`, `board-chat.ts`, `route-card.ts`, `content/{frame,chat}.ts`; the İşler page itself (TASK-759).
- Shots: `F-open` and the inbox frames updated, new `F-today-empty`. Measure and report: clicks from the closed panel to an answered question (goal 2) and to a read result (goal 2).

### TASK-758: give a job from the map (engine, port 4187, tag t758)
Today "İş ver" carries the text into Sohbet, whose start page is full of recipes, and nothing has started. Goal: write, "İş ver", "Başlat", without leaving the map.
- **Steps of the command card**, one at a time in the same place: *write* → *thinking* ("Planı hazırlıyor…", what it reads now, "Vazgeç" = `stop`) → *plan* → *started*. A pure state model in
  `src/fleet/give.ts` with tests over the chat state of the store; the card only draws it.
- **Send.** "İş ver" starts a general conversation (`chat` / `new`) with that text. The box says before the press that it uses quota. A refusal or a lost connection gives the text back into the box.
- **Plan.** "Şöyle yapayım mı?", the title, one sentence or a short list of who does what in which order, the most it may cost, "Başlat", "Değiştir", "Vazgeç"; the whole card with facts and research
  behind "Planın tamamı" (Sohbet). "Başlat" is the existing approval: reuse `route-card.ts` (a short form of it) with its guard and the `key` of exactly what was drawn; do not write a second
  approval path. "Değiştir" gives the field back for a message to the same conversation, "Vazgeç" leaves the plan unapproved and clears the card.
- **Other answers.** A question from the agent: shown with its choices, or a field when it has none. An answer without a plan: its first lines and "Sohbette oku". A refused plan (`routeRefused`): why, in words,
  and the field. An error, time or budget end: why and "Tekrar dene" with the text kept.
- **Started.** "İş başladı: <title>" with "İşi gör"; after a few seconds, or on the next text, the box is empty again. The running count goes up by itself.
- Chat switched off, bridge gone, read-only: the box says in one plain sentence what is missing, before anything is typed. "İşi bir adaya kendin ver" is the way out when only chat is off.
- A reload keeps the step on screen (the conversation id is remembered in this tab; look how `desk.ts` keeps its mark). One conversation at a time in the card; opening the panel meanwhile loses nothing.
- **"Yeni iş ver"** in the open panel shows the same steps as a page: the box, and under it "Hazır işler" (the recipes, moved from the start page of Sohbet) as rows with "Kullan". The start page of Sohbet
  is then the conversations and a field. No recipe function gets lost: removing one, one that cannot run now, the prefilled form.
- The map shows the proposed plan's route as it does for Sohbet today (`mapFocus`), and the card's new height is part of `deskLayout`: insets, labels and the courier card keep clear; the camera follows only
  when the card's size class changes, not on every line of text. Phone: the same steps, the card may take the lower half.
- Keyboard: Enter sends, Shift+Enter new line; when the plan arrives the focus goes to its title only if it was still in the card, never to "Başlat"; one polite announcement per step. Reduced motion.
- **Yours:** `command.ts`, `desk.ts`, `desk-layout.ts`, `fleet-ui.ts`, `board-chat.ts`, `route-card.ts`, `content/{frame,chat}.ts`, `chat-mock.ts` (each kind of answer reachable in the mock by an invented
  text, deterministic). **Not yours:** `inbox.ts`, `board-jobs.ts`, `src/ui/today.ts`, `server/*`: if the bridge lacks something, report it, do not add it.
- Shots: new `F-give-think`, `F-give-plan`, `F-give-started`, one phone frame. Measure and report: presses from the closed panel to a started job (goal: "İş ver" and "Başlat").

## Wave 3

TASK-760 starts early, beside TASK-758 (it depends on 756 only). TASK-759 starts when 758 is merged.

### TASK-760: Dosyalar and Ayarlar (general-purpose, port 4188, tag t760)
Today Dosyalar is four tabs plus two views of one of them. Nobody can tell Hafıza from Bilgi, the lists show file paths and bytes, and half of the page says "Soldan bir dosya seç". Draft: view "B" / `files`.
- **Dosyalar is one page:** one search, one row of kind filters with counts (Hepsi, Projeler, Markalar, Notlar, Bilgiler, Raporlar), one list. Default Hepsi, newest first; "Bugünün raporu" stands first.
  One sentence under the title says what is here. The owner (island) is a second, quieter filter, not a column of its own.
- **Row:** kind in words, title, whose it is, when it changed. No path, no byte count, no English tag (`feedback`, `reference`): those are in the opened file under "Teknik ayrıntılar".
  A title that is only a file name (`haftalik-rapor-akisi`) reads as words. Search finds titles and content, says how many, marks the words, and says what to do when nothing is found.
- **Opened:** a row opens in the place of the list, at full width, with "‹ Dosyalar" (Esc too; focus and scroll of the list come back). Everything a file, a project, a brand and the computed report can do today
  stays: list it in the report with its old and new place.
- **Project:** what it is, what runs in it now, its brand, "Bu projede iş ver" first; path and "Kaldır" under the details. "Proje ekle" is a button of the page. **Report:** Gün / Hafta, the three counts of
  `counts.ts` first, then what finished and what broke off; cost, turns and steps in the details; copy and download stay.
- **Ayarlar:** three named views: "Zamanlanmış işler", "Agent'lar ve skill'ler", "Görüntü ve ses" (the HUD's settings, the same state and code, not a copy; the sheet of "Harita araçları" stays).
  A scheduled job is one row: what, when in words, on or off, how the last one went; the rest opens on a click. A job the bridge switched off says why and what to do, on top; the dot in the menu goes
  away when it was dealt with. Agents and skills: first a sentence what each is, the island picker, then the list; templates only when adding one.
- **Safety is not redesigned:** deleting, "Şimdi çalıştır", studio writes and brand facts keep their confirmations, guards and exact commands.
- Empty, bridge gone, nothing found, a broken file: each says in one sentence what it is and what to do.
- Old links (`admin=projeler…`, `hafiza:…`, `bilgi:…`, `raporlar:…`, `sessionlar:@zamanli…`, `@studyo…`) open the same thing in its new place; a table in the report.
- **Yours:** `board-kb.ts`, `board-projects.ts`, `board-brand.ts`, `board-report.ts`, `board-schedule.ts`, `board-studio.ts` and their styles and content, a new `src/ui/files.ts` with a pure model in
  `src/fleet/files.ts` + test, in `board.ts` only what names Dosyalar and Ayarlar (`FILES`, `subs`, `bar`, search, `show`), in `hud.ts` only what the shared settings need.
  **Not yours:** `command.ts`, `desk.ts`, `desk-layout.ts`, `fleet-ui.ts`, `board-chat.ts`, `route-card.ts`, `content/chat.ts` (TASK-758, running now); `today.ts`, `inbox.ts`, `board-jobs.ts`.
- New text at least 13 px, targets at least 32 px: measured with a script on every view you touch. Shots: one frame per view, one phone frame of the list.
- Measure and report: clicks from the closed panel to an opened report and to an opened note.

### TASK-759: İşler and the job page (general-purpose, port 4189, tag t759)
A job is opened from Bugün, from "İşi gör" and from İşler, and lands on a page of 11 px chips: state, "zamanlı", "$0.81 · 9 tur", "engine", "exit 1", "Özet kaydı yok". Draft: view "B" / functions `det` and `jobs`.
- **Job page, in this order:** way back; title; one line with island, state in words and how long; then what matters for its state. *Waiting:* the question with its answer, the same card as in Bugün (one
  inbox, one guard: open it there, never a second approval). *Running:* what it does now, and which step of how many. *Finished:* the result in words, the files it made, each with "Aç". *Broke off:* why in
  words, "Tekrar dene". *Several steps:* a short numbered list of who did what, the numbers and colours of the plan card.
- One main action per state ("Durdur", "Devamını iste", "Tekrar dene", "Cevapla"), the others behind "Diğer". Every action of today stays, with its confirmation: list old and new place.
- **"Teknik ayrıntılar"**, closed: agent (never the bare word "default": "Genel agent"), model, turns, cost, tools, raw reason, command log, ids, "Terminalde aç". Nothing is lost.
- **İşler:** three groups under each other as in the draft: "Seni bekliyor", "Sürüyor", "Bitti" (today first, older ones under "Daha eski"), rows like Bugün's (`today-styles.ts`: reuse, do not copy). The
  search and one "Süz" button; islands, project, time, failed only, archive and sort are inside it, and what is active is said in words with "Temizle". Pin and archive stay.
- **"Zaman çizelgesi"** is the other view of the same page: readable names, "şimdi" on the right edge, a job opens on a click. Its island rows and ranges stay.
- Empty, bridge gone, nothing matches the filter: one sentence and what to do.
- **Yours:** `board-jobs.ts`, `job-controls.ts`, `session-styles.ts`, `session-log.ts`, `timeline-dock.ts`, `src/fleet/{jobs,job-actions}.ts`, `content/session-view.ts`; in `today.ts` and `board.ts` only what the
  shared row and the way back need. `board-jobs.ts` has 1,100 lines: split the job page into its own file first, as a commit without a change in behaviour.
  **Not yours:** TASK-760's files (`files.ts`, `board-kb/projects/brand/report/schedule/studio`), running now; `give.ts`, `route-card.ts`, `inbox.ts` beyond an export.
- New text at least 13 px, targets at least 32 px, measured with a script. Shots: the job page in its four states, İşler, the filter open, the timeline, two phone frames.
- Measure and report: clicks from the closed panel to a read result and to an opened result file.

### TASK-763: a job from the terminal can be answered and continued in the panel (general-purpose, port 4190, tag t763)
The user opened a waiting job that was started in the terminal: the card says "Soru sordu", not which question, and there is no field and no button. Goal: whoever opens a waiting job reads what is asked and
can go on from there.
- **What is asked:** the question and its options (`AskUserQuestion`), or that a plan waits (`ExitPlanMode`) with the plan's text, or, when the turn just ended, the last thing it wrote. This changes D-207
  for exactly these named fields: read by `transcript.ts` only, scrubbed and capped like titles, sent only as the answer to a request for one opened job, never in the snapshot, a file or a log.
- **"Buradan devam et":** options as buttons that fill the answer, a text field, one main button. The bridge continues a **copy** (`--resume <id> --fork-session`) as a panel session with its own id in the
  project's directory; the terminal's own conversation is never written to. Said before the press, in plain words: a copy goes on here, the window in the terminal stays as it is and must not be answered,
  too; it costs quota. Afterwards the page shows the new job, which names where it came from.
- **When not:** the job is working right now (two would write the same files), its directory is no project of the panel, it is a subagent, the limits are reached, the bridge is off. The server decides, the
  page says why in one sentence and what to do. Second way, always there: "Terminal komutunu kopyala" (`claude --resume <id>`).
- **Safety:** same key, origin check, concurrency and cost limits, permission mode and tool limits as any job of the panel; nothing the terminal session was allowed carries over. id and directory come from
  the bridge's own scan, never from the client. One press starts one copy, a double click too. Nothing under `~/.claude` is written by our code.
- **Everywhere it waits:** the narrow card on the map, the job page, Bugün and the terminal strip lead to the same form (one component). "salt okunur" and "panel yalnız izler" go; with sample data the form
  works and says that it is a sample.
- Tests with the fake CLI of the bridge tests: the exact argv, refusals, double press, scrubbing, no text in the snapshot. No real `claude` run: how the CLI treats an open question in a copy is one of the
  things the user's first real try has to show; say in the report what was not proven.

### TASK-761: phone, empty states, last small texts (general-purpose, port 4186, tag t761)
The new pages came from five tasks; this one makes them one product. No new feature.
- **Held by a test:** no text under 13 px and no target under 32 px on every page of the panel, the command card, the narrow card, the timeline and the terminal strip, at 1512x860, 960x540, 390x844 and
  360x740; nothing overlaps, nothing is wider than the screen. One Playwright script (`scripts/`, `pnpm ui:check`) that ends in about a minute, with a list of exceptions that gives a reason each. Not in CI.
- **Words:** no `bridge`, `pnpm bridge`, `FLEET_CHAT=1`, `session`, `fork`, `default`, `error_*`, `exit 1` in a sentence for the user outside "Teknik ayrıntılar". One name for the program ("Panelin
  bilgisayarındaki program"), one sentence for "not connected" and one for "chat is off", each with what to do; the command itself stands behind "Nasıl açılır?". Loading captions in Turkish. The button
  "terminaldeki işin devamı" says what it does ("Terminaldeki işi aç").
- **One way to a job:** rows of a project's page and of the report open the job page, not the session view; back returns to where one came from.
- **Phone:** the three Ayarlar names fit one line; Dosyalar's search and filters take less of the first screen; the plan card shows its steps in full and "Planın tamamı" does not stand alone in a row; the
  timeline's titles can be read; "Buradan devam et" is on screen without scrolling where it can be.
- **Counts:** archived jobs are not counted in "Bugün bitti" while they have no row (or have one).
- **Leftovers:** `FRAME.filesLabel` and other copy nobody uses.
- Safety does not change: approvals, stop, removal, "Buradan devam et" keep their guards and exact commands.

### TASK-764: several plans at once in one project, each in its own copy (general-purpose, port 4187, tag t764)
Today `route-runner.ts` refuses a second plan in a project, because both would write the same files. The user pressed "Onayla", got a red error, and wants to run more than one job at a time.
1. **A copy per plan.** A plan with a project that is a git repository runs in its own `git worktree` on a branch of its own, from the project's current commit. The copies live outside the project's tree and
   outside `fleet-private`, in a directory of the bridge, so nobody's `git status`, watcher or test run sees them. `node_modules` is linked from the project if it is there and ignored by git. All steps and
   hand-offs of that plan work in its copy (cwd or added directory, prompt, write bounds, policy check); nothing of it writes to the project's directory. For this repository itself as a project: the copy's
   own `fleet/` must not become the island's instructions or rights, those stay the bridge's.
2. **When.** Every new plan with a git project gets a copy, also the first one, so that it never depends on order. A project without git keeps today's rule: one plan at a time, the sentence then says why and
   what to do. Uncommitted changes of the project are not in the copy: say so on the card before the approval, with the number of files.
3. **Limit.** Up to 3 plans at once in all (`ROUTE_RUN.routes`); each keeps its own approved dollar cap.
4. **The result.** The bridge commits what a step wrote in the copy (the user's own git identity, message = title of the plan, no attribution line; hooks of the project are not run). When the plan is over, the
   job page and Bugün show "Değişiklikler hazır · N dosya" with the file list and one main action "Projeye al". It merges the branch into the project's checked-out branch, locally, never pushes. First a dry
   run (`git merge-tree`): with a conflict, or if the project has uncommitted changes in the same files, nothing is changed and the page names the files and what to do. "Projeye alma" throws the copy away
   after a question; the branch stays, so nothing is lost. A plan that stopped or broke off offers the same for what it did so far.
5. **Restart, stop, go on.** The record knows its copy; after a restart of the bridge a plan goes on in it. Copies whose plan is over and taken or thrown away are removed; a copy that holds changes nobody
   decided on is never removed by itself. Old records without a copy go on as they did.
6. **Safety.** The server decides everything; paths and branch names come from the bridge, never from the page. "Projeye al" and "Projeye alma" only from the panel page with the key, once per press, second half
   of a double click ignored (`guardSwap`). No git command with a shell, no user text as an option (`--`), git's own environment variables and aliases not trusted, no `--force` on anything the bridge did
   not make. Limits and denials of the islands stay.
- **Order:** TASK-761 owns `src/ui`, `src/content` and `src/fleet`. Server, protocol, client, pure model, mock and all tests first (new content in a new file); the UI is hooked up after TASK-761 is merged.
- **Rules:** Turkish UI copy in plain words (never "worktree", "branch", "merge" for the user). Fake CLI and scratch git repositories in temp directories, never a real project; invented names only.
- **Tests:** two plans of one project at once write to two copies and the project stays untouched; take one, then the other; a conflict and a dirty project change nothing; double press; restart in the middle; a
  project without git; a file name with spaces and one that starts with `-`; a plan that wrote nothing.
