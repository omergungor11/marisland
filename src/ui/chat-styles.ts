import { UI } from '../content/palette.ts';
import { mixHex } from './hud-math.ts';

/**
 * Sohbet (TASK-743, `board-chat.ts`, `route-card.ts`): the list beside the conversation, one of the
 * two on a narrow card. Buttons and fields are the board's own; `--acc` = a step's island accent.
 */
const ink = (k: number): string => mixHex(UI.ink, UI.muted, k);
const nun = "'Nunito',sans-serif";
const amber = '#FFF0CC';
const bad = '#9A2F22';

export const CHAT_CSS = `
.mar-chat{position:relative;height:100%;min-height:0;display:flex;overflow-wrap:break-word;}
.mar-chat h3,.mar-chat h4,.mar-chat p,.mar-chat ul,.mar-chat ol,.mar-chat dl,.mar-chat dd{margin:0;padding:0;}
.mar-chat ul,.mar-chat ol{list-style:none;}
.mar-chat button:focus-visible,.mar-chat h3:focus-visible,.mar-chat h4:focus-visible,.mar-chat-scroll:focus-visible{outline:2.5px solid ${UI.ink};outline-offset:-1px;}
.mar-chat-how{flex:1;display:flex;align-items:center;justify-content:center;padding:16px;text-align:center;font:700 13px/1.45 ${nun};color:${ink(0.3)};}
.mar-chat-how p{max-width:360px;}
.mar-chat-side{flex:0 0 200px;min-height:0;display:flex;flex-direction:column;gap:6px;padding:8px 8px 0 2px;border-right:1.5px solid #3B3A5A12;}
.mar-chat .mar-chat-new{flex:none;background:${UI.ink};color:#FFFFFF;}
.mar-chat .mar-chat-new:hover{background:${UI.ink};filter:brightness(1.15);}
.mar-chat-side ul{flex:1;min-height:0;overflow-y:auto;overscroll-behavior:contain;display:flex;flex-direction:column;gap:4px;padding:1px 1px 10px;scrollbar-width:thin;scrollbar-color:${UI.muted} transparent;}
.mar-chat-side li button{display:flex;flex-direction:column;align-items:flex-start;gap:3px;width:100%;border:0;border-radius:11px;padding:7px 9px;background:#3B3A5A0A;text-align:left;cursor:pointer;color:${UI.ink};}
.mar-chat-side li button[aria-current="true"]{background:#FFFFFF;box-shadow:inset 0 0 0 1.5px ${UI.ink};}
.mar-chat-side li b{max-width:100%;font:800 12.5px/1.3 ${nun};display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:2;overflow:hidden;}
.mar-chat-side li button>span{font:700 11px/1.3 ${nun};color:${ink(0.3)};}
.mar-chat-side li i{font-style:normal;}
.mar-chat-side li i[data-s="error"],.mar-chat-side li i[data-s="interrupted"]{color:${bad};font-weight:800;}
.mar-chat-side li i[data-s="running"]{color:${UI.ink};font-weight:800;}
.mar-chat-side li .mar-atag[data-s="paused"],.mar-chat-side li .mar-atag[data-s="interrupted"]{background:${amber};color:${UI.ink};}
.mar-chat-main{flex:1;min-width:0;min-height:0;display:flex;flex-direction:column;padding:6px 2px 0 10px;}
.mar-chat-head{flex:none;display:flex;align-items:flex-start;gap:8px;padding-bottom:6px;border-bottom:1.5px solid #3B3A5A12;}
.mar-chat-head>div{flex:1;min-width:0;}
.mar-chat-head h3{font:600 14.5px/1.25 'Fredoka',sans-serif;outline:none;}
.mar-chat-head p{font:700 11.5px/1.3 ${nun};color:${ink(0.3)};font-variant-numeric:tabular-nums;}
.mar-chat-back{display:none;}
.mar-chat-ask{flex:none;display:flex;flex-wrap:wrap;align-items:center;gap:6px;margin-top:6px;padding:8px 10px;border-radius:12px;background:${amber};font:700 12px/1.4 ${nun};}
.mar-chat-ask p{flex:1 1 100%;}
.mar-chat-banner{flex:none;display:flex;flex-direction:column;gap:4px;}
.mar-chat-banner:not(:empty){padding:6px 0;border-bottom:1.5px solid #3B3A5A12;}
.mar-chat-banner p,.mar-chat-warn{padding:6px 10px!important;border-radius:10px;background:${amber};font:700 12px/1.4 ${nun};}
.mar-chat-scroll{flex:1;min-height:0;overflow-y:auto;overscroll-behavior:contain;padding:10px 6px 10px 2px;scrollbar-width:thin;scrollbar-color:${UI.muted} transparent;}
.mar-chat-scroll ol{display:flex;flex-direction:column;gap:14px;}
.mar-chat-scroll li>div:empty,.mar-chat-foot:empty{display:none;}
.mar-chat-scroll ol>li{display:flex;flex-direction:column;gap:7px;}
.mar-chat-me{align-self:flex-end;max-width:85%;padding:7px 11px;border-radius:13px 13px 4px 13px;background:${UI.ink};color:#FFFFFF;font:700 13px/1.45 ${nun};}
.mar-chat-me p,.mar-chat-reply,.mar-chat-q p,.mar-route-task{white-space:pre-wrap;}
.mar-chat-me.mar-chat-auto{align-self:flex-start;max-width:100%;padding:0;background:none;color:${ink(0.3)};font:800 12px/1.3 ${nun};}
.mar-chat-side li .mar-chat-unread{background:${UI.ink};color:#FFFFFF;}
.mar-chat-agent{display:flex;flex-direction:column;align-items:flex-start;gap:6px;}
.mar-chat-reply{font:600 13px/1.5 ${nun};}
.mar-chat-q{align-self:stretch;padding:8px 11px;border-radius:12px;background:#4FC3C922;font:800 13px/1.45 ${nun};}
.mar-chat-q>div{display:flex;flex-wrap:wrap;gap:5px;margin-top:6px;}
.mar-chat-q .mar-asf{background:#FFFFFF;color:${UI.ink};white-space:normal;text-align:left;}
.mar-chat-q span{padding:3px 8px;border-radius:999px;background:#FFFFFF99;font:700 11.5px/1.3 ${nun};}
.mar-chat-state{font:800 12px/1.4 ${nun};color:${ink(0.25)};}
.mar-chat-state[data-s="error"],.mar-chat-state[data-s="interrupted"]{color:${bad};}
.mar-chat-state[data-s="running"]{padding-left:9px;border-left:3px solid ${UI.secondary};}
.mar-chat-state small{display:block;font:500 11px/1.4 ui-monospace,Menlo,monospace;color:${ink(0.3)};}
.mar-chat-foot{font:700 11px/1.2 ${nun};color:${ink(0.35)};font-variant-numeric:tabular-nums;}
.mar-chat-facts{align-self:stretch;display:flex;flex-direction:column;gap:6px;padding:8px 11px 9px;border-radius:12px;background:#FFFFFF;box-shadow:inset 0 0 0 1.5px #3B3A5A26;font:700 12.5px/1.45 ${nun};}
.mar-chat-facts ul{display:flex;flex-direction:column;gap:5px;}
.mar-chat-facts li{display:flex;flex-wrap:wrap;align-items:center;gap:4px 10px;padding:6px 9px;border-radius:10px;background:#3B3A5A0A;outline:none;}
.mar-chat-facts li:focus-visible{box-shadow:inset 0 0 0 2px ${UI.ink};}
.mar-chat-facts li>p{flex:1 1 220px;min-width:0;font-weight:600;}
.mar-chat-facts li>p b{display:block;font:800 11px/1.3 ${nun};color:${ink(0.3)};}
.mar-chat-facts li>div{display:flex;gap:5px;}
.mar-chat-facts .mar-chat-add{background:${UI.ink};color:#FFFFFF;}
.mar-chat-facts .mar-chat-add:hover{background:${UI.ink};filter:brightness(1.15);}
.mar-chat-facts button[aria-disabled="true"]{opacity:.5;cursor:default;}
.mar-chat-done{font:800 11.5px/1.3 ${nun};color:${ink(0.3)};}
li[data-s="added"] .mar-chat-done{color:#2F6B3B;}
.mar-chat-facts li>p.mar-chat-why{flex:1 1 100%;font-weight:800;color:${bad};}
.mar-chat-dropped{font:700 11.5px/1.4 ${nun};color:${ink(0.3)};}
.mar-chat-load{font:700 12px/1.4 ${nun};color:${ink(0.35)};}
.mar-chat-start{display:flex;flex-direction:column;gap:9px;font:700 12.5px/1.45 ${nun};}
.mar-chat-start>div{display:flex;flex-wrap:wrap;gap:5px;}
.mar-chat-empty{color:${ink(0.3)};}
.mar-chat-empty b{display:block;margin-bottom:3px;font:600 17px/1.2 'Fredoka',sans-serif;color:${UI.ink};}
.mar-chat-note{flex:none;font:800 12px/1.35 ${nun};color:${bad};}
.mar-chat-note:not(:empty){padding:4px 2px 0!important;}
.mar-chat-compose{flex:none;display:flex;align-items:flex-end;gap:6px;padding-top:7px;border-top:1.5px solid #3B3A5A12;}
.mar-chat-compose textarea{flex:1;min-width:0;box-sizing:border-box;resize:none;}
.mar-chat-compose textarea:read-only{opacity:.6;}
.mar-chat-send{background:${UI.secondary};}
.mar-chat-send[aria-disabled="true"]{background:#3B3A5A10;color:${ink(0.3)};cursor:default;}
.mar-chat-keys{flex:none;padding:4px 2px 6px!important;font:700 11px/1.3 ${nun};color:${ink(0.35)};}
/* recipes (TASK-750) */
.mar-chat-recipes{display:flex;flex-direction:column;gap:6px;margin-top:14px;font:700 12.5px/1.45 ${nun};}
.mar-chat-recipes h4{font:600 14.5px/1.25 'Fredoka',sans-serif;}
.mar-chat-recipes ul{display:flex;flex-direction:column;gap:6px;}
.mar-chat-recipes li{display:flex;flex-direction:column;gap:5px;padding:8px 10px;border-radius:12px;background:#FFFFFF;box-shadow:inset 0 0 0 1.5px #3B3A5A26;outline:none;}
.mar-chat-recipes li:focus-visible{box-shadow:inset 0 0 0 2px ${UI.ink};}
.mar-chat-recipes li p>b{display:block;font:800 13px/1.35 ${nun};}
.mar-chat-recipes small{font:700 11px/1.3 ${nun};color:${ink(0.3)};}
.mar-chat-isles{display:flex;flex-wrap:wrap;gap:4px 10px;font:800 11.5px/1.4 ${nun};}
.mar-chat-isles span{padding-left:6px;border-left:3px solid var(--acc);}
.mar-chat-recipes li>div{display:flex;flex-wrap:wrap;align-items:center;gap:5px;}
.mar-chat-recipes .mar-chat-run{background:${UI.ink};color:#FFFFFF;}
.mar-chat-recipes .mar-chat-run:hover{background:${UI.ink};filter:brightness(1.15);}
.mar-chat-recipes button[aria-disabled="true"]{opacity:.5;cursor:default;}
.mar-chat-recipes .mar-chat-why{font-weight:800;color:${bad};}
.mar-chat-none{color:${ink(0.3)};}
.mar-route-save{display:flex;flex-wrap:wrap;align-items:flex-end;gap:6px;}
.mar-route-save[hidden]{display:none;}
.mar-route-save label{flex:1 1 200px;display:flex;flex-direction:column;gap:2px;font:800 11px/1.3 ${nun};color:${ink(0.3)};}
.mar-route-save input{box-sizing:border-box;width:100%;border:1.5px solid #3B3A5A33;border-radius:10px;padding:6px 9px;font:700 13px/1.3 ${nun};color:${UI.ink};background:#FFFFFF;}
.mar-route-save input:focus-visible{outline:2.5px solid ${UI.ink};outline-offset:-1px;}
.mar-route-acts:has(+.mar-route-save:not([hidden])) [data-act="save"]{display:none;}
.mar-admin-narrow .mar-route-save label{flex-basis:100%;}
.mar-route .mar-route-keep{background:${UI.ink};color:#FFFFFF;}
.mar-route .mar-route-keep:hover{background:${UI.ink};filter:brightness(1.15);}
/* route card */
.mar-route{display:flex;flex-direction:column;gap:7px;padding:10px 12px 11px;border-radius:14px;background:#FFFFFF;box-shadow:inset 0 0 0 1.5px #3B3A5A33,0 2px 0 #3B3A5A14;}
.mar-route[data-run="paused"],.mar-route[data-run="interrupted"]{box-shadow:inset 0 0 0 1.5px #E0A21F,0 2px 0 #3B3A5A14;}
.mar-route-kind{font:800 11px/1.2 ${nun};color:${ink(0.3)};}
.mar-route h4{margin-top:-5px!important;font:600 16px/1.25 'Fredoka',sans-serif;outline:none;}
.mar-route-body{display:flex;flex-direction:column;gap:7px;}
.mar-route-status{font:800 12.5px/1.35 ${nun};}
.mar-route-status span{display:block;font-weight:700;}
.mar-route-status[data-s="paused"],.mar-route-status[data-s="interrupted"]{padding:6px 9px!important;border-radius:9px;background:${amber};}
.mar-route-status[data-s="error"]{color:${bad};}
.mar-route-status[data-s="done"]{color:#2F6B3B;}
.mar-route dl{display:grid;grid-template-columns:auto 1fr;gap:2px 12px;font:700 12px/1.35 ${nun};}
.mar-route dt{color:${ink(0.3)};}
.mar-route dd{min-width:0;font-weight:800;font-variant-numeric:tabular-nums;}
.mar-route-research{padding:6px 9px;border-radius:9px;background:#4FC3C922;font:700 12px/1.4 ${nun};}
.mar-route-body ol{display:flex;flex-direction:column;gap:6px;counter-reset:step;}
.mar-route-body ol>li{counter-increment:step;display:flex;flex-direction:column;gap:3px;padding:6px 9px 7px 11px;border-radius:10px;background:#3B3A5A0A;box-shadow:inset 3px 0 0 var(--acc);}
.mar-route-step{display:flex;flex-wrap:wrap;align-items:center;gap:3px 8px;font:800 12.5px/1.3 ${nun};}
.mar-route-step b::before{content:counter(step) '. ';}
.mar-route-state{margin-left:auto;font:800 11px/1.3 ${nun};color:${ink(0.25)};}
li[data-s="running"] .mar-route-state{color:${UI.ink};}
li[data-s="done"] .mar-route-state{color:#2F6B3B;}
li[data-s="error"] .mar-route-state{color:${bad};}
.mar-route-task{font:600 12.5px/1.45 ${nun};}
.mar-route-gives{font:700 11.5px/1.4 ${nun};color:${ink(0.25)};}
.mar-route-acts{display:flex;flex-wrap:wrap;gap:6px;}
.mar-route-acts:empty,.mar-route-note:empty,.mar-route-held:empty{display:none;}
.mar-route .mar-route-yes{background:${UI.ink};color:#FFFFFF;padding:9px 16px;white-space:normal;text-align:left;line-height:1.25;}
.mar-route .mar-route-yes:hover{background:${UI.ink};filter:brightness(1.15);}
.mar-route .mar-route-yes[aria-disabled="true"]{background:#3B3A5A33;cursor:default;}
.mar-route-note{font:700 11.5px/1.4 ${nun};color:${ink(0.3)};}
.mar-route-held{font:800 12px/1.4 ${nun};color:${bad};}
/* narrow card and phone sheet: the list or the conversation */
.mar-admin-narrow .mar-chat-side{flex:1;border-right:0;padding-right:0;}
.mar-admin-narrow .mar-chat[data-pane="talk"] .mar-chat-side,.mar-admin-narrow .mar-chat[data-pane="list"] .mar-chat-main{display:none;}
.mar-admin-narrow .mar-chat-main{padding-left:0;}
.mar-admin-narrow .mar-chat-back{display:inline-flex;flex:none;}
/* six tabs on a phone: tighter, and the bar scrolls before it wraps the card */
.mar-admin-narrow .mar-admin-tabs{overflow-x:auto;scrollbar-width:none;}
.mar-admin-narrow .mar-admin-tabs button{padding:7px 7px;font-size:12px;}
@media (max-height:600px){.mar-chat-keys{display:none;}.mar-chat-compose textarea{height:44px;}}
`;
