import { HOW, type HowTo } from '../content/program.ts';
import { escHtml as esc } from './md.ts';

/** "Nasıl açılır?": the exact command, folded away under the sentence that says what is missing. */
export const howTo = (what: HowTo): string =>
  `<details class="mar-how"><summary data-k="how:${what}">${esc(HOW.title)}</summary>${HOW.steps[
    what
  ]
    .map(([lead, command]) => `<p>${esc(lead)}</p><code>${esc(command)}</code>`)
    .join('')}<p>${esc(HOW.after)}</p></details>`;

/** The sentence with its "Nasıl açılır?". */
export const missing = (text: string, what: HowTo): string => `<p>${esc(text)}</p>${howTo(what)}`;
