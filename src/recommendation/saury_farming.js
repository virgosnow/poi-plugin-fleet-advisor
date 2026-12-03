'use strict';
const {canEquip,acceptsOtherSlot}=require('../domain/fleet/equipment_rules');
const {applies}=require('../domain/routes/saury');
// Jet steel is a recurring cost, not a fishing bonus. This is a bounded
// preference; route and air checks still take priority.
const jetPenalty=scores=>Math.max(0,Number(scores?.jetAviation?.steelPerSortie)||0)*2e6;
const type=master=>Number(master?.api_type?.[2]);
const name=master=>String(master?.api_name||'').normalize('NFKC').replace(/\s/g,'');
function category(master){
  const n=name(master),t=type(master);
  if(t===14&&(/三式水中探信儀|ASDIC/i.test(n)))return 'sonar';
  if(t===29&&/探照灯/.test(n))return 'light';
  if(t===39&&/熟練見張員/.test(n))return 'lookout';
  if(t===10||t===11)return 'recon';
  if(/夜間作戦航空要員|Swordfish|三式指揮連絡機|カ号観測機|オ号観測機|S-51J|二式大艇|PBY-5A/.test(n))return 'support';
  return null;
}
function score(store,scheme){
  const groups=new Set();let count=0;
  for(const row of scheme.ships)for(const id of [...row.slots,row.ex]){
    const kind=category(store.const.$equips[store.info.equips[id]?.api_slotitem_id]);
    if(kind){groups.add(kind);count++;}
  }
  // A preference only. No numerical fishing effect has been established.
  return Math.min(count,12)+groups.size*2;
}
// The route scorer has already evaluated arrival, LoS, air and ASW. At
// equal fishing utility, prefer lower estimated fuel and ammunition per trip.
function preference(store,scheme,scores){
  return score(store,scheme)*1e7-(scores.sortieCostProxy||0)*1e5-jetPenalty(scores);
}
function variants(store,scheme,inventory,heldSlots=[],limit=24,area){
  const locks=new Map(heldSlots.filter(Boolean).map(row=>[row.id,row.keep||{}]));
  const master=id=>store.const.$equips[store.info.equips[id]?.api_slotitem_id];
  const items=inventory.filter(item=>['sonar','light','lookout'].includes(category(item.master)));
  const copy=value=>({...value,ships:value.ships.map(row=>({...row,slots:row.slots.slice()}))});
  let current=copy(scheme);const out=[];
  const positions=current.ships.flatMap((row,index)=>[...row.slots.map((id,slot)=>({index,slot,id})),{index,slot:'ex',id:row.ex}]);
  // Empty slots first, then passive sonar (active sonar retains ASW utility),
  // expendable machine guns and a surplus radar. Never replace a locked slot,
  // aircraft, the last radar, midget submarine, ASW weapon, or battle guns.
  const depth=id=>type(master(id))===15&&/^(九五式爆雷|二式爆雷(?:改二)?|Hedgehog\(初期型\)|対潜短魚雷\(試作初期型\))$/.test(name(master(id)));
  const priority=pos=>pos.id<=0?0:type(master(pos.id))===14&&/聴音機/.test(name(master(pos.id)))?1:
    type(master(pos.id))===21?2:[12,13].includes(type(master(pos.id)))?3:depth(pos.id)?4:5;
  positions.sort((a,b)=>priority(a)-priority(b)||(priority(a)===4?b.index-a.index:0));
  let removedDepth=0;
  for(const pos of positions){
    const entry=current.ships[pos.index],old=pos.slot==='ex'?entry.ex:entry.slots[pos.slot],m=master(old);
    if(locks.get(entry.id)?.[pos.slot])continue;
    const passive=type(m)===14&&/聴音機/.test(name(m));
    const radar=[12,13].includes(type(m));
    const radars=current.ships.flatMap(row=>[...row.slots,row.ex]).filter(id=>[12,13].includes(type(master(id)))).length;
    const depthSwap=area==='1-5'&&depth(old)&&removedDepth<2;
    if(old>0&&!passive&&type(m)!==21&&!(radar&&radars>1)&&!depthSwap)continue;
    const used=new Set(current.ships.flatMap(row=>[...row.slots,row.ex]).filter(id=>id>0));
    const present=new Set(current.ships.flatMap(row=>[...row.slots,row.ex]).map(id=>category(master(id))).filter(Boolean));
    const choices=items.filter(item=>!used.has(item.id)&&(!passive||category(item.master)==='sonar'))
      .sort((a,b)=>Number(present.has(category(a.master)))-Number(present.has(category(b.master)))||a.id-b.id);
    const chosen=choices.find(item=>{try{return canEquip(store,entry.id,item.id,pos.slot)&&
      (!item.sourceShipId||item.sourceShipId===entry.id||acceptsOtherSlot(store,entry.id,item.id,pos.slot));}catch(_){return false;}});
    if(!chosen)continue;
    const next=copy(current),ship=next.ships[pos.index];
    if(pos.slot==='ex')ship.ex=chosen.id;else ship.slots[pos.slot]=chosen.id;
    if(depthSwap)removedDepth++;
    current=next;out.push(copy(next));if(out.length>=limit)break;
  }
  return out;
}
// Do not trade away more than one fifth of known opening-ASW power while
// fitting lookouts. Unknown attacks cannot authorize an ASW-weapon trade.
function preservesAsw(store,before,after,area){
  if(area!=='1-5')return true;
  const depthCount=scheme=>scheme.ships.flatMap(row=>row.slots).filter(id=>{
    const item=store.const.$equips[store.info.equips[id]?.api_slotitem_id];
    return type(item)===15&&/^(九五式爆雷|二式爆雷(?:改二)?|Hedgehog\(初期型\)|対潜短魚雷\(試作初期型\))$/.test(name(item));
  }).length;
  if(depthCount(after)>=depthCount(before))return true;
  const {reading}=require('../domain/combat/asw_combat');let base=0,next=0;
  for(const row of before.ships){
    const candidate=after.ships.find(item=>item.id===row.id);if(!candidate)return false;
    const a=reading(store,row),b=reading(store,candidate);
    if(a.status!=='known'||b.status!=='known'||!Number.isFinite(a.power)||!Number.isFinite(b.power))return false;
    base+=a.power;next+=b.power;
  }
  return next+1e-9>=base*.8;
}
module.exports={applies,category,score,preference,variants,preservesAsw,jetPenalty};
