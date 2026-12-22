'use strict';
// Live responses and historical poi packets share this numeric projection. Never
// copy a packet, a Redux ship or a display string into the archive.
const {createHash}=require('node:crypto');
const cells={...require('../../../data/saury_cell_routes.json'),...require('../../../data/battle_cell_routes.json')};
const object=value=>!!value&&typeof value==='object'&&!Array.isArray(value);
const list=(value,max)=>Array.isArray(value)?value.slice(0,max):[];
function number(value){
  if(typeof value==='string'&&/^-?\d{1,16}(?:\.\d+)?$/.test(value))value=Number(value);
  return Number.isFinite(value)?value:null;
}
function integer(value,max=Number.MAX_SAFE_INTEGER,min=0){
  const n=number(value);return Number.isSafeInteger(n)&&n>=min&&n<=max?n:null;
}
const positive=(value,max)=>integer(value,max,1);
const vector=(value,max=14)=>list(value,max).map(n=>integer(n));
const digest=(...values)=>createHash('sha256').update(JSON.stringify(values)).digest('hex');
function item(raw,planes){
  const id=positive(raw?.api_id),masterId=positive(raw?.api_slotitem_id);
  if(!id&&!masterId)return null;
  return {id,masterId,stars:integer(raw.api_level,10),alv:integer(raw.api_alv,7),planes:integer(planes)};
}
function ships(rows,info){
  const result=[];
  for(const entry of list(rows,7)){
    const raw=info?info.ships?.[positive(entry)]:entry;
    const id=positive(raw?.api_id),masterId=positive(raw?.api_ship_id);
    if(!id&&!masterId)continue;
    const equip=value=>info?info.equips?.[positive(value)]:value;
    const slots=list(info?raw.api_slot:raw.poi_slot,5).map((v,i)=>item(equip(v),raw.api_onslot?.[i]));
    // Older battle-detail files compacted empty slots. Do not infer their
    // original placement or associate aircraft counts with ambiguous slots.
    const count=integer(raw.api_slotnum,5);
    if(!info&&count>slots.length){
      for(const s of slots)if(s)s.planes=null;
      while(slots.length<count)slots.push(null);
    }
    result.push({id,masterId,level:positive(raw.api_lv),hp:integer(raw.api_nowhp),maxHp:positive(raw.api_maxhp),
      cond:integer(raw.api_cond,100),fuel:integer(raw.api_fuel),ammo:integer(raw.api_bull),slots,
      ex:item(equip(info?raw.api_slot_ex:raw.poi_slot_ex),null)});
  }
  return result;
}
function createNode(area,cell,at,body={},bossCell=null){
  const eventId=integer(body.api_event_id),colorNo=integer(body.api_color_no);
  return {cell,node:cells[area]?.[cell]??null,boss:eventId===5||colorNo===5||!!cell&&cell===bossCell,bossCell,eventId,colorNo,
    at,endAt:null,fingerprint:null,phases:[],combined:false,formation:[],search:[],smoke:null,airState:null,
    support:null,nightSupport:null,airBaseWaves:0,aircraft:[],attacks:[],enemyIds:[],enemyLevels:[],
    hpBefore:[],maxHp:[],hpAfter:[],hpSource:null,enemyHpBefore:[],enemyMaxHp:[],enemyHpAfter:[],enemyHpSource:null,
    rank:null,mvp:null,escortMvp:null,dropShipId:null,exp:null,shipExp:[],escortExp:[]};
}
function hit(node,phase,side,attacker,target,critical,raw,extra){
  const damage=number(raw);
  if(target==null||damage==null||damage<0||damage>1e6||node.attacks.length>=512)return;
  node.attacks.push({phase,side,attacker,target,hit:integer(critical,2),damage:Math.floor(damage),...extra});
}
function shelling(node,phase,part,round,active){
  if(!object(part))return;
  const attackers=list(part.api_at_list,48);
  for(let i=0;i<attackers.length;i++){
    const at=integer(attackers[i],13),enemy=integer(part.api_at_eflag?.[i],1)??(at>=6?1:0);
    if(at===null)continue;
    // Pre-split packets used one index space, own 0..5 and enemy 6..11.
    const split=Array.isArray(part.api_at_eflag);
    const position=(idx,side)=>!split?idx%6+1:idx+1+(active?.[side]===2&&idx<6?6:0);
    const targets=list(part.api_df_list?.[i],12),type=integer(part.api_at_type?.[i]??part.api_sp_list?.[i]);
    for(let j=0;j<targets.length;j++){
      const target=integer(targets[j],13);if(target===null)continue;
      hit(node,phase,enemy?'enemy':'own',position(at,enemy),position(target,1-enemy),
        part.api_cl_list?.[i]?.[j],part.api_damage?.[i]?.[j],{type,round,items:vector(part.api_si_list?.[i],6)});
    }
  }
}
function torpedoes(node,phase,part){
  if(!object(part))return;
  for(const [key,side] of [['f','own'],['e','enemy']]){
    const prefix='api_'+key,multi=Array.isArray(part[prefix+'rai_list_items']);
    const column=name=>part[prefix+name+(multi?'_list_items':'')];
    const targets=list(column('rai'),14),damage=column('ydam'),critical=column('cl');
    for(let i=0;i<targets.length;i++){
      const row=multi?list(targets[i],8):[targets[i]];
      for(let j=0;j<row.length;j++){
        const target=integer(row[j],13);if(target===null)continue;
        const value=multi?damage?.[i]?.[j]:damage?.[i]??column('dam')?.[i];
        hit(node,phase,side,i+1,target+1,multi?critical?.[i]?.[j]:critical?.[i],value);
      }
    }
  }
}
function stage(raw){
  return object(raw)?{own:integer(raw.api_f_count),ownLost:integer(raw.api_f_lostcount),
    enemy:integer(raw.api_e_count),enemyLost:integer(raw.api_e_lostcount)}:null;
}
function air(node,phase,part){
  if(!object(part))return;
  const one=part.api_stage1,two=part.api_stage2,fire=two?.api_air_fire;
  const airState=integer(one?.api_disp_seiku,4),idx=integer(fire?.api_idx,13);
  if(phase==='air')node.airState??=airState;
  if(phase==='landBase'){
    node.airBaseWaves++;(node.airBaseIds??=[]).push(positive(part.api_base_id));
  }
  const squadrons=list(part.api_squadron_plane,8).filter(object).map(row=>({masterId:positive(row.api_mst_id),planes:integer(row.api_count)}));
  node.aircraft.push({phase,base:positive(part.api_base_id),squadrons,airState,stage1:stage(one),stage2:stage(two),
    contact:vector(one?.api_touch_plane,2),cutIn:integer(fire?.api_kind),ship:idx===null?null:idx+1,items:vector(fire?.api_use_items,6)});
  // Stage 3 and gun support report damage per defender, not an attacker.
  for(const [group,offset] of [[part.api_stage3,0],[part.api_stage3_combined,6]]){
    if(!object(group))continue;
    for(const [key,side] of [['e','own'],['f','enemy']]){
      const prefix='api_'+key,damage=list(group[prefix+'dam'],14-offset);
      for(let i=0;i<damage.length;i++){
        if(!(number(damage[i])>0||positive(group[prefix+'bak_flag']?.[i])||positive(group[prefix+'rai_flag']?.[i])))continue;
        const critical=integer(group[prefix+'cl_flag']?.[i],1);
        hit(node,phase,side,null,i+offset+1,critical===1?2:number(damage[i])>=1?1:0,damage[i]);
      }
    }
  }
}
function support(node,part){
  if(!object(part))return;
  air(node,'supportAir',part.api_support_airatack??part.api_support_airattack);
  const guns=part.api_support_hourai;
  for(const [i,value] of list(guns?.api_damage,14).entries()){
    if(node.enemyIds.length&&i>=node.enemyIds.length)break;
    hit(node,'support','own',null,i+1,guns.api_cl_list?.[i],value);
  }
}
function hp(body,side,kind){
  const key=`api_${side}_${kind}hps`,legacy=`api_${kind}hps`,start=side==='f'?1:7;
  const get=suffix=>Array.isArray(body[key+suffix])?vector(body[key+suffix],7):
    vector(body[legacy+suffix],13).slice(start,start+6);
  return get('').concat(get('_combined'));
}
function phase(record,node,action,body,at){
  if(node.endAt!==null||node.phases.includes(action)||node.phases.length>=2)return;
  if(!node.phases.length){
    node.at=at;node.fingerprint=digest(record.mode,record.area,node.cell,at);
    if(action==='night')record.partial=true;
  }
  node.phases.push(action);
  if(!node.formation.length)node.formation=vector(body.api_formation,3);
  if(!node.search.length)node.search=vector(body.api_search,2);
  if(!node.enemyIds.length)node.enemyIds=vector(body.api_ship_ke,7).concat(vector(body.api_ship_ke_combined,7));
  if(!node.enemyLevels.length)node.enemyLevels=vector(body.api_ship_lv,7).concat(vector(body.api_ship_lv_combined,7));
  if(node.phases.length===1){
    node.hpBefore=hp(body,'f','now');node.enemyHpBefore=hp(body,'e','now');
  }
  if(!node.maxHp.length)node.maxHp=hp(body,'f','max');
  if(!node.enemyMaxHp.length)node.enemyMaxHp=hp(body,'e','max');
  node.smoke??=integer(body.api_smoke_type,3);
  node.nightSupport??=integer(body.api_n_support_flag);
  node.support??=integer(body.api_support_flag)??node.nightSupport;
  if(!node.support&&node.nightSupport)node.support=node.nightSupport;
  support(node,body.api_n_support_info);
  shelling(node,'night',body.api_n_hougeki1,1);
  shelling(node,'night',body.api_n_hougeki2,2);
  shelling(node,'friendlyNight',body.api_friendly_battle?.api_hougeki,null);
  shelling(node,'night',body.api_hougeki,null,body.api_active_deck);
  air(node,'landBaseJet',body.api_air_base_injection);
  air(node,'jet',body.api_injection_kouku);
  for(const wave of list(body.api_air_base_attack,12))air(node,'landBase',wave);
  air(node,'friendlyAir',body.api_friendly_kouku);
  air(node,'air',body.api_kouku);air(node,'air',body.api_kouku2);
  support(node,body.api_support_info);
  shelling(node,'openingAsw',body.api_opening_taisen,null);
  torpedoes(node,'openingTorpedo',body.api_opening_atack??body.api_opening_attack);
  // Carrier task forces launch closing torpedoes before main-fleet rounds.
  const salvo=action==='carrier'||action==='both_combined'?1:action==='enemy_combined'?2:3;
  for(let i=1;i<=3;i++){
    shelling(node,'shelling',body['api_hougeki'+i],i);
    if(i===salvo)torpedoes(node,'torpedo',body.api_raigeki);
  }
}
function experience(values){
  const v=list(values,8);if(number(v[0])===-1)v.shift();return vector(v,7);
}
function finish(record,node,body,at,sim){
  node.endAt=at;
  node.rank=typeof body.api_win_rank==='string'&&/^(?:SS|[SABCDE])$/.test(body.api_win_rank)?body.api_win_rank:null;
  const flagship=integer(body.api_destsf,1);
  node.flagshipSunk=flagship===null?null:flagship===1;
  if(!node.phases.length||!node.rank)record.partial=true;
  node.mvp=positive(body.api_mvp,7);node.escortMvp=positive(body.api_mvp_combined,7);
  if(record.mode==='sortie')node.dropShipId=positive(body.api_get_ship?.api_ship_id);
  node.exp=integer(body.api_get_exp);node.baseExp=integer(body.api_get_base_exp);
  node.shipExp=experience(body.api_get_ship_exp);node.escortExp=experience(body.api_get_ship_exp_combined);
  // This estimate does not model damage control or practice survival. Prefer
  // poi's simulation only when it belongs to this exact encounter.
  const exact=record.mode==='sortie'&&node.rank&&node.cell&&node.phases.length&&sim?.valid===true&&
    sim.time===node.at&&sim.rank===node.rank&&sim.mapCell===node.cell&&positive(sim.map)&&
    `${Math.floor(sim.map/10)}-${sim.map%10}`===record.area;
  for(const enemy of [false,true]){
    const before=enemy?node.enemyHpBefore:node.hpBefore;
    const simulated=exact?vector(enemy?sim.enemyHp:sim.deckHp):[];
    const useSim=simulated.length&&(!before.length||simulated.length===before.length)&&!simulated.includes(null);
    const after=useSim?simulated:before.slice();
    if(!useSim)for(const attack of node.attacks){
      if((attack.side==='own')!==enemy||!enemy&&attack.phase==='friendlyNight')continue;
      const i=attack.target-1;if(after[i]!=null)after[i]=Math.max(0,after[i]-attack.damage);
    }
    node[enemy?'enemyHpAfter':'hpAfter']=after;
    node[enemy?'enemyHpSource':'hpSource']=useSim?'poi_simulation':after.length?'damage_estimate':null;
  }
}
module.exports={object,list,integer,positive,ships,createNode,phase,finish};
