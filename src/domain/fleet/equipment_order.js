'use strict';
const {ownedShipMaster}=require('./owned_ship_master');
const R=require('./equipment_rules');
const {snapshotMemo}=require('./equipment_planner');
const {isPropulsion}=require('./fleet_metrics');
// A–I are display priorities, independent of the game's picker categories.
// Within each row, equivalent types share a rank and keep their input order.
const surfaceRanks=new Map([
  [[22]],                                  // A midget submarines
  [[1],[2],[3,38]],                        // B main guns, including high-angle mains
  [[5,32],[19],[18]],                      // C torpedoes, AP, Type 3
  [[4,95],[36],[21]],                      // D secondary guns, AA directors, machine guns
  [[14,40],[15]],                          // E sonar, depth weapons
  [[12],[13,93],[51]],                     // F radars
  [[24],[46],[37],[30],[50],[52]],         // G landing, ground attack and cargo
  [[29,42],[33],[20],[39],[54]],           // H tactical support
  [[23],[16,27,28],[43],[44],[34],[31]]    // I protection and logistics
].flat().flatMap((types,rank)=>types.map(type=>[type,rank])));
const strikeTypes=new Set([7,8,11,57,58]);
const capacityTypes=new Set([6,7,8,11,45,56,57,58]);
function aircraftCategories(store,rules){
  return snapshotMemo(store,'aircraftOrderingTypes',rules,()=>new Set([1,2,3,12].flatMap(c=>R.categoryTypes(c,rules))));
}
function equipmentOwners(store){
  return snapshotMemo(store,'equipmentOrderingOwners',0,()=>{
    const owners=new Map();
    for(const [sid,ship]of Object.entries(store.info.ships))for(const id of (ship.api_slot||[]).concat(ship.api_slot_ex))
      if(id>0)owners.set(id,Number(sid));
    return owners;
  });
}
// Compare positions using the SAME instances. Only accept capacity gains;
// no other aircraft may lose capacity. Reconnaissance/unknown aircraft and
// carrier first-slot strike proficiency retain their original positions.
function orderAircraftSlots(store,scheme,heldSlots=[]){
  const held=new Map(heldSlots.filter(Boolean).map(e=>[e.id,e.keep||{}]));
  const rules=R.tables(store);
  let aircraftTypes;
  let changed=false;
  const ships=scheme.ships.map(entry=>{
    if(!entry.slots)return entry;
    const ship=store.info.ships[entry.id],sm=ownedShipMaster(store,ship),locks=held.get(entry.id)||{};
    const master=id=>store.const.$equips[store.info.equips[id]?.api_slotitem_id];
    const type=id=>Number(master(id)?.api_type?.[2]);
    if(!entry.slots.some(id=>capacityTypes.has(type(id))))return entry;
    const capacity=k=>Number(sm.api_maxeq?.[k]??ship.api_onslot?.[k]);
    const carrier=[7,11,18].includes(Number(sm.api_stype));
    const aircraft=id=>{
      if(!master(id))return false;
      aircraftTypes||=aircraftCategories(store,rules);
      return aircraftTypes.has(R.filterType(master(id),rules));
    };
    const movable=entry.slots.map((id,k)=>({id,k})).filter(p=>!locks[p.k]&&
      !(carrier&&p.k===0&&strikeTypes.has(type(p.id)))&&
      !(aircraft(p.id)&&!capacityTypes.has(type(p.id))));
    const planes=movable.filter(p=>capacityTypes.has(type(p.id))&&Number.isFinite(capacity(p.k)))
      .sort((a,b)=>Number(!strikeTypes.has(type(a.id)))-Number(!strikeTypes.has(type(b.id)))||
        capacity(b.k)-capacity(a.k)||a.k-b.k);
    if(!planes.length||!planes.some(p=>movable.some(q=>!capacityTypes.has(type(q.id))&&capacity(q.k)>capacity(p.k))))return entry;
    const key=JSON.stringify([entry.id,entry.slots,entry.ex,locks]);
    const ordered=snapshotMemo(store,'aircraftSlotOrder',key,()=>{
      const owners=equipmentOwners(store),positions=movable.map(p=>p.k),slots=entry.slots.slice();
      const legal=(p,k)=>{
        if(p.id<=0)return true;
        if(capacityTypes.has(type(p.id))&&(!Number.isFinite(capacity(k))||capacity(k)<=0||capacity(k)<capacity(p.k)))return false;
        if(k===p.k)return true;
        try{return R.canEquip(store,entry.id,p.id,k)&&
          (!owners.has(p.id)||owners.get(p.id)===entry.id||R.acceptsOtherSlot(store,entry.id,p.id,k));}catch(_){return false;}
      };
      let best=entry.slots,bestCaps=planes.map(p=>capacity(p.k)),bestMoves=0;
      const assign=(i,used)=>{
        if(i===positions.length){
          if(slots.some((id,k)=>id<=0&&!locks[k]&&slots.slice(k+1).some(id=>id>0)))return;
          const caps=planes.map(p=>capacity(slots.indexOf(p.id))),moves=slots.filter((id,k)=>id!==entry.slots[k]).length;
          const first=caps.findIndex((n,k)=>n!==bestCaps[k]);
          if(first>=0?caps[first]>bestCaps[first]:moves<bestMoves){best=slots.slice();bestCaps=caps;bestMoves=moves;}
          return;
        }
        const k=positions[i];
        for(let j=0;j<movable.length;j++)if(!(used&(1<<j))&&legal(movable[j],k)){
          slots[k]=movable[j].id;assign(i+1,used|(1<<j));
        }
      };
      assign(0,0);return best.slice();
    });
    if(ordered.every((id,k)=>id===entry.slots[k]))return entry;
    changed=true;return {...entry,slots:ordered.slice()};
  });
  return changed?{...scheme,ships}:scheme;
}
function isScout(master){
  const type=master?.api_type?.[2];
  return type===9||type===94||type===10&&master.api_type[3]===50;
}
// Reconnaissance needs a positive slot, but does not benefit from its size.
// Fixed firepower equipment can use zero-plane slots. Only move utility down
// into smaller slots (later slots on a capacity tie): the displaced aircraft
// gains or retains capacity, never weakening fighter cover or strike capacity.
function orderCarrierUtility(store,scheme,heldSlots=[]){
  const held=new Map(heldSlots.filter(Boolean).map(e=>[e.id,e.keep||{}]));
  let changed=false;
  const ships=scheme.ships.map(entry=>{
    const ship=store.info.ships[entry.id],master=ownedShipMaster(store,ship),stype=Number(master.api_stype);
    if(![7,10,11,18].includes(stype)||!entry.slots)return entry;
    const equipment=id=>store.const.$equips[store.info.equips[id]?.api_slotitem_id];
    const type=id=>Number(equipment(id)?.api_type?.[2]);
    // A carrier gun is a firepower stat stick; a battleship's main battery
    // remains primary armament and follows ordinary category ordering.
    const rank=id=>type(id)===35||stype!==10&&[1,2,3,4].includes(type(id))?0:isScout(equipment(id))?1:2;
    if(!entry.slots.some(id=>rank(id)<2))return entry;
    const slots=entry.slots.slice(),locks={...(held.get(entry.id)||{})};
    // The utility pass runs before aircraft ordering. Protect the same
    // carrier leader here so a scout/crew swap cannot bypass that safeguard.
    if(stype!==10&&strikeTypes.has(type(slots[0])))locks[0]=true;
    const capacity=k=>Number(ship.api_onslot?.[k]??master.api_maxeq?.[k]??0);
    const legal=(id,k)=>{
      if(id<=0)return true;
      if((rank(id)===1||capacityTypes.has(type(id)))&&capacity(k)<=0)return false;
      try{return R.canEquip(store,entry.id,id,k)&&R.acceptsOtherSlot(store,entry.id,id,k);}catch(_){return false;}
    };
    let moved=false;
    for(const to of slots.map((_,k)=>k).sort((a,b)=>capacity(a)-capacity(b)||b-a)){
      if(locks[to]||rank(slots[to])===0||stype===10&&[1,2,3,4].includes(type(slots[to])))continue;
      const from=slots.map((id,k)=>({id,k})).filter(p=>!locks[p.k]&&
        (capacity(p.k)>capacity(to)||capacity(p.k)===capacity(to)&&p.k<to)&&
        rank(p.id)<rank(slots[to])&&legal(p.id,to)&&legal(slots[to],p.k)&&
        // Swapping with an empty slot must not introduce a compacted gap.
        !(slots[to]<=0&&(to>p.k||slots.slice(p.k+1).some(id=>id>0))))
        .sort((a,b)=>rank(a.id)-rank(b.id)||capacity(b.k)-capacity(a.k)||a.k-b.k)[0]?.k;
      if(from===undefined)continue;
      [slots[from],slots[to]]=[slots[to],slots[from]];moved=true;
    }
    if(!moved)return entry;
    changed=true;return {...entry,slots};
  });
  return changed?{...scheme,ships}:scheme;
}
// First improve aircraft capacity, then category-sort the remaining equipment.
// Carrier utility retains its own ordering, never category sorting.
// Expansion and manually held slots (including empty slots) never participate.
function orderEquipment(store,scheme,heldSlots=[]){
  scheme=orderAircraftSlots(store,orderCarrierUtility(store,scheme,heldSlots),heldSlots);
  return orderSurfaceSlots(store,scheme,heldSlots,false);
}
// Only reconsider aircraft that interrupt a group. Match both the owned
// hull's capacity (including hangar upgrades) and the remaining planes.
function resolveAircraftTies(store,entry,gear,keep,carrier,ship,hull){
  const max=hull.api_maxeq,now=ship.api_onslot;
  if(!max||!now||gear.length<3)return gear;
  const same=(a,b)=>a.group!=null&&a.group===b.group;
  const tied=(i,k)=>max[i]>0&&now[i]>0&&max[i]===max[k]&&now[i]===now[k];
  // Count only interruptions by planes. Guns between two aircraft are
  // not a reason to move either aircraft.
  const splits=(row,record)=>row.reduce((n,p,i)=>{
    for(let j=i+1;j<row.length;j++){
      if(same(p,row[j])){
        if(j>i+1)record?.push([p,row[j]]);
        return n+Number(j>i+1);
      }
      if(!row[j].plane)break;
    }
    return n;
  },0);
  const interrupted=[];
  const initial=splits(gear,interrupted);
  if(!initial)return gear;
  if(!gear.some((p,i)=>p.plane&&!keep[i]&&gear.some((q,k)=>i!==k&&!keep[k]&&!q.anchor&&tied(i,k))))return gear;
  // Keep the relative order of surface gear and of strike aircraft.
  // No slot outside an equal-capacity tie can be used by a moving plane.
  const legal=gear.map((p,i)=>gear.map((_,k)=>{
    if(i===k)return true;
    if(keep[i]||keep[k]||p.anchor||gear[k].anchor||carrier&&(i===0||k===0)&&p.strike)return false;
    if(p.plane&&!tied(i,k))return false;
    try{return R.canEquip(store,entry.id,p.id,k)&&R.acceptsOtherSlot(store,entry.id,p.id,k);}
    catch(_){return false;}
  }));
  const trial=gear.slice();
  let best=gear,bestSplits=initial,bestMoves=0,bestScout=-1;
  function assign(k,used,moves){
    if(k===gear.length){
      const count=splits(trial);
      if(count>=initial||count>bestSplits)return;
      if(!interrupted.some(([a,b])=>trial.indexOf(b)===trial.indexOf(a)+1))return;
      const position=trial.reduce((n,p,i)=>n+(p.scout?i:0),0);
      if(count<bestSplits||position>bestScout||position===bestScout&&moves<bestMoves){
        best=trial.slice();bestSplits=count;bestScout=position;bestMoves=moves;
      }
      return;
    }
    let surface=false,strike=false;
    for(let i=0;i<gear.length;i++){
      if(used&(1<<i))continue;
      const p=gear[i];
      if(!p.plane&&surface||p.strike&&strike)continue;
      if(!p.plane)surface=true;
      if(p.strike)strike=true;
      if(!legal[i][k])continue;
      trial[k]=p;
      assign(k+1,used|(1<<i),moves+Number(i!==k));
    }
  }
  assign(0,0,0);
  return best;
}
function orderSurfaceSlots(store,scheme,heldSlots,final){
  const rules=R.tables(store),aircraft=aircraftCategories(store,rules);
  let changed=false;
  const ships=scheme.ships.map(entry=>{
    if(!entry.slots)return entry;
    const ship=store.info.ships[entry.id],hull=ownedShipMaster(store,ship);
    const carrier=[7,11,18].includes(Number(hull.api_stype));
    const keep=heldSlots.find(h=>h?.id===entry.id)?.keep||{};
    const capacity=k=>Number(ship.api_onslot?.[k]??hull.api_maxeq?.[k]??0);
    const gear=entry.slots.map((id,k)=>{
      const item=store.info.equips[id],m=store.const.$equips[item?.api_slotitem_id];
      const scout=isScout(m),type=m?.api_type?.[2];
      const plane=m&&aircraft.has(R.filterType(m,rules));
      const anchor=!m||type===35||isPropulsion(item?.api_slotitem_id);
      const fixed=carrier||keep[k]||type===35||final&&anchor||id>0&&!m||plane&&!scout;
      const group=plane?'air'+type:surfaceRanks.get(type);
      return {id,k,scout,fixed,plane,anchor,group,strike:strikeTypes.has(type),rank:m?surfaceRanks.get(type)??surfaceRanks.size:Infinity};
    });
    const ordered=sortSurfaceGear(store,entry,gear,keep,capacity);
    const best=resolveAircraftTies(store,entry,ordered,keep,carrier,ship,hull);
    if(best.every((p,k)=>p.id===entry.slots[k]))return entry;
    changed=true;return {...entry,slots:best.map(p=>p.id)};
  });
  return changed?{...scheme,ships}:scheme;
}
// Visit legal assignments in category order. Backtrack if filling an early
// slot would strand the only gear eligible for a restricted later slot.
function sortSurfaceGear(store,entry,gear,keep,capacity){
  const free=gear.filter(p=>!p.fixed);
  if(free.length<2)return gear;
  const sorted=free.slice().sort((a,b)=>a.rank-b.rank||a.k-b.k);
  const scout=free.some(p=>p.scout);
  if(!scout&&sorted.every((p,i)=>p===free[i]))return gear;
  const legal=free.map(({k})=>sorted.filter(p=>{
    if(p.id<=0)return true;
    if(p.scout&&!(capacity(k)>0))return false;
    if(p.k===k)return true;
    try{return R.canEquip(store,entry.id,p.id,k)&&R.acceptsOtherSlot(store,entry.id,p.id,k);}
    catch(_){return false;}
  }));
  const trial=gear.slice();
  let best=null,bestSize=Infinity,bestPosition=-1;
  function assign(i,used,size,position){
    if(size>bestSize)return;
    if(i===free.length){
      // A smaller or later scout slot cannot leave a gap before it.
      if(trial.some((p,k)=>p.id<=0&&!keep[k]&&trial.slice(k+1).some(q=>q.id>0)))return;
      if(size===bestSize){
        if(position<=bestPosition)return;
        const previous=best.filter(p=>!p.scout);
        if(trial.filter(p=>!p.scout).some((p,i)=>p!==previous[i]))return;
      }
      best=trial.slice();bestSize=size;bestPosition=position;
      return;
    }
    const k=free[i].k;
    for(const p of legal[i]){
      if(used&(1<<p.k))continue;
      trial[k]=p;
      assign(i+1,used|(1<<p.k),size+(p.scout?capacity(k):0),position+(p.scout?k:0));
      if(best&&!scout)return;
    }
  }
  assign(0,0,0,0);
  return best||gear;
}
// Apply only to the finished outfit. Search and simulation may have used
// the equipped order or moved a boiler to make a restricted slot legal.
function orderPropulsion(store,scheme,heldSlots=[]){
  const engine=id=>id>0&&isPropulsion(store.info.equips[id]?.api_slotitem_id);
  const rules=R.tables(store);
  let changed=false;
  const ships=scheme.ships.map(entry=>{
    if(!entry.slots?.some(engine))return entry;
    const keep=heldSlots.find(h=>h?.id===entry.id)?.keep||{};
    const ship=store.info.ships[entry.id],n=entry.slots.length;
    const original=entry.slots.concat(entry.ex??ship.api_slot_ex);
    const indices=[];
    for(let k=0;k<=n;k++){
      if(keep[k===n?'ex':k])continue;
      if(k===n&&(!(ship.api_slot_ex===-1||ship.api_slot_ex>0)||engine(original[k])))continue;
      const id=original[k],master=store.const.$equips[store.info.equips[id]?.api_slotitem_id];
      if(id>0&&(!master||[1,2,3,12].some(c=>R.acceptsCategory(master,c,rules))))continue;
      indices.push(k);
    }
    if(!indices.some(k=>engine(original[k])))return entry;
    // A bit for each engine makes expansion outrank every ordinary slot
    // together. On ties keep the relative order of the other equipment.
    const legal=indices.map(from=>indices.filter(to=>{
      const id=original[from];
      if(to===from)return true;
      if(to===n&&!engine(id))return false;
      if(id<=0)return true;
      const slot=to===n?'ex':to;
      try{return R.canEquip(store,entry.id,id,slot)&&R.acceptsOtherSlot(store,entry.id,id,slot);}
      catch(_){return false;}
    }));
    const slots=original.slice();
    let best=original,bestMask=indices.reduce((s,k)=>s+(engine(original[k])?1<<k:0),0),bestDistance=0;
    function assign(i,used,mask,distance){
      if(i===indices.length){
        if(mask<bestMask||mask===bestMask&&distance>=bestDistance)return;
        for(let k=1;k<n;k++)if(slots[k]>0&&slots[k-1]<=0)return;
        best=slots.slice();bestMask=mask;bestDistance=distance;
        return;
      }
      const to=indices[i];
      for(let j=0;j<indices.length;j++){
        if(used&(1<<j)||!legal[j].includes(to))continue;
        const id=original[indices[j]];
        slots[to]=id;
        assign(i+1,used|(1<<j),mask+(engine(id)?1<<to:0),distance+Math.abs(indices[j]-to));
      }
    }
    assign(0,0,0,0);
    if(best===original)return entry;
    changed=true;
    return {...entry,slots:best.slice(0,n),...(best[n]!==original[n]?{ex:best[n]}:{})};
  });
  return changed?{...scheme,ships}:scheme;
}
// Late refits may replace the entire initial outfit. Reapply the same
// priorities without shifting propulsion or changing aircraft capacities
// for the sake of grouping.
function orderFinalSlots(store,scheme,heldSlots=[]){
  return orderSurfaceSlots(store,orderPropulsion(store,scheme,heldSlots),heldSlots,true);
}
module.exports={orderEquipment,orderCarrierUtility,orderAircraftSlots,orderPropulsion,orderFinalSlots};
