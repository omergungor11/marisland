import { describe, expect, it } from 'vitest';
import { CONTINUE as C } from '../content/continue.ts';
import { TERMINAL } from '../content/terminal.ts';
import { createFleetClient, type FleetStore } from './client.ts';
import { askSig, continueState, createContinues, fillAnswer, terminalCommand } from './continue.ts';
import type { FleetSession, TerminalAsk } from './protocol.ts';
import { waitingItems } from './inbox.ts';
import { outOfTurns, workState } from './state.ts';

const NOW = 1_800_000_000_000;
const mock = (): FleetStore =>
  createFleetClient({ mode: 'mock', seed: 1001, now: NOW, frozen: true });
const two: TerminalAsk = {
  sessionId: 's',
  stamp: 'a',
  kind: 'question',
  questions: [
    { text: 'Renk?', options: [{ label: 'Mavi' }, { label: 'Sarı' }] },
    { text: 'Yer?', options: [{ label: 'Üst' }, { label: 'Alt' }], many: true },
  ],
};
const one: TerminalAsk = { ...two, questions: two.questions!.slice(0, 1) };

describe('the answer (TASK-763)', () => {
  it('options write the text; what the user typed stays behind them', () => {
    expect(fillAnswer('', '', 'Mavi')).toBe('Mavi');
    expect(fillAnswer('Mavi\nkoyu olsun', 'Mavi', 'Sarı')).toBe('Sarı\nkoyu olsun');
    expect(fillAnswer('Mavi', 'Mavi', '')).toBe('');
    expect(fillAnswer('kendi sözüm', '', 'Mavi')).toBe('Mavi\nkendi sözüm');
  });
  it('one option at a time, several where the question allows it, pressed again it goes', () => {
    const m = createContinues();
    m.sync(one);
    m.pick(one, 0, 0);
    m.pick(one, 0, 1);
    expect([m.text('s'), m.picked('s', 0, 0), m.picked('s', 0, 1)]).toEqual(['Sarı', false, true]);
    m.pick(one, 0, 1);
    expect(m.text('s')).toBe('');
    m.pick(two, 0, 0);
    m.pick(two, 1, 1);
    m.pick(two, 1, 0);
    expect(m.text('s')).toBe('Renk? Mavi\nYer? Üst, Alt');
  });
  it('an option whose text was changed is not shown as chosen; typing after it keeps it', () => {
    const m = createContinues();
    m.pick(one, 0, 0);
    m.set('s', 'Mavi ama açık');
    expect(m.picked('s', 0, 0)).toBe(true);
    m.set('s', 'Mav');
    expect(m.picked('s', 0, 0)).toBe(false);
  });
  it('another question takes the options back, not the typed text', () => {
    const m = createContinues();
    m.sync(one);
    m.pick(one, 0, 0);
    m.set('s', 'Mavi\nnot');
    m.sync({ ...one, stamp: 'b' });
    expect([m.text('s'), m.picked('s', 0, 0)]).toEqual(['not', false]);
    m.approve({ ...one, stamp: 'b' });
    expect(m.text('s')).toBe(`${C.approveText}\nnot`);
  });
});

describe('on the sample fleet', () => {
  const open = (c: FleetStore, id: string): TerminalAsk => {
    c.send({ type: 'terminal', op: 'ask', sessionId: id });
    return c.asks.get(id)!;
  };
  it('one press goes on in a new job that names where it came from; the terminal waits no more', () => {
    const c = mock();
    const m = createContinues(() => 'press-1');
    const id = 'mock-term-3';
    const ask = open(c, id);
    expect(ask).toMatchObject({ kind: 'question' });
    m.sync(ask);
    expect(m.submit(c, id, NOW)).toBe(false); // nothing written
    m.pick(ask, 0, 0);
    const before = waitingItems(c).length;
    expect(m.submit(c, id, NOW)).toBe(true);
    const copy = m.settle(c, id)!;
    expect(c.sessions.get(copy)).toMatchObject({ status: 'running', from: { id } });
    expect(c.sessions.get(id)).toMatchObject({ status: 'done', continued: copy });
    expect(waitingItems(c)).toHaveLength(before - 1);
    expect([m.text(id), m.settle(c, id)]).toEqual(['', null]);
    expect(open(c, id)).toMatchObject({ why: 'copied', copy });
    c.dispose();
  });
  it('a refused one says why and keeps the text', () => {
    const c = mock();
    const m = createContinues(() => 'press-1');
    const id = 'mock-term-5';
    const ask = open(c, id);
    expect(ask).toMatchObject({ kind: 'said', why: 'project' });
    m.sync(ask);
    m.set(id, 'atla');
    m.submit(c, id, NOW);
    expect(m.settle(c, id)).toBeNull();
    expect([m.problem(id), m.text(id), m.sentAt(id)]).toEqual([C.why.project, 'atla', null]);
    c.dispose();
  });
  it('a plan, a job at work, a subagent', () => {
    const c = mock();
    expect(open(c, 'mock-term-4')).toMatchObject({ kind: 'plan' });
    expect(open(c, 'mock-term-0')).toMatchObject({ kind: 'none', why: 'working' });
    expect(open(c, 'mock-term-0.agent-2')).toMatchObject({ kind: 'none', why: 'subagent' });
    c.dispose();
  });
});

describe('what the form offers', () => {
  const s = { id: 's', status: 'waiting' } as FleetSession;
  const o = { text: 'x', connected: true, sentAt: null, problem: '', readAt: NOW, now: NOW };
  it('starts only with a text, a bridge and nothing in the way', () => {
    expect(continueState(s, one, o)).toMatchObject({ form: true, can: true, note: '' });
    expect(continueState(s, one, { ...o, text: ' ' }).can).toBe(false);
    expect(continueState(s, one, { ...o, connected: false })).toMatchObject({
      can: false,
      note: C.offline,
    });
    for (const why of Object.keys(C.why) as (keyof typeof C.why)[])
      expect(continueState(s, { ...one, why }, o)).toMatchObject({ can: false, note: C.why[why] });
  });
  it('reads, then says that it could not', () => {
    expect(continueState(s, undefined, o).note).toBe(C.loading);
    expect(continueState(s, undefined, { ...o, now: NOW + 60_000 }).note).toBe(C.unread);
  });
  it('sent: waits, and can be pressed again after a while', () => {
    expect(continueState(s, one, { ...o, sentAt: NOW })).toMatchObject({ can: false, busy: true });
    expect(continueState(s, one, { ...o, sentAt: NOW - 60_000 })).toMatchObject({
      can: true,
      note: C.late,
    });
  });
  it('a job that goes on here leads to its copy', () => {
    expect(continueState({ ...s, continued: 'c' }, one, o)).toMatchObject({
      form: false,
      copy: 'c',
    });
  });
  it('is asked for again when the job, its subagents or the copies change', () => {
    const c = mock();
    const main = c.sessions.get('mock-term-0')!;
    const sig = askSig(c, main);
    expect(askSig(c, { ...main, status: 'waiting' })).not.toBe(sig);
    const sessions = new Map(c.sessions);
    sessions.delete('mock-term-0.agent-2');
    expect(askSig({ sessions, projects: c.projects }, main)).not.toBe(sig);
    c.dispose();
  });
  it('a copy that used up its turns can go on; any other end is an end', () => {
    const from = { id: 'x', title: 'y' };
    const cut = { from, status: 'error' as const, reason: 'error_max_turns' };
    expect(outOfTurns(cut)).toBe(true);
    expect(workState(cut, 0)).toBe('turn');
    expect(outOfTurns({ ...cut, reason: 'exit 1' })).toBe(false);
    expect(outOfTurns({ ...cut, status: 'running' })).toBe(false);
    expect(outOfTurns({ ...cut, from: undefined })).toBe(false);
  });
  it('the terminal command names the main job', () => {
    expect(terminalCommand('abc.agent-1')).toBe('claude --resume abc');
  });
  it('the sentence of the limit names the number', () => {
    expect([TERMINAL.copies, C.why.limit.includes('iki iş')]).toEqual([2, true]);
  });
});
