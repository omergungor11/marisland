import { FLEET_GATE } from '../content/fleet.ts';
import { UI } from '../content/palette.ts';
import { mixHex } from './hud-math.ts';

/**
 * Dosyalar → the report (TASK-732, `board-report.ts`): one scrolling column of cards, two or more wide
 * where there is room. Text wraps instead of being cut; a bar always has its number beside it.
 * The focus ring is the inspector's (`desk-styles.ts`).
 */
const muted = (k: number): string => mixHex(UI.ink, UI.muted, k);
const nun = "'Nunito',sans-serif";

export const REPORT_CSS = `
.mar-rep-isle{height:36px;max-width:170px;padding:0 10px;border:0;border-radius:999px;background:#3B3A5A10;font:800 14px/1 ${nun};color:${UI.ink};cursor:pointer;}
.mar-rep-bar{display:flex;flex-wrap:wrap;align-items:center;gap:6px 10px;margin-bottom:8px;}
.mar-rep-grp{display:flex;align-items:center;gap:3px;}
.mar-rep-nav b{font:600 16px/1.2 'Fredoka',sans-serif;text-align:center;min-width:120px;}
.mar-rep .mar-rep-nav button{min-width:36px;padding:0;justify-content:center;font-size:18px;}
.mar-rep-nav button[aria-disabled="true"]{opacity:.35;cursor:default;}
.mar-rep-export{margin-left:auto;flex-wrap:wrap;justify-content:flex-end;}
.mar-rep-said{font:800 13px/1.2 ${nun};color:${muted(0.25)};}
.mar-rep .mar-rep-tiles{display:grid;grid-template-columns:repeat(auto-fit,minmax(100px,1fr));gap:8px;margin:0 0 10px;}
.mar-rep .mar-rep-bar{margin-bottom:10px;}
.mar-rep .mar-atag{font-size:13px;}
.mar-rep-tile{display:flex;flex-direction:column;gap:2px;padding:10px 14px;border-radius:12px;background:#FFFFFF;box-shadow:0 2px 0 #3B3A5A14;}
.mar-rep-tile dt{font:800 13px/1.2 ${nun};color:${muted(0.4)};}
.mar-rep-tile dd{margin:0;font:600 24px/1.15 'Fredoka',sans-serif;font-variant-numeric:tabular-nums;}
.mar-rep-tile dd.mar-rep-was{font:700 13px/1.25 ${nun};color:${muted(0.4)};}
.mar-rep-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,300px),1fr));gap:10px;align-items:start;}
.mar-rep-grid>div{display:flex;flex-direction:column;gap:10px;min-width:0;}
.mar-rep-grid+.mar-rep-grid{margin-top:10px;}
.mar-rep-card{min-width:0;padding:8px 10px 10px;border-radius:14px;background:#FFFFFF;box-shadow:0 2px 0 #3B3A5A14;}
.mar-rep-wide{grid-column:1 / -1;}
.mar-rep .mar-rep-card h3{margin:0 0 6px;font:600 17px/1.3 'Fredoka',sans-serif;}
.mar-rep-card h3 em{font:800 13px/1 ${nun};font-style:normal;color:${muted(0.45)};margin-left:4px;}
.mar-rep-card ul{list-style:none;margin:0;padding:0;display:flex;flex-direction:column;gap:1px;}
.mar-rep-hint{margin:6px 0 0;font:700 13px/1.35 ${nun};color:${muted(0.4)};}
.mar-rep-empty{margin:4px 0 10px;font:800 15px/1.35 ${nun};}
.mar-rep-notes{margin:10px 2px 0;font:700 13px/1.4 ${nun};color:${muted(0.35)};}
/* chart: one button per day */
.mar-rep-days{display:flex;align-items:stretch;gap:3px;}
.mar-rep-day{flex:1 1 0;min-width:0;display:flex;flex-direction:column;align-items:center;gap:2px;padding:3px 1px 4px;border:1.5px solid transparent;border-radius:10px;background:none;cursor:pointer;color:${UI.ink};text-align:center;}
.mar-rep-day em{min-height:13px;font:800 13px/13px ${nun};font-style:normal;font-variant-numeric:tabular-nums;white-space:nowrap;}
.mar-rep-col{display:flex;align-items:flex-end;justify-content:center;width:100%;height:54px;border-bottom:2px solid #3B3A5A33;}
.mar-rep-col i{width:64%;max-width:34px;border-radius:5px 5px 0 0;background:${UI.secondary};box-shadow:inset 0 0 0 1.5px #3B3A5A40;}
.mar-rep-day b{font:800 13px/1.2 ${nun};}
.mar-rep-day small{font:700 13px/1.2 ${nun};color:${muted(0.4)};}
.mar-rep-day[aria-pressed="true"]{background:#3B3A5A10;border-color:${UI.ink};}
.mar-rep-day[aria-pressed="true"] b{text-decoration:underline;text-decoration-thickness:2px;text-underline-offset:2px;}
.mar-rep-part .mar-rep-col{border:1.5px dashed ${muted(0.45)};border-bottom-width:2px;border-radius:6px 6px 0 0;}
@media (hover:hover){.mar-rep-day:hover{background:#3B3A5A0D;}}
/* tables */
.mar-rep-table{width:100%;table-layout:fixed;border-collapse:collapse;font:800 13.5px/1.3 ${nun};font-variant-numeric:tabular-nums;}
.mar-rep-table th,.mar-rep-table td{padding:3px 3px;text-align:right;vertical-align:top;overflow-wrap:anywhere;border-bottom:1.5px solid #3B3A5A0F;}
.mar-rep-table th:first-child{text-align:left;}
.mar-rep-table thead th{font-size:13px;padding-inline:1px;white-space:nowrap;color:${muted(0.4)};}
.mar-rep-isles th:first-child{width:28%;}
.mar-rep-isles th:nth-child(2){width:22%;}
.mar-rep-isles th:last-child{width:19%;}
.mar-rep-projects th:first-child{width:38%;}
.mar-rep-meter{display:block;height:5px;margin-top:2px;border-radius:3px;background:#3B3A5A0F;overflow:hidden;}
.mar-rep-meter i{display:block;height:100%;border-radius:3px;background:${UI.secondary};}
.mar-rep-link{display:inline-flex;align-items:center;gap:6px;max-width:100%;min-height:32px;border:0;border-radius:6px;padding:0 2px;background:none;font:800 14px/1.35 ${nun};color:${UI.ink};cursor:pointer;text-align:left;}
.mar-rep-link span{min-width:0;border-bottom:1.5px solid #4FC3C980;}
.mar-rep-more{margin-top:4px;padding:0 6px;text-decoration:underline;text-decoration-color:#3B3A5A55;text-underline-offset:3px;}
/* session rows */
.mar-rep-row{display:flex;align-items:flex-start;gap:8px;width:100%;min-height:40px;border:0;border-radius:10px;padding:6px 6px;background:none;cursor:pointer;color:${UI.ink};text-align:left;}
@media (hover:hover){.mar-rep-row:hover{background:#3B3A5A0A;}}
.mar-rep-state{flex:none;display:inline-flex;margin-top:2px;}
.mar-rep-main{flex:1;min-width:0;display:flex;flex-direction:column;gap:1px;overflow-wrap:anywhere;}
.mar-rep-main b{font:800 14px/1.3 ${nun};}
.mar-rep-sum{font:600 13px/1.35 ${nun};color:${muted(0.25)};}
.mar-rep-nosum{color:${muted(0.55)};}
.mar-rep-side{flex:none;display:flex;flex-direction:column;align-items:flex-end;gap:2px;font:700 13px/1.3 ${nun};color:${muted(0.35)};font-variant-numeric:tabular-nums;white-space:nowrap;}
.mar-rep-side .mar-asrow-disc,.mar-rep-link .mar-asrow-disc{display:inline-block;width:8px;height:8px;}
.mar-rep-tile[data-tile="failed"] dd:not(.mar-rep-was){border-bottom:3px solid ${FLEET_GATE.colors.bar};align-self:flex-start;}
`;
