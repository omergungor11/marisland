import { UI } from '../content/palette.ts';
import { mixHex } from './hud-math.ts';

/**
 * Session'lar → Agent · Skill (TASK-734, `board-studio.ts`), on top of `schedule-styles.ts`, and the
 * agent choice where a session starts. Text wraps; only a file scrolls inside its own box.
 */
const muted = (k: number): string => mixHex(UI.ink, UI.muted, k);
const nun = "'Nunito',sans-serif";

export const STUDIO_CSS = `
.mar-stu-isles{margin-bottom:10px;}
.mar-stu-lists{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,330px),1fr));gap:14px 12px;align-items:start;}
.mar-stu-kind{min-width:0;}
.mar-stu-kind .mar-sch-bar{margin-bottom:3px;}
.mar-stu-kind .mar-sch-bar h3{margin:0 auto 0 0;}
.mar-stu .mar-stu-what,.mar-stu .mar-stu-none{margin:0 2px 8px;font:700 12px/1.4 ${nun};color:${muted(0.3)};}
.mar-stu .mar-stu-none{font-weight:800;color:${UI.ink};}
.mar-stu .mar-stu-desc{font:700 12.5px/1.35 ${nun};}
.mar-stu-tpl{display:flex;flex-wrap:wrap;align-items:center;gap:5px;margin:0 2px 10px;font:800 12px/1.3 ${nun};}
.mar-stu-tpl small{flex:1 0 100%;}
.mar-stu small{font:700 11.5px/1.35 ${nun};color:${muted(0.3)};}
.mar-stu-off{margin-bottom:12px;padding:10px 12px;border-radius:14px;background:#FFF0CC;box-shadow:inset 0 0 0 1.5px #E0A21F;font:700 12.5px/1.45 ${nun};}
.mar-stu-off p{margin-top:4px!important;}
.mar-stu-off code{overflow-wrap:anywhere;}
.mar-stu .mar-sch-note[data-n="ok"]{background:#2F6B3B1C;box-shadow:none;color:#24552E;}
.mar-stu .mar-stu-public{margin-bottom:10px;}
.mar-stu .mar-stu-file{margin:6px 0 10px;max-height:min(46vh,420px);overflow:auto;padding:9px 11px;border-radius:10px;background:#3B3A5A0D;font:500 11.5px/1.5 ui-monospace,Menlo,monospace;color:${UI.ink};white-space:pre-wrap;overflow-wrap:anywhere;scrollbar-width:thin;}
.mar-stu .mar-stu-file:focus-visible{outline:2.5px solid ${UI.ink};outline-offset:-2.5px;}
.mar-stu-diff span{display:block;padding-left:2ch;text-indent:-2ch;}
.mar-stu-diff span[data-d="+"]{background:#2F6B3B22;}
.mar-stu-diff span[data-d="-"]{background:#E2574C22;}
.mar-stu-diff i{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%);}
.mar-stu-diff{position:relative;}
.mar-stu h4{margin:10px 0 0;font:800 12.5px/1.3 ${nun};}
.mar-stu .mar-stu-facts dt{width:96px;}
.mar-stu-name{display:flex;align-items:center;gap:6px;}
.mar-stu-name b{flex:none;font:800 13px/1 ${nun};}
.mar-stu-name .mar-ainput{flex:1;min-width:0;}
.mar-stu .mar-ainput[readonly]{opacity:.65;}
.mar-stu-tools{display:flex;flex-wrap:wrap;gap:5px;}
.mar-stu-tools .mar-asf{padding:7px 11px;font-size:12px;}
.mar-stu .mar-stu-body{min-height:150px;font:500 12px/1.5 ui-monospace,Menlo,monospace;}
.mar-stu .mar-aerr{margin:4px 0 8px;overflow-wrap:anywhere;}
.mar-stu-pick{display:flex;align-items:center;gap:8px;min-width:0;font:800 12px/1.2 ${nun};color:${muted(0.25)};}
.mar-stu-pick[hidden]{display:none;}
.mar-stu-pick select{flex:1;min-width:0;height:33px;padding:0 8px;cursor:pointer;text-overflow:ellipsis;}
.mar-ses-foot .mar-stu-pick{flex:1 0 100%;}
.mar-acard-form .mar-stu-pick{margin:6px 0;}
/* Projeler: a brand's knowledge (TASK-738, board-brand.ts) */
.mar-brands{display:flex;flex-wrap:wrap;align-items:center;gap:6px;margin:0 2px 10px;font:800 12px/1.2 ${nun};color:${muted(0.25)};}
.mar-brands[hidden]{display:none;}
.mar-sch.mar-brand{padding:0;}
.mar-brand[hidden]{display:none;}
.mar-brand .mar-sch-bar h3{flex:1 0 100%;margin:0;}
.mar-brand-secs{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,300px),1fr));gap:8px;}
.mar-brand-secs section{min-width:0;padding:9px 12px 10px;border-radius:14px;background:#FFFFFF;box-shadow:0 2px 0 #3B3A5A14;}
.mar-brand-secs h4{margin:0 0 4px;}
.mar-brand-secs .mar-md{font:600 12.5px/1.45 ${nun};overflow-wrap:anywhere;}
.mar-brand-secs .mar-md :is(p,ul,ol){margin:0;}
.mar-brand-secs .mar-md ul,.mar-brand-secs .mar-md ol{padding-left:16px;list-style:revert;}
.mar-brand-secs p{font:600 12.5px/1.45 ${nun};white-space:pre-wrap;overflow-wrap:anywhere;}
.mar-brand-jobs{margin-top:14px;}
.mar-brand-jobs h4{margin:0 0 6px;}
.mar-brand-jobs ul{list-style:none;margin:0;padding:0;display:flex;flex-direction:column;gap:6px;}
.mar-brand-jobs li{display:flex;flex-direction:column;align-items:flex-start;gap:3px;min-width:0;padding:8px 12px 9px;border-radius:12px;background:#FFFFFF;box-shadow:0 2px 0 #3B3A5A14;overflow-wrap:anywhere;}
.mar-brand-jobs li b{font:800 12.5px/1.35 ${nun};}
.mar-brand-jobs li span{font:700 11px/1.35 ${nun};color:${muted(0.3)};font-variant-numeric:tabular-nums;}
.mar-brand-jobs li p{margin:0;font:600 12px/1.45 ${nun};}
.mar-brand-secs sup{margin-left:2px;font:800 9.5px/1 ${nun};color:${muted(0.3)};cursor:help;}
.mar-brand-hex{white-space:nowrap;}
.mar-brand-hex i{display:inline-block;width:11px;height:11px;margin-right:4px;border-radius:4px;box-shadow:inset 0 0 0 1px #3B3A5A40;vertical-align:-1px;}
.mar-brand-secs .mar-brand-src{display:flex;flex-wrap:wrap;gap:1px 10px;margin:7px 0 0;font:700 11px/1.4 ${nun};color:${muted(0.3)};white-space:normal;}
.mar-brand-secs p[data-none]{color:${muted(0.3)};}
.mar-brand .mar-brand-acts{margin:10px 0 8px;}
.mar-brand .mar-sch-note .mar-aform-acts{margin-top:7px;flex-wrap:wrap;}
`;
