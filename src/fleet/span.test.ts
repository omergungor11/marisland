import { describe, expect, it } from 'vitest';
import type { FleetSession } from './protocol.ts';
import { sessionSpan } from './rows.ts';

const MIN = 60_000;
const NOW = 100 * MIN;

const session = (patch: Partial<FleetSession>): FleetSession => ({
  id: 's',
  island: 'marketing',
  agent: 'default',
  title: 't',
  status: 'waiting',
  startedAt: NOW - 14 * MIN,
  updatedAt: NOW - 3 * MIN,
  turns: 1,
  requestId: 'r',
  cwd: 'fleet/islands/marketing',
  ...patch,
});

describe('a session time says whether it holds waiting (TASK-724)', () => {
  it('names a span that is longer than the work, as the job head counts it', () => {
    expect(sessionSpan(session({}), NOW)).toBe('14 dk (bekleme dahil)');
  });

  it('leaves a span that is all work alone', () => {
    const s = session({ status: 'running', updatedAt: NOW });
    expect(sessionSpan(s, NOW)).toBe('14 dk');
  });
});
