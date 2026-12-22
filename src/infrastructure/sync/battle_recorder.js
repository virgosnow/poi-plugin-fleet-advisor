'use strict';
const {randomUUID}=require('node:crypto');
const {object,list,integer,positive,ships,createNode,phase,finish}=require('./battle_packet');

const phases=new Map([
  ['sortie/battle','day'],['sortie/airbattle','air_battle'],['sortie/ld_airbattle','air_raid'],['sortie/ld_shooting','radar'],
  ['battle_midnight/battle','night'],['battle_midnight/sp_midnight','opening_night'],['battle_midnight/night_to_day','night_to_day'],
  ['sortie/night_to_day','night_to_day'],
  ['combined_battle/battle','carrier'],['combined_battle/battle_water','surface'],['combined_battle/airbattle','air_battle'],
  ['combined_battle/ld_airbattle','air_raid'],['combined_battle/ld_shooting','radar'],['combined_battle/each_battle','both_combined'],
  ['combined_battle/each_battle_water','both_surface'],['combined_battle/ec_battle','enemy_combined'],
  ['combined_battle/midnight_battle','night'],['combined_battle/ec_midnight_battle','night'],
  ['combined_battle/sp_midnight','opening_night'],['combined_battle/night_to_day','night_to_day'],
  ['combined_battle/ec_night_to_day','night_to_day'],['practice/battle','day'],['practice/midnight_battle','night']
]);
const results=new Set(['sortie/battleresult','combined_battle/battleresult','practice/battle_result']);
const start=api=>api==='map/start'||api==='practice/battle';
const modeOf=api=>api.startsWith('practice/')?'practice':'sortie';
const timestamp=value=>positive(value,8640000000000000);
function endpoint(path){
  if(typeof path!=='string')return null;
  const clean=path.split('?',1)[0];
  if(clean==='/kcsapi/api_port/port')return 'port';
  return clean.startsWith('/kcsapi/api_req_')?clean.slice('/kcsapi/api_req_'.length):null;
}
function payload(raw){
  if(!object(raw)||raw.api_result!=null&&integer(raw.api_result)!==1)return null;
  const data='api_data' in raw?raw.api_data:raw;
  return object(data)?data:null;
}
function areaOf(world,map){
  const w=positive(world,999),m=positive(map,9);return w&&m?`${w}-${m}`:null;
}
function params(post,body){
  const form=typeof post==='string'?new URLSearchParams(post):null;
  const param=k=>form?form.get(k):post?.[k];
  return {area:areaOf(body?.api_maparea_id??param('api_maparea_id'),body?.api_mapinfo_no??param('api_mapinfo_no')),
    fleet:positive(body?.api_deck_id??body?.api_dock_id??param('api_deck_id'),4)};
}
function formation(store,fleet,mode){
  const info=store?.info;
  const get=id=>ships(info?.fleets?.[id-1]?.api_ship,info);
  return {ships:fleet?get(fleet):[],escortShips:mode==='sortie'&&fleet===1&&positive(store?.sortie?.combinedFlag)?get(2):[]};
}
// Only ships observed at departure are eligible for a port snapshot; never
// attach the roster, account or other decks from the port response.
function returning(run,body){
  if(!Array.isArray(body.api_ship))return [];
  const own=[...run.ships,...run.escortShips].map(s=>s.id).filter(Boolean);
  if(!own.length)return [];
  const rows=new Map();
  for(const raw of body.api_ship){
    const id=positive(raw?.api_id);if(!own.includes(id))continue;
    rows.set(id,{id,hp:integer(raw.api_nowhp),cond:integer(raw.api_cond,100),fuel:integer(raw.api_fuel),
      ammo:integer(raw.api_bull),planes:list(raw.api_onslot,5).map(count=>integer(count))});
    if(rows.size===own.length)break;
  }
  return own.map(id=>rows.get(id)).filter(Boolean);
}
function unmatched(reason=null){return {match:'none',forecast:null,reason};}
function prediction(forecast,store,{area,fleet,at}){
  if(!area||!fleet||!forecast)return unmatched();
  // Only the trusted application projection crosses this boundary. Isolate it
  // from later changes to the draft, simulation cache or callback's result.
  const result=forecast(store,{area,fleet,at});
  if(!result||!['none','manual','applied','changed'].includes(result.match))return unmatched();
  if(timestamp(result.forecast?.at)>at)return unmatched('expired');
  return {match:result.match,forecast:object(result.forecast)?structuredClone(result.forecast):null,
    // Prediction failures can also carry Error.message; only persist reason codes.
    reason:typeof result.reason==='string'&&/^[a-zA-Z][a-zA-Z0-9_]{0,39}$/.test(result.reason)?result.reason:null};
}
function encounter(record,node,api,body,at,sim){
  node.combined||=api.startsWith('combined_battle/');record.combined||=node.combined;
  // ec_* is an ordinary player fleet against a combined enemy. The result
  // shares its endpoint with player combined battles; classify on the phase.
  if(!node.phases.length&&api.startsWith('combined_battle/ec_'))node.enemyCombinedOnly=true;
  if(results.has(api))finish(record,node,body,at,sim);
  else phase(record,node,phases.get(api),body,at);
}
function incomplete(node){
  return node?.endAt===null&&(node.phases.length>0||node.eventId===4||node.boss);
}

class BattleRecorder{
  constructor({now=Date.now,save,forecast}={}){
    this.now=now;this.save=save;this.forecast=forecast;this.closed=false;this.resetSession();
  }
  resetSession(){
    // Account/session trust is no longer established. Previously checkpointed
    // results stay partial; never write the old run against a new store.
    this.pending=null;this.run=null;this.startTime=null;this.latest=null;this.atPort=false;
  }
  dispose(){this.resetSession();this.closed=true;}
  capture(store,mode,area,fleet,at,canMatch){
    const roster=formation(store,fleet,mode);
    const match=mode==='sortie'&&canMatch?prediction(this.forecast,store,{area,fleet,at}):unmatched();
    return {mode,area:mode==='practice'?null:area,fleet,at,...roster,...match};
  }
  observeRequest(detail,store){
    if(this.closed)return;
    const api=endpoint(detail?.path);if(!start(api))return;
    const mode=modeOf(api),{area,fleet}=params(detail.body??detail.postBody);
    const at=timestamp(detail.time)??this.now();
    if(this.pending?.at===at&&this.pending.mode===mode&&this.pending.area===area&&this.pending.fleet===fleet)return;
    this.pending=null;
    try{this.pending=this.capture(store,mode,area,fleet,at,true);}
    catch(error){this.resetSession();throw error;}
  }
  checkpoint(store,at,partial){
    const run=this.run;
    this.save(store,structuredClone({...run,endAt:at,partial:partial||run.partial}));
  }
  begin(store,data,time,partial,responseOnly=true){
    // If a new sortie interrupts a battle before its result, preserve the
    // observed phases. Already checkpointed nodes need no duplicate write.
    if(this.run?.nodes.at(-1)?.endAt===null)this.checkpoint(store,data.at,true);
    this.run={id:randomUUID(),source:'live',...data,nodes:[],combined:data.escortShips.length>0,ownCombined:data.escortShips.length>0,partial,responseOnly};
    this.startTime=time;this.atPort=false;
  }
  observe(detail,store){
    if(this.closed)return;
    const api=endpoint(detail?.path);
    if(api!=='port'&&api!=='map/start'&&api!=='map/next'&&!phases.has(api)&&!results.has(api))return;
    const body=payload(detail.body);
    if(!body){if(start(api))this.pending=null;return;}
    try{this.accept(api,body,detail,store);}
    catch(error){this.resetSession();throw error;}
  }
  accept(api,body,detail,store){
    const time=timestamp(detail.time),at=time??this.now();
    if(api==='port'){
      const last=this.run?.nodes.at(-1);
      if(last&&(this.run.mode==='sortie'||last.endAt===null)){
        this.run.returnAt=at;this.run.returnShips=returning(this.run,body);
        this.checkpoint(store,at,incomplete(last));
      }
      this.resetSession();this.atPort=true;return;
    }
    const mode=modeOf(api),map=api==='map/start'||api==='map/next',result=results.has(api);
    const fields=params(detail.postBody,body),live=store?.sortie;
    // A delayed duplicate from the preceding node must not be treated as a
    // late attachment on the next one. Only compare actual host timestamps.
    if(time!==null&&this.latest!==null&&time<this.latest)return;
    if(time!==null)this.latest=time;
    if(start(api)){
      const pending=this.pending;this.pending=null;
      if(this.run?.mode===mode&&!pending&&(time!==null&&time===this.startTime||time===null&&
        this.run.nodes.length===1&&this.run.nodes[0].endAt===null&&
        (mode==='practice'||this.run.nodes[0].cell===positive(body.api_no))))return;
      const matches=pending?.mode===mode&&(!fields.area||fields.area===pending.area)&&(!fields.fleet||fields.fleet===pending.fleet);
      // Without the request, only a timestamped start can impose a safe
      // prediction cutoff. Never take a new forecast at battle/result time.
      const data=matches?pending:this.capture(store,mode,fields.area,fields.fleet,at,!pending&&time!==null);
      this.begin(store,data,time,!data.fleet||mode==='sortie'&&!data.area,!matches);
    }else if(this.run?.mode!==mode){
      if(this.atPort||this.run||this.pending)return;
      // Late attachment is useful evidence, but not a complete sortie.
      const mapId=positive(live?.sortieMapId),area=mode==='sortie'?fields.area??areaOf(Math.floor(mapId/10),mapId%10):null;
      const fleet=fields.fleet??positive(list(live?.sortieStatus,4).findIndex(Boolean)+1,4);
      this.begin(store,this.capture(store,mode,area,fleet,at,false),null,true);
    }
    const run=this.run;
    let node=run.nodes.at(-1);
    if(map||!node){
      const cell=mode==='practice'?null:positive(map?body.api_no:live?.currentNode);
      if(node&&node.cell===cell)return;
      if(run.nodes.length>=64){run.partial=true;return;}
      if(incomplete(node)||mode==='sortie'&&!cell)run.partial=true;
      const bossCell=mode==='practice'?null:positive(body.api_bosscell_no)??node?.bossCell??positive(live?.bossSpot);
      node=createNode(run.area,cell,at,map?body:{},bossCell);run.nodes.push(node);
      if(map)return;
    }
    if(node.endAt!==null)return;
    if(!run.fleet&&fields.fleet){run.fleet=fields.fleet;Object.assign(run,formation(store,run.fleet,mode));}
    encounter(run,node,api,body,at,store?.battle?.result);
    if(result)this.checkpoint(store,at,mode==='sortie');
  }
}

// One battle-detail file describes one encounter, not a complete route. Read
// only known phase/result paths, ignoring unrelated packets in its time range.
function historicalRecord(x){
  // poi-lib-battle deliberately spells its historical practice type 'Pratice'.
  if(!object(x)||!Array.isArray(x.packet)||!['Boss','Normal','Practice','Pratice'].includes(x.type))return null;
  const practice=x.type==='Practice'||x.type==='Pratice',mode=practice?'practice':'sortie';
  const area=practice?null:areaOf(x.map?.[0],x.map?.[1]),cell=practice?null:positive(x.map?.[2]);
  if(!practice&&(!Array.isArray(x.map)||!area||!cell))return null;
  const node=createNode(area,cell,null);node.boss=x.type==='Boss';
  const record={source:'import',mode,area,fleet:null,ships:ships(x.fleet?.main),escortShips:ships(x.fleet?.escort),
    nodes:[node],partial:false,...unmatched()};
  for(const packet of list(x.packet,64)){
    const api=endpoint(packet?.poi_path);
    if(!phases.has(api)&&!results.has(api)||modeOf(api)!==mode)continue;
    const body=payload(packet);if(!body)continue;
    const at=timestamp(packet.poi_time)??timestamp(x.time);if(!at)return null;
    record.fleet??=params(null,body).fleet;
    encounter(record,node,api,body,at);
    if(results.has(api))break;
  }
  if(!node.fingerprint||!node.rank)return null;
  return {...record,id:node.fingerprint,at:node.at,endAt:node.endAt};
}
module.exports={BattleRecorder,historicalRecord};
