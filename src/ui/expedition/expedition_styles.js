'use strict';
// Keep the expedition's visual treatment local to its left column.
module.exports=`
.paa-workbench[data-kind=expedition] .paa-wb-left{padding:16px;gap:12px;font-size:14px;line-height:22px}
.paa-workbench[data-kind=expedition] .paa-wb-left :is(h3,h4,summary,button,small,label,.paa-area-label,.paa-area-trigger strong,.paa-area-name,.paa-exp-section-head>span,.paa-exp-income-title>span,.paa-exp-unlock-list,.paa-exp-unlock-caption,.paa-exp-item-note,.paa-exp-condition-caption,.paa-exp-condition,.paa-exp-condition>strong,.paa-exp-condition-detail,.paa-exp-detail-table){font-size:14px;line-height:22px}
.paa-workbench[data-kind=expedition] .paa-wb-left :is(h3,h4){font-weight:600;margin:0;color:var(--paa-text)}
.paa-workbench[data-kind=expedition] .paa-wb-left>.paa-wb-context-controls{gap:12px;padding:0 0 8px;border:0;background:none}
.paa-workbench[data-kind=expedition] .paa-picker-title{flex:0 0 max-content;min-width:3.5em;color:var(--paa-text);font-size:14px;font-weight:600;line-height:22px;white-space:nowrap}
.paa-workbench[data-kind=expedition] .paa-wb-left .paa-area-picker{gap:10px}
.paa-workbench[data-kind=expedition] .paa-wb-left .paa-area-trigger{height:40px;min-height:40px;gap:8px;padding:7px 32px 7px 16px;border-radius:6px;background:var(--paa-card);color:var(--paa-text)}
.paa-workbench[data-kind=expedition] .paa-wb-left[data-calculating=true] .paa-wb-context-controls{position:relative}
.paa-workbench[data-kind=expedition] .paa-wb-left[data-calculating=true] .paa-wb-context-controls::after{content:'';position:absolute;inset:0;z-index:1;border-radius:8px;background:color-mix(in srgb,var(--paa-card) 55%,transparent);cursor:progress}
.paa-workbench[data-kind=expedition] .paa-wb-left .paa-area-trigger[aria-expanded=true]{border-radius:6px 6px 0 0}
.paa-area-picker[data-kind=expedition] .paa-mission-selected-state{flex:none}
.paa-exp-goal-field{display:flex;align-items:center;gap:10px;min-width:0}
.paa-exp-goal{box-sizing:border-box;height:40px;min-height:40px;display:flex;align-items:center;flex:1;min-width:0;gap:8px;padding:3px 3px 3px 16px;border:1px solid var(--paa-line);border-radius:6px;background:var(--paa-card)}
.paa-exp-goal-options{--paa-goal-gap:3px;--paa-goal-great-bg:#e8ca8980;--paa-goal-great-fg:#77521b;position:relative;display:grid;grid-template-columns:repeat(var(--paa-goal-count),minmax(0,1fr));flex:1;min-width:0;gap:var(--paa-goal-gap)}
.paa-exp-goal-options::before{content:'';position:absolute;z-index:0;inset:0 auto 0 0;width:calc((100% + var(--paa-goal-gap)) / var(--paa-goal-count) - var(--paa-goal-gap));transform:translateX(calc((100% + var(--paa-goal-gap)) * var(--paa-goal-index)));border-radius:3px;background:var(--paa-soft);opacity:var(--paa-goal-visible);pointer-events:none;transition:transform 200ms ease,background-color 200ms ease,opacity 120ms ease}
.paa-exp-goal-options[data-goal=great]::before{background:var(--paa-goal-great-bg)}
:is(.bp6-dark,.bp5-dark,.bp4-dark,.bp3-dark,[data-theme=dark]) .paa-exp-goal-options{--paa-goal-great-bg:#b58c4d55;--paa-goal-great-fg:#f0ce88}
.paa .paa-exp-goal button{position:relative;z-index:1;min-width:0;min-height:30px;padding:3px 4px;border:0;border-radius:3px;box-shadow:none;background:transparent;color:var(--paa-muted);white-space:normal}
.paa .paa-exp-goal button[aria-pressed=true]{background:transparent;color:var(--paa-text);font-weight:500}
.paa .paa-exp-goal button[data-goal=great][aria-pressed=true]{color:var(--paa-goal-great-fg)}
.paa .paa-exp-goal button:hover:not(:disabled):not([aria-pressed=true]){background:var(--paa-soft);color:var(--paa-text)}
.paa .paa-exp-goal button[data-goal=great]:hover:not(:disabled):not([aria-pressed=true]){background:color-mix(in srgb,var(--paa-goal-great-bg) 50%,transparent);color:var(--paa-goal-great-fg)}
@media(prefers-reduced-motion:reduce){.paa-exp-goal-options::before{transition:none}}
.paa-exp-condition-groups,.paa-exp-condition-group{display:inline-flex;flex-wrap:wrap;justify-content:flex-end;gap:2px 8px}.paa-exp-condition-part{white-space:nowrap}.paa-exp-condition-or{color:var(--paa-muted);font-weight:400}
.paa-exp-condition-detail .paa-exp-condition-group{max-width:100%;justify-content:flex-start}
.paa-exp-condition-detail .paa-exp-condition-part{min-width:0;white-space:normal;overflow-wrap:anywhere}
.paa-exp-condition-count,.paa-exp-condition-gap{white-space:nowrap;font-variant-numeric:tabular-nums}
.paa-exp-condition-gap{color:var(--paa-text);font-weight:600}
.paa-exp-condition-heading{display:flex;flex-wrap:wrap;justify-content:space-between;gap:0 8px}.paa-exp-condition-heading>span:last-child{margin-left:auto}
.paa-workbench[data-kind=expedition] .paa-wb-left [data-result-region=expedition]>.paa-wb-calculation-content{display:flex;flex-direction:column;gap:12px}
.paa-workbench[data-kind=expedition] .paa-wb-left :is(.paa-exp-time,.paa-exp-outcome,.paa-exp-income,.paa-exp-unlock){padding:14px 16px;border:1px solid var(--paa-line);border-radius:10px;background:var(--paa-card);color:var(--paa-text)}
.paa-workbench[data-kind=expedition] .paa-wb-left .paa-exp-section-head{min-height:24px;margin-bottom:9px;gap:8px}
.paa .paa-workbench[data-kind=expedition] .paa-wb-left:not([data-quest-focus=true])>.paa-wb-calculation-region>.paa-wb-calculation-content>.paa-exp-income.paa-exp-support{
  display:flex;flex-direction:column;flex:1 1 auto;min-height:0;box-sizing:border-box;overflow:auto
}
.paa-exp-support{container:expedition-support / inline-size}
.paa .paa-workbench[data-kind=expedition] .paa-wb-left:not([data-quest-focus=true])>.paa-wb-calculation-region>.paa-wb-calculation-content>.paa-exp-income:not(.paa-exp-support){
  display:flex;flex-direction:column;flex:1 1 auto;min-height:min-content;box-sizing:border-box
}
.paa-exp-income:not(.paa-exp-support)>*{zoom:var(--paa-exp-reward-scale,1)}
.paa-exp-income:not(.paa-exp-support)>.paa-exp-income-table{display:flex;flex-direction:column;flex:1 0 auto}
/* With conditions open, keep the reward card at its content height. */
.paa .paa-workbench[data-kind=expedition] .paa-wb-left:not([data-quest-focus=true])>.paa-wb-calculation-region>.paa-wb-calculation-content:has(.paa-exp-requirements[open])>.paa-exp-income:not(.paa-exp-support){flex:0 0 auto}
.paa .paa-workbench[data-kind=expedition] .paa-wb-calculation-content[data-exp-reward-probe] *,
.paa .paa-workbench[data-kind=expedition] .paa-wb-calculation-content[data-exp-reward-probe] details::details-content{transition:none!important;animation:none!important}
/* Wrapped reward names keep their natural height. Only spare space is capped. */
@supports (max-height:calc-size(max-content,max(42px,size))){
  .paa-exp-income:not(.paa-exp-support)>.paa-exp-income-table>.paa-exp-income-row:not(.paa-exp-income-heading){
    flex:1 0 auto;max-height:calc-size(max-content,max(42px,size))
  }
}
/* Long prerequisite chains and shortfalls can otherwise consume the entire
   result viewport. Keep their headings reachable and the rewards in view. */
.paa .paa-workbench[data-kind=expedition] .paa-wb-left [data-result-region=expedition]>.paa-wb-calculation-content:not([data-exp-room-probe]):has(>.paa-exp-income[data-exp-reward-priority]){
  gap:4px
}
.paa .paa-workbench[data-kind=expedition] .paa-wb-left:not([data-quest-focus=true])>.paa-wb-calculation-region>.paa-wb-calculation-content:not([data-exp-room-probe]):has(>.paa-exp-income[data-exp-reward-priority])>:is(.paa-exp-unlock,.paa-exp-time,.paa-exp-outcome){
  flex:0 1 auto;min-height:26px;padding-block:3px;overflow-y:auto;transition:none
}
.paa .paa-workbench[data-kind=expedition] [data-exp-room-probe]>:is(.paa-exp-unlock,.paa-exp-time,.paa-exp-outcome){transition:none!important}
.paa-exp-support .paa-exp-section-head{justify-content:space-between;flex:none}
.paa-exp-support-arrival{white-space:nowrap;color:var(--paa-muted)}
.paa-exp-support-arrival b{color:var(--paa-text);font-variant-numeric:tabular-nums}
.paa-exp-support-list{min-height:0;overflow:auto;overscroll-behavior:contain}
.paa .paa-workbench[data-kind=expedition] .paa-wb-left .paa-exp-support-list>.paa-exp-income-row{grid-template-columns:minmax(0,1fr) minmax(4.2em,auto) minmax(5.3em,auto)}
.paa-exp-support-ship{cursor:help}
.paa-workbench[data-kind=expedition] .paa-wb-left .paa-exp-support .paa-exp-support-ship{min-height:32px;padding-block:3px}
.paa-exp-support-ship [role=rowheader]{overflow:hidden;white-space:nowrap;text-overflow:ellipsis}
.paa-exp-support-ship [role=cell]{white-space:nowrap;font-variant-numeric:tabular-nums}
.paa .paa-workbench[data-kind=expedition] .paa-wb-left .paa-exp-support-ship>strong.paa-exp-support-hit{color:var(--paa-accent)}
.paa-exp-hit-value{display:grid;min-width:60px;width:max-content;gap:1px;font-size:.875em;line-height:1.1;text-align:right}
.paa-exp-attack-count{font-size:.8em;font-weight:500}
.paa-exp-hit-meter{display:block;width:100%;height:3px;overflow:hidden;border-radius:2px;background:var(--paa-line)}
.paa-exp-hit-meter>span{display:block;height:100%;background:currentColor}
.paa-exp-support[data-exp-reward-compact=tight] .paa-exp-hit-value{min-width:46px}
.paa .paa-exp-support-ship:focus-visible{outline:2px solid var(--paa-accent);outline-offset:-2px}
.paa .paa-exp-support[data-exp-reward-compact=tight] .paa-exp-support-ship [role=rowheader]{display:block}
@container expedition-support (min-width:270px){
.paa-exp-support[data-exp-reward-compact=tight] .paa-exp-support-list{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));grid-auto-rows:max-content;column-gap:10px;align-content:start}
.paa-exp-support[data-exp-reward-compact=tight] .paa-exp-income-heading{grid-column:1/-1}
.paa .paa-workbench[data-kind=expedition] .paa-exp-support[data-exp-reward-compact=tight] .paa-exp-income-heading{display:flex;align-items:center}
.paa-exp-support[data-exp-reward-compact=tight] .paa-exp-income-heading>[role=columnheader]:first-child{display:none}
.paa-exp-support[data-exp-reward-compact=tight] .paa-exp-income-heading>[role=columnheader]:last-child::before{content:'·'}
.paa .paa-workbench[data-kind=expedition] .paa-wb-left .paa-exp-support[data-exp-reward-compact=tight] .paa-exp-support-ship{grid-template-columns:minmax(0,1fr) max-content max-content;column-gap:4px}
}
.paa-workbench[data-kind=expedition] .paa-wb-left .paa-exp-time .paa-exp-section-head{margin:0;padding-right:16px}
.paa-workbench[data-kind=expedition] .paa-wb-left .paa-exp-time .paa-exp-section-head{flex-wrap:wrap}
.paa-workbench[data-kind=expedition] .paa-wb-left :is(.paa-exp-duration,.paa-exp-ready,.paa-exp-income-row>strong,.paa-exp-item-condition,.paa-exp-item-condition>strong){font-size:18px;line-height:24px;font-variant-numeric:tabular-nums}
.paa-workbench[data-kind=expedition] .paa-wb-left .paa-exp-duration{display:inline-flex;align-items:center;gap:6px;max-width:100%;white-space:nowrap;color:var(--paa-text);font-weight:700}
.paa .paa-exp-countdown-icon,.paa .paa-exp-countdown-value{color:var(--paa-accent)}
.paa-exp-status-value{display:inline-flex;align-items:center;justify-content:flex-end;gap:4px;min-width:0;text-align:right}
.paa-exp-fleet-flag{width:20px;height:20px;flex:none;color:#42b6b1}
.paa-exp-engagement{display:flex;align-items:baseline;flex-wrap:wrap;gap:2px 10px;margin-top:8px;padding-top:8px;border-top:1px solid var(--paa-line);font-size:12px;line-height:18px;color:var(--paa-muted)}
.paa-exp-engagement-label{font-weight:600}.paa-exp-engagement[data-type="1"] .paa-exp-engagement-label{color:#c68d52}.paa-exp-engagement[data-type="2"] .paa-exp-engagement-label{color:var(--paa-bad)}
:is(.bp6-dark,.bp5-dark,.bp4-dark,.bp3-dark,[data-theme=dark]) .paa-exp-engagement[data-type="1"] .paa-exp-engagement-label{color:#e5b479}
.paa-workbench[data-kind=expedition] .paa-wb-left .paa-exp-requirements{margin:0!important;padding:0;border:0}
.paa-workbench[data-kind=expedition] .paa-wb-left .paa-exp-requirements>summary{padding:0;min-height:22px;font-weight:600;color:var(--paa-text)}
/* Only the measured card edges move during a disclosure. */
.paa .paa-workbench[data-kind=expedition] [data-exp-motion] .paa-wb-calculation-content :is(.paa-exp-unlock,.paa-exp-chain-collapse,.paa-exp-time,.paa-exp-outcome,.paa-exp-requirements-content *,.paa-exp-income,.paa-exp-income *){transition:none!important}
/* Keep the departing conditions visible inside the shrinking card without
   contributing to the closed height measured by the reward fitter. */
.paa .paa-workbench[data-kind=expedition] [data-exp-motion] .paa-exp-outcome{overflow:clip}
.paa .paa-workbench[data-kind=expedition] [data-exp-motion] .paa-exp-requirements:not([open]){position:relative}
.paa .paa-workbench[data-kind=expedition] [data-exp-motion] .paa-exp-requirements:not([open])::details-content{
  position:absolute;inset:calc(100% + 8px) 0 auto;block-size:auto;content-visibility:visible;pointer-events:none;
  animation:paa-exp-leave .22s ease-in both
}
@keyframes paa-exp-leave{to{opacity:0}}
.paa-workbench[data-kind=expedition] .paa-wb-left .paa-exp-outcome:focus-visible{outline:2px solid var(--paa-accent);outline-offset:2px}
.paa-workbench[data-kind=expedition] .paa-wb-left .paa-exp-ready{display:inline-flex;align-items:center;justify-content:flex-end;gap:6px;margin-left:auto;min-width:0;font-size:18px;line-height:24px;font-weight:700;white-space:normal;text-align:right}
.paa-exp-ready-icon{flex:none}
.paa-exp-shortfalls{margin-top:8px}.paa-exp-requirements[open]+.paa-exp-shortfalls{display:none}
.paa-workbench[data-kind=expedition] .paa-wb-left .paa-exp-requirements>summary::after{box-sizing:border-box;margin-left:0}
.paa-workbench[data-kind=expedition] .paa-wb-left .paa-exp-income-title{min-width:0;flex-wrap:wrap}
.paa-workbench[data-kind=expedition] .paa-wb-left .paa-exp-income-title>span{color:var(--paa-muted)}
.paa-workbench[data-kind=expedition] .paa-wb-left .paa-exp-income-unit{gap:1px;padding:2px;border-radius:5px}
.paa-workbench[data-kind=expedition] .paa-wb-left .paa-exp-income-unit button{padding:2px 7px;font-size:14px;line-height:22px;min-height:26px}
.paa-workbench[data-kind=expedition] .paa-wb-left .paa-exp-income-table{margin-top:7px;font-size:14px}
.paa-workbench[data-kind=expedition] .paa-wb-left .paa-exp-income-row{grid-template-columns:minmax(0,1fr) minmax(78px,1fr);min-height:38px;padding:6px 0;gap:8px;border:0;border-top:1px solid color-mix(in srgb,var(--paa-line) 32%,transparent)}
.paa-workbench[data-kind=expedition] .paa-wb-left .paa-exp-income-table[data-columns="3"] .paa-exp-income-row{grid-template-columns:minmax(0,1.15fr) repeat(2,minmax(90px,1fr));column-gap:8px}
.paa-workbench[data-kind=expedition] .paa-wb-left .paa-exp-income-heading{min-height:25px;padding:0 0 5px;border:0;font-size:14px;color:var(--paa-muted)}
.paa-workbench[data-kind=expedition] .paa-wb-left .paa-exp-income-heading>[role=columnheader]:not(:first-child){display:flex;align-items:center;justify-content:flex-end;gap:5px;white-space:nowrap}
.paa-workbench[data-kind=expedition] .paa-wb-left .paa-exp-outcome-probability{display:inline-block;padding:0 3px;border:1px solid color-mix(in srgb,var(--paa-accent) 65%,transparent);border-radius:2px;background:transparent;color:var(--paa-accent);font-size:12px;line-height:16px;font-weight:400;font-variant-numeric:tabular-nums}
.paa-workbench[data-kind=expedition] .paa-wb-left .paa-exp-outcome-probability[data-known=false]{border-color:transparent;color:var(--paa-muted)}
.paa-workbench[data-kind=expedition] .paa-wb-left .paa-exp-income-row>strong{color:var(--paa-text);display:flex;flex-wrap:wrap;align-items:baseline;justify-content:flex-end;gap:0 3px}
.paa-workbench[data-kind=expedition] .paa-wb-left .paa-exp-item-condition>strong{display:inline-flex;flex-wrap:wrap;align-items:baseline;justify-content:flex-end;gap:0 3px;white-space:normal}
.paa-workbench[data-kind=expedition] .paa-wb-left .paa-exp-income .paa-exp-value-unit{font-size:12px;line-height:16px;font-weight:400;color:var(--paa-muted);white-space:nowrap}
.paa-workbench[data-kind=expedition] .paa-wb-left .paa-exp-income-row>strong[data-negative=true]{color:var(--paa-bad)}
.paa-workbench[data-kind=expedition] .paa-wb-left .paa-exp-income-row>strong[data-zero=true]{color:var(--paa-muted);font-weight:400}
.paa-workbench[data-kind=expedition] .paa-wb-left .paa-exp-income-row>strong[data-missing=true]{color:var(--paa-muted);font-weight:400}
.paa-workbench[data-kind=expedition] .paa-wb-left .paa-exp-income-table[data-great-available=false] .paa-exp-resource-great{color:var(--paa-muted)}
.paa-workbench[data-kind=expedition] .paa-wb-left .paa-exp-income-heading .paa-exp-great-heading{color:#efc778}
.paa-workbench[data-kind=expedition] .paa-wb-left .paa-exp-great-heading .paa-exp-outcome-probability[data-known=true]{color:#efc778;border-color:#b58c4d}
.paa-workbench[data-kind=expedition] .paa-wb-left .paa-exp-income-table:not([data-great-available=false]) .paa-exp-income-row>strong.paa-exp-resource-great:not([data-negative=true]):not([data-zero=true]):not([data-missing=true]){color:#efc778}
.paa-workbench[data-kind=expedition] .paa-wb-left .paa-exp-item-condition[data-great=true][data-available=true]{color:#efc778}
.paa-workbench[data-kind=expedition] .paa-wb-left .paa-exp-resource{gap:6px;min-width:0;overflow-wrap:anywhere}
.paa-workbench[data-kind=expedition] .paa-wb-left .paa-exp-resource .paa-resource-icon{flex:none;width:20px!important;height:20px!important}
/* The expanded conditions take spare space from rewards in two steps. */
.paa .paa-workbench[data-kind=expedition] .paa-exp-income { transition:padding-block .26s ease }
.paa .paa-workbench[data-kind=expedition] .paa-exp-income :is(.paa-exp-section-head,.paa-exp-income-table,.paa-exp-income-row,.paa-exp-income-row>strong,.paa-exp-item-condition,.paa-exp-item-condition>strong,.paa-exp-resource,.paa-resource-icon) { transition:margin .26s ease,padding .26s ease,min-height .26s ease,gap .26s ease,font-size .26s ease,line-height .26s ease,width .26s ease,height .26s ease }
.paa .paa-workbench[data-kind=expedition] .paa-wb-left .paa-exp-income[data-exp-reward-compact] { padding-block:6px }
.paa .paa-workbench[data-kind=expedition] .paa-wb-left .paa-exp-income[data-exp-reward-compact] .paa-exp-section-head { margin-bottom:2px }
.paa .paa-workbench[data-kind=expedition] .paa-wb-left .paa-exp-income[data-exp-reward-compact] .paa-exp-income-table { margin-top:0 }
.paa .paa-workbench[data-kind=expedition] .paa-wb-left .paa-exp-income[data-exp-reward-compact] .paa-exp-income-row { min-height:26px;padding-block:1px;gap:4px }
.paa .paa-workbench[data-kind=expedition] .paa-wb-left .paa-exp-income[data-exp-reward-compact] .paa-exp-income-heading { min-height:22px;padding-block:0 }
.paa .paa-workbench[data-kind=expedition] .paa-wb-left .paa-exp-income[data-exp-reward-compact=tight] .paa-exp-income-row { min-height:22px;padding-block:0;font-size:12px;line-height:18px;column-gap:4px }
.paa .paa-workbench[data-kind=expedition] .paa-wb-left .paa-exp-income[data-exp-reward-compact=tight] :is(.paa-exp-income-row>strong,.paa-exp-item-condition,.paa-exp-item-condition>strong) { font-size:14px;line-height:20px }
.paa .paa-workbench[data-kind=expedition] .paa-wb-left .paa-exp-income[data-exp-reward-compact=tight] .paa-exp-resource { gap:3px }
.paa .paa-workbench[data-kind=expedition] .paa-wb-left .paa-exp-income[data-exp-reward-compact=tight] .paa-exp-resource .paa-resource-icon { width:16px!important;height:16px!important }
.paa .paa-workbench[data-kind=expedition] .paa-exp-income[data-exp-reward-probe],.paa .paa-workbench[data-kind=expedition] .paa-exp-income[data-exp-reward-probe] * { transition:none!important;animation:none!important }
.paa .paa-workbench[data-kind=expedition] .paa-wb-left[data-exp-measure] .paa-exp-income[data-exp-reward-compact],.paa .paa-workbench[data-kind=expedition] .paa-wb-left[data-exp-measure] .paa-exp-income[data-exp-reward-compact] * { transition:none!important }
.paa .paa-workbench[data-kind=expedition] .paa-wb-left[data-exp-measure] :is(.paa-exp-unlock,.paa-exp-time,.paa-exp-chain-collapse) { transition:none!important }
@media(prefers-reduced-motion:reduce){.paa .paa-workbench[data-kind=expedition] .paa-exp-income,.paa .paa-workbench[data-kind=expedition] .paa-exp-income :is(.paa-exp-section-head,.paa-exp-income-table,.paa-exp-income-row,.paa-exp-income-row>strong,.paa-exp-item-condition,.paa-exp-item-condition>strong,.paa-exp-resource,.paa-resource-icon){transition:none}}
.paa-exp-income-value[data-tooltip]{cursor:help}
.paa-exp-income-value[data-tooltip]:focus-visible{outline:2px solid var(--paa-accent);outline-offset:3px;border-radius:2px}
.paa-workbench[data-kind=expedition] .paa-wb-left .paa-exp-unlock-details>summary{font-size:13px;line-height:20px;font-weight:600}
.paa-exp-chain{display:flex;flex-direction:column;gap:6px;padding-top:4px}
.paa-exp-chain-row{display:grid;grid-template-columns:28px minmax(0,1fr);gap:8px;align-items:baseline;min-width:0}
.paa-exp-chain-label{color:var(--paa-muted);font-size:12px;line-height:22px}
.paa-exp-chain-items{display:flex;flex-wrap:wrap;align-items:baseline;gap:4px 6px;min-width:0}
.paa .paa-workbench[data-kind=expedition] .paa-exp-chain-item{display:inline-flex;align-items:baseline;gap:4px;min-height:0;padding:1px 7px;border:1px solid var(--paa-line);border-radius:5px;background:transparent;color:var(--paa-text);font-size:13px;line-height:20px;white-space:nowrap}
.paa .paa-workbench[data-kind=expedition] .paa-exp-chain-item:hover:not(:disabled){border-color:var(--paa-accent);color:var(--paa-accent)}
.paa .paa-workbench[data-kind=expedition] .paa-exp-chain-item>span{font-size:11px;color:var(--paa-muted)}
.paa .paa-workbench[data-kind=expedition] .paa-exp-chain-item:is([data-completed=true],[data-available=true])>span{color:var(--paa-good)}
.paa-exp-chain-plus,.paa-exp-chain-condition{color:var(--paa-muted);font-size:12px;line-height:20px;overflow-wrap:anywhere}
.paa-workbench[data-kind=expedition] .paa-wb-left .paa-exp-condition{min-height:32px;padding-block:6px}
/* Keep the heading at its normal size; only compact the scrollable list. */
.paa .paa-workbench[data-kind=expedition] .paa-wb-left .paa-exp-requirements-content :is(.paa-exp-condition,.paa-exp-condition>strong,.paa-exp-condition-detail,.paa-exp-condition-caption){transition:font-size .26s ease,line-height .26s ease,min-height .26s ease,padding .26s ease}
.paa .paa-workbench[data-kind=expedition] .paa-wb-left .paa-exp-requirements-content[data-exp-condition-compact] :is(.paa-exp-condition,.paa-exp-condition>strong,.paa-exp-condition-detail,.paa-exp-condition-caption){font-size:12px;line-height:18px}
.paa .paa-workbench[data-kind=expedition] .paa-wb-left .paa-exp-requirements-content[data-exp-condition-compact] .paa-exp-condition{min-height:26px;padding-block:3px}
.paa .paa-workbench[data-kind=expedition] .paa-exp-requirements-content[data-exp-condition-probe] *{transition:none!important;animation:none!important}
@media(prefers-reduced-motion:reduce){.paa .paa-workbench[data-kind=expedition] .paa-exp-requirements-content :is(.paa-exp-condition,.paa-exp-condition>strong,.paa-exp-condition-detail,.paa-exp-condition-caption){transition:none}}
@container(max-width:780px){
 .paa-workbench[data-kind=expedition] .paa-wb-left [data-result-region=expedition]{border:0;background:none;padding:0}
 .paa-workbench[data-kind=expedition] .paa-wb-left>.paa-wb-context-controls{padding:0 0 8px;border:0;border-radius:0;background:none}
}
`;
