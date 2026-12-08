'use strict';

module.exports=`
.paa {
  display:flex;
  flex-direction:column;
  min-block-size:100%;
}
.paa-masthead { flex:none }
.paa-workspace,.paa-workspace-content,.paa-workspace-content>.paa-workbench:not([hidden]) {
  display:flex;
  flex-direction:column;
  flex:1 0 auto;
  min-inline-size:0;
}
.paa-workbench>.paa-wb-columns { flex:1; margin-block-end:0 }
.paa-workbench .paa-wb-columns :is(.paa-wb-left,.paa-wb-right) { min-block-size:0 }
.paa-narrow-panes { display:none }
@container (max-width:780px) {
  .paa[data-narrow-pane] .paa-narrow-panes { display:flex; flex:none; gap:4px; margin:0 8px 8px; padding:3px; border:1px solid var(--paa-line); border-radius:8px; background:var(--paa-card) }
  .paa .paa-narrow-panes>button { flex:1; min-width:0; min-height:26px; padding:3px 8px; border-color:transparent; background:transparent; color:var(--paa-muted); font-size:12px; font-weight:600; line-height:1.3 }
  .paa .paa-narrow-panes>button[aria-pressed=true] { border-color:transparent; background:var(--paa-soft); color:var(--paa-accent) }
  .paa[data-narrow-pane] .paa-workbench>.paa-wb-columns { display:flex; flex-direction:column; align-items:stretch }
  .paa[data-narrow-pane=fleet] .paa-workbench>.paa-wb-columns>.paa-wb-left { display:none!important }
  .paa[data-narrow-pane=details] .paa-workbench:not(.paa-current-status)>.paa-wb-columns>.paa-wb-right { display:contents }
  .paa[data-narrow-pane=details] .paa-workbench .paa-wb-right>.paa-wb-command-area { display:none }
  .paa[data-narrow-pane=details] .paa-workbench .paa-wb-right>.paa-wb-fleet-results,
  .paa[data-narrow-pane=details] .paa-current-status .paa-wb-right { display:none }
  /* The detail pane no longer shares its height with the hidden command row. */
  .paa[data-narrow-pane=details] .paa-workbench:is([data-kind=normal],[data-kind=expedition],[data-kind=practice]) .paa-wb-columns>.paa-wb-left:not([data-quest-focus=true]) {
    flex:1 1 0;height:auto;max-height:none;min-height:0;
  }
  .paa[data-narrow-pane=fleet] .paa-workbench>.paa-wb-columns>.paa-wb-right,
  .paa[data-narrow-pane=fleet] .paa-workbench .paa-wb-fleet-results,
  .paa[data-narrow-pane=fleet] .paa-workbench .paa-wb-fleet-results-content,
  .paa[data-narrow-pane=fleet] .paa-current-status .paa-fleet-status-body {
    display:flex;
    flex:1;
    flex-direction:column;
  }
  .paa[data-narrow-pane=fleet] .paa-current-status .paa-fleet-status-body { gap:6px; align-self:stretch }
  .paa[data-narrow-pane=fleet] .paa-current-status .paa-fleet-heading { order:0 }
  .paa[data-narrow-pane=fleet] .paa-workbench .paa-wb-ships { flex:1 }
  /* Keep the fleet command row consistent with the normal-map workbench. */
  .paa[data-narrow-pane=fleet] .paa-workbench:is([data-kind=expedition],[data-kind=practice]) .paa-wb-right>.paa-wb-command-area {
    order:0; padding:0 0 10px; border:0; border-radius:0; background:var(--paa-card);
  }
  .paa[data-narrow-pane=fleet] .paa-workbench[data-kind=expedition] .paa-wb-command-row :is(button,select) { height:auto; min-height:32px }
}
@container (max-width:600px) {
  .paa[data-narrow-pane=fleet] .paa-workbench:is([data-kind=expedition],[data-kind=practice]) .paa-wb-right>.paa-wb-command-area { padding-block:5px }
}
@container (max-width:500px) {
  .paa[data-narrow-pane=fleet] .paa-workbench[data-kind=expedition] .paa-wb-apply-controls { gap:6px;flex:1 1 144px;min-width:144px;flex-wrap:nowrap;justify-content:flex-end }
  .paa[data-narrow-pane=fleet] .paa-workbench[data-kind=expedition] .paa-fleet-target-field { flex:0 1 auto;min-width:0 }
  .paa[data-narrow-pane=fleet] .paa-workbench[data-kind=expedition] .paa-fleet-target { flex:1 1 auto;min-width:0 }
  .paa[data-narrow-pane=fleet] .paa-workbench[data-kind=expedition] .paa-fleet-target-trigger { width:100%;min-width:0 }
}
@media (max-height:600px) {
  @container (max-width:780px) {
    .paa[data-narrow-pane=details] .paa-workbench[data-kind=normal] .paa-wb-columns>.paa-wb-left:not([data-quest-focus=true]):not([data-quest-transition])>:is(.paa-wb-map-section,.paa-wb-calculation-region) {
      flex:1 1 0;min-height:0;overflow-y:auto;
    }
    .paa[data-narrow-pane=details] .paa-workbench[data-kind=practice] .paa-wb-columns>.paa-wb-left:not([data-quest-focus=true]):not([data-quest-transition])>.paa-practice-opponent-section { min-height:40px }
    .paa[data-narrow-pane=details] .paa-workbench[data-kind=practice] .paa-wb-columns>.paa-wb-left:not([data-quest-focus=true]):not([data-quest-transition])>.paa-practice-forecast-section { flex:0 1 118px;min-height:32px }
  }
}

/* Keep section headings available while long details scroll in place. */
.paa .paa-workbench[data-kind] .paa-wb-left :is(
  .paa-wb-route-rules-scroll,.paa-wb-route-warnings,.paa-balance-details,.paa-airbase-list,
  .paa-exp-requirements-content,.paa-exp-chain,.paa-practice-forecast
) {
  max-height:clamp(120px,calc(var(--paa-workspace-height,100vh) - 360px),55vh);
  overflow-y:auto;
  overscroll-behavior:contain;
  scrollbar-gutter:stable;
}
.paa .paa-current-status .paa-overview-quests-list {
  max-height:clamp(100px,calc(var(--paa-workspace-height,100vh) - 400px),55vh);
  overflow-y:auto;
  scrollbar-gutter:stable;
}
@container (min-width:781px) {
  /* Let the task panel and its list use the remaining height of this column. */
  .paa .paa-current-status .paa-fleet-selector-body { flex:1 1 0;align-self:stretch;min-height:0 }
  .paa .paa-current-status .paa-current-fleets { flex:0 0 auto }
  .paa .paa-current-status .paa-overview-quests {
    display:flex;flex-direction:column;flex:0 1 auto;min-height:0;
    transition:flex-grow .38s cubic-bezier(.22,.7,.3,1);
  }
  .paa .paa-current-status .paa-overview-quests:has(>.paa-collapse[data-open=true]) { flex-grow:1 }
  .paa .paa-current-status .paa-overview-quests>.paa-collapse { flex:0 1 0;transition-property:grid-template-rows,margin-top,visibility,flex-grow }
  .paa .paa-current-status .paa-overview-quests>.paa-collapse[data-open=true] { flex-grow:1 }
  .paa .paa-current-status .paa-overview-quests>.paa-collapse>.paa-collapse-clip { display:flex;flex-direction:column;min-height:0 }
  .paa .paa-current-status .paa-overview-quests-list { flex:1 1 auto;min-height:0;max-height:none }
}
@container (max-width:780px) {
  .paa[data-narrow-pane=details] .paa-current-status .paa-overview-quests {
    display:flex;flex-direction:column;flex:0 1 auto;min-height:0;
    transition:flex-grow .38s cubic-bezier(.22,.7,.3,1);
  }
  .paa[data-narrow-pane=details] .paa-current-status .paa-overview-quests:has(>.paa-collapse[data-open=true]) { flex-grow:1 }
  .paa[data-narrow-pane=details] .paa-current-status .paa-overview-quests>.paa-collapse { flex:0 1 0;transition-property:grid-template-rows,margin-top,visibility,flex-grow }
  .paa[data-narrow-pane=details] .paa-current-status .paa-overview-quests>.paa-collapse[data-open=true] { flex-grow:1 }
  .paa[data-narrow-pane=details] .paa-current-status .paa-overview-quests>.paa-collapse>.paa-collapse-clip { display:flex;flex-direction:column;min-height:0 }
  .paa[data-narrow-pane=details] .paa-current-status .paa-overview-quests-list { flex:1 1 auto;min-height:0;max-height:none }
}
.paa .paa-workbench[data-kind] .paa-wb-left[data-quest-focus=true] .paa-quest-list {
  overflow-y:auto;
  scrollbar-gutter:stable;
}

/* Expanded result sections stay within the available workspace height. */
.paa .paa-workbench[data-kind]:not([data-kind=normal]):not([data-kind=expedition]):not([data-kind=practice]) .paa-wb-left:not([data-quest-focus=true]):has(
  .paa-wb-route-requirements[data-open=true],.paa-balance-toggle[aria-expanded=true],.paa-airbase-disclosure[data-open=true],
  .paa-exp-requirements[open],.paa-practice-forecast-detail[open]
) {
  align-self:start;
  max-height:var(--paa-workspace-height,calc(100vh - 132px));
  overflow-y:auto;
  overscroll-behavior:contain;
  scrollbar-gutter:stable;
}
@container (max-width:780px) {
  .paa .paa-workbench[data-kind]:not([data-kind=normal]):not([data-kind=expedition]):not([data-kind=practice]) .paa-wb-left:not([data-quest-focus=true]):has(
    .paa-wb-route-requirements[data-open=true],.paa-balance-toggle[aria-expanded=true],.paa-airbase-disclosure[data-open=true],
    .paa-exp-requirements[open],.paa-practice-forecast-detail[open]
  ) {
    display:flex;
    flex-direction:column;
    align-self:stretch;
    max-height:calc(var(--paa-workspace-height,100vh) - 130px);
  }
}

@container (min-width:781px) {
  /* Give the details column a gentle share of additional window width. */
  .paa .paa-workbench { --paa-wb-columns:clamp(420px,calc(14% + 268px),540px) minmax(0,1fr) }
  .paa-workbench>.paa-wb-columns { align-items:stretch }
  .paa-workbench>.paa-wb-columns>.paa-wb-left { align-self:stretch }
  .paa-workbench>.paa-wb-columns>.paa-wb-right {
    min-block-size:min-content;
    max-block-size:var(--paa-workspace-height,none);
  }
  .paa-current-status .paa-fleet-status-body,
  .paa-workbench .paa-wb-fleet-results,
  .paa-workbench .paa-wb-fleet-results-content {
    flex:1;
    display:flex;
    flex-direction:column;
    min-height:0;
  }
  .paa .paa-workbench .paa-wb-ships { flex:1 }
  .paa-current-status .paa-fleet-status-body { gap:6px }
  .paa .paa-workbench[data-kind=normal] .paa-wb-columns>.paa-wb-right { min-block-size:0 }
}
.paa .paa-workbench[data-kind=normal] .paa-wb-ships {
  min-height:0;
  overflow-y:auto;
  overscroll-behavior:contain;
}

/* Keep the task footer at the bottom while the results above it scroll. */
.paa .paa-workbench[data-kind=normal] .paa-wb-left { --paa-context-map-gap:12px;--paa-base-section-gap:12px;--paa-detail-divider-gap:8px }
.paa .paa-workbench[data-kind=normal] .paa-wb-left:not([data-quest-focus=true])>.paa-wb-context-controls {
  margin-bottom:calc(var(--paa-context-map-gap) - var(--paa-base-section-gap,12px));
}
.paa .paa-workbench[data-kind=normal] .paa-wb-left:not([data-quest-focus=true]):not([data-quest-transition]) {
  display:flex;
  flex-direction:column;
  align-self:stretch;
  height:var(--paa-workspace-height,calc(100vh - 132px));
  max-height:var(--paa-workspace-height,calc(100vh - 132px));
  min-height:0;
  overflow:visible;
  gap:var(--paa-base-section-gap);
}
.paa .paa-workbench[data-kind=normal] .paa-wb-left:not([data-quest-focus=true]):not([data-quest-transition])
  > .paa-wb-calculation-region > .paa-wb-calculation-content { gap:var(--paa-base-section-gap) }
.paa .paa-workbench[data-kind=normal] .paa-wb-left:not([data-quest-focus=true]):not([data-quest-transition])
  > :is(.paa-wb-context-controls,.paa-wb-map-section,.paa-quest-section) { flex:0 0 auto }
.paa .paa-workbench[data-kind=normal] .paa-wb-left:not([data-quest-focus=true]):not([data-quest-transition]) > .paa-wb-calculation-region {
  flex:1 1 auto;
  min-height:0;
  overflow-y:auto;
  overscroll-behavior:contain;
  scrollbar-gutter:stable;
}
/* In short single-column panes the map already takes any spare height. */
@media (max-height:600px) {
  @container (max-width:780px) {
    .paa .paa-workbench[data-kind=normal] .paa-wb-left:not([data-quest-focus=true]):not([data-quest-transition]):not(:has(.paa-wb-route-requirements[data-open=true],.paa-balance-toggle[aria-expanded=true],.paa-airbase-disclosure[data-open=true])) > .paa-wb-calculation-region { flex:0 1 auto }
  }
}
/* Give any room below the summaries to the forecast card itself. */
.paa .paa-workbench[data-kind=normal] .paa-wb-left:not([data-quest-focus=true]):not([data-quest-transition]) > [data-result-region=route] > .paa-wb-calculation-content:not(:has(.paa-wb-route-requirements[data-open=true],.paa-balance-toggle[aria-expanded=true],.paa-airbase-disclosure[data-open=true])) {
  min-height:100%;
}
.paa .paa-workbench[data-kind=normal] .paa-wb-calculation-content > .paa-wb-threat {
  flex-grow:1;
}
.paa-wb-threat:has(>.paa-forecast-preview) { display:flex;flex-direction:column }
.paa-wb-threat :is(.paa-threat-title,.paa-balance-summary-head) {
  padding-block:var(--paa-forecast-heading-space,0px);
}
/* The preview can only spend leftover space. Its contents must never enlarge
   the forecast or influence the map's existing height calculation. */
.paa-forecast-preview { flex:1 0 0;min-height:0;contain:size;overflow:clip;visibility:hidden }
.paa .paa-workbench[data-kind=normal] .paa-wb-left .paa-forecast-preview>.paa-balance-details {
  max-height:none;overflow:visible;scrollbar-gutter:auto;padding-top:10px;
}
.paa-forecast-preview .paa-balance-summary { gap:2px }
.paa-forecast-preview[data-summary] .paa-balance-summary,
.paa-forecast-preview[data-nodes] table { visibility:visible }
.paa .paa-workbench[data-kind=normal] .paa-wb-left:not([data-quest-focus=true]) .paa-quest-selected-compact {
  max-height:min(120px,15vh);
  overflow-y:auto;
}
.paa .paa-workbench[data-kind=normal] .paa-wb-left:not([data-quest-focus=true])>.paa-quest-section {
  margin-top:auto;
}
.paa .paa-workbench[data-kind=normal] .paa-wb-left:not([data-quest-focus=true]):has(.paa-wb-route-requirements[data-open=true],.paa-balance-toggle[aria-expanded=true])>.paa-quest-section {
  padding-block:6px;
}
.paa .paa-workbench[data-kind=normal] .paa-wb-left:not([data-quest-focus=true]):has(.paa-wb-route-requirements[data-open=true],.paa-balance-toggle[aria-expanded=true]) .paa-quest-selected-compact {
  margin-top:4px;max-height:min(72px,10vh);
}
.paa .paa-workbench[data-kind=normal] .paa-wb-left .paa-map-scroll>svg:not(.zoomed) { max-height:var(--paa-map-adaptive-height,min(235px,24vh)) }
.paa .paa-workbench[data-kind=normal] .paa-threat-cards { margin-top:8px; gap:4px }
.paa .paa-workbench[data-kind=normal] .paa-threat-card { padding:3px }
.paa .paa-workbench[data-kind=normal] .paa-threat-enemy { min-height:max(32px,calc(var(--paa-threat-preview-width,34px) / 2)) }
.paa .paa-workbench[data-kind=normal] .paa-threat-enemy .paa-wb-portrait {
  width:min(45%,var(--paa-threat-portrait-max-width,48px),var(--paa-threat-preview-width,34px));height:auto;
}
@container (max-width:780px) {
  .paa .paa-workbench[data-kind=normal] .paa-wb-left:not([data-quest-focus=true]):not([data-quest-transition]) {
    height:calc(var(--paa-workspace-height,100vh) - 100px);
    max-height:calc(var(--paa-workspace-height,100vh) - 100px);
  }
  @media (max-height:780px) {
    .paa .paa-workbench[data-kind=normal] .paa-wb-left:not([data-quest-focus=true]):not([data-quest-transition])>.paa-wb-map-section {
      flex:0 1 auto;min-height:80px;overflow-y:auto;overscroll-behavior:contain;
    }
    .paa .paa-workbench[data-kind=normal] .paa-wb-left:not([data-quest-focus=true]):not([data-quest-transition])>.paa-wb-calculation-region { flex:1 0 64px }
  }
}
/* Keep related tasks at the bottom in expedition and practice as well. */
.paa .paa-workbench:is([data-kind=expedition],[data-kind=practice]) .paa-wb-left:not([data-quest-focus=true]):not([data-quest-transition]) {
  display:flex;
  flex-direction:column;
  align-self:stretch;
  box-sizing:border-box;
  height:var(--paa-workspace-height,calc(100vh - 132px));
  max-height:var(--paa-workspace-height,calc(100vh - 132px));
  min-height:0;
  overflow:visible;
}
.paa .paa-workbench:is([data-kind=expedition],[data-kind=practice]) .paa-wb-left:not([data-quest-focus=true]):not([data-quest-transition])>.paa-quest-section {
  flex:0 0 auto;
  margin-top:auto;
  max-height:min(200px,30vh);
  overflow-y:auto;
}
/* Keep the task footer anchored during its own focus animation as well. */
.paa .paa-workbench:is([data-kind=normal],[data-kind=expedition],[data-kind=practice]) .paa-wb-left[data-quest-transition]>.paa-quest-section { margin-top:auto }
.paa .paa-workbench[data-kind=normal] .paa-wb-left[data-quest-transition],
.paa .paa-workbench[data-kind=normal] .paa-wb-left[data-quest-transition]>.paa-wb-calculation-region>.paa-wb-calculation-content {
  gap:var(--paa-base-section-gap,12px);
}
.paa .paa-workbench[data-kind=normal] .paa-wb-left[data-quest-transition] {
  gap:var(--paa-quest-origin-gap, var(--paa-base-section-gap));
  transition:height .38s cubic-bezier(.4,0,.2,1),gap .38s cubic-bezier(.4,0,.2,1);
}
.paa .paa-workbench[data-kind=normal] .paa-wb-left[data-quest-transition][data-quest-focus=true] { gap:var(--paa-quest-focus-gap,12px) }
.paa .paa-workbench:is([data-kind=normal],[data-kind=expedition],[data-kind=practice]) .paa-wb-left[data-quest-transition]:not([data-quest-focus=true]) {
  height:var(--paa-workspace-height,calc(100vh - 132px));
}
.paa .paa-workbench[data-kind=normal] .paa-wb-left[data-quest-transition]:not([data-quest-focus=true])>.paa-quest-focus-rows {
  margin-bottom:calc(-1 * var(--paa-base-section-gap,12px));
}
.paa .paa-workbench[data-kind=expedition] .paa-wb-left:not([data-quest-focus=true]):not([data-quest-transition])>.paa-wb-calculation-region,
.paa .paa-workbench[data-kind=practice] .paa-wb-left:not([data-quest-focus=true]):not([data-quest-transition])>:is(.paa-practice-opponent-section,.paa-practice-forecast-section) {
  flex:0 1 auto;
  min-height:0;
  overflow-y:auto;
  overscroll-behavior:contain;
  scrollbar-gutter:stable;
}
.paa .paa-workbench[data-kind=practice] .paa-wb-left:not([data-quest-focus=true]):not([data-quest-transition])>.paa-practice-opponent-section { min-height:110px }
.paa .paa-workbench[data-kind=practice] .paa-wb-left:not([data-quest-focus=true]):not([data-quest-transition])>.paa-practice-forecast-section { min-height:52px }
.paa .paa-workbench[data-kind=practice] .paa-wb-left:not([data-quest-focus=true]):not([data-quest-transition])>.paa-practice-opponent-section { flex:2.2 1 0 }
.paa .paa-workbench[data-kind=practice] .paa-wb-left:not([data-quest-focus=true]):not([data-quest-transition])>.paa-practice-forecast-section { flex:1 1 0 }
/* Distribute the extra height inside the cards as well as between them. */
.paa .paa-workbench[data-kind=practice] .paa-wb-left:not([data-quest-focus=true]):not([data-quest-transition])>.paa-practice-opponent-section { display:flex;flex-direction:column }
.paa .paa-workbench[data-kind=practice] .paa-wb-left:not([data-quest-focus=true]):not([data-quest-transition]) .paa-practice-opponent-layout { display:flex;flex-direction:column;flex:1 0 auto }
.paa .paa-workbench[data-kind=practice] .paa-wb-left:not([data-quest-focus=true]):not([data-quest-transition]) .paa-practice-opponents { flex:1 0 auto;grid-auto-rows:minmax(52px,1fr) }
.paa .paa-workbench[data-kind=practice] .paa-wb-left:not([data-quest-focus=true]):not([data-quest-transition]) :is(.paa-practice-opponent-row,.paa-practice-opponent-select) { height:100% }
.paa .paa-practice-forecast-detail { height:100%;display:flex;flex-direction:column }
.paa .paa-practice-forecast-detail>div { flex:1;min-height:102px;box-sizing:border-box;padding-top:0 }
.paa .paa-practice-forecast-detail .paa-practice-forecast { height:100% }
.paa .paa-workbench[data-kind=practice] .paa-wb-left .paa-practice-forecast,
.paa .paa-workbench[data-kind=practice] .paa-wb-left:not([data-quest-focus=true]):not([data-quest-transition])>.paa-practice-opponent-section,
.paa .paa-workbench[data-kind=practice] .paa-wb-left:not([data-quest-focus=true]):not([data-quest-transition])>.paa-practice-forecast-section { scrollbar-gutter:auto }
.paa .paa-practice-forecast-detail .paa-practice-pie { height:min(100%,112px);min-height:92px;width:auto;aspect-ratio:1 }
@container practice-forecast (max-width:260px) {
  .paa .paa-practice-forecast-detail .paa-practice-pie { height:92px }
}
@media (max-height:780px) {
  .paa .paa-workbench[data-kind=practice] .paa-wb-left:not([data-quest-focus=true]):not([data-quest-transition])>.paa-practice-opponent-section { min-height:40px }
}
/* In a short, narrow window reserve enough room for all five forecast ranks.
   The opponent list remains independently scrollable. */
@container (max-width:780px) {
  @media (max-height:680px) {
    .paa .paa-workbench[data-kind=practice] .paa-wb-left:not([data-quest-focus=true]):not([data-quest-transition])>.paa-practice-opponent-section { flex:1 1 0;min-height:72px }
    .paa .paa-workbench[data-kind=practice] .paa-wb-left:not([data-quest-focus=true]):not([data-quest-transition])>.paa-practice-forecast-section { flex:0 0 72px;min-height:72px;padding-block:6px }
    .paa .paa-workbench[data-kind=practice] .paa-wb-left:not([data-quest-focus=true]):not([data-quest-transition])>.paa-practice-forecast-section:has(.paa-practice-forecast-detail) { flex-basis:118px;min-height:118px }
    .paa .paa-workbench[data-kind=practice] .paa-practice-opponent-section { padding-block:6px }
    .paa .paa-workbench[data-kind=practice] .paa-practice-opponent-header { min-height:26px;margin-bottom:4px }
    .paa .paa-workbench[data-kind=practice] .paa-practice-opponent-section[data-known=true] .paa-practice-cache-note { display:none }
    .paa .paa-workbench[data-kind=practice] .paa-practice-training-trigger { height:74px;min-height:74px;padding-block:6px }
    .paa .paa-workbench[data-kind=practice] .paa-practice-training-clear { top:18px }
    .paa .paa-workbench[data-kind=practice] .paa-practice-training-portraits { height:34px;padding-top:8px }
    .paa .paa-workbench[data-kind=practice] .paa-practice-training-portrait { height:26px }
    .paa .paa-workbench[data-kind=practice] .paa-practice-training-empty-hint { line-height:26px }
    .paa .paa-workbench[data-kind=practice] .paa-practice-forecast-detail>div { min-height:104px;margin-top:0;padding-top:0 }
    .paa .paa-workbench[data-kind=practice] .paa-practice-forecast-detail .paa-practice-pie { height:76px;min-height:76px;align-self:center }
    .paa .paa-workbench[data-kind=practice] .paa-practice-forecast-legend { gap:1px }
    .paa .paa-workbench[data-kind=practice] .paa-practice-forecast-legend>div { line-height:17px }
  }
}
@media (min-height:681px) and (max-height:780px) {
  .paa .paa-workbench[data-kind=practice] .paa-wb-left:not([data-quest-focus=true]):not([data-quest-transition])>.paa-practice-forecast-section:has(.paa-practice-forecast) { min-height:178px }
}
.paa .paa-workbench[data-kind=practice] .paa-wb-left:not([data-quest-focus=true]):not([data-quest-transition])>.paa-practice-context { flex:0 0 auto }
.paa .paa-workbench[data-kind=practice] .paa-practice-opponent-header { position:sticky;top:0;z-index:10;background:var(--paa-card) }
/* A sticky heading must stay beneath the execution and calculation veils. */
.paa .paa-workspace[aria-busy=true] .paa-workbench[data-kind=practice] .paa-practice-opponent-header,
.paa .paa-workbench[data-kind=practice][data-calculating=true] .paa-practice-opponent-header { z-index:0 }
.paa .paa-workbench[data-kind=practice] .paa-wb-left :is(.paa-practice-opponent-section,.paa-practice-forecast-section)::-webkit-scrollbar { width:9px }
.paa .paa-workbench[data-kind=practice] .paa-wb-left :is(.paa-practice-opponent-section,.paa-practice-forecast-section)::-webkit-scrollbar-track {
  border:3px solid transparent;border-radius:8px;background:color-mix(in srgb,var(--paa-muted) 15%,transparent);background-clip:padding-box;
}
.paa .paa-workbench[data-kind=practice] .paa-wb-left :is(.paa-practice-opponent-section,.paa-practice-forecast-section)::-webkit-scrollbar-thumb {
  min-height:32px;border:2px solid transparent;border-radius:8px;background:color-mix(in srgb,var(--paa-muted) 65%,transparent);background-clip:padding-box;
}
/* The income card owns the spare height; expanding departure conditions uses
   that spare space while keeping the other sections and their content intact. */
.paa .paa-workbench[data-kind=expedition] .paa-wb-left:not([data-quest-focus=true]):not([data-quest-transition])
  >.paa-wb-calculation-region { flex:1 1 auto }
.paa .paa-workbench[data-kind=expedition] .paa-wb-left:not([data-quest-focus=true]):not([data-quest-transition])
  >.paa-wb-calculation-region>.paa-wb-calculation-content { height:100%; min-height:0 }
.paa .paa-workbench[data-kind=expedition] .paa-wb-left:not([data-quest-focus=true]):not([data-quest-transition])
  >.paa-wb-calculation-region>.paa-wb-calculation-content>.paa-exp-income { flex:1 0 auto }
.paa .paa-workbench[data-kind=expedition] .paa-wb-left:not([data-quest-focus=true]):not([data-quest-transition])
  >.paa-wb-calculation-region>.paa-wb-calculation-content>:is(.paa-exp-unlock,.paa-exp-time) { flex:0 0 auto }
.paa .paa-workbench[data-kind=expedition] .paa-wb-left:not([data-quest-focus=true]):not([data-quest-transition]) .paa-exp-outcome { min-height:54px }
.paa .paa-workbench[data-kind=expedition] .paa-wb-left:not([data-quest-focus=true]):not([data-quest-transition])
  .paa-exp-outcome:has(.paa-exp-requirements[open]) {
  display:flex;flex-direction:column;flex:0 1 auto;min-height:78px;overflow:hidden;
}
.paa .paa-workbench[data-kind=expedition] .paa-exp-requirements[open] { display:flex;flex-direction:column;flex:1 1 auto;min-height:0 }
.paa .paa-workbench[data-kind=expedition] .paa-exp-requirements[open]>summary { position:relative;flex:none;z-index:1;background:var(--paa-card) }
.paa .paa-workbench[data-kind=expedition] .paa-exp-requirements[open]::details-content { display:flex;flex-direction:column;flex:0 1 auto;min-height:0;overflow:clip;block-size:var(--paa-exp-target-height,auto) }
.paa .paa-workbench[data-kind=expedition] .paa-wb-left[data-exp-measure] .paa-exp-requirements[open]::details-content { block-size:auto!important;transition:none!important }
.paa .paa-workbench[data-kind=expedition] .paa-wb-left[data-exp-primed] .paa-exp-requirements[open]::details-content { block-size:var(--paa-exp-prime-height,0px)!important;transition:none!important }
.paa .paa-workbench[data-kind=expedition] .paa-wb-left[data-exp-measure] .paa-exp-outcome:has(.paa-exp-requirements[open]) { min-height:78px!important;transition:none!important }
.paa .paa-workbench[data-kind=expedition] .paa-wb-left[data-exp-primed] .paa-exp-outcome:has(.paa-exp-requirements[open]) { min-height:var(--paa-exp-prime-min-height,54px)!important;transition:none!important }
.paa .paa-workbench[data-kind=expedition] .paa-wb-left .paa-exp-outcome:has(.paa-exp-requirements[open]) .paa-exp-requirements-content {
  flex:1 1 auto;min-height:0;max-height:none;overflow-y:auto;overscroll-behavior:contain;scrollbar-gutter:stable;
}
.paa .paa-workbench[data-kind=expedition] .paa-exp-requirements-content::-webkit-scrollbar { width:9px }
.paa .paa-workbench[data-kind=expedition] .paa-exp-requirements-content::-webkit-scrollbar-track {
  border:3px solid transparent;border-radius:8px;background:color-mix(in srgb,var(--paa-muted) 15%,transparent);background-clip:padding-box;
}
.paa .paa-workbench[data-kind=expedition] .paa-exp-requirements-content::-webkit-scrollbar-thumb {
  min-height:32px;border:2px solid transparent;border-radius:8px;background:color-mix(in srgb,var(--paa-muted) 65%,transparent);background-clip:padding-box;
}
/* Keep the status and duration compact while the conditions are expanded. */
.paa .paa-workbench[data-kind=expedition] .paa-wb-calculation-content>:is(.paa-exp-unlock,.paa-exp-time) { transition:padding-block .42s cubic-bezier(.4,0,.2,1) }
.paa .paa-workbench[data-kind=expedition] .paa-exp-chain-collapse { display:grid;grid-template-rows:1fr;min-height:0;opacity:1;visibility:visible;transition:grid-template-rows .42s cubic-bezier(.4,0,.2,1),opacity .2s ease }
.paa .paa-workbench[data-kind=expedition] .paa-exp-chain-clip { min-height:0;overflow:hidden }
.paa .paa-workbench[data-kind=expedition] .paa-wb-calculation-content:has(.paa-exp-requirements[open])>:is(.paa-exp-unlock,.paa-exp-time) { padding-block:7px }
.paa .paa-workbench[data-kind=expedition] .paa-wb-calculation-content:has(.paa-exp-requirements[open])>.paa-exp-unlock .paa-exp-section-head { margin-bottom:0 }
.paa .paa-workbench[data-kind=expedition] .paa-wb-calculation-content:has(.paa-exp-requirements[open])>.paa-exp-unlock .paa-exp-chain-collapse { grid-template-rows:0fr;opacity:0;visibility:hidden;pointer-events:none }
.paa .paa-workbench[data-kind=expedition] .paa-wb-calculation-content:has(.paa-exp-requirements[open])>.paa-exp-time .paa-exp-engagement[data-type="0"] { display:none }
.paa .paa-workbench[data-kind=expedition] .paa-wb-calculation-content:has(.paa-exp-requirements[open])>.paa-exp-time .paa-exp-engagement { margin-top:4px;padding-top:4px }
@media(prefers-reduced-motion:reduce){
  .paa .paa-workbench[data-kind=expedition] .paa-wb-calculation-content>:is(.paa-exp-unlock,.paa-exp-time),
  .paa .paa-workbench[data-kind=expedition] .paa-exp-chain-collapse { transition:none }
}
@container (max-width:780px) {
  .paa .paa-workbench:is([data-kind=normal],[data-kind=expedition],[data-kind=practice]) .paa-wb-left[data-quest-transition]:not([data-quest-focus=true]) {
    height:calc(var(--paa-workspace-height,100vh) - 100px);
  }
  .paa .paa-workbench:is([data-kind=expedition],[data-kind=practice]) .paa-wb-left:not([data-quest-focus=true]):not([data-quest-transition]) {
    height:calc(var(--paa-workspace-height,100vh) - 100px);
    max-height:calc(var(--paa-workspace-height,100vh) - 100px);
  }
}
/* Six fleet positions keep the same two-column grid at every panel size. */
.paa-wb-fleet-results-content,.paa-fleet-status-body { container: paa-cards / inline-size }
.paa .paa-workbench[data-kind] .paa-wb-ships {
  grid-template-columns:repeat(2,minmax(0,1fr));
}
/* The preselection badge and execution overlay extend 8px above a card.
   Reserve that space inside the scrollport even before they appear, so the
   first row is not clipped and the fleet does not jump during an operation. */
.paa .paa-workbench:is([data-kind=normal],[data-kind=expedition],[data-kind=practice]) .paa-wb-ships {
  box-sizing:border-box;
  padding-block-start:8px;
}
@supports(grid-template-rows:subgrid) {
  .paa .paa-workbench .paa-wb-ships { grid-auto-rows:auto auto minmax(min-content,1fr) }
}
/* The current fleet can contain fewer than six ships. Reserve three rows so
   a single card cannot stretch to the height of the whole fleet panel. */
@container paa-cards (min-width:0px) {
  .paa .paa-current-status .paa-fleet-status-body>.paa-wb-ships {
    flex:1 1 0;min-height:0;overflow-y:auto;overscroll-behavior:contain;
    grid-template-rows:repeat(3,minmax(min-content,1fr));
  }
  .paa .paa-current-status .paa-fleet-status-body>.paa-wb-ships>.paa-wb-ship {
    display:flex;flex-direction:column;grid-row:auto;grid-template-rows:none;
  }
  .paa .paa-current-status .paa-wb-ship :is(.paa-fleet-ship-heading,.paa-wb-ship-head,.paa-wb-gears) { align-self:stretch }
}
/* All six positions share one height, based on the available fleet area.
   Equipment lists scroll only when their bounded card cannot fit them. */
.paa .paa-workbench[data-kind] .paa-wb-ships {
  --paa-ship-card-min:124px;--paa-ship-card-max:300px;
  /* The nearest query container is the card area, not the whole workbench.
     Keep this outside width queries so narrow right columns still fill it. */
  flex:1 1 0;
  grid-template-rows:repeat(3,minmax(var(--paa-ship-card-min),1fr));
  grid-auto-rows:minmax(var(--paa-ship-card-min),1fr);
  min-height:0;overflow-y:auto;overscroll-behavior:contain;
}
.paa .paa-workbench[data-kind] .paa-wb-ships>:is(.paa-wb-ship,.paa-wb-empty) {
  grid-row:auto;min-height:var(--paa-ship-card-min);max-height:var(--paa-ship-card-max);
}
.paa .paa-workbench[data-kind] .paa-wb-ships>.paa-wb-ship {
  display:flex;flex-direction:column;grid-template-rows:none;container:paa-ship-card / size;
  padding-inline:var(--paa-ship-card-inset,10px);
  padding-block-start:var(--paa-ship-card-inset,10px);
  /* Allow six centered icons to fill the card up to the portrait's inset. */
  padding-block-end:calc(var(--paa-ship-card-inset,10px) - (var(--paa-ship-gear-row,24px) - var(--paa-ship-gear-icon,20px)) / 2);
}
.paa .paa-workbench[data-kind] .paa-wb-ship-head>.paa-wb-portrait { align-self:start }
.paa .paa-workbench[data-kind] .paa-wb-ships>.paa-wb-ship :is(.paa-fleet-ship-heading,.paa-wb-mechanisms) { flex-shrink:0 }
.paa .paa-workbench[data-kind] .paa-wb-ships>.paa-wb-ship .paa-wb-gears { flex:0 1 auto;min-height:0;max-height:204px;overflow-y:auto;overscroll-behavior:contain }
/* Count visible slot rows, including expansion slots, across this fleet. */
.paa-wb-ships:has(>.paa-wb-ship>.paa-wb-gears>:nth-child(3)) { --paa-fleet-gear-rows:3 }
.paa-wb-ships:has(>.paa-wb-ship>.paa-wb-gears>:nth-child(4)) { --paa-fleet-gear-rows:4 }
.paa-wb-ships:has(>.paa-wb-ship>.paa-wb-gears>:nth-child(5)) { --paa-fleet-gear-rows:5 }
.paa-wb-ships:has(>.paa-wb-ship>.paa-wb-gears>:nth-child(6)) { --paa-fleet-gear-rows:6 }
.paa .paa-workbench[data-kind] .paa-wb-ships>.paa-wb-ship:where(:not(:has(.paa-fleet-portrait-toggle[aria-expanded=true])))>.paa-wb-gears {
  flex:1 1 0;max-height:none;align-content:start;
  row-gap:clamp(0px,(100% - var(--paa-fleet-gear-rows,2) * var(--paa-ship-gear-row,24px)) / (var(--paa-fleet-gear-rows,2) - 1),8px);
}
.paa .paa-workbench[data-kind] .paa-wb-gears .paa-wb-gear-empty { display:inline-grid;align-items:center;height:var(--paa-ship-gear-icon,20px) }
.paa .paa-workbench[data-kind] .paa-wb-ships>.paa-wb-ship :is(.paa-fleet-ship-heading,.paa-wb-ship-head,.paa-wb-gears) { align-self:stretch }
/* Attribute details scroll inside the existing card; grid rows stay fixed. */
.paa .paa-workbench[data-kind] .paa-fleet-ship-stats { gap:2px 6px;padding-top:4px }
.paa .paa-workbench[data-kind] .paa-fleet-ship-stats>div { padding:1px 4px;gap:3px }
.paa .paa-workbench[data-kind] .paa-fleet-ship-stats dd { padding-left:4px;min-width:0 }
@media (max-height:780px) {
  .paa .paa-workbench[data-kind] .paa-fleet-ship-stats dt,
  .paa .paa-workbench[data-kind] .paa-fleet-ship-stats dd { line-height:16px }
}
/* Keep every equipment slot actionable while an attribute panel is open. */
.paa .paa-workbench[data-kind] .paa-wb-ship:has(.paa-fleet-portrait-toggle[aria-expanded=true]) .paa-fleet-ship-heading {
  flex:0 1 auto;min-height:0;overflow-y:auto;overscroll-behavior:contain;
}
.paa .paa-workbench .paa-wb-ship:has(.paa-fleet-portrait-toggle[aria-expanded=true]) .paa-wb-gears {
  display:flex;flex:0 0 auto;flex-wrap:nowrap;align-items:center;gap:4px;overflow-x:auto;overscroll-behavior:contain;
}
.paa .paa-workbench .paa-wb-ship:has(.paa-fleet-portrait-toggle[aria-expanded=true]) .paa-wb-gears:has(>:nth-child(6)) { gap:3px }
.paa .paa-workbench .paa-wb-ship:has(.paa-fleet-portrait-toggle[aria-expanded=true]) .paa-wb-gear {
  position:relative;flex:0 0 28px;width:28px;min-width:28px;min-height:28px;padding:3px;justify-content:center;
}
.paa .paa-workbench .paa-wb-ship:not([data-attribute-motion=playing]):has(.paa-fleet-portrait-toggle[aria-expanded=true]) .paa-wb-gear :is(.paa-wb-slot-label,.paa-wb-gear-name,.paa-wb-aircraft-count) {
  position:absolute;width:1px;height:1px;padding:0;margin:-1px;overflow:hidden;clip-path:inset(50%);white-space:nowrap;
}
.paa .paa-workbench .paa-wb-ship:has(.paa-fleet-portrait-toggle[aria-expanded=true]) .paa-wb-kept { position:absolute;right:0;bottom:0;font-size:9px }
.paa .paa-workbench .paa-wb-ship:has(.paa-fleet-portrait-toggle[aria-expanded=true]) .paa-wb-gear-unopened {
  display:flex;justify-content:center;flex:0 0 28px;width:28px;height:28px;padding:3px;
}
/* Only the two toggled cards use measured boxes during the transition. */
@property --paa-ship-gear-text { syntax:"<number>";inherits:true;initial-value:1 }
.paa .paa-wb-ship[data-attribute-motion] .paa-fleet-ship-heading .paa-collapse { transition:none }
.paa .paa-wb-ship[data-attribute-motion=playing] .paa-fleet-ship-heading .paa-collapse {
  grid-template-rows:1fr;margin-top:0;visibility:visible;
}
.paa .paa-workbench[data-kind] .paa-wb-ships>.paa-wb-ship[data-attribute-motion=playing]>:is(.paa-fleet-ship-heading,.paa-wb-gears) {
  flex:none;min-height:0;max-height:none;overflow:clip;
}
.paa .paa-wb-ship[data-attribute-motion=playing]>.paa-wb-gears { position:relative }
.paa .paa-workbench[data-kind] .paa-wb-ships>.paa-wb-ship[data-attribute-motion=playing]>.paa-wb-gears>.paa-wb-gear {
  position:absolute;min-width:0;min-height:0;justify-content:flex-start;
}
.paa .paa-wb-ship[data-attribute-motion=playing] .paa-wb-slot-label { position:absolute;left:4px }
.paa .paa-wb-ship[data-attribute-motion=playing] :is(.paa-wb-slot-label,.paa-wb-gear-name,.paa-wb-aircraft-count) { opacity:var(--paa-ship-gear-text) }
.paa .paa-wb-ships>.paa-wb-empty { min-width:0 }
@container paa-cards (max-width:575px) {
  .paa .paa-wb-ships .paa-wb-ship-head {
    grid-template-columns:48px minmax(0,1fr) auto;
    column-gap:5px;
  }
  .paa .paa-wb-ships .paa-wb-ship-head>.paa-wb-portrait { width:48px }
  .paa .paa-wb-ships .paa-wb-ship-actions>button { min-width:0; padding-inline:4px }
}
@media (max-height:1100px) {
  .paa .paa-workbench .paa-wb-ships { gap:8px;--paa-ship-gear-gap:2px;--paa-ship-gear-margin:5px }
  .paa .paa-workbench .paa-wb-ships .paa-wb-mechanisms { margin-top:6px }
  .paa .paa-workbench .paa-wb-ships .paa-wb-gears { margin-top:5px; gap:2px }
}
@media (max-height:960px) {
  .paa { padding:10px }
  .paa .paa-tabs { margin-bottom:9px }
  .paa .paa-workbench .paa-wb-ships { gap:8px;--paa-ship-card-inset:8px;--paa-ship-gear-gap:1px;--paa-ship-gear-margin:4px;--paa-ship-gear-row:22px }
  .paa .paa-wb-ships .paa-wb-gears { margin-top:4px; gap:1px }
  .paa .paa-wb-ships .paa-wb-gear { min-height:var(--paa-ship-gear-row); padding-block:0 }
  .paa .paa-wb-ships .paa-wb-gear-unopened { padding-block:0 }
  .paa .paa-wb-left .paa-map-scroll>svg:not(.zoomed) { max-height:clamp(145px,28vh,248px) }
  .paa .paa-wb-columns { gap:10px }
  .paa .paa-workbench[data-kind] .paa-wb-left { gap:8px }
  .paa .paa-workbench[data-kind=normal] .paa-wb-left { --paa-base-section-gap:8px }
  .paa .paa-workbench[data-kind=normal] .paa-wb-left { --paa-context-map-gap:8px }
  .paa .paa-workbench[data-kind] .paa-wb-right { gap:8px }
  .paa .paa-workbench[data-kind=expedition] .paa-exp-shortfalls { display:none }
  .paa .paa-wb-ships>button.paa-wb-empty { min-height:104px }
}
@container (max-width:780px) {
  .paa .paa-wb-left .paa-map-scroll>svg:not(.zoomed) { max-height:clamp(145px,21vh,240px) }
}
@media (max-height:780px) {
  .paa .paa-workbench[data-kind=normal] .paa-wb-left { --paa-context-map-gap:6px }
  .paa .paa-workbench[data-kind=expedition] .paa-wb-left:not([data-quest-focus=true]):not([data-quest-transition]) .paa-exp-outcome { min-height:40px }
  .paa .paa-workbench[data-kind=expedition] .paa-wb-left:not([data-quest-focus=true]):not([data-quest-transition]) .paa-exp-outcome:has(.paa-exp-requirements[open]) { min-height:64px }
  .paa .paa-workbench[data-kind=expedition] .paa-wb-left[data-exp-measure] .paa-exp-outcome:has(.paa-exp-requirements[open]) { min-height:64px!important }
  .paa .paa-workbench[data-kind=expedition] .paa-wb-left[data-exp-primed] .paa-exp-outcome:has(.paa-exp-requirements[open]) { min-height:var(--paa-exp-prime-min-height,40px)!important }
  .paa .paa-wb-ships .paa-wb-ship-head { grid-template-rows:minmax(28px,auto); min-height:28px }
  .paa .paa-wb-ships .paa-wb-ship-head>.paa-wb-portrait { height:28px }
  .paa .paa-wb-ships .paa-wb-gears:not(:has(>:nth-child(6))) { grid-template-columns:repeat(2,minmax(0,1fr)); column-gap:4px }
  .paa .paa-workbench .paa-wb-ships { --paa-ship-gear-icon:16px }
  .paa .paa-wb-ships .paa-wb-gear .paa-equipment-icon { width:var(--paa-ship-gear-icon); height:var(--paa-ship-gear-icon); flex-basis:16px }
  .paa .paa-wb-ships .paa-wb-gear .paa-wb-gear-empty { width:16px; flex-basis:16px }
  .paa .paa-wb-left .paa-map-scroll>svg:not(.zoomed) { max-height:clamp(116px,26vh,205px) }
  .paa .paa-workbench[data-kind] .paa-wb-left { padding-block:8px; gap:6px }
  .paa .paa-workbench[data-kind=expedition] .paa-wb-left [data-result-region=expedition]>.paa-wb-calculation-content { gap:7px }
  .paa .paa-workbench[data-kind=expedition] .paa-wb-left :is(.paa-exp-time,.paa-exp-outcome,.paa-exp-income,.paa-exp-unlock) { padding-block:7px }
  .paa .paa-workbench[data-kind=expedition] .paa-wb-left .paa-exp-income-row { min-height:29px; padding-block:2px }
  .paa .paa-exp-engagement { margin-top:4px; padding-top:4px }
  .paa .paa-workbench[data-kind=normal] .paa-wb-route-status { gap:5px; padding-block:6px }
  .paa .paa-workbench[data-kind=normal] .paa-wb-left .paa-airbase { --paa-airbase-pad-block:6px }
  .paa .paa-wb-route-status>.paa-wb-arrival { flex-direction:row; align-items:center; justify-content:space-between }
  .paa .paa-wb-threat { padding-block:6px 2px }
  .paa .paa-threat-cards { grid-template-columns:repeat(auto-fit,minmax(min(100%,120px),1fr)); gap:5px; margin-top:5px }
  .paa .paa-threat-card { padding:4px }
  .paa .paa-threat-enemy .paa-wb-portrait { width:34px; height:23px }
  .paa .paa-practice-opponent-layout[data-has-opponents=true] { min-height:216px }
  .paa .paa-practice-opponent-row,.paa .paa-practice-opponent-placeholder,
  .paa .paa-practice-opponent-select { height:41px; min-height:41px }
  .paa .paa-fleet-metric { height:44px; padding-block:3px }
  @container (max-width:600px) {
    .paa[data-narrow-pane] .paa-narrow-panes { margin-bottom:5px }
    .paa .paa-practice-opponent-layout[data-has-opponents=true] { min-height:190px }
    .paa .paa-practice-opponent-row,.paa .paa-practice-opponent-placeholder,
    .paa .paa-practice-opponent-select { height:36px; min-height:36px }
    .paa[data-narrow-pane=fleet] .paa-wb-ships .paa-wb-gear { min-height:19px }
    .paa[data-narrow-pane=fleet] .paa-practice-resources { padding-block:3px }
  }
}
@container (max-width:600px) {
  .paa[data-narrow-pane=fleet] .paa-workbench .paa-wb-right { padding:6px; gap:6px }
  .paa[data-narrow-pane=fleet] .paa-workbench .paa-wb-fleet-results-content { gap:6px }
  .paa[data-narrow-pane=fleet] .paa-workbench .paa-wb-command-area { padding-block:5px }
  .paa[data-narrow-pane=fleet] .paa-workbench .paa-wb-metric { min-height:30px; padding-block:3px }
  .paa[data-narrow-pane=fleet] .paa-workbench .paa-wb-metric>small:not(.paa-practice-resource-items) { display:none }
  .paa[data-narrow-pane=fleet] .paa-practice-resource-items { flex-wrap:wrap; overflow:visible }
}

/* Grow content uniformly across the fleet when the viewport has room. */
@media (min-height:850px) {
  @container paa-cards (min-width:700px) {
    .paa .paa-workbench .paa-wb-ships {
      --paa-ship-content-growth:clamp(0px,calc((var(--paa-workspace-height,0px) - 820px) * .035),3px);
      --paa-ship-gear-row:calc(24px + var(--paa-ship-content-growth));
      --paa-ship-gear-icon:calc(20px + var(--paa-ship-content-growth));
      --paa-ship-space-growth:0px;
    }
    .paa .paa-workbench .paa-wb-ships .paa-wb-ship-head {
      grid-template-columns:calc(64px + var(--paa-ship-content-growth) * 4) minmax(0,1fr) max-content;
      grid-template-rows:minmax(calc(37px + var(--paa-ship-content-growth) * 2),auto);
    }
    .paa .paa-workbench .paa-wb-ships .paa-wb-ship-head>.paa-wb-portrait {
      width:calc(64px + var(--paa-ship-content-growth) * 4);
      height:calc(37px + var(--paa-ship-content-growth) * 2);
    }
    .paa .paa-workbench .paa-wb-ships .paa-wb-identity strong { font-size:calc(13px + var(--paa-ship-content-growth)) }
    .paa .paa-workbench .paa-wb-ships .paa-wb-identity small { font-size:calc(11px + var(--paa-ship-content-growth) * .67) }
    .paa .paa-workbench .paa-wb-ships .paa-wb-gear {
      font-size:calc(11px + var(--paa-ship-content-growth));
      min-height:var(--paa-ship-gear-row);
    }
    .paa .paa-workbench .paa-wb-ships .paa-wb-gears {
      row-gap:calc(var(--paa-ship-gear-gap,3px) + var(--paa-ship-space-growth));
      margin-top:calc(var(--paa-ship-gear-margin,8px) + var(--paa-ship-space-growth) * .5);
    }
    .paa .paa-workbench .paa-wb-ships .paa-wb-gear .paa-equipment-icon {
      width:var(--paa-ship-gear-icon);height:var(--paa-ship-gear-icon);
    }
    .paa .paa-workbench .paa-wb-ships .paa-wb-gear .paa-equipment-icon img {
      width:calc(16px + var(--paa-ship-content-growth));height:calc(16px + var(--paa-ship-content-growth));
    }
    .paa .paa-workbench .paa-wb-ships .paa-wb-mechanism { font-size:calc(10px + var(--paa-ship-content-growth) * .5) }
  }
}
/* Keep the heading, mechanisms, and equipment equally separated in every card. */
.paa .paa-workbench[data-kind] .paa-wb-ships>.paa-wb-ship>.paa-wb-mechanisms,
.paa .paa-workbench[data-kind] .paa-wb-ships>.paa-wb-ship>.paa-wb-gears { margin-top:6px }
/* Compact the shared card spacing when the available height is small. */
@media (max-height:780px) {
  .paa .paa-workbench[data-kind] .paa-wb-ships>.paa-wb-ship>.paa-wb-mechanisms,
  .paa .paa-workbench[data-kind] .paa-wb-ships>.paa-wb-ship>.paa-wb-gears { margin-top:3px }
  .paa .paa-workbench[data-kind] .paa-wb-ships { --paa-ship-gear-row:20px }
  .paa .paa-workbench[data-kind] .paa-wb-ships .paa-wb-gear { min-height:var(--paa-ship-gear-row);padding-block:0 }
  .paa .paa-workbench[data-kind] .paa-wb-ships .paa-wb-identity strong { line-height:16px }
  .paa .paa-workbench[data-kind] .paa-wb-ships .paa-wb-identity small { line-height:14px }
}
@media (max-height:700px) {
  @container (max-width:780px) {
    .paa[data-narrow-pane=fleet] .paa-workbench .paa-wb-ships { row-gap:4px }
    .paa[data-narrow-pane=fleet] .paa-workbench[data-kind] .paa-wb-right { padding-block:4px }
    .paa[data-narrow-pane=fleet] .paa-current-status .paa-fleet-heading { min-height:28px;padding-block:0 }
    .paa[data-narrow-pane=fleet] .paa-current-status .paa-fleet-status-body { gap:4px }
  }
}
.paa .paa-wb-ships .paa-wb-mechanisms { position:relative;min-width:0;flex-wrap:nowrap }
.paa .paa-mechanism-visible,.paa .paa-mechanism-measure-row { display:flex;align-items:flex-start;gap:4px;min-width:0;white-space:nowrap }
.paa .paa-mechanism-visible { overflow:hidden }
.paa .paa-mechanism-visible>.paa-wb-mechanism,.paa .paa-mechanism-measure-row>.paa-wb-mechanism { flex:none;white-space:nowrap }
.paa .paa-mechanism-measure { position:absolute;left:0;top:0;visibility:hidden;pointer-events:none;width:max-content }
.paa .paa-mechanism-short { display:none }
.paa .paa-mechanism-compact .paa-mechanism-label { display:none }
.paa .paa-mechanism-compact .paa-mechanism-short { display:inline }
.paa .paa-mechanism-more { flex:none;min-width:0;min-height:20px;padding:2px 2px;border:1px solid var(--paa-line);border-radius:4px;background:var(--paa-soft);color:var(--paa-text);font-size:9px;line-height:1.35;cursor:pointer }
.paa .paa-mechanism-popover { position:fixed;inset:auto;margin:0;display:flex;flex-wrap:wrap;align-content:start;gap:5px;max-width:min(380px,calc(100vw - 16px));max-height:min(300px,calc(100vh - 16px));overflow:auto;padding:8px;border:1px solid var(--paa-line);border-radius:6px;background:var(--paa-card);color:var(--paa-text);box-shadow:0 4px 16px #0006;z-index:10000 }
/* Fill down the actual equipment area at the same pitch as neighboring ships.
   Two fixed rows plus at least one auto-fit row keep six slots in at most two columns. */
@container paa-ship-card (min-width:180px) {
  .paa .paa-workbench[data-kind] .paa-wb-ship:not(:has(.paa-fleet-portrait-toggle[aria-expanded=true]))>.paa-wb-gears:has(>:nth-child(6)) {
    grid-auto-flow:column;grid-template-columns:none;grid-auto-columns:minmax(0,1fr);column-gap:6px;
    grid-template-rows:repeat(2,var(--paa-ship-gear-row,24px)) repeat(auto-fit,var(--paa-ship-gear-row,24px));
  }
}

/* Keep the original triggers in view when a neighboring result expands. */
.paa .paa-map-focus-summary { display:none }
.paa .paa-workbench[data-kind=normal] .paa-wb-left:has(.paa-wb-route-requirements[data-open=true],.paa-balance-toggle[aria-expanded=true],.paa-airbase-disclosure[data-open=true]) {
  gap:8px;
}
.paa .paa-workbench[data-kind=normal] .paa-wb-left:not([data-quest-focus=true]):has(.paa-wb-route-requirements[data-open=true],.paa-balance-toggle[aria-expanded=true],.paa-airbase-disclosure[data-open=true])>.paa-wb-context-controls {
  margin-bottom:calc(var(--paa-context-map-gap) - 8px);
}
.paa .paa-workbench[data-kind=normal] .paa-wb-left:has(.paa-wb-route-requirements[data-open=true],.paa-balance-toggle[aria-expanded=true],.paa-airbase-disclosure[data-open=true]) > .paa-wb-calculation-region > .paa-wb-calculation-content {
  gap:8px;
}
.paa-wb-left:has(.paa-wb-route-requirements[data-open=true],.paa-balance-toggle[aria-expanded=true],.paa-airbase-disclosure[data-open=true]) .paa-airbase:not(:has(.paa-airbase-disclosure[data-open=true])) :is(.paa-airbase-summary-collapse,.paa-airbase-placeholder),
.paa-wb-left:has(.paa-wb-route-requirements[data-open=true],.paa-airbase-disclosure[data-open=true]) .paa-wb-threat>:not(.paa-wb-section-head),
.paa-wb-left:has(.paa-balance-toggle[aria-expanded=true],.paa-airbase-disclosure[data-open=true]) .paa-wb-route-status>:not(.paa-wb-arrival) {
  display:none;
}
.paa .paa-wb-left:has(.paa-wb-route-requirements[data-open=true],.paa-balance-toggle[aria-expanded=true],.paa-airbase-disclosure[data-open=true]) .paa-map-focus-summary {
  display:block;
  width:100%;
  text-align:start;
}
.paa .paa-wb-left:has(.paa-balance-toggle[aria-expanded=true],.paa-airbase-disclosure[data-open=true]) .paa-wb-route-status>.paa-wb-arrival {
  flex-direction:row;
  align-items:center;
  justify-content:space-between;
  padding-block:4px;
}

/* Keep a compact map visible beside expanded route, battle or airbase details. */
.paa .paa-workbench[data-kind=normal] .paa-wb-left:has(:is(.paa-wb-route-requirements[data-open=true],.paa-balance-toggle[aria-expanded=true],.paa-airbase-disclosure[data-open=true])) .paa-wb-map-section {
  padding-block:6px;
}
.paa .paa-workbench[data-kind=normal] .paa-wb-left:has(:is(.paa-wb-route-requirements[data-open=true],.paa-balance-toggle[aria-expanded=true],.paa-airbase-disclosure[data-open=true])) .paa-wb-map-section>.paa-route-preview {
  display:block;
}
.paa .paa-workbench[data-kind=normal] .paa-wb-left:has(:is(.paa-wb-route-requirements[data-open=true],.paa-balance-toggle[aria-expanded=true],.paa-airbase-disclosure[data-open=true])) .paa-map-focus-summary {
  display:none;
}
/* The legend sits above the gauges. Collapse its height with them so their first frame does not jump. */
.paa-wb-map-section .paa-map-legend {
  interpolate-size:allow-keywords;overflow:clip;
  transition:block-size .38s cubic-bezier(.4,0,.2,1),padding-top .38s cubic-bezier(.4,0,.2,1),opacity .22s ease,visibility 0s;
}
.paa .paa-workbench[data-kind=normal] .paa-wb-left:has(.paa-wb-route-requirements[data-open=true],.paa-balance-toggle[aria-expanded=true],.paa-airbase-disclosure[data-open=true]) .paa-wb-map-section .paa-map-legend {
  block-size:0;padding-top:0;opacity:0;visibility:hidden;transition-delay:0s,0s,0s,.38s;
}
.paa .paa-workbench[data-kind=normal] .paa-wb-left:has(.paa-airbase-disclosure[data-open=true]) .paa-wb-map-section .paa-map-scroll>svg:not(.zoomed) {
  max-height:clamp(80px,12vh,110px);
}
/* Leave room for both result headings and related tasks in short windows. */
.paa .paa-workbench[data-kind=normal] .paa-wb-left:has(.paa-airbase-disclosure[data-open=true]) .paa-airbase-list {
  max-height:clamp(60px,calc(var(--paa-workspace-height,100vh) - 510px),55vh);
}
@container (max-width:780px) {
  @media (max-height:780px) {
    .paa .paa-workbench[data-kind=normal] .paa-wb-left:has(.paa-airbase) .paa-wb-map-section .paa-map-legend { display:none }
    .paa .paa-workbench[data-kind=normal] .paa-wb-left:has(.paa-airbase,.paa-airbase-disclosure[data-open=true]) .paa-wb-map-section .paa-map-scroll>svg:not(.zoomed) {
      max-height:clamp(55px,9vh,70px);
    }
    .paa .paa-workbench[data-kind=normal] .paa-wb-left:has(.paa-airbase-disclosure[data-open=true]) .paa-airbase-list {
      max-height:clamp(28px,calc(var(--paa-workspace-height,100vh) - 510px),60px);
    }
  }
}
/* Keep the map responsive even when the player resizes with route or forecast details open. */
.paa .paa-workbench[data-kind=normal] .paa-wb-left:has(.paa-wb-route-requirements[data-open=true],.paa-balance-toggle[aria-expanded=true]) .paa-wb-map-section .paa-map-scroll>svg:not(.zoomed) {
  max-height:clamp(92px,calc(var(--paa-workspace-height,100vh) * .24),212px);
}
.paa .paa-workbench[data-kind=normal] .paa-wb-left:has(.paa-wb-route-requirements[data-open=true],.paa-balance-toggle[aria-expanded=true]) :is(.paa-wb-route-status,.paa-wb-threat) {
  padding-block:5px;
}
.paa .paa-workbench[data-kind=normal] .paa-wb-left:has(.paa-balance-toggle[aria-expanded=true]) .paa-wb-route-status>.paa-wb-arrival { padding-block:0 }
.paa .paa-workbench[data-kind=normal] .paa-wb-threat>.paa-wb-section-head:has(.paa-balance-toggle[aria-expanded=true]) {
  padding-bottom:var(--paa-detail-divider-gap);border-bottom:1px solid var(--paa-line);margin-bottom:var(--paa-detail-divider-gap);
}
.paa .paa-workbench[data-kind=normal] .paa-wb-left[data-map-transition] .paa-wb-map-section .paa-map-scroll>svg:not(.zoomed) {
  transition:max-height .38s cubic-bezier(.4,0,.2,1);
}
/* Collapse the shared gauge row group at its natural height, including multi-stage maps. */
.paa-wb-progress-reveal {
  --paa-map-row-gap:5px;
  display:grid;grid-template-rows:1fr;margin-top:calc(var(--paa-map-row-gap) + 3px);overflow:clip;overflow-clip-margin:4px;
  transition:grid-template-rows .38s cubic-bezier(.4,0,.2,1),margin-top .38s cubic-bezier(.4,0,.2,1),opacity .22s ease,visibility 0s;
}
.paa-wb-left:is([data-quest-focus=true],:has(.paa-wb-route-requirements[data-open=true],.paa-balance-toggle[aria-expanded=true],.paa-airbase-disclosure[data-open=true])) .paa-wb-progress-reveal {
  grid-template-rows:0fr;margin-top:0;opacity:0;visibility:hidden;interactivity:inert;pointer-events:none;
  transition-delay:0s,0s,0s,.38s;
}
.paa .paa-workbench[data-kind=normal] .paa-wb-left[data-map-transition] .paa-wb-map-section {
  transition:padding-block .38s cubic-bezier(.4,0,.2,1);
}
.paa .paa-workbench[data-kind=normal] .paa-wb-left[data-map-transition],
.paa .paa-workbench[data-kind=normal] .paa-wb-left[data-map-transition] > .paa-wb-calculation-region > .paa-wb-calculation-content {
  transition:gap .38s cubic-bezier(.4,0,.2,1);
}
@media(prefers-reduced-motion:reduce) {
  .paa-wb-map-section .paa-map-legend,
  .paa-wb-progress-reveal,
  .paa .paa-workbench[data-kind=normal] .paa-wb-left[data-map-transition],
  .paa .paa-workbench[data-kind=normal] .paa-wb-left[data-map-transition] .paa-wb-map-section,
  .paa .paa-workbench[data-kind=normal] .paa-wb-left[data-map-transition] > .paa-wb-calculation-region > .paa-wb-calculation-content,
  .paa .paa-workbench[data-kind=normal] .paa-wb-left[data-map-transition] .paa-wb-map-section .paa-map-scroll>svg:not(.zoomed) { transition:none }
}
.paa .paa-workbench[data-kind=normal] .paa-wb-left:has(.paa-wb-route-requirements[data-open=true]) > .paa-wb-calculation-region {
  display:flex;
  overflow:hidden;
}
.paa .paa-workbench[data-kind=normal] .paa-wb-left:has(.paa-wb-route-requirements[data-open=true]) > .paa-wb-calculation-region > .paa-wb-calculation-content {
  flex:1;
  min-height:0;
  gap:8px;
}
.paa .paa-workbench[data-kind=normal] .paa-wb-left:has(.paa-wb-route-requirements[data-open=true]) .paa-wb-route-status {
  flex:1 1 0;
  min-height:0;gap:5px;
}
.paa .paa-workbench[data-kind=normal] .paa-wb-left:has(.paa-wb-route-requirements[data-open=true]) .paa-wb-route-status>.paa-wb-route-requirements[data-open=true] {
  flex:1 1 auto;
  /* The route summary already provides 5px between its rows. */
  min-height:0;margin-top:calc(var(--paa-detail-divider-gap) - 5px);padding-top:var(--paa-detail-divider-gap);
}
.paa .paa-workbench[data-kind=normal] .paa-wb-left:has(.paa-wb-route-requirements[data-open=true]) .paa-wb-route-rules-scroll {
  height:100%;
  max-height:none;
}
.paa .paa-workbench[data-kind=normal] .paa-wb-left:has(.paa-wb-route-requirements[data-open=true]) .paa-wb-route-warnings {
  max-height:clamp(40px,10vh,100px);
}
.paa .paa-workbench[data-kind=normal] .paa-wb-left:has(.paa-wb-route-requirements[data-open=true]) .paa-wb-threat {
  flex:0 0 auto;
}
.paa .paa-workbench[data-kind=normal] .paa-wb-left:has(.paa-wb-route-requirements[data-open=true]) .paa-wb-threat .paa-wb-section-head {
  margin-bottom:0;
}

/* Let expanded battle details use the actual remaining panel height. The
   outer scrollport remains available in very short windows. */
.paa .paa-workbench[data-kind=normal] .paa-wb-left:not([data-quest-focus=true]):has(.paa-balance-toggle[aria-expanded=true]) > .paa-wb-calculation-region {
  display:flex;overflow-y:auto;
}
.paa .paa-workbench[data-kind=normal] .paa-wb-left:has(.paa-balance-toggle[aria-expanded=true]) > .paa-wb-calculation-region > .paa-wb-calculation-content {
  flex:1 1 0;min-height:0;
}
.paa .paa-workbench[data-kind=normal] .paa-wb-left:has(.paa-balance-toggle[aria-expanded=true]) .paa-wb-threat {
  display:flex;flex-direction:column;flex:1 0 112px;min-height:0;
}
.paa .paa-workbench[data-kind=normal] .paa-wb-threat .paa-balance-scroll[data-open=true] {
  flex:1 1 auto;min-height:0;overflow:auto;overscroll-behavior:contain;scrollbar-gutter:stable;scrollbar-width:thin;padding-right:5px;
}
.paa .paa-workbench[data-kind=normal] .paa-wb-threat .paa-balance-scroll[data-open=true] .paa-balance-details {
  max-height:none;overflow:visible;
}
/* Allow fractional-scale glyph overhang at both the heading and the numeric
   edge without moving either column. The scrollport already has a right gutter. */
.paa-wb-threat > .paa-forecast-preview,
.paa-wb-threat > .paa-balance-scroll[data-open=true] > .paa-collapse > .paa-collapse-clip {
  margin-inline:-2px;padding-inline:2px;
}
.paa-wb-threat > .paa-balance-scroll[data-open=true] {
  margin-inline-start:-2px;padding-inline-start:2px;
}

.paa .paa-workbench[data-kind=expedition] .paa-wb-left .paa-exp-unlock .paa-exp-section-head {
  margin-bottom:0;
}

.paa .paa-workbench[data-kind=practice] .paa-wb-left .paa-practice-forecast-detail>h3 { margin:0;position:sticky;top:0;z-index:1;background:var(--paa-card) }
@container (max-width:780px) {
  @media (max-height:680px) {
    .paa .paa-workbench[data-kind=practice] .paa-wb-left .paa-practice-forecast-detail>h3 { width:max-content }
  }
}
.paa-current-status .paa-current-fleets { transition:padding .38s cubic-bezier(.22,.7,.3,1) }
.paa-current-status .paa-current-fleets .paa-source-ships {
  max-height:24px;opacity:1;overflow:hidden;
  transition:max-height .38s cubic-bezier(.22,.7,.3,1),opacity .22s ease,margin .38s cubic-bezier(.22,.7,.3,1);
}
.paa-current-status .paa-fleet-selector-body:has(.paa-overview-quests[data-detail-focus=true]) .paa-current-fleets { padding-block:6px }
.paa-current-status .paa-fleet-selector-body:has(.paa-overview-quests[data-detail-focus=true]) .paa-current-fleets .paa-source-ships {
  max-height:0;opacity:0;margin-block:-2.5px;
}
@media (prefers-reduced-motion:reduce) {
  .paa .paa-current-status .paa-overview-quests,.paa-current-status .paa-current-fleets,
  .paa-current-status .paa-current-fleets .paa-source-ships { transition:none }
}

/* Fit all five opponents and six enemy ships before resorting to scrolling. */
.paa .paa-workbench[data-kind=practice] .paa-practice-opponent-section { padding-block:14px;scrollbar-gutter:auto }
.paa .paa-workbench[data-kind=practice] .paa-practice-opponent-header { align-items:flex-start;min-height:26px;margin-bottom:11px }
.paa .paa-workbench[data-kind=practice] .paa-practice-opponent-section[data-known=true] .paa-practice-cache-note { display:none }
.paa .paa-workbench[data-kind=practice] .paa-practice-opponent-body { gap:0;line-height:16px }
.paa .paa-workbench[data-kind=practice] .paa-practice-opponent-layout[data-open=true] .paa-practice-opponent-comment { display:none }
.paa .paa-workbench[data-kind=practice] .paa-practice-opponent-select { padding-block:1px;padding-left:0 }
.paa .paa-workbench[data-kind=practice] .paa-practice-opponent-toggle { height:32px;min-height:32px }
.paa .paa-workbench[data-kind=practice] .paa-practice-opponent-item { container-type:size }
.paa .paa-workbench[data-kind=practice] .paa-practice-opponent-portrait { width:auto;height:clamp(28px,calc(100cqh - 6px),40px);aspect-ratio:64/38 }
.paa .paa-workbench[data-kind=practice] .paa-practice-enemy-identity :is(strong,small) { line-height:14px }
.paa .paa-workbench[data-kind=practice] .paa-wb-left :is(.paa-practice-opponent-row,.paa-practice-opponent-select,.paa-practice-opponent-placeholder) { min-height:var(--paa-practice-row-min,36px);height:100% }
.paa .paa-workbench[data-kind=practice] .paa-practice-opponents { gap:4px }
.paa .paa-workbench[data-kind=practice] .paa-wb-left:not([data-quest-focus=true]):not([data-quest-transition]) .paa-practice-opponent-layout { flex:1 0 196px;min-height:196px }
.paa .paa-workbench[data-kind=practice] .paa-wb-left:not([data-quest-focus=true]):not([data-quest-transition]) .paa-practice-opponents { grid-auto-rows:minmax(var(--paa-practice-row-min,36px),1fr) }
@container (max-width:780px) {
  @media (max-height:680px) {
    .paa .paa-workbench[data-kind=practice] .paa-practice-opponent-section { padding-block:6px }
  }
}
@container (min-width:781px) {
  .paa .paa-workbench[data-kind=practice] .paa-wb-left:not([data-quest-focus=true]):not([data-quest-transition])>.paa-practice-opponent-section { flex:2.4 1 228px }
  .paa .paa-workbench[data-kind=practice] .paa-wb-left:not([data-quest-focus=true]):not([data-quest-transition])>.paa-practice-forecast-section { flex:1.3 1 100px }
  .paa .paa-workbench[data-kind=practice] .paa-wb-left:not([data-quest-focus=true]):not([data-quest-transition])>.paa-practice-forecast-section:not(:has(.paa-practice-forecast)) { min-height:82px }
  @media (min-height:600px) {
    .paa .paa-workbench[data-kind=practice] .paa-wb-left:not([data-quest-focus=true]):not([data-quest-transition]):not(:has(.paa-practice-forecast))>.paa-practice-opponent-section { min-height:235px }
  }
}
/* Compact the chart before the opponent list is forced to scroll. */
@media (min-height:681px) and (max-height:780px) {
  .paa .paa-workbench[data-kind=practice] .paa-wb-left:not([data-quest-focus=true]):not([data-quest-transition])>.paa-practice-forecast-section:has(.paa-practice-forecast) { min-height:140px }
  .paa .paa-workbench[data-kind=practice] .paa-practice-forecast-detail>div { min-height:90px;padding-top:0 }
  .paa .paa-workbench[data-kind=practice] .paa-practice-forecast-detail .paa-practice-pie { height:76px;min-height:76px }
  .paa .paa-workbench[data-kind=practice] .paa-practice-forecast-legend { gap:1px }
  .paa .paa-workbench[data-kind=practice] .paa-practice-forecast-legend>div { line-height:17px }
}
@media (max-height:680px) {
  .paa .paa-workbench[data-kind=practice] { --paa-practice-row-min:32px }
  .paa .paa-workbench[data-kind=practice] .paa-practice-opponent-header { margin-bottom:6px }
  .paa .paa-workbench[data-kind=practice] .paa-practice-opponents { gap:3px }
  .paa .paa-workbench[data-kind=practice] .paa-practice-opponent-toggle { height:28px;min-height:28px }
  .paa .paa-workbench[data-kind=practice] .paa-practice-forecast-detail>div { min-height:78px;padding-top:0 }
  .paa .paa-workbench[data-kind=practice] .paa-practice-forecast-detail .paa-practice-pie { height:68px;min-height:68px }
  .paa .paa-workbench[data-kind=practice] .paa-practice-forecast-legend { gap:0 }
  .paa .paa-workbench[data-kind=practice] .paa-practice-forecast-legend>div { line-height:15px }
}
@container (max-width:780px) {
  @media (max-height:680px) {
    .paa .paa-workbench[data-kind=practice] .paa-practice-opponent-header { margin-bottom:2px }
  }
}
@container (min-width:781px) {
  @media (min-height:681px) and (max-height:780px) {
    .paa .paa-workbench[data-kind=practice] .paa-wb-left:not([data-quest-focus=true]):not([data-quest-transition])>.paa-practice-opponent-section { min-height:252px }
  }
  @media (max-height:680px) {
    .paa .paa-workbench[data-kind=practice] .paa-practice-training-trigger { height:74px;min-height:74px;padding-block:6px }
    .paa .paa-workbench[data-kind=practice] .paa-practice-training-clear { top:18px }
    .paa .paa-workbench[data-kind=practice] .paa-practice-training-portraits { height:34px;padding-top:8px }
    .paa .paa-workbench[data-kind=practice] .paa-practice-training-portrait { height:26px }
    .paa .paa-workbench[data-kind=practice] .paa-practice-training-empty-hint { line-height:26px }
    .paa .paa-workbench[data-kind=practice] :is(.paa-practice-opponent-section,.paa-practice-forecast-section) { padding-bottom:6px }
    .paa .paa-workbench[data-kind=practice] .paa-wb-left:not([data-quest-focus=true]):not([data-quest-transition]) .paa-practice-opponent-layout { flex-basis:172px;min-height:172px }
  }
  @media (min-height:620px) and (max-height:680px) {
    .paa .paa-workbench[data-kind=practice] .paa-wb-left:not([data-quest-focus=true]):not([data-quest-transition])>.paa-practice-opponent-section { min-height:224px }
    .paa .paa-workbench[data-kind=practice] .paa-wb-left:not([data-quest-focus=true]):not([data-quest-transition])>.paa-practice-forecast-section:has(.paa-practice-forecast) { min-height:120px }
  }
}
`;
