import { UI } from '../content/palette.ts';
import { mixHex } from './hud-math.ts';

/** Look of `continue.ts` (TASK-763). It stands on the amber card of the inbox and on the cream session view. */
const nun = "'Nunito',sans-serif";
/** Quiet text: at least 4.5 : 1 on both. */
const quiet = mixHex(UI.ink, UI.muted, 0.3);

export const CONTINUE_CSS = `
.mar-ct{display:flex;flex-direction:column;gap:12px;font:600 15px/1.5 ${nun};color:${UI.ink};}
.mar-ct [hidden]{display:none!important;}
.mar-ct p{margin:0;}
.mar-ct button{border:0;cursor:pointer;color:${UI.ink};font:800 14.5px/1.3 ${nun};}
.mar-ct-ask,.mar-ct-form{display:flex;flex-direction:column;gap:8px;max-width:76ch;}
.mar-ct-head{font:800 13.5px/1.3 ${nun};color:${quiet};}
.mar-ct-q{font:800 16px/1.4 ${nun};overflow-wrap:anywhere;white-space:pre-wrap;}
.mar-ct-ask>.mar-ct-opts+.mar-ct-q{margin-top:8px;}
.mar-ct-quiet{font:700 13.5px/1.45 ${nun};color:${quiet};}
.mar-ct-opts{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,210px),1fr));gap:8px;}
.mar-ct .mar-ct-opts button{display:flex;flex-direction:column;gap:2px;min-height:44px;padding:10px 14px;justify-content:center;border-radius:12px;background:#FFFFFF;box-shadow:inset 0 0 0 1.5px #3B3A5A2E;text-align:left;overflow-wrap:anywhere;}
.mar-ct-opts button b{font:800 15px/1.3 ${nun};}
.mar-ct-opts button span{font:700 13.5px/1.4 ${nun};color:${quiet};}
.mar-ct .mar-ct-opts button[aria-pressed="true"]{box-shadow:inset 0 0 0 2.5px ${UI.ink};}
.mar-ct-opts button[aria-pressed="true"] b::before{content:'✓ ';}
.mar-ct-text{padding:12px 14px;border-radius:12px;background:#FFFFFFB3;font:600 15px/1.5 ${nun};}
.mar-ct-text :is(p,ul,ol){margin:0 0 6px;}
.mar-ct-text :is(ul,ol){padding-left:22px;list-style:revert;}
.mar-ct-text :is(h1,h2,h3,h4,h5,h6){margin:8px 0 4px;font:600 16px/1.3 'Fredoka',sans-serif;}
.mar-ct-text>:first-child{margin-top:0;}
.mar-ct-text>:last-child{margin-bottom:0;}
.mar-ct-clamp{max-height:230px;overflow:hidden;}
.mar-ct .mar-ct-more{align-self:flex-start;min-height:32px;padding:0 2px;background:none;color:#7A4F00;}
.mar-ct-field{display:flex;flex-direction:column;gap:6px;}
.mar-ct-field b{font:800 14.5px/1.3 ${nun};}
.mar-ct-field textarea{box-sizing:border-box;width:100%;min-height:72px;resize:vertical;padding:10px 12px;border:0;border-radius:12px;background:#FFFFFF;box-shadow:inset 0 0 0 1.5px #3B3A5A52;font:600 15px/1.45 ${nun};color:${UI.ink};}
.mar-ct-field textarea::placeholder{color:${quiet};opacity:1;}
.mar-ct :is(textarea,button,code):focus-visible{outline:2.5px solid ${UI.ink};outline-offset:2px;}
.mar-ct-sample{font:800 13.5px/1.4 ${nun};}
.mar-ct-note{max-width:76ch;font:800 14px/1.45 ${nun};}
.mar-ct-warn{color:#8E2F1F;}
/* on screen while the question is read (TASK-761) */
.mar-ct-acts{position:sticky;bottom:0;z-index:1;margin:-4px 0;padding:8px 0;background:var(--ct-bg);}
/* the scrolling box ends with this much air */
.mar-job .mar-ct-acts{bottom:-28px;}
.mar-td .mar-ct-acts{bottom:-16px;}
.mar-ct .mar-ct-go{min-height:44px;padding:0 22px;border-radius:12px;background:${UI.ink};color:#FFFFFF;font:800 15px/1 ${nun};}
.mar-ct .mar-ct-go[aria-disabled="true"]{opacity:.55;cursor:default;}
.mar-ct-term{display:flex;flex-wrap:wrap;align-items:center;gap:4px 10px;font:700 13.5px/1.4 ${nun};color:${quiet};}
.mar-ct .mar-ct-term button{min-height:32px;padding:0 10px;border-radius:10px;background:#3B3A5A12;font:800 13.5px/1 ${nun};}
.mar-ct-term p{flex-basis:100%;}
.mar-ct-term p:empty{display:none;}
.mar-ct-term code{flex-basis:100%;padding:8px 10px;border-radius:10px;background:#FFFFFF;font:600 13px/1.4 ui-monospace,Menlo,monospace;color:${UI.ink};overflow-wrap:anywhere;user-select:all;}
@media (hover:hover){.mar-ct-opts button:hover,.mar-ct-term button:hover{filter:brightness(.96);}.mar-ct-go:hover:not([aria-disabled="true"]){filter:brightness(1.12);}}
.mar-ses-term>.mar-ct{padding:2px 2px 12px;border-bottom:1.5px solid #3B3A5A1C;}
.mar-ses-tinfo{display:flex;flex-direction:column;gap:9px;}
.mar-lg .mar-lg-end[data-cut]{color:${quiet};}
.mar-job .mar-ct{width:100%;max-width:640px;}
.mar-job-ask>div:empty{display:none;}
.mar-job-mine:empty{display:none;}
.mar-job-mine .mar-jact{margin-top:8px;}
.mar-fterm .mar-ses-from{min-height:32px;padding:0 8px;border:0;border-radius:9px;background:#3B3A5A12;color:${UI.ink};font:800 13px/1.3 ${nun};text-align:left;cursor:pointer;}
.mar-fterm .mar-ses-now:has([data-again]) .mar-ses-wait{font-size:13.5px;}
.mar-fterm .mar-ses-now [data-again]{min-height:32px;font-size:13.5px;}
.mar-tl .mar-term-answer{align-self:flex-start;min-height:32px;padding:0 14px;border:0;border-radius:999px;background:${UI.surface};color:${UI.ink};font:800 13.5px/1 ${nun};cursor:pointer;}
.mar-term-foot:has(.mar-term-answer:not([hidden])) p{max-height:none;font-size:13px;}
`;
