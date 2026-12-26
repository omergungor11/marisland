import { FLEET_GATE } from '../content/fleet.ts';
import { UI } from '../content/palette.ts';
import { mixHex } from './hud-math.ts';

/**
 * Session'lar → Zamanlanmış (TASK-733, `board-schedule.ts`): one scrolling column; text wraps instead
 * of being cut. Buttons and fields are the board's own, the focus ring is the inspector's.
 */
const muted = (k: number): string => mixHex(UI.ink, UI.muted, k);
const nun = "'Nunito',sans-serif";
const amber = '#FFF0CC';

export const SCHEDULE_CSS = `
.mar-sch{height:100%;overflow-y:auto;padding:8px 10px 16px;scrollbar-width:thin;scrollbar-color:${UI.muted} transparent;overscroll-behavior:contain;}
.mar-sch h3{margin:0 0 6px;font:600 14.5px/1.2 'Fredoka',sans-serif;}
.mar-sch p,.mar-sch ul,.mar-sch dl,.mar-sch dd{margin:0;padding:0;}
.mar-sch ul{list-style:none;}
.mar-sch-how{height:100%;display:flex;align-items:center;justify-content:center;}
.mar-sch-how .mar-astate{max-width:420px;}
.mar-sch-how .mar-astate p+p{margin-top:8px;}
.mar-sch-how code{overflow-wrap:anywhere;}
.mar-sch-bar{display:flex;flex-wrap:wrap;align-items:center;gap:6px 8px;margin-bottom:8px;}
.mar-sch-used{margin-right:auto;font:800 13px/1.2 ${nun};font-variant-numeric:tabular-nums;}
.mar-sch .mar-sch-add{background:${UI.ink};color:#FFFFFF;}
.mar-sch .mar-sch-resume{background:#FFD277;}
.mar-sch-notes{display:flex;flex-direction:column;gap:6px;}
.mar-sch-notes:not(:empty){margin-bottom:8px;}
.mar-sch-note{padding:8px 12px!important;border-radius:12px;font:700 12.5px/1.35 ${nun};overflow-wrap:anywhere;background:${amber};box-shadow:inset 0 0 0 1.5px #E0A21F;}
.mar-sch-note[data-n="bad"]{background:#E2574C14;box-shadow:none;color:#9A2F22;}
.mar-sch-list{display:flex;flex-direction:column;gap:8px;}
.mar-sch-item{padding:9px 12px 10px 15px;border-radius:14px;background:#FFFFFF;box-shadow:inset 4px 0 0 var(--acc),0 2px 0 #3B3A5A14;}
.mar-sch-morning{--acc:${UI.ink};--on:#FFFFFF;margin-bottom:8px;}
.mar-sch p.mar-sch-about{margin-top:5px;font:600 12px/1.45 ${nun};color:${muted(0.2)};}
.mar-sch-switch[aria-disabled="true"]{opacity:.5;cursor:default;}
.mar-sch p.mar-sch-warn span{overflow-wrap:anywhere;}
.mar-sch-mrow{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:8px;margin-top:8px;}
.mar-sch-mrow .mar-aform-acts{margin:0 0 0 auto;}
.mar-sch-mrow .mar-sch-mtime{flex-direction:row;align-items:center;gap:8px;margin:0;}
.mar-sch-mtime .mar-ainput{width:76px;}
.mar-sch-top{display:flex;align-items:flex-start;gap:10px;}
.mar-sch-main{flex:1;min-width:0;display:flex;flex-direction:column;gap:2px;overflow-wrap:anywhere;}
.mar-sch-main b{font:800 13.5px/1.3 ${nun};}
.mar-sch-meta{font:700 12px/1.35 ${nun};color:${muted(0.3)};}
.mar-sch .mar-asrow-disc{display:inline-block;width:8px;height:8px;}
.mar-sch .mar-sch-switch{flex:none;display:inline-flex;align-items:center;gap:6px;height:26px;border:0;border-radius:999px;padding:0 4px;background:none;font:800 12px/1 ${nun};color:${UI.ink};cursor:pointer;}
.mar-sch-switch i{position:relative;width:34px;height:20px;border-radius:999px;background:${muted(0.55)};}
.mar-sch-switch i::after{content:'';position:absolute;left:3px;top:3px;width:14px;height:14px;border-radius:50%;background:#FFFFFF;transition:transform .15s;}
.mar-sch-switch[aria-checked="true"] i{background:#2F6B3B;}
.mar-sch-switch[aria-checked="true"] i::after{transform:translateX(14px);}
.mar-sch-switch span{min-width:38px;text-align:left;}
.mar-sch-warn{display:flex;flex-wrap:wrap;align-items:center;gap:6px 10px;margin-top:7px!important;padding:6px 8px 6px 10px!important;border-radius:10px;background:${amber};box-shadow:inset 0 0 0 1.5px #E0A21F;font:800 12px/1.35 ${nun};}
.mar-sch-warn span{flex:1 1 180px;}
.mar-sch-facts{display:flex;flex-direction:column;gap:3px;margin-top:6px!important;font:700 12px/1.4 ${nun};}
.mar-sch-facts div{display:flex;gap:8px;}
.mar-sch-facts dt{flex:none;width:50px;color:${muted(0.35)};}
.mar-sch-facts dd{min-width:0;overflow-wrap:anywhere;}
.mar-sch .mar-sch-ses{display:inline;text-align:left;line-height:1.35;}
.mar-sch-ses i{display:inline-block;margin-right:3px;vertical-align:-1px;}
.mar-sch-ses i svg{display:block;width:10px;height:10px;}
.mar-sch-acts{display:flex;flex-wrap:wrap;gap:4px 16px;margin-top:8px;font:800 12.5px/1.6 ${nun};}
.mar-sch-ask{margin-top:9px;padding:10px 12px;border-radius:12px;background:#3B3A5A0D;}
.mar-sch-ask b{font:800 13.5px/1.3 ${nun};}
.mar-sch-ask p{margin-top:4px!important;font:700 12.5px/1.4 ${nun};}
.mar-sch-ask .mar-aform-acts{margin-top:9px;flex-wrap:wrap;}
.mar-sch-form{margin-bottom:10px;padding:10px 12px 12px;border-radius:14px;background:#FFFFFF;box-shadow:inset 0 0 0 1.5px #3B3A5A26,0 2px 0 #3B3A5A14;}
.mar-sch-field{display:flex;flex-direction:column;gap:4px;margin-bottom:8px;min-width:0;}
.mar-sch-field>span{font:800 11.5px/1.2 ${nun};color:${muted(0.3)};}
.mar-sch-form select.mar-ainput{height:35px;padding:0 8px;cursor:pointer;}
.mar-sch-two{display:grid;grid-template-columns:96px minmax(0,1fr);gap:10px;}
.mar-sch-days{display:flex;flex-wrap:wrap;gap:4px;}
.mar-sch-form .mar-aform-acts{flex-wrap:wrap;margin-top:4px;}
.mar-sch-hint{flex:1 1 180px;font:700 11.5px/1.35 ${nun};color:${muted(0.35)};}
.mar-sch .mar-abtn[aria-disabled="true"]{opacity:.5;cursor:default;}
.mar-sch-rules{margin:9px 2px 14px!important;font:700 11.5px/1.45 ${nun};color:${muted(0.35)};}
.mar-sch-log{padding:9px 12px 10px;border-radius:14px;background:#FFFFFF;box-shadow:0 2px 0 #3B3A5A14;font:700 12px/1.4 ${nun};}
.mar-sch-log ul{display:flex;flex-direction:column;gap:6px;}
.mar-sch-log li{display:grid;grid-template-columns:92px minmax(0,1fr);gap:8px;}
.mar-sch-log time{color:${muted(0.35)};font-variant-numeric:tabular-nums;}
.mar-sch-log li div{min-width:0;overflow-wrap:anywhere;}
.mar-sch-log li b{display:block;font-weight:800;}
.mar-sch-log>.mar-alink{margin-top:8px;}
.mar-sch-dot{position:relative;}
.mar-sch-dot::after{content:'';position:absolute;right:-1px;top:-2px;width:8px;height:8px;border-radius:50%;background:${FLEET_GATE.colors.bar};box-shadow:0 0 0 1.5px ${UI.surface};}
.mar-atag.mar-sch-tag{flex:none;padding:2px 7px;background:#4FC3C92E;color:#22686D;}
@media (max-width:480px){.mar-sch-used,.mar-sch-hint{flex:1 0 100%;}}
@media (prefers-reduced-motion:reduce){.mar-sch-switch i::after{transition:none;}}
`;
