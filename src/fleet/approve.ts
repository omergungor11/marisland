/**
 * Guard of the answer buttons (TASK-722): an approval starts a paid session, so a press counts only
 * when the user can have read what it answers. Pure, no DOM; times are the events' `timeStamp`.
 *
 *   shown — after every render: the open card, a signature of its text, and where its buttons are.
 *           A card that opens, changes or moves has to be read again: it voids a press that is
 *           already down and takes none until `seen`
 *   seen  — that card has been painted: its `INBOX.armMs` start now (a stuttering page paints late,
 *           and a click may still be meant for the card before)
 *   press — pointer or key went down on an answer button ('' = elsewhere)
 *   click — the click that follows; everything but `go` does nothing, and starts the wait again:
 *           hammering on a stuck page never gets through
 */
import { INBOX } from '../content/inbox.ts';

export type Verdict = 'go' | keyof typeof INBOX.held;

export interface ShownCard {
  id: string;
  /** The text the user reads: changed text has to be read again. */
  sig: string;
  /** Place of the buttons in the list's own px (the user's own scrolling does not move them). */
  x: number;
  y: number;
}

export interface ApproveGuard {
  /** A token for `seen` when the card is new here, else 0. */
  shown(card: ShownCard | null): number;
  seen(token: number, t: number): void;
  press(id: string, t: number, repeat?: boolean): void;
  /** `detail`: the click's count (0 = keyboard or assistive technology). */
  click(id: string, t: number, detail: number): Verdict;
}

export function createApproveGuard(): ApproveGuard {
  let cur: (ShownCard & { t: number }) | null = null;
  let token = 0;
  let down: { id: string; verdict: Verdict } | null = null;
  const judge = (id: string, t: number): Verdict =>
    !cur || cur.id !== id ? 'other' : t - cur.t < INBOX.armMs ? 'early' : 'go';
  const again = (t: number): void => {
    if (cur) cur.t = Math.max(cur.t, t);
  };
  return {
    shown(card) {
      if (
        cur &&
        card &&
        cur.id === card.id &&
        cur.sig === card.sig &&
        Math.abs(cur.x - card.x) <= INBOX.stillPx &&
        Math.abs(cur.y - card.y) <= INBOX.stillPx
      )
        return 0;
      cur = card && { ...card, t: Infinity };
      down = null;
      return card ? ++token : 0;
    },
    seen(k, t) {
      if (cur && k === token) cur.t = t;
    },
    press(id, t, repeat = false) {
      down = id ? { id, verdict: repeat ? 'repeat' : judge(id, t) } : null;
      if (repeat) again(t);
    },
    click(id, t, detail) {
      const p = down;
      down = null;
      let v: Verdict;
      if (detail > 1) v = 'double';
      else if (p) v = p.id !== id ? 'other' : p.verdict === 'go' ? judge(id, t) : p.verdict;
      // a screen reader activates without a key or a pointer (0); a pointer always presses first
      else v = detail === 0 ? judge(id, t) : 'other';
      if (v !== 'go') again(t);
      return v;
    },
  };
}
