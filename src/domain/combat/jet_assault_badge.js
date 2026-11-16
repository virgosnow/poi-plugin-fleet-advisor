'use strict';
// Route-aware presentation uses the shared jet mechanics and air reference.
const tooltip=require('../../shared/mechanism_text');
const {steelAvailable,spec,jetPower,steelCost,applicable}=require('./jet_aviation');
function selectedNodes(profile){
  const paths=profile?.routePaths?.length?profile.routePaths.map(p=>p.nodes):profile?.examples||[];
  if(profile?.area&&paths.length){
    const reference=require('../routes/route_air').routeAirReference({},profile.area,profile);
    if(reference.nodes?.length)return reference.nodes;
  }
  const ids=new Set(paths.flat());
  return (profile?.mapPreview?.nodes||[]).filter(n=>!ids.size||ids.has(n.id));
}
function assaultBadge(target,store,profile){
  const jets=target.after.slots.flatMap((id,slot)=>{
    const e=target.items.find(e=>e.id===id);return e&&[57,58].includes(e.type)?[{e,slot}]:[];
  });
  if(!jets.length)return null;
  const rows=[],reasons=[],steel=steelAvailable(store);let unknown=false,live=false,illegal=false;
  for(const {e,slot} of jets){
    const raw=target.master.api_maxeq?.[slot],planes=raw==null?null:Number(raw);
    let legal;
    try{legal=require('../fleet/equipment_rules').canEquip(store,target.id,e.id,slot);}catch(_){legal=null;}
    if(legal===false){illegal=true;reasons.push(`第${slot+1}槽装备资格不符`);}
    if(legal===null){unknown=true;reasons.push(`第${slot+1}槽装备资格资料缺失`);}
    if(planes===null||!Number.isInteger(planes)||planes<0){unknown=true;reasons.push(`第${slot+1}槽容量资料缺失`);}
    if(e.type===58){unknown=true;reasons.push('喷式舰攻的强袭与损耗规则未确认');}
    const rule=spec(e.instance?.api_slotitem_id,e.type);
    if(!rule){unknown=true;reasons.push(`${e.master.api_name}的钢材与回避资料缺失`);}
    const available=legal===true&&planes>0&&e.type===57;
    live||=available;
    rows.push({slot,name:e.master.api_name,planes,power:available?jetPower(Number(e.master.api_baku),planes):null,
      steel:steelCost(e.instance?.api_slotitem_id,e.type,planes),legal});
  }
  if(steel===null){unknown=true;reasons.push('当前钢材资料缺失');}
  if(steel===0)reasons.push('钢材为0，不能喷式强袭；仍可参加普通航空战');
  if(!live&&!unknown&&!illegal)reasons.push('喷气舰爆所在槽位容量为0');
  const nodes=selectedNodes(profile);
  if(nodes.length&&!nodes.some(n=>applicable(n)!==false))reasons.push('所选路线没有喷式强袭适用节点');
  const state=illegal||steel===0||!live&&!unknown?'blocked':unknown?'unknown':'ready';
  const totalSteel=rows.every(r=>r.steel!==null)?rows.reduce((sum,r)=>sum+r.steel,0):null;
  const activation=state==='ready'?'有可用喷气攻击机时固定发动':state==='unknown'?'发动情况：待确认':'当前无法发动';
  const notes=[`本舰钢材消耗：${totalSteel??'待确认'}／次`,
      '普通航空战前攻击敌舰。','按出击前满载；未计损耗与暴击。',...reasons];
  const detail=tooltip(activation,
    rows.flatMap(r=>[
      `第 ${r.slot+1} 槽 ${r.name}（${r.planes??'待确认'} 架）`,
      r.planes===0||r.legal===false?'攻击力：不可用':`攻击力：${r.power??'待确认'} × 1击`]),
    notes);
  return {key:'jet-assault',label:'喷式强袭',state,
    attacks:rows,tooltipData:{kind:'aircraft',activation,notes},steelAvailable:steel,reasons,detail};
}
module.exports={selectedNodes,assaultBadge};
