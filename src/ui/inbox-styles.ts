import { FLEET_GATE } from '../content/fleet.ts';
import { INBOX } from '../content/inbox.ts';
import { UI } from '../content/palette.ts';
import { mixHex } from './hud-math.ts';

/** Look of the inbox (TASK-722, `inbox.ts`): waiting rows, the open card in amber, two quiet lists. */
const G = FLEET_GATE.colors;
const nun = "'Nunito',sans-serif";
/** Quiet text: at least 4.5 : 1 on the cream and the amber surface. */
const quiet = mixHex(UI.ink, UI.muted, 0.3);

export const INBOX_CSS = `
.mar-inb{flex:1;min-height:0;overflow-y:auto;overscroll-behavior:contain;scrollbar-width:thin;scrollbar-color:${UI.muted} transparent;display:flex;flex-direction:column;gap:10px;padding:2px;}
.mar-inb[hidden],.mar-inb [hidden]{display:none!important;}
.mar-inb>*{flex:none;}
.mar-inb p,.mar-inb ol,.mar-inb ul,.mar-inb h3{margin:0;padding:0;}
.mar-inb ol,.mar-inb ul{list-style:none;}
.mar-inb button{border:0;cursor:pointer;color:${UI.ink};}
.mar-inb-none{padding:18px 8px;text-align:center;font:700 13px/1.4 ${nun};color:${quiet};}
.mar-inb-none b{display:block;margin-bottom:4px;font:600 16px/1.2 'Fredoka',sans-serif;color:${UI.ink};}
.mar-inb-list{display:flex;flex-direction:column;gap:6px;}
.mar-inb-list>li{border-radius:14px;background:#3B3A5A0B;}
.mar-inb .mar-inb-job{padding:9px 12px 2px;font:800 13px/1.3 ${nun};overflow-wrap:anywhere;}
.mar-inb-qs>li{border-radius:14px;}
.mar-inb-list>.mar-inb-multi{box-shadow:inset 0 0 0 2px #3B3A5A33;}
.mar-inb-multi>.mar-inb-qs{padding:0 6px 6px;}
.mar-inb-qs>.mar-inb-on{background:${G.cardBg};box-shadow:inset 4px 0 0 ${G.bar};}
.mar-inb .mar-inb-head{display:flex;align-items:center;gap:8px;width:100%;min-height:40px;padding:7px 10px 7px 12px;border-radius:14px;background:none;text-align:left;}
.mar-inb-route{flex:none;max-width:78%;min-width:0;display:flex;align-items:center;gap:5px;font:600 15px/1.15 'Fredoka',sans-serif;}
.mar-inb-route b{min-width:0;font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}
.mar-inb-kind{flex:none;font:700 12px/1.2 ${nun};color:${quiet};}
.mar-inb-snip{flex:1 1 0;min-width:0;font:700 12px/1.2 ${nun};color:${quiet};white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}
.mar-inb-on .mar-inb-snip{visibility:hidden;}
.mar-inb-since{flex:none;font:800 12px/1.2 ${nun};font-variant-numeric:tabular-nums;color:${quiet};}
.mar-inb-on .mar-inb-since{color:#7A4F00;}
.mar-inb-body{padding:0 12px 11px 14px;display:flex;flex-direction:column;gap:7px;}
.mar-inb .mar-inb-work{display:flex;flex-direction:column;gap:1px;width:100%;padding:0;background:none;text-align:left;border-radius:6px;font:700 12px/1.3 ${nun};color:${quiet};}
.mar-inb .mar-inb-work b{font:800 13px/1.3 ${nun};color:${UI.ink};overflow-wrap:anywhere;}
.mar-inb button.mar-inb-work b{text-decoration:underline;text-decoration-color:#3B3A5A40;text-underline-offset:2px;}
.mar-inb-lbl{font:800 11.5px/1.2 ${nun};color:${quiet};}
.mar-inb-prompt{margin-top:2px!important;font:700 13px/1.42 ${nun};white-space:pre-wrap;overflow-wrap:anywhere;}
.mar-inb-clamp{display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:${INBOX.gate.lines};overflow:hidden;}
.mar-inb .mar-inb-more{display:block;margin-left:auto;padding:2px 0;background:none;font:800 12px/1.35 ${nun};color:#7A4F00;}
.mar-inb-what{font:800 13.5px/1.35 ${nun};}
.mar-inb-note{margin-top:6px!important;font:700 12px/1.35 ${nun};color:${quiet};}
.mar-inb-acts{display:flex;flex-wrap:wrap;gap:6px;}
.mar-inb .mar-inb-acts button{height:34px;padding:0 14px;border-radius:999px;background:${G.denyBg};font:800 13px/1 ${nun};white-space:nowrap;}
.mar-inb .mar-inb-acts .mar-inb-allow{flex:1 1 auto;background:${G.allowBg};color:${G.allowInk};box-shadow:0 3px 0 #2A6B3C;}
.mar-inb .mar-inb-acts .mar-inb-next{background:none;box-shadow:inset 0 0 0 1.5px #3B3A5A2E;}
.mar-inb-acts [aria-disabled="true"]{opacity:.55;cursor:default;}
/* the answers take a press only once the card has stood for armMs: they come up as that ends */
.mar-inb-on [data-gate]{animation:mar-inb-arm ${INBOX.armMs}ms ease-in;}
.mar-hud-instant .mar-inb-on [data-gate]{animation:none;}
@keyframes mar-inb-arm{from{opacity:.35;}70%{opacity:.45;}to{opacity:1;}}
.mar-inb-held{font:800 12px/1.35 ${nun};color:#8E2F1F;}
.mar-inb-held:empty{display:none;}
.mar-inb-idle{border-top:1.5px solid #3B3A5A1C;padding-top:8px;}
.mar-inb-idle .mar-inb-fold{display:flex;align-items:center;gap:8px;width:100%;padding:4px 8px;border-radius:10px;background:none;text-align:left;}
.mar-inb-fold i{flex:none;display:inline-flex;font-style:normal;}
.mar-inb-fold::after{content:'▸';margin-left:auto;color:${quiet};}
.mar-inb-fold[aria-expanded="true"]::after{content:'▾';}
.mar-inb-idle b{display:block;font:800 13px/1.3 ${nun};}
.mar-inb-idle small{display:block;font:700 12px/1.3 ${nun};color:${quiet};}
.mar-inb-idle li button{display:flex;align-items:center;gap:8px;width:100%;padding:5px 8px 5px 12px;border-radius:10px;background:none;text-align:left;}
.mar-inb-idle li button>span{flex:1;min-width:0;}
.mar-inb-idle li b,.mar-inb-idle li small{white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}
.mar-inb-idle time{flex:none;font:700 12px/1.2 ${nun};font-variant-numeric:tabular-nums;color:${quiet};}
.mar-inb-done{border-top:1.5px solid #3B3A5A1C;padding-top:8px;display:flex;flex-direction:column;gap:3px;font:700 12px/1.35 ${nun};color:${quiet};}
.mar-inb-done h3{padding:0 8px 2px;font:800 12px/1.3 ${nun};color:${quiet};}
.mar-inb-done>p,.mar-inb-done>button{padding:3px 8px;}
.mar-inb .mar-inb-done>button{background:none;text-align:left;border-radius:8px;font:inherit;color:inherit;text-decoration:underline;text-decoration-color:#3B3A5A40;}
@media (hover:hover){.mar-inb-qs>li:not(.mar-inb-on):hover,.mar-inb-idle button:hover,.mar-inb-done>button:hover{background:#3B3A5A14;}.mar-inb-acts button:hover:not([aria-disabled="true"]){filter:brightness(.96);}.mar-inb-acts .mar-inb-allow:hover:not([aria-disabled="true"]){filter:brightness(1.08);}}
/* waiting rows on top of the session lists (TASK-633) */
.mar-fdur.mar-fdur-wait{padding:3px 8px;border-radius:999px;background:${G.cardBg};box-shadow:inset 0 0 0 1.5px ${G.bar};font-size:11.5px;}
`;
