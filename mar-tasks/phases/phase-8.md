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
