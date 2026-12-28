import { FLEET_GATE } from '../content/fleet.ts';
import { UI } from '../content/palette.ts';
import { mixHex } from './hud-math.ts';

/**
 * Ayarlar → Zamanlanmış işler (TASK-733, `board-schedule.ts`): one scrolling column of rows that open.
 * Buttons, fields, facts and folds are `files-styles.ts`.
 */
const muted = (k: number): string => mixHex(UI.ink, UI.muted, k);
const nun = "'Nunito',sans-serif";
const amber = '#FFF0CC';

export const SCHEDULE_CSS = `
.mar-sch{height:100%;overflow-y:auto;padding:8px 10px 16px;scrollbar-width:thin;scrollbar-color:${UI.muted} transparent;overscroll-behavior:contain;}
.mar-sch h3{margin:0 0 6px;font:600 18px/1.3 'Fredoka',sans-serif;}
.mar-sch h4{margin:0 0 10px;font:600 18px/1.3 'Fredoka',sans-serif;}
.mar-sch p,.mar-sch ul,.mar-sch dl,.mar-sch dd{margin:0;padding:0;}
.mar-sch ul{list-style:none;}
.mar-sch-how{height:100%;overflow-y:auto;display:flex;align-items:safe center;justify-content:center;}
.mar-sch-how .mar-astate{max-width:420px;}
.mar-sch-how .mar-astate p+p{margin-top:8px;}
.mar-sch-how code{overflow-wrap:anywhere;}
.mar-sch-bar{display:flex;flex-wrap:wrap;align-items:center;gap:8px 12px;margin-bottom:10px;}
.mar-sch .mar-sch-used{flex:1 1 280px;font:600 14.5px/1.5 ${nun};color:${muted(0.3)};}
.mar-sch-used span{font-weight:800;font-variant-numeric:tabular-nums;}
.mar-sch .mar-sch-resume{background:#FFD277;}
.mar-sch-alerts{display:flex;flex-direction:column;gap:8px;}
.mar-sch-alerts:not(:empty){margin-bottom:14px;}
.mar-sch-alert{padding:12px 16px 14px;border-radius:14px;background:${amber};box-shadow:inset 0 0 0 1.5px #E0A21F;font:600 14.5px/1.5 ${nun};overflow-wrap:anywhere;}
.mar-sch-alert b{font:800 15px/1.4 ${nun};}
.mar-sch-alert .mar-fl-acts{justify-content:flex-start;margin-top:10px;}
.mar-sch-notes{display:flex;flex-direction:column;gap:6px;}
.mar-sch-notes:not(:empty){margin-bottom:8px;}
.mar-sch-note{padding:8px 12px!important;border-radius:12px;font:700 14px/1.35 ${nun};overflow-wrap:anywhere;background:${amber};box-shadow:inset 0 0 0 1.5px #E0A21F;}
.mar-sch-note[data-n="bad"]{background:#E2574C14;box-shadow:none;color:#9A2F22;}
.mar-sch-list{display:flex;flex-direction:column;gap:8px;}
.mar-sch-item{padding:4px 6px;border-radius:14px;background:#FFFFFF;box-shadow:0 2px 0 #3B3A5A14;}
.mar-sch-item .mar-facts{padding:4px 12px 4px 42px;}
.mar-sch-morning{--acc:${UI.ink};--on:#FFFFFF;margin-bottom:8px;}
.mar-sch-switch[aria-disabled="true"]{opacity:.5;cursor:default;}
.mar-sch-mrow{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:8px;margin-top:8px;}
.mar-sch-mrow .mar-fl-acts{margin:0 0 0 auto;}
.mar-sch-mrow .mar-sch-mtime{flex-direction:row;align-items:center;gap:8px;margin:0;}
.mar-sch-mtime .mar-ainput{width:84px;}
.mar-sch-top{display:flex;align-items:flex-start;gap:6px;}
.mar-sch-main{flex:1;min-width:0;display:grid;grid-template-columns:22px minmax(0,1fr);gap:1px 10px;min-height:44px;padding:8px 10px;border:0;border-radius:12px;background:none;color:${UI.ink};text-align:left;cursor:pointer;overflow-wrap:anywhere;}
.mar-sch-main>*{grid-column:2;}
.mar-sch-main>.mar-fl-disc{grid-area:1/1;}
.mar-sch-main[aria-expanded="false"] b,.mar-sch-main[aria-expanded="false"] .mar-sch-meta{display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:2;overflow:hidden;}
@media (hover:hover){.mar-sch-main:hover{background:#3B3A5A0D;}}
.mar-sch-main b{font:800 15px/1.4 ${nun};}
.mar-sch-meta{font:600 14px/1.4 ${nun};color:${muted(0.3)};}
.mar-sch-bad{color:#9A2F22;font-weight:700;}
.mar-sch .mar-asrow-disc{display:inline-block;width:8px;height:8px;}
.mar-sch .mar-sch-switch{flex:none;display:inline-flex;align-items:center;gap:7px;min-height:40px;border:0;border-radius:10px;padding:0 8px;background:none;font:800 14px/1 ${nun};color:${UI.ink};cursor:pointer;}
.mar-sch-switch i{position:relative;width:34px;height:20px;border-radius:999px;background:${muted(0.55)};}
.mar-sch-switch i::after{content:'';position:absolute;left:3px;top:3px;width:14px;height:14px;border-radius:50%;background:#FFFFFF;transition:transform .15s;}
.mar-sch-switch[aria-checked="true"] i{background:#2F6B3B;}
.mar-sch-switch[aria-checked="true"] i::after{transform:translateX(14px);}
.mar-sch-switch span{min-width:44px;text-align:left;}
.mar-sch-warn{margin:4px 10px 8px 42px!important;padding:8px 12px!important;border-radius:10px;background:${amber};font:700 14px/1.45 ${nun};overflow-wrap:anywhere;}
.mar-sch .mar-sch-ses{display:inline;min-height:32px;text-align:left;line-height:1.5;}
.mar-sch-ses i{display:inline-block;margin-right:3px;vertical-align:-1px;}
.mar-sch-ses i svg{display:block;width:10px;height:10px;}
.mar-sch-acts{display:flex;flex-wrap:wrap;gap:8px;padding:8px 10px 10px 42px;}
.mar-sch-ask{margin:6px 10px 10px 42px;padding:12px 14px;border-radius:12px;background:#3B3A5A0D;}
.mar-sch-ask b{font:800 15px/1.3 ${nun};}
.mar-sch-ask p{margin-top:4px!important;font:700 14px/1.4 ${nun};}
.mar-sch-ask .mar-fl-acts{margin-top:10px;}
.mar-sch-form{margin-bottom:12px;padding:14px 16px 16px;border-radius:14px;background:#FFFFFF;box-shadow:inset 0 0 0 1.5px #3B3A5A26,0 2px 0 #3B3A5A14;}
.mar-sch-field{display:flex;flex-direction:column;gap:6px;margin-bottom:14px;min-width:0;}
.mar-sch-field>span{font:800 14px/1.3 ${nun};}
.mar-sch-form select.mar-ainput{height:42px;cursor:pointer;}
.mar-sch-two{display:grid;grid-template-columns:96px minmax(0,1fr);gap:10px;}
.mar-sch-days{display:flex;flex-wrap:wrap;gap:4px;}
.mar-sch-form .mar-fl-acts{margin-top:6px;}
.mar-sch-hint{flex:1 1 180px;font:700 13px/1.35 ${nun};color:${muted(0.35)};}
.mar-set .mar-asf,.mar-rep .mar-asf{min-height:34px;padding:0 13px;font:800 14px/1 ${nun};color:${UI.ink};}
.mar-set .mar-asf[aria-pressed="true"],.mar-rep .mar-asf[aria-pressed="true"]{color:#FFFFFF;}
.mar-set .mar-alink{min-height:32px;}
.mar-sch .mar-sch-rules{margin:0 0 10px;max-width:72ch;font:600 14px/1.5 ${nun};color:${muted(0.3)};}
.mar-sch-log{font:600 14px/1.5 ${nun};}
.mar-sch-list+.mar-fold{margin-top:18px;}
.mar-sch-log+.mar-fold{margin-top:0;}
.mar-sch-log ul{display:flex;flex-direction:column;gap:6px;}
.mar-sch-log li{display:grid;grid-template-columns:104px minmax(0,1fr);gap:10px;}
.mar-sch-log time{color:${muted(0.35)};font-variant-numeric:tabular-nums;}
.mar-sch-log li div{min-width:0;overflow-wrap:anywhere;}
.mar-sch-log li b{display:block;font-weight:800;}
.mar-sch-dot{position:relative;}
.mar-sch-dot::after{content:'';position:absolute;right:-1px;top:-2px;width:8px;height:8px;border-radius:50%;background:${FLEET_GATE.colors.bar};box-shadow:0 0 0 1.5px ${UI.surface};}
.mar-atag.mar-sch-tag{flex:none;padding:2px 7px;background:#4FC3C92E;color:#22686D;}
@media (max-width:480px){.mar-sch-hint{flex:1 0 100%;}.mar-sch-item .mar-facts,.mar-sch-acts{padding-left:10px;}.mar-sch-ask,.mar-sch-warn{margin-left:10px!important;}}
@media (prefers-reduced-motion:reduce){.mar-sch-switch i::after{transition:none;}}
`;
