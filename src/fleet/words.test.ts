import { describe, expect, it } from 'vitest';
import { logBlocks } from './log.ts';
import type { FleetLine } from './protocol.ts';
import { sentence } from './rows.ts';

const line = (kind: FleetLine['kind'], text: string): FleetLine => ({
  sessionId: 's',
  seq: 0,
  at: 0,
  kind,
  text,
});

describe('plain Turkish in the panel (TASK-724)', () => {
  it('says the first line of a run in Turkish, and no other line differently', () => {
    const first = (l: FleetLine): string => {
      const b = logBlocks([l])[0]!;
      return b.kind === 'tools' ? '' : b.line.text;
    };
    expect(first(line('system', 'init · opus · 18 tools · fleet/islands/design'))).toBe(
      'başlangıç · opus · 18 araç · fleet/islands/design',
    );
    expect(first(line('assistant', 'init · 18 tools'))).toBe('init · 18 tools');
  });

  it('writes a refusal as a sentence', () => {
    expect(sentence('ad gerekli')).toBe('Ad gerekli.');
    expect(sentence('izin yok.')).toBe('İzin yok.');
    expect(sentence('')).toBe('');
  });
});
