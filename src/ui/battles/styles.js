'use strict';
module.exports=`
.paa-battle-tools{position:relative;z-index:1;display:flex;flex:none}
.paa .paa-tabs .paa-battle-tools button{display:flex;align-items:center;justify-content:center;gap:5px;min-width:36px;padding:5px 8px;font-weight:600;border-color:transparent;background:transparent}
.paa .paa-tabs .paa-battle-tools button[aria-pressed=true]{color:var(--paa-accent)}
@container paa-pane (max-width:600px){.paa-battle-tools span{display:none}}
@container paa-pane (max-width:465px){
  .paa .paa-masthead .paa-tabs>.paa-mode-tab{flex-direction:column;gap:1px;font-size:12px;white-space:normal;overflow-wrap:anywhere}
  .paa .paa-masthead .paa-tabs:has(.paa-settings-tools[data-expanded=true])>.paa-mode-tab>svg{display:none}
}
@container paa-pane (max-width:370px){
  .paa .paa-masthead .paa-tabs{gap:1px;flex-wrap:wrap}
  .paa .paa-masthead .paa-tabs>.paa-mode-tab{min-width:34px}
  .paa .paa-masthead .paa-settings-tools[data-expanded=true]{margin-inline-start:auto}
}
.paa-battles{display:flex;flex-direction:column;min-width:0;gap:10px;font-size:13px;line-height:1.5;font-variant-numeric:tabular-nums;overflow-wrap:anywhere}
.paa-battles :is(button,select,input){font-size:12px;padding:4px 8px;min-height:29px}
.paa-battle-controls{display:grid;grid-template-columns:minmax(0,1fr);gap:10px;padding:10px 12px}
.paa-battle-toolbar,.paa-battle-confirm,.paa-battle-meta,.paa-battle-filters,.paa-battle-paging{display:flex;flex-wrap:wrap;align-items:center;gap:6px}
.paa-battle-toolbar>[role=group]{margin-inline-end:auto;display:flex;gap:2px;border-radius:7px;padding:2px;background:var(--paa-bg)}
.paa-battle-toolbar>[role=group]>button{font-weight:600;color:var(--paa-muted);background:transparent;border-color:transparent;padding-inline:12px}
.paa-battle-toolbar>[role=group]>button[aria-pressed=true]{color:var(--paa-accent);background:var(--paa-card);border-color:var(--paa-line)}
.paa-battle-confirm{padding:10px;justify-content:flex-end;background:var(--paa-soft);border-radius:7px;font-size:12px}
.paa-battle-confirm p{flex-basis:100%}
.paa-battle-confirm button:last-child,.paa-battle-filters button[type=submit]{font-weight:600;color:var(--paa-accent);border-color:var(--paa-accent)}
.paa-battle-filters{align-items:flex-end;gap:6px 8px;font-size:12px}
.paa-battle-filters label{display:grid;gap:2px;flex:1 1 72px;color:var(--paa-muted);margin:0;min-width:0;font-weight:400}
.paa-battle-filters label:has([type=date]){flex-basis:134px}
.paa-battle-filters label:last-of-type{flex-basis:112px}
.paa-battle-filters :is(input,select){width:100%;min-width:0;height:30px;padding-inline:6px}
.paa-battle-filters input::-webkit-calendar-picker-indicator{cursor:pointer;background-color:var(--paa-muted);background-image:none;mask:center / contain no-repeat url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='16' height='16' fill='none' stroke='black' stroke-width='1.4'%3E%3Crect x='1' y='3' width='14' height='12' rx='2'/%3E%3Cpath d='M1 7h14M5 1v4M11 1v4'/%3E%3C/svg%3E")}
.paa-battle-results{min-width:0;overflow:auto;max-height:max(220px,calc(var(--paa-workspace-height,100vh) - 156px));scrollbar-width:thin}
.paa-battle-paging,.paa-battle-validation>.paa-battle-meta{padding:8px 12px;background:var(--paa-card);border-bottom:1px solid var(--paa-line);position:sticky;top:0;z-index:1}
.paa-battle-paging span{color:var(--paa-muted);font-size:12px;min-width:48px;text-align:center}
.paa-battle-paging strong{margin-inline-end:auto}
.paa-battle-results article+article{border-top:1px solid var(--paa-line)}
.paa-battles button.paa-battle-row{width:100%;display:grid;grid-template-columns:14px 114px 48px minmax(0,1fr) auto 28px;align-items:center;gap:6px 10px;padding:9px 12px;text-align:start;border:0;border-radius:0;scroll-margin-top:48px}
.paa-battles button.paa-battle-row:focus-visible{outline-offset:-2px}
.paa-battles .paa-battle-row:is(:hover,[aria-expanded=true]){background:var(--paa-soft)}
.paa-battle-row[aria-expanded=true]>svg{transform:rotate(90deg);color:var(--paa-accent)}
.paa-battle-row time,.paa-battle-origin,.paa-battle-meta{font-size:12px;color:var(--paa-muted)}
.paa-battle-row strong,.paa-battle-meta strong{color:var(--paa-text);font-size:13px}
.paa-battle-row b,.paa-battle-node b{font-size:14px;text-align:center;color:var(--paa-muted);border-radius:5px;background:var(--paa-bg);padding:2px 6px}
.paa-battle-row b:is([data-rank=SS],[data-rank=S],[data-rank=A]),.paa-battles [data-eligible=true]{color:var(--paa-good)}
.paa-battle-row b:is([data-rank=D],[data-rank=E]),.paa-battles [data-hit="2"]{color:var(--paa-bad)}
.paa-battle-origin:is([data-match=manual],[data-match=applied]){color:var(--paa-accent)}
.paa-battles .paa-battle-empty{color:var(--paa-muted);padding:28px 12px;text-align:center}
.paa-battles .paa-battle-caution{color:var(--paa-bad);font-weight:600}
.paa-battle-detail{display:grid;grid-template-columns:minmax(0,1fr);gap:12px;padding:12px 16px;border-inline-start:3px solid var(--paa-accent);font-size:12px;background:var(--paa-bg)}
.paa-battle-meta{gap:3px 12px}
.paa-battle-comparison,.paa-battle-node,.paa-battle-roster>div{display:grid;grid-template-columns:minmax(0,1fr);gap:4px;background:var(--paa-card);border:1px solid var(--paa-line);border-radius:7px;padding:8px 10px}
.paa-battle-node,.paa-battle-roster{margin-top:6px}
.paa-battle-roster{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,260px),1fr));gap:6px}
.paa-battle-roster>div{align-content:start}
.paa-battle-node button.paa-battle-attacks{padding:3px 0;color:var(--paa-accent);border:0;min-height:24px}
.paa-battle-attacks::before{content:'';display:inline-block;width:6px;height:6px;border:solid currentColor;border-width:0 1.5px 1.5px 0;transform:rotate(-45deg);margin:0 6px 2px 2px}
.paa-battle-attacks[aria-expanded=true]::before{transform:rotate(45deg)}
.paa-battle-scroll{overflow:auto;scrollbar-width:thin;max-height:43vh}
.paa-battle-validation .paa-battle-scroll{max-height:none}
.paa-battles table{border-collapse:collapse;width:100%;color:inherit;font-size:12px;line-height:1.4}
.paa-battles :is(th,td){padding:6px 8px;white-space:nowrap;text-align:start}
.paa-battles th{font-weight:500;color:var(--paa-muted);background:var(--paa-card);position:sticky;top:0}
.paa-battles tr{border-bottom:1px solid var(--paa-line)}
.paa-battles tbody tr:last-child{border-bottom:0}
.paa-battles tbody tr:hover{background:var(--paa-soft)}
.paa-battle-validation :is(th,td):nth-child(n+4),.paa-battle-comparison :is(th,td):nth-child(n+2),.paa-battle-node :is(th,td):last-child{text-align:end}
@container paa-pane (max-width:640px){
  .paa-battle-controls,.paa-battle-detail{padding:8px}
  .paa-battles button.paa-battle-row{grid-template-columns:14px minmax(108px,auto) minmax(32px,1fr) minmax(55px,auto) 26px;gap:3px 6px;padding:8px}
  .paa-battle-row .paa-battle-path{grid-column:2/-1;grid-row:2;color:var(--paa-muted)}
  .paa-battle-row .paa-battle-path:empty{display:none}
  .paa-battle-filters label:has([type=date]){flex-basis:calc(50% - 4px)}
}
@container paa-pane (max-width:360px){
  .paa-battles button.paa-battle-row{grid-template-columns:14px auto 1fr 26px}
  .paa-battle-row .paa-battle-origin:not(:empty){grid-column:2/-1;grid-row:3}
  .paa-battle-row .paa-battle-origin:empty{display:none}
}
`;
