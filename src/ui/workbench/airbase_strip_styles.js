'use strict';
module.exports=`
.paa{--paa-airstrike-highlight:#ffdc8b;--paa-airstrike-ink:#855d0e;--paa-patrol-outline:#e0fff2;--paa-airbase-retreat:#686868;--paa-airbase-rest:#7953a7;--paa-airbase-unknown:#bd4236}
:is(.bp6-dark,.bp5-dark,.bp4-dark,.bp3-dark,[data-theme="dark"]) .paa{--paa-airstrike-ink:#ebc87b;--paa-patrol-outline:#204b40;--paa-airbase-retreat:#b9b9b9;--paa-airbase-rest:#c7a6f5;--paa-airbase-unknown:#ff9689}
.paa-airbase-strips,.paa-airbase-empty{grid-column:1/-1}
.paa-airbase-strips,.paa-airbase-empty{align-items:center;gap:4px 6px;min-width:0}
.paa-airbase-empty{display:flex;flex-wrap:wrap}
.paa-airbase-strips{display:grid;grid-template-columns:max-content minmax(0,1fr)}
.paa-airbase-strip-heading{display:inline-flex;align-items:center;flex:none;gap:7px;color:var(--paa-text);font-size:11px;font-weight:600;line-height:18px;white-space:nowrap}
.paa-airbase-strip-heading>span{transform:translateY(.5px)}
.paa-airbase-strip-heading svg{color:color-mix(in srgb,#d69b3f 55%,var(--paa-text))}
.paa-airbase-units{display:flex;flex-wrap:wrap;gap:4px;min-width:0;margin-inline-start:-3px}
.paa .paa-airbase-strip{--unit-ink:var(--paa-muted);position:relative;display:flex;flex:1 1 64px;flex-wrap:wrap;align-items:center;column-gap:1px;box-sizing:border-box;width:auto;min-width:0;min-height:22px;margin:0;padding:0 6px 0 8px;border:0;border-radius:11px;outline:0;background:var(--paa-bg);color:var(--unit-ink);font:inherit;line-height:1;white-space:nowrap;container:airbase-strip / inline-size}
.paa .paa-airbase-strip::after{content:'';position:absolute;inset:0;z-index:1;pointer-events:none;border-radius:inherit;outline:1px solid var(--paa-line);outline-offset:-1px}
.paa :is(.paa-airbase-strip,.paa-airbase-mode)[data-mode="出击"]{--unit-ink:var(--paa-airstrike-ink)}
.paa :is(.paa-airbase-strip,.paa-airbase-mode)[data-mode="防空"]{--unit-ink:var(--paa-good)}
.paa :is(.paa-airbase-strip,.paa-airbase-mode)[data-mode="退避"]{--unit-ink:var(--paa-airbase-retreat)}
.paa :is(.paa-airbase-strip,.paa-airbase-mode)[data-mode="休息"]{--unit-ink:var(--paa-airbase-rest)}
.paa :is(.paa-airbase-strip,.paa-airbase-mode)[data-mode="状态待确认"]{--unit-ink:var(--paa-airbase-unknown)}
.paa .paa-airbase-strip[data-selected=true]{background:color-mix(in srgb,var(--unit-ink) 12%,var(--paa-bg))}
.paa .paa-airbase-strip:is(:hover,:focus-within,[data-selected=true])::after{outline-color:var(--paa-airstrike-highlight)}
.paa .paa-airbase-strip:focus-visible::after{outline:2px solid var(--paa-airstrike-highlight);outline-offset:1px}
.paa-airbase-unit-label{display:flex;align-items:baseline;gap:4px;font-size:11px;font-weight:600}
.paa-airbase-id{font-variant-numeric:tabular-nums}
.paa-airbase-state{border-left:1px solid color-mix(in srgb,var(--unit-ink) 45%,transparent);padding-left:4px}
.paa-airbase-mini-slot{display:grid;grid-template-rows:minmax(0,1fr);flex:1 1 0;place-items:center;min-width:0;height:22px;color:var(--paa-muted);font-size:11px;line-height:1;container:airbase-slot / inline-size}
.paa .paa-airbase-mini-slot .paa-equipment-icon{display:grid;place-items:center;width:100%;height:100%;min-width:0;border:0;background:transparent;font-size:8px}
.paa .paa-airbase-mini-slot .paa-equipment-icon img{position:static;width:100%;max-width:24px;height:100%;object-fit:contain;background:transparent}
.paa-airbase-mini-slot .paa-equipment-icon-name{display:none}
.paa .paa-airbase-mini-slot .paa-equipment-icon:is(:hover,:focus-visible){border-radius:999px;background:var(--paa-soft)}
@container airbase-slot (min-width:50px){
  .paa .paa-airbase-mini-slot .paa-equipment-icon{grid-template-columns:20px minmax(0,1fr);gap:2px;box-sizing:border-box;padding-inline:1px 2px}
  .paa-airbase-mini-slot .paa-equipment-icon-name{display:block;width:100%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:var(--paa-text);font-size:11px;line-height:1.2;text-align:start}
}
.paa-airbase-mini-slot[data-relocating=true]{border-bottom:1px dotted currentColor}
@container airbase-strip (width > 92px){
  .paa-airbase-unit-label{margin-inline-end:3px}
}
@container airbase-strip (max-width:92px){
  .paa-airbase-unit-label{flex-basis:100%;justify-content:center;margin-block:6px 1px}
}
.paa-airbase-empty{color:var(--paa-muted);font-size:11px}.paa-wb-map-dialog>.paa-airbase-strips{margin-top:6px}
.paa-map-airstrike-marker rect{fill:#302c25;stroke:#f4cb79}
.paa-map-airstrike-marker[data-selected=true] rect{fill:#72501c;stroke:var(--paa-airstrike-highlight)}
.paa .paa-route-preview .paa-map-node circle.paa-map-airstrike-ring{fill:none;stroke:var(--paa-airstrike-highlight);stroke-width:1.5;stroke-dasharray:4 2;vector-effect:non-scaling-stroke;pointer-events:none}
.paa-airstrike-layer{position:absolute;inset:auto;box-sizing:border-box;margin:0;padding:0;border:0;overflow:hidden;background:transparent;pointer-events:none;z-index:4}
.paa-airstrike-layer:popover-open{position:fixed}
.paa-airstrike-layer::backdrop{background:transparent;pointer-events:none}
.paa-airstrike-flight{display:block;width:100%;height:100%;pointer-events:none}
.paa-airstrike-origin{transform:scale(var(--paa-flight-scale,1))}
.paa-airstrike-origin circle{fill:#ffdb89}
.paa-airstrike-track{fill:none;stroke:#ffd475;stroke-width:1.7;stroke-dasharray:4 3;filter:drop-shadow(0 1px 1px #292322)}
.paa-airstrike-plane{fill:#fff0be;stroke:#583b17;stroke-width:1.6;stroke-linejoin:round;paint-order:stroke;transform:rotate(90deg) scale(var(--paa-flight-scale,1))}
.paa-airbase-patrol-ring{fill:none;stroke:#8edbbf;stroke-width:1.3;stroke-dasharray:3 4;filter:drop-shadow(0 1px 1px #163e35)}
.paa-airbase-patrol-orbit{transform-origin:0 0;animation:paa-airbase-patrol 4.5s linear 1}
@keyframes paa-airbase-patrol{from{transform:rotate(0deg)}to{transform:rotate(360deg)}}
.paa-airstrike-layer[data-mode="防空"] .paa-airstrike-plane{fill:var(--paa-good);stroke:var(--paa-patrol-outline);transform:rotate(180deg) scale(var(--paa-flight-scale,1))}
.paa-airstrike-layer[data-mode="防空"] .paa-airstrike-origin circle{fill:#8edbbf}
.paa-airstrike-impact{fill:#ffb84e55;stroke:#fff0be;stroke-width:1.8}
.paa-airstrike-flight text{font-weight:650;fill:#fff0be;stroke:#3c3326;stroke-width:3;paint-order:stroke}
@media(prefers-reduced-motion:reduce){.paa-airstrike-wave,.paa-airstrike-impact{display:none}}
@media(prefers-reduced-motion:reduce){.paa-airbase-patrol-orbit{animation:none;display:none}}
`;
