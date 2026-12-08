'use strict';
const {canEquip,acceptsOtherSlot}=require('../../domain/fleet/equipment_rules');
const {equipmentForFleet}=require('./equipment_borrowing');
const draftFleet=require('../../application/draft_fleet');
const {scoutAlternatives}=require('./boss_scout');

// Optional reference outfits. These are equipment master IDs, resolved from
// the current allowed inventory. The last item on each ship is its expansion.
const yamato=['大和改二重',[468,300,116,471,101,142]];
const musashi=['武蔵改二',[128,128,216,116,124,142]];
const asashio=['朝潮改二丁',[313,572,149,129]];
const layouts=[
  {name:'mogami',ships:[yamato,musashi,['最上改二特',[520,520,41,239,129]],
    ['矢矧改二乙',[407,139,41,118,129]],['時雨改二',[296,509,47,129]],asashio]},
  {name:'suzuya',ships:[yamato,musashi,['鈴谷改二',[520,520,118,410,129]],
    ['矢矧改二乙',[407,139,41,80,129]],['時雨改二',[296,509,149,129]],asashio]}
];

function referenceFits(store,ctx,inventory,args){
  const fits=[];
  const imported=draftFleet.importFleet(store,ctx.fleet);
  if(imported.status==='ready'){
    const current=draftFleet.scheme(imported.slots,ctx.fleet),rows=current.ships.map(s=>ctx.byId.get(s.id));
    if(rows.every(r=>r?.available)&&rows.some(r=>r.name==='最上改二特')&&
      ctx.fixed.every(id=>rows.some(r=>r.id===id))){
      const ship=rows.find(r=>r.name==='武蔵改二');
      if(ship){
        fits.push({name:'equipped',scheme:current});
        const fighters=equipmentForFleet(inventory,rows,args.automaticFilters).filter(i=>i.master.api_type[2]===45);
        for(const scheme of scoutAlternatives(store,current,fighters,args.heldSlots||[],ship.id))
          fits.push({name:'equipped-musashi-fighter',scheme});
      }
    }
  }
  for(const layout of layouts){
    const rows=layout.ships.map(([name])=>ctx.roster.filter(r=>r.name===name)
      .sort((a,b)=>Number(ctx.fixed.includes(b.id))-Number(ctx.fixed.includes(a.id))||b.power-a.power)[0]);
    if(rows.some(r=>!r)||ctx.fixed.some(id=>!rows.some(r=>r.id===id)))continue;
    const stock=equipmentForFleet(inventory,rows,args.automaticFilters),used=new Set();
    const ships=rows.map((row,i)=>{
      const ids=layout.ships[i][1],ship=store.info.ships[row.id];
      const slots=ids.map((mid,k)=>{
        const slot=k===ids.length-1?'ex':k,current=slot==='ex'?ship.api_slot_ex:ship.api_slot[k];
        const choices=stock.filter(item=>item.master.api_id===mid&&!used.has(item.id)&&canEquip(store,row.id,item.id,slot)&&
          (!item.sourceShipId||item.sourceShipId===row.id||acceptsOtherSlot(store,row.id,item.id,slot)));
        const quality=id=>(store.info.equips[id]?.api_level||0)+(store.info.equips[id]?.api_alv||0);
        choices.sort((a,b)=>Number(b.id===current)-Number(a.id===current)||quality(b.id)-quality(a.id)||a.id-b.id);
        const item=choices[0];if(!item)return -1;
        used.add(item.id);return item.id;
      });
      const ex=slots.pop();return {id:row.id,slots,ex};
    });
    if(ships.some(ship=>ship.ex<0||ship.slots.includes(-1)))continue;
    fits.push({name:layout.name,scheme:{fleet:ctx.fleet,ships}});
  }
  return fits;
}

module.exports={referenceFits};
