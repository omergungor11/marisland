import { readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const src = resolve(import.meta.dirname, '..');
const files = readdirSync(src, { recursive: true, encoding: 'utf8' }).filter(
  (f) => f.endsWith('.ts') && !f.endsWith('.test.ts'),
);
/** Files that build a command with this `op`. */
const builds = (op: string): string[] =>
  files.filter((f) =>
    new RegExp(`type: 'chat',\\s*op: [^}]*'${op}'`).test(readFileSync(resolve(src, f), 'utf8')),
  );

describe('an approval starts paid work: one way to it (TASK-758)', () => {
  it('only the guarded plan card builds an approval, in one place', () => {
    expect(builds('approve')).toEqual(['ui/route-card.ts']);
    const card = readFileSync(resolve(src, 'ui/route-card.ts'), 'utf8');
    expect(card.match(/op: 'approve'/g)).toHaveLength(1);
    // built with the key of what was drawn, and only after the guard said go
    expect(card).toContain("{ type: 'chat', op: 'approve', id: chat, turn, key }");
    const press = card.slice(card.indexOf('guard.click('));
    expect(press.indexOf("v !== 'go'")).toBeLessThan(press.indexOf('commandOf(act, drawn)'));
    expect(card.match(/commandOf\(act, drawn\)/g)).toHaveLength(1);
  });

  it('the search finds what it looks for', () => {
    expect(builds('new')).toContain('ui/board-chat.ts');
  });
});
