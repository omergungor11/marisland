/**
 * Look of the terminal in the dock strip (TASK-746): `dock-term.ts`, `term-log.ts`, and the strip's
 * switch. A dark field from the ink token, cream text; a row's kind shows in its mark and weight,
 * colour only repeats it. Two or more classes on every button: ".mar-hud button" beats one.
 */
import { DOCK_TERM as D } from '../content/dock-term.ts';
import { DESK } from '../content/desk.ts';
import { UI } from '../content/palette.ts';
import { mixHex } from './hud-math.ts';

const mono = "ui-monospace,'SF Mono',Menlo,monospace";
const nun = "'Nunito',sans-serif";
/** The output's ground and its text (cream on deep ink). */
const ground = mixHex(UI.ink, '#000000', 0.35);
const text = UI.surface;
const quiet = mixHex(UI.surface, UI.ink, 0.28);
const cyan = mixHex(UI.secondary, '#FFFFFF', 0.35);
const red = '#FF9C90';
const green = '#A5E0B0';
const amber = '#FFD277';
const soft = mixHex(UI.ink, UI.muted, 0.3);

export const DOCK_TERM_CSS = `
.mar-tl .mar-tl-head .mar-tl-face{flex:none;display:flex;gap:1px;padding:2px;border-radius:999px;background:#3B3A5A14;}
.mar-tl .mar-tl-head .mar-tl-face button{height:19px;padding:0 8px;background:none;}
.mar-tl .mar-tl-head .mar-tl-face button[aria-pressed="true"]{background:${UI.ink};color:#FFFFFF;}
.mar-tl.mar-tl-tight .mar-tl-head{gap:4px;}
.mar-tl.mar-tl-tight .mar-tl-head .mar-tl-face button{padding:0 6px;}
.mar-tl.mar-tl-tight .mar-tl-head .mar-tl-spans button{padding:0 5px;}
.mar-tl.mar-tl-tight .mar-tl-fleet b,.mar-tl.mar-tl-tight .mar-tl-older{display:none;}
.mar-tl.mar-tl-term{display:flex;flex-direction:column;}
.mar-tl.mar-tl-term .mar-tl-head{flex:none;}
.mar-tl.mar-tl-term .mar-tl-head>.mar-tl-fleet,.mar-tl.mar-tl-term .mar-tl-head>.mar-tl-sp,.mar-tl.mar-tl-term .mar-tl-head>.mar-tl-older,.mar-tl.mar-tl-term .mar-tl-head>.mar-tl-spans,.mar-tl.mar-tl-term>.mar-tl-body,.mar-tl.mar-tl-term>.mar-tl-empty,.mar-tl.mar-tl-term>.mar-tl-tip{display:none;}
.mar-term-head{flex:1;min-width:0;display:flex;align-items:center;gap:6px;}
.mar-tl .mar-tl-head .mar-term-head .mar-term-pick{flex:0 1 auto;min-width:0;display:flex;align-items:center;gap:6px;height:24px;padding:0 9px;}
.mar-term-pick b{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-weight:800;}
.mar-term-pick span{flex:none;font-weight:700;color:${soft};}
.mar-term-pick em{font-style:normal;color:${soft};}
.mar-tl.mar-tl-tight .mar-term-pick span{display:none;}
.mar-term-glyph,.mar-term-glyph i,.mar-term-menu button i{flex:none;display:flex;}
.mar-term-glyph svg,.mar-term-menu svg{display:block;width:11px;height:11px;overflow:visible;}
.mar-term-gap{flex:1;}
.mar-term-open em{display:none;font-style:normal;}
.mar-tl.mar-tl-tight .mar-term-open span{display:none;}
.mar-tl.mar-tl-tight .mar-term-open em{display:inline;}
.mar-tl .mar-tl-head .mar-term-head .mar-term-decide{background:${amber};box-shadow:0 2px 0 #E0A21F;}
.mar-tl .mar-tl-head .mar-term-head .mar-term-stop.mar-term-sure{background:#B83A32;color:#FFFFFF;}
.mar-tl .mar-tl-head .mar-term-head .mar-term-keep[hidden]{display:none;}
.mar-term-sr{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%);white-space:nowrap;}
.mar-term-menu{position:absolute;z-index:6;left:${DESK.layout.padX}px;bottom:calc(100% - ${DESK.layout.headH - 2}px);width:min(420px,calc(100% - ${2 * DESK.layout.padX}px));max-height:240px;overflow-y:auto;display:flex;flex-direction:column;padding:4px;border-radius:12px;background:${UI.surface};box-shadow:0 0 0 1.5px #3B3A5A33,0 8px 20px #3B3A5A40;scrollbar-width:thin;}
.mar-term-menu[hidden]{display:none;}
.mar-term-menu p{margin:0;padding:5px 8px 4px;font:800 11px/1.2 ${nun};color:${soft};}
.mar-tl .mar-term-menu button{flex:none;display:flex;align-items:center;gap:7px;padding:6px 8px;border-radius:8px;background:none;text-align:left;font:700 12px/1.25 ${nun};color:${UI.ink};}
.mar-tl .mar-term-menu button b{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-weight:800;}
.mar-term-menu button span{flex:none;color:${soft};}
.mar-tl .mar-term-menu button[aria-checked="true"]{background:#3B3A5A14;box-shadow:inset 3px 0 0 ${UI.ink};}
@media (hover:hover){.mar-tl .mar-term-menu button:hover{background:#3B3A5A1F;}}
.mar-term{flex:1;min-height:0;display:flex;flex-direction:column;margin-bottom:${DESK.layout.padY}px;border-radius:10px;overflow:hidden;background:${ground};color:${text};}
.mar-term[hidden],.mar-term [hidden]{display:none!important;}
.mar-term-empty{margin:auto;padding:0 16px;text-align:center;font:700 13px/1.45 ${nun};color:${quiet};}
.mar-term-out{position:relative;flex:1;min-height:0;display:flex;}
.mar-term-body{flex:1;min-width:0;overflow-y:auto;overflow-x:hidden;overflow-anchor:none;overscroll-behavior:contain;padding:0 6px;scrollbar-width:thin;scrollbar-color:${soft} transparent;font:500 11.5px/${D.rowPx}px ${mono};outline:none;}
.mar-tl .mar-term-body:focus-visible{outline:2px solid ${amber};outline-offset:-2px;}
.mar-term-probe{position:absolute;visibility:hidden;white-space:pre;}
.mar-term-space{position:relative;}
.mar-term-row{position:absolute;left:0;right:0;height:${D.rowPx}px;display:flex;white-space:pre;overflow:hidden;}
.mar-term-row i{flex:none;width:2ch;margin-right:1ch;font-style:normal;text-align:center;}
.mar-term-row span{min-width:0;overflow:hidden;}
.mar-term-prompt.mar-term-row{background:#FFFFFF1F;font-weight:800;box-shadow:inset 2px 0 0 ${amber};}
.mar-term-call i{color:${cyan};}
.mar-term-result,.mar-term-note{color:${quiet};}
.mar-term-fail,.mar-term-err,.mar-term-endfail{color:${red};font-weight:800;}
.mar-term-end{color:${green};font-weight:800;}
.mar-tl .mar-term-pill{position:absolute;left:50%;bottom:4px;transform:translateX(-50%);padding:4px 11px;border-radius:999px;background:${UI.surface};color:${UI.ink};font:800 11.5px/1.2 ${nun};white-space:nowrap;box-shadow:0 2px 8px #0006;}
.mar-tl .mar-term-pill.mar-term-new{background:${amber};}
.mar-term-foot{flex:none;display:flex;flex-direction:column;gap:3px;padding:4px 6px 5px;border-top:1px solid #FFFFFF26;}
.mar-term-foot p{margin:0;font:700 11px/1.3 ${nun};color:${quiet};overflow-wrap:anywhere;max-height:29px;overflow-y:auto;}
.mar-term-foot p:empty{display:none;}
.mar-term-foot p.mar-term-warn{color:${amber};font-weight:800;}
.mar-term-line{display:flex;align-items:flex-end;gap:6px;}
.mar-term-line i{flex:none;font:800 12px/24px ${mono};font-style:normal;color:${amber};}
.mar-term-line textarea.mar-term-prompt{flex:1;min-width:0;box-sizing:border-box;height:24px;resize:none;border:0;border-radius:7px;background:#FFFFFF17;padding:3px 8px;font:600 12px/18px ${mono};color:${text};outline:none;}
.mar-term-line textarea.mar-term-prompt::placeholder{color:${quiet};}
.mar-term-line textarea.mar-term-prompt:focus-visible{box-shadow:inset 0 0 0 2px ${amber};}
.mar-term-line textarea.mar-term-prompt:read-only{opacity:.6;}
.mar-tl .mar-term-go,.mar-tl .mar-term-route{flex:none;height:24px;padding:0 12px;border-radius:999px;background:${UI.surface};color:${UI.ink};font:800 11.5px/1 ${nun};}
.mar-tl .mar-term-route{align-self:flex-start;}
.mar-tl .mar-term-go[aria-disabled="true"]{background:#FFFFFF1F;color:${quiet};cursor:default;}
`;
