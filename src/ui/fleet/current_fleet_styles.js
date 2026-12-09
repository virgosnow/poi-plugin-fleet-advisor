'use strict';
module.exports=`
.paa-current-status{overflow-anchor:none;--paa-supply-warning:#a46716;--paa-damage-small:#997100;--paa-damage-medium:#b45e17;--paa-damage-heavy:#b42336}
:is(.bp6-dark,.bp5-dark,.bp4-dark,.bp3-dark,[data-theme=dark]) .paa-current-status{--paa-supply-warning:#e7b35b;--paa-damage-small:#e9ce63;--paa-damage-medium:#f1a15d;--paa-damage-heavy:#ff8080}
.paa-fleet-chevron{display:block;flex:none;transform:rotate(0deg)}.paa-fleet-chevron[data-open=true]{transform:rotate(90deg)}
.paa-current-status .paa-wb-columns{align-items:start}.paa-current-status .paa-wb-left{gap:6px}.paa-current-status[data-kind=manual] .paa-wb-right{gap:6px}.paa-current-status .paa-fleet-status-body>.paa-wb-ships{margin-top:6px}
.paa-current-status .paa-fleet-section-heading{display:flex;align-items:center;min-height:36px}.paa-current-status h3{font-size:13px;line-height:20px;font-weight:600}
.paa-current-status .paa-source-list>button{margin:0;min-height:90px}.paa-fleet-choice-state{display:flex;justify-content:space-between;gap:8px;font-size:11px;line-height:18px;color:var(--paa-muted)}.paa-fleet-choice-state[data-state=away]{color:var(--paa-accent)}.paa-fleet-choice-state time{font-variant-numeric:tabular-nums}
.paa-current-status .paa-source-title{display:grid;grid-template-columns:auto minmax(0,1fr) auto;gap:8px}.paa-fleet-choice-name{font-size:11px;color:var(--paa-muted);overflow:hidden;text-overflow:ellipsis;white-space:nowrap;min-width:0}.paa-fleet-choice-state>span{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.paa-fleet-choice-state time{flex:none}
.paa-fleet-heading{display:flex;align-items:center;justify-content:space-between;gap:12px;min-height:36px}.paa-fleet-heading>div:first-child{display:flex;align-items:baseline;gap:8px;min-width:0;flex-wrap:wrap}.paa-fleet-heading h3{white-space:nowrap}.paa-fleet-heading .paa-muted{font-size:11px;overflow:hidden;text-overflow:ellipsis;max-width:220px;white-space:nowrap}
.paa-fleet-duty{display:flex;align-items:center;justify-content:flex-end;flex-wrap:wrap;gap:2px 8px;font-size:11px;color:var(--paa-muted);line-height:18px}.paa-fleet-duty[data-state=away]{color:var(--paa-accent)}.paa-fleet-duty time{font-size:13px;font-weight:600;font-variant-numeric:tabular-nums}
.paa-current-status :is(.paa-fleet-choice-state,.paa-fleet-duty)[data-supply=true]{color:var(--paa-supply-warning)}
.paa-fleet-metrics{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px}.paa-fleet-metric{display:flex;flex-direction:column;gap:2px;height:62px;padding:7px 10px;justify-content:center;min-width:0;border-radius:8px;background:var(--paa-soft);font-size:var(--paa-metric-heading-size);font-weight:600;line-height:var(--paa-metric-heading-height);color:var(--paa-muted)}.paa-fleet-metric>.paa-fleet-metric-heading{display:flex;align-items:center;justify-content:space-between;gap:5px;height:var(--paa-metric-heading-height)}.paa-fleet-metric>.paa-fleet-metric-parts{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:8px;min-width:0}.paa-fleet-metric-part{display:flex;align-items:baseline;gap:6px;min-width:0}.paa-fleet-metric-part>span{font-size:var(--paa-metric-hint-size);font-weight:400;line-height:var(--paa-metric-heading-height);white-space:nowrap}.paa-fleet-metric-part strong{font-size:var(--paa-metric-value-size);line-height:var(--paa-metric-heading-height);font-weight:600;font-variant-numeric:tabular-nums;white-space:nowrap;color:var(--paa-text)}.paa-fleet-metric-part+.paa-fleet-metric-part{border-left:1px solid var(--paa-line);padding-left:8px}.paa-fleet-metric .air strong{color:var(--paa-accent)}.paa-fleet-metric .los strong,.paa-fleet-metric .morale strong{color:var(--paa-good)}.paa-fleet-metric .speed strong{font-size:var(--paa-metric-heading-size);color:var(--paa-speed-color)}.paa-fleet-metric .income strong{color:#906817}:is(.bp6-dark,.bp5-dark,.bp4-dark,.bp3-dark,[data-theme=dark]) .paa-fleet-metric .income strong{color:#e2bd68}
.paa-fleet-metric>.paa-fleet-metric-heading,.paa-fleet-metric>span{font-size:11px;font-weight:400}
.paa-fleet-metric.combat>.paa-fleet-metric-parts{grid-template-columns:minmax(0,.65fr) minmax(0,1fr) minmax(0,1.35fr)}.paa-fleet-metric-part>span{min-width:0;overflow:hidden;text-overflow:ellipsis}.paa-fleet-metric-part strong{flex:none}
.paa-current-status .paa-wb-ship{cursor:default}.paa-current-status .paa-wb-ship-head{grid-template-rows:minmax(37px,auto)}.paa-fleet-ship-heading{min-width:0;align-self:start}.paa-fleet-ship-state{display:flex;flex-direction:column;gap:6px;font-size:11px;line-height:18px}
${require('../components/ship_card_styles').portrait}.paa-current-status .paa-fleet-ship-actions{grid-column:3;grid-row:1;display:flex;align-items:center;justify-content:flex-end;gap:4px;min-width:0;font-size:11px;line-height:18px;white-space:nowrap}
.paa-fleet-ship-actions :is(.paa-fleet-health,.paa-fleet-supply){display:inline-flex;align-items:center;justify-content:center;padding:1px 6px;border:1px solid color-mix(in srgb,currentColor 35%,transparent);border-radius:4px;color:var(--paa-good);background:color-mix(in srgb,currentColor 9%,transparent)}
.paa-fleet-health[data-health=小破]{color:var(--paa-damage-small)}.paa-fleet-health[data-health=中破]{color:var(--paa-damage-medium)}.paa-fleet-health[data-health=大破]{color:var(--paa-damage-heavy)}.paa-fleet-supply[data-supply-state=low]{color:var(--paa-supply-warning)}.paa-fleet-health:is([data-health=轻伤],[data-health=待同步]),.paa-fleet-supply[data-supply-state=unknown]{color:var(--paa-muted)}
.paa-fleet-section-line{display:flex;align-items:center;justify-content:space-between;gap:10px;min-width:0}.paa-fleet-section-line>h3{white-space:nowrap;flex:none}
${require('../components/ship_card_styles').stats}${require('../components/ship_card_styles').readonlyGear}.paa-fleet-warning{font-size:11px;color:#ce934c}.paa-fleet-empty{display:grid;place-items:center;min-height:220px;border:1px dashed var(--paa-line);border-radius:10px;color:var(--paa-muted);font-size:13px}
.paa-fleet-running{display:flex;align-items:center;justify-content:space-between;gap:10px;font-size:12px}.paa-fleet-running>button{color:var(--paa-bad);border-color:var(--paa-bad);position:relative;z-index:2}
/* Share only the title row; each column's body keeps its own height. */
.paa-fleet-selector-body{display:flex;flex-direction:column;gap:8px;min-width:0;align-self:start}.paa-fleet-status-body{display:flex;flex-direction:column;gap:6px;min-width:0;align-self:start}
/* Match the normal/expedition left-column typography and card treatment. */
.paa-current-status .paa-wb-left{font-size:14px;line-height:22px}
.paa-current-status .paa-wb-left h3{font-size:14px;line-height:22px;font-weight:600}
.paa-current-status .paa-wb-left .paa-source-list{padding:0;gap:12px}
.paa-current-status .paa-wb-left .paa-source-list>button{padding:14px 16px;gap:8px;border-radius:10px;background:var(--paa-card)}
.paa-current-status .paa-wb-left .paa-source-list>button:is(:hover,[data-selected=true]):not(:disabled){background:color-mix(in srgb,var(--paa-accent) 8%,var(--paa-card));border-color:color-mix(in srgb,var(--paa-accent) 42%,var(--paa-line));color:var(--paa-text)}
.paa-current-status .paa-wb-left .paa-source-list>button[data-selected=true]{box-shadow:inset 2px 0 0 color-mix(in srgb,var(--paa-accent) 60%,var(--paa-card))}
.paa-current-status .paa-wb-left .paa-source-title strong{font-size:14px;line-height:22px;font-weight:600}
.paa-current-status .paa-wb-left :is(.paa-source-title small,.paa-fleet-choice-name){font-size:12px;line-height:18px}
.paa-current-status .paa-wb-left .paa-source-ships{flex-wrap:nowrap;gap:5px}
.paa-current-status .paa-wb-left .paa-source-portrait{flex:1 1 0;min-width:0;max-width:56px;height:30px}
.paa-current-status .paa-wb-left .paa-fleet-choice-state{align-items:center;font-size:14px;line-height:22px}
.paa-current-status .paa-wb-left .paa-fleet-choice-state time{font-weight:600;white-space:nowrap}
@container(min-width:781px){
 .paa-current-status[data-kind=manual] :is(.paa-wb-left,.paa-wb-right){padding:0;border:0;background:transparent}
 .paa-current-status[data-kind=manual] .paa-wb-right{display:flex;flex-direction:column;gap:0;min-width:0}
 .paa-current-status .paa-wb-right>.paa-fleet-heading{align-self:stretch;box-sizing:content-box;padding:12px 12px 0;border:1px solid var(--paa-line);border-bottom:0;border-radius:12px 12px 0 0;background:var(--paa-card)}
 .paa-current-status .paa-fleet-status-body{padding:6px 12px 12px;border:1px solid var(--paa-line);border-top:0;border-radius:0 0 12px 12px;background:var(--paa-card);align-self:stretch}
 .paa-current-status .paa-fleet-selector-body{gap:12px}
}
@container(max-width:780px){
 .paa-current-status[data-kind=manual] .paa-wb-columns{gap:12px}
 .paa-current-status .paa-fleet-selector-body,.paa-current-status .paa-fleet-status-body{display:contents}
 .paa-current-status[data-kind=manual] .paa-wb-left,.paa-current-status[data-kind=manual] .paa-wb-right{display:contents}
 .paa-current-status[data-kind=manual] .paa-current-fleets{order:0}
 .paa-current-status .paa-fleet-heading{order:1;padding:4px 0}.paa-current-status .paa-fleet-status-body>.paa-wb-ships{margin-top:0}.paa-current-status .paa-fleet-metrics{order:2}.paa-current-status .paa-wb-ships{order:4}
 .paa-current-status .paa-fleet-running{order:1}.paa-current-status .paa-operation-feedback,.paa-current-status .paa-fleet-warning{order:3}.paa-current-status .paa-fleet-empty{order:4}
 .paa-current-status .paa-source-list>button{min-height:88px}.paa-current-status .paa-fleet-duty{max-width:60%}
 .paa-current-status .paa-source-title{grid-template-columns:minmax(0,1fr) auto;gap:0 5px}.paa-current-status .paa-source-title strong{grid-column:1;grid-row:1}.paa-current-status .paa-source-title small{grid-column:2;grid-row:1}.paa-fleet-choice-name{grid-column:1 / -1;grid-row:2;line-height:16px}
 .paa-current-status .paa-wb-left .paa-source-list{gap:12px}
 .paa-current-status .paa-wb-left .paa-source-list>button{padding:12px;gap:8px}
}
@container(max-width:600px){.paa-fleet-metrics{grid-template-columns:minmax(0,1fr)}.paa-fleet-metric-part{justify-content:space-between}}
@container(max-width:380px){.paa-fleet-metric>.paa-fleet-metric-parts{gap:4px}.paa-fleet-metric-part{gap:4px}.paa-fleet-metric-part+.paa-fleet-metric-part{padding-left:4px}}
@container(max-width:480px){.paa-fleet-duty time{font-size:12px}.paa-current-status .paa-fleet-heading .paa-muted{max-width:120px}}
/* Four live fleets in a compact two-by-two grid, followed by actionable tasks. */
.paa-current-status[data-kind=manual] .paa-current-fleets .paa-source-list{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px;height:auto;max-height:none;overflow:visible}
.paa-current-status[data-kind=manual] .paa-current-fleets{box-sizing:border-box;flex-direction:column;gap:6px;padding:12px 16px 16px;border:1px solid var(--paa-line);border-radius:10px;background:var(--paa-card)}
.paa-current-status .paa-wb-left .paa-current-fleets .paa-source-list>button{min-width:0;min-height:0;padding:9px 10px;gap:5px}
.paa-current-status .paa-current-fleets .paa-source-list>button:not(:disabled),.paa-current-status .paa-current-fleets .paa-source-list>button:not(:disabled) *{cursor:pointer}
.paa-current-status .paa-current-fleets .paa-source-list>button:disabled,.paa-current-status .paa-current-fleets .paa-source-list>button:disabled *{cursor:default}
.paa-current-status .paa-current-fleets .paa-source-title{grid-template-columns:minmax(0,1fr) auto;gap:1px 4px}
.paa-current-status .paa-current-fleets .paa-source-title strong{grid-column:1;grid-row:1}
.paa-current-status .paa-current-fleets .paa-source-title small{grid-column:2;grid-row:1}
.paa-current-status .paa-current-fleets .paa-fleet-choice-name{grid-column:1 / -1;grid-row:2}
.paa-current-status .paa-current-fleets .paa-source-portrait{max-width:42px;height:24px}
.paa-current-status .paa-wb-left .paa-current-fleets .paa-fleet-choice-state{font-size:11px;line-height:17px;flex-wrap:wrap;gap:0 4px}
.paa-overview-quests{box-sizing:border-box;min-width:0;margin:0;padding:14px 16px;border:1px solid var(--paa-line);border-radius:10px;background:var(--paa-card)}
.paa-overview-quests-heading{display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:8px;margin-bottom:10px}
.paa-overview-quests-heading h3{flex:1 0 auto;min-width:0;margin:0;white-space:nowrap}.paa-overview-quests-empty{margin:0;line-height:20px;color:var(--paa-muted);font-size:12px}
.paa-overview-game-description{min-width:0;font-size:12px;line-height:20px;white-space:pre-wrap;overflow-wrap:anywhere}
.paa-overview-quest-tabs{display:flex;align-items:center;flex-wrap:wrap;max-width:100%;gap:2px;padding:2px;border:0;border-radius:7px;background:var(--paa-bg)}
.paa .paa-overview-quest-tabs button{display:flex;align-items:center;gap:4px;min-height:24px;padding:2px 7px;border:0;background:transparent;color:var(--paa-muted);font-size:11px;line-height:18px}
.paa .paa-overview-quest-tabs button[aria-pressed=true]{background:var(--paa-soft);color:var(--paa-accent)}.paa-overview-quest-tabs button span{font-variant-numeric:tabular-nums;font-size:10px;opacity:.85}
.paa-overview-quests-error{margin:0 0 8px;color:#e97777;font-size:12px}
.paa-overview-quests-list{display:flex;flex-direction:column;gap:12px;max-height:min(460px,55vh);overflow-y:auto;overflow-x:hidden;overscroll-behavior:contain;scrollbar-gutter:stable;padding:2px 3px 2px 2px}
.paa-overview-quests-list::-webkit-scrollbar{width:9px}.paa-overview-quests-list::-webkit-scrollbar-track{border:3px solid transparent;border-radius:8px;background:color-mix(in srgb,var(--paa-muted) 15%,transparent);background-clip:padding-box}.paa-overview-quests-list::-webkit-scrollbar-thumb{border:2px solid transparent;border-radius:8px;background:color-mix(in srgb,var(--paa-muted) 65%,transparent);background-clip:padding-box;min-height:32px}.paa-overview-quests-list::-webkit-scrollbar-thumb:hover{background-color:var(--paa-muted)}.paa-overview-quests-list::-webkit-scrollbar-button{display:none}
.paa-overview-quests-list:focus-visible{outline:2px solid var(--paa-accent);outline-offset:2px}
.paa-overview-quest{min-width:0;padding:10px 11px;border:1px solid var(--paa-line);border-radius:9px;background:color-mix(in srgb,var(--paa-bg) 70%,var(--paa-card))}
.paa-overview-quest-meta{display:flex;align-items:center;flex-wrap:wrap;gap:4px 8px;margin-left:auto;min-height:19px;color:var(--paa-muted);font-size:11px;line-height:16px}.paa-overview-quest-meta [data-active=true]{color:var(--paa-accent)}
.paa-overview-quest-category{padding:0 5px;border-radius:4px;background:var(--paa-soft);color:var(--paa-muted);font-size:10px}.paa-overview-quest-heading{display:flex;align-items:baseline;gap:7px;min-width:0;margin:0}.paa-current-status .paa-overview-quest h4{margin:0;min-width:0;font-size:13px;line-height:19px;font-weight:600;overflow-wrap:anywhere}
.paa-overview-quest ul{display:flex;flex-direction:column;gap:4px;list-style:none;padding:0;margin:0}.paa-overview-quest li{min-width:0;font-size:12px;line-height:18px;overflow-wrap:anywhere}.paa-overview-quest li.paa-overview-goal{display:flex;align-items:flex-start;min-height:20px;gap:5px}.paa-overview-goal-content{min-width:0;flex:1}.paa-overview-goal-content>small{margin-left:6px;color:var(--paa-muted)}.paa-overview-goal-label{display:inline-block;padding:0;color:var(--paa-text);line-height:20px}
.paa .paa-overview-quest-target{display:flex;align-items:center;gap:6px;width:100%;min-width:0;min-height:30px;padding:5px 0;border:0;border-radius:6px;background:transparent;color:var(--paa-text);font-size:12px;line-height:18px;text-align:left;white-space:normal;overflow-wrap:anywhere}.paa .paa-overview-quest-target:hover:not(:disabled){background:var(--paa-soft)}.paa .paa-overview-quest-target:focus-visible{outline:2px solid var(--paa-accent);outline-offset:2px}.paa .paa-overview-quest-target:disabled{opacity:.55}.paa-overview-target-label{flex:1;min-width:0}.paa-overview-target-arrow{flex:none;color:var(--paa-accent);font-size:16px;line-height:16px}.paa-overview-goal-status{flex:none;color:var(--paa-muted);font-size:10px;line-height:16px;white-space:nowrap;font-variant-numeric:tabular-nums}.paa-overview-goal-status[data-complete=true]{color:var(--paa-good)}.paa-overview-goal[data-complete=true] .paa-overview-quest-target{color:var(--paa-muted);border-color:transparent;background:transparent}.paa-overview-quest-choices{display:flex;flex-wrap:wrap;gap:4px;margin-top:3px}.paa .paa-overview-quest-choices .paa-overview-quest-target{width:auto;flex:1 1 100px}
.paa-overview-target-label strong{color:var(--paa-accent);font-size:13px;font-variant-numeric:tabular-nums}.paa-overview-goal[data-complete=true] .paa-overview-target-label strong{color:inherit}
.paa-overview-rewards{min-width:0;margin:6px 0 10px;padding:8px 10px;border:1px solid var(--paa-line);border-radius:7px;background:color-mix(in srgb,var(--paa-soft) 55%,var(--paa-card));font-size:11px}.paa-overview-reward-summary,.paa-overview-reward-details{display:flex;flex-direction:column;gap:5px;min-width:0}.paa-overview-reward-resources{display:flex;flex-wrap:wrap;align-items:center;gap:4px 9px;min-width:0;color:var(--paa-muted)}.paa-overview-reward-summary[data-has-details=true] .paa-overview-reward-resources{padding-top:5px;border-top:1px solid var(--paa-line)}.paa-overview-resources-label{white-space:nowrap}.paa-overview-reward-list,.paa-overview-reward-items{display:flex;flex-wrap:wrap;gap:3px 8px;min-width:0}.paa-overview-reward{display:inline-flex;align-items:center;gap:3px;font-variant-numeric:tabular-nums}.paa-overview-rewards-unknown{color:var(--paa-muted);font-size:10px}.paa-overview-reward-choice{display:flex;flex-wrap:wrap;align-items:center;gap:3px 8px;min-width:0;color:var(--paa-text);overflow-wrap:anywhere}.paa-overview-reward-choice>span:first-child{color:var(--paa-muted);white-space:nowrap}.paa-overview-reward-item{display:inline-flex;align-items:center;gap:3px;min-width:0;font-size:12px;font-weight:500;line-height:18px}.paa-overview-reward-item img{width:15px;height:15px;object-fit:contain;flex:none}.paa-overview-reward-item>span{overflow-wrap:anywhere}
@container(max-width:780px){.paa-overview-quests{order:0;margin:0;padding:12px;border:1px solid var(--paa-line);border-radius:10px;background:var(--paa-card)}}
.paa-overview-reward-choice+.paa-overview-reward-choice{padding-top:5px;border-top:1px solid var(--paa-line)}
.paa-overview-task-goals{margin-top:6px!important}.paa-overview-quest .paa-quest-requirements{margin-top:8px}
`;
