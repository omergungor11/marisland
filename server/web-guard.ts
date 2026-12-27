/**
 * What a run with the web may do, call by call (TASK-742). The rules in its settings and flags
 * (`web-spawn.ts`) are the first guard; this is the second one, and the only one for what they cannot
 * say: a name or a key in a search or an address, an address that leads into this machine or network,
 * how often, and what a note begins with. Runs as a `PreToolUse` hook (`web-guard-hook.ts`), and in the
 * bridge to keep what was refused out of the log.
 */
import { BlockList, isIP } from 'node:net';
import { basename, dirname, isAbsolute, join, resolve } from 'node:path';
import { domainToUnicode } from 'node:url';
import { WEB } from '../src/content/web.ts';
import { keyLike } from '../src/fleet/brand-file.ts';
import { fold } from './chain.ts';
import { createPrivateHome, realPath, within } from './private.ts';

const L = WEB.limits;
const R = WEB.refuse;

/* ---------------------------------------------------------------- what must not go out */

export interface Terms {
  names: readonly string[];
  /** Directories, and the ends of them. */
  paths: readonly string[];
}

/**
 * Registered brands and projects as they are now, and the user's name on this machine. Throws when a
 * file cannot be read: then nothing goes out.
 */
export function readTerms(home: string, user: string): Terms {
  const files = createPrivateHome(home);
  const list = (file: string, key: string, need: readonly string[]): Record<string, string>[] =>
    files.list(file, key, (v) =>
      need.every((k) => typeof (v as Record<string, unknown> | null)?.[k] === 'string'),
    );
  const brands = list('brands.json', 'brands', ['id', 'name']);
  const projects = list('projects.json', 'projects', ['id', 'name', 'dir']);
  return {
    names: [user, ...[...brands, ...projects].flatMap((x) => [x.id, x.name])],
    paths: projects.flatMap((p) => [p.dir, p.dir.split('/').slice(-2).join('/')]),
  };
}

/** Lower case, Turkish and other accents off. */
const norm = (s: string): string =>
  fold(s.normalize('NFC')).normalize('NFKD').replace(/\p{M}/gu, '');
const words = (s: string): string[] => norm(s).match(/[\p{L}\p{N}]+/gu) ?? [];

const LATIN = new TextDecoder('windows-1254');
/** `%C3%B6` and the like read as what they say, also when it was done twice. */
function decoded(s: string): string {
  let out = s;
  for (let i = 0; i < 3; i++)
    out = out.replace(/(?:%[0-9a-f]{2})+/gi, (m) => {
      try {
        return decodeURIComponent(m);
      } catch {
        // not UTF-8: one byte per letter then, never left as it is
        return LATIN.decode(Buffer.from(m.replaceAll('%', ''), 'hex'));
      }
    });
  return out;
}

const EMAIL = /[\p{L}\p{N}._%+-]+@[\p{L}\p{N}-]+\.[\p{L}\p{N}.-]+/u;

/** A name shorter than this counts only as a word of its own. */
const SHORT = 5;

/** Why `text` must not leave this machine; undefined: it may. */
export function leaks(text: string, terms: Terms): string | undefined {
  const plain = decoded(text);
  // in the query of an address a plus is a space: `Bearer+…`, `api+key%3A+…`
  if ([text, plain, plain.replaceAll('+', ' ')].some(keyLike)) return R.key;
  if (EMAIL.test(plain)) return R.name;
  const list = words(plain);
  const joined = list.join('');
  const spaced = ` ${list.join(' ')} `;
  const named = terms.names.some((t) => {
    const w = words(t);
    const all = w.join('');
    return all.length >= SHORT
      ? joined.includes(all)
      : !!all && spaced.includes(` ${w.join(' ')} `);
  });
  const low = norm(plain);
  return named || terms.paths.some((p) => p && low.includes(norm(p))) ? R.name : undefined;
}

const isObj = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

/** Everything of a call that leaves the machine. Undefined: not a web call, or not a valid one. */
function outgoing(tool: unknown, input: unknown): string | undefined {
  if (!isObj(input)) return undefined;
  if (tool === 'WebSearch' && typeof input.query === 'string')
    return [input.query, input.allowed_domains, input.blocked_domains].flat().join(' ').trim();
  if (tool === 'WebFetch' && typeof input.url === 'string') {
    try {
      // a name in another alphabet is `xn--…` in the address
      return `${input.url} ${domainToUnicode(new URL(input.url).hostname)}`;
    } catch {
      return input.url;
    }
  }
  return undefined;
}

/* ---------------------------------------------------------------- addresses */

const INSIDE = new BlockList();
for (const [net, bits] of [
  ['0.0.0.0', 8],
  ['10.0.0.0', 8],
  ['100.64.0.0', 10],
  ['127.0.0.0', 8],
  ['169.254.0.0', 16],
  ['172.16.0.0', 12],
  ['192.168.0.0', 16],
  ['224.0.0.0', 3],
] as const)
  INSIDE.addSubnet(net, bits, 'ipv4');
for (const [net, bits] of [
  ['::', 127],
  ['fc00::', 7],
  ['fe80::', 10],
  ['ff00::', 8],
] as const)
  INSIDE.addSubnet(net, bits, 'ipv6');
/** This machine, its network, or no address at all. */
export const isInside = (ip: string): boolean =>
  !isIP(ip) || INSIDE.check(ip, isIP(ip) === 6 ? 'ipv6' : 'ipv4');

const LOCAL_NAME =
  /(?:^|\.)(?:localhost|local|internal|intranet|lan|home|corp|private|home\.arpa)$/;

/** The host of a page anybody can open; undefined: not one. */
export function publicHost(address: string): string | undefined {
  let url: URL;
  try {
    url = new URL(address);
  } catch {
    return undefined;
  }
  const host = url.hostname.replace(/\.+$/, '').replace(/^\[|\]$/g, '');
  const ok =
    /^https?:$/.test(url.protocol) &&
    !url.port &&
    !url.username &&
    !url.password &&
    host.includes('.') &&
    // `new URL` has turned 2130706433 and 0x7f.1 into 127.0.0.1
    !isIP(host) &&
    !LOCAL_NAME.test(host);
  return ok ? host : undefined;
}

/* ---------------------------------------------------------------- one call */

export interface Guard {
  terms(): Terms;
  /** Working directories, and files in them that are not published. */
  dirs: readonly string[];
  hidden: readonly string[];
  /** The one file the run may write. */
  note: string;
  /** Counts this call; its number in this run, from 1. */
  count(kind: 'search' | 'fetch'): number;
  lookup(host: string): Promise<readonly string[]>;
}

/** A note says where it comes from before it says anything else. */
export function noteOk(text: string): boolean {
  const lines = text.split(/\r?\n/).slice(0, L.noteHead);
  const at = lines.findIndex((l) => l.trim() === WEB.note.sources);
  return (
    lines[0] === WEB.note.head && at > 0 && lines.slice(at).some((l) => /https?:\/\/\S/.test(l))
  );
}

/** A file by its directory as it is on disk. A link in its place stays what it is: Write refuses it. */
const place = (file: string): string => join(realPath(dirname(resolve(file))), basename(file));

/** Why the call must not happen; undefined: the settings and flags of the run decide. */
export async function refusal(
  tool: unknown,
  input: unknown,
  g: Guard,
): Promise<string | undefined> {
  if (!isObj(input)) return R.broken;
  const readable = (p: unknown): boolean => {
    if (p === undefined) return true;
    if (typeof p !== 'string') return false;
    const real = realPath(isAbsolute(p) ? p : resolve(g.dirs[0], p));
    return (
      g.dirs.some((d) => within(realPath(d), real)) &&
      !g.hidden.some((h) => within(realPath(h), real))
    );
  };
  const inside = (glob: unknown): boolean =>
    glob === undefined ||
    (typeof glob === 'string' && !/^[/~]|(?:^|[/{,])\.\.(?:[/},]|$)/.test(glob));
  switch (tool) {
    case 'Read':
      return typeof input.file_path === 'string' && readable(input.file_path) ? undefined : R.path;
    case 'Glob':
      return readable(input.path) && inside(input.pattern) ? undefined : R.path;
    case 'Grep':
      return readable(input.path) && inside(input.glob) ? undefined : R.path;
    case 'Write':
      if (typeof input.file_path !== 'string' || place(input.file_path) !== place(g.note))
        return R.write;
      return typeof input.content === 'string' && noteOk(input.content) ? undefined : R.note;
    case 'WebSearch':
    case 'WebFetch':
      break;
    default:
      return R.tool;
  }
  const text = outgoing(tool, input);
  if (text === undefined) return R.broken;
  const why = leaks(text, g.terms());
  if (why) return why;
  if (tool === 'WebSearch') {
    if (text.length > L.queryChars) return R.long;
    return g.count('search') > L.searches ? R.searches : undefined;
  }
  const url = input.url as string;
  if (url.length > L.urlChars) return R.long;
  const host = publicHost(url);
  if (!host) return R.address;
  // before the lookup: that asks a name server, too
  if (g.count('fetch') > L.fetches) return R.fetches;
  const ips = await g.lookup(host).catch(() => []);
  return !ips.length || ips.some(isInside) ? R.inside : undefined;
}

/* ---------------------------------------------------------------- the log */

/**
 * One event of the run's stream without the searches and addresses that were refused for what they say:
 * other sessions can read the log. The event itself when there is nothing to hide.
 */
export function cleanEvent<T>(event: T, terms: () => Terms): T {
  const bad = (tool: unknown, input: unknown): boolean => {
    const text = outgoing(tool, input);
    if (text === undefined) return false;
    try {
      return leaks(text, terms()) !== undefined;
    } catch {
      return true;
    }
  };
  let found = false;
  const walk = (v: unknown): unknown => {
    if (Array.isArray(v)) return v.map(walk);
    if (!isObj(v)) return v;
    const out = Object.fromEntries(Object.entries(v).map(([k, x]) => [k, walk(x)]));
    const tool = v.name ?? v.tool_name;
    for (const k of ['input', 'tool_input'])
      if (bad(tool, v[k])) {
        out[k] = { description: WEB.hidden };
        found = true;
      }
    return out;
  };
  const clean = walk(event);
  return found ? (clean as T) : event;
}

/** Follows the stream of a run: the addresses that were really opened, as they come. */
export function openedIn(event: unknown, asked: Map<string, string>): string[] {
  const content = isObj(event) && isObj(event.message) ? event.message.content : undefined;
  if (!Array.isArray(content)) return [];
  const out: string[] = [];
  for (const b of content) {
    if (!isObj(b)) continue;
    if (b.type === 'tool_use' && b.name === 'WebFetch' && isObj(b.input)) {
      if (typeof b.id === 'string' && typeof b.input.url === 'string')
        asked.set(b.id, b.input.url.slice(0, L.urlChars));
    } else if (b.type === 'tool_result' && typeof b.tool_use_id === 'string') {
      const url = asked.get(b.tool_use_id);
      asked.delete(b.tool_use_id);
      if (url !== undefined && b.is_error !== true) out.push(url);
    }
  }
  return out;
}

/** Path of the note of a session. */
export const noteFile = (session: string): string =>
  join('reports', `web-${session.slice(0, 8)}.md`);
