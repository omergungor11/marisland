import { UI } from '../content/palette.ts';
import { mixHex } from './hud-math.ts';

/**
 * Look of Dosyalar and of what its views share with Ayarlar (TASK-760): the rows, sizes and way back of
 * Bugün (`today-styles.ts`). Text is never under 13 px, a target never under 32 px.
 */
const nun = "'Nunito',sans-serif";
const mono = "ui-monospace,'SF Mono',Menlo,monospace";
/** Quiet text: at least 4.5 : 1 on the cream. */
const quiet = mixHex(UI.ink, UI.muted, 0.3);
const bad = '#9A2F22';
const amber = '#FFF0CC';
const scroll = `overflow-y:auto;overscroll-behavior:contain;scrollbar-width:thin;scrollbar-color:${UI.muted} transparent;`;

export const FILES_CSS = `
.mar-fl{height:100%;container-type:inline-size;}
.mar-fl[hidden],.mar-fl [hidden]{display:none!important;}
.mar-fl p,.mar-fl ul,.mar-fl h3,.mar-fl h4,.mar-fl dl,.mar-fl dd{margin:0;padding:0;}
.mar-fl ul{list-style:none;}
.mar-fl-list{height:100%;box-sizing:border-box;padding:2px 2px 16px;${scroll}}
.mar-fl-top{display:flex;align-items:flex-start;gap:12px;padding:0 10px 10px;}
.mar-fl-top p{flex:1;font:600 14.5px/1.5 ${nun};color:${quiet};}
.mar-fl-find{position:sticky;top:-2px;z-index:2;display:grid;grid-template-columns:minmax(0,1fr) auto;gap:8px;padding:4px 10px 10px;background:${UI.surface};}
.mar-fl-search,.mar-fl-owner{box-sizing:border-box;height:42px;border:0;border-radius:12px;background:#3B3A5A10;font:700 15px/1 ${nun};color:${UI.ink};outline:none;}
.mar-fl-search{min-width:0;padding:0 14px;-webkit-appearance:none;appearance:none;cursor:text;}
.mar-fl-search::placeholder{color:${quiet};}
.mar-fl-owner{max-width:190px;padding:0 10px;font-size:14px;color:${quiet};cursor:pointer;}
.mar-fl-owner.mar-fl-on{background:${UI.ink};color:#FFFFFF;}
.mar-fl-kinds{grid-column:1 / -1;display:flex;flex-wrap:wrap;gap:6px;}
.mar-fl-kinds button{display:inline-flex;align-items:center;gap:6px;min-height:36px;padding:0 13px;border:0;border-radius:999px;background:#3B3A5A10;font:800 14px/1 ${nun};color:${UI.ink};cursor:pointer;}
.mar-fl-kinds em{font:700 13px/1 ${nun};font-variant-numeric:tabular-nums;color:${quiet};}
.mar-fl-kinds em:empty{display:none;}
.mar-fl-kinds button[aria-pressed="true"]{background:${UI.ink};color:#FFFFFF;}
.mar-fl-kinds button[aria-pressed="true"] em{color:#FFFFFFCC;}
.mar-fl-top .mar-fl-btn{flex:none;}
.mar-fl .mar-fl-what{padding:0 10px 8px;max-width:64ch;font:600 14px/1.5 ${nun};color:${quiet};}
.mar-fl-off{display:flex;flex-wrap:wrap;align-items:center;gap:10px 14px;margin:0 10px 12px;padding:12px 16px;border-radius:14px;background:${amber};font:700 14.5px/1.5 ${nun};}
.mar-fl-off>div{flex:1 1 260px;}
.mar-fl-row{display:grid;grid-template-columns:22px minmax(0,1fr) auto;gap:2px 10px;align-items:start;width:100%;min-height:44px;padding:9px 10px;border:0;border-radius:12px;background:none;color:${UI.ink};text-align:left;cursor:pointer;}
.mar-fl-disc{grid-area:1/1;flex:none;width:22px;height:22px;border-radius:50%;display:flex;align-items:center;justify-content:center;background:${quiet};color:#FFFFFF;}
.mar-fl-disc svg{width:13px;height:13px;display:block;}
.mar-fl-row b{grid-area:1/2;min-width:0;font:800 15px/1.4 ${nun};display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:2;overflow:hidden;overflow-wrap:anywhere;}
.mar-fl-row time{grid-area:1/3;font:700 13.5px/1.55 ${nun};font-variant-numeric:tabular-nums;color:${quiet};white-space:nowrap;}
.mar-fl-line{grid-area:2/2/3/4;font:600 14px/1.4 ${nun};color:${quiet};display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:2;overflow:hidden;overflow-wrap:anywhere;}
.mar-fl-line i{font-style:normal;font-weight:800;}
.mar-fl-line i:not(:last-child)::after{content:' ·';}
.mar-fl-cut .mar-fl-line>span{color:${bad};font-weight:700;}
.mar-fl-hits{display:flex;flex-direction:column;align-items:flex-start;gap:2px;margin:0 10px 8px 42px;}
.mar-fl-hits:empty{display:none;}
.mar-fl-hits button{max-width:100%;min-height:32px;padding:5px 10px;border:0;border-radius:8px;background:#3B3A5A0A;font:600 14px/1.45 ${nun};color:${UI.ink};text-align:left;cursor:pointer;overflow-wrap:anywhere;}
.mar-fl-hits small{padding:2px 10px;font:700 13px/1.4 ${nun};color:${quiet};}
.mar-fl-none{display:flex;flex-direction:column;align-items:flex-start;gap:10px;padding:14px 10px;font:600 15px/1.5 ${nun};color:${quiet};}
.mar-fl-none h4{font:600 19px/1.3 'Fredoka',sans-serif;color:${UI.ink};}
.mar-fl :focus-visible,.mar-set :focus-visible{outline:2.5px solid ${UI.ink};outline-offset:-2px;}
/* shared with the views and with Ayarlar */
.mar-fl-btn{display:inline-flex;align-items:center;justify-content:center;min-height:36px;padding:0 14px;border:0;border-radius:10px;background:#3B3A5A14;font:800 14px/1.2 ${nun};color:${UI.ink};cursor:pointer;}
.mar-fl-btn.mar-fl-go{min-height:40px;padding:0 18px;background:${UI.ink};color:#FFFFFF;}
.mar-fl-btn.mar-fl-danger{background:#B83A32;color:#FFFFFF;}
.mar-fl-btn:disabled,.mar-fl-btn[aria-disabled="true"]{opacity:.5;cursor:default;}
.mar-fl-link{min-height:36px;padding:0 10px;border:0;border-radius:10px;background:none;font:800 14px/1 ${nun};color:${UI.ink};cursor:pointer;text-decoration:underline;text-decoration-color:#3B3A5A55;text-underline-offset:3px;}
.mar-fl-say{font:600 14.5px/1.5 ${nun};color:${quiet};}
.mar-fl-acts{display:flex;flex-wrap:wrap;align-items:center;justify-content:flex-end;gap:8px;}
.mar-fl-form{display:flex;flex-direction:column;gap:12px;padding:14px 16px 16px;border-radius:14px;background:#FFFFFF;box-shadow:0 2px 0 #3B3A5A14;font:600 14px/1.5 ${nun};}
.mar-fl-form h4,.mar-fl-body h4{font:600 18px/1.3 'Fredoka',sans-serif;}
.mar-fl-field{display:flex;flex-direction:column;gap:6px;min-width:0;}
.mar-fl-field>span{font:800 14px/1.3 ${nun};}
.mar-fl-hint{flex:1 1 200px;font:600 13.5px/1.4 ${nun};color:${quiet};}
.mar-fl .mar-aerr,.mar-set .mar-aerr{flex:none;font:700 14px/1.4 ${nun};color:${bad};}
.mar-fl .mar-aprompt,.mar-fl .mar-ainput,.mar-set .mar-aprompt,.mar-set .mar-ainput{box-sizing:border-box;min-height:40px;padding:9px 12px;font:600 15px/1.45 ${nun};}
.mar-fl .mar-aisles,.mar-set .mar-aisles{gap:6px;}
.mar-fl .mar-aisle,.mar-set .mar-aisle{min-height:34px;padding:0 13px;font:800 14px/1 ${nun};}
.mar-fold{margin-top:16px;border-top:1.5px solid #3B3A5A1A;font:600 14px/1.5 ${nun};}
.mar-fold>summary{display:flex;align-items:center;gap:7px;min-height:42px;font:800 14px/1 ${nun};color:${quiet};cursor:pointer;list-style:none;}
.mar-fold>summary::-webkit-details-marker{display:none;}
.mar-fold>summary::before{content:'';width:7px;height:7px;margin:0 3px;border:solid currentColor;border-width:0 2px 2px 0;transform:rotate(-45deg);}
.mar-fold[open]>summary::before{transform:rotate(45deg) translate(-1px,-1px);}
.mar-facts{display:flex;flex-direction:column;gap:6px;margin:0;font:600 14px/1.5 ${nun};}
.mar-facts div{display:grid;grid-template-columns:110px minmax(0,1fr);gap:10px;}
.mar-facts dt{color:${quiet};}
.mar-facts dd{margin:0;overflow-wrap:anywhere;}
.mar-facts code{font:500 13.5px/1.5 ${mono};}
/* an opened one */
.mar-fl-open{height:100%;display:flex;flex-direction:column;align-items:flex-start;}
.mar-fl-back{flex:none;max-width:100%;min-height:36px;margin:2px 10px 0;padding:0 14px;border:0;border-radius:10px;background:#3B3A5A14;font:800 14px/1.2 ${nun};color:${UI.ink};cursor:pointer;}
.mar-fl-open>h3{flex:none;margin:10px 10px 8px!important;font:600 22px/1.25 'Fredoka',sans-serif;overflow-wrap:anywhere;outline:none;}
.mar-fl-body{flex:1;min-height:0;width:100%;}
.mar-fl-body>*{height:100%;box-sizing:border-box;padding:0 10px 20px;${scroll}}
.mar-doc-meta{font:700 14px/1.5 ${nun};color:${quiet};}
.mar-fl .mar-doc-about{margin-top:4px;max-width:72ch;font:600 15px/1.5 ${nun};}
.mar-fl .mar-doc-stale{margin-top:8px;padding:8px 12px;border-radius:10px;background:${amber};font:700 14px/1.45 ${nun};}
.mar-doc{position:relative;}
.mar-doc header{padding-bottom:14px;}
.mar-fl .mar-doc .mar-md{max-width:76ch;font:600 15px/1.6 ${nun};}
.mar-fl .mar-md p{margin:0 0 10px;}
.mar-fl .mar-md ul,.mar-fl .mar-md ol{margin:0 0 10px;padding-left:22px;list-style:revert;}
.mar-fl .mar-md :is(h1,h2,h3,h4,h5,h6){margin:18px 0 8px;font:600 17px/1.3 'Fredoka',sans-serif;}
.mar-fl .mar-md h1{font-size:20px;}
.mar-fl .mar-md>:first-child{margin-top:0;}
.mar-fl .mar-md code,.mar-fl .mar-doc pre code{font:500 13.5px/1.55 ${mono};}
.mar-fl .mar-md table{font-size:14px;}
/* a brand */
.mar-fl .mar-brand h4{margin:0 0 6px;}
.mar-fl .mar-brand-jobs h4{margin-top:18px;}
.mar-fl .mar-brand .mar-stu-what{max-width:76ch;margin:0 0 10px;}
/* a project */
.mar-pj{display:flex;flex-direction:column;gap:16px;}
.mar-pj>*{flex:none;}
.mar-fl .mar-pj-note{max-width:72ch;font:600 15px/1.5 ${nun};}
.mar-fl .mar-pj-said{padding:10px 14px;border-radius:12px;background:#2F6B3B1C;font:700 14px/1.45 ${nun};color:#24552E;}
.mar-fl .mar-pj-said.mar-pj-bad{background:#E2574C14;color:${bad};}
.mar-pj-jobs{display:flex;flex-direction:column;gap:14px;}
.mar-pj-jobs h4,.mar-pj-brand h4{margin-bottom:4px!important;}
.mar-pj-jobs ul{margin:0 -10px;}
.mar-pj-jobs .mar-fl-link{margin-left:-10px;}
.mar-pj-brand{display:flex;flex-direction:column;gap:8px;}
.mar-pj-pick{display:flex;flex-wrap:wrap;gap:8px;}
.mar-pj-pick select{width:auto;min-width:200px;cursor:pointer;}
.mar-pj .mar-fold{margin-top:0;}
.mar-pj-rm{display:flex;flex-direction:column;align-items:flex-start;gap:10px;margin-top:14px;}
.mar-pj-add{padding:0 10px 14px;}
@media (hover:hover){.mar-fl-row:hover,.mar-fl-hits button:hover,.mar-fl-btn:not(.mar-fl-go,.mar-fl-danger):hover,.mar-fl-back:hover,.mar-fl-link:hover,.mar-fl-kinds button:not([aria-pressed="true"]):hover{background:#3B3A5A1F;}.mar-fl-btn.mar-fl-go:hover,.mar-fl-btn.mar-fl-danger:hover{filter:brightness(1.2);}}
@media (pointer:coarse){.mar-fl-btn,.mar-fl-back,.mar-fl-kinds button{min-height:40px;}}
@container (max-width:560px){
  .mar-fl-top{align-items:center;padding-bottom:6px;}
  .mar-fl-top p{font-size:14px;line-height:1.35;}
  .mar-fl-top p span{display:none;}
  .mar-fl-find{position:static;grid-template-columns:minmax(0,1fr) 100px;padding-bottom:8px;}
  .mar-fl-owner{max-width:none;padding:0 6px;}
  .mar-fl-kinds{flex-wrap:nowrap;margin:0 -10px;padding:0 10px;overflow-x:auto;scrollbar-width:none;}
  .mar-fl-kinds button{flex:none;padding:0 12px;}
  .mar-facts div{grid-template-columns:84px minmax(0,1fr);}
}
/* Ayarlar → Görüntü ve ses */
.mar-look{height:100%;box-sizing:border-box;padding:4px 10px 16px;max-width:520px;${scroll}}
.mar-look{display:flex;flex-direction:column;}
.mar-look-rows{display:contents;}
.mar-look .mar-wide{order:1;flex:none;margin-top:16px;}
.mar-look .mar-look-hint{order:2;}
.mar-look p{margin:0 0 10px;font:600 14.5px/1.5 ${nun};color:${quiet};}
.mar-look .mar-row{min-height:52px;border-bottom:1.5px solid #3B3A5A12;}
.mar-look .mar-row em{font:700 14px/1.2 ${nun};color:${quiet};}
.mar-look .mar-seg button{min-height:34px;color:${UI.ink};}
.mar-look .mar-wide{border-radius:12px;color:${UI.ink};}
.mar-look .mar-wide kbd{font-size:13px;}
.mar-look p.mar-look-hint{margin-top:12px;}
`;
