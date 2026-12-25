import { describe, expect, it } from 'vitest';
import { FLEET, FLEET_GATE } from '../content/fleet.ts';
import { INBOX } from '../content/inbox.ts';
import { createApproveGuard, type ApproveGuard, type ShownCard } from './approve.ts';
import { createFleetClient } from './client.ts';
import {
  answeredLines,
  idleTerminals,
  nextItem,
  openItem,
  sinceText,
  waitingItems,
  waitingSessions,
  waitingSummary,
} from './inbox.ts';
import type { FleetGate, FleetSession } from './protocol.ts';
import { trackAnswers } from './rows.ts';

const NOW = FLEET.captureNow;
const MIN = 60_000;

const sess = (id: string, o: Partial<FleetSession> = {}): FleetSession => ({
  id,
  island: 'marketing',
  agent: 'social',
  title: id,
  status: 'done',
  startedAt: NOW - 30 * MIN,
  updatedAt: NOW - 20 * MIN,
  turns: 1,
  requestId: 'req',
  cwd: '',
  ...o,
});
const gate = (id: string, o: Partial<FleetGate> = {}): FleetGate => ({
  id,
  requestId: 'req',
  fromSessionId: 'p',
  fromIsland: 'marketing',
  toIsland: 'design',
  prompt: 'x',
  status: 'pending',
  createdAt: NOW,
  ...o,
});
const store = (gates: FleetGate[], sessions: FleetSession[] = []) => ({
  gates: new Map(gates.map((g) => [g.id, g])),
  sessions: new Map(sessions.map((s) => [s.id, s])),
});

describe('approval guard (TASK-722)', () => {
  const ARM = INBOX.armMs;
  const card = (id: string, o: Partial<ShownCard> = {}): ShownCard => ({
    id,
    sig: 'text',
    x: 100,
    y: 200,
    ...o,
  });
  /** Drawn and painted at `t`. */
  const show = (g: ApproveGuard, c: ShownCard | null, t: number): void => g.seen(g.shown(c), t);
  const at = (c: ShownCard | null, t = 0): ApproveGuard => {
    const g = createApproveGuard();
    show(g, c, t);
    return g;
  };

  it('one deliberate press on a card that has been read counts', () => {
    const g = at(card('a'));
    g.press('a', ARM);
    expect(g.click('a', ARM + 80, 1)).toBe('go');
    // the keyboard: a fresh Enter (its click has no count)
    g.press('a', ARM + 500);
    expect(g.click('a', ARM + 501, 0)).toBe('go');
  });

  it('key repeat never approves, not even once the next card has stood long enough', () => {
    const g = at(card('a'));
    g.press('a', ARM);
    expect(g.click('a', ARM, 0)).toBe('go');
    // the answer opened the next card while the key stays down
    show(g, card('b'), ARM + 5);
    for (let t = ARM + 30; t < ARM + 4000; t += 30) {
      g.press('b', t, true);
      expect(g.click('b', t, 0)).toBe('repeat');
    }
    // released and pressed again: a decision
    g.press('b', ARM + 5000);
    expect(g.click('b', ARM + 5000, 0)).toBe('go');
  });

  it('a double click answers one gate, never the one that takes its place', () => {
    const g = at(card('a'));
    g.press('a', ARM);
    expect(g.click('a', ARM + 40, 1)).toBe('go');
    show(g, card('b'), ARM + 50);
    g.press('b', ARM + 160);
    expect(g.click('b', ARM + 200, 2)).toBe('double');
    // two separate quick clicks (a slow system double-click setting): still too early
    g.press('b', ARM + 300);
    expect(g.click('b', ARM + 340, 1)).toBe('early');
    // a double click whose first half opened the card
    const h = at(card('a'), 1000);
    h.press('a', 1100);
    expect(h.click('a', 1120, 2)).toBe('double');
    // and on a card that has stood long: the second half does nothing
    const k = at(card('a'));
    k.press('a', 9000);
    expect(k.click('a', 9040, 2)).toBe('double');
  });

  it('hammering never gets through: a dropped press starts the wait again', () => {
    const g = at(card('b'));
    let t = 100;
    for (; t < 6000; t += ARM - 100) {
      g.press('b', t);
      expect(g.click('b', t + 20, 1)).toBe('early');
    }
    t += ARM;
    g.press('b', t);
    expect(g.click('b', t + 20, 1)).toBe('go');
  });

  it('an update that reorders the list under the pointer never approves', () => {
    // moved before the press: the clock starts again
    const g = at(card('a'));
    show(g, card('a', { y: 260 }), 5000);
    g.press('a', 5100);
    expect(g.click('a', 5150, 1)).toBe('early');
    g.press('a', 5150 + ARM);
    expect(g.click('a', 5160 + ARM, 1)).toBe('go');
    // moved between button down and button up
    const h = at(card('a'));
    h.press('a', 5000);
    show(h, card('a', { y: 260 }), 5040);
    expect(h.click('a', 5080, 1)).not.toBe('go');
    // another gate came under the pointer between the two
    const k = at(card('a'));
    k.press('a', 5000);
    show(k, card('b'), 5040);
    expect(k.click('b', 5080, 1)).not.toBe('go');
    // pressed on one gate, released on another
    const m = at(card('b'));
    m.press('a', 5000);
    expect(m.click('b', 5050, 1)).toBe('other');
  });

  it('changed text has to be read again; the same card drawn again keeps its time', () => {
    const g = at(card('a'));
    for (let t = 10; t < 3000; t += 250) show(g, card('a', { y: 201 }), t);
    g.press('a', 3000);
    expect(g.click('a', 3020, 1)).toBe('go');
    show(g, card('a', { sig: 'other text' }), 3100);
    g.press('a', 3200);
    expect(g.click('a', 3220, 1)).toBe('early');
  });

  it('a card drawn but not yet painted takes nothing, however long the page hangs', () => {
    const g = at(card('a'));
    const k = g.shown(card('b'));
    g.press('b', 9000);
    expect(g.click('b', 9040, 1)).toBe('early');
    // painted late: the clock starts there; the paint of an older card does not start it
    const k2 = g.shown(card('c'));
    g.seen(k, 9100);
    g.press('c', 9100 + ARM);
    expect(g.click('c', 9110 + ARM, 1)).toBe('early');
    g.seen(k2, 9200);
    g.press('c', 9900 + ARM);
    expect(g.click('c', 9910 + ARM, 1)).toBe('go');
  });

  it('a card that left the screen has to be read again', () => {
    const g = at(card('a'));
    show(g, null, 5000);
    show(g, card('a'), 5010);
    g.press('a', 5100);
    expect(g.click('a', 5120, 1)).toBe('early');
    // a paint reported late for a card that is gone starts nothing
    const k = g.shown(card('b'));
    g.shown(null);
    g.seen(k, 9000);
    expect(g.click('b', 99_000, 0)).toBe('other');
  });

  it('without a press only assistive technology counts, on the open card alone', () => {
    const g = at(card('a'));
    expect(g.click('a', ARM, 0)).toBe('go');
    expect(g.click('a', ARM, 1)).toBe('other');
    g.press('', ARM); // a key pressed elsewhere is not one on the button
    expect(g.click('a', ARM, 1)).toBe('other');
    expect(g.click('b', ARM, 0)).toBe('other');
    show(g, null, ARM);
    expect(g.click('a', ARM + 900, 0)).toBe('other');
  });
});

describe('inbox (TASK-722)', () => {
  const term = (id: string, o: Partial<FleetSession>): FleetSession =>
    sess(id, { source: 'terminal', status: 'waiting', requestId: id, ...o });
  const st = store(
    [
      gate('g2', { createdAt: NOW - 2 * MIN }),
      gate('g1', { createdAt: NOW - 9 * MIN, toIsland: 'qa' }),
      gate('old', { status: 'allowed', answeredAt: NOW - 3 * MIN, childId: 'c' }),
    ],
    [
      sess('p', { status: 'waiting' }),
      term('q', { lastLine: 'AskUserQuestion', updatedAt: NOW - 5 * MIN }),
      term('idle1', { updatedAt: NOW - 8 * MIN }),
      term('idle2', { updatedAt: NOW - MIN, lastLine: 'Bash' }),
      sess('handoff', { status: 'waiting', requestId: 'r9' }),
      sess('run', { status: 'running', requestId: 'r8' }),
    ],
  );

  it('gates and terminal questions, oldest first; ended turns and hand-offs are not work for the user', () => {
    const items = waitingItems(st);
    expect(items.map((i) => i.id)).toEqual(['g:g1', 't:q', 'g:g2']);
    expect(waitingSummary(items)).toBe('2 devir onayı · 1 terminal sorusu');
    expect(waitingSummary(items.slice(0, 1))).toBe('1 devir onayı');
    expect(waitingSummary([])).toBe('');
    expect(idleTerminals(st).map((s) => s.id)).toEqual(['idle2', 'idle1']);
    // many idle terminals change nothing about the count
    const many = store(
      [gate('g')],
      Array.from({ length: 40 }, (_, i) => term(`t${i}`, {})),
    );
    expect(waitingItems(many)).toHaveLength(1);
  });
  it('pins each waiting session once, by its oldest item', () => {
    expect([...waitingSessions(waitingItems(st))]).toEqual([
      ['p', NOW - 9 * MIN],
      ['q', NOW - 5 * MIN],
    ]);
  });
  it('an unknown parent still gives an item (the bridge sent the gate alone)', () => {
    expect(waitingItems(store([gate('g')]))[0]).toMatchObject({ kind: 'gate', session: null });
  });
  it('after an answer the next one down opens, at the end the oldest', () => {
    const ids = ['a', 'b', 'c'];
    expect(openItem([], ids, null)).toBe('a');
    expect(openItem(ids, ids, 'b')).toBe('b');
    expect(openItem(ids, ['a', 'c'], 'b')).toBe('c');
    expect(openItem(ids, ['a', 'b'], 'c')).toBe('a');
    // two went at once; a new older one arrived on top: the open card stays the user's own
    expect(openItem(ids, ['c'], 'a')).toBe('c');
    expect(openItem(ids, ['x', 'a', 'b', 'c'], 'b')).toBe('b');
    expect(openItem(ids, [], 'a')).toBeNull();
    expect([
      nextItem(ids, 'a'),
      nextItem(ids, 'c'),
      nextItem(ids, null),
      nextItem([], 'a'),
    ]).toEqual(['b', 'a', 'a', null]);
  });
  it('waiting time in words', () => {
    expect(sinceText(NOW - 20_000, NOW)).toBe(INBOX.sinceNow);
    expect(sinceText(NOW - 7 * MIN, NOW)).toBe('7 dk bekliyor');
  });
  it('the mock: two gates and one terminal question', () => {
    const c = createFleetClient({ mode: 'mock', seed: 1001, now: NOW, frozen: true });
    const items = waitingItems(c);
    expect(waitingSummary(items)).toBe('2 devir onayı · 1 terminal sorusu');
    expect(idleTerminals(c)).toHaveLength(2);
    // an answer takes its item away
    const g = items.find((i) => i.kind === 'gate');
    if (g?.kind !== 'gate') throw new Error('no gate');
    expect(c.send({ type: 'gate', gateId: g.gate.id, allow: false })).toBe(true);
    expect(waitingItems(c).map((i) => i.id)).toEqual(items.filter((i) => i !== g).map((i) => i.id));
    c.dispose();
  });
});

describe('answered hand-offs (TASK-575 / 580)', () => {
  const text = (at: number, now: number = NOW): string => {
    const m = Math.floor((now - at) / MIN);
    return `${FLEET_GATE.answered.allowed} · ${m} dk`;
  };
  it('show one line for collapseS; one answered before the panel saw it never does', () => {
    const seen = new Set<string>();
    const at = new Map<string, number>();
    trackAnswers([gate('a'), gate('old', { status: 'denied' })], seen, at, NOW);
    const later = [gate('a', { status: 'allowed' }), gate('old', { status: 'denied' }), gate('b')];
    trackAnswers(later, seen, at, NOW + 1000);
    const lines = (now: number): string[] =>
      answeredLines(store(later), at, now).map((l) => `${l.gate.id} ${l.text}`);
    expect(lines(NOW + 2 * MIN)).toEqual([`a ${FLEET_GATE.answered.allowed} · 1 dk`]);
    expect(lines(NOW + 1000 + FLEET_GATE.collapseS * 1000 + 1)).toEqual([]);
  });
  it("the bridge's answeredAt counts, also for an answer before the snapshot; latest first", () => {
    const seen = new Set<string>();
    const at = new Map<string, number>();
    const gs = [
      gate('f', { status: 'allowed', answeredAt: NOW - 2 * MIN }),
      gate('g', { status: 'denied', answeredAt: NOW - MIN }),
      gate('s', { status: 'denied', answeredAt: NOW - (FLEET_GATE.collapseS + 5) * 1000 }),
    ];
    trackAnswers(gs, seen, at, NOW);
    expect(answeredLines(store(gs), at, NOW).map((l) => l.gate.id)).toEqual(['g', 'f']);
  });
  it('live with the parent, then collapseS after it ended', () => {
    const t = NOW - 10 * MIN;
    const at = new Map([['a', t]]);
    const gs = [gate('a', { status: 'allowed', answeredAt: t })];
    const lines = (parent?: FleetSession, now: number = NOW): string[] =>
      answeredLines(store(gs, parent ? [parent] : []), at, now).map((l) => l.text);
    expect(lines()).toEqual([]);
    for (const status of ['running', 'waiting', 'queued'] as const)
      expect(lines(sess('p', { status }))).toEqual([text(t)]);
    expect(lines(sess('p', { endedAt: NOW - 2 * MIN }))).toEqual([text(t)]);
    expect(lines(sess('p', { endedAt: NOW - 6 * MIN }))).toEqual([]);
    expect(lines(sess('p', { updatedAt: NOW - MIN }))).toEqual([text(t)]);
    const late = t + FLEET_GATE.liveCapS * 1000 + 1;
    expect(lines(sess('p', { status: 'running' }), late)).toEqual([]);
  });
});
