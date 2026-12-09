'use strict';
const {canEquip,acceptsOtherSlot}=require('../../domain/fleet/equipment_rules');
const {dedicated}=require('../../domain/combat/installation_attack');
const gun=master=>[1,2,3,38].includes(Number(master?.api_type?.[2]));

// Keep every other ship and every non-ground slot intact. These are candidates,
// not automatic upgrades: the complete route simulation decides whether the
// lost installation power is worth the extra surface firepower.
function variants(store,scheme,inventory,holds=[]){
  const held=new Map((holds||[]).filter(Boolean).map(row=>[row.id,row.keep||{}]));
  const master=id=>store.const.$equips[store.info.equips[id]?.api_slotitem_id];
  const used=new Set(scheme.ships.flatMap(ship=>ship.slots.concat(ship.ex)).filter(id=>id>0));
  const results=[];
  for(const ship of scheme.ships){
    const keep=held.get(ship.id)||{},existing=ship.slots.filter(id=>gun(master(id))).length;
    const replace=ship.slots.map((id,k)=>({id,k})).filter(({id,k})=>!keep[k]&&dedicated(master(id)));
    const maximum=Math.min(2-existing,replace.length);
    for(let count=1;count<=maximum;count++){
      const slots=ship.slots.slice(),reserved=new Set(used);let valid=true;
      for(const {k} of replace.slice(0,count)){
        const choices=inventory.filter(item=>!reserved.has(item.id)&&gun(item.master)&&
          canEquip(store,ship.id,item.id,k)&&(!item.sourceShipId||item.sourceShipId===ship.id||acceptsOtherSlot(store,ship.id,item.id,k)))
          .sort((a,b)=>(Number(b.master.api_houg||0)+Number(b.master.api_houm||0)+Number(store.info.equips[b.id]?.api_level||0)*.15)-
            (Number(a.master.api_houg||0)+Number(a.master.api_houm||0)+Number(store.info.equips[a.id]?.api_level||0)*.15)||a.id-b.id);
        if(!choices.length){valid=false;break;}
        slots[k]=choices[0].id;reserved.add(choices[0].id);
      }
      if(valid)results.push({...scheme,ships:scheme.ships.map(entry=>entry===ship?{...entry,slots}:entry)});
    }
  }
  return results;
}
module.exports={variants};
