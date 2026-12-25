import { FLEET_TERM } from '../content/fleet.ts';
import { UI } from '../content/palette.ts';
import { SESSION_VIEW } from '../content/session-view.ts';
import { mixHex } from './hud-math.ts';

/** Look of the session view (TASK-721): `fleet-term.ts`, `session-log.ts`. `--acc` = the island accent. */
const C = FLEET_TERM.colors;
const mono = "ui-monospace,'SF Mono',Menlo,monospace";
const nun = "'Nunito',sans-serif";
/** Quiet text: at least 4.5 : 1 on the cream surface. */
const quiet = mixHex(UI.ink, UI.muted, 0.32);
const amber = '#FFF0CC';
const amberInk = '#7A4F00';

export const SESSION_CSS = `
.mar-fterm{position:relative;flex:1;min-height:0;display:flex;flex-direction:column;}
.mar-fterm [hidden]{display:none!important;}
.mar-fterm h3,.mar-fterm h4,.mar-fterm p,.mar-fterm ul,.mar-fterm dl,.mar-fterm dd{margin:0;padding:0;}
.mar-fterm button{border:0;cursor:pointer;color:${UI.ink};}
.mar-ses-head{flex:none;display:flex;flex-direction:column;gap:6px;padding-bottom:7px;}
.mar-ses-id{display:flex;align-items:center;gap:9px;}
.mar-ses-id>div{flex:1;min-width:0;}
.mar-ses-id h3{font:600 16px/1.2 'Fredoka',sans-serif;display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:2;overflow:hidden;overflow-wrap:anywhere;}
.mar-ses-sub{display:flex;align-items:center;gap:5px;margin-top:2px!important;font:700 12px/1.3 ${nun};color:${quiet};white-space:nowrap;}
.mar-ses-sub b{min-width:0;overflow:hidden;text-overflow:ellipsis;font-weight:800;color:${UI.ink};}
.mar-ses-sub i{font-style:normal;}
.mar-term-mark{flex:none;vertical-align:-1.5px;color:${UI.ink};}
.mar-ses-sub .mar-ses-parent{min-width:0;padding:2px 8px;border-radius:999px;background:#3B3A5A12;font:800 12px/1.3 ${nun};overflow:hidden;text-overflow:ellipsis;}
/* what it does now */
.mar-ses-now{padding:7px 10px 8px;border-radius:12px;background:#3B3A5A0B;}
.mar-ses-now[data-w="live"]{box-shadow:inset 3px 0 0 var(--acc,${UI.secondary});padding-left:12px;}
.mar-ses-now[data-w="needs"]{background:${amber};box-shadow:inset 0 0 0 1.5px #E0A21F;}
.mar-ses-now[data-w="done"]{background:${C.resultBg};}
.mar-ses-now[data-w="error"]{background:${C.failBg};}
.mar-ses-l1{display:flex;align-items:center;gap:6px;font:800 13.5px/1.25 ${nun};}
.mar-ses-l1 b{font-weight:800;}
.mar-ses-l1 span{margin-left:auto;flex:none;font:700 11.5px/1.2 ${nun};color:${quiet};}
.mar-ses-now .mar-ses-what{margin-top:3px;font:700 12.5px/1.35 ${nun};display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:2;overflow:hidden;overflow-wrap:anywhere;}
.mar-ses-now[data-w="done"] .mar-ses-what,.mar-ses-now[data-w="error"] .mar-ses-what{-webkit-line-clamp:3;}
.mar-ses-now .mar-ses-mono{font:500 12px/1.4 ${mono};-webkit-line-clamp:1;}
.mar-ses-mono b{font-weight:800;}
.mar-ses-now .mar-ses-wait{margin-top:2px;font:700 12px/1.3 ${nun};color:${quiet};}
.mar-ses-now[data-w="needs"] .mar-ses-wait{color:${amberInk};}
.mar-ses-now .mar-ses-decide{height:28px;margin-top:7px;padding:0 14px;border-radius:999px;background:${UI.ink};color:#FFF;font:800 12.5px/1 ${nun};}
.mar-ses-badge{display:inline-flex;align-items:center;gap:5px;margin-top:6px;padding:3px 9px 3px 6px;border-radius:999px;background:${UI.surface};font:800 11.5px/1.2 ${nun};}
.mar-ses-facts{display:flex;flex-wrap:wrap;gap:2px 14px;padding:0 2px!important;font:700 12px/1.3 ${nun};color:${quiet};font-variant-numeric:tabular-nums;}
.mar-ses-facts b{font-weight:800;color:${UI.ink};}
.mar-ses-lbl{font:700 12px/1.3 ${nun};color:${quiet};padding:0 2px;}
.mar-ses-chain{display:flex;flex-wrap:wrap;align-items:center;gap:5px;}
.mar-ses-chain button{display:inline-flex;align-items:center;gap:5px;height:26px;padding:0 9px 0 4px;border-radius:999px;background:#3B3A5A0F;font:700 12px/1 ${nun};}
.mar-ses-chain button b{font-weight:800;}
.mar-ses-chain .mar-ses-gate{background:${amber};box-shadow:inset 0 0 0 1.5px #E0A21F;}
.mar-ses-disc{flex:none;width:18px;height:18px;border-radius:50%;display:inline-flex;align-items:center;justify-content:center;color:#fff;}
.mar-ses-disc svg{display:block;width:11px;height:11px;}
.mar-ses-out button{display:flex;align-items:baseline;gap:7px;width:100%;padding:3px 2px;background:none;border-radius:8px;text-align:left;font:700 12px/1.3 ${nun};}
.mar-ses-out button b{flex:none;font-weight:800;}
.mar-ses-out button b::after{content:' ▸';color:${quiet};}
.mar-ses-out button[aria-expanded="true"] b::after{content:' ▾';}
.mar-ses-out button span{min-width:0;color:${quiet};white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}
.mar-ses-out ul{list-style:none;max-height:92px;overflow-y:auto;font:500 11.5px/1.6 ${mono};padding:0 2px 0 10px!important;overflow-wrap:anywhere;scrollbar-width:thin;}
/* log */
.mar-lg{position:relative;flex:1;min-height:0;display:flex;border-top:1.5px solid #3B3A5A1C;}
.mar-lg-body{flex:1;min-width:0;overflow-y:auto;overflow-anchor:none;overscroll-behavior:contain;padding:11px 6px 8px 2px;scrollbar-width:thin;scrollbar-color:${UI.muted} transparent;outline:none;-webkit-mask-image:linear-gradient(transparent,#000 11px);mask-image:linear-gradient(transparent,#000 11px);}
.mar-lg-list{list-style:none;margin:0;padding:0;display:flex;flex-direction:column;gap:9px;}
.mar-lg-list>li{font:600 13px/1.45 ${nun};overflow-wrap:anywhere;}
.mar-lg-prompt{padding:7px 10px 8px;border-radius:12px;background:#3B3A5A10;}
.mar-lg-head{display:flex;align-items:center;font:800 11.5px/1.2 ${nun};color:${quiet};margin-bottom:3px;}
.mar-lg time{margin-left:auto;font:700 11.5px/1.2 ${nun};font-variant-numeric:tabular-nums;color:${quiet};}
.mar-lg-prompt p{white-space:pre-wrap;font-weight:700;}
.mar-lg-prompt .mar-lg-clamp{display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:${SESSION_VIEW.promptLines - 2};overflow:hidden;}
.mar-lg-say{padding:0 4px;}
.mar-lg-say .mar-md{font:600 13px/1.45 ${nun};}

.mar-lg-say .mar-md h1,.mar-lg-say .mar-md h2,.mar-lg-say .mar-md h3{font-size:14px;margin:8px 0 3px;}
.mar-lg-say .mar-md>:first-child{margin-top:0;}
.mar-lg-say .mar-md p,.mar-lg-say .mar-md ul,.mar-lg-say .mar-md ol{margin-bottom:5px!important;}
.mar-lg-say .mar-md ul,.mar-lg-say .mar-md ol{padding-left:18px!important;}
.mar-lg-say .mar-md>:last-child{margin-bottom:0!important;}
.mar-lg-tools{padding:1px 0 1px 9px;border-left:2.5px solid #3B3A5A1F;display:flex;flex-direction:column;gap:4px;}
.mar-lg-call{display:flex;flex-direction:column;font:500 11.5px/1.45 ${mono};}
.mar-lg-cmd{display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:2;overflow:hidden;}
.mar-lg-cmd b{font-weight:800;}
.mar-lg-res{color:${quiet};white-space:nowrap;overflow:hidden;text-overflow:ellipsis;padding-left:10px;}
.mar-lg-call[data-fail] .mar-lg-res{color:${C.stderr};font-weight:700;}
.mar-lg-run{display:flex;align-items:baseline;gap:8px;font:700 12px/1.35 ${nun};color:${quiet};}
.mar-lg-run>span{flex:1;min-width:0;}
.mar-lg-run b{font-weight:800;color:${UI.ink};}
.mar-lg-run em{font-style:normal;font-weight:800;color:${C.stderr};}
.mar-lg .mar-lg-fold{flex:none;padding:3px 9px;border-radius:999px;background:#3B3A5A12;font:800 11.5px/1.3 ${nun};}
.mar-lg-prompt .mar-lg-fold{margin-top:5px;background:${UI.surface};}
.mar-lg-list>.mar-lg-end{display:flex;align-items:baseline;gap:8px;padding-bottom:4px;border-bottom:1.5px dashed #3B3A5A2E;font:800 12px/1.4 ${nun};font-variant-numeric:tabular-nums;}
.mar-lg-end>span{min-width:0;color:#2F6B3B;}
.mar-lg-end>span[data-fail]{color:${C.stderr};}
.mar-lg-list>.mar-lg-err{padding:5px 9px;border-radius:9px;background:${C.failBg};font:500 11.5px/1.45 ${mono};color:${C.stderr};}
.mar-lg-list>.mar-lg-note{font:500 11px/1.4 ${mono};color:${quiet};}
/* the block that is being written */
.mar-lg-list>.mar-lg-tip{border-left:3px solid var(--acc,${UI.secondary});padding-left:9px;}
.mar-lg-cut{padding:0 4px 8px!important;font:700 12px/1.35 ${nun};color:${quiet};}
.mar-lg .mar-lg-older{display:block;margin:0 auto 10px;padding:6px 12px;border-radius:999px;background:#3B3A5A12;font:800 12px/1.2 ${nun};}
.mar-lg .mar-lg-pill{position:absolute;left:50%;bottom:8px;transform:translateX(-50%);border-radius:999px;background:${UI.surface};box-shadow:inset 0 0 0 1.5px ${UI.ink},0 3px 10px #3B3A5A33;font:800 12px/1 ${nun};padding:7px 12px;white-space:nowrap;}
.mar-lg .mar-lg-pill.mar-lg-new{background:${UI.ink};color:${UI.surface};}
/* terminal session */
.mar-ses-term{flex:1;min-height:0;overflow-y:auto;overscroll-behavior:contain;border-top:1.5px solid #3B3A5A1C;padding:9px 3px 4px;display:flex;flex-direction:column;gap:9px;scrollbar-width:thin;scrollbar-color:${UI.muted} transparent;}
.mar-ses-ro{font:700 12.5px/1.4 ${nun};color:${quiet};}
.mar-ses-term dl{display:grid;grid-template-columns:auto 1fr;gap:4px 14px;font:700 12.5px/1.35 ${nun};}
.mar-ses-term dt{color:${quiet};}
.mar-ses-term dd{min-width:0;font-weight:800;overflow-wrap:anywhere;}
.mar-ses-term h4{font:800 12.5px/1.3 ${nun};}
.mar-ses-term ul{list-style:none;display:flex;flex-direction:column;gap:5px;}
.mar-ses-term li button{display:flex;align-items:center;gap:8px;width:100%;padding:7px 9px;border-radius:11px;background:#3B3A5A0B;text-align:left;font:700 12.5px/1.3 ${nun};}
.mar-ses-term li button>span:nth-child(2){flex:1;min-width:0;}
.mar-ses-term li b,.mar-ses-term li small{display:block;overflow:hidden;text-overflow:ellipsis;}
.mar-ses-term li b{font-weight:800;white-space:nowrap;}
.mar-ses-term small{font:700 11.5px/1.3 ${nun};color:${quiet};}
.mar-ses-substate{flex:none;display:grid;grid-template-columns:auto auto;align-items:center;gap:0 5px;font:700 11.5px/1.3 ${nun};}
.mar-ses-substate small{grid-column:1 / 3;text-align:right;}
/* prompt box */
.mar-fterm .mar-ses-note{padding:8px 4px;font:700 12.5px/1.4 ${nun};color:${quiet};}
.mar-ses-foot{flex:none;display:flex;flex-wrap:wrap;align-items:flex-end;gap:6px;padding-top:8px;border-top:1.5px solid #3B3A5A1C;}
.mar-ses-state{flex:1 0 100%;padding:0 2px!important;font:700 12px/1.35 ${nun};color:${quiet};overflow-wrap:anywhere;max-height:50px;overflow-y:auto;}
.mar-ses-state:empty{height:0;margin-bottom:-6px;}
.mar-ses-state.mar-ses-warn{color:#9A2F22;font-weight:800;}
.mar-fterm-prompt{flex:1;min-width:0;box-sizing:border-box;height:${FLEET_TERM.promptPx[0]}px;resize:none;border:0;border-radius:12px;background:#3B3A5A0D;padding:10px 12px 8px;font:700 13px/1.4 ${nun};color:${UI.ink};outline:none;}
.mar-fterm-prompt::placeholder{color:${quiet};}
.mar-fterm-prompt:focus-visible{box-shadow:inset 0 0 0 2.5px ${UI.ink};outline:none;}
.mar-fterm-prompt:read-only{opacity:.6;}
.mar-fterm .mar-fterm-go,.mar-fterm .mar-fterm-stop{flex:none;height:${FLEET_TERM.promptPx[0]}px;border-radius:999px;padding:0 14px;font:800 13px/1 ${nun};box-shadow:0 3px 0 #3B3A5A22;}
.mar-fterm .mar-fterm-go{background:var(--acc,${UI.secondary});color:var(--on-acc,#fff);}
.mar-fterm .mar-fterm-go[aria-disabled="true"]{background:#3B3A5A12;color:${quiet};box-shadow:none;cursor:default;}
.mar-fterm .mar-fterm-stop{background:#3B3A5A12;}
.mar-lg:has(>.mar-lg-body:focus-visible),.mar-insp .mar-ses-term:focus-visible{outline:2.5px solid ${UI.ink};outline-offset:-2.5px;border-radius:8px;}
@media (hover:hover){.mar-ses-parent:hover,.mar-ses-chain button:hover,.mar-ses-out button:hover,.mar-lg-fold:hover,.mar-lg-older:hover,.mar-ses-term li button:hover,.mar-fterm-stop:hover{filter:brightness(.94);}}
/* short viewports: the log keeps its room */
@media (max-height:600px){.mar-ses-id h3{-webkit-line-clamp:1;}.mar-ses-head{gap:5px;}}
`;
