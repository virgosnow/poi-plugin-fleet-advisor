'use strict';
// Shared ship-card rules are inserted at the original cascade positions.
module.exports={
  base:`.paa-wb-ship,.paa-drag-ghost{border:1px solid var(--paa-line);border-radius:10px;background:var(--paa-bg);color:var(--paa-text);padding:14px 10px 12px;min-width:0;cursor:grab;user-select:none;touch-action:pan-y;transition:border-color .16s,box-shadow .16s,opacity .16s;box-shadow:0 2px 6px #00000009;font-size:12px;box-sizing:border-box}
.paa-wb-ship[data-preselected=true]{border-color:#d6ae50}.paa-wb-preselected{position:absolute;top:-8px;right:63px;transform:translateX(50%);padding:0 4px;background:var(--paa-bg);color:#d6ae50;font-size:12px;font-weight:600;line-height:16px}
.paa-wb-ship[data-preselected=true] button.paa-wb-gear:disabled{opacity:1}
.paa-wb-ship.is-dragging{opacity:.4;box-shadow:inset 0 0 0 2px var(--paa-accent)}.paa-wb-ship.is-drop-target{border-color:var(--paa-accent);box-shadow:0 0 0 3px color-mix(in srgb,var(--paa-accent) 28%,transparent);background:var(--paa-soft)}
.paa-wb-ships.is-ship-dragging,.paa-wb-ships.is-ship-dragging .paa-wb-ship{cursor:grabbing}.paa-wb-ships.is-ship-dragging .paa-wb-ship *{pointer-events:none!important}
.paa-wb-ships>.paa-wb-ship.paa-drag-ghost{position:fixed;inset:auto;margin:0;z-index:2147483000;overflow:visible;border:1px solid var(--paa-accent);pointer-events:none!important}
.paa-drag-ghost,.paa-drag-ghost *{animation:none!important;transition:none!important;pointer-events:none!important}
.paa-drag-ghost .paa-wb-ship-actions>button{display:block}
.paa .paa-wb-mechanism,.paa .paa-wb-mechanism *{cursor:help}
.paa [data-equipment-tooltip-group] :is(.paa-equipment-icon,.paa-equipment-row-icon),.paa [data-equipment-tooltip-group] :is(.paa-equipment-icon,.paa-equipment-row-icon) *{cursor:inherit}
.paa-wb-ship-head{display:flex;align-items:center;gap:6px;min-height:40px;position:relative;flex-wrap:wrap}.paa-wb-portrait{position:relative;width:70px;height:37px;border-radius:5px;overflow:hidden;background:var(--paa-soft);flex-shrink:0;display:grid;place-items:center;color:var(--paa-muted)}.paa-wb-portrait img{position:absolute;width:100%;height:100%;object-fit:cover;left:0;top:0}.paa-wb-identity{flex:1;min-width:80px;line-height:1.5}.paa-wb-identity strong{font-size:13px;display:block}.paa-wb-identity small{font-size:10px;white-space:nowrap;color:var(--paa-muted)}
.paa-wb-portrait,.paa-source-portrait,.paa-practice-training-portrait{isolation:isolate}
.paa-portrait-sparkles{position:absolute;inset:0;z-index:1;pointer-events:none;overflow:hidden;border-radius:inherit;box-shadow:inset 0 0 0 1px #ffe390bb,inset 0 0 7px 1px #ffcf6080}
.paa-portrait-sparkles i{position:absolute;width:clamp(6px,14%,9px);aspect-ratio:1;pointer-events:none;background:radial-gradient(circle,#fff 0%,#fff8bc 12%,#ffe14f 28%,#ffc83199 48%,transparent 72%);filter:drop-shadow(0 0 2px #ffdf6f);opacity:.85}
@media(hover:hover) and (prefers-reduced-motion:no-preference){
  /* 14 steps per 1.4s half-cycle keep the staggered stars on the same 100ms ticks. */
  :where([data-sparkled=true]:hover)>.paa-portrait-sparkles i{animation:paa-portrait-sparkle 2.8s steps(14,end) infinite}
}
.paa-portrait-sparkles i::before,.paa-portrait-sparkles i::after{content:'';position:absolute;top:50%;left:50%;background:#fff9d9;transform:translate(-50%,-50%);border-radius:100%}
.paa-portrait-sparkles i::before{width:1px;height:85%}.paa-portrait-sparkles i::after{width:85%;height:1px}
.paa-portrait-sparkles i:nth-child(1){left:0;top:0;animation-delay:-.2s}.paa-portrait-sparkles i:nth-child(2){left:0;top:43%;width:clamp(5px,11%,7px);animation-delay:-1.2s}.paa-portrait-sparkles i:nth-child(3){left:0;bottom:0;width:clamp(5px,11%,7px);animation-delay:-2s}.paa-portrait-sparkles i:nth-child(4){right:0;top:0;animation-delay:-.8s}.paa-portrait-sparkles i:nth-child(5){right:0;top:45%;width:clamp(5px,11%,7px);animation-delay:-2.4s}
@keyframes paa-portrait-sparkle{0%,100%{opacity:.45;transform:scale(.7)}50%{opacity:1;transform:scale(1)}}
.paa-portrait-smoke{position:absolute;inset:0;z-index:1;border-radius:inherit;pointer-events:none;background:radial-gradient(ellipse at 12% 82%,#121820aa 0,transparent 34%),radial-gradient(ellipse at 39% 100%,#38414a99 0,transparent 46%),radial-gradient(ellipse at 75% 4%,#1c242b66 0,transparent 40%)}
.paa-portrait-damage{position:absolute;z-index:2;right:1px;bottom:1px;pointer-events:none;padding:0 2px;border:1px solid currentColor;border-radius:2px;background:#1a1a1cce;color:#ffdb58;font-size:9px;font-weight:800;line-height:12px;letter-spacing:0;white-space:nowrap;text-shadow:0 1px 1px #000}
.paa-portrait-damage[data-damage=medium]{color:#ffae57}.paa-portrait-damage[data-damage=heavy]{color:#ff7474}
.paa button.paa-wb-replace,.paa button.paa-wb-remove{padding:3px 7px;font-size:12px;min-height:30px;min-width:52px;white-space:nowrap;background:transparent;border:1px solid var(--paa-line);color:var(--paa-text)}.paa button.paa-wb-remove{color:var(--paa-muted);border-color:transparent}.paa button.paa-wb-remove:hover{color:var(--paa-bad);background:color-mix(in srgb,var(--paa-bad) 8%,transparent);border-color:var(--paa-bad)}.paa button.paa-wb-replace:hover{background:var(--paa-soft);border-color:var(--paa-accent)}
.paa-wb-gears{display:grid;grid-template-columns:1fr;gap:3px;margin-top:8px}.paa button.paa-wb-gear,.paa-drag-ghost .paa-wb-gear,.paa .paa-wb-gear-unopened{display:flex;align-items:center;width:100%;min-height:24px;padding:1px 4px;gap:5px;text-align:left;border:1px solid transparent;background:transparent;border-radius:4px;color:var(--paa-text);font-size:11px;overflow:hidden}.paa button.paa-wb-gear:hover{background:var(--paa-soft)}.paa-wb-gear .paa-equipment-icon{width:20px;height:20px;flex-shrink:0}.paa-wb-gear .paa-equipment-icon img{inset:0;width:16px;height:16px;max-height:100%;margin:auto}.paa .paa-wb-gear-unopened{color:var(--paa-muted);cursor:default;opacity:.65}.paa-wb-lock-icon svg{width:70%;height:70%}.paa-wb-slot-label{font-size:10px;color:var(--paa-muted);width:12px;text-align:center;flex-shrink:0}.paa-wb-gear-name{flex:0 1 auto;min-width:0;margin-right:auto;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.paa-wb-gear-empty{color:var(--paa-muted);width:20px;flex:0 0 24px;text-align:center}.paa-wb-kept{margin-left:auto;color:var(--paa-accent);font-size:10px}
`,
  layout:`.paa-wb-ship-head{display:grid;grid-template-columns:64px minmax(0,1fr) max-content;grid-template-rows:37px;gap:0 7px;min-height:37px}.paa-wb-ship-head>.paa-wb-portrait{width:64px;grid-column:1;grid-row:1}.paa-wb-identity{grid-column:2;grid-row:1;min-width:0}.paa-wb-identity strong{white-space:nowrap;text-overflow:ellipsis;overflow:hidden}.paa-wb-identity small{white-space:nowrap;line-height:1.4;display:block;overflow:hidden;text-overflow:ellipsis}`,
  actions:`.paa-wb-ship{position:relative;display:flex;flex-direction:column}.paa-wb-ship-actions{grid-column:3;grid-row:1;display:flex;flex-direction:row;gap:2px}.paa-wb-ship-actions>button{flex:none}
`,
  portrait:`.paa .paa-wb-ship button.paa-fleet-portrait-toggle{width:64px;height:37px;min-height:0;padding:0;border:0;border-radius:5px;background:var(--paa-soft);box-shadow:none}
.paa .paa-wb-ship button.paa-fleet-portrait-toggle:hover:not(:disabled){box-shadow:0 0 0 1px var(--paa-accent)}
.paa .paa-wb-ship button.paa-fleet-portrait-toggle:disabled{opacity:1;cursor:default}
`,
  stats:`.paa-fleet-ship-stats{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:4px 10px;margin:2px 0 0;padding:6px 0 0;border-top:1px solid var(--paa-line)}.paa-fleet-ship-stats>div{display:grid;grid-template-columns:58px minmax(0,1fr);align-items:center;gap:8px;padding:3px 6px;background:var(--paa-soft);border-radius:3px;color:var(--paa-muted);min-width:0}.paa-fleet-ship-stats dt{margin:0;font-weight:400;font-size:11px;line-height:18px}.paa-fleet-ship-stats dd{margin:0;padding-left:8px;min-width:30px;border-left:1px solid transparent;color:var(--paa-text);text-align:left;font-size:11px;line-height:18px;font-variant-numeric:tabular-nums}
.paa-fleet-ship-stats dt{position:relative;display:flex;align-items:center;gap:4px;min-width:0;white-space:nowrap}
/* Reserve two characters for every label when centering the separator, so
   the single-character luck label shares the other rows' divider position. */
.paa-fleet-ship-stats dt::after{content:'';position:absolute;left:calc(50% + 1em + 13px);top:50%;width:1px;height:14px;transform:translate(-50%,-50%);background:var(--paa-muted);opacity:.6;pointer-events:none}
.paa-fleet-ship-stats dd{display:grid;grid-template-columns:3ch max-content;justify-content:start;white-space:nowrap}.paa-fleet-stat-contribution[data-tone=positive]{color:var(--paa-good)}.paa-fleet-stat-contribution[data-tone=negative]{color:var(--paa-bad)}
@container paa-ship-card (max-width:300px){
 .paa .paa-workbench[data-kind] .paa-wb-ship .paa-fleet-ship-stats>div{grid-template-columns:42px minmax(0,1fr)}
 .paa .paa-workbench[data-kind] .paa-wb-ship .paa-fleet-stat-contribution{letter-spacing:-.3px}
}
@container paa-ship-card (max-width:260px){
 .paa .paa-workbench[data-kind] .paa-wb-ship .paa-fleet-ship-stats>div{grid-template-columns:41px minmax(0,1fr)}
}
@container paa-ship-card (max-width:228px){
 .paa .paa-workbench[data-kind] .paa-wb-ship .paa-fleet-ship-stats{column-gap:2px}
 .paa .paa-workbench[data-kind] .paa-wb-ship .paa-fleet-ship-stats>div{grid-template-columns:27px minmax(0,1fr);gap:2px;padding-inline:2px}
 .paa .paa-workbench[data-kind] .paa-wb-ship .paa-fleet-ship-stats dt .paa-stat-icon{display:none}
 .paa .paa-workbench[data-kind] .paa-wb-ship .paa-fleet-ship-stats :is(dt,dd){font-size:10px}
 .paa .paa-workbench[data-kind] .paa-wb-ship .paa-fleet-ship-stats dd{padding-left:2px}
 .paa .paa-workbench[data-kind] .paa-wb-ship .paa-fleet-ship-stats dt::after{left:calc(50% + 1em + 2.5px)}
}
@container paa-ship-card (max-width:190px){
 .paa .paa-workbench[data-kind] .paa-wb-ship .paa-fleet-ship-stats>div{grid-template-columns:23px minmax(0,1fr);gap:1px;padding-inline:1px}
 .paa .paa-workbench[data-kind] .paa-wb-ship .paa-fleet-ship-stats dd{padding-left:1px;font-size:9px}
 .paa .paa-workbench[data-kind] .paa-wb-ship .paa-fleet-ship-stats dt::after{left:calc(50% + 1em + 1.5px)}
 .paa .paa-workbench[data-kind] .paa-wb-ship .paa-fleet-stat-contribution{letter-spacing:-.65px}
}
`,
  grid:`.paa-wb-ships{position:relative;display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px}
`,
  identity:`.paa-wb-identity small{font-size:11px}`,
  subgrid:`@supports(grid-template-rows:subgrid){.paa-wb-ships>.paa-wb-ship{display:grid;grid-row:span 3;grid-template-rows:subgrid;row-gap:0}.paa-wb-ships>.paa-wb-empty{grid-row:span 3}.paa-wb-ship-head,.paa-wb-gears{align-self:start}}`,
  readonlyGear:`.paa-current-status .paa-wb-gear{display:flex;align-items:center;gap:5px;min-width:0;width:100%;min-height:24px;padding:1px 4px;border:1px solid transparent;border-radius:4px;font-size:11px;color:var(--paa-text);cursor:default;overflow:hidden}.paa-current-status .paa-wb-gear:hover{background:transparent}.paa-current-status .paa-wb-gear:focus-visible{outline:1px solid var(--paa-accent);outline-offset:1px}`,
};
