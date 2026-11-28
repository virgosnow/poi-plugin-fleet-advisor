'use strict';
module.exports=`
/* The whole heading remains the control; this cue makes that action visible. */
.paa .paa-disclosure-cue{display:inline-flex;align-items:center;justify-content:center;gap:0;flex:none;box-sizing:border-box;padding:0;border:0;border-radius:5px;background:transparent;color:var(--paa-muted);font-size:11px;font-weight:500;line-height:16px;white-space:nowrap}
.paa .paa-disclosure-cue svg{display:block;flex:none;transition:transform .2s}
.paa :is(details[open]>summary,[aria-expanded=true]) .paa-disclosure-cue svg{transform:rotate(180deg)}
.paa :is(summary,button[aria-expanded],.paa-airbase-toggle):hover .paa-disclosure-cue{color:var(--paa-accent)}
.paa .paa-airbase{container:paa-airbase / inline-size}
.paa .paa-airbase-disclosure>.paa-airbase-toggle{padding-right:0}
.paa .paa-airbase-disclosure>.paa-airbase-toggle>.paa-disclosure-cue{position:absolute;right:0;top:0}
.paa .paa-airbase-disclosure .paa-airbase-heading{padding-right:20px}
.paa .paa-airbase[data-base-count="1"] .paa-airbase-disclosure>.paa-airbase-toggle{grid-template-columns:auto minmax(0,1fr) auto}
.paa .paa-airbase[data-base-count="1"] .paa-airbase-heading{padding-right:0;grid-column:1;grid-row:1}
.paa .paa-airbase[data-base-count="1"] .paa-airbase-summary-collapse{grid-column:2;grid-row:1}
.paa .paa-airbase[data-base-count="1"] .paa-airbase-disclosure>.paa-airbase-toggle>.paa-disclosure-cue{position:static;grid-column:3;grid-row:1}
@container paa-airbase (max-width:350px){
 .paa .paa-airbase[data-base-count="1"] .paa-airbase-disclosure>.paa-airbase-toggle{grid-template-columns:minmax(0,1fr) auto;row-gap:4px}
 .paa .paa-airbase[data-base-count="1"] .paa-airbase-summary-collapse{grid-column:1 / -1;grid-row:2}
 .paa .paa-airbase[data-base-count="1"] .paa-airbase-disclosure>.paa-airbase-toggle>.paa-disclosure-cue{grid-column:2;grid-row:1}
}
.paa .paa-workbench[data-kind=normal] button.paa-wb-arrival::after,
.paa .paa-workbench[data-kind=normal] .paa-balance-toggle::after,
.paa .paa-workbench[data-kind=expedition] .paa-exp-requirements>summary::after,
.paa .paa-practice-forecast-detail>summary::after{content:none;display:none}
.paa .paa-workbench[data-kind=normal] .paa-wb-arrival>.paa-disclosure-cue{flex:0 0 auto;font-size:11px;font-weight:500;line-height:16px;color:var(--paa-muted)}
.paa .paa-workbench[data-kind=normal] .paa-wb-arrival[aria-expanded=true]>.paa-disclosure-cue{color:var(--paa-accent)}
.paa .paa-wb-threat .paa-balance-toggle{grid-template-columns:minmax(0,1fr) auto auto}
.paa .paa-practice-forecast-detail>summary>.paa-disclosure-cue,
.paa .paa-overview-quests-toggle>.paa-disclosure-cue{margin-left:auto}
.paa .paa-overview-quests-toggle>small+.paa-disclosure-cue{margin-left:0}
.paa .paa-diagnostic-disclosure>summary{display:flex;align-items:center;gap:8px;list-style:none}
.paa .paa-diagnostic-disclosure>summary::-webkit-details-marker{display:none}
.paa .paa-diagnostic-disclosure>summary>.paa-disclosure-cue{margin-left:auto}
.paa .paa-workbench[data-kind=expedition] .paa-exp-outcome{transition:min-height .42s cubic-bezier(.4,0,.2,1)}
@supports(interpolate-size:allow-keywords){.paa .paa-workbench[data-kind=expedition] .paa-exp-requirements::details-content{transition:block-size .42s cubic-bezier(.4,0,.2,1),content-visibility .42s allow-discrete}}
@media(prefers-reduced-motion:reduce){.paa .paa-disclosure-cue svg,.paa .paa-workbench[data-kind=expedition] .paa-exp-requirements::details-content{transition:none}}
`;
