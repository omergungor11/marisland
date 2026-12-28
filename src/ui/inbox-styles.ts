import { FLEET_GATE } from '../content/fleet.ts';
import { INBOX } from '../content/inbox.ts';
import { UI } from '../content/palette.ts';
import { mixHex } from './hud-math.ts';

/** Look of the inbox (TASK-722, TASK-757, `inbox.ts`): one card per job, the open one in amber, two quiet lists. */
const G = FLEET_GATE.colors;
const nun = "'Nunito',sans-serif";
/** Quiet text: at least 4.5 : 1 on the cream and the amber surface. */
const quiet = mixHex(UI.ink, UI.muted, 0.3);
/** A waiting job that is not open: a hint of the amber the open one has. */
const closed = mixHex(G.cardBg, UI.surface, 0.45);
/** White on the shared green is 3.6 : 1; this one is past 4.5. */
const allow = mixHex(G.allowBg, '#000000', 0.2);

export const INBOX_CSS = `
.mar-inb{flex:1;min-height:0;overflow-y:auto;overscroll-behavior:contain;scrollbar-width:thin;scrollbar-color:${UI.muted} transparent;display:flex;flex-direction:column;gap:10px;padding:2px;}
.mar-inb[hidden],.mar-inb [hidden]{display:none!important;}
.mar-inb>*{flex:none;}
.mar-inb p,.mar-inb ol,.mar-inb ul,.mar-inb h3{margin:0;padding:0;}
.mar-inb ol,.mar-inb ul{list-style:none;}
.mar-inb button{border:0;cursor:pointer;color:${UI.ink};}
.mar-inb-none{padding:18px 8px;text-align:center;font:700 14px/1.45 ${nun};color:${quiet};}
.mar-inb-none b{display:block;margin-bottom:4px;font:600 18px/1.2 'Fredoka',sans-serif;color:${UI.ink};}
/* one card per job; the closed ones are a row. The list decides by its own width: it stands in Bugün and in the narrow card */
.mar-inb-list{container-type:inline-size;display:flex;flex-direction:column;gap:8px;}
.mar-inb-list>li{border-radius:14px;background:${closed};}
.mar-inb-list>.mar-inb-on{--ct-bg:${G.cardBg};background:${G.cardBg};box-shadow:inset 0 0 0 1.5px ${mixHex(G.bar, G.cardBg, 0.45)};}
.mar-inb .mar-inb-head{display:grid;grid-template-columns:26px minmax(0,auto) minmax(0,1fr) auto;align-items:center;gap:0 10px;width:100%;min-height:48px;padding:9px 14px;border-radius:14px;background:none;text-align:left;}
.mar-inb-disc{grid-area:1/1;display:flex;}
.mar-inb-disc .mar-fgate-disc{width:26px;height:26px;}
.mar-inb-isle{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%);}
.mar-inb-title{grid-area:1/2;min-width:0;font:800 15px/1.3 ${nun};white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}
.mar-inb-snip{grid-area:1/3;min-width:0;font:700 14px/1.3 ${nun};color:${quiet};white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}
.mar-inb-since{grid-area:1/4;font:700 13.5px/1.3 ${nun};font-variant-numeric:tabular-nums;color:${quiet};white-space:nowrap;}
.mar-inb-list>li:not(.mar-inb-on) .mar-inb-since::after{content:'▸';margin-left:8px;}
.mar-inb-on>.mar-inb-head{grid-template-columns:26px minmax(0,1fr) auto;gap:8px 10px;padding:14px 18px 2px;cursor:default;}
.mar-inb-on>.mar-inb-head .mar-inb-isle{position:static;grid-area:1/2;width:auto;height:auto;clip-path:none;font:800 14.5px/1.3 ${nun};white-space:nowrap;text-overflow:ellipsis;}
.mar-inb-on>.mar-inb-head .mar-inb-since{grid-area:1/3;color:#7A4F00;}
.mar-inb-on>.mar-inb-head .mar-inb-title{grid-area:2/1/3/4;font:600 19px/1.25 'Fredoka',sans-serif;white-space:normal;overflow-wrap:anywhere;}
.mar-inb-on>.mar-inb-head .mar-inb-snip{display:none;}
.mar-inb-list>li:not(.mar-inb-on)>.mar-inb-qs{display:none;}
.mar-inb-qs{display:flex;flex-direction:column;gap:8px;padding:4px 18px 16px!important;}
.mar-inb .mar-inb-q{display:flex;align-items:center;gap:8px;width:100%;min-height:44px;padding:9px 12px;border-radius:12px;background:#FFFFFF99;font:800 14.5px/1.3 ${nun};text-align:left;}
.mar-inb-q::after{content:'▸';margin-left:auto;color:${quiet};}
.mar-inb-body{display:flex;flex-direction:column;gap:12px;}
.mar-inb-body>div:first-child{display:flex;flex-direction:column;gap:6px;}
.mar-inb-what{font:800 15.5px/1.4 ${nun};}
.mar-inb-prompt{max-width:72ch;font:600 15px/1.5 ${nun};white-space:pre-wrap;overflow-wrap:anywhere;}
.mar-inb-clamp{display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:${INBOX.gate.lines};overflow:hidden;}
.mar-inb .mar-inb-more{align-self:flex-start;min-height:32px;padding:0;background:none;font:800 14px/1.35 ${nun};color:#7A4F00;}
.mar-inb-note{max-width:72ch;font:700 13.5px/1.45 ${nun};color:${quiet};}
.mar-inb-acts{display:flex;flex-wrap:wrap;gap:10px;}
.mar-inb .mar-inb-acts button{min-height:44px;padding:0 20px;border-radius:12px;background:${G.denyBg};font:800 15px/1 ${nun};white-space:nowrap;}
.mar-inb .mar-inb-acts .mar-inb-allow{background:${allow};color:${G.allowInk};}
.mar-inb .mar-inb-acts .mar-inb-go{background:${UI.ink};color:#FFFFFF;}
.mar-inb .mar-inb-acts .mar-inb-facts{margin-left:auto;padding:0 6px;background:none;font-size:14px;color:${quiet};}
.mar-inb-facts::after{content:' ▸';}
.mar-inb-facts[aria-expanded="true"]::after{content:' ▾';}
.mar-inb-acts [aria-disabled="true"]{opacity:.55;cursor:default;}
/* the answers take a press only once the card has stood for armMs: they come up as that ends */
.mar-inb-on [data-gate]{animation:mar-inb-arm ${INBOX.armMs}ms ease-in;}
.mar-hud-instant .mar-inb-on [data-gate]{animation:none;}
@keyframes mar-inb-arm{from{opacity:.35;}70%{opacity:.45;}to{opacity:1;}}
.mar-inb-held{font:800 13.5px/1.4 ${nun};color:#8E2F1F;}
.mar-inb-held:empty,.mar-inb-factline:empty{display:none;}
.mar-inb-factline{display:flex;flex-wrap:wrap;align-items:center;gap:6px 12px;font:700 13.5px/1.4 ${nun};color:${quiet};}
.mar-inb .mar-inb-factline button{min-height:32px;padding:0 10px;border-radius:10px;background:#3B3A5A12;font:800 13.5px/1 ${nun};}
.mar-inb .mar-inb-idle .mar-inb-fold{display:inline-flex;align-items:center;gap:8px;min-height:36px;padding:0 10px 0 6px;border-radius:10px;background:none;text-align:left;font:700 14px/1.3 ${nun};color:${quiet};}
.mar-inb-fold i{flex:none;display:inline-flex;font-style:normal;}
.mar-inb-fold::after{content:'▸';}
.mar-inb-fold[aria-expanded="true"]::after{content:'▾';}
.mar-inb .mar-inb-idle>p{padding:0 10px 4px;font:700 13.5px/1.4 ${nun};color:${quiet};}
.mar-inb-idle li button{display:flex;align-items:center;gap:10px;width:100%;min-height:44px;padding:6px 10px;border-radius:10px;background:none;text-align:left;}
.mar-inb-idle li button>span{flex:1;min-width:0;}
.mar-inb-idle li b{display:block;font:800 14.5px/1.3 ${nun};white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}
.mar-inb-idle li small{display:block;font:700 13px/1.3 ${nun};color:${quiet};white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}
.mar-inb-idle time{flex:none;font:700 13.5px/1.2 ${nun};font-variant-numeric:tabular-nums;color:${quiet};}
.mar-inb-done{display:flex;flex-direction:column;gap:2px;font:700 13.5px/1.4 ${nun};color:${quiet};}
.mar-inb-done h3{padding:0 10px;font:800 13.5px/1.3 ${nun};color:${quiet};}
.mar-inb-done>p,.mar-inb-done>button{padding:4px 10px;}
.mar-inb .mar-inb-done>button{min-height:32px;background:none;text-align:left;border-radius:8px;font:inherit;color:inherit;text-decoration:underline;text-decoration-color:#3B3A5A40;}
@media (hover:hover){.mar-inb-list>li:not(.mar-inb-on)>.mar-inb-head:hover,.mar-inb-q:hover,.mar-inb-idle button:hover,.mar-inb-done>button:hover{background:#3B3A5A14;}.mar-inb-acts button:hover:not([aria-disabled="true"]){filter:brightness(.96);}.mar-inb-acts .mar-inb-allow:hover:not([aria-disabled="true"]),.mar-inb-acts .mar-inb-go:hover{filter:brightness(1.12);}}
/* the narrow card and a phone: the question stands under the title */
@container (max-width:520px){
.mar-inb .mar-inb-head{grid-template-columns:26px minmax(0,1fr) auto;gap:2px 10px;padding:9px 12px;}
.mar-inb-snip{grid-area:2/2/3/4;}
.mar-inb-since{grid-area:1/3;}
.mar-inb-on>.mar-inb-head{gap:8px 10px;padding:12px 14px 2px;}
.mar-inb-on>.mar-inb-head .mar-inb-title{font-size:18px;}
.mar-inb-qs{padding:4px 14px 14px!important;}
}
/* waiting rows on top of the session lists (TASK-633) */
.mar-fdur.mar-fdur-wait{padding:3px 8px;border-radius:999px;background:${G.cardBg};box-shadow:inset 0 0 0 1.5px ${G.bar};font-size:13px;}
`;
