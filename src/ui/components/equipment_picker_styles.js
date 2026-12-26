'use strict';
module.exports=`
.paa-wb-popup[data-picker=equipment]{
  --paa-eq-blue:#235eae;
  box-sizing:border-box;width:762px;height:min(82vh,600px);max-height:82vh;padding:12px;gap:7px;
}
:is(.bp6-dark,.bp5-dark,.bp4-dark,.bp3-dark,[data-theme=dark]) .paa-wb-popup[data-picker=equipment]{--paa-eq-blue:#81baff}
.paa-equipment-picker-head{display:flex;align-items:center;gap:8px;min-width:0}
.paa-equipment-picker-head h3{margin:0;font-size:15px;white-space:nowrap}
.paa-equipment-context{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:var(--paa-muted);font-size:12px}
.paa-equipment-count{margin-left:auto;flex:none;color:var(--paa-muted);font-size:11px;font-variant-numeric:tabular-nums;white-space:nowrap}
.paa .paa-equipment-picker-head>button{margin-left:2px;min-width:27px;min-height:27px;padding:0 4px;font-size:17px;line-height:1}
.paa .paa-equipment-filters :is(input,.paa-dropdown){min-height:33px}
.paa-equipment-table-tools{display:flex;align-items:center;gap:5px;flex-wrap:wrap}
.paa-equipment-group-row{flex:1 1 auto;min-width:0}
.paa .paa-equipment-table-tools .paa-dropdown{min-width:0;min-height:28px;max-width:48%;font-size:12px;text-overflow:ellipsis}
.paa-equipment-table-tools[data-size=wide] .paa-equipment-compact-sort{display:none}
.paa-wb-popup[data-picker=equipment] .paa-equipment-table-scroll{
  flex:1 1 0;min-height:0;overflow:auto;overflow-x:hidden;overscroll-behavior:contain;overflow-anchor:none;
  scrollbar-width:thin;scrollbar-color:var(--paa-muted) transparent;scrollbar-gutter:stable;
  border-block:1px solid var(--paa-line);background:var(--paa-bg);
}
.paa-equipment-table{width:100%;table-layout:fixed;border-collapse:separate;border-spacing:0;font-variant-numeric:tabular-nums}
.paa-equipment-table col:not([data-column=name]){width:67px}
.paa-equipment-table col[data-column=accuracy]{width:103px}
.paa-equipment-table col[data-column=count]{width:54px}
.paa-equipment-table-scroll[data-size=narrow] col:not([data-column=name]){width:58px}
.paa-equipment-table-scroll[data-size=narrow] col[data-column=accuracy]{width:94px}
.paa-equipment-table-scroll[data-size=narrow] col[data-column=count]{width:48px}
.paa-equipment-table thead{position:sticky;top:0;z-index:1;background:var(--paa-card)}
.paa-equipment-table th{box-sizing:border-box;height:34px;padding:0;border-bottom:1px solid var(--paa-line)}
.paa .paa-equipment-table th>button{
  display:flex;align-items:center;justify-content:flex-end;gap:3px;width:100%;height:33px;min-height:0;
  padding:0 10px;border:0;border-radius:0;background:transparent;color:var(--paa-muted);font-size:12px;line-height:1.2;
  white-space:nowrap;
}
.paa .paa-equipment-table th[data-column=name]>button{justify-content:flex-start;padding-left:12px}
.paa .paa-equipment-table th[aria-sort]>button,.paa .paa-equipment-table th>button:hover:not(:disabled){background:var(--paa-soft);color:var(--paa-accent)}
.paa-equipment-sort-arrow{width:9px;flex:none;text-align:center}
.paa-equipment-table th:not([aria-sort]) .paa-equipment-sort-arrow{opacity:.65}
.paa-equipment-table tbody>tr:not(.paa-equipment-spacer){height:44px;background:var(--paa-bg)}
.paa-equipment-table tbody>tr[data-alt]{background:color-mix(in srgb,var(--paa-card) 45%,var(--paa-bg))}
.paa-equipment-table tbody>tr:not([data-unavailable]):not(.paa-equipment-spacer){cursor:pointer}
.paa-equipment-table tbody>tr:not([data-unavailable]):hover,.paa-equipment-table tbody>tr:focus-within{
  background:color-mix(in srgb,var(--paa-soft) 65%,var(--paa-bg));
}
.paa-equipment-table tbody>tr[data-current]{background:var(--paa-soft)}
.paa-equipment-table tbody>tr[data-unavailable]{opacity:.65}
.paa-equipment-table td{box-sizing:border-box;padding:0;border-bottom:1px solid color-mix(in srgb,var(--paa-line) 70%,transparent)}
.paa-equipment-table td[data-column]{text-align:right;padding-inline:3px 7px;white-space:nowrap}
.paa-equipment-table td[data-column=count]{padding-right:17px}
.paa-equipment-table td[data-active-sort]{background:color-mix(in srgb,var(--paa-accent) 6%,transparent)}
.paa-equipment-table td[data-column=accuracy] .paa-equipment-stat-modifiers{min-width:29px}
.paa-equipment-stat-empty{color:var(--paa-muted)}
.paa-equipment-stat-modifiers{display:inline-flex;justify-content:flex-start;min-width:27px;font-size:10px;letter-spacing:-.3px}
.paa-equipment-stat .is-fit-positive,.paa-equipment-stat.is-fit-positive{color:var(--paa-good)}
.paa-equipment-stat .is-fit-negative,.paa-equipment-stat.is-fit-negative{color:var(--paa-bad)}
.paa-equipment-stat.is-blue,.paa-equipment-stat .is-blue,.paa-equipment-picker-foot .is-blue{color:var(--paa-eq-blue);font-weight:600}
.paa-equipment-spacer td{border:0;line-height:0}
.paa .paa-equipment-table .paa-wb-equipment-option{
  display:grid;grid-template-columns:28px minmax(0,1fr);grid-template-rows:28px 15px;gap:0 8px;align-items:center;width:100%;height:43px;min-height:0;
  padding:0 4px 0 8px;border:0;border-radius:0;border-inline-start:2px solid transparent;background:transparent;text-align:left;
}
.paa .paa-equipment-table .paa-wb-equipment-option:is(:hover,:focus-visible){background:transparent}
.paa .paa-equipment-table tr[data-current] .paa-wb-equipment-option{border-inline-start-color:var(--paa-accent)}
.paa-equipment-row-icon{grid-column:1;grid-row:1;width:28px;height:28px;display:grid;place-items:center;background:var(--paa-card);border-radius:6px}
.paa-equipment-row-icon img{width:22px;height:22px;object-fit:contain;pointer-events:none}
.paa-equipment-row-label{display:contents}
.paa-equipment-table .paa-equipment-row-label :is(strong,small){grid-column:2;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;line-height:16px}
.paa-equipment-table .paa-equipment-row-label strong{grid-row:1}.paa-equipment-table .paa-equipment-row-label small{grid-row:2}
.paa-equipment-table .paa-equipment-row-label strong{font-size:13px;font-weight:600}
.paa-equipment-table .paa-equipment-row-label small{margin:0;font-size:11px}
.paa-equipment-row-label small span{margin-inline-start:6px}
.paa-equipment-quality{color:var(--paa-accent)}
.paa-equipment-unknown{color:var(--paa-muted)}
.paa-wb-equipment-current{color:var(--paa-good)}
.paa-equipment-picker-foot{display:flex;align-items:center;justify-content:space-between;gap:4px 8px;flex-wrap:wrap;min-height:30px;font-size:11px;color:var(--paa-muted)}
.paa-equipment-picker-actions{display:flex;gap:5px;margin-inline-start:auto}
.paa .paa-equipment-picker-actions button{min-height:27px;padding:2px 8px;font-size:11px}
.paa-equipment-table-empty{text-align:center;margin:24px 8px}
@media(prefers-reduced-motion:no-preference){
  .paa-wb-popup-shade[data-picker=equipment]{animation:paa-ship-picker-shade .16s ease-out}
  .paa-wb-popup[data-picker=equipment]{animation:paa-ship-picker-enter .18s ease-out}
}
`;
