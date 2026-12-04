'use strict';
const path=require('path'),{pathToFileURL}=require('url');
const source=require('../../../data/sortie/maps/map_common.source.json');

// Top-left of the 40×40 marker on a 1200×720 chart. 6-5 and 7-4 use the
// original icon positions. For 6-4 the Wiki places the shortest ranges near
// the west departure (118,343). Offset the schematic marker above it so the
// fleet start stays legible. Never infer operational radius from this pin.
// https://wikiwiki.jp/kancolle/基地航空隊
const positions=Object.freeze({
  '6-4':Object.freeze({x:82,y:190,schematic:true}),
  '6-5':Object.freeze({x:210,y:274}),
  '7-4':Object.freeze({x:1043,y:406})
});
function airbasePosition(area,layout){
  const marker=positions[area];
  if(layout.real)return marker;
  if(!marker?.schematic)return null;
  const start=layout.nodes.find(node=>node.id==='start');
  return start?{x:Math.max(42,start.x)-20,y:Math.max(50,start.y-70)-20,schematic:true}:null;
}
const airbaseSymbol=Object.freeze({
  image:pathToFileURL(path.join(__dirname,'../../../data/sortie/maps',source.airbaseMarker.image)).href,
  frame:{x:0,y:0,w:source.airbaseMarker.width,h:source.airbaseMarker.height},
  width:source.airbaseMarker.width,height:source.airbaseMarker.height
});
module.exports={positions,airbasePosition,airbaseSymbol};
