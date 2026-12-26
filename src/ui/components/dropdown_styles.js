'use strict';
module.exports=`
.paa .paa-dropdown-anchor{display:contents}
.paa .paa-dropdown{display:inline-flex;align-items:center;justify-content:space-between;gap:8px;min-width:0;max-width:100%;text-align:left}
.paa .paa-dropdown>span{min-width:0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.paa .paa-dropdown::after{content:'';flex:none;width:6px;height:6px;margin:-3px 2px 0 0;border:solid currentColor;border-width:0 2px 2px 0;transform:rotate(45deg);opacity:.78}
.paa .paa-dropdown[aria-expanded=true]{border-color:var(--paa-accent);color:var(--paa-accent)}
.paa .paa-dropdown[aria-expanded=true]::after{transform:rotate(225deg);margin-top:3px}
.paa .paa-dropdown-menu{position:fixed;inset:auto;z-index:2147483646;display:block;box-sizing:border-box;margin:0;padding:4px;width:max-content;max-width:calc(100vw - 12px);height:auto;max-height:320px;overflow:auto;overscroll-behavior:contain;scrollbar-width:thin;border:1px solid var(--paa-line);border-radius:7px;background:var(--paa-card);color:var(--paa-text);box-shadow:0 6px 18px #0004;font:inherit;line-height:1.5;text-align:left}
.paa .paa-dropdown-menu>[role=option]{display:block;padding:5px 10px;border-radius:4px;cursor:pointer;white-space:normal;overflow-wrap:anywhere}
.paa .paa-dropdown-menu>[aria-selected=true]{color:var(--paa-accent);font-weight:600}
.paa .paa-dropdown-menu>[aria-disabled=true]{opacity:.5;cursor:default}
.paa .paa-dropdown-menu:not(:hover)>[data-active=true],.paa .paa-dropdown-menu>[aria-disabled=false]:hover{background:var(--paa-soft);color:var(--paa-accent)}
.paa .paa-calendar{width:244px;padding:7px}
.paa .paa-calendar-row{display:flex;align-items:center;justify-content:space-between}
.paa .paa-calendar-days{display:grid;grid-template-columns:repeat(7,1fr);gap:2px;text-align:center;margin:6px 0}
.paa .paa-calendar-days button{padding:0;min-height:26px;border-color:transparent}
.paa .paa-calendar-days button[data-active=true]{border-color:var(--paa-accent)}
.paa .paa-calendar-days button[aria-pressed=true]{color:var(--paa-accent);background:var(--paa-soft)}
`;
