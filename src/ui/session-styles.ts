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
.mar-lg-head{display:flex;align-items:center;font:800 13px/1.3 ${nun};color:${quiet};margin-bottom:3px;}
.mar-lg time{margin-left:auto;font:700 13px/1.3 ${nun};font-variant-numeric:tabular-nums;color:${quiet};}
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
.mar-lg-call{display:flex;flex-direction:column;font:500 13px/1.45 ${mono};}
.mar-lg-cmd{display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:2;overflow:hidden;}
.mar-lg-cmd b{font-weight:800;}
.mar-lg-res{color:${quiet};white-space:nowrap;overflow:hidden;text-overflow:ellipsis;padding-left:10px;}
.mar-lg-call[data-fail] .mar-lg-res{color:${C.stderr};font-weight:700;}
.mar-lg-run{display:flex;align-items:center;gap:8px;font:700 13px/1.35 ${nun};color:${quiet};}
.mar-lg-run>span{flex:1;min-width:0;}
.mar-lg-run b{font-weight:800;color:${UI.ink};}
.mar-lg-run em{font-style:normal;font-weight:800;color:${C.stderr};}
.mar-lg .mar-lg-fold{flex:none;min-height:32px;padding:0 12px;border-radius:999px;background:#3B3A5A12;font:800 13px/1.3 ${nun};}
.mar-lg-prompt .mar-lg-fold{margin-top:5px;background:${UI.surface};}
.mar-lg-list>.mar-lg-end{display:flex;align-items:baseline;gap:8px;padding-bottom:4px;border-bottom:1.5px dashed #3B3A5A2E;font:800 13px/1.4 ${nun};font-variant-numeric:tabular-nums;}
.mar-lg-end>span{min-width:0;color:#2F6B3B;}
.mar-lg-end>span[data-fail]{color:${C.stderr};}
.mar-lg-list>.mar-lg-err{padding:5px 9px;border-radius:9px;background:${C.failBg};font:500 13px/1.45 ${mono};color:${C.stderr};}
.mar-lg-list>.mar-lg-note{font:500 13px/1.4 ${mono};color:${quiet};}
/* the block that is being written */
.mar-lg-list>.mar-lg-tip{border-left:3px solid var(--acc,${UI.secondary});padding-left:9px;}
.mar-lg-cut{padding:0 4px 8px!important;font:700 13px/1.35 ${nun};color:${quiet};}
.mar-lg .mar-lg-older{display:block;margin:0 auto 10px;min-height:32px;padding:0 14px;border-radius:999px;background:#3B3A5A12;font:800 13px/1.2 ${nun};}
.mar-lg .mar-lg-pill{position:absolute;left:50%;bottom:8px;transform:translateX(-50%);border-radius:999px;background:${UI.surface};box-shadow:inset 0 0 0 1.5px ${UI.ink},0 3px 10px #3B3A5A33;font:800 13px/1 ${nun};min-height:32px;padding:0 14px;white-space:nowrap;}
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
.mar-fterm .mar-fterm-stop[data-sure]{background:#B83A32;color:#FFFFFF;}
.mar-fterm .mar-fterm-keep[hidden]{display:none;}
.mar-lg:has(>.mar-lg-body:focus-visible),.mar-insp .mar-ses-term:focus-visible{outline:2.5px solid ${UI.ink};outline-offset:-2.5px;border-radius:8px;}
@media (hover:hover){.mar-ses-parent:hover,.mar-ses-chain button:hover,.mar-ses-out button:hover,.mar-lg-fold:hover,.mar-lg-older:hover,.mar-ses-term li button:hover,.mar-fterm-stop:hover{filter:brightness(.94);}}
/* short viewports: the log keeps its room */
@media (max-height:600px){.mar-ses-id h3{-webkit-line-clamp:1;}.mar-ses-head{gap:5px;}}
`;

/** Red text on the cream surface (at least 4.5 : 1). */
const bad = '#9A2F22';
const amberRow = '#FFF4DA';
const thin = `scrollbar-width:thin;scrollbar-color:${UI.muted} transparent;`;

/**
 * İşler (`board-jobs.ts`) and the page of one job (`job-page.ts`), TASK-759. The rows are those of
 * Bugün (`today-styles.ts`); here stands only what İşler adds to them.
 */
export const JOB_CSS = `
.mar-jobs{height:100%;min-height:0;}
.mar-jobs h3,.mar-jobs h4,.mar-jobs h5,.mar-jobs p,.mar-jobs ul,.mar-jobs ol,.mar-jobs dl,.mar-jobs dd{margin:0;padding:0;}
.mar-jobs ul,.mar-jobs ol{list-style:none;}
.mar-hud .mar-jobs button{cursor:pointer;}
.mar-jsr{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%);white-space:nowrap;}
.mar-jobs button:focus-visible,.mar-jobs select:focus-visible,.mar-jobs summary:focus-visible,.mar-jobs h3:focus-visible,.mar-jobs-tools :focus-visible{outline:2.5px solid ${UI.ink};outline-offset:1px;}
/* search and "Süz", in the panel's bar */
.mar-jobs-tools{flex:1 1 220px;display:flex;gap:8px;justify-content:flex-end;min-width:0;}
.mar-jobs-tools[hidden]{display:none;}
.mar-hud .mar-jobs-q{flex:1 1 120px;min-width:0;max-width:300px;box-sizing:border-box;height:40px;border:0;border-radius:12px;padding:0 14px;background:#3B3A5A10;font:700 15px/1 ${nun};color:${UI.ink};-webkit-appearance:none;appearance:none;cursor:text;}
.mar-jobs-q::placeholder{color:${quiet};opacity:1;}
.mar-hud .mar-jobs-filter{flex:none;height:40px;border:0;border-radius:12px;padding:0 18px;background:#3B3A5A14;font:800 15px/1 ${nun};color:${UI.ink};cursor:pointer;}
.mar-hud .mar-jobs-filter[aria-expanded="true"]{background:${UI.ink};color:#FFFFFF;}
/* what "Süz" opens */
.mar-jf{display:flex;flex-direction:column;gap:10px;margin:0 0 14px;padding:14px 16px;border-radius:14px;background:#3B3A5A0D;}
.mar-jf-row{display:flex;align-items:baseline;gap:6px;}
.mar-jf-row>div{flex:1;min-width:0;display:flex;flex-wrap:wrap;gap:6px;}
.mar-jf-row>span{flex:0 0 68px;font:800 14px/1.3 ${nun};color:${quiet};}
.mar-hud .mar-jf button,.mar-hud .mar-jf select{box-sizing:border-box;min-height:36px;border:0;border-radius:10px;padding:0 13px;background:#FFFFFF;box-shadow:inset 0 0 0 1.5px #3B3A5A1F;font:700 14px/1 ${nun};color:${UI.ink};cursor:pointer;}
.mar-hud .mar-jf button{display:inline-flex;align-items:center;gap:7px;}
.mar-jf button i{width:12px;height:12px;border-radius:50%;}
.mar-hud .mar-jf button[aria-pressed="true"]{background:${UI.ink};color:#FFFFFF;box-shadow:none;}
.mar-jobs .mar-jf-now{display:flex;flex-wrap:wrap;align-items:center;gap:2px 8px;margin:0 0 10px;padding:0 10px;font:700 14.5px/1.4 ${nun};}
.mar-jobs .mar-jf-now .mar-td-all{margin:0;}
/* the three groups */
.mar-jobs .mar-jobs-cols{grid-template-columns:minmax(0,1fr);gap:18px;margin-top:0;}
.mar-jobs-cols li{display:flex;flex-direction:column;align-items:flex-start;}
.mar-jobs .mar-jobs-cols .mar-td-row{padding-right:56px;}
.mar-jobs [data-col="waiting"] li{background:${amberRow};}
.mar-jobs [data-col="waiting"] li+li{margin-top:6px;}
.mar-jobs .mar-jobs-sub{background:none;}
.mar-jobs-sub h4{padding:14px 10px 4px;font:600 16px/1.3 'Fredoka',sans-serif;color:${quiet};}
.mar-jobs li>.mar-jmore{position:absolute;top:5px;right:8px;width:40px;height:34px;border:0;border-radius:10px;padding:0 0 8px;background:none;color:${UI.ink};font:800 20px/1 ${nun};}
.mar-jobs li>.mar-jmore[aria-expanded="true"]{background:${UI.ink};color:#FFFFFF;}
.mar-jobs li>.mar-jnote{padding:0 10px 9px 42px;}
.mar-jobs [data-col="waiting"] .mar-td-retry{background:${UI.ink};color:#FFFFFF;}
.mar-jobs .mar-jobs-empty{margin-top:8vh;}
/* actions. Two classes on every button: ".mar-hud button" beats one. */
.mar-jobs .mar-jact{flex:none;min-height:40px;border:0;border-radius:12px;padding:0 18px;background:${UI.ink};color:#FFFFFF;font:800 15px/1.1 ${nun};}
.mar-jobs .mar-jact[data-tone="quiet"]{background:#3B3A5A14;color:${UI.ink};}
.mar-jobs .mar-jact[data-tone="bare"]{padding:0 10px;background:none;color:${UI.ink};font-weight:700;text-decoration:underline;text-decoration-color:#3B3A5A55;text-underline-offset:3px;}
.mar-jobs .mar-jact[data-tone="sure"],.mar-jobs .mar-jmenu button[data-tone="sure"]{background:#B83A32;color:#FFFFFF;}
.mar-jobs .mar-jact[aria-disabled="true"]{background:#3B3A5A12;color:${quiet};cursor:default;}
.mar-jmenu{position:absolute;z-index:3;top:42px;right:8px;min-width:210px;display:flex;flex-direction:column;padding:5px;border-radius:14px;background:${UI.surface};box-shadow:0 0 0 1.5px #3B3A5A33,0 8px 20px #3B3A5A40;}
.mar-jobs .mar-jmenu button{min-height:40px;border:0;border-radius:10px;background:none;padding:0 12px;text-align:left;color:${UI.ink};font:700 15px/1.2 ${nun};}
.mar-jobs .mar-jmenu button:focus-visible{background:#3B3A5A14;outline-offset:-2px;}
@media (hover:hover){.mar-jobs .mar-jact:not([aria-disabled="true"]):hover,.mar-jobs-filter:hover,.mar-jf button:hover{filter:brightness(.93);}.mar-jobs li>.mar-jmore:not([aria-expanded="true"]):hover,.mar-jobs .mar-jmenu button:not([data-tone]):hover,.mar-job-back:hover{background:#3B3A5A14;}}
.mar-jobs .mar-jnote{font:800 14px/1.4 ${nun};color:${bad};overflow-wrap:anywhere;}
.mar-jobs .mar-jnote:empty{display:none;}
.mar-jobs .mar-jquiet{font:600 14px/1.45 ${nun};color:${quiet};}
/* one job */
.mar-job,.mar-jredo{height:100%;box-sizing:border-box;overflow-y:auto;overscroll-behavior:contain;padding:2px 4px 28px;display:flex;flex-direction:column;align-items:flex-start;gap:14px;overflow-wrap:break-word;${thin}}
.mar-job[hidden],.mar-jredo[hidden],.mar-job [hidden]{display:none!important;}
.mar-job>*,.mar-jredo>*{flex:none;max-width:100%;}
.mar-jobs .mar-job-back{min-height:36px;margin:0 0 -8px -2px;border:0;border-radius:10px;padding:0 10px 0 6px;background:none;font:800 15px/1 ${nun};color:${UI.ink};}
.mar-job-title{font:600 25px/1.25 'Fredoka',sans-serif;outline:none;max-width:34ch;}
.mar-jobs .mar-job-head{display:flex;align-items:center;gap:8px;margin-top:-8px;font:700 15px/1.4 ${nun};color:${quiet};}
.mar-job-head::before{content:'';flex:none;width:10px;height:10px;border-radius:50%;background:#7F7A96;}
.mar-job[data-kind="waiting"] .mar-job-head::before{background:#E0A21F;}
.mar-job[data-kind="running"] .mar-job-head::before{background:${UI.secondary};}
.mar-job[data-kind="done"] .mar-job-head::before{background:#4FA35E;}
.mar-job[data-kind="cut"] .mar-job-head::before{background:#C2413A;}
.mar-job-state,.mar-job-files,.mar-job-steps{width:100%;display:flex;flex-direction:column;gap:14px;}
.mar-job-state:empty,.mar-job-files:empty,.mar-job-steps:empty,.mar-job-reply:empty,.mar-job-acts>span:empty{display:none;}
.mar-job h4{margin:0 0 4px;font:600 18px/1.3 'Fredoka',sans-serif;}
.mar-jobs .mar-jtext{max-width:68ch;font:600 16px/1.55 ${nun};white-space:pre-line;}
.mar-job-why h4{color:${bad};}
.mar-job-why .mar-jquiet{margin-top:4px;}
.mar-job-ask{box-sizing:border-box;width:100%;padding:16px 18px;border-radius:16px;background:${amberRow};box-shadow:inset 0 0 0 2px #E7B84B;}
.mar-job-acts{position:relative;display:flex;flex-wrap:wrap;align-items:center;gap:8px;}
.mar-job-acts>span{display:flex;flex-wrap:wrap;gap:8px;}
.mar-job-ask .mar-job-acts{margin-top:14px;}
.mar-job-acts>.mar-jmenu{top:46px;right:auto;left:0;}
.mar-job-files ul{max-width:640px;display:flex;flex-direction:column;gap:6px;}
.mar-job-files li{display:flex;align-items:center;gap:12px;min-height:52px;box-sizing:border-box;padding:6px 8px 6px 14px;border-radius:12px;background:#FFFFFF;box-shadow:inset 0 0 0 1.5px #3B3A5A14;font:600 14.5px/1.4 ${nun};}
.mar-job-files li>span{flex:1;min-width:0;overflow-wrap:anywhere;}
.mar-job-files li b{font-weight:800;font-size:15px;}
.mar-job-files li b+span{display:block;color:${quiet};}
.mar-job-files .mar-jquiet{margin-top:6px;}
.mar-job-steps ol{max-width:640px;display:flex;flex-direction:column;gap:6px;}
.mar-job-steps li{display:flex;align-items:flex-start;gap:10px;padding:9px 12px;border-radius:12px;background:#3B3A5A0A;font:600 14.5px/1.45 ${nun};}
.mar-job-steps li[data-sub]{margin-left:34px;}
.mar-job-steps li[data-sub]>i{width:10px;height:10px;margin-top:5px;}
.mar-job-steps i{flex:none;width:24px;height:24px;border-radius:50%;background:var(--acc);color:#FFFFFF;font:800 14px/24px ${nun};font-style:normal;text-align:center;text-shadow:0 1px 2px #3B3A5A99;}
.mar-job-steps span{flex:1;min-width:0;}
.mar-job-steps b{font-weight:800;}
.mar-job-steps em{flex:none;font-style:normal;font-weight:700;color:${quiet};}
.mar-job-steps li[data-s="error"] em{color:${bad};}
.mar-job-steps li[data-s="done"] em{color:#2F6B3B;}
/* a file of it */
.mar-job-doc .mar-md{width:100%;max-width:76ch;font:600 15px/1.6 ${nun};}
.mar-job-doc .mar-md code{font-size:13.5px;}
.mar-job-doc .mar-md table{font-size:14px;}
.mar-jobs .mar-job-doc>.mar-jquiet{margin-top:-10px;}
/* reply box and "try again" form */
.mar-job-reply{width:100%;max-width:640px;}
.mar-jreply{display:flex;flex-direction:column;gap:8px;}
.mar-jreply>div,.mar-jredo-acts{display:flex;justify-content:flex-end;align-items:center;gap:8px;}
.mar-jobs .mar-jreply textarea,.mar-jobs .mar-jredo textarea,.mar-jobs .mar-jredo select{box-sizing:border-box;width:100%;min-height:44px;border:0;border-radius:12px;padding:10px 12px;background:#FFFFFF;box-shadow:inset 0 0 0 1.5px #3B3A5A26;font:600 15px/1.45 ${nun};color:${UI.ink};outline:none;resize:vertical;}
.mar-jobs .mar-jreply textarea:focus-visible,.mar-jobs .mar-jredo textarea:focus-visible,.mar-jobs .mar-jredo select:focus-visible{box-shadow:inset 0 0 0 2.5px ${UI.ink};outline:none;}
.mar-jredo label{width:100%;max-width:640px;display:flex;flex-direction:column;gap:5px;font:800 14px/1.3 ${nun};color:${quiet};}
.mar-jredo label[hidden]{display:none;}
.mar-jobs .mar-jredo-note{font:700 14px/1.45 ${nun};color:${quiet};}
.mar-jobs .mar-jredo-note:empty{display:none;}
.mar-jobs .mar-jredo-note.mar-jredo-warn{color:${bad};font-weight:800;}
.mar-jredo-acts{width:100%;max-width:640px;}
/* technical details */
.mar-job-tech{width:100%;border-top:1.5px solid #3B3A5A14;padding-top:6px;font:600 14px/1.5 ${nun};color:${quiet};}
.mar-job-tech summary{width:max-content;min-height:36px;padding:0 10px 0 4px;border-radius:10px;font:700 15px/36px ${nun};cursor:pointer;}
.mar-job-tech dl{display:grid;grid-template-columns:max-content minmax(0,1fr);gap:2px 16px;}
.mar-job-tech dd{color:${UI.ink};overflow-wrap:anywhere;font-variant-numeric:tabular-nums;}
.mar-job-tech>dl{padding:4px 4px 10px;}
.mar-job-tech ol{display:flex;flex-direction:column;gap:10px;}
.mar-job-tech ol>li{padding:12px 14px;border-radius:12px;background:#3B3A5A0A;box-shadow:inset 3px 0 0 var(--acc);}
.mar-job-tech h5{margin:0 0 6px;font:800 14.5px/1.4 ${nun};color:${UI.ink};}
.mar-job-tech h5 span{font-weight:600;}
.mar-jobs .mar-job-tech .mar-jtext{margin-bottom:8px;font-size:14.5px;color:${UI.ink};}
.mar-job-tech li>div>p:not(.mar-jtext){margin-top:8px;}
.mar-job-tech ul{color:${UI.ink};overflow-wrap:anywhere;}
.mar-job-techacts{display:flex;flex-wrap:wrap;gap:8px;margin-top:10px;}
.mar-jobs .mar-job-techacts .mar-jact{min-height:36px;font-size:14px;padding:0 14px;}
.mar-job-logslot .mar-lg{height:min(420px,60vh);margin-top:12px;color:${UI.ink};}
.mar-jobs .mar-lg button{border:0;color:${UI.ink};}
.mar-jobs .mar-lg .mar-lg-new{color:${UI.surface};}
@container (max-width:560px){.mar-jf-row{flex-direction:column;}.mar-jf-row>span{flex:none;}}
@media (max-width:560px){.mar-job-title{font-size:22px;}}
`;
