'use strict';
// Reserve 300px for the ship, level, status and scrollbar. Each stat needs 40px.
const minWidths=[460,500,540,580,620,660];
module.exports=`
.paa-wb-popup[data-picker=ship]{
  --paa-picker-gap:7px;--ship-cols:minmax(0,1fr) 52px 44px max-content 76px;
  height:min(82vh,640px);max-height:82vh;padding:12px;gap:var(--paa-picker-gap);
  container:ship-picker / inline-size;
}
.paa-wb-popup[data-picker=ship][data-practice=true]{--ship-cols:minmax(0,1fr) 52px max-content 124px}
.paa-ship-tools{display:flex;align-items:center;gap:10px}
.paa-ship-tools .paa-picker-search{padding:0;flex:1}
.paa-ship-lock{display:flex;align-items:center;background:var(--paa-bg);border-radius:7px;padding:2px;gap:1px}
.paa .paa-ship-lock button{min-height:26px;padding:2px 10px;background:none;color:var(--paa-muted);border:0;font-size:12px;white-space:nowrap;border-radius:5px}
.paa .paa-ship-lock button[aria-pressed=true]{color:var(--paa-accent);background:var(--paa-card);font-weight:600;box-shadow:0 1px 3px #15244520}
.paa-wb-popup[data-picker=ship] .paa-picker-toolbar{padding-top:1px}
.paa .paa-wb-popup[data-picker=ship] .paa-picker-group-row{padding-inline:0 13px}
.paa-wb-popup[data-picker=ship] .paa-picker-subcategories{gap:4px}
.paa .paa-wb-popup[data-picker=ship] .paa-picker-subcategories button{padding-inline:9px}
.paa-wb-popup[data-picker=ship] .paa-picker-subcategories[data-classes=true]{
  gap:2px;max-height:min(26vh,170px);overflow:auto;overscroll-behavior:contain;scrollbar-width:thin;flex-shrink:0
}
.paa .paa-wb-popup[data-picker=ship] .paa-picker-subcategories[data-classes=true] button{padding-inline:6px}
.paa .paa-ship-columns,.paa .paa-wb-popup[data-picker=ship] .paa-wb-popup-list>button{
  display:grid;grid-template-columns:var(--ship-cols);align-items:center;text-align:center;width:100%;
  font-variant-numeric:tabular-nums;padding:0;border:0;border-radius:0;
}
.paa .paa-ship-columns{flex:none;border-block:1px solid var(--paa-line);font-size:12px;color:var(--paa-muted);overflow-y:auto;scrollbar-gutter:stable;scrollbar-width:thin}
.paa .paa-ship-columns button{display:flex;align-items:center;justify-content:center;gap:4px;background:none;padding:0 2px;color:inherit;border:0;border-radius:0;white-space:nowrap;font-size:12px}
.paa .paa-ship-columns>button:first-child{justify-content:flex-start;padding-inline-start:12px}
.paa .paa-ship-columns button[aria-pressed=true],.paa .paa-ship-columns button:hover:not(:disabled){background:var(--paa-soft);color:var(--paa-accent)}
.paa .paa-ship-columns button[aria-pressed=false]:not(:hover,:focus-visible) span{visibility:hidden}
.paa .paa-ship-columns button:focus-visible,.paa .paa-wb-popup[data-picker=ship] .paa-wb-popup-list>button:focus-visible{outline-offset:-2px}
.paa-wb-popup[data-picker=ship] .paa-wb-popup-list{
  --ship-step:57px;overflow-anchor:none;flex:1 1 0;min-height:0;margin-top:calc(-1 * var(--paa-picker-gap));overflow:auto;overflow-x:hidden;overscroll-behavior:contain;
  scrollbar-width:thin;scrollbar-gutter:stable;scrollbar-color:var(--paa-muted) transparent;background:var(--paa-bg);
}
/* Match the virtual list ROW_STEP including the gap below each row. */
.paa-wb-popup[data-picker=ship] .paa-wb-popup-list>button{content-visibility:auto;contain-intrinsic-size:auto var(--ship-step)}
.paa .paa-wb-popup[data-picker=ship] .paa-wb-popup-list>button{box-sizing:border-box;overflow:hidden;height:calc(var(--ship-step) - 4px);background:transparent;margin:0 0 4px}
.paa .paa-wb-popup[data-picker=ship] .paa-wb-popup-list>button:nth-of-type(even){background:color-mix(in srgb,var(--paa-card) 52%,var(--paa-bg))}
.paa .paa-wb-popup[data-picker=ship] .paa-wb-popup-list>button:is(:hover,:focus-visible):not(:disabled){background:var(--paa-soft)}
.paa-ship-candidate{display:flex;align-items:center;text-align:left;gap:6px;padding-inline:6px 4px;min-width:0}
.paa-ship-candidate .paa-wb-portrait{flex:none;width:54px;height:35px}
.paa-ship-candidate>span:last-child{min-width:0}
.paa-ship-candidate small{display:block;white-space:nowrap;text-overflow:ellipsis;overflow:hidden}
.paa-ship-candidate strong{display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden;overflow-wrap:anywhere;white-space:normal;font-weight:600;font-size:13px;line-height:16px}
.paa-ship-candidate small,.paa-ship-detail{color:var(--paa-muted);font-size:11px;line-height:16px}
.paa-ship-detail{padding-inline:2px;overflow:hidden;max-height:48px}
.paa-ship-detail>span{display:block;color:var(--paa-accent)}
.paa-ship-level,.paa-ship-cond{font-size:12px}
.paa-wb-popup[data-picker=ship] .paa-muted{padding:14px;text-align:center;font-size:12px}
.paa-ship-attributes{display:grid;grid-auto-flow:column;grid-auto-columns:42px;align-self:stretch;align-items:stretch;font-size:12px}
.paa-ship-attributes>span{display:grid;place-items:center}
.paa-ship-attributes>span[data-active=true]{background:color-mix(in srgb,var(--paa-accent) 8%,transparent);color:var(--paa-accent);font-weight:600}
.paa .paa-ship-columns .paa-ship-attributes button{min-width:0;min-height:0;padding:0}
/* Keep the label centered over the number, including while sorting. */
.paa .paa-ship-columns button{position:relative}
.paa .paa-ship-columns>button:not(:first-child) span,.paa .paa-ship-columns .paa-ship-attributes button span{position:absolute;right:1px;font-size:10px}

.paa-ship-more{display:none;position:relative}
.paa .paa-ship-more button{min-height:25px;padding:0 7px;font-size:12px;background:none;color:var(--paa-accent);border:0;white-space:nowrap}
.paa .paa-ship-more .paa-ship-expand{display:flex;align-items:center;gap:3px;background:var(--paa-soft)}
.paa-ship-options{display:flex;position:absolute;z-index:2;right:0;top:calc(100% + 4px);padding:4px;background:var(--paa-card);border:1px solid var(--paa-line);border-radius:7px;box-shadow:0 3px 10px #0002}
.paa .paa-ship-options button{display:none;color:var(--paa-text)}
.paa .paa-ship-options button:hover{background:var(--paa-soft);color:var(--paa-accent)}
@container ship-picker (width < 700px){
  .paa-wb-popup[data-picker=ship] :is(.paa-ship-columns,.paa-wb-popup-list){--ship-cols:minmax(0,1fr) 48px 40px max-content 64px}
  .paa-wb-popup[data-picker=ship][data-practice=true] :is(.paa-ship-columns,.paa-wb-popup-list){--ship-cols:minmax(0,1fr) 48px max-content 108px}
  .paa-ship-attributes{grid-auto-columns:40px}
  .paa .paa-ship-columns button{gap:1px;font-size:11px}
}
@container ship-picker (${minWidths[0]}px <= width < ${minWidths.at(-1)}px){
  .paa-ship-more{display:block}
}
${minWidths.slice(1).map((width,index)=>`@container ship-picker (width < ${width}px){
  .paa .paa-ship-columns .paa-ship-attributes>[data-rank="${index+5}"],.paa-ship-attributes>span[data-rank="${index+5}"]{display:none}
  .paa .paa-ship-options button[data-rank="${index+5}"]{display:block}
}`).join('\n')}
@container ship-picker (width < ${minWidths[0]}px){
  .paa-ship-attributes{display:none}
  .paa-wb-popup[data-picker=ship] :is(.paa-ship-columns,.paa-wb-popup-list){--ship-cols:minmax(0,1fr) 51px 47px 76px}
  .paa-wb-popup[data-picker=ship][data-practice=true] :is(.paa-ship-columns,.paa-wb-popup-list){--ship-cols:minmax(0,1fr) 51px 122px}
  .paa .paa-ship-lock button{padding-inline:6px;font-size:11px}
  .paa .paa-wb-popup[data-picker=ship] .paa-picker-group-row{gap:0;padding-inline:0 8px}
  .paa .paa-wb-popup[data-picker=ship] .paa-picker-group-row button{padding-inline:2px;font-size:12px}
  .paa .paa-wb-popup[data-picker=ship] .paa-picker-subcategories{gap:2px;padding-inline:4px}
  .paa .paa-wb-popup[data-picker=ship] .paa-picker-subcategories button{padding-inline:5px}
  .paa-ship-candidate{gap:5px;padding-inline-start:4px}
  .paa-ship-candidate .paa-wb-portrait{width:45px;height:30px}
  .paa .paa-ship-columns button{font-size:11px;gap:2px}
}
@container ship-picker (max-width:350px){
  .paa-wb-popup[data-picker=ship] .paa-picker-head{gap:4px}
  .paa-wb-popup[data-picker=ship] .paa-picker-head h3{font-size:14px}
  .paa .paa-wb-popup[data-picker=ship] .paa-picker-group-row button{padding-inline:1px;font-size:11px}
  .paa .paa-wb-popup[data-picker=ship] .paa-picker-subcategories:not([data-classes=true]):has(>button:nth-child(6)){display:grid;grid-template-columns:repeat(3,1fr)}
  .paa .paa-wb-popup[data-picker=ship] .paa-picker-subcategories button{padding-inline:3px}
  .paa-wb-popup[data-picker=ship] :is(.paa-ship-columns,.paa-wb-popup-list){--ship-cols:minmax(0,1fr) 46px 40px 60px}
  .paa-wb-popup[data-picker=ship][data-practice=true] :is(.paa-ship-columns,.paa-wb-popup-list){--ship-cols:minmax(0,1fr) 46px 104px}
  .paa-ship-tools{gap:5px}
  .paa .paa-ship-lock button{padding-inline:4px}
  .paa-ship-candidate strong,.paa-ship-level{font-size:12px}
}
`;
