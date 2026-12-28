import { UI } from '../content/palette.ts';
import { mixHex } from './hud-math.ts';

/**
 * The steps of giving a job (TASK-758, `give.ts`), the plan card's short form, and the page "Yeni iş
 * ver" (`board-new.ts`). On the map's card the box and the short steps are one row of text and one of
 * buttons; a step to read stacks them, its text scrolls and its buttons stay.
 */
const nun = "'Nunito',sans-serif";
const fred = "'Fredoka',sans-serif";
const mute = (k: number): string => mixHex(UI.ink, UI.muted, k);
/** White text on it: 5.1 : 1. */
const go = '#2F7D4F';
const bad = '#9A2F22';

export const GIVE_CSS = `
.mar-give{display:grid;grid-template-columns:minmax(0,1fr) auto;grid-template-rows:minmax(0,1fr) auto;align-items:center;gap:8px 12px;min-width:0;overflow-wrap:break-word;}
.mar-give [hidden]{display:none!important;}
.mar-give h3,.mar-give h4,.mar-give p,.mar-give ol{margin:0;padding:0;}
.mar-give ol{list-style:none;}
.mar-give h3{font:600 19px/1.25 ${fred};outline:none;}
.mar-give h3:empty{display:none;}
.mar-give:focus{outline:none;}
.mar-give h3:focus-visible,.mar-give h4:focus-visible{outline:2.5px solid ${UI.ink};outline-offset:2px;border-radius:6px;}
.mar-give-text{min-width:0;display:flex;flex-direction:column;gap:4px;font:700 15px/1.4 ${nun};}
.mar-give-body{display:flex;flex-direction:column;gap:6px;}
.mar-give-body:empty{display:none;}
.mar-give textarea{grid-column:1/3;box-sizing:border-box;width:100%;height:100%;min-height:44px;border:0;border-radius:12px;padding:10px 12px;background:#FFFFFF;box-shadow:inset 0 0 0 1.5px #3B3A5A26;font:700 16px/1.4 ${nun};color:${UI.ink};resize:none;outline:none;scrollbar-width:thin;}
.mar-give textarea::placeholder{color:${mute(0.35)};opacity:1;}
.mar-cmd-phone .mar-give[data-step="write"] textarea{padding:0 12px;line-height:44px;}
.mar-cmd-phone .mar-give[data-step="write"] textarea:not(:placeholder-shown){padding:4px 12px;line-height:1.3;}
.mar-give textarea:focus-visible{outline:none;box-shadow:inset 0 0 0 2.5px ${UI.ink};}
.mar-give textarea:read-only{opacity:.6;}
.mar-give-note{min-width:0;padding:0 2px!important;font:700 14px/1.35 ${nun};color:${mute(0.25)};}
.mar-give-note.mar-give-warn{color:${bad};font-weight:800;}
.mar-give-acts{display:flex;flex-wrap:wrap;align-items:center;gap:8px;}
.mar-give-acts:empty{display:none;}
.mar-hud .mar-give-acts button,.mar-hud .mar-route-short .mar-route-acts button{min-height:44px;border:0;border-radius:12px;padding:0 18px;background:#3B3A5A14;font:800 15px/1.1 ${nun};color:${UI.ink};cursor:pointer;}
.mar-hud .mar-give-acts .mar-give-first{background:${UI.ink};color:#FFFFFF;}
.mar-hud .mar-give-acts [data-do="stop"],.mar-hud .mar-give-acts [data-do="own-back"]{background:#3B3A5A14;color:${UI.ink};}
.mar-hud .mar-give-acts [data-do="read"],.mar-hud .mar-route-short .mar-route-acts [data-act="whole"]{margin-left:auto;padding:0 8px;background:none;text-decoration:underline;text-underline-offset:3px;}
.mar-hud .mar-give-acts .mar-give-first[data-do="read"]{margin:0;padding:0 18px;background:${UI.ink};text-decoration:none;}
.mar-hud .mar-give button[aria-disabled="true"]{opacity:.55;cursor:default;}
@media (hover:hover){.mar-hud .mar-give button:not([aria-disabled="true"]):hover{filter:brightness(.93);}.mar-hud .mar-give .mar-give-first:not([aria-disabled="true"]):hover,.mar-hud .mar-give [data-act="approve"]:not([aria-disabled="true"]):hover{filter:brightness(1.2);}}
.mar-give-doing{font-weight:700;}
.mar-give[data-step="think"] h3::before{content:'';display:inline-block;width:11px;height:11px;margin-right:9px;border-radius:50%;background:${UI.secondary};animation:mar-give-pulse 1.4s ease-in-out infinite;}
@keyframes mar-give-pulse{50%{opacity:.35;transform:scale(.75);}}
.mar-hud-instant .mar-give h3::before{animation:none!important;}
@media (prefers-reduced-motion:reduce){.mar-give[data-step="think"] h3::before{animation:none;}}
.mar-give[data-step="started"] h3{color:${go};}
.mar-give-sent{color:${mute(0.25)};}
.mar-cmd:not(.mar-cmd-high) .mar-give-text p.mar-give-sent{white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}
/* one line of text, one of buttons beside it */
.mar-give[data-step="think"],.mar-give[data-step="started"],.mar-give[data-step="load"],.mar-give[data-step="blocked"]{grid-template-rows:minmax(0,1fr);}
/* to read: stacked */
.mar-cmd-high:not(.mar-cmd-short){gap:14px;}
.mar-give:is([data-step="plan"],[data-step="edit"],[data-step="ask"],[data-step="answer"],[data-step="refused"],[data-step="failed"]),.mar-cmd-high .mar-give{display:flex;flex-direction:column;align-items:stretch;gap:10px;}
.mar-give:is([data-step="edit"],[data-step="ask"],[data-step="refused"]) textarea{flex:none;height:68px;}
.mar-give-text>h3{align-self:flex-start;}
/* room for the title's focus ring, which a scrolling box cuts */
.mar-cmd-high .mar-give-text{margin:-5px;padding:5px;flex:0 1 auto;min-height:0;overflow-y:auto;scrollbar-width:thin;scrollbar-color:${UI.muted} transparent;}
.mar-cmd-high .mar-give[data-step="plan"] .mar-give-text{flex:none;}
.mar-cmd-high .mar-give>:is(.mar-give-acts,.mar-give-note){flex:none;}
.mar-give-lead,.mar-give-reply{white-space:pre-wrap;display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:2;overflow:hidden;}
.mar-give-reply{-webkit-line-clamp:5;}
.mar-give-asks{padding:8px 12px!important;border-radius:10px;background:#FFF0CC;}
.mar-give-chips{display:flex;flex-wrap:wrap;gap:8px;}
.mar-hud .mar-give-chips button{min-height:44px;border:0;border-radius:12px;padding:0 16px;background:#FFFFFF;box-shadow:inset 0 0 0 1.5px #3B3A5A40;font:800 15px/1.2 ${nun};color:${UI.ink};text-align:left;cursor:pointer;}
.mar-give i,.mar-new i{display:inline-block;width:12px;height:12px;margin-right:8px;border-radius:50%;background:var(--acc);}
/* the box on a low viewport: one row, what it costs under it */
.mar-cmd-short:not(.mar-cmd-high) .mar-give{gap:4px 8px;}
.mar-cmd-short:not(.mar-cmd-high) .mar-give[data-step="write"] textarea{grid-area:1/1;}
.mar-cmd-short:not(.mar-cmd-high) .mar-give[data-step="write"] .mar-give-acts{grid-area:1/2;}
.mar-cmd-short:not(.mar-cmd-high) .mar-give[data-step="write"] .mar-give-note{grid-column:1/3;font-size:13px;line-height:17px;}
.mar-cmd-short:not(.mar-cmd-high) .mar-give h3{font-size:17px;}
.mar-cmd-short:not(.mar-cmd-high) .mar-give-text{gap:1px;font-size:14px;}
.mar-cmd-short .mar-give-text .mar-give-doing{display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:2;overflow:hidden;line-height:1.25;}
.mar-cmd-short:not(.mar-cmd-high) .mar-give[data-step="blocked"] .mar-give-text{font-size:13px;line-height:1.35;}
.mar-cmd-short .mar-give:is([data-step="edit"],[data-step="ask"],[data-step="refused"]) textarea{height:60px;}
.mar-hud .mar-cmd-phone .mar-give-acts button,.mar-hud .mar-cmd-phone .mar-route-acts button{padding:0 14px;}

/* the plan, short: title, who does what in which order, the most it costs */
.mar-give .mar-route-short{min-height:0;gap:8px;padding:0;border-radius:0;background:none;box-shadow:none;}
.mar-cmd-high .mar-route-short{flex:0 1 auto;}
.mar-route-short .mar-route-kind{flex:none;font:700 15px/1.2 ${nun};color:${mute(0.25)};}
.mar-give .mar-route-short h4{flex:none;margin-top:-4px!important;font:600 20px/1.25 ${fred};}
.mar-route-short .mar-route-body{flex:0 1 auto;min-height:44px;overflow-y:auto;gap:6px;scrollbar-width:thin;scrollbar-color:${UI.muted} transparent;}
.mar-route-short .mar-route-for{font:700 14px/1.3 ${nun};color:${mute(0.25)};}
.mar-route-short .mar-route-body ol{gap:4px;}
.mar-route-short .mar-route-body ol>li{display:grid;grid-template-columns:116px minmax(0,1fr);gap:0 10px;padding:0;background:none;box-shadow:none;font:700 15px/1.35 ${nun};}
.mar-route-short li>b{font-weight:800;}
.mar-route-short li>b::before{content:counter(step);display:inline-block;width:22px;height:22px;margin-right:7px;border-radius:50%;background:color-mix(in srgb,var(--acc) 34%,#FFFFFF);font:800 13px/22px ${nun};text-align:center;}
.mar-route-short li>span{display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:2;overflow:hidden;}
.mar-route-short .mar-route-acts{flex:none;order:2;gap:8px;}
.mar-route-short .mar-route-note{flex:none;order:1;font:700 14px/1.35 ${nun};color:${mute(0.25)};}
.mar-route-short .mar-route-held{flex:none;order:3;font:800 14px/1.35 ${nun};color:${bad};}
.mar-hud .mar-route-short .mar-route-acts [data-act="approve"]{min-width:112px;background:${go};color:#FFFFFF;}
.mar-cmd-phone .mar-route-short .mar-route-body ol>li{grid-template-columns:minmax(0,1fr);}
.mar-cmd-phone .mar-route-short li>span{display:block;padding-left:29px;}
.mar-cmd-phone .mar-route-short{position:relative;}
.mar-cmd-phone .mar-route-short .mar-route-kind{line-height:32px;margin-top:-6px;}
.mar-hud .mar-cmd-phone .mar-route-short .mar-route-acts [data-act="whole"]{position:absolute;right:0;top:-6px;min-height:32px;margin:0;padding:0 2px;}
/* no room beside the buttons */
.mar-cmd-phone .mar-give[data-step="started"] .mar-give-sent:not(:last-child){display:none;}

/* the page in the panel */
.mar-new{height:100%;overflow-y:auto;overscroll-behavior:contain;padding:0 2px 12px;scrollbar-width:thin;scrollbar-color:${UI.muted} transparent;}
.mar-new h3,.mar-new p,.mar-new ul{margin:0;padding:0;}
.mar-new ul{list-style:none;}
.mar-insp .mar-new-back{min-height:36px;margin-bottom:8px;border:0;border-radius:12px;padding:0 14px;background:#3B3A5A10;font:800 14px/1 ${nun};color:${UI.ink};cursor:pointer;}
.mar-new-box{padding:16px;border-radius:16px;background:#FFFFFF;box-shadow:inset 0 0 0 1.5px #3B3A5A1F;}
.mar-new-box .mar-give{grid-template-rows:auto auto;}
.mar-insp-row .mar-new-box .mar-give[data-step="blocked"]{display:flex;flex-direction:column;align-items:stretch;}
.mar-new-box .mar-give[data-step="write"] textarea{height:92px;}
.mar-new-box .mar-give textarea{background:${mixHex(UI.surface, '#FFFFFF', 0.4)};}
.mar-new-recipes{margin-top:20px;font:700 14px/1.4 ${nun};color:${mute(0.2)};}
.mar-new-recipes h3{margin-bottom:2px;font:600 19px/1.25 ${fred};color:${UI.ink};}
.mar-new-recipes ul{margin-top:8px;}
.mar-new-recipes li{display:flex;align-items:center;gap:12px;padding:10px 2px;border-top:1.5px solid #3B3A5A14;outline:none;}
.mar-new-recipes li:focus-visible{box-shadow:inset 0 0 0 2.5px ${UI.ink};border-radius:10px;}
.mar-new-what{flex:1;min-width:0;}
.mar-new-what>b{font:800 16px/1.3 ${nun};color:${UI.ink};}
.mar-new-what p{display:flex;flex-wrap:wrap;gap:2px 14px;}
.mar-new-what em{font-style:normal;}
.mar-new-what .mar-new-warn,.mar-new-recipes>.mar-new-warn{color:${bad};font-weight:800;}
.mar-new-acts{flex:none;display:flex;align-items:center;gap:6px;color:${UI.ink};}
.mar-hud .mar-new-acts button{min-height:40px;border:0;border-radius:12px;padding:0 16px;background:#3B3A5A14;font:800 14px/1 ${nun};color:${UI.ink};cursor:pointer;}
.mar-hud .mar-new-acts .mar-new-quiet{padding:0 10px;background:none;color:${mute(0.2)};}
.mar-hud .mar-new-acts .mar-new-use{background:${UI.ink};color:#FFFFFF;}
.mar-hud .mar-new-acts .mar-new-danger{background:#B83A32;color:#FFFFFF;}
.mar-hud .mar-new-acts button[aria-disabled="true"]{opacity:.5;cursor:default;}
@media (hover:hover){.mar-hud .mar-new-acts button:not([aria-disabled="true"]):hover,.mar-insp .mar-new-back:hover{filter:brightness(.93);}.mar-hud .mar-new-acts .mar-new-use:not([aria-disabled="true"]):hover{filter:brightness(1.25);}}
.mar-insp-row .mar-new-recipes li{flex-wrap:wrap;}
.mar-insp-row .mar-new-acts{flex-wrap:wrap;}
.mar-insp-row .mar-route-short .mar-route-body ol>li{grid-template-columns:minmax(0,1fr);}
`;
