'use strict';
// One five-step scale for combat headings, route icons, forecast figures
// and the combat row in quest focus. Other status indicators keep their own scale.
const rating=':is(.paa-balance-tier,.paa-balance-summary-row>strong,.paa .paa-quest-focus-row .paa-quest-focus-value[data-tier])';
module.exports=`
.paa-exp-unlock-details{margin-top:0!important}.paa-workbench .paa-exp-unlock-details>summary{padding:0;font-size:11px;line-height:18px;font-weight:400}.paa-exp-unlock-details .paa-exp-unlock-list{margin-top:4px}
.paa-exp-income .paa-exp-section-head{flex-wrap:wrap;gap:6px 10px}.paa-exp-income .paa-exp-income-title{min-width:0;flex-wrap:wrap;gap:3px 8px}
.paa-mission-reward-icon{display:inline-flex;align-items:center;flex:none}
.paa-wb-gear .paa-wb-gear-name{flex:0 1 auto;min-width:0;margin-right:auto}.paa-wb-aircraft-count{flex-shrink:0;min-width:27px;text-align:right;color:var(--paa-muted);font-size:10px;font-variant-numeric:tabular-nums;white-space:nowrap}.paa-wb-gear .paa-wb-kept{margin-left:0;flex-shrink:0}
.paa-wb-speed-gauge{flex-shrink:0;align-self:center}
:is(.paa-wb-mechanism[data-category=speed],.paa-wb-metric.speed,.paa-fleet-metric.speed,.paa-fleet-metric-part.speed){--paa-speed-color:#378b91}
:is(.bp6-dark,.bp5-dark,.bp4-dark,.bp3-dark,[data-theme="dark"]) :is(.paa-wb-mechanism[data-category=speed],.paa-wb-metric.speed,.paa-fleet-metric.speed,.paa-fleet-metric-part.speed){--paa-speed-color:#88cccc}
:is(.paa-wb-mechanism[data-category=speed],.paa-wb-metric.speed,.paa-fleet-metric.speed,.paa-fleet-metric-part.speed):is([data-tier="0"],[data-tier="1"]){--paa-speed-color:var(--paa-muted)}
:is(.paa-wb-mechanism[data-category=speed],.paa-wb-metric.speed,.paa-fleet-metric.speed,.paa-fleet-metric-part.speed)[data-tier="3"]{--paa-speed-color:#315fbe}
:is(.paa-wb-mechanism[data-category=speed],.paa-wb-metric.speed,.paa-fleet-metric.speed,.paa-fleet-metric-part.speed)[data-tier="4"]{--paa-speed-color:#895d0b}
:is(.bp6-dark,.bp5-dark,.bp4-dark,.bp3-dark,[data-theme="dark"]) :is(.paa-wb-mechanism[data-category=speed],.paa-wb-metric.speed,.paa-fleet-metric.speed,.paa-fleet-metric-part.speed)[data-tier="3"]{--paa-speed-color:#9bbcff}
:is(.bp6-dark,.bp5-dark,.bp4-dark,.bp3-dark,[data-theme="dark"]) :is(.paa-wb-mechanism[data-category=speed],.paa-wb-metric.speed,.paa-fleet-metric.speed,.paa-fleet-metric-part.speed)[data-tier="4"]{--paa-speed-color:#f0c568}
.paa-wb-mechanism[data-category=speed]{--mechanism-color:var(--paa-speed-color)}.paa-wb-mechanism[data-category=speed]:is([data-tier="3"],[data-tier="4"]){font-weight:600}
.paa-fleet-metric.speed,.paa-fleet-metric.speed>strong{color:var(--paa-speed-color)}
.paa-wb-mechanism-icon{display:block;flex:none;pointer-events:none}
.paa-wb-mechanism-icon>.paa-saury-shape{fill:currentColor}.paa-wb-mechanism-icon>.paa-saury-eye{fill:var(--paa-bg)}
.paa-wb-mechanism-icons{display:inline-flex;align-items:center;gap:2px;flex:none;pointer-events:none}.paa-wb-mechanism-icons>span{display:flex;align-items:center}
.paa-wb-mechanisms{display:flex;flex-wrap:wrap;gap:4px;margin:10px 0 0;min-height:20px;align-items:flex-start;align-content:start}.paa-wb-mechanism{--mechanism-color:var(--paa-muted);display:inline-flex;align-items:center;gap:3px;max-width:100%;padding:2px 5px;border:1px solid color-mix(in srgb,var(--mechanism-color) 50%,transparent);border-radius:4px;font-size:10px;line-height:1.35;color:var(--mechanism-color);background:color-mix(in srgb,var(--mechanism-color) 8%,transparent);cursor:help}.paa-wb-mechanism[data-category=air]{--mechanism-color:var(--paa-good)}.paa-wb-mechanism[data-category=torpedo]{--mechanism-color:var(--paa-accent)}.paa-wb-mechanism[data-category=day]{--mechanism-color:#a14f54}.paa-wb-mechanism[data-category=night]{--mechanism-color:#8052b5}.paa-wb-mechanism[data-state=estimate],.paa-wb-mechanism[data-state=unknown]{border-style:dashed}.paa-wb-mechanism[data-state=blocked]{border-style:dotted;background:transparent;opacity:.7}.paa-wb-mechanism small{font-size:9px;opacity:.85}.paa-wb-mechanism:focus-visible{outline:2px solid var(--paa-accent);outline-offset:2px}
:is(.bp6-dark,.bp5-dark,.bp4-dark,.bp3-dark,[data-theme="dark"]) .paa-wb-mechanism[data-category=day]{--mechanism-color:#d79696}:is(.bp6-dark,.bp5-dark,.bp4-dark,.bp3-dark,[data-theme="dark"]) .paa-wb-mechanism[data-category=night]{--mechanism-color:#c3a2e9}
.paa-wb-mechanism[data-mechanism=illumination]{--mechanism-color:#756b16;--illumination-bg:#fff9d5}
.paa-wb-mechanism[data-mechanism=illumination]:not([data-state=blocked]){background:var(--illumination-bg)}
.paa-wb-mechanism[data-category=asw]{--mechanism-color:#2c788b}
:is(.bp6-dark,.bp5-dark,.bp4-dark,.bp3-dark,[data-theme="dark"]) .paa-wb-mechanism[data-category=asw]{--mechanism-color:#7fc9d6}
.paa-wb-mechanism[data-category=aviation]{--mechanism-color:var(--paa-accent)}
.paa-wb-mechanism[data-category=jet]{--mechanism-color:#657486}
:is(.bp6-dark,.bp5-dark,.bp4-dark,.bp3-dark,[data-theme="dark"]) .paa-wb-mechanism[data-category=jet]{--mechanism-color:#d4dde6}
.paa-wb-mechanism[data-category=ground]{--mechanism-color:#97623a}
:is(.bp6-dark,.bp5-dark,.bp4-dark,.bp3-dark,[data-theme="dark"]) .paa-wb-mechanism[data-category=ground]{--mechanism-color:#dbb08a}
.paa-wb-mechanism[data-category=special]{--mechanism-color:#906817}
:is(.bp6-dark,.bp5-dark,.bp4-dark,.bp3-dark,[data-theme="dark"]) .paa-wb-mechanism[data-category=special]{--mechanism-color:#e2bd68}
:is(.bp6-dark,.bp5-dark,.bp4-dark,.bp3-dark,[data-theme="dark"]) .paa-wb-mechanism[data-mechanism=illumination]{--mechanism-color:#fff6bb;--illumination-bg:color-mix(in srgb,var(--mechanism-color) 8%,transparent)}
.paa-map-viewport{position:relative;min-width:0}.paa-map-viewport>button.paa-map-expand{position:absolute;top:8px;right:8px;z-index:2;display:inline-flex;align-items:center;justify-content:center;min-width:30px;min-height:30px;padding:5px;background:var(--paa-card);border:1px solid var(--paa-line);box-shadow:0 2px 8px #0005}.paa-map-expand>svg{display:block;pointer-events:none}
.paa-map-route-controls{position:absolute;top:44px;right:8px;z-index:2;display:flex;flex-direction:column;gap:4px}.paa-map-route-controls>button{display:inline-flex;align-items:center;justify-content:center;width:30px;min-width:30px;height:30px;min-height:30px;padding:5px;background:var(--paa-card);border:1px solid var(--paa-line);box-shadow:0 2px 8px #0005}.paa-map-route-controls>button svg{display:block;pointer-events:none}
.paa-wb-map-dialog .paa-map-route-controls{top:8px}
.paa-map-loading{position:absolute;inset:0;display:flex;align-items:center;justify-content:center;gap:12px;background:#172230b8;color:var(--paa-text);font-size:14px;z-index:1}.paa-map-loading>button{font-size:inherit;padding:4px 12px}.paa-map-cache-warning{position:absolute;bottom:8px;right:8px;font-size:12px;color:var(--paa-muted);z-index:1}
.paa-map-node-popover{position:absolute;z-index:3;box-sizing:border-box;width:250px;max-width:calc(100% - 16px);max-height:min(240px,85%);overflow:auto;visibility:hidden;padding:10px 12px;border:1px solid var(--paa-line);border-radius:8px;background:var(--paa-card);box-shadow:0 5px 20px #0007;display:flex;flex-direction:column;gap:6px;font-size:12px;line-height:1.5;overflow-wrap:anywhere}.paa-map-node-popover>strong{padding-right:20px}.paa-map-enemies{display:grid;gap:6px}.paa-map-enemies>div{display:flex;align-items:center;gap:8px;min-width:0}.paa-map-enemies>div>span{min-width:0;overflow-wrap:anywhere}.paa .paa-map-node-popover>.paa-map-popover-close{position:absolute;top:4px;right:4px;min-height:24px;width:24px;padding:0;border:0;background:transparent;color:var(--paa-muted);font-size:19px;line-height:24px}

.paa-wb-map-dialog{box-sizing:border-box;width:min(1100px,calc(100vw - 32px));max-width:calc(100vw - 32px);max-height:calc(100vh - 32px);padding:16px;margin:auto;border:1px solid var(--paa-line);border-radius:12px;background:var(--paa-card);color:var(--paa-text);box-shadow:0 16px 60px #0008;overflow:auto}.paa-wb-map-dialog::backdrop{background:#07101acc}.paa-wb-map-dialog>.paa-wb-section-head{margin-bottom:10px}.paa-workbench .paa-wb-map-dialog .paa-map-scroll{max-height:none}.paa-workbench .paa-wb-map-dialog .paa-map-scroll>svg{display:block;width:100%;height:auto;max-height:min(65vh,700px);min-width:0;max-width:100%}
.paa-wb-no-plan-dialog{box-sizing:border-box;width:min(420px,calc(100vw - 32px));max-width:calc(100vw - 32px);padding:20px;margin:auto;border:1px solid var(--paa-line);border-radius:12px;background:var(--paa-card);color:var(--paa-text);box-shadow:0 16px 60px #0008}.paa-wb-no-plan-dialog::backdrop{background:#07101acc}.paa-wb-no-plan-dialog h3{margin:0 0 12px;font-size:16px}.paa-wb-no-plan-dialog p{margin:8px 0;line-height:1.6}.paa-wb-no-plan-dialog .paa-wb-no-plan-hint{color:var(--paa-muted);font-size:12px}.paa-wb-no-plan-actions{display:flex;justify-content:flex-end;margin-top:16px}
.paa-wb-route-rule{margin-top:5px;padding:5px 8px;border:1px solid transparent;border-radius:5px;line-height:1.55;overflow-wrap:anywhere;display:flow-root}.paa-wb-rule-heading{display:inline}.paa-wb-rule-heading>strong{margin-right:7px;font-weight:600}.paa-wb-rule-heading>span{float:right;margin-left:6px;font-size:10px}.paa-wb-rule-heading>span:empty{display:none}.paa-wb-route-rule[data-state=unmatched],.paa-wb-route-rule[data-state=inactive]{color:var(--paa-muted)}.paa-wb-route-rule[data-state=unmatched] .paa-wb-rule-heading>strong,.paa-wb-route-rule[data-state=inactive] .paa-wb-rule-heading>strong{color:inherit}.paa-wb-route-rule[data-state=matched]{background:#379d7514;border-color:#379d7570}.paa-wb-route-rule[data-state=matched] .paa-wb-rule-heading>span{color:var(--paa-good)}.paa-wb-route-rule[data-state=estimated],.paa-wb-route-rule[data-state=tentative],.paa-wb-route-rule[data-state=pending],.paa-wb-route-rule[data-off-route=true]{background:#ce934c12;border-color:#ce934c70}.paa-wb-route-rule[data-off-route=true] .paa-wb-rule-heading>span{color:#ce934c}.paa-wb-rule-condition ul{margin:3px 0 0;padding-left:18px}.paa-wb-rule-condition li{margin:3px 0;padding-left:0}.paa-wb-rule-logic{font-weight:600}.paa-wb-rule-condition li[data-met=yes]{color:var(--paa-good);font-weight:600}.paa-wb-rule-condition li[data-met=no]{color:var(--paa-muted)}
.paa-wb-route-requirements .paa-wb-rule-legend{display:flex;flex-wrap:wrap;gap:3px 10px;color:var(--paa-muted);font-size:11px;line-height:1.4}.paa-wb-rule-legend span{display:inline-flex;align-items:baseline;gap:3px}.paa-wb-rule-legend span[data-state=matched] b{color:var(--paa-good)}.paa-wb-rule-legend span:is([data-state=estimated],[data-state=pending],[data-state=offRoute]) b{color:#ce934c}
.paa-wb-rule-condition ul.paa-wb-rule-children{list-style:none;padding-left:0}.paa-wb-rule-children>li{display:flex;align-items:baseline;gap:7px}.paa-wb-rule-number{flex-shrink:0;min-width:2.1em;font-variant-numeric:tabular-nums;color:var(--paa-muted)}.paa-wb-rule-children>li>div{flex:1;min-width:0}.paa-wb-rule-children>li[data-met=yes]>.paa-wb-rule-number{color:inherit}
.paa-wb-popup-filters{display:flex;gap:8px;align-items:center;min-width:0}.paa-wb-popup-filters input{flex:1;min-width:0}.paa-wb-popup-filters .paa-dropdown{max-width:46%;font-size:12px;text-overflow:ellipsis}
/* Shared compact dropdown for maps and expeditions; no page-level shade. */
.paa-area-picker{display:flex;align-items:center;gap:10px;flex:1;min-width:0}.paa-area-label{font-size:12px;color:var(--paa-muted);white-space:nowrap}.paa-area-anchor{position:relative;flex:1;min-width:0}.paa-area-picker .paa-area-trigger{display:flex;align-items:center;gap:8px;width:100%;min-width:0;text-align:left;padding:8px 10px}.paa-area-trigger strong{font-size:13px;white-space:nowrap}.paa-area-name{flex:1;overflow:hidden;white-space:nowrap;text-overflow:ellipsis}.paa-area-chevron{color:var(--paa-muted);transition:transform .12s}.paa-area-trigger[aria-expanded=true]{border-color:var(--paa-accent)}.paa-area-trigger[aria-expanded=true] .paa-area-chevron{transform:rotate(180deg)}
.paa-area-panel{position:absolute;top:calc(100% + 6px);left:0;z-index:20;width:min(520px,calc(100vw - 24px));max-height:320px;padding:10px;border:1px solid var(--paa-line);border-radius:9px;background:var(--paa-card);box-shadow:0 8px 24px #0005;display:flex;flex-direction:column;gap:8px;box-sizing:border-box}.paa-area-panel-head{display:flex;align-items:center;justify-content:space-between;font-size:11px;color:var(--paa-muted)}.paa-area-panel-head>button{padding:0;width:24px;height:24px;border:0;background:transparent;font-size:18px;line-height:1}.paa-area-regions{overflow:auto;overscroll-behavior:contain;min-height:0;display:flex;flex-direction:column;gap:12px;padding:2px;scrollbar-width:thin}.paa-area-region h4{display:flex;align-items:center;gap:7px;margin:0 0 5px;font-size:11px;font-weight:500;color:var(--paa-muted)}.paa-area-region h4>span{width:17px;height:17px;display:grid;place-items:center;border-radius:4px;background:var(--paa-soft);color:var(--paa-accent);font-size:10px}.paa-area-maps{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:5px}.paa-area-maps>button{position:relative;display:flex;flex-direction:column;align-items:flex-start;gap:2px;min-height:43px;padding:5px 8px;min-width:0;text-align:left;line-height:1.3}.paa-area-maps strong{font-size:16px;font-weight:700;line-height:1.15;font-variant-numeric:tabular-nums}.paa-area-maps small{max-width:100%;overflow:hidden;white-space:nowrap;text-overflow:ellipsis;font-size:10px;color:var(--paa-muted)}.paa-area-maps>button[aria-current=true]{border-color:var(--paa-accent);color:var(--paa-accent);background:var(--paa-soft)}.paa-area-maps>button[aria-current=true]::after{content:'✓';position:absolute;top:4px;right:6px;font-size:11px}.paa-area-maps>button:focus-visible{outline:2px solid var(--paa-accent);outline-offset:1px}.paa-area-panel[data-kind=expedition]{container-type:inline-size}
.paa .paa-area-picker .paa-area-trigger[aria-expanded=true]{border-radius:6px 6px 0 0;border-bottom-color:var(--paa-line)}
.paa .paa-area-panel{top:calc(100% - 1px);border:1px solid var(--paa-accent);border-top:0;border-radius:0 0 6px 6px}
.paa .paa-area-panel[data-kind=normal]{border-top:1px solid var(--paa-line)}
/* Expedition choices stay in one aligned row at every width. */
.paa-area-panel[data-kind=expedition] .paa-area-maps{grid-template-columns:minmax(0,1fr);gap:4px}
.paa-area-panel[data-kind=expedition] .paa-area-maps>button{display:grid;grid-template-columns:38px minmax(0,1fr) 110px 66px 76px;align-items:center;gap:8px;min-height:44px;padding:8px 10px}
.paa .paa-area-panel[data-kind=expedition] .paa-area-maps>button *{cursor:inherit}
.paa-area-panel[data-kind=expedition] .paa-area-maps>button[aria-current=true]::after{content:none}
.paa-area-picker[data-kind=expedition] .paa-area-anchor{container-type:inline-size}.paa-area-picker[data-kind=expedition] .paa-area-trigger{box-sizing:border-box;max-width:100%;overflow:hidden}.paa-area-picker[data-kind=expedition] .paa-area-name{min-width:0}
.paa-mission-hourly{display:flex;align-items:center;gap:4px;min-width:0;white-space:nowrap;color:var(--paa-good);font-size:12px;font-variant-numeric:tabular-nums}.paa-mission-hourly[data-negative=true]{color:var(--paa-bad)}.paa-mission-hourly>span:last-child{overflow:hidden;text-overflow:ellipsis}.paa-mission-duration{font-size:12px;white-space:nowrap;color:var(--paa-muted);font-variant-numeric:tabular-nums;flex-shrink:0;text-align:right}.paa-mission-option-name{display:block;min-width:0;overflow:hidden;white-space:nowrap;text-overflow:ellipsis;font-size:13px;line-height:1.4}
.paa-mission-name-group{display:flex;align-items:center;gap:5px;min-width:0}.paa-mission-name-group .paa-mission-option-name{flex:0 1 auto}.paa-mission-engagement{--paa-engagement-color:color-mix(in srgb,#ad733b 94%,var(--paa-muted));flex:none;padding:1px 4px;border:1px solid color-mix(in srgb,var(--paa-engagement-color) 85%,transparent);border-radius:3px;color:var(--paa-engagement-color);font-size:10px;line-height:15px;white-space:nowrap}.paa-mission-engagement[data-type="2"]{--paa-engagement-color:color-mix(in srgb,var(--paa-bad) 94%,var(--paa-muted))}
:is(.bp6-dark,.bp5-dark,.bp4-dark,.bp3-dark,[data-theme=dark]) .paa-mission-engagement[data-type="1"]{--paa-engagement-color:color-mix(in srgb,#e5b479 94%,var(--paa-muted))}
.paa .paa-area-panel[data-kind=expedition] .paa-area-maps>button:not([aria-current=true]):is(:hover,:focus-visible) .paa-mission-engagement{color:color-mix(in srgb,var(--paa-engagement-color) 80%,black);border-color:color-mix(in srgb,var(--paa-engagement-color) 68%,transparent);background:color-mix(in srgb,black 8%,transparent)}
.paa-mission-option-state{display:flex;align-items:center;justify-content:flex-end;gap:4px;white-space:nowrap;min-width:0}.paa-mission-monthly{display:inline-flex;align-items:center;justify-content:center;flex:none;min-width:11px;height:14px;box-sizing:border-box;border-radius:3px;background:#b1842920;color:#906317;font-size:9px;line-height:1}.paa-mission-state{display:inline-flex;align-items:center;justify-content:center;flex:none;width:12px;height:14px;color:var(--paa-muted)}.paa-mission-state[data-state=completed]{color:var(--paa-good)}.paa-mission-state[data-state=running]{color:var(--paa-accent)}.paa-mission-state>svg{display:block}.paa-area-maps .paa-mission-locked-label{font-size:10px;color:var(--paa-muted)}.paa-area-maps>button[data-monthly=true][data-completion=completed]:not([aria-current=true]):not(:hover):not(:focus-visible){opacity:.6}
:is(.bp6-dark,.bp5-dark,.bp4-dark,.bp3-dark,[data-theme="dark"]) .paa-mission-monthly{color:#e6c177}
.paa-area-panel-head{gap:6px}.paa-area-panel-head>.paa-mission-search-reset{width:auto;height:22px;padding:0 4px;font-size:11px;white-space:nowrap}
.paa .paa-area-panel:is([data-kind=expedition],[data-kind=normal]) :is(.paa-area-panel-head,.paa-mission-area-tabs,.paa-mission-controls){flex-shrink:0}
.paa .paa-area-panel:is([data-kind=expedition],[data-kind=normal]) .paa-mission-area-tabs{display:flex;flex-wrap:nowrap;align-items:center;gap:2px;min-width:0;overflow-x:auto;overflow-y:hidden;overscroll-behavior-x:contain;scrollbar-width:thin}
.paa .paa-area-panel:is([data-kind=expedition],[data-kind=normal]) .paa-mission-area-tabs>button{display:inline-flex;flex:none;flex-direction:column;align-items:center;justify-content:center;min-height:40px;padding:3px 7px;border-color:transparent;background:transparent;color:var(--paa-muted);font-size:12px;font-weight:400;line-height:16px;white-space:nowrap}
.paa .paa-area-panel[data-kind=normal] .paa-map-area-tabs>button{font-size:14px;line-height:22px}
/* Normal-map filters share the available width; at very narrow widths they
   wrap as a group instead of requiring a horizontal scrollbar. */
.paa .paa-area-panel[data-kind=normal]{container:normal-map-panel / inline-size}
.paa .paa-area-panel[data-kind=normal] .paa-map-area-tabs{display:flex;align-items:stretch;overflow-x:visible}
.paa .paa-area-panel[data-kind=normal] .paa-map-area-tabs>button{flex:1 1 auto;min-width:0;padding-inline:2px;font-size:clamp(12px,3cqi,14px);line-height:1.25;white-space:normal;overflow-wrap:anywhere}
.paa .paa-area-panel[data-kind=normal] .paa-area-region{min-width:0}
@container normal-map-panel (max-width:320px){.paa .paa-area-panel[data-kind=normal] .paa-map-area-tabs{display:grid;grid-template-columns:repeat(4,minmax(0,1fr))}}
@container normal-map-panel (max-width:240px){.paa .paa-area-panel[data-kind=normal] .paa-area-maps{grid-template-columns:repeat(2,minmax(0,1fr))}}
.paa-mission-area-number{font-size:10px;font-weight:400;line-height:12px;color:var(--paa-muted);font-variant-numeric:tabular-nums}
.paa .paa-area-panel:is([data-kind=expedition],[data-kind=normal]) .paa-mission-area-tabs>button[aria-pressed=true]{border-color:var(--paa-line);background:var(--paa-soft);color:var(--paa-accent)}
.paa .paa-area-panel:is([data-kind=expedition],[data-kind=normal]) .paa-mission-area-tabs>button:not([aria-pressed=true]):not(:disabled):is(:hover,:focus-visible){border-color:transparent;background:color-mix(in srgb,var(--paa-soft) 65%,transparent);color:var(--paa-text)}
.paa-mission-controls{display:grid;grid-template-columns:minmax(0,1fr) 142px;gap:8px}.paa-mission-controls :is(input,.paa-dropdown){box-sizing:border-box;min-width:0;width:100%;min-height:30px;padding:5px 7px;font-size:12px}.paa-mission-controls input{margin:0}
.paa .paa-mission-controls{grid-template-columns:minmax(0,1fr) minmax(90px,142px);align-items:center}
.paa-mission-search{position:relative;min-width:0}.paa .paa-mission-search input{padding-right:28px}
.paa-mission-search input::-webkit-search-cancel-button{display:none}
.paa .paa-mission-controls .paa-mission-search-reset{display:grid;place-items:center;width:26px;height:26px;min-height:0;padding:0;border:0;background:transparent;color:var(--paa-muted);line-height:1}
.paa .paa-mission-controls .paa-mission-search-reset:hover{color:var(--paa-text);background:var(--paa-soft)}
.paa .paa-mission-search-reset{position:absolute;right:3px;top:50%;transform:translateY(-50%);font-size:16px}
.paa-mission-filter-meta{display:flex;align-items:center;gap:8px;color:var(--paa-muted);font-size:11px;line-height:16px}
.paa-area-panel:is([data-kind=expedition],[data-kind=normal]) .paa-mission-area-tabs{padding-bottom:8px;border-bottom:1px solid var(--paa-line)}
.paa .paa-area-panel[data-kind=expedition] .paa-mission-controls{grid-template-columns:minmax(0,1fr) min(56%,190px)}
.paa-mission-sort-label{display:flex;align-items:center;gap:6px;min-width:0}.paa-mission-sort-label>svg{flex:none}.paa-dropdown .paa-mission-sort-label>span:last-child{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.paa .paa-area-panel[data-kind=expedition] .paa-mission-controls :is(input,.paa-dropdown){font-size:14px}
.paa-mission-rewards{display:flex;align-items:center;justify-content:flex-start;gap:3px;min-height:14px;white-space:nowrap}.paa-resource-icon{position:relative;display:inline-flex;align-items:center;justify-content:center;flex:none;vertical-align:middle;overflow:hidden}.paa-resource-icon>img{display:block;width:100%;height:100%;object-fit:contain}.paa-resource-icon-fallback{display:none;font-size:10px;color:var(--paa-muted);line-height:1}.paa-resource-icon[data-failed=true]>img{display:none}.paa-resource-icon[data-failed=true]>.paa-resource-icon-fallback{display:block}
@container(max-width:480px){.paa-area-panel[data-kind=expedition] .paa-area-maps>button{grid-template-columns:28px minmax(0,1fr) 66px 50px 26px;gap:4px;padding:8px 6px;min-height:42px}.paa-mission-option-name{font-size:12px}.paa-area-maps .paa-mission-locked-label{display:none}.paa-area-panel[data-kind=expedition] .paa-area-maps .paa-resource-icon{width:10px!important;height:10px!important}.paa-area-panel[data-kind=expedition] .paa-mission-rewards{gap:1px}.paa-area-panel[data-kind=expedition] .paa-mission-duration{font-size:11px}.paa-mission-option-state{gap:2px}.paa-mission-controls{grid-template-columns:minmax(0,1fr) 128px;gap:6px}.paa-mission-controls :is(input,.paa-dropdown){font-size:11px}.paa-mission-hourly{font-size:10px;gap:2px}}
@container(max-width:310px){.paa-area-panel[data-kind=expedition] .paa-area-maps>button{grid-template-columns:26px minmax(0,1fr) 58px 45px 24px;gap:3px}.paa-area-panel[data-kind=expedition] .paa-area-maps .paa-resource-icon{width:9px!important;height:9px!important}.paa-area-panel[data-kind=expedition] .paa-mission-duration{font-size:10px}}
/* In the mission list, a numbered badge identifies the fleet at a glance. */
.paa-mission-running-fleet{display:inline-flex;align-items:center;justify-content:center;flex:none;box-sizing:border-box;min-width:25px;height:20px;padding:0 4px;border-radius:4px;background:color-mix(in srgb,var(--paa-accent) 14%,transparent);color:var(--paa-accent);font-size:11px;font-weight:600;line-height:20px;white-space:nowrap;font-variant-numeric:tabular-nums}
@container(max-width:480px){.paa-area-panel[data-kind=expedition] .paa-area-maps>button{grid-template-columns:28px minmax(0,1fr) 66px 50px minmax(42px,max-content)}}
@container(max-width:310px){.paa-area-panel[data-kind=expedition] .paa-area-maps>button{grid-template-columns:26px minmax(0,1fr) 58px 45px minmax(42px,max-content)}}

.paa-wb-apply-controls{display:flex;align-items:center;gap:10px;flex-wrap:wrap;border-left:1px solid var(--paa-line);padding-left:12px}.paa-wb-apply-controls .paa-wb-apply{min-width:108px}.paa-tabs :is(.paa-home-toggle,.paa-settings-toggle){flex:0 0 36px;width:36px;height:36px;display:grid;place-items:center;padding:6px}.paa-source-list{overflow:auto;min-height:70px}.paa-source-list>button{width:100%;display:flex;flex-direction:column;align-items:stretch;gap:9px;text-align:left;margin-bottom:7px;padding:10px;background:var(--paa-bg)}.paa-source-title{display:flex;align-items:baseline;justify-content:space-between;gap:12px}.paa-source-title strong{word-break:break-word}.paa-source-title small{color:var(--paa-muted);font-size:11px;flex-shrink:0}.paa-source-ships{display:flex;gap:5px;flex-wrap:wrap}.paa-source-portrait{position:relative;display:grid;place-items:center;width:53px;height:28px;border-radius:4px;background:var(--paa-soft);overflow:hidden;color:var(--paa-muted);font-size:11px}.paa-source-portrait img{position:absolute;width:100%;height:100%;object-fit:cover}
.paa-workbench[hidden]{display:none}.paa-workbench{position:relative;margin:12px 0;color:var(--paa-text)}
.paa-wb-field{display:flex;align-items:center;gap:7px;min-width:0;margin:0}.paa-wb-field>span{color:var(--paa-muted);white-space:nowrap;font-size:12px}.paa-wb-field .paa-dropdown{max-width:215px;min-width:60px}.paa button.paa-wb-quiet{background:transparent;border-color:transparent;color:var(--paa-muted)}
.paa-wb-columns{display:grid;grid-template-columns:minmax(265px,.82fr) minmax(440px,1.55fr);gap:14px;margin:14px 0;align-items:stretch}
.paa-wb-left,.paa-wb-right{min-width:0;border:1px solid var(--paa-line);border-radius:12px;background:var(--paa-card);padding:12px;display:flex;flex-direction:column;gap:12px}
.paa-wb-section-head{display:flex;align-items:center;justify-content:space-between;gap:8px;min-height:28px}.paa-wb-section-head h3{font-size:14px;margin:0}.paa-wb-section-head button{font-size:11px;padding:4px 7px}.paa-wb-section-head .paa-wb-field>span{display:none}
.paa-workbench h4{font-size:12px;color:var(--paa-muted);margin:0 0 9px}.paa-workbench p{margin:5px 0}.paa-workbench pre{white-space:pre-wrap;word-break:break-word;max-height:220px;overflow:auto;font-size:11px}.paa-workbench details{font-size:12px}.paa-workbench summary{cursor:pointer;padding:8px 0}
${require('../components/ship_card_styles').grid}.paa-wb-fleet-results{position:relative;min-width:0}.paa-wb-fleet-results-content{display:flex;flex-direction:column;gap:12px;min-width:0}.paa-wb-fleet-results-content[aria-hidden=true]{pointer-events:none;user-select:none}
.paa-wb-left>.paa-wb-calculation-region[aria-busy=true]{overflow:clip;isolation:isolate}
.paa-wb-left[data-calculating=true]{position:relative}.paa-wb-left>.paa-quest-section[aria-busy=true]{opacity:.45;pointer-events:none;user-select:none}.paa-wb-left>.paa-wb-shared-calculation{z-index:3}.paa .paa-workbench .paa-wb-left[data-quest-focus=true]>.paa-wb-shared-calculation{display:flex!important;opacity:1!important;pointer-events:auto!important}
.paa-wb-calculation-region[data-result-region=expedition][aria-busy=true] :is(.paa-exp-outcome,.paa-exp-income){opacity:.45}
.paa-wb-fleet-overlay .paa-wb-calculation-label{box-sizing:border-box;display:flex;flex-direction:column;align-items:center;width:208px;max-width:100%;gap:8px;padding:16px 20px;white-space:normal;text-align:center}
.paa-wb-fleet-overlay .paa-wb-calculation-heading{display:flex;align-items:center;justify-content:center;gap:7px;min-width:0;font-size:13px;font-weight:600;line-height:18px}
.paa-wb-fleet-overlay .paa-wb-calculation-heading .paa-wb-calculation-spinner{width:13px;height:13px;border-width:2px}
.paa-wb-fleet-overlay .paa-wb-calculation-detail{display:flex;flex-direction:column;align-items:center;width:100%;min-width:0;gap:7px}
.paa-wb-fleet-overlay .paa-wb-calculation-percent{font-size:32px;line-height:36px;font-weight:700;font-variant-numeric:tabular-nums;color:var(--paa-text)}
.paa-wb-fleet-overlay .paa-wb-calculation-track{display:block;width:100%;height:4px;overflow:hidden;border-radius:4px;background:var(--paa-soft)}
.paa-wb-fleet-overlay .paa-wb-calculation-fill{display:block;height:100%;border-radius:inherit;background:var(--paa-accent);transform-origin:left;transition:transform .2s ease-out}
.paa-wb-fleet-overlay .paa-wb-calculation-stage{font-size:12px;line-height:16px;font-weight:400;color:var(--paa-muted);overflow-wrap:anywhere}
${require('../components/ship_card_styles').base}.paa button.paa-wb-empty{min-height:142px;display:flex;flex-direction:column;align-items:center;justify-content:center;border:1px dashed var(--paa-line);background:transparent;color:var(--paa-muted);gap:7px;font-size:12px;border-radius:10px}.paa-wb-empty>span{font-size:22px;opacity:.6}.paa-wb-route-status{display:flex;flex-direction:column;gap:8px;font-size:12px}.paa-wb-route-status>div{display:flex;gap:7px}.paa-wb-threat{border-top:1px solid var(--paa-line);padding:13px 0 2px;margin-top:auto;font-size:12px;line-height:1.6}
.paa-workbench .paa-route-preview{border:0;padding:0;background:transparent;min-width:0}.paa-workbench .paa-route-toolbar{font-size:11px;flex-wrap:wrap}.paa-workbench .paa-route-toolbar .paa-dropdown{max-width:100%;font-size:11px}.paa-workbench .paa-map-real-scroll{max-height:310px;overflow:hidden}.paa-workbench .paa-map-scroll svg{width:100%;height:auto;display:block}.paa-workbench .paa-map-caption{display:none}.paa-workbench .paa-map-legend{font-size:11px;line-height:20px;gap:3px 12px;padding:7px 0}.paa-workbench .paa-map-legend>span{gap:3px;min-height:20px}.paa-workbench .paa-map-legend-marker{width:15px;height:15px;margin-right:0;flex-shrink:0}.paa-workbench .paa-node-detail{font-size:11px;padding:8px;line-height:1.5}.paa-workbench .paa-map-node.inactive{opacity:1}.paa-workbench .paa-map-node-label{font-weight:700}
.paa-workbench .paa-map-node circle.paa-map-node-halo,.paa-workbench .paa-map-legend-marker .paa-map-node-halo{fill:#18212e;stroke:#18212e;stroke-width:4px;vector-effect:non-scaling-stroke;pointer-events:none}.paa-workbench .paa-map-node circle.paa-map-node-body{stroke-width:1.7px;vector-effect:non-scaling-stroke}.paa-workbench .paa-map-node.focused circle.paa-map-node-body,.paa-workbench .paa-map-node:focus-visible circle.paa-map-node-body{stroke-width:2.3px}.paa-workbench .paa-map-node circle.paa-map-node-inner,.paa-workbench .paa-map-legend-marker .paa-map-node-inner{fill:var(--paa-node-background,#3e2d5c);stroke:var(--paa-node-color);stroke-width:1.7px;vector-effect:non-scaling-stroke;pointer-events:none}.paa-workbench .paa-map-legend-marker .paa-map-node-body{stroke:var(--paa-node-color);stroke-width:1.7px;vector-effect:non-scaling-stroke}.paa-workbench .paa-map-node circle.paa-map-air-body,.paa-workbench .paa-map-legend-marker .paa-map-air-body{stroke-opacity:.28}.paa-workbench .paa-map-node circle.paa-map-whirlpool-body,.paa-workbench .paa-map-legend-marker .paa-map-whirlpool-body{stroke-opacity:0}.paa-workbench .paa-map-whirlpool-spiral{fill:none;stroke:var(--paa-node-color);stroke-width:1.4px;vector-effect:non-scaling-stroke;stroke-linecap:round;stroke-linejoin:round;pointer-events:none}.paa-workbench .paa-map-air-arrow{color:#ff767b;pointer-events:none}.paa-workbench .paa-map-air-arrow.outgoing{color:#59d1ff}.paa-workbench .paa-map-air-arc{fill:none;stroke:currentColor;stroke-width:1.8px;vector-effect:non-scaling-stroke;stroke-linecap:round}.paa-workbench .paa-map-air-head{fill:currentColor;stroke:none}.paa-workbench .paa-map-recon-plane{fill:var(--paa-node-color);stroke:none;pointer-events:none}.paa-workbench .paa-map-selection{pointer-events:none}.paa-workbench .paa-map-selection path{fill:none;vector-effect:non-scaling-stroke;stroke-linecap:round;stroke-linejoin:round}.paa-workbench .paa-map-selection-shadow{stroke:#112135;stroke-width:5px}.paa-workbench .paa-map-selection-frame{stroke:#fff0ae;stroke-width:2px;filter:drop-shadow(0 0 3px #ffe49888)}.paa-workbench .paa-map-branch-fork,.paa-workbench .paa-map-asw-wave{fill:none;stroke:var(--paa-node-color);stroke-width:1.3px;vector-effect:non-scaling-stroke;stroke-linecap:round;pointer-events:none}
.paa-wb-enemies{display:grid;grid-template-columns:1fr 1fr;gap:10px}.paa-wb-enemies>div{display:flex;align-items:center;gap:7px}.paa-wb-enemies .paa-wb-portrait{width:55px;height:30px}.paa-wb-enemies small{display:block;color:var(--paa-muted);font-size:10px}${require('../components/ship_card_styles').identity}.paa-operation-feedback{font-size:12px;line-height:1.5;color:var(--paa-muted);overflow-wrap:anywhere;min-width:0}.paa-operation-feedback[data-state=error]{color:var(--paa-bad)}.paa-operation-feedback[data-state=success]{color:var(--paa-good)}.paa-operation-feedback details{margin-top:3px}.paa-operation-feedback details>summary{padding:2px 0}.paa-operation-feedback details>button{font-size:11px;min-height:26px;margin-right:8px}
.paa-wb-popup-shade{position:fixed;inset:0;z-index:10000;background:#10182250;display:flex;align-items:center;justify-content:center;padding:24px}.paa-wb-popup{width:470px;max-width:100%;max-height:85vh;background:var(--paa-card);border:1px solid var(--paa-line);box-shadow:0 18px 70px #0005;border-radius:12px;padding:16px;display:flex;flex-direction:column;gap:12px}.paa-wb-popup input{width:100%;box-sizing:border-box}.paa-wb-popup-list{overflow:auto;min-height:80px}
@keyframes paa-ship-picker-shade{from{opacity:0}to{opacity:1}}@keyframes paa-ship-picker-enter{from{opacity:0;transform:translateY(8px) scale(.985)}to{opacity:1;transform:translateY(0) scale(1)}}
@media(prefers-reduced-motion:no-preference){.paa-wb-popup-shade[data-picker=ship]{animation:paa-ship-picker-shade .16s ease-out}.paa-wb-popup[data-picker=ship]{animation:paa-ship-picker-enter .18s ease-out}}
.paa-drag-ghost{box-shadow:0 18px 38px #0006;border:2px solid var(--paa-accent);opacity:.97;transition:none;font-family:inherit}.paa-drag-hint{position:absolute;left:50%;bottom:calc(100% + 9px);transform:translateX(-50%);white-space:nowrap;background:var(--paa-text);color:var(--paa-bg);border-radius:7px;padding:7px 11px;font-size:12px;font-weight:600;box-shadow:0 3px 10px #0003}.paa-drag-ghost button{pointer-events:none}.paa-drag-ghost .paa-wb-replace,.paa-drag-ghost .paa-wb-remove{display:none}
/* Match the plugin pane, not the host window: poi can dock us beside the game. */
.paa-masthead{display:flex;align-items:center;gap:10px;flex-wrap:nowrap;margin-bottom:10px}.paa .paa-masthead .paa-tabs{margin:0;flex:1;min-width:0}
.paa-workspace{position:relative;isolation:isolate;min-width:0}.paa-workspace-content{position:relative}.paa-run-mask{position:absolute;inset:0;z-index:1;border-radius:12px;background:rgba(112,128,150,.18);cursor:wait;pointer-events:auto}.paa-workspace[aria-busy=true] [inert]{user-select:none}
.paa-execution-overlay{position:fixed;z-index:4;visibility:hidden;transform:translateX(-50%);max-height:calc(100vh - 40px);overflow:auto;color:var(--paa-text);text-align:center;text-shadow:0 0 4px var(--paa-card),0 0 8px var(--paa-card);pointer-events:none}
.paa-execution-overlay .paa-operation-feedback{font-size:12px;line-height:1.5;color:var(--paa-text)}.paa-execution-overlay .paa-operation-feedback:is([data-state=error],[data-state=success],[data-state=stopped]){padding-right:28px}.paa-execution-overlay .paa-operation-feedback[data-state=error]{color:var(--paa-bad)}.paa-execution-overlay .paa-operation-feedback[data-state=success]{color:var(--paa-good)}.paa-execution-overlay .paa-operation-feedback pre{white-space:pre-wrap;overflow-wrap:anywhere;max-height:30vh;overflow:auto;font-size:12px}
.paa-execution-overlay[data-state=error],.paa-error-toast{position:fixed;right:16px;bottom:16px;z-index:20;width:420px;max-width:calc(100vw - 32px);max-height:calc(100vh - 32px);overflow:auto;padding:14px 40px 14px 14px;border:1px solid var(--paa-bad);border-radius:10px;background:var(--paa-card);box-shadow:0 8px 24px #0004;color:var(--paa-text);text-align:left;text-shadow:none;pointer-events:auto;transform:none}.paa-error-toast{visibility:visible}.paa-error-toast .paa-operation-feedback{color:var(--paa-bad);user-select:text;white-space:pre-wrap}.paa-error-actions{display:flex;align-items:center;gap:8px;margin-top:8px}.paa .paa-error-actions button{font-size:12px;min-height:28px;padding:3px 9px}.paa .paa-error-toast-close{position:absolute;right:8px;top:8px;min-width:24px;min-height:24px;padding:0;border:0;background:transparent;font-size:20px;line-height:1}
@keyframes paa-error-enter{0%{opacity:0;transform:translateY(24px) scale(.96)}65%{opacity:1;transform:translateY(-3px) scale(1.01);box-shadow:0 8px 30px #0006,0 0 0 4px color-mix(in srgb,var(--paa-bad) 30%,transparent)}100%{opacity:1;transform:none;box-shadow:0 8px 24px #0004}}
@media(prefers-reduced-motion:no-preference){.paa-error-toast,.paa-execution-overlay[data-state=error]{animation:paa-error-enter .52s cubic-bezier(.22,.8,.3,1)}}
.paa .paa-execution-overlay .paa-operation-feedback-close{position:absolute;right:0;top:0;width:24px;min-width:24px;height:24px;min-height:24px;padding:0;border:0;background:transparent;color:var(--paa-muted);font-size:20px;line-height:1;pointer-events:auto}.paa-execution-overlay .paa-diagnostic-disclosure{pointer-events:auto;text-align:left}
/* Keep per-ship execution progress below the run mask while leaving the
   separate stop button above it. The regular idle and calculation layers do
   not acquire a new stacking context. */
.paa-workspace[aria-busy=true] .paa-wb-ships{z-index:0}
.paa-workspace[aria-busy=true] .paa-wb-left{isolation:isolate}
.paa-workspace[aria-busy=true] .paa-wb-command-area{z-index:2}.paa-wb-command-area[data-running=true]::after{content:"";position:absolute;inset:0;z-index:1;background:rgba(112,128,150,.18);cursor:wait}.paa button.paa-wb-apply{width:112px;flex:none}.paa button.paa-wb-apply[data-running=true]{position:relative;z-index:2;background:var(--paa-card);color:var(--paa-bad);border-color:var(--paa-bad)}.paa button.paa-wb-apply[data-running=true]:hover:not(:disabled){background:var(--paa-soft);color:var(--paa-bad)}
.paa-workbench{--paa-wb-columns:minmax(245px,.82fr) minmax(480px,1.55fr);margin:0}.paa-wb-columns{grid-template-columns:var(--paa-wb-columns);gap:14px}
.paa-wb-context-controls,.paa-wb-command-area{min-width:0;border:1px solid var(--paa-line);border-radius:12px;background:var(--paa-card);padding:12px}
.paa-wb-context-controls{display:flex;align-items:center;gap:10px;flex-wrap:wrap}.paa-wb-context-controls>.paa-wb-field{flex:1;flex-direction:column;align-items:stretch;gap:4px}.paa-wb-context-controls>.paa-wb-field:first-child{flex:1.5}.paa-wb-context-controls>.paa-wb-field:last-child{flex:0 0 124px}.paa-wb-context-controls>.paa-wb-field .paa-dropdown{min-width:0;width:100%;max-width:none;text-overflow:ellipsis}
.paa-wb-command-area{display:flex;flex-direction:column;justify-content:center;gap:7px}.paa-wb-command-row{display:flex;align-items:center;justify-content:space-between;gap:16px;flex-wrap:wrap}.paa-wb-edit-controls{display:flex;gap:5px;align-items:center}.paa-wb-apply-controls{border:0;padding:0;gap:8px;margin-left:auto}.paa-wb-command-row button{white-space:nowrap}.paa button.paa-wb-complete{display:inline-flex;align-items:center;justify-content:center;gap:6px;background:linear-gradient(var(--paa-card),var(--paa-bg));color:var(--paa-text);border-color:var(--paa-muted);font-weight:600;box-shadow:inset 0 1px 0 #ffffff18,0 2px 3px #0002;transition:transform .1s,box-shadow .1s,border-color .1s}.paa button.paa-wb-complete:hover:not(:disabled){color:var(--paa-text);border-color:var(--paa-accent);box-shadow:inset 0 1px 0 #ffffff25,0 3px 7px #0003}.paa button.paa-wb-complete:active:not(:disabled){transform:translateY(1px);box-shadow:inset 0 1px 3px #0003}.paa-wb-command-row .paa-wb-field{gap:6px}.paa-wb-command-row .paa-wb-field .paa-dropdown{max-width:132px}
.paa-wb-apply-destination{display:flex;align-items:center;gap:8px;min-width:0}.paa .paa-wb-include-base{display:inline-flex;align-items:center;gap:5px;margin:0;white-space:nowrap;font-size:13px;font-weight:400;line-height:16px;color:var(--paa-text);cursor:pointer}.paa-wb-include-base>span{display:inline-flex;align-items:center;height:16px;line-height:16px}.paa .paa-wb-include-base[data-disabled=true]{opacity:.45;cursor:default}.paa .paa-wb-include-base input[type=checkbox]{appearance:none;-webkit-appearance:none;box-sizing:border-box;position:relative;width:16px;height:16px;min-width:16px;min-height:16px;padding:0;margin:0;border:1px solid var(--paa-muted);border-radius:3px;background:var(--paa-card);cursor:pointer}.paa .paa-wb-include-base input[type=checkbox]:checked{border-color:var(--paa-accent);background-color:var(--paa-soft)}.paa .paa-wb-include-base input:disabled{cursor:default}
.paa .paa-wb-include-base input[type=checkbox]::before,.paa .paa-wb-include-base input[type=checkbox]::after{content:none}
.paa .paa-wb-include-base input[type=checkbox]:checked::before{content:'';display:block;position:absolute;left:4px;top:1px;width:5px;height:9px;border:solid var(--paa-accent);border-width:0 2px 2px 0;background:transparent;transform:rotate(45deg)}
.paa button.paa-wb-apply[data-warning=true]{width:auto;min-width:112px;background:#996322;color:#fff;border-color:#bc8c4e}.paa button.paa-wb-apply[data-warning=true]:hover:not(:disabled){background:#ad752d;color:#fff;border-color:#d4aa73}
@container(max-width:780px){.paa-workbench{--paa-wb-columns:minmax(0,1fr)}.paa-wb-context-controls{padding:10px 12px}.paa-wb-context-controls>.paa-wb-field{flex-direction:row;align-items:center}.paa-wb-context-controls>.paa-wb-field .paa-dropdown{flex:1;width:0}.paa-wb-context-controls>.paa-wb-field:last-child{flex:0 0 42%}.paa-wb-columns{gap:12px}.paa-workbench:not([data-kind=manual]) .paa-wb-right{order:0}.paa-workbench:not([data-kind=manual]) .paa-wb-left{order:1}.paa-wb-left{max-height:none}.paa-workbench .paa-map-scroll svg{max-height:270px}.paa-masthead{gap:8px}}
@container(max-width:500px){.paa-masthead .paa-tabs button{font-size:12px;padding-inline:4px;white-space:nowrap}.paa-wb-command-row{gap:8px}.paa-wb-apply-controls{gap:6px}.paa-wb-command-row button{padding-inline:8px}.paa-wb-command-row .paa-wb-quiet{font-size:11px;padding-inline:3px}.paa-wb-apply-controls .paa-wb-apply{min-width:0}.paa-wb-command-row .paa-wb-field>span{display:none}.paa-wb-command-row .paa-wb-field .paa-dropdown{max-width:116px;padding-inline:5px}.paa-wb-ships{grid-template-columns:minmax(0,1fr)}.paa-wb-ship-head{flex-wrap:nowrap}.paa-wb-portrait{width:70px}.paa-wb-identity{min-width:0}.paa-wb-context-controls>.paa-wb-field>span{font-size:11px}.paa-wb-popup{padding:12px}.paa-wb-popup-shade{padding:12px}}
${require('../components/ship_card_styles').layout}.paa-wb-left .paa-wb-section-head{flex-wrap:wrap}.paa-wb-section-head h3{white-space:nowrap}.paa-wb-left .paa-wb-section-head>.paa-wb-field{flex:1;justify-content:flex-end;min-width:min(250px,100%)}.paa-wb-left .paa-wb-section-head>.paa-wb-field .paa-dropdown{width:100%;max-width:100%;min-width:0}

@keyframes paa-calculation-turn{to{transform:rotate(360deg)}}
/* One work surface: prepare at the left, apply at the right. Route choices
   update the draft directly and do not need another toolbar action. */
.paa-wb-context-controls,.paa-wb-command-area{padding:0;border:0;border-radius:0;background:transparent}
.paa-wb-context-controls{display:grid;grid-template-columns:minmax(100px,1fr) minmax(108px,.65fr) auto;align-items:end;gap:10px}
.paa-wb-context-controls>.paa-wb-field{min-width:0;display:flex;flex-direction:row;align-items:center;gap:6px}.paa-wb-context-controls>.paa-wb-field>span{white-space:nowrap}.paa-wb-context-controls>.paa-wb-field .paa-dropdown{flex:1;width:0}
.paa-wb-context-controls>.paa-wb-complete{white-space:nowrap;min-height:34px}
.paa-wb-command-area{border-left:1px solid var(--paa-line);padding-left:18px;justify-content:flex-end;align-self:end}
.paa-wb-command-row{gap:8px}.paa-wb-command-row .paa-wb-quiet{font-size:12px;padding-inline:5px}
.paa-workbench[data-kind=manual] .paa-wb-context-controls{display:flex;align-items:center;flex-wrap:wrap}
.paa-wb-calculation-region{position:relative;min-width:0}.paa-wb-calculation-content{display:flex;flex-direction:column;gap:12px;min-width:0}.paa-wb-calculation-content[aria-hidden=true]{opacity:.45;pointer-events:none;user-select:none}.paa-wb-calculating{position:absolute;inset:0;z-index:1;display:flex;align-items:center;justify-content:center;padding:12px;background:color-mix(in srgb,var(--paa-card) 55%,transparent);border-radius:8px;cursor:progress}.paa-wb-calculation-label{display:inline-flex;align-items:center;gap:10px;padding:10px 16px;border:1px solid var(--paa-line);border-radius:8px;background:var(--paa-card);box-shadow:0 3px 12px #0002;color:var(--paa-text);font-size:15px;font-weight:600;line-height:22px;white-space:nowrap}.paa-wb-calculation-spinner{width:17px;height:17px;flex:none;border:2px solid var(--paa-line);border-top-color:var(--paa-accent);border-radius:50%;animation:paa-calculation-turn .85s linear infinite}.paa-wb-calculation-region[data-result-region=metrics] .paa-wb-calculation-label{padding:4px 10px;font-size:12px;line-height:20px;gap:7px}.paa-wb-calculation-region[data-result-region=metrics] .paa-wb-calculation-spinner{width:14px;height:14px}.paa button.paa-wb-complete{width:104px;flex:none}.paa button.paa-wb-complete[data-running=true]{background:var(--paa-card);color:var(--paa-bad);border-color:var(--paa-bad)}.paa button.paa-wb-complete[data-running=true]:hover:not(:disabled){background:var(--paa-soft);color:var(--paa-bad)}

@media(prefers-reduced-motion:reduce){.paa-wb-calculation-spinner{animation:none}.paa-wb-fleet-overlay .paa-wb-calculation-fill{transition:none}}
@container(max-width:780px){.paa-wb-context-controls{padding:0;grid-template-columns:minmax(100px,1fr) minmax(108px,.65fr) auto}.paa-wb-context-controls>.paa-wb-field{flex-direction:column;align-items:stretch}.paa-wb-context-controls>.paa-wb-field .paa-dropdown{width:100%;flex:auto}.paa-wb-command-area{border-left:0;padding:10px 0 0;border-top:1px solid var(--paa-line)}.paa-wb-command-row{flex-wrap:nowrap}}
@container(max-width:420px){.paa-wb-context-controls{gap:7px;grid-template-columns:minmax(75px,1fr) minmax(95px,.85fr) auto}.paa-wb-context-controls>.paa-wb-complete{padding-inline:7px;font-size:12px}.paa-wb-complete svg{display:none}}
/* Each column owns its controls and content. */
.paa-wb-columns{margin-top:0;align-items:start}.paa-wb-left{align-self:start}.paa-wb-left>.paa-wb-context-controls{display:flex;align-items:center;border-bottom:1px solid var(--paa-line);padding-bottom:12px;flex-wrap:wrap}.paa-wb-left>.paa-wb-context-controls>.paa-wb-field{flex:1;min-width:120px}.paa-wb-right>.paa-wb-command-area{border:0;align-self:stretch;padding:4px 0 10px;position:relative;background:var(--paa-card);z-index:3}.paa-wb-command-row{flex-wrap:wrap}.paa-wb-threat{margin-top:0}.paa-wb-threat>small{display:block;margin-top:7px}
.paa-wb-progress{display:flex;align-items:center;gap:6px;height:20px;min-height:20px;font-size:11px;line-height:20px;color:var(--paa-muted)}.paa-wb-progress>span{white-space:nowrap;flex-shrink:0}.paa-wb-progress>span:last-child{margin-left:auto}.paa-wb-progress progress{flex:1;min-width:24px;width:0;height:5px;border:0;border-radius:5px;overflow:hidden;background:var(--paa-bg);appearance:none}.paa-wb-progress progress::-webkit-progress-bar{background:var(--paa-bg)}.paa-wb-progress progress::-webkit-progress-value{background:#dc797e;border-radius:5px}
.paa-wb-metrics,.paa-fleet-metrics{--paa-metric-heading-size:14px;--paa-metric-value-size:17px;--paa-metric-hint-size:10px;--paa-metric-heading-height:22px;--paa-metric-hint-height:18px;--paa-metric-row:56px;display:grid;grid-auto-rows:var(--paa-metric-row);gap:8px;flex:none}
.paa-wb-metric{display:grid;grid-template-columns:minmax(0,1fr) auto;align-items:center;align-content:center;gap:2px 8px;padding:4px 10px;min-width:0;border-radius:8px;font-size:11px;background:#359bdd14;color:#2d91c2}.paa-wb-metric>strong{grid-row:1;grid-column:2;line-height:22px;text-align:right;font-size:var(--paa-metric-value-size);font-weight:600;font-variant-numeric:tabular-nums}.paa-wb-metric>span:nth-of-type(2){grid-row:2;grid-column:2;text-align:right}.paa-wb-metric>small{grid-row:2;grid-column:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:var(--paa-muted);font-size:var(--paa-metric-hint-size);line-height:var(--paa-metric-hint-height)}.paa-wb-metric>span{white-space:nowrap}.paa-wb-metric>span:first-child{font-size:var(--paa-metric-heading-size);line-height:var(--paa-metric-heading-height);font-weight:600;overflow:hidden;text-overflow:ellipsis}.paa-wb-metric>span:nth-of-type(2){font-size:10px;line-height:18px}.paa-wb-metric.los{background:#379d7514;color:#36956c}.bp5-dark .paa-wb-metric.air,.bp6-dark .paa-wb-metric.air{color:#8dc9ed}.bp5-dark .paa-wb-metric.los,.bp6-dark .paa-wb-metric.los{color:#8cd5ae}.paa-wb-metric.insufficient>span:nth-of-type(2){color:#ce934c}
@container(max-width:780px){.paa-workbench .paa-wb-columns>.paa-wb-left{order:0}.paa-workbench .paa-wb-columns>.paa-wb-right{order:1}.paa-wb-left .paa-wb-context-controls>.paa-wb-field{flex-direction:row}.paa-wb-right>.paa-wb-command-area{padding-top:0}.paa-wb-command-row{flex-wrap:wrap}}
@container(max-width:420px){.paa-wb-left .paa-wb-section-head .paa-wb-field{min-width:0;flex:1}.paa-wb-left .paa-wb-section-head .paa-dropdown{max-width:100%;min-width:0}}
@media(prefers-reduced-motion:reduce){.paa-wb-ship,.paa button.paa-wb-complete,.paa-wb-ships{transition:none!important}.paa button.paa-wb-complete:active:not(:disabled){transform:none}}
.paa-wb-route-status>.paa-wb-arrival{display:flex;flex-direction:column;gap:4px;padding:11px 12px;border:1px solid var(--paa-line);border-radius:8px;background:var(--paa-soft);min-height:0}.paa-wb-arrival>span{font-size:11px;color:var(--paa-muted)}.paa-wb-arrival>strong{font-size:21px;line-height:1.3;font-variant-numeric:tabular-nums}.paa-wb-arrival[data-tone=good]>strong{color:var(--paa-good)}.paa-wb-arrival[data-tone=warning]>strong{color:#ce934c}.paa-wb-arrival[data-tone=bad]>strong{color:var(--paa-bad)}.paa-wb-route-warnings[data-tone=bad]{border-left-color:var(--paa-bad)}.paa-wb-arrival>small{font-size:11px;color:var(--paa-muted);line-height:1.5}.paa-wb-route-warnings{max-height:min(240px,30vh);overflow-y:auto;overscroll-behavior-y:contain;scrollbar-width:thin;padding-right:5px;font-size:12px;line-height:1.6;border-left:2px solid #ce934c;padding-left:10px}.paa-wb-route-warnings>p{margin:0}.paa-wb-route-warnings>p+p{margin-top:5px}.paa-wb-route-requirements{font-size:12px;border-top:1px solid var(--paa-line);padding-top:8px}.paa-wb-route-requirements>div{margin-top:6px}.paa-wb-route-requirements>div>strong{font-size:12px}.paa-wb-route-rules-scroll{max-height:min(360px,45vh);overflow-y:auto;overscroll-behavior-y:contain;scrollbar-width:thin;scrollbar-gutter:stable;padding-right:5px}.paa-wb-route-rules-scroll:focus-visible{outline:2px solid var(--paa-accent);outline-offset:2px}.paa-wb-route-rules-scroll>div{margin-top:10px}.paa-wb-route-rules-scroll>div+div{margin-top:12px;padding-top:10px;border-top:1px solid var(--paa-line)}.paa-wb-route-rules-scroll>div>strong{display:block;margin-bottom:5px;font-size:12px;line-height:1.5}.paa-wb-player-choice{display:flex;flex-wrap:wrap;gap:3px 10px;margin-top:5px;padding:5px 8px;border-left:2px solid var(--paa-accent);background:var(--paa-soft);line-height:1.55}.paa-wb-player-choice>span{color:var(--paa-accent)}.paa-wb-route-requirements small{display:block;margin-top:5px;line-height:1.5}.paa-wb-route-requirements strong{color:var(--paa-text)}

/* Map and route controls share a label column, typography and hit area. */
.paa-area-label,.paa-wb-left .paa-wb-route-picker h3{flex:0 0 max-content;min-width:3.5em;width:auto;font-size:14px;font-weight:400;line-height:22px;color:var(--paa-muted)}
.paa-wb-left .paa-wb-route-picker{gap:10px;flex-wrap:nowrap}.paa-wb-left .paa-wb-route-picker>.paa-wb-field{position:relative;flex:1;min-width:0}
.paa .paa-area-trigger,.paa .paa-wb-route-picker .paa-dropdown{height:40px;min-height:40px;font-size:14px;font-weight:400;line-height:22px;padding:7px 30px 7px 12px;border-radius:6px;text-overflow:ellipsis;background:var(--paa-card);color:var(--paa-text)}
.paa-area-trigger strong{font:inherit;font-size:14px;font-weight:700;font-variant-numeric:tabular-nums;flex:none}.paa .paa-wb-route-picker .paa-dropdown{appearance:none;width:100%;max-width:none;min-width:0}
.paa-area-chevron,.paa-wb-route-picker .paa-wb-field::after{position:absolute;right:13px;top:calc(50% - 4px);width:6px;height:6px;border:solid var(--paa-muted);border-width:0 1.5px 1.5px 0;transform:rotate(45deg);pointer-events:none}
.paa-wb-route-picker .paa-wb-field::after{content:''}.paa-area-trigger[aria-expanded=true] .paa-area-chevron{transform:translateY(3px) rotate(225deg)}
.paa-wb-route-picker .paa-route-trigger[aria-expanded=true] .paa-area-chevron{transform:translateY(2px) rotate(225deg)}
.paa-workbench[data-kind=normal] .paa-wb-left>.paa-wb-context-controls{border-bottom:0;padding-bottom:0;margin-bottom:4px}
/* Match the metric baseline without adding a flex item or another panel gap. */
.paa-workbench[data-kind=normal] .paa-wb-route-picker{position:relative;padding-bottom:16px}.paa-workbench[data-kind=normal] .paa-wb-route-picker::after{content:'';position:absolute;inset:auto 0 0;height:1px;background:var(--paa-line);pointer-events:none}
.paa-wb-left>.paa-route-preview{margin-inline:-8px}.paa-wb-left>.paa-route-preview .paa-map-legend{padding-inline:8px}.paa-workbench .paa-wb-left .paa-map-real-scroll{max-height:none}.paa-workbench .paa-wb-left .paa-map-scroll>svg{max-height:335px}
.paa-workbench[data-kind=normal] .paa-wb-left>.paa-route-preview{margin-top:-6px}.paa-workbench[data-kind=normal] .paa-wb-left>.paa-route-preview .paa-map-legend{border-top:0;padding:2px 16px 0}
.paa-workbench[data-kind=normal] .paa-wb-progress-list{position:relative;padding-inline:8px;margin-top:-9px;margin-bottom:6px;display:flex;flex-direction:column;gap:3px}.paa-workbench[data-kind=normal] .paa-wb-progress-list::after{content:'';position:absolute;inset:auto 0 -6px;height:1px;background:var(--paa-line);pointer-events:none}
.paa-workbench[data-kind=normal] .paa-wb-progress>span:first-child{font-size:11px;font-weight:400}
.paa-wb-map-divider{height:1px;flex:none;background:var(--paa-line)}
.paa-wb-progress-heading{display:inline-flex;align-items:center;gap:7px;min-width:44px}.paa-wb-progress-heading>:is(.paa-map-boss-icon,.paa-saury-icon){width:18px;height:18px;flex:none}.paa-wb-progress-unknown{flex:1!important;min-width:24px;height:5px;border-radius:5px;background:repeating-linear-gradient(135deg,var(--paa-line) 0 3px,var(--paa-bg) 3px 6px)}.paa-wb-progress-value{min-width:76px;text-align:left;font-variant-numeric:tabular-nums}.paa-wb-progress[data-state=pending] progress::-webkit-progress-value{background:#dc797e66}.paa-wb-progress[data-state=complete]{color:var(--paa-muted)}
.paa-wb-progress-list[data-has-current=true] .paa-wb-progress[data-state]:not([aria-current=step]){opacity:.65}.paa-workbench[data-kind=normal] .paa-wb-progress:is([aria-current=step],.paa-saury-field)>.paa-wb-progress-heading{color:var(--paa-text);font-weight:600}.paa-wb-progress[aria-current=step] .paa-map-boss-icon{filter:brightness(1.12)}.paa-wb-progress[aria-current=step] progress{height:6px}.paa-wb-progress[aria-current=step] progress::-webkit-progress-value{background:#e9858f}
.paa-wb-progress[data-unit=transport] progress::-webkit-progress-value{background:var(--paa-good)}
@container(max-width:780px){.paa-workbench .paa-wb-left .paa-map-scroll>svg{max-height:290px}}
/* Shared left-panel type hierarchy: section 13px, body 12px, annotation 11px. */
.paa-wb-left{font-size:12px}.paa-wb-left :is(h3,h4,summary),.paa-wb-left .paa-wb-arrival>span,.paa-wb-left .paa-wb-progress>span:first-child{font-size:13px;font-weight:600;line-height:20px}.paa-wb-left :is(small,.paa-muted),.paa-wb-left .paa-wb-rule-heading>span,.paa-wb-left .paa-wb-route-rules-scroll>a{font-size:11px}.paa-wb-left .paa-wb-route-picker h3{font-size:14px;font-weight:400}.paa-wb-left .paa-wb-enemies{font-size:12px}
.paa-wb-route-status>.paa-recon-summary{display:flex;flex-wrap:wrap;gap:3px 12px;align-items:baseline;font-size:12px;line-height:1.5;color:var(--paa-muted)}
.paa-recon-summary span{white-space:nowrap}.paa-recon-summary b,.paa-recon-details td{font-variant-numeric:tabular-nums}
.paa-recon-summary [data-result=success] b,.paa-recon-summary [data-result=great] b,.paa-recon-summary [data-result=mixed] b{color:var(--paa-good)}
.paa-recon-summary [data-result=failure] b,.paa-recon-summary [data-result=noPlanes] b{color:var(--paa-bad)}
.paa-wb-route-rules-scroll .paa-wb-route-group-title{margin:0 0 5px;color:var(--paa-text);font-size:12px;font-weight:600;line-height:1.5}
.paa-wb-route-rules-scroll>.paa-recon-details+.paa-wb-route-group-title{margin-top:12px;padding-top:10px;border-top:1px solid var(--paa-line)}
.paa-recon-details table{width:100%;border-collapse:collapse;line-height:1.55}.paa-recon-details th,.paa-recon-details td{padding:3px 4px;text-align:center;border-bottom:1px solid var(--paa-line);color:var(--paa-muted);font-weight:400}
.paa-recon-details th:first-child{text-align:left}.paa-recon-details [data-current=true]{color:var(--paa-text);background:var(--paa-soft);font-weight:600}.paa-recon-details [aria-current] span{color:var(--paa-accent)}
.paa-wb-route-status{padding:11px 12px;border:1px solid var(--paa-line);border-radius:8px;background:var(--paa-soft);gap:10px}.paa-wb-route-status>div{display:block}.paa-wb-route-status>.paa-wb-arrival{display:flex;padding:0;border:0;border-radius:0;background:transparent}.paa-wb-route-status>.paa-wb-route-requirements{margin:0;padding-top:10px}.paa-wb-route-status>.paa-wb-route-requirements>summary{color:var(--paa-text)}
@container(min-width:781px){
  .paa-workbench[data-kind=normal] .paa-wb-right>.paa-wb-command-area{padding:0}
  .paa-workbench[data-kind=normal] .paa-wb-command-row button{height:36px;min-height:36px}
}
${require('../components/ship_card_styles').actions}.paa-wb-execution-card{position:absolute;inset:-8px 0 0;z-index:2;display:flex;align-items:center;justify-content:center;border-radius:inherit;background:color-mix(in srgb,var(--paa-card) 76%,transparent);pointer-events:none;overflow:hidden}
.paa-wb-execution-card::after{content:'';position:absolute;bottom:0;left:0;height:3px;width:100%;background:var(--paa-accent);transform-origin:left;transform:scaleX(var(--paa-execution-progress));transition:transform .2s ease}
.paa-wb-execution-label{display:flex;align-items:center;gap:8px;max-width:calc(100% - 24px);padding:9px 13px;border:1px solid var(--paa-line);border-radius:8px;background:var(--paa-card);color:var(--paa-muted);font-size:13px;font-weight:600;line-height:1.5;text-align:center}
.paa-wb-execution-card[data-state=active]{background:color-mix(in srgb,var(--paa-card) 66%,transparent);box-shadow:inset 0 0 0 1px var(--paa-accent)}
.paa-wb-execution-card[data-state=active] .paa-wb-execution-label{color:var(--paa-accent)}
.paa-wb-execution-card[data-state=done]{background:color-mix(in srgb,var(--paa-card) 38%,transparent)}
.paa-wb-execution-card[data-state=done]::after{background:var(--paa-good)}
.paa-wb-execution-card[data-state=done] .paa-wb-execution-label{color:var(--paa-good)}
@media(prefers-reduced-motion:reduce){.paa-wb-execution-card::after{transition:none}}

/* Expedition follows the normal-map control and metric rhythm. */
.paa-workbench[data-kind=expedition] .paa-wb-left>.paa-wb-context-controls{display:flex;flex-direction:column;align-items:stretch;gap:16px;padding-bottom:16px;margin-bottom:0}
.paa-workbench[data-kind=expedition] .paa-wb-context-controls>.paa-wb-field{position:relative;display:flex;flex-direction:row;align-items:center;gap:7px;min-width:0;flex:auto}
.paa-workbench[data-kind=expedition] .paa-wb-context-controls>.paa-wb-field>span{flex:0 0 24px;width:24px;color:var(--paa-muted);font-size:12px;line-height:20px}
.paa-workbench[data-kind=expedition] .paa-wb-context-controls>.paa-wb-field .paa-dropdown{flex:1;min-width:0;width:0;height:36px;min-height:36px;padding:7px 30px 7px 10px;font-size:13px;line-height:20px;appearance:none}
.paa-workbench[data-kind=expedition] .paa-wb-context-controls>.paa-wb-field::after{content:'';position:absolute;right:13px;top:calc(50% - 4px);width:6px;height:6px;border:solid var(--paa-muted);border-width:0 1.5px 1.5px 0;transform:rotate(45deg);pointer-events:none}
.paa-workbench[data-kind=expedition] .paa-wb-right>.paa-wb-command-area{padding:0}
.paa-workbench[data-kind=expedition] .paa-wb-command-row button{height:36px;min-height:36px}
.paa-workbench[data-kind=expedition] .paa-wb-left :is(h3,h4){font-size:13px;font-weight:600;line-height:20px;margin:0;color:var(--paa-text)}
.paa-exp-time,.paa-exp-outcome{padding:0 0 12px;border-bottom:1px solid var(--paa-line)}
.paa-exp-outcome-head,.paa-exp-outcome-value,.paa-exp-section-head{display:flex;align-items:center;justify-content:space-between;gap:8px;min-width:0}
.paa-exp-outcome-head{flex-wrap:wrap;font-size:12px;color:var(--paa-muted);row-gap:4px}.paa-exp-time .paa-exp-section-head{margin-bottom:0}.paa-exp-time .paa-exp-duration{display:inline-flex;align-items:center;gap:5px;white-space:nowrap;font-size:16px;line-height:24px;font-weight:600;color:var(--paa-text);font-variant-numeric:tabular-nums}
.paa-exp-ready{white-space:nowrap}.paa-exp-ready[data-ready=true]{color:var(--paa-good)}.paa-exp-ready[data-ready=false]{color:#ce934c}
.paa-exp-outcome-value{align-items:baseline;gap:6px;white-space:nowrap}.paa-exp-outcome-value>strong{font-size:22px;line-height:28px;color:var(--paa-accent);font-variant-numeric:tabular-nums;font-weight:600}
.paa-exp-outcome[data-rate=full] .paa-exp-outcome-value>strong{color:var(--paa-good)}.paa-exp-outcome:is([data-rate=unknown],[data-rate=zero]) .paa-exp-outcome-value>strong{color:var(--paa-muted)}
.paa-exp-section-head{min-height:24px;margin-bottom:8px}.paa-exp-section-head>span{font-size:11px;color:var(--paa-muted)}.paa-exp-section-head>span[data-ready=true]{color:var(--paa-good)}.paa-exp-section-head>span[data-ready=false]{color:#ce934c}
.paa-exp-income-table{font-size:14px;font-variant-numeric:tabular-nums}.paa-exp-income-row{display:grid;grid-template-columns:minmax(0,1fr) minmax(85px,1fr);align-items:center;gap:8px;min-height:32px;padding:5px 0;border-bottom:1px solid var(--paa-line)}
.paa-exp-income-title{display:flex;align-items:center;gap:8px}.paa-exp-income-title>span{font-size:11px;color:var(--paa-muted)}.paa-exp-income-unit{display:flex;gap:2px;padding:2px;border:1px solid var(--paa-line);border-radius:7px}.paa .paa-exp-income-unit button{min-height:24px;padding:2px 7px;border:0;border-radius:4px;background:transparent;box-shadow:none;font-size:11px;line-height:20px;color:var(--paa-muted)}.paa .paa-exp-income-unit button[aria-pressed=true]{background:var(--paa-soft);color:var(--paa-accent)}.paa .paa-exp-income-unit button:hover{background:var(--paa-soft)}
.paa-exp-income-table[data-columns="3"] .paa-exp-income-row{grid-template-columns:minmax(0,1fr) repeat(2,minmax(85px,1fr))}.paa-exp-income-row>:not(:first-child){text-align:right}.paa-exp-income-heading{font-size:12px;color:var(--paa-muted);min-height:26px;padding-top:0}.paa-exp-income-row>strong{font-size:20px;line-height:26px;color:var(--paa-good);font-weight:600}.paa-exp-income-row>strong[data-negative=true]{color:var(--paa-bad)}
.paa-exp-resource{display:inline-flex;align-items:center;gap:7px}
.paa-exp-unlock{padding-bottom:10px;border-bottom:1px solid var(--paa-line)}.paa-exp-unlock .paa-exp-section-head{margin-bottom:4px;flex-wrap:wrap}.paa-exp-unlock-list{display:flex;flex-wrap:wrap;gap:3px 12px;font-size:12px;line-height:19px;overflow-wrap:anywhere}.paa-exp-unlock-list>[data-completed=true]{color:var(--paa-good)}.paa-exp-unlock-caption{flex-basis:100%;font-size:11px;color:var(--paa-muted)}
.paa-exp-income-table[data-has-items=true][data-columns="3"] .paa-exp-income-row{grid-template-columns:minmax(0,1fr) repeat(2,minmax(85px,1fr));column-gap:4px}.paa-exp-income-table[data-has-items=true] .paa-exp-resource{gap:6px}.paa-exp-income-row>[role=rowheader]{display:flex;align-items:center;min-width:0}.paa-exp-item-condition{display:flex;align-items:baseline;justify-content:flex-end;gap:4px;font-size:20px;line-height:26px;color:var(--paa-muted);font-variant-numeric:tabular-nums;white-space:nowrap}.paa-exp-item-condition>strong{font-size:inherit;font-weight:500;line-height:inherit;color:inherit}.paa-exp-item-condition[data-guaranteed=true]{color:#aa792a}.paa-exp-income-table[data-great-available=false] .paa-exp-resource-great{color:var(--paa-muted)}.paa-exp-item-note{font-size:11px;line-height:18px;color:var(--paa-muted);margin:6px 0 0}.paa-exp-condition-detail{flex-basis:100%;font-size:11px;color:var(--paa-muted);padding-left:17px}.paa-exp-condition:has(.paa-exp-condition-detail){flex-wrap:wrap;gap:0 12px}
:is(.bp6-dark,.bp5-dark,.bp4-dark,.bp3-dark,[data-theme="dark"]) .paa-exp-item-condition[data-guaranteed=true]{color:#e6c177}
.paa-exp-income-empty{display:block;padding-top:8px}
.paa-exp-requirements{margin-top:8px!important}.paa-workbench .paa-exp-requirements>summary{padding:0;font-size:11px;line-height:18px;font-weight:400;color:var(--paa-muted);cursor:pointer}.paa-exp-requirements[open]>summary{margin-bottom:8px}.paa-exp-condition-caption{text-align:right;color:var(--paa-muted);font-size:10px;line-height:18px}
.paa-exp-conditions{max-height:none;overflow:visible}.paa-exp-condition{display:flex;align-items:baseline;justify-content:space-between;gap:12px;min-height:32px;padding:6px 6px 6px 0;border-bottom:1px solid var(--paa-line);font-size:12px;line-height:20px}.paa-exp-condition-label{display:inline-flex;align-items:baseline;gap:7px;flex:none;color:var(--paa-muted)}.paa-exp-condition-label>span{width:10px;color:var(--paa-muted);font-weight:600}.paa-exp-condition>strong{font-size:12px;font-weight:500;text-align:right;overflow-wrap:anywhere;font-variant-numeric:tabular-nums}.paa-exp-condition[data-satisfied=true] .paa-exp-condition-label>span{color:var(--paa-good)}.paa-exp-condition[data-satisfied=false]{background:#ce934c10}.paa-exp-condition[data-satisfied=false] :is(strong,.paa-exp-condition-label>span){color:#ce934c}.paa-exp-condition[data-type=fleetCompo]{flex-wrap:wrap;gap:4px}.paa-exp-condition[data-type=fleetCompo]>strong{flex-basis:100%;text-align:left;padding-left:17px}
.paa-wb-mechanism[data-category=morale]{--mechanism-color:var(--paa-good)}
.paa-wb-mechanism[data-category=morale-red]{--mechanism-color:#c74f52}.paa-wb-mechanism[data-category=morale-tired]{--mechanism-color:#a66b1e}
:is(.bp6-dark,.bp5-dark,.bp4-dark,.bp3-dark,[data-theme="dark"]) .paa-wb-mechanism[data-category=morale-red]{--mechanism-color:#f08285}
:is(.bp6-dark,.bp5-dark,.bp4-dark,.bp3-dark,[data-theme="dark"]) .paa-wb-mechanism[data-category=morale-tired]{--mechanism-color:#e6b36b}
:is(.paa-wb-mechanism[data-category=income],.paa-wb-metric[data-tone=income]){--paa-income-color:#906817}
:is(.bp6-dark,.bp5-dark,.bp4-dark,.bp3-dark,[data-theme="dark"]) :is(.paa-wb-mechanism[data-category=income],.paa-wb-metric[data-tone=income]){--paa-income-color:#e2bd68}
.paa-wb-mechanism[data-category=income]{--mechanism-color:var(--paa-income-color)}
@container(max-width:780px){
 .paa-workbench[data-kind=expedition] .paa-wb-columns{display:flex;flex-direction:column;align-items:stretch}
 .paa-workbench[data-kind=expedition] :is(.paa-wb-left,.paa-wb-right){display:contents}
 .paa-workbench[data-kind=expedition] .paa-wb-left>.paa-wb-context-controls{order:0;border:1px solid var(--paa-line);border-radius:12px;background:var(--paa-card);padding:12px}
 .paa-workbench[data-kind=expedition] .paa-wb-right>.paa-wb-command-area{order:1;padding:10px 12px;border:1px solid var(--paa-line);border-radius:12px}
 .paa-workbench[data-kind=expedition] .paa-wb-right>.paa-operation-feedback{order:1}
 .paa-workbench[data-kind=expedition] [data-result-region=expedition-metrics]{order:3}
 .paa-workbench[data-kind=expedition] [data-result-region=expedition]{order:2;border:1px solid var(--paa-line);border-radius:12px;background:var(--paa-card);padding:12px}
 .paa-workbench[data-kind=expedition] .paa-wb-fleet-results{order:3}
 .paa-workbench[data-kind=expedition] .paa-wb-ships{order:4}
 .paa-workbench[data-kind=expedition] .paa-wb-command-row,.paa-workbench[data-kind=expedition] .paa-wb-apply-controls{gap:8px}
}

${require('../components/ship_card_styles').subgrid}
.paa .paa-exp-unlock-link{appearance:none;border:0;border-radius:3px;background:transparent;padding:0;min-height:0;max-width:100%;white-space:normal;color:inherit;font:inherit;line-height:inherit;text-align:left;cursor:pointer;text-decoration:underline;text-decoration-color:var(--paa-line);text-underline-offset:3px}.paa .paa-exp-unlock-link:hover:not(:disabled){background:transparent;color:var(--paa-accent);text-decoration-color:currentColor}.paa .paa-exp-unlock-link[data-completed=true]{color:var(--paa-good)}.paa .paa-exp-unlock-link:focus-visible{outline:2px solid var(--paa-accent);outline-offset:2px}.paa .paa-exp-unlock-link:disabled{cursor:default;opacity:.6}

/* Shared source cards for the current fleet and game presets. */
.paa-workbench[data-kind=manual] :is(.paa-wb-left,.paa-wb-right){gap:12px}
.paa-workbench[data-kind=manual] .paa-wb-left>.paa-wb-context-controls{min-height:47px;box-sizing:border-box;justify-content:space-between;gap:8px;border:0;padding:4px 0 10px;flex-wrap:nowrap}
.paa-workbench[data-kind=manual] .paa-wb-command-row{flex-wrap:nowrap;gap:10px;min-width:0}
.paa-workbench[data-kind=manual] .paa-wb-edit-controls{flex:1;min-width:0}.paa-workbench[data-kind=manual] .paa-wb-apply-controls{gap:8px;flex:none}.paa-workbench[data-kind=manual] .paa-wb-apply-controls>.paa-wb-field .paa-dropdown{min-width:90px}
.paa-scheme-library{display:flex;flex-direction:column;gap:12px;min-width:0}.paa-scheme-library[hidden]{display:none!important}
.paa-scheme-library>.paa-source-list{display:flex;flex-direction:column;gap:8px;height:340px;min-height:270px;max-height:400px;overflow:auto;overscroll-behavior:contain;scrollbar-width:thin;padding:0 3px 0 0}
.paa-scheme-library .paa-source-list>button{display:flex;flex-direction:column;align-items:stretch;gap:7px;width:100%;min-height:75px;padding:10px;border:1px solid var(--paa-line);border-radius:8px;background:var(--paa-bg);box-shadow:none;text-align:left;flex:none}
.paa-scheme-library .paa-source-list>button:hover:not(:disabled){border-color:var(--paa-accent);background:var(--paa-soft)}.paa-scheme-library .paa-source-list>button[data-selected=true]{border-color:var(--paa-accent);box-shadow:inset 3px 0 0 var(--paa-accent);background:var(--paa-soft)}
.paa-scheme-library .paa-source-title{display:flex;align-items:center;justify-content:space-between;gap:8px;min-width:0}.paa-scheme-library .paa-source-title strong{font-size:12px;font-weight:600;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.paa-scheme-library .paa-source-title small{font-size:10px;white-space:nowrap;color:var(--paa-muted)}
.paa-scheme-library .paa-source-ships{display:flex;gap:5px;min-width:0;max-width:100%;width:100%}.paa-scheme-library .paa-source-portrait{flex:0 1 44px;width:44px;height:25px;min-width:22px;border-radius:4px}.paa-scheme-library .paa-source-portrait>span{font-size:10px}.paa-source-portrait img{pointer-events:none}
.paa-workbench[data-kind=manual] .paa-wb-ships[data-stale=true]{opacity:.5;transition:opacity .12s}.paa-workbench .paa-wb-gear[data-unresolved=true]{color:#ce934c;border-radius:4px;background:#ce934c0a}
@container(max-width:980px) and (min-width:781px){.paa-workbench[data-kind=manual] .paa-wb-command-row{flex-wrap:wrap}.paa-workbench[data-kind=manual] .paa-wb-edit-controls{flex-basis:100%}.paa-workbench[data-kind=manual] .paa-wb-apply-controls{margin-left:auto}}
@container(max-width:780px){
 .paa-workbench[data-kind=manual] .paa-wb-columns{display:flex;flex-direction:column;align-items:stretch;gap:10px}
 .paa-workbench[data-kind=manual] :is(.paa-wb-left,.paa-wb-right){display:contents}
 .paa-workbench[data-kind=manual] .paa-wb-left>.paa-wb-context-controls{order:0;border:1px solid var(--paa-line);background:var(--paa-card);border-radius:10px;min-height:0;padding:10px 12px}
 .paa-workbench[data-kind=manual] .paa-wb-right>.paa-wb-command-area{order:1;border:1px solid var(--paa-line);background:var(--paa-card);border-radius:10px;padding:10px 12px;top:0}
 .paa-workbench[data-kind=manual] [data-result-region=metrics]{order:2}
 .paa-workbench[data-kind=manual] :is(.paa-scheme-library,.paa-scheme-editor){order:3;border:1px solid var(--paa-line);border-radius:10px;background:var(--paa-card);padding:12px}
 .paa-workbench[data-kind=manual]:not([data-library-open=true]) .paa-scheme-library{display:none}
 .paa-workbench[data-kind=manual] .paa-wb-ships{order:4}.paa-workbench[data-kind=manual] .paa-operation-feedback{order:2}
 .paa-workbench[data-kind=manual] .paa-scheme-library>.paa-source-list{min-height:160px;max-height:280px}
}
@container(max-width:480px){.paa-workbench[data-kind=manual] .paa-wb-command-row{flex-wrap:wrap;gap:8px}.paa-workbench[data-kind=manual] .paa-wb-edit-controls{flex-basis:100%}.paa-workbench[data-kind=manual] .paa-wb-apply-controls{display:grid;grid-template-columns:auto minmax(65px,1fr) minmax(85px,auto);width:100%;gap:6px;padding-left:0;border-left:0}.paa-workbench[data-kind=manual] .paa-wb-apply-controls>.paa-wb-field{margin:0;min-width:0}.paa-workbench[data-kind=manual] .paa-wb-apply-controls>.paa-wb-field .paa-dropdown{min-width:0;width:100%;font-size:11px;padding-inline:7px}.paa-workbench[data-kind=manual] .paa-wb-apply-controls>.paa-wb-field>span{display:none}.paa-workbench[data-kind=manual] .paa-wb-apply{padding-inline:10px;min-width:0;width:auto;font-size:12px}.paa-workbench[data-kind=manual] .paa-wb-ships{grid-template-columns:minmax(0,1fr)}}
/* Configuration reads stay anchored below their trigger at every host width. */
/* Current-fleet source cards. */.paa-workbench[data-kind=manual] .paa-current-fleets{display:flex!important;gap:0}
.paa-current-fleets>.paa-source-list{height:auto;min-height:0;max-height:none;overflow:visible;padding:0;gap:8px}
.paa-current-fleets .paa-source-list>button{min-height:75px}.paa-current-fleets .paa-source-list>button:disabled{opacity:.5}
@container(max-width:780px){
 .paa-workbench[data-kind=manual] .paa-current-fleets{order:1;padding:10px 12px}
 .paa-workbench[data-kind=manual] .paa-current-fleets>.paa-source-list{height:auto;display:grid;grid-template-columns:repeat(2,minmax(0,1fr));min-height:0;max-height:none}
 .paa-current-fleets .paa-source-title{flex-wrap:wrap;gap:2px}.paa-current-fleets .paa-source-list>button{padding:8px;min-height:72px;gap:5px}
 .paa-current-fleets .paa-source-title small{font-size:10px}
}
.paa-current-fleets .paa-source-ships{flex-wrap:nowrap;overflow:hidden}
@container(max-width:480px){.paa-current-fleets .paa-source-portrait{min-width:0;flex:1 1 0;max-width:44px;height:25px}.paa-current-fleets .paa-source-portrait:nth-child(n+4){display:none}}
.paa-wb-metrics[data-columns="3"]{grid-template-columns:repeat(3,minmax(0,1fr))}
.paa-wb-metric.speed{color:var(--paa-speed-color);background:color-mix(in srgb,var(--paa-speed-color) 8%,transparent);align-content:center}.paa-wb-metric.speed>strong{font-size:14px}.paa-wb-metric.income{color:#906817;background:#b18b3414}
:is(.bp6-dark,.bp5-dark,.bp4-dark,.bp3-dark,[data-theme=dark]) .paa-wb-metric.income{color:#e2bd68}
@container(max-width:600px){
  .paa-wb-metrics[data-columns="3"]{grid-template-columns:repeat(2,minmax(0,1fr))}
  .paa-wb-metrics[data-columns="3"]>.paa-wb-metric:is(.speed,.income){grid-column:1/-1}
}
/* Expedition peer headings share the same left edge; disclosure arrows sit
   on the right so neither native markers nor state text indent the title. */
.paa-workbench[data-kind=expedition] .paa-wb-left :is(.paa-exp-requirements,.paa-exp-unlock-details)>summary{display:flex;align-items:center;gap:8px;list-style:none}
.paa-workbench[data-kind=expedition] .paa-wb-left :is(.paa-exp-requirements,.paa-exp-unlock-details)>summary::-webkit-details-marker{display:none}
.paa-workbench[data-kind=expedition] .paa-wb-left :is(.paa-exp-requirements,.paa-exp-unlock-details)>summary::after{content:'';flex:none;width:6px;height:6px;margin-left:auto;margin-right:2px;border:solid var(--paa-muted);border-width:0 1.5px 1.5px 0;transform:rotate(45deg)}
.paa-workbench[data-kind=expedition] .paa-wb-left :is(.paa-exp-requirements,.paa-exp-unlock-details)[open]>summary::after{transform:rotate(225deg)}
/* Shared metric hierarchy: prominent reading, compact context, stable card height. */
.paa-exp-metrics>.paa-wb-metric.income>strong{color:var(--paa-text)}
/* Route metrics: conclusion and current value first; gate information below. */
.paa-wb-metric.speed{display:flex;align-items:center;justify-content:flex-start;gap:5px}.paa-wb-metric.speed>svg{width:13px;height:13px;flex:none;align-self:auto;margin:0}.paa-wb-metric.speed>strong{font-size:var(--paa-metric-heading-size);font-weight:600;line-height:var(--paa-metric-heading-height);margin:0;text-align:left;white-space:nowrap}
.paa-wb-metric.speed[data-has-requirement=true]{display:grid;grid-template-columns:13px minmax(0,1fr);grid-template-rows:var(--paa-metric-heading-height) var(--paa-metric-hint-height);gap:2px 5px;align-items:center}.paa-wb-metric.speed[data-has-requirement=true]>svg{grid-column:1;grid-row:1}.paa-wb-metric.speed[data-has-requirement=true]>strong{grid-column:2;grid-row:1;justify-self:start}.paa-wb-metric.speed[data-has-requirement=true]>small{grid-column:1/-1;grid-row:2}
.paa-wb-metric:is(.air,.los,.income){--paa-metric-color:var(--paa-muted);grid-template-rows:var(--paa-metric-heading-height) var(--paa-metric-hint-height);color:var(--paa-metric-color);background:color-mix(in srgb,var(--paa-metric-color) 9%,transparent)}
.paa-wb-metric[data-tone=blue]{--paa-metric-color:#287fa8}.paa-wb-metric[data-tone=green]{--paa-metric-color:#287b59}.paa-wb-metric[data-tone=income]{--paa-metric-color:var(--paa-income-color)}.paa-wb-metric[data-tone=gold]{--paa-metric-color:#866115}.paa-wb-metric[data-tone=warning]{--paa-metric-color:#ae542a}
:is(.bp6-dark,.bp5-dark,.bp4-dark,.bp3-dark,[data-theme=dark]) .paa-wb-metric[data-tone=blue]{--paa-metric-color:#8dc9ed}:is(.bp6-dark,.bp5-dark,.bp4-dark,.bp3-dark,[data-theme=dark]) .paa-wb-metric[data-tone=green]{--paa-metric-color:#8cd5ae}:is(.bp6-dark,.bp5-dark,.bp4-dark,.bp3-dark,[data-theme=dark]) .paa-wb-metric[data-tone=gold]{--paa-metric-color:#e7c573}:is(.bp6-dark,.bp5-dark,.bp4-dark,.bp3-dark,[data-theme=dark]) .paa-wb-metric[data-tone=warning]{--paa-metric-color:#edaa84}
.paa-wb-metric:is(.air,.los,.income)>span.paa-wb-metric-state{display:flex;align-items:center;gap:5px;min-width:0;font-size:var(--paa-metric-heading-size);line-height:var(--paa-metric-heading-height);font-weight:600;color:var(--paa-metric-color)}.paa-wb-metric-state>svg{width:13px;height:13px;flex:none;fill:none;stroke:currentColor;stroke-width:1.8;stroke-linecap:round;stroke-linejoin:round}
.paa-wb-metric:is(.air,.los,.income)>strong{display:flex;align-items:baseline;justify-content:flex-end;gap:5px;font-size:var(--paa-metric-value-size);font-weight:600;color:var(--paa-text);white-space:nowrap}.paa-wb-metric:is(.air,.los,.income)>strong::before{content:attr(data-label);font-size:var(--paa-metric-hint-size);font-weight:400;color:var(--paa-muted)}.paa-wb-metric:is(.air,.los,.income)>small{grid-column:1/-1}
/* Normal-map sections follow the expedition panel's spacing and card rhythm. */
.paa-workbench[data-kind=normal] .paa-wb-left{padding:16px;gap:12px}
.paa-workbench[data-kind=normal] .paa-wb-left>.paa-wb-context-controls{display:flex;flex-direction:column;align-items:stretch;gap:12px;padding:0 0 8px;margin:0;border:0;background:none}
.paa-workbench[data-kind=normal] .paa-wb-route-picker{padding:0;min-height:40px}.paa-workbench[data-kind=normal] .paa-wb-route-picker::after{content:none}
.paa-workbench[data-kind=normal] .paa-area-picker .paa-area-trigger{padding-left:16px}
.paa-workbench[data-kind=normal] .paa-picker-title{flex:0 0 max-content;min-width:3.5em;color:var(--paa-text);font-size:14px;font-weight:600;line-height:22px;white-space:nowrap}
.paa .paa-workbench :is(.paa-area-trigger,.paa-exp-goal)>.paa-picker-title{position:relative;box-sizing:border-box;flex:0 0 calc(3.5em + 8px);min-width:0;padding-right:8px}
.paa .paa-workbench :is(.paa-area-trigger,.paa-exp-goal)>.paa-picker-title::after{content:'';position:absolute;right:0;top:50%;width:1px;height:12px;transform:translateY(-50%);background:var(--paa-muted);opacity:.35;pointer-events:none}
.paa .paa-workbench :is(.paa-area-trigger,.paa-exp-goal)>.paa-picker-title+*{margin-left:4px}
.paa-workbench[data-kind=normal] .paa-route-trigger .paa-wb-route-name{flex:0 1 auto;min-width:0;overflow:hidden;text-overflow:ellipsis}
.paa .paa-wb-route-picker .paa-wb-field[data-route-caption=true] .paa-dropdown{color:transparent}.paa .paa-wb-route-picker .paa-wb-field[data-route-caption=true] option{color:var(--paa-text)}
.paa .paa-wb-route-picker .paa-wb-field>.paa-wb-route-caption{position:absolute;inset:0 30px 0 12px;display:flex;align-items:center;gap:3px;min-width:0;pointer-events:none;overflow:hidden;color:var(--paa-text);font-size:14px;line-height:22px}
.paa-wb-route-name{flex:none;white-space:nowrap}.paa-wb-route-path{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:var(--paa-muted);font-size:12px}.paa-wb-route-picker .paa-dropdown:disabled~.paa-wb-route-caption{opacity:.55}
.paa-workbench[data-kind=normal] .paa-wb-left :is(.paa-wb-map-section,.paa-wb-route-status,.paa-wb-threat,.paa-airbase){min-width:0;margin:0;padding:14px 16px;border:1px solid var(--paa-line);border-radius:10px;background:var(--paa-card)}
.paa-workbench[data-kind=normal] .paa-wb-left .paa-wb-map-section{padding:8px 0 12px}
.paa-workbench[data-kind=normal] .paa-wb-map-section>.paa-route-preview{margin:0}
.paa-workbench[data-kind=normal] .paa-wb-map-section .paa-map-legend{border:0;padding:0 16px;line-height:16px;transform:translateY(-3px)}
.paa-workbench[data-kind=normal] .paa-wb-map-section .paa-map-legend>span{min-height:16px}
.paa-workbench[data-kind=normal] .paa-wb-progress-reveal>.paa-wb-progress-list{align-self:start;min-height:0;margin:0 16px;padding:0;row-gap:var(--paa-map-row-gap)}
.paa-workbench[data-kind=normal] .paa-wb-progress-reveal>.paa-wb-progress-list::after{content:none}
.paa-workbench[data-kind=normal] .paa-wb-progress-reveal>.paa-wb-progress-list>.paa-wb-progress>.paa-wb-progress-value{min-width:0;text-align:right}
.paa-workbench[data-kind=normal] .paa-wb-progress-reveal>.paa-wb-progress-list>.paa-saury-field>.paa-wb-progress-value{margin-left:0;text-align:left}
@supports (grid-template-columns:subgrid){
.paa-workbench[data-kind=normal] .paa-wb-progress-reveal>.paa-wb-progress-list:has(>.paa-wb-progress),.paa-map-dialog-gauges{display:grid;grid-template-columns:max-content minmax(24px,1fr) max-content;column-gap:6px}
.paa-wb-progress-list>.paa-wb-progress,.paa-wb-progress-list:has(>.paa-wb-progress)>.paa-airbase-strips,.paa-map-dialog-gauges>:is(.paa-wb-progress,.paa-airbase-strips){display:grid;grid-column:1/-1;grid-template-columns:subgrid}
.paa-wb-progress-list>.paa-wb-progress>progress{width:100%}
.paa-wb-progress-list:has(>.paa-wb-progress)>.paa-airbase-strips>.paa-airbase-units,.paa-map-dialog-gauges>.paa-airbase-strips>.paa-airbase-units{grid-column:2/-1}
}
.paa-map-dialog-gauges{margin-top:6px}
:is(.paa-wb-map-dialog,.paa-map-dialog-gauges)>.paa-saury-field{margin-top:8px}
:is(.bp6-dark,.bp5-dark,.bp4-dark,.bp3-dark,[data-theme=dark]) .paa-wb-progress:is([data-state],.paa-saury-field){filter:brightness(.92)}
.paa-saury-progress progress::-webkit-progress-value{background:var(--paa-accent)}
.paa-saury-progress>.paa-wb-progress-value{min-width:0;white-space:nowrap}
.paa-wb-progress>.paa-saury-level{display:flex;flex:1;gap:3px;min-width:24px;height:6px;color:var(--paa-accent)}
.paa-saury-level{--paa-saury-low:#997100;--paa-saury-scarce:#b45e17}
:is(.bp6-dark,.bp5-dark,.bp4-dark,.bp3-dark,[data-theme=dark]) .paa-saury-level{--paa-saury-low:#e9ce63;--paa-saury-scarce:#f1a15d}
.paa-saury-level[data-status=active]{color:var(--paa-good)}
.paa-saury-level[data-status=low]{color:var(--paa-saury-low)}
.paa-saury-level[data-status=scarce]{color:var(--paa-saury-scarce)}
.paa-saury-level[data-status=possiblyDepleted]{color:var(--paa-bad)}
.paa-saury-level>i{flex:1;border-radius:2px;background:var(--paa-line)}
.paa-saury-level>i[data-filled=true]{background:currentColor}
.paa-saury-progress:focus-visible{outline:2px solid var(--paa-accent);outline-offset:2px;border-radius:3px}
.paa-airbase-heading,.paa-airbase-unit-heading{display:flex;align-items:center;gap:8px;min-width:0}.paa-airbase-heading{justify-content:space-between;min-height:24px;margin-bottom:8px}.paa-airbase-heading h3{margin:0;color:var(--paa-text);font-size:14px;line-height:22px;font-weight:600}.paa-airbase-heading>span,.paa-airbase-range{color:var(--paa-muted);font-size:11px;line-height:18px;font-weight:400;white-space:nowrap}.paa-airbase-list{display:grid;gap:8px}.paa-airbase-unit{min-width:0;padding:10px;border:1px solid var(--paa-line);border-radius:7px}.paa-airbase-unit-heading strong{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:12px}.paa-airbase-range{margin-left:auto}.paa-airbase-mode{flex:none;padding:1px 5px;border-radius:4px;background:var(--paa-soft);color:var(--unit-ink,var(--paa-muted));font-size:10px;line-height:18px}.paa-airbase-slots{display:grid;gap:3px;margin-top:8px}.paa-airbase-slot{display:flex;align-items:center;gap:5px;min-width:0;min-height:24px;font-size:11px}.paa-airbase-slot-number{width:13px;flex:none;text-align:center;color:var(--paa-muted);font-size:10px}.paa-airbase-slot .paa-equipment-icon{width:20px;height:20px;flex:0 0 20px}.paa-airbase-slot .paa-equipment-icon img{width:16px;height:16px}.paa-airbase-slot-empty{width:22px;flex:none;text-align:center;color:var(--paa-muted)}.paa-airbase-slot-name{flex:0 1 auto;min-width:0;margin-right:auto;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.paa-airbase-slot-count,.paa-airbase-slot-state{flex:none;color:var(--paa-muted);font-size:10px;white-space:nowrap;font-variant-numeric:tabular-nums}
.paa .paa-airbase-disclosure{margin:0}.paa .paa-airbase-disclosure>.paa-airbase-toggle{position:relative;display:block;list-style:none;cursor:pointer;margin:0;padding:0 22px 0 0;color:var(--paa-text);font-weight:400}.paa .paa-airbase-disclosure>.paa-airbase-toggle::-webkit-details-marker{display:none}.paa .paa-airbase-disclosure>.paa-airbase-toggle:focus-visible{outline:2px solid var(--paa-accent);outline-offset:3px;border-radius:3px}.paa-airbase-disclosure .paa-airbase-heading{margin-bottom:8px}.paa-airbase-summary{display:flex;flex-wrap:wrap;gap:4px 6px;min-width:0}.paa-airbase-summary-unit{display:inline-flex;align-items:center;gap:5px;max-width:100%;padding:2px 6px;border-radius:4px;background:var(--paa-soft);color:var(--paa-muted);font-size:10px;line-height:18px;font-weight:400;white-space:nowrap}.paa-airbase-summary-unit strong{color:var(--paa-text);font-weight:600}.paa-airbase-chevron{position:absolute;right:0;top:5px;color:var(--paa-muted);transition:transform .2s}.paa-airbase-disclosure[data-open=true] .paa-airbase-chevron{transform:rotate(180deg)}.paa-airbase-summary-collapse{display:grid;grid-template-rows:1fr;min-height:0;opacity:1;visibility:visible;transition:grid-template-rows .38s cubic-bezier(.22,.7,.3,1),opacity .18s ease,visibility 0s}.paa-airbase-summary-collapse>.paa-airbase-summary{min-height:0;overflow:hidden}.paa-airbase-disclosure .paa-airbase-heading{transition:margin-bottom .38s cubic-bezier(.22,.7,.3,1)}.paa-airbase-disclosure[data-open=true] .paa-airbase-summary-collapse{grid-template-rows:0fr;opacity:0;visibility:hidden;transition:grid-template-rows .38s cubic-bezier(.22,.7,.3,1),opacity .18s ease,visibility 0s .38s}.paa-airbase-disclosure[data-open=true] .paa-airbase-heading{margin-bottom:0}.paa-airbase-disclosure .paa-airbase-list{margin-top:0;padding-top:10px}
.paa .paa-airbase-slot:is(button){width:100%;padding:1px 4px;border:1px solid transparent;border-radius:4px;background:transparent;color:var(--paa-text);text-align:left}.paa .paa-airbase-slot:is(button):hover{border-color:var(--paa-line);background:var(--paa-soft)}.paa-airbase-targets{display:flex;gap:8px;margin-top:8px}.paa-airbase-targets label{display:flex;align-items:center;gap:4px;min-width:0;font-size:11px;color:var(--paa-muted)}.paa .paa-airbase-targets .paa-dropdown{width:auto;min-width:68px;height:26px;padding:2px 4px;font-size:11px}.paa-airbase-note{margin:4px 0 0;color:var(--paa-muted);font-size:10px;line-height:1.45}
.paa-airbase-air{flex:none;color:var(--paa-accent);font-size:11px;line-height:18px;white-space:nowrap;font-variant-numeric:tabular-nums}
.paa-airbase-unit{background:var(--paa-bg)}
.paa-airbase-heading.paa-airbase-sync-heading{margin-bottom:0}
.paa-airbase-disclosure[data-open=false] .paa-airbase-sortie-limit{display:none}
.paa-airbase-summary{display:flex;justify-content:flex-end;flex-wrap:wrap;gap:4px 6px}.paa-airbase-summary-unit{display:flex;flex:0 1 auto;flex-wrap:wrap;min-width:0;gap:3px;padding:2px 5px}.paa-airbase-summary-unit strong{flex:none}.paa-airbase-summary-unit .paa-airbase-mode{padding:1px 2px}.paa-airbase-summary-unit .paa-airbase-air{gap:2px;font-size:10px}.paa-airbase-summary-target{display:inline-flex;align-items:center;gap:2px;margin-left:auto;white-space:nowrap;font-variant-numeric:tabular-nums}
/* A single squadron fits beside the heading; multiple squadrons retain their
   individual status and target rows rather than hiding them. */
.paa-workbench[data-kind=normal] .paa-wb-left .paa-airbase{--paa-airbase-pad-block:14px;padding-block:var(--paa-airbase-pad-block)}
.paa .paa-workbench[data-kind=normal] .paa-wb-left .paa-airbase[data-expandable=true] .paa-airbase-disclosure[data-open=false]>.paa-airbase-toggle{margin:calc(-1 * var(--paa-airbase-pad-block)) -16px;padding:var(--paa-airbase-pad-block) 36px var(--paa-airbase-pad-block) 16px}
.paa .paa-workbench[data-kind=normal] .paa-wb-left .paa-airbase[data-expandable=true] .paa-airbase-disclosure[data-open=false]>.paa-airbase-toggle>.paa-disclosure-cue{right:16px;top:calc(var(--paa-airbase-pad-block) + 4px)}
.paa .paa-airbase[data-expandable=true] .paa-airbase-toggle *{cursor:pointer}
.paa-airbase-disclosure .paa-airbase-heading{margin-bottom:4px}
.paa-airbase[data-base-count="1"] .paa-airbase-summary-unit{justify-content:flex-start}
.paa-airbase[data-base-count="1"] .paa-airbase-summary-target{margin-left:auto}
@media(prefers-reduced-motion:reduce){.paa-airbase-chevron,.paa-airbase-summary-collapse,.paa-airbase-disclosure .paa-airbase-heading{transition:none!important}}
.paa-airbase-placeholder{position:relative;overflow:hidden;min-height:44px;border:1px solid var(--paa-line);border-radius:7px}.paa-airbase-skeleton{display:flex;align-items:center;gap:8px;padding:14px 12px;opacity:.55}.paa-airbase-skeleton>span{display:block;height:12px;width:42%;border-radius:4px;background:var(--paa-soft)}.paa-airbase-skeleton>span.paa-airbase-skeleton-title{width:24%;height:12px}.paa-airbase-veil{position:absolute;inset:0;display:flex;align-items:center;justify-content:center;gap:6px;background:color-mix(in srgb,var(--paa-card) 80%,transparent);color:var(--paa-muted);font-size:12px;font-weight:600}.paa-airbase-veil svg{display:block}
.paa-workbench[data-kind=normal] .paa-wb-route-status{display:flex;flex-direction:column;gap:10px}
/* poi sets a default cursor directly on spans, images and links. */
.paa .paa-workbench :is(.paa-wb-route-status,.paa-wb-threat,.paa-exp-outcome,.paa-wb-ship,.paa-practice-enemy-detail)[data-expandable=true],
.paa .paa-workbench :is(.paa-wb-route-status,.paa-wb-threat,.paa-exp-outcome,.paa-wb-ship,.paa-practice-enemy-detail)[data-expandable=true] *{cursor:pointer}
.paa .paa-workbench :is(.paa-wb-route-status,.paa-wb-threat,.paa-exp-outcome,.paa-wb-ship,.paa-practice-enemy-detail)[data-expandable=true]:hover {
  border-color:color-mix(in srgb,var(--paa-accent) 80%,var(--paa-line));
}
@media (prefers-reduced-motion:no-preference) {
  .paa .paa-workbench :is(.paa-wb-route-status,.paa-wb-threat,.paa-exp-outcome,.paa-wb-ship,.paa-practice-enemy-detail)[data-expandable=true] {
    transition:border-color .12s ease-out;
  }
}
.paa-workbench[data-kind=normal] .paa-wb-route-status>.paa-wb-arrival{display:flex;flex-direction:row;align-items:center;flex-wrap:wrap;gap:6px 12px;width:100%;min-height:24px;margin:0;padding:0;border:0;border-radius:0;background:transparent;color:var(--paa-text);text-align:left}
.paa-workbench[data-kind=normal] .paa-wb-route-status>button.paa-wb-arrival{display:flex;flex-wrap:wrap}.paa-workbench[data-kind=normal] .paa-wb-arrival>span{flex:1 1 135px;min-width:0}.paa-workbench[data-kind=normal] .paa-wb-arrival>strong{flex:0 1 auto;min-width:0}
.paa-workbench[data-kind=normal] button.paa-wb-arrival::after{content:'';flex:none;width:6px;height:6px;margin-right:2px;border:solid var(--paa-muted);border-width:0 1.5px 1.5px 0;transform:rotate(45deg)}
.paa-workbench[data-kind=normal] button.paa-wb-arrival[aria-expanded=true]::after{transform:rotate(225deg)}
.paa-workbench[data-kind=normal] .paa-wb-route-status>.paa-wb-route-requirements{display:grid;grid-template-rows:0fr;min-height:0;padding-top:0;margin-top:-10px;border-top-color:transparent;visibility:hidden;transition:grid-template-rows .38s cubic-bezier(.22,.7,.3,1),padding-top .38s cubic-bezier(.22,.7,.3,1),margin-top .38s cubic-bezier(.22,.7,.3,1),border-top-color .38s ease,visibility 0s .38s}
.paa-workbench[data-kind=normal] .paa-wb-route-status>.paa-wb-route-requirements[data-open=true]{grid-template-rows:1fr;padding-top:10px;margin-top:0;border-top-color:var(--paa-line);visibility:visible;transition-delay:0s}
.paa-wb-route-requirements>.paa-wb-route-rules-clip{min-height:0;overflow:hidden;margin:0}
@media(prefers-reduced-motion:reduce){.paa-workbench[data-kind=normal] .paa-wb-route-status>.paa-wb-route-requirements{transition:none}}
.paa-wb-arrival-note{display:flex;flex-direction:column;gap:4px;font-size:11px;color:var(--paa-muted);line-height:1.5;container:paa-arrival/inline-size}
.paa-wb-arrival-note>small{font-size:inherit;line-height:inherit}.paa-wb-arrival-note>small[data-muted=true]{opacity:.8}
.paa-wb-arrival-paths{position:relative;display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,max(166px,calc((100% - 24px)/2))),1fr));gap:3px 24px;align-items:start;list-style:none;padding:0;margin:0;font-size:12px;line-height:18px}
.paa-wb-arrival-path{display:grid;grid-template-columns:minmax(0,1fr) max-content;gap:8px;align-items:baseline;min-width:0}
.paa-wb-arrival-path>span:first-child{min-width:0;overflow-wrap:anywhere}.paa-wb-arrival-chance{color:var(--paa-text);font-variant-numeric:tabular-nums;white-space:nowrap;text-align:right}
@container paa-arrival (min-width:356px){.paa-wb-arrival-paths:has(>.paa-wb-arrival-path:nth-child(2))::after{content:'';position:absolute;top:2px;bottom:2px;left:50%;width:1px;transform:translateX(-50%);background:var(--paa-line);pointer-events:none}}
.paa-workbench[data-kind=normal] .paa-wb-arrival>span{color:var(--paa-text)}
.paa-workbench[data-kind=normal] .paa-wb-arrival>strong{display:inline-flex;align-items:center;gap:6px;margin-left:auto;font-size:18px;line-height:24px}
.paa-wb-arrival-icon{flex:none;width:14px;height:14px}
.paa-workbench[data-kind=normal] .paa-wb-threat .paa-wb-section-head{min-height:24px;margin-bottom:9px}
.paa-workbench[data-kind=normal] .paa-wb-threat h4{font-size:14px;font-weight:600;line-height:22px;color:var(--paa-text)}
.paa-wb-threat[data-stale]{position:relative}
.paa-wb-threat[data-stale]>.paa-balance-scroll{min-height:36px}
.paa .paa-wb-threat :is(button.paa-forecast-recalculate,.paa-forecast-calculating){
  position:absolute;inset:0;display:flex;flex-direction:column;container:forecast-retry / size;
  width:100%;height:100%;min-height:0;padding:0;border:0;border-radius:9px;background:transparent;outline-offset:-3px;
}
.paa .paa-wb-threat button.paa-forecast-recalculate{cursor:pointer}
.paa .paa-wb-threat button.paa-forecast-recalculate:disabled{cursor:default}
.paa .paa-wb-threat .paa-forecast-calculating{cursor:progress}
.paa :is(.paa-forecast-recalculate,.paa-forecast-calculating) *{pointer-events:none;cursor:inherit}
.paa-forecast-action>.paa-wb-calculation-label{position:relative}
.paa-forecast-title{margin:12px 14px 8px;font-size:14px;font-weight:600;line-height:22px;color:var(--paa-text);text-align:left}
.paa-forecast-action{
  position:relative;display:grid;place-items:center;flex:1;min-height:0;margin:0 14px 12px;
  background:color-mix(in srgb,var(--paa-soft) 50%,var(--paa-bg));border-radius:6px;overflow:hidden;
  color:color-mix(in srgb,var(--paa-accent) 92%,black);
}
/* Only draw the outlines of the balance and summary. Never reuse stale figures. */
.paa-forecast-silhouette{
  position:absolute;inset:12px;filter:blur(3px);opacity:.20;color:var(--paa-muted);
  mask-image:radial-gradient(ellipse 116px 66px at center,transparent 36%,#000);
}
.paa-forecast-silhouette::before{
  content:'';display:block;height:9px;border-radius:5px;
  background:linear-gradient(90deg,#65b3d9, #65b3d9 42%, #d4757d 58%, #d4757d);
}
.paa-forecast-silhouette::after{
  content:'';position:absolute;inset:28px 0 0;
  background:linear-gradient(currentColor 8px,transparent 8px) left top / 29% 26px repeat-y,
    linear-gradient(currentColor 8px,transparent 8px) left 26px / 44% 52px repeat-y,
    linear-gradient(currentColor 8px,transparent 8px) right top / 17% 26px repeat-y;
}
.paa-forecast-prompt{position:relative;display:flex;align-items:center;gap:6px;font-size:13px;font-weight:600;line-height:20px;text-wrap:balance}
.paa-forecast-prompt svg{flex:none}
.paa-forecast-recalculate:is(:hover,:focus-visible):not(:disabled) .paa-forecast-action{
  background:color-mix(in srgb,var(--paa-soft) 82%,var(--paa-bg));
  box-shadow:inset 0 0 0 1px color-mix(in srgb,var(--paa-accent) 30%,transparent);
}
@container forecast-retry (min-height:136px){
  .paa-forecast-prompt{flex-direction:column;gap:10px}
  .paa-forecast-prompt svg{width:26px;height:26px;stroke-width:1.8}
}
@container forecast-retry (max-height:135px){
  .paa-forecast-action>.paa-wb-calculation-label{padding:2px 8px;gap:6px;font-size:12px;line-height:18px}
  .paa-forecast-action .paa-wb-calculation-spinner{width:14px;height:14px}
  .paa-forecast-silhouette{
    inset:50% 8px auto;transform:translateY(-50%);opacity:.16;
    mask-image:linear-gradient(90deg,#000,transparent 23% 77%,#000);
  }
  .paa-forecast-silhouette::after{display:none}
}
@container forecast-retry (max-width:220px){
  .paa-forecast-prompt{font-size:12px;gap:4px;line-height:16px}
  .paa-forecast-action{margin-inline:8px}
}
@container forecast-retry (max-height:82px){
  .paa-forecast-title{display:none}
  .paa-forecast-action{margin:4px 6px}
}
@container(max-width:780px){.paa-workbench[data-kind=normal] .paa-wb-left>.paa-wb-context-controls{padding:0 0 8px;border:0;border-radius:0;background:none}}


.paa-route-trigger .paa-wb-route-name{font-weight:400}.paa-route-trigger .paa-wb-route-path{flex:1}
.paa-route-panel{container:paa-routes / inline-size}
.paa-route-list{gap:8px}.paa-route-group{display:flex;flex-direction:column;gap:4px}
.paa-route-task-section{display:flex;flex-direction:column;gap:4px;margin-top:4px}
.paa-route-trigger>.paa-balance-tier{flex:none;margin-right:5px}
.paa-route-trigger>.paa-balance-tier svg{width:18px;height:18px}
.paa .paa-route-phase-toggle{display:flex;align-items:center;gap:7px;min-width:0;min-height:30px;padding:4px 8px;border:0;border-radius:5px;background:transparent;color:var(--paa-muted);font-size:12px;line-height:20px;font-weight:500;text-align:left}
.paa .paa-route-phase-toggle:hover{background:var(--paa-soft);color:var(--paa-text)}
.paa-route-phase-toggle small{color:var(--paa-accent);font-size:11px;font-weight:400;line-height:20px}
.paa-route-phase-toggle .paa-route-phase-label{min-width:0;line-height:20px}
.paa-route-phase-toggle .paa-route-phase-count{flex:none;margin-left:auto;color:var(--paa-muted);white-space:nowrap;font-variant-numeric:tabular-nums}
.paa-route-phase-toggle .paa-fleet-chevron{display:block;flex:none;width:14px;height:14px}.paa-route-phase-toggle .paa-fleet-chevron[data-open=true]{transform:rotate(90deg)}
.paa-route-options{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:6px}
@container paa-routes (max-width:340px){.paa-route-options{grid-template-columns:minmax(0,1fr)}}
.paa .paa-route-option{display:flex;flex-direction:column;gap:3px;text-align:left;padding:7px 10px;min-height:44px;line-height:20px;white-space:normal}
.paa .paa-route-option:not(:disabled) *{cursor:pointer}.paa .paa-route-option:disabled *{cursor:inherit}
.paa-balance-pending{height:31px;display:flex;flex-direction:column;gap:4px;min-width:0;color:var(--paa-muted);font-size:12px}
.paa-combat-balance{display:flex;flex-direction:column;gap:4px;min-width:0}
/* Light theme: separate gold and crimson by hue and lightness for small
   figures on white. Dark grades retain OKLCH L 80%, C .100 (.016 neutral). */
.paa{
  --paa-rating-good:#087c55;--paa-rating-accent:#3e69a8;--paa-rating-neutral:#626a72;
  --paa-rating-warning:#8d6d01;--paa-rating-bad:#a62e43;
}
:is(.bp6-dark,.bp5-dark,.bp4-dark,.bp3-dark,[data-theme=dark]) .paa{
  --paa-rating-good:#7fd2aa;--paa-rating-accent:#96c0fe;--paa-rating-neutral:#b6bfc8;
  --paa-rating-warning:#e9b276;--paa-rating-bad:#f7a3a9;
}
${rating}:is([data-tier=压倒性优势],[data-tone=good]){color:var(--paa-rating-good)}
${rating}:is([data-tier=明显优势],[data-tone=accent]){color:var(--paa-rating-accent)}
${rating}:is([data-tier=势均力敌],[data-tone=neutral]){color:var(--paa-rating-neutral)}
${rating}:is([data-tier=明显劣势],[data-tone=warning]){color:var(--paa-rating-warning)}
${rating}:is([data-tier=压倒性劣势],[data-tone=bad]){color:var(--paa-rating-bad)}
.paa-balance-labels{display:flex;justify-content:space-between;align-items:center;min-width:0;height:18px;font-size:12px;line-height:18px;color:var(--paa-muted)}
.paa-wb-threat .paa-balance-labels>span:is(:first-child,:last-child){font-size:13px;font-weight:500}
.paa-balance-tier{display:inline-flex;align-items:center;gap:3px;line-height:24px;font-size:18px;font-weight:700;white-space:nowrap}
.paa-balance-tier svg{width:14px;height:14px;flex:none;fill:none;stroke:currentColor;stroke-width:1.55;stroke-linecap:round;stroke-linejoin:round}
.paa .paa-wb-threat .paa-balance-toggle{display:grid;grid-template-columns:minmax(0,1fr) auto 6px;align-items:center;gap:12px;width:100%;min-height:24px;margin:0;padding:0;border:0;border-radius:0;background:transparent;color:var(--paa-text);text-align:left;cursor:pointer}
.paa .paa-wb-threat .paa-balance-title{color:var(--paa-text)}
.paa .paa-wb-threat .paa-balance-tier{gap:6px}
.paa .paa-wb-threat .paa-balance-toggle::after{content:'';flex:none;width:6px;height:6px;margin:0 2px 0 0;border:solid var(--paa-muted);border-width:0 1.5px 1.5px 0;transform:rotate(45deg);transition:transform .26s cubic-bezier(.2,.65,.3,1)}
.paa .paa-wb-threat .paa-balance-toggle[aria-expanded=true]::after{transform:rotate(225deg)}
.paa-balance-details{--paa-result-inset:calc(1px + var(--paa-forecast-card-padding,8px));--paa-result-gap:6px;padding-top:12px;font-size:13px;line-height:19px;font-variant-numeric:tabular-nums;max-width:100%;overflow-x:auto}
.paa-balance-details p{margin:0 0 6px;color:var(--paa-muted)}
.paa-balance-summary{display:grid;gap:var(--paa-result-gap);margin-bottom:10px}
.paa-balance-summary-row{display:grid;grid-template-columns:minmax(0,1fr) max-content;align-items:baseline;gap:12px;min-width:0;padding-inline:var(--paa-result-inset)}
.paa-balance-summary-row strong{text-align:right;white-space:nowrap}
.paa-balance-branch{white-space:pre;tab-size:1.5em;color:var(--paa-muted)}
.paa-balance-ship-risks{--paa-forecast-heading-space:0px;display:grid;gap:var(--paa-result-gap);min-width:0;margin-top:calc(10px - var(--paa-result-gap))}
.paa-balance-ship-row{display:grid;grid-template-columns:minmax(0,1fr) auto;align-items:baseline;gap:6px;padding-inline:var(--paa-result-inset)}
.paa-balance-ship-name{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.paa-balance-ship-row strong{color:var(--paa-bad);text-align:right;white-space:nowrap}
.paa-balance-samples{font-size:inherit;font-weight:400;color:var(--paa-muted);white-space:nowrap}
.paa-balance-node-head{margin-bottom:calc(var(--paa-result-gap) - 4px)}
.paa-balance-details table{width:100%;min-width:286px;table-layout:fixed;border-collapse:collapse;font:inherit;color:var(--paa-text)}
.paa-balance-scroll[data-open=true] .paa-balance-table-scroll{overflow-x:auto}
.paa-balance-details :is(th,td){padding:4px 2px;font-weight:400;white-space:nowrap;text-align:right}
/* Share outer text edges with the summary and center the paired fuel/ammo values on their slash. */
.paa-balance-details :is(th,td):first-child{width:16%;padding-inline-start:var(--paa-result-inset);text-align:left}
.paa-balance-details :is(th,td):nth-child(2){width:26%;text-align:center}
.paa-balance-details :is(th,td):last-child{padding-inline-end:var(--paa-result-inset);width:20%}
.paa-balance-details thead th{white-space:normal;overflow-wrap:anywhere;vertical-align:bottom}
.paa-balance-details .paa-balance-ratio{display:inline-grid;width:11ch;max-width:100%;grid-template-columns:minmax(0,1fr) auto minmax(0,1fr);gap:2px;align-items:baseline}
.paa-balance-details .paa-balance-ratio>span:first-child{text-align:right}
.paa-balance-details .paa-balance-ratio>span:last-child{text-align:left}
.paa-balance-details thead{border-bottom:1px solid var(--paa-line)}
.paa-balance-details tbody tr+tr{border-top:1px solid color-mix(in srgb,var(--paa-line) 55%,transparent)}
.paa-balance-details thead th{color:var(--paa-muted)}
.paa-balance-details tbody th{font-family:ui-monospace,Consolas,monospace}
@media(prefers-reduced-motion:reduce){.paa .paa-wb-threat .paa-balance-toggle::after{transition:none}}

.paa-balance-track{height:9px;border-radius:5px;overflow:hidden;position:relative;background:#d4757d}
.paa-balance-track[data-pending=true]{border:1px solid var(--paa-line);background:linear-gradient(90deg,color-mix(in srgb,#65b3d9 24%,var(--paa-card)),var(--paa-card) 45%,var(--paa-card) 55%,color-mix(in srgb,#d4757d 24%,var(--paa-card)))}
.paa-balance-placeholder-text{min-width:0;margin:0 3px;padding-inline:2px;text-align:center;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.paa-balance-blue{display:block;height:100%;background:#65b3d9;transition:width .3s ease}
.paa-balance-divider{position:absolute;z-index:1;top:0;bottom:0;width:2px;background:#ffffffcc;transform:translateX(-50%);transition:left .3s ease}
@media(prefers-reduced-motion:reduce){.paa-balance-blue,.paa-balance-divider{transition:none}}
.paa-threat-title,.paa-balance-summary-head{display:flex;align-items:center;gap:8px;color:var(--paa-muted);color:color-mix(in srgb,var(--paa-accent) 45%,var(--paa-muted));font-size:14px;font-weight:600;line-height:20px}
.paa-threat-title::after,.paa-balance-summary-head::after{content:'';flex:1;block-size:1px;background:linear-gradient(to right,currentColor,var(--paa-line) 65%,transparent);opacity:.5}
.paa-threat-title{grid-column:1/-1}.paa-threat-empty{grid-column:1/-1;color:var(--paa-muted);font-size:13px}
.paa-threat-identity{display:block;flex:1;min-width:0}.paa-threat-name{display:block;overflow:hidden;white-space:nowrap;text-overflow:ellipsis}
.paa-threat-cards{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px;margin-top:10px}.paa-threat-card{min-width:0;border:1px solid var(--paa-line);border-radius:7px;padding:8px;display:flex;flex-direction:column;gap:6px}.paa-threat-card>strong{font-size:12px;color:var(--paa-muted);font-weight:500}.paa-threat-enemy{display:flex;align-items:center;gap:6px;min-width:0}.paa-threat-enemy .paa-wb-portrait{width:52px;height:29px;flex:none}.paa-threat-enemy>span{min-width:0;overflow-wrap:anywhere;font-size:13px;line-height:16px}.paa-threat-enemy small{display:block;color:var(--paa-muted)}.paa-map-formations details>summary{cursor:pointer;color:var(--paa-muted)}.paa-map-formations details+details{margin-top:5px}.paa-map-formations .paa-map-enemies{margin-top:5px}@container(max-width:300px){.paa-threat-cards{grid-template-columns:1fr}}
.paa-threat-enemy small.paa-threat-meta{display:flex;min-width:0;white-space:nowrap;color:var(--paa-text);font-size:12px}.paa-threat-node{min-width:0;overflow:hidden;text-overflow:ellipsis}
/* Give glyph overhang room inside each ellipsis clip without shifting the text. */
.paa-threat-name,.paa-threat-node{margin-inline:-2px;padding-inline:2px}
.paa-balance-scroll[data-open=true]{scrollbar-color:var(--paa-muted) var(--paa-soft);container:forecast / size}
.paa-enemy-detail-nodes{grid-column:2;grid-row:2;display:flex;align-items:center;flex-wrap:wrap;gap:3px 5px}
.paa-enemy-node-chip{display:inline-block;padding:0 6px;border:1px solid currentColor;border-radius:4px;color:var(--paa-text);color:color-mix(in srgb,var(--paa-text) 65%,#c98000);background:color-mix(in srgb,#efa914 12%,var(--paa-card));font-weight:700;font-variant-numeric:tabular-nums;white-space:nowrap}
.paa-threat-cards[data-detailed=true]>.paa-threat-card:has(>.paa-enemy-detail-card){display:contents}
@container(max-width:300px){.paa-threat-placeholder{display:none}}
.paa .paa-threat-cards[data-detailed=true]>.paa-threat-placeholder{display:none}
@container forecast (min-width:252px){
  .paa .paa-balance-scroll .paa-threat-cards[data-detailed=true]{grid-template-columns:repeat(2,minmax(0,1fr))}
  .paa .paa-balance-scroll .paa-threat-cards[data-detailed=true]>.paa-threat-placeholder{display:block}
  @supports (grid-template-rows:subgrid){
    /* Share the name, nodes, stats, mechanisms and equipment tracks across the two cards. */
    .paa-balance-scroll .paa-enemy-detail-card{grid-row:span 5;grid-template-rows:subgrid}
    .paa-balance-scroll .paa-enemy-detail-head{grid-row:span 2;grid-template-rows:subgrid}
  }
}
@container forecast (min-height:260px){
  .paa-balance-scroll :is(.paa-enemy-detail-card,.paa-balance-details){--paa-forecast-card-padding:clamp(7px,2cqh,12px)}
  .paa-balance-scroll .paa-enemy-detail-card{padding-block:var(--paa-forecast-card-padding);font-size:clamp(12px,3cqh,14px)}
  .paa-balance-scroll .paa-enemy-detail-identity strong{font-size:clamp(13px,3.2cqh,16px)}
  .paa-enemy-detail-card .paa-enemy-detail-gear .paa-equipment-icon{width:clamp(24px,6cqh,30px);height:clamp(24px,6cqh,30px);flex-basis:clamp(24px,6cqh,30px)}
}
.paa-balance-scroll[data-open=true]::-webkit-scrollbar{width:8px;height:8px}.paa-balance-scroll[data-open=true]::-webkit-scrollbar-track{background:var(--paa-soft);border-radius:6px}.paa-balance-scroll[data-open=true]::-webkit-scrollbar-thumb{background:var(--paa-muted);border:2px solid var(--paa-soft);border-radius:6px}
.paa .paa-threat-cards[data-detailed=true]{grid-template-columns:minmax(0,1fr);gap:6px}.paa .paa-threat-cards[data-detailed=true]>.paa-threat-card{padding:0;border:0}
.paa .paa-workbench[data-kind=normal] .paa-wb-threat .paa-balance-scroll[data-open=true]>.paa-threat-cards[data-detailed=true]{margin-top:14px;gap:6px}
.paa-enemy-detail-card{display:grid;align-content:start;row-gap:4px;min-width:0;padding:6px var(--paa-forecast-card-padding,8px);border:1px solid var(--paa-line);border-radius:8px;background:var(--paa-bg);font-size:12px}
.paa-enemy-detail-head{display:grid;grid-template-columns:min(40%,var(--paa-threat-portrait-max-width,48px)) minmax(0,1fr);align-items:start;gap:2px 7px;min-width:0}
.paa-threat-cards .paa-wb-portrait{aspect-ratio:2}
/* Enemy banners have a class emblem on the left. Frame the face within the remaining artwork. */
.paa-threat-cards .paa-wb-portrait img{object-position:80% center}
.paa-enemy-detail-head>.paa-wb-portrait{grid-column:1;grid-row:1 / 3;width:100%;height:auto}
.paa-enemy-detail-stat-box{min-width:0;padding:3px 4px;border:1px solid var(--paa-line);border-radius:6px}
.paa-enemy-detail-stat-box>p.paa-enemy-detail-pending{margin:0}
@container forecast (252px <= width < 390px){
  .paa-enemy-detail-head>.paa-wb-portrait{grid-row:1}
  .paa-enemy-detail-nodes{grid-column:1 / -1}
}
.paa-enemy-detail-identity{display:contents;line-height:1.35}.paa-enemy-detail-identity strong{grid-column:2;grid-row:1;min-width:0;font-size:13px;color:var(--paa-text)}
.paa-enemy-detail-stats{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,calc(2em + 4ch + 3px)),1fr));align-content:start;gap:2px 9px;overflow:clip;overflow-clip-margin:2px;margin:0}
.paa-enemy-detail-stats>div{position:relative;display:grid;grid-template-columns:2em minmax(0,4ch);align-items:baseline;justify-content:center;gap:3px;min-width:0}
/* Each cell draws the middle of its preceding gap. Row starts fall outside the list. */
.paa-enemy-detail-stats>div::before{content:"";position:absolute;inset-inline-start:-5px;top:50%;width:1px;height:.65em;transform:translateY(-50%);background:var(--paa-muted);opacity:.55;pointer-events:none}
.paa-enemy-detail-stats dt,.paa-enemy-detail-stats dd{margin:0;line-height:1.4}.paa-enemy-detail-stats dt{color:var(--paa-muted)}.paa-enemy-detail-stats dd{color:var(--paa-text);font-variant-numeric:tabular-nums}
.paa-enemy-detail-footer{display:contents}.paa-enemy-detail-equipment,.paa-enemy-detail-mechanisms{display:flex;align-self:start;align-items:center;flex-wrap:wrap;gap:4px}.paa-enemy-detail-gear{display:flex;align-items:center;min-width:0}.paa-enemy-detail-gear .paa-equipment-icon{width:24px;height:24px;flex:0 0 24px}.paa-enemy-detail-pending{margin:0;color:var(--paa-muted)}
.paa .paa-route-option:disabled{opacity:.48;cursor:not-allowed}.paa-route-option{min-width:0}.paa-route-option-head{display:flex;flex-wrap:wrap;justify-content:space-between;align-items:baseline;gap:2px 6px;font-size:14px}
.paa-route-option-head>span,.paa-route-option-head small{min-width:0;overflow-wrap:anywhere}
.paa-route-option-head small,.paa-route-option-path{font-size:11px;color:var(--paa-muted);font-weight:400}
.paa-route-option-head .paa-balance-tier{flex:none;font-size:11px;line-height:17px;font-weight:600}
.paa-route-option-head .paa-balance-tier svg{width:11px;height:11px}
.paa-route-option-path{line-height:17px;overflow-wrap:anywhere}
.paa-route-panel [aria-selected=true]{border-color:var(--paa-accent);background:var(--paa-soft);color:var(--paa-accent)}
.paa-route-panel [role=option]:focus-visible,.paa-route-phase-toggle:focus-visible{outline:2px solid var(--paa-accent);outline-offset:1px}
.paa-map-airstrike-marker{pointer-events:none}.paa-workbench .paa-map-node .paa-map-airstrike-marker circle{fill:#3c321d;stroke:#f0c96e;stroke-width:1.4px;vector-effect:non-scaling-stroke}.paa-map-airstrike-marker path{fill:#ffe3a0;stroke:none}
.paa-map-saury-marker{cursor:help}.paa-saury-icon>.paa-saury-badge,.paa-workbench .paa-map-node .paa-map-saury-marker>.paa-saury-badge{fill:#174557;stroke:#83d8e3;stroke-width:1.3px;vector-effect:non-scaling-stroke}.paa-saury-icon>.paa-saury-shape,.paa-map-saury-marker>.paa-saury-shape{fill:#d9f9fa;stroke:none}.paa-saury-icon>.paa-saury-eye,.paa-workbench .paa-map-node .paa-map-saury-marker>.paa-saury-eye{fill:#174557;stroke:none}
.paa-saury-field .paa-saury-icon>.paa-saury-shape{fill:#287d90}
:is(.bp6-dark,.bp5-dark,.bp4-dark,.bp3-dark,[data-theme=dark]) .paa-saury-field .paa-saury-icon>.paa-saury-shape{fill:#83d8e3}
.paa-wb-map-dialog .paa-map-node-popover{width:300px;max-height:min(480px,90%);gap:8px;container:paa-map-node/inline-size}.paa-wb-map-dialog .paa-map-node-popover[data-combined=true]{width:500px}
.paa-map-node-heading{display:flex;align-items:baseline;justify-content:space-between;flex-wrap:wrap;gap:2px 10px;padding-right:20px}.paa-map-node-radius{color:var(--paa-muted);font-size:11px;white-space:nowrap}
.paa-map-smoke-marker{cursor:help}.paa-map-smoke-details{white-space:pre-line;font-variant-numeric:tabular-nums;overflow-wrap:anywhere}
.paa-map-formations,.paa-map-airstrike-details{min-width:0;display:flex;flex-direction:column;gap:6px}
.paa-map-formation-meta{display:flex;align-items:center;flex-wrap:wrap;gap:4px 8px}.paa-map-formation-air{white-space:nowrap;font-variant-numeric:tabular-nums}
.paa-airbase-slot .paa-equipment-icon>span,.paa-map-airstrike-slot .paa-equipment-icon>span{display:none}
.paa-map-airstrike-heading>span.paa-map-airstrike-state{white-space:nowrap}
.paa-map-formation-heading,.paa-map-airstrike-heading{display:flex;align-items:center;gap:7px;min-width:0}.paa-map-formation-heading>strong{white-space:nowrap}.paa-map-formation-tabs{display:flex;gap:4px;min-width:0;overflow-x:auto;scrollbar-width:thin}
.paa .paa-map-formation-tabs button{flex:none;min-width:28px;min-height:25px;padding:2px 6px;border:1px solid var(--paa-line);border-radius:5px;background:transparent;color:var(--paa-muted);font-size:11px}.paa .paa-map-formation-tabs button[aria-selected=true]{border-color:var(--paa-accent);background:var(--paa-soft);color:var(--paa-accent)}
.paa-map-formation-meta,.paa-map-enemy-group-label{color:var(--paa-muted);font-size:10px;line-height:1.3}.paa-map-formation-meta:empty{display:none}.paa-map-enemy-fleets{display:grid;grid-template-columns:minmax(0,1fr);gap:8px;align-items:start}.paa-map-enemy-fleets[data-combined=true]{grid-template-columns:repeat(2,minmax(0,1fr))}.paa-map-enemy-group{display:grid;min-width:0;gap:4px}.paa-map-enemy-grid{display:grid;grid-template-columns:minmax(0,1fr);gap:5px}
.paa-map-enemy-card{display:flex;align-items:center;gap:5px;min-width:0;padding:4px;border:1px solid var(--paa-line);border-radius:6px}.paa-map-enemy-card .paa-wb-portrait{width:42px;height:26px;border-radius:3px}.paa-map-enemy-info{display:grid;min-width:0;line-height:1.25}.paa-map-enemy-info>span{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.paa-map-enemy-info small{color:var(--paa-muted);font-size:10px}
.paa-map-airstrike-details{padding-bottom:8px;border-bottom:1px solid var(--paa-line)}.paa-map-airstrike-unit{display:grid;gap:4px}.paa-map-airstrike-heading{flex-wrap:wrap;font-size:11px}.paa-map-airstrike-heading>span{color:var(--paa-muted);font-size:10px}.paa-map-airstrike-slots{display:grid;grid-template-columns:repeat(auto-fit,minmax(175px,1fr));gap:3px 8px}.paa-map-airstrike-slot{display:flex;align-items:center;gap:4px;min-width:0;font-size:11px}.paa-map-airstrike-slot-number,.paa-map-airstrike-count{flex:none;color:var(--paa-muted);font-size:10px}.paa-map-airstrike-slot .paa-equipment-icon{width:17px;height:17px;flex-basis:17px}.paa-map-airstrike-slot .paa-equipment-icon img{inset:1px;width:13px;height:13px}.paa-map-airstrike-empty{width:17px;text-align:center;color:var(--paa-muted)}.paa-map-airstrike-slot-name{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.paa-airbase-mode{display:inline-flex;align-items:center;gap:3px}.paa-airbase-mode svg{opacity:.8}
.paa-airbase-unit-heading{flex-wrap:wrap}.paa-airbase-metrics{display:inline-flex;align-items:center;gap:9px;margin-left:auto;flex:none}.paa-airbase-air,.paa-airbase-range{display:inline-flex;align-items:center;gap:3px;margin-left:0;white-space:nowrap;font-variant-numeric:tabular-nums}.paa-airbase-range{color:var(--paa-muted)}
.paa-airbase-targets{flex-wrap:wrap}.paa-airbase-targets label{flex:1 1 95px;min-width:0}.paa .paa-airbase-targets .paa-dropdown{flex:1;width:0;min-width:0;text-overflow:ellipsis}.paa-airbase-wave{display:inline-grid;place-items:center;flex:none;width:19px;height:19px;border:1px solid var(--paa-line);border-radius:50%;background:var(--paa-soft);color:var(--paa-accent);font-size:10px;line-height:1;font-variant-numeric:tabular-nums}
.paa-airbase-slots{grid-template-columns:repeat(auto-fit,minmax(min(100%,240px),1fr));column-gap:10px}
.paa button.paa-wb-apply[data-base=true]:not([data-running=true]){width:auto;min-width:112px}
.paa-fleet-target{position:relative;min-width:0}.paa .paa-fleet-target-trigger{display:flex;align-items:center;gap:8px;max-width:132px;text-align:left;white-space:nowrap}.paa-fleet-target-trigger>span:first-child{overflow:hidden;text-overflow:ellipsis}.paa-fleet-target-chevron{flex:none;width:6px;height:6px;border:solid var(--paa-muted);border-width:0 1.5px 1.5px 0;transform:translateY(-2px) rotate(45deg)}.paa-fleet-target-trigger[aria-expanded=true] .paa-fleet-target-chevron{transform:translateY(2px) rotate(225deg)}
.paa-fleet-target-menu{position:absolute;z-index:30;box-sizing:border-box;top:calc(100% + 4px);left:0;display:flex;flex-direction:column;overflow:auto;overscroll-behavior:contain;padding:4px;border:1px solid var(--paa-line);border-radius:7px;background:var(--paa-card);box-shadow:0 8px 24px #0006}.paa .paa-fleet-target-menu>button{width:100%;min-height:32px;padding:5px 8px;border:0;border-radius:4px;background:transparent;color:var(--paa-text);font-size:12px;text-align:left}.paa .paa-fleet-target-menu>button:hover:not(:disabled),.paa .paa-fleet-target-menu>button[aria-selected=true]{background:var(--paa-soft);color:var(--paa-accent)}
.paa-fleet-import{position:relative;flex:none}.paa-fleet-import-menu{position:absolute;top:calc(100% + 4px);left:0;z-index:30;width:208px;max-height:min(240px,60vh);overflow:auto;box-sizing:border-box;padding:4px;border:1px solid var(--paa-line);border-radius:8px;background:var(--paa-card);box-shadow:0 8px 24px #0006}.paa .paa-fleet-import-menu>button{display:flex;align-items:center;justify-content:space-between;gap:12px;width:100%;min-width:0;min-height:34px;padding:5px 9px;border:0;border-radius:5px;background:transparent;color:var(--paa-text);font-size:12px;text-align:left}.paa .paa-fleet-import-menu>button:hover:not(:disabled),.paa .paa-fleet-import-menu>button:focus-visible{background:var(--paa-soft);color:var(--paa-accent)}.paa .paa-fleet-import-menu>button:disabled{opacity:.48}.paa-fleet-import-menu small{color:var(--paa-muted);white-space:nowrap;font-size:11px}
@container(max-width:500px){.paa .paa-fleet-target-trigger{max-width:116px}}
${require('../components/picker_filters_styles')}
${require('../components/ship_picker_styles')}
${require('../components/equipment_picker_styles')}
${require('./airbase_strip_styles')}
`;
