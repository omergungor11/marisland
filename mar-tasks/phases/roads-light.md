# TASK-765: roads, junctions, plazas, empty land and road light (worldgen, port 4188, tag t765)

The user's words (2026-12-28): roads, the places where buildings meet them, placement, plazas, lighting and other
graphics should be drawn and placed better; roads and placement have big problems; much of the islands is empty.

A plan in the panel measured the islands and wrote the rules, then broke off half way. This task finishes it.

- **Rules:** `mar-docs/ROADS_AND_LIGHT.md` (ids C, K, M, H, L, B). **Findings and causes:**
  `fleet/islands/research/knowledge/yol-yerlesim-isik-denetimi.md`.
- **Already there, unverified:** lanterns on dark stretches (`world/gen/road-lanterns.ts`), clusters on empty land
  (`world/gen/clearings.ts`), larger plazas for Coding and Marketing. Its tests were red. Nobody has looked at a frame.

## Steps, each with its own commit

1. **Before frames** from main's state (1a0e341): every island at T0, T1 and T2, 15:00 and 22:00. They are the user's
   comparison; without them the task is not done.
2. **Measures as a test in `src/`** (from the audit script): C1, K1, K4, K5, L1, L2, B1 for seeds 1001 / 2024 / 4004.
   Write down the numbers of main and of the present state.
3. **Routes:** no road through a building, fixture or prop (C1, C2: discs are checked too, also for the unsmoothed
   fallback and for things placed later); then doubled roads, sharp junctions, dead ends (K1–K5).
4. **Plazas and hierarchy:** M1–M6, H1–H4. If a wider road costs lots, tell the classes apart by colour or kerb.
5. **Light, then empty land,** once more on the new roads: L1–L7, B1–B6.
6. **After frames** of the same views, looked at one by one, and the numbers again.

## Limits

- The existing invariants hold: lots per island, landmarks, docks, story stages, wow framings. A snapshot or hash may be
  re-based only when the change is meant and named; a limit or invariant is never loosened to get green.
- Budgets in `content/budgets.ts` are not raised. Same seed, same world. No new asset, no new draw group without need.
- A rule that cannot be met is reported with its number and reason, not hidden behind a lower threshold.
