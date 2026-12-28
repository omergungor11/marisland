import { UI } from '../content/palette.ts';
import { mixHex } from './hud-math.ts';

/** Look of Bugün (TASK-757, `today.ts`): the inbox, then two columns of short rows. */
const nun = "'Nunito',sans-serif";
/** Quiet text: at least 4.5 : 1 on the cream. */
const quiet = mixHex(UI.ink, UI.muted, 0.3);
const bad = '#9A2F22';

export const TODAY_CSS = `
.mar-today{height:100%;}
.mar-td{height:100%;box-sizing:border-box;overflow-y:auto;overscroll-behavior:contain;scrollbar-width:thin;scrollbar-color:${UI.muted} transparent;container-type:inline-size;padding:2px 2px 16px;}
.mar-td[hidden],.mar-td [hidden]{display:none!important;}
.mar-td p,.mar-td ul,.mar-td h3{margin:0;padding:0;}
.mar-td ul{list-style:none;}
.mar-td button{border:0;cursor:pointer;color:${UI.ink};}
.mar-td>.mar-inb{overflow:visible;padding:0;}
.mar-td .mar-inb-none{display:none;}
.mar-td .mar-td-link{margin:0 0 12px;padding:12px 16px;border-radius:14px;background:${mixHex(UI.surface, UI.ink, 0.08)};font:700 15px/1.5 ${nun};}
.mar-td-link code{padding:1px 6px;border-radius:6px;background:#FFFFFF;font:600 14px/1.4 ui-monospace,Menlo,monospace;}
.mar-td .mar-td-calm{margin:0 0 6px;max-width:64ch;font:700 15.5px/1.5 ${nun};color:${quiet};}
.mar-td .mar-td-first{max-width:520px;margin:12vh auto 0;text-align:center;display:flex;flex-direction:column;align-items:center;gap:12px;font:600 16px/1.5 ${nun};}
.mar-td-first h3{font:600 26px/1.2 'Fredoka',sans-serif;}
.mar-td .mar-td-go{min-height:44px;padding:0 20px;border-radius:12px;background:${UI.ink};color:#FFFFFF;font:800 15px/1 ${nun};}
.mar-td-cols{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:20px;margin-top:18px;}
.mar-td-cols h3{margin:0 0 6px;padding:0 10px;border-radius:8px;font:600 19px/1.3 'Fredoka',sans-serif;}
.mar-td-cols li{position:relative;border-radius:12px;}
.mar-td .mar-td-row{display:grid;grid-template-columns:22px minmax(0,1fr) auto;gap:2px 10px;align-items:start;width:100%;min-height:44px;padding:9px 10px;border-radius:12px;background:none;text-align:left;}
.mar-td-disc{grid-area:1/1;width:22px;height:22px;border-radius:50%;display:flex;align-items:center;justify-content:center;color:#FFFFFF;}
.mar-td-disc svg{width:13px;height:13px;display:block;}
.mar-td-row b{grid-area:1/2;min-width:0;font:800 15px/1.4 ${nun};display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:2;overflow:hidden;overflow-wrap:anywhere;}
.mar-td-row time{grid-area:1/3;font:700 13.5px/1.55 ${nun};font-variant-numeric:tabular-nums;color:${quiet};white-space:nowrap;}
.mar-td-line{grid-area:2/2/3/4;font:600 14px/1.4 ${nun};color:${quiet};display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:2;overflow:hidden;overflow-wrap:anywhere;}
.mar-td-line i{font-style:normal;font-weight:800;}
.mar-td-line i::after{content:' ·';}
.mar-td-cut .mar-td-line>span{color:${bad};font-weight:700;}
.mar-td .mar-td-retry{margin:0 10px 9px 42px;min-height:34px;padding:0 14px;border-radius:10px;background:#3B3A5A14;font:800 14px/1 ${nun};}
.mar-td .mar-td-all{min-height:36px;margin:4px 0 0;padding:0 10px;border-radius:10px;background:none;font:800 14px/1 ${nun};text-decoration:underline;text-decoration-color:#3B3A5A55;text-underline-offset:3px;}
.mar-td-none{display:flex;flex-direction:column;align-items:flex-start;gap:10px;padding:4px 10px;font:600 14.5px/1.5 ${nun};color:${quiet};}
.mar-td-none .mar-td-all{margin-left:-10px;}
.mar-td :focus-visible{outline:2.5px solid ${UI.ink};outline-offset:-2px;}
@media (hover:hover){.mar-td .mar-td-row:hover,.mar-td .mar-td-retry:hover,.mar-td .mar-td-all:hover{background:#3B3A5A14;}.mar-td .mar-td-go:hover{filter:brightness(1.25);}}
/* the title is a sentence: on a phone it may take two lines */
.mar-insp-row.mar-insp-wide .mar-insp-title b{white-space:normal;}
@container (max-width:560px){.mar-td-cols{grid-template-columns:minmax(0,1fr);gap:16px;}}
`;
