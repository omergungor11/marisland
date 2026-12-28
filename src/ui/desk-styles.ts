import { DESK } from '../content/desk.ts';
import { UI } from '../content/palette.ts';
import { mixHex } from './hud-math.ts';

/**
 * The fleet's frame (TASK-756): the command card (`command.ts`), the panel with its menu
 * (`inspector.ts`, `board.ts`), the timeline, the terminal strip and the HUD row's place. Boxes come from `deskLayout` as inline
 * styles / CSS variables; this file is the look: cream surface, ink text, island accents.
 */
const L = DESK.layout;
const C = DESK.colors;
const F = DESK.fonts;
const soft = '0 4px 0 #3B3A5A22,0 10px 28px #3B3A5A26';
const mute = (k: number): string => mixHex(UI.ink, UI.muted, k);
const nun = "'Nunito',sans-serif";
/** One keyboard focus ring for both cards, readable on cream, amber and the accents. */
const ring = `outline:2.5px solid ${UI.ink};outline-offset:1.5px;`;

export const DESK_CSS = `
.mar-strip,.mar-insp{position:absolute;background:${UI.surface};color:${UI.ink};border-radius:18px;box-shadow:${soft};opacity:0;visibility:hidden;pointer-events:none;}
.mar-tl{position:relative;}
.mar-strip.mar-tl{position:absolute;z-index:2;}
.mar-insp{z-index:4;}
.mar-hud-on .mar-strip,.mar-hud-on .mar-insp.mar-insp-on{opacity:1;visibility:visible;pointer-events:auto;}
.mar-hud-on.mar-panel-photo .mar-strip,.mar-hud-on.mar-panel-edit .mar-strip,.mar-hud-on.mar-panel-photo .mar-insp,.mar-hud-on.mar-panel-edit .mar-insp{opacity:0;visibility:hidden;pointer-events:none;}
.mar-tl[hidden],.mar-tl [hidden],.mar-insp>[hidden],.mar-insp-nav>[hidden]{display:none!important;}
.mar-tl :focus-visible,.mar-insp button:focus-visible,.mar-insp select:focus-visible,.mar-insp-title:focus-visible{${ring}}
/* TASK-752: the bridge does not know this page: a card says so where the panel would be */
.mar-key{position:absolute;z-index:4;left:50%;top:16px;transform:translateX(-50%);box-sizing:border-box;width:max-content;max-width:min(400px,calc(100% - 24px));padding:6px;background:${UI.surface};border-radius:18px;box-shadow:${soft};visibility:hidden;outline-offset:1.5px;}
.mar-hud-on .mar-key{visibility:visible;pointer-events:auto;}
.mar-key[hidden]{display:none;}
.mar-key:focus{${ring}}
.mar-key .mar-astate{max-width:none;}
.mar-key .mar-astate p+p{margin-top:6px;}
.mar-hud-on.mar-panel-photo .mar-key,.mar-hud-on.mar-panel-edit .mar-key{visibility:hidden;pointer-events:none;}
.mar-hud.mar-nokey .mar-insp.mar-insp-on{opacity:0;visibility:hidden;pointer-events:none;}
@media (max-width:760px){.mar-key{top:78px;}}

/* HUD row with a fleet: where deskLayout puts it; its list and the settings sheet open from it */
.mar-desk .mar-dock{left:var(--mar-bar-l);top:var(--mar-bar-t);bottom:auto;transform:none;max-width:none;flex-wrap:nowrap;gap:${L.bar.gap}px;}
.mar-desk.mar-bar-off .mar-dock,.mar-desk.mar-bar-off .mar-compass,.mar-desk.mar-bar-off .mar-tools,.mar-desk.mar-bar-off .mar-settings{display:none;}
.mar-desk .mar-dock .mar-dial{--d:${L.bar.dial}px;}
.mar-desk .mar-dock .mar-dial-time{font-size:10.5px;letter-spacing:0;}
.mar-desk .mar-dock .mar-dial-icon{width:16px;height:16px;left:-8px;top:calc(var(--d) * -.414 - 8px);}
.mar-desk .mar-dock .mar-dial-icon svg{width:16px;height:16px;}
.mar-desk .mar-dock .mar-tools-btn{width:${L.bar.tools}px;height:${L.bar.h}px;justify-content:center;padding:0 10px;}
.mar-desk .mar-dock .mar-panel-btn{display:none;}
.mar-desk .mar-dial .mar-tip{left:0;transform:none;bottom:auto;top:calc(100% + 8px);z-index:1;}
.mar-desk:not(.mar-bar-low):not(.mar-bar-top):not(.mar-bar-off) .mar-pill.mar-whole{top:${L.bar.under + L.bar.h + 8}px;}
.mar-desk.mar-bar-low .mar-dial .mar-tip{top:auto;bottom:calc(100% + 8px);}
.mar-desk .mar-tools,.mar-desk .mar-sheet{left:var(--mar-bar-l);bottom:auto;top:calc(var(--mar-bar-t) + ${L.bar.h + 8}px);transform:none;}
.mar-desk.mar-bar-top .mar-tools,.mar-desk.mar-bar-top .mar-sheet{left:auto;right:var(--mar-bar-r);}
.mar-desk.mar-bar-low .mar-tools,.mar-desk.mar-bar-low .mar-sheet{top:auto;bottom:calc(var(--mar-bar-b) + 8px);}
.mar-desk.mar-panel-settings .mar-settings{transform:none;}
.mar-hud .mar-compass{right:calc(16px + var(--mar-cshift,0px));}
.mar-badge{position:absolute;right:-3px;top:-3px;min-width:20px;height:20px;padding:0 5px;border-radius:999px;background:${C.mine};box-shadow:0 0 0 2px ${UI.surface};font:800 12px/20px ${nun};color:${UI.ink};}
.mar-badge[hidden]{display:none;}
/* the map says only the island's name: the rest is on its card */
.mar-desk .mar-label-sub{display:none;}
.mar-desk .mar-label-in{height:32px;}

/* command card: what waits, runs and is done, and the text box */
.mar-cmd{position:absolute;z-index:2;display:flex;flex-direction:column;gap:8px;padding:14px 16px;background:${UI.surface};border-radius:20px;box-shadow:${soft};opacity:0;visibility:hidden;pointer-events:none;}
.mar-hud-on .mar-cmd{opacity:1;visibility:visible;pointer-events:auto;}
.mar-cmd[hidden],.mar-hud-on.mar-panel-photo .mar-cmd,.mar-hud-on.mar-panel-edit .mar-cmd{display:none;}
.mar-cmd :focus-visible{${ring}}
.mar-cmd-counts{flex:none;display:flex;gap:8px;}
.mar-hud .mar-cmd-counts button{flex:none;height:40px;border:0;border-radius:12px;padding:0 14px;background:#3B3A5A12;font:800 15px/1 ${nun};font-variant-numeric:tabular-nums;color:${UI.ink};white-space:nowrap;cursor:pointer;}
.mar-hud .mar-cmd-counts .mar-cmd-wait{background:${C.mine};}
.mar-hud .mar-cmd-counts .mar-cmd-open{margin-left:auto;display:flex;align-items:center;gap:8px;background:none;box-shadow:inset 0 0 0 1.5px #3B3A5A33;}
.mar-cmd-aside .mar-cmd-open{display:none!important;}
.mar-cmd-open svg{flex:none;display:block;}
.mar-cmd-box{flex:1;min-height:0;display:grid;grid-template-columns:minmax(0,1fr) auto;grid-template-rows:minmax(0,1fr) auto;align-items:center;gap:0 12px;}
.mar-cmd textarea{grid-column:1/3;box-sizing:border-box;width:100%;height:100%;border:0;border-radius:12px;padding:10px 12px;background:#FFFFFF;box-shadow:inset 0 0 0 1.5px #3B3A5A26;font:700 16px/1.4 ${nun};color:${UI.ink};resize:none;outline:none;scrollbar-width:thin;}
.mar-cmd textarea::placeholder{color:${mute(0.35)};opacity:1;}
.mar-cmd textarea:focus-visible{outline:none;box-shadow:inset 0 0 0 2.5px ${UI.ink};}
.mar-cmd-note{margin:0;padding:0 2px;font:700 14px/1.3 ${nun};color:${mute(0.25)};white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}
.mar-cmd-note.mar-cmd-warn{color:#B3372C;}
.mar-hud .mar-cmd-go{height:40px;margin-top:8px;border:0;border-radius:12px;padding:0 22px;background:${UI.ink};color:#FFFFFF;font:800 15px/1 ${nun};cursor:pointer;}
@media (hover:hover){.mar-hud .mar-cmd button:hover{filter:brightness(.95);}.mar-hud .mar-cmd .mar-cmd-go:hover{filter:brightness(1.25);}}
.mar-cmd-short{padding:12px;}
.mar-cmd-short .mar-cmd-box{grid-template-rows:minmax(0,1fr);}
.mar-cmd-short textarea{grid-column:1;}
.mar-cmd-short .mar-cmd-go{height:44px;margin:0;}
.mar-cmd-short .mar-cmd-note:not(.mar-cmd-warn){position:absolute;width:1px;height:1px;clip-path:inset(50%);}
.mar-cmd-short .mar-cmd-note.mar-cmd-warn{position:absolute;left:12px;bottom:calc(100% + 6px);padding:8px 12px;border-radius:12px;background:${UI.surface};box-shadow:${soft};}
.mar-cmd-phone .mar-cmd-counts{gap:6px;}
.mar-hud .mar-cmd-phone .mar-cmd-counts button{flex:1 1 0;padding:0 4px;font-size:14px;}
.mar-hud .mar-cmd-phone .mar-cmd-counts .mar-cmd-open{flex:0 0 44px;justify-content:center;padding:0;}
.mar-cmd-phone .mar-cmd-open span{display:none;}

/* timeline (İşler) and the terminal strip */
.mar-tl{box-sizing:border-box;padding:0 ${L.padX}px;}
.mar-line{height:100%;overflow-y:auto;padding-top:8px;scrollbar-width:thin;scrollbar-color:${UI.muted} transparent;}
.mar-line .mar-tl{border-radius:14px;background:#FFFFFF66;}
.mar-strip.mar-tl{display:flex;flex-direction:column;}
.mar-strip.mar-tl[hidden]{display:none;}
.mar-strip .mar-tl-head{flex:none;}
.mar-strip .mar-tl-head>b{flex:none;padding:0 4px;font:600 16px/1 'Fredoka',sans-serif;}
.mar-tl.mar-strip .mar-tl-head .mar-strip-x{width:32px;height:32px;padding:0;font:700 20px/1 ${nun};}
.mar-tl button{border:0;cursor:pointer;}
.mar-tl-head{display:flex;align-items:center;gap:6px;height:${L.headH}px;padding-top:3px;}
.mar-tl-sp{flex:1;}
.mar-tl .mar-tl-head button{flex:none;height:28px;border-radius:999px;padding:0 11px;background:#3B3A5A10;font:800 13px/1 ${nun};color:${UI.ink};white-space:nowrap;}
.mar-tl .mar-tl-head .mar-tl-fleet{display:flex;align-items:center;gap:7px;padding:0 9px 0 6px;background:none;}
.mar-tl-fleet b{font:600 15px/1 'Fredoka',sans-serif;}
.mar-tl-fleet span{color:${mute(0.3)};}
.mar-tl-off{min-width:0;font:800 11.5px/1 ${nun};color:#C2413A;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}
.mar-tl-spans{flex:none;display:flex;gap:1px;padding:2px;border-radius:999px;background:#3B3A5A10;}
.mar-tl .mar-tl-head .mar-tl-spans button{height:26px;padding:0 9px;background:none;color:${mute(0.3)};}
.mar-tl .mar-tl-head .mar-tl-spans button[aria-pressed="true"]{background:#fff;color:${UI.ink};box-shadow:0 1px 0 #3B3A5A22;}
.mar-tl .mar-tl-head .mar-tl-spans .mar-tl-cur{color:${UI.ink};text-decoration:underline;text-decoration-thickness:2px;text-underline-offset:3px;}
@media (hover:hover){.mar-tl-head button:hover{filter:brightness(.95);}}
.mar-tl-body{position:relative;margin-top:${L.axisH}px;}
.mar-tl-grid{position:absolute;left:${L.laneHead}px;right:0;top:0;height:calc(100% + 1px);pointer-events:none;}
.mar-tl-grid i{position:absolute;top:0;height:var(--tl-h);border-left:1px solid ${C.grid};}
.mar-tl-grid span{position:absolute;left:0;top:${-L.axisH}px;transform:translateX(-50%);font:700 10.5px/${L.axisH - 2}px ${nun};font-style:normal;font-variant-numeric:tabular-nums;color:${mute(0.3)};white-space:nowrap;}
.mar-tl-grid .mar-tl-now{border-left:2px solid ${C.now};z-index:3;}
.mar-tl-now span{color:${mixHex(C.now, UI.ink, 0.45)};font-weight:800;transform:translateX(calc(-100% + ${DESK.timeline.nowPad}px));}
.mar-tl-lane{position:absolute;left:0;right:0;}
.mar-tl-lhead{position:absolute;left:0;top:0;width:${L.laneHead - 6}px;height:100%;max-height:${L.line.row}px;display:flex;align-items:center;gap:3px;}
.mar-tl .mar-tl-name{flex:1;min-width:0;height:100%;display:flex;align-items:center;gap:6px;padding:0 4px 0 2px;border-radius:8px;background:none;text-align:left;font:${F.name};color:${UI.ink};}
.mar-tl .mar-tl-name b{font-weight:600;white-space:nowrap;}
.mar-tl-disc{flex:none;width:15px;height:15px;border-radius:50%;background:var(--acc);display:inline-flex;align-items:center;justify-content:center;color:#fff;}
.mar-tl-disc svg{width:10px;height:10px;display:block;}
.mar-tl .mar-tl-here .mar-tl-name{background:#3B3A5A12;}
.mar-tl .mar-tl-hid{flex:none;height:14px;padding:0 5px;border-radius:999px;background:#3B3A5A14;font:800 10.5px/14px ${nun};color:${UI.ink};}
.mar-tl .mar-tl-new{flex:none;width:15px;height:15px;padding:0;border-radius:50%;background:none;box-shadow:inset 0 0 0 1.5px ${mute(0.7)};font:800 12px/14px ${nun};color:${mute(0.2)};}
@media (hover:hover){.mar-tl .mar-tl-name:hover,.mar-tl .mar-tl-hid:hover,.mar-tl .mar-tl-new:hover{background:#3B3A5A1C;}}
.mar-tl-track{position:absolute;left:${L.laneHead}px;right:0;top:0;bottom:2px;border-radius:6px;background:${C.track};}
.mar-tl-note{position:absolute;left:8px;top:0;height:100%;display:flex;align-items:center;font:700 11px/1 ${nun};color:${mute(0.35)};white-space:nowrap;}
.mar-tl .mar-tl-bar{position:absolute;padding:0;background:none;border-radius:6px;font:${F.bar};color:${UI.ink};text-align:left;}
.mar-tl-fill{position:absolute;top:0;bottom:0;border-radius:5px;background:var(--fill);box-shadow:inset 0 0 0 1.5px var(--edge);}
.mar-tl-live .mar-tl-fill{border-top-right-radius:0;border-bottom-right-radius:0;}
.mar-tl-cut .mar-tl-fill{border-top-left-radius:0;border-bottom-left-radius:0;-webkit-mask-image:linear-gradient(90deg,#0004,#000 18px);mask-image:linear-gradient(90deg,#0004,#000 18px);}
.mar-tl-bar[data-s="running"] .mar-tl-fill{box-shadow:inset -3px 0 0 var(--edge);}
.mar-tl-bar[data-s="turn"] .mar-tl-fill,.mar-tl-bar[data-s="handoff"] .mar-tl-fill,.mar-tl-bar[data-s="queued"] .mar-tl-fill{box-shadow:none;border:1.5px dashed var(--edge);}
.mar-tl-txt{position:absolute;top:0;bottom:0;display:flex;align-items:center;gap:4px;padding:0 5px;overflow:hidden;white-space:nowrap;}
.mar-tl-txt span{min-width:0;overflow:hidden;text-overflow:ellipsis;line-height:1.3;}
.mar-tl-txt em{flex:none;margin-left:auto;font-style:normal;font-weight:800;font-variant-numeric:tabular-nums;opacity:.72;}
.mar-tl-glyph{flex:none;display:flex;align-items:center;gap:4px;}
.mar-tl-glyph:empty{display:none;}
.mar-tl-glyph svg{width:10px;height:10px;display:block;overflow:visible;}
.mar-tl-glyph .mar-term-mark{width:12px;height:12px;}
.mar-tl-bar[data-at="left"] .mar-tl-txt{justify-content:flex-end;}
.mar-tl-bar[aria-current] .mar-tl-fill{outline:2px solid ${UI.ink};outline-offset:0;}
@media (hover:hover){.mar-tl-bar:hover .mar-tl-fill{filter:brightness(.94);}}
.mar-tl .mar-tl-bar:focus-visible{outline-offset:0;z-index:2;}
.mar-tl-empty{position:absolute;left:${L.laneHead + L.padX}px;right:${L.padX}px;top:${L.headH + L.axisH}px;bottom:${L.padY}px;margin:0;display:flex;align-items:center;justify-content:center;text-align:center;padding:0 16px;font:700 13.5px/1.4 ${nun};color:${mute(0.15)};pointer-events:none;}
.mar-tl-tip{position:absolute;left:0;top:0;z-index:5;width:max-content;max-width:min(320px,100%);display:flex;flex-direction:column;gap:2px;padding:8px 12px 9px 14px;border-radius:12px;background:${UI.surface};
  box-shadow:inset 4px 0 0 var(--acc),${soft};font:700 12px/1.35 ${nun};color:${mute(0.25)};pointer-events:none;opacity:0;visibility:hidden;}
.mar-tl-tip b{font:800 13px/1.3 ${nun};color:${UI.ink};overflow-wrap:anywhere;}
.mar-tl-tiplast{white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}
.mar-tl-tip.mar-tl-tipon{opacity:1;visibility:visible;}

/* the panel */
.mar-insp{display:flex;flex-direction:column;padding:12px 14px 14px;overflow:hidden;}
.mar-insp-nav{flex:none;display:flex;align-items:center;gap:8px;min-height:40px;margin-bottom:10px;}
.mar-insp .mar-insp-btn{flex:none;height:36px;min-width:36px;border:0;border-radius:12px;padding:0 9px;background:#3B3A5A10;display:inline-flex;align-items:center;justify-content:center;gap:6px;font:800 14px/1 ${nun};cursor:pointer;}
.mar-insp .mar-insp-btn svg{display:block;}
@media (hover:hover){.mar-insp .mar-insp-btn:hover{background:#3B3A5A1F;}}
.mar-insp .mar-insp-mode{padding:0 12px 0 10px;}
.mar-insp-disc{flex:none;width:28px;height:28px;border-radius:50%;display:inline-flex;align-items:center;justify-content:center;color:#fff;box-shadow:inset 0 -2px 0 #3B3A5A1F;}
.mar-insp-disc svg{display:block;}
.mar-insp-title{outline:none;border-radius:8px;flex:1;min-width:0;margin:0 0 0 -4px;padding:1px 4px;display:flex;flex-direction:column;gap:3px;font-weight:600;}
.mar-insp-title b{font:600 18px/1.15 'Fredoka',sans-serif;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}
.mar-insp-title span{font:700 13px/1.15 ${nun};color:${mute(0.35)};white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}
.mar-insp-title span:empty{display:none;}
.mar-insp .mar-fleet-new{width:36px;height:36px;font-size:22px;}
.mar-insp .mar-insp-give{flex:none;height:40px;border:0;border-radius:12px;padding:0 18px;background:${UI.ink};color:#FFFFFF;font:800 15px/1 ${nun};cursor:pointer;}
@media (hover:hover){.mar-insp .mar-insp-give:hover{filter:brightness(1.25);}}
.mar-insp .mar-fterm{min-height:150px;}
.mar-insp .mar-fleet{min-height:100px;}
/* full: the menu beside the screens; on a phone a row under them */
.mar-insp.mar-insp-wide{display:grid;grid-template-columns:${L.menu.width}px minmax(0,1fr);grid-template-rows:auto minmax(0,1fr);padding:0;}
.mar-insp-wide .mar-insp-nav{grid-area:1/2;margin:0;padding:16px 18px 10px 20px;}
.mar-insp-wide .mar-insp-title b{font-size:26px;}
.mar-insp-wide .mar-board{grid-area:2/2;padding:0 18px 14px 20px;min-width:0;}
.mar-menu{grid-area:1/1/3/2;box-sizing:border-box;padding:16px 10px 14px;background:${mixHex(UI.surface, UI.ink, 0.06)};}
.mar-menu>div{height:100%;display:flex;flex-direction:column;gap:4px;}
.mar-insp .mar-menu button{position:relative;flex:none;min-height:46px;border:0;border-radius:12px;padding:0 14px;display:flex;align-items:center;justify-content:space-between;gap:8px;background:none;font:800 16px/1.1 ${nun};color:${UI.ink};text-align:left;cursor:pointer;}
.mar-insp .mar-menu button:last-child{margin-top:auto;}
.mar-insp .mar-menu .mar-sch-dot::after{position:static;flex:none;margin:0 6px 0 0;}
@media (hover:hover){.mar-insp .mar-menu button:hover{background:#3B3A5A12;}}
.mar-insp .mar-menu button[aria-selected="true"]{background:${UI.ink};color:#FFFFFF;}
.mar-menu em{min-width:24px;box-sizing:border-box;padding:0 7px;border-radius:9px;background:${C.mine};font:800 14px/24px ${nun};font-style:normal;text-align:center;color:${UI.ink};}
.mar-insp-row.mar-insp-wide{grid-template-columns:minmax(0,1fr);grid-template-rows:auto minmax(0,1fr) ${L.menu.row}px;}
.mar-insp-row.mar-insp-wide .mar-insp-nav{grid-area:1/1;padding:12px 10px 8px 12px;}
.mar-insp-row.mar-insp-wide .mar-insp-title b{font-size:22px;}
.mar-insp-row.mar-insp-wide .mar-board{grid-area:2/1;padding:0 8px 6px;}
.mar-insp-row .mar-menu{grid-area:3/1;padding:8px;}
.mar-insp-row .mar-menu>div{flex-direction:row;gap:2px;}
.mar-insp-row.mar-insp .mar-menu button{flex:1 1 auto;min-height:0;justify-content:center;gap:5px;padding:0 5px;font-size:14px;}
.mar-insp-row.mar-insp .mar-menu button:last-child{margin-top:0;}
.mar-insp-row.mar-insp .mar-menu .mar-sch-dot::after{position:absolute;right:4px;top:4px;margin:0;}
.mar-insp-row .mar-menu em{min-width:20px;padding:0 5px;font:800 13px/20px ${nun};}
/* second row of a section */
.mar-sub{display:flex;flex-wrap:wrap;gap:4px;padding:3px;border-radius:14px;background:#3B3A5A10;}
.mar-insp .mar-sub button{height:34px;border:0;border-radius:11px;padding:0 14px;background:none;font:800 14px/1 ${nun};color:${mute(0.15)};white-space:nowrap;cursor:pointer;}
.mar-insp .mar-sub button[aria-pressed="true"]{background:#FFFFFF;color:${UI.ink};box-shadow:0 1.5px 0 #3B3A5A26;}
.mar-insp-row.mar-insp .mar-sub button{padding:0 10px;}
/* Bugün: the inbox, today's board under it without the column that says the same */
.mar-today{height:100%;overflow-y:auto;overscroll-behavior:contain;scrollbar-width:thin;scrollbar-color:${UI.muted} transparent;}
.mar-today>.mar-inb{overflow:visible;padding:2px 2px 12px;}
.mar-today>.mar-jobs,.mar-today .mar-jobs-list{height:auto;}
.mar-today .mar-jobs-cols{grid-template-columns:repeat(2,minmax(0,1fr));}
.mar-today .mar-jobs-scroll{overflow:visible;}
.mar-today .mar-jobs-col[data-col="waiting"]{display:none;}
.mar-today:has(.mar-jobs-list[hidden])>.mar-inb{display:none;}
.mar-hud .mar-insp-wide .mar-admin-body{border-top:0;}
`;
