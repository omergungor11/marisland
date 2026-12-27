import { DESK } from '../content/desk.ts';
import { UI } from '../content/palette.ts';
import { mixHex } from './hud-math.ts';

/**
 * Panel v2 (TASK-720): the timeline dock (`timeline-dock.ts`), the inspector card (`inspector.ts`)
 * and the HUD row's place while the dock is on screen. Boxes come from `deskLayout` as inline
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
.mar-tl,.mar-insp{position:absolute;background:${UI.surface};color:${UI.ink};border-radius:18px;box-shadow:${soft};opacity:0;visibility:hidden;pointer-events:none;}
.mar-tl{z-index:2;transition:opacity .2s;}
.mar-insp{z-index:4;}
.mar-hud-on .mar-tl,.mar-hud-on .mar-insp.mar-insp-on{opacity:1;visibility:visible;pointer-events:auto;}
.mar-hud-on.mar-panel-photo .mar-tl,.mar-hud-on.mar-panel-edit .mar-tl,.mar-hud-on.mar-panel-photo .mar-insp,.mar-hud-on.mar-panel-edit .mar-insp{opacity:0;visibility:hidden;pointer-events:none;}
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
@media (max-width:760px){.mar-key{top:56px;}}

/* HUD row over the dock: top left under the wordmark, wraps into the free width */
.mar-desk .mar-dock{left:${L.bar.left}px;top:${L.bar.top}px;bottom:auto;transform:none;width:var(--mar-bar-w);max-width:none;gap:${L.bar.gap}px;justify-content:flex-start;}
.mar-desk .mar-dock .mar-dial{--d:${L.bar.dial}px;}
.mar-desk .mar-dock .mar-dial-time{font-size:10.5px;letter-spacing:0;}
.mar-desk .mar-dock .mar-dial-icon{width:16px;height:16px;left:-8px;top:calc(var(--d) * -.414 - 8px);}
.mar-desk .mar-dock .mar-dial-icon svg{width:16px;height:16px;}
.mar-desk .mar-dock .mar-btn{width:${L.bar.btn}px;height:${L.bar.btn}px;}
.mar-desk .mar-dock .mar-btn>svg{width:21px;height:21px;}
.mar-desk .mar-dock .mar-tip{bottom:auto;top:calc(100% + 8px);z-index:1;}
.mar-desk .mar-dial .mar-tip,.mar-desk .mar-btn[data-action="weather"] .mar-tip{left:0;transform:none;}
.mar-desk .mar-sheet{left:${L.bar.left}px;bottom:auto;top:calc(var(--mar-bar-b) + 10px);transform-origin:0 0;transform:translateY(-8px) scale(.97);}
.mar-desk.mar-panel-settings .mar-settings{transform:none;}
.mar-hud .mar-compass{right:calc(16px + var(--mar-cshift,0px));}
.mar-insp-sheet .mar-compass{visibility:hidden;}
.mar-badge{position:absolute;right:-3px;top:-3px;min-width:20px;height:20px;padding:0 5px;border-radius:999px;background:${C.mine};box-shadow:0 0 0 2px ${UI.surface};font:800 12px/20px ${nun};color:${UI.ink};}
.mar-badge[hidden],.mar-desk .mar-badge{display:none;}

/* timeline dock */
.mar-tl{padding:0 ${L.padX}px;}
.mar-tl button{border:0;cursor:pointer;}
.mar-tl-head{display:flex;align-items:center;gap:6px;height:${L.headH}px;padding-top:3px;}
.mar-tl-sp{flex:1;}
.mar-tl .mar-tl-head button{flex:none;height:22px;border-radius:999px;padding:0 9px;background:#3B3A5A10;font:800 11.5px/1 ${nun};color:${UI.ink};white-space:nowrap;}
.mar-tl .mar-tl-head .mar-tl-fleet{display:flex;align-items:center;gap:7px;padding:0 9px 0 6px;background:none;}
.mar-tl-fleet b{font:600 15px/1 'Fredoka',sans-serif;}
.mar-tl-fleet span{color:${mute(0.3)};}
.mar-tl .mar-tl-head .mar-tl-wait{background:${C.mine};box-shadow:0 2px 0 ${C.mineEdge};}
.mar-tl-off{min-width:0;font:800 11.5px/1 ${nun};color:#C2413A;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}
.mar-tl-spans{flex:none;display:flex;gap:1px;padding:2px;border-radius:999px;background:#3B3A5A10;}
.mar-tl .mar-tl-head .mar-tl-spans button{height:19px;padding:0 7px;background:none;color:${mute(0.3)};}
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
.mar-tl-lhead{position:absolute;left:0;top:0;width:${L.laneHead - 6}px;height:100%;max-height:${L.rows[2].row}px;display:flex;align-items:center;gap:3px;}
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

/* inspector */
.mar-insp{display:flex;flex-direction:column;padding:8px 10px 10px;overflow:hidden;}
.mar-insp-nav{flex:none;display:flex;align-items:center;gap:6px;height:36px;margin-bottom:6px;}
.mar-insp .mar-insp-btn{flex:none;height:30px;min-width:30px;border:0;border-radius:999px;padding:0 7px;background:#3B3A5A10;display:inline-flex;align-items:center;justify-content:center;gap:5px;font:800 12.5px/1 ${nun};cursor:pointer;}
.mar-insp .mar-insp-btn svg{display:block;}
@media (hover:hover){.mar-insp .mar-insp-btn:hover{background:#3B3A5A1F;}}
.mar-insp .mar-insp-mode{padding:0 11px 0 9px;}
.mar-insp-disc{flex:none;width:28px;height:28px;border-radius:50%;display:inline-flex;align-items:center;justify-content:center;color:#fff;box-shadow:inset 0 -2px 0 #3B3A5A1F;}
.mar-insp-disc svg{display:block;}
.mar-insp-title{outline:none;border-radius:8px;flex:1;min-width:0;margin:0 0 0 -4px;padding:1px 4px;display:flex;flex-direction:column;gap:2px;font-weight:600;}
.mar-insp-title b{font:600 17px/1.1 'Fredoka',sans-serif;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}
.mar-insp-title span{font:700 11.5px/1.15 ${nun};color:${mute(0.35)};white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}
.mar-insp-title span:empty{display:none;}
.mar-insp .mar-insp-wait{flex:none;display:flex;align-items:center;justify-content:space-between;gap:8px;height:30px;margin-bottom:8px;border:0;border-radius:10px;padding:0 8px 0 12px;background:${C.mine};color:${UI.ink};font:800 13px/1 ${nun};cursor:pointer;}
.mar-insp-wait b{font-weight:800;}
.mar-insp-wait span{display:inline-flex;align-items:center;gap:2px;}
@media (hover:hover){.mar-insp .mar-insp-wait:hover{filter:brightness(.96);}}
@media (min-width:${L.minWidth}px){.mar-insp.mar-insp-wide .mar-insp-wait{position:absolute;top:11px;right:138px;gap:18px;margin:0;}}
.mar-insp .mar-fterm{min-height:150px;}
.mar-insp .mar-fleet{min-height:100px;}
`;
