'use strict';
module.exports=`
.paa-wb-popup:is([data-picker=ship],[data-picker=equipment]){box-sizing:border-box;width:762px}
.paa-picker-head{display:flex;align-items:center;gap:8px;min-width:0}
.paa-picker-head h3{margin:0;font-size:15px;white-space:nowrap}
.paa-equipment-count,.paa-ship-picker-count{margin-left:auto;flex:none;color:var(--paa-muted);font-size:11px;font-variant-numeric:tabular-nums;white-space:nowrap}
.paa-picker-toolbar{display:flex;justify-content:space-between;align-items:center;gap:6px 16px;border-bottom:1px solid var(--paa-line)}
.paa-picker-toolbar[data-compact=true]{flex-direction:column-reverse;align-items:stretch}
.paa-picker-search{position:relative;display:flex;align-items:center;gap:5px;min-width:0;padding-bottom:6px}
.paa-picker-search>svg{position:absolute;left:9px;color:var(--paa-muted);pointer-events:none}
.paa .paa-picker-search input{width:185px;flex:1;min-width:0;height:30px;min-height:0;padding:0 8px 0 30px;font-size:12px;background:var(--paa-bg);border-color:transparent}
.paa .paa-picker-search input:focus{outline:none;border-color:color-mix(in srgb,var(--paa-accent) 48%,var(--paa-line))}
.paa :is(.paa-picker-head,.paa-picker-search)>button{display:grid;place-items:center;width:29px;height:29px;min-height:0;flex:none;background:none;border:0;color:var(--paa-muted);padding:0;font-size:19px;line-height:1}
.paa .paa-picker-search>button[aria-expanded=true]{color:var(--paa-accent);background:var(--paa-soft)}
.paa-picker-group-row,.paa-picker-subcategories,.paa-equipment-settings{display:flex;align-items:center;flex-wrap:wrap;gap:4px}
.paa-picker-group-row{gap:0 2px;align-self:stretch;flex-wrap:nowrap;padding-right:6px}
.paa-picker-toolbar[data-compact=true] .paa-picker-group-row{padding-inline:6px 13px}
.paa :is(.paa-picker-group-row,.paa-picker-subcategories) button{min-height:0;padding:0 2px;border:none;background:none;color:var(--paa-muted);white-space:nowrap}
.paa .paa-picker-group-row button{align-self:stretch;min-height:32px;padding-inline:15px;position:relative;font-size:13px;font-weight:500;border-radius:9px 9px 0 0}
.paa .paa-picker-toolbar[data-compact=true] .paa-picker-group-row button{flex:1 0 auto;padding-inline:4px}
.paa .paa-picker-group-row button[aria-pressed=true]{color:var(--paa-accent);font-weight:650}
.paa-picker-group-row button[aria-pressed=true]::before{content:'';position:absolute;left:50%;top:0;transform:translateX(-50%);width:22px;height:2px;border-radius:2px;background:currentColor;pointer-events:none}
/* Join the active tab to its own filters without adding a second divider. */
.paa-picker-toolbar:has(+ .paa-picker-subcategories){border-bottom:0}
.paa-picker-toolbar:has(+ .paa-picker-subcategories) .paa-picker-group-row button[aria-pressed=true]{background:var(--paa-soft)}
.paa-picker-toolbar:has(+ .paa-picker-subcategories) .paa-picker-group-row button[aria-pressed=true]::after{
  content:'';position:absolute;inset:auto -6px 0;height:6px;pointer-events:none;
  background:radial-gradient(circle at top left,transparent 5.5px,var(--paa-soft) 6px) left/6px 6px no-repeat,
             radial-gradient(circle at top right,transparent 5.5px,var(--paa-soft) 6px) right/6px 6px no-repeat;
}
.paa-picker-subcategories{--picker-inset:10px;margin-top:calc(-1 * var(--paa-picker-gap));padding:5px 7px;background:var(--paa-soft);border-radius:9px}
.paa .paa-picker-subcategories button{font-size:12px;padding:3px var(--picker-inset);line-height:19px;border-radius:6px;color:color-mix(in srgb,var(--paa-muted) 55%,var(--paa-text))}
.paa-picker-subcategories[data-tight=false] button:first-child{position:relative;margin-right:11px}
.paa-picker-subcategories[data-tight=false] button:first-child::after{content:'';position:absolute;right:-8px;top:6px;height:13px;width:1px;background:color-mix(in srgb,var(--paa-muted) 24%,transparent)}
.paa-picker-toolbar[data-compact=true]+.paa-picker-subcategories{--picker-inset:6px}
.paa-picker-toolbar[data-compact=true]+.paa-picker-subcategories:has(>button:nth-child(6)){--picker-inset:3px}
.paa-picker-subcategories[data-tight=true]:has(>button:nth-child(5)){--picker-inset:2px;gap:2px;padding-inline:4px;justify-content:space-evenly}
.paa-picker-subcategories[data-tight=true]:has(>button:nth-child(6)){display:grid;grid-template-columns:repeat(3,1fr)}
.paa .paa-picker-subcategories button[aria-pressed=false]:hover:not(:disabled){background:var(--paa-card);color:var(--paa-accent)}
.paa .paa-picker-subcategories button[aria-pressed=true]{background:var(--paa-accent);color:var(--paa-card);font-weight:600}
.paa :is(.paa-picker-group-row,.paa-picker-subcategories) button:focus-visible{outline-offset:0}
@media(prefers-reduced-motion:no-preference){
  .paa .paa-picker-subcategories button{transition:background-color .12s ease,color .12s ease}
}
`;
