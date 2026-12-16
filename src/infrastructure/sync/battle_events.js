'use strict';
const {randomUUID}=require('node:crypto');
const {error}=require('../../shared/errors');

const capacity=5000,legacyCapacity=500;
const cursorPattern=/^([a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}):(0|[1-9]\d{0,15})$/;
function record(value){return value!==null&&typeof value==='object'&&!Array.isArray(value);}
// A migrated ring starts at the first retained sequence, not necessarily 1.
// Existing schema 3 journals adopted by prototype have no offset.
function slot(log,after){return (after-(log.offset??0))%capacity;}
const phases=new Map([
  ['battle',['day','normal']],['battle_water',['day','surface']],
  ['each_battle',['day','both_combined']],['each_battle_water',['day','both_surface']],
  ['ec_battle',['day','enemy_combined']],['airbattle',['day','air_battle']],
  ['ld_airbattle',['day','air_raid']],['ld_shooting',['day','radar']],
  ['midnight_battle',['night','night']],['ec_midnight_battle',['night','enemy_combined_night']],
  ['sp_midnight',['night','opening_night']],['night_to_day',['night','night_to_day']],
  ['ec_night_to_day',['night','night_to_day']]
]);
function positive(value,max=Number.MAX_SAFE_INTEGER){
  if(typeof value!=='number'&&typeof value!=='string')return null;
  const n=Number(value);return Number.isSafeInteger(n)&&n>0&&n<=max?n:null;
}
function areaOf(area,map){return positive(area)&&positive(map)?`${Number(area)}-${Number(map)}`:null;}

// poi updates Redux before delivering game.response. Never attach a stale result
// from a previous visit to this cell; time identifies the first battle phase.
function damageOf(result,run,rank){
  if(!rank||!run.area||!run.node||!Number.isFinite(run.phaseTime)||result?.valid!==true||
    result.time!==run.phaseTime||result.rank!==rank||result.mapCell!==run.node||
    areaOf(Math.floor(result.map/10),result.map%10)!==run.area)return null;
  const {deckInitHp:before,deckHp:after}=result;
  if(!Array.isArray(before)||!Array.isArray(after)||!before.length||before.length!==after.length||before.length>14)return null;
  const ships=[];
  for(let i=0;i<before.length;i++){
    if(!positive(before[i])||!Number.isInteger(after[i])||after[i]<0)continue;
    ships.push({position:i+1,before:before[i],after:after[i]});
  }
  return ships.length?{source:'poi_simulation',ships}:null;
}

class BattleEvents{
  constructor({now=Date.now}={}){this.now=now;this.reset();}
  static fromLegacy(old){
    if(!record(old)||typeof old.now!=='function'||typeof old.stream!=='string'||!cursorPattern.test(`${old.stream}:0`)||
      !Number.isSafeInteger(old.seq)||old.seq<0||!Array.isArray(old.rows)||old.rows.length!==Math.min(old.seq,legacyCapacity)||
      (old.run!==null&&!record(old.run)))throw Error('Incompatible legacy battle events');
    const offset=old.seq-old.rows.length;
    // Use indexed reads: Array.every would silently skip holes in the old history.
    for(let i=0;i<old.rows.length;i++){
      const row=old.rows[i];
      if(!record(row)||row.seq!==offset+i+1)throw Error('Incompatible legacy battle event sequence');
    }
    const log=new BattleEvents({now:old.now});
    log.stream=old.stream;log.seq=old.seq;log.offset=offset;
    log.rows=structuredClone(old.rows);log.run=structuredClone(old.run);
    return log;
  }
  reset(){this.stream=randomUUID();this.seq=0;this.rows=[];this.run=null;this.observationErrors=0;this.offset=0;}
  interrupt(){
    // Retain committed summaries, but don't associate a later result with a stale node.
    this.run=null;this.observationErrors++;
  }
  query({cursor,limit=20}={}){
    if(!Number.isInteger(limit)||limit<1||limit>100)throw error('INVALID_QUERY','limit 须为 1–100');
    const earliest=this.seq-this.rows.length;
    let after=Math.max(earliest,this.seq-limit),gap=null;
    if(cursor!==undefined){
      const match=typeof cursor==='string'&&cursorPattern.exec(cursor);
      if(!match||!Number.isSafeInteger(Number(match[2])))throw error('INVALID_CURSOR','战斗事件游标无效');
      if(match[1]!==this.stream)gap='session_reset';
      else{
        after=Number(match[2]);
        if(after>this.seq)throw error('INVALID_CURSOR','战斗事件游标超出当前记录');
        if(after<earliest){after=earliest;gap='history_truncated';}
      }
    }
    const items=[],last=Math.min(this.seq,after+limit);
    // Sequence numbers start at 1. Read only the requested page, even across a wrap.
    for(let i=after;i<last;i++)items.push(this.rows[slot(this,i)]);
    return {status:'recording',items,nextCursor:`${this.stream}:${last}`,hasMore:last<this.seq,gap,truncated:earliest>0,
      observationErrors:this.observationErrors};
  }
  begin(mode,fleet,area,partial,startTime=null){
    this.run={mode,runId:this.seq+1,fleet,area,node:null,partial,startTime,phaseTime:null,phase:null,finished:false};
  }
  add(type,extra){
    const {mode,runId,fleet,area,node,partial}=this.run;
    const row={seq:this.seq+1,observedAt:new Date(this.now()).toISOString(),type,mode,runId,fleet,area,node,partial,...extra};
    this.rows[slot(this,this.seq)]=row;
    this.seq=row.seq;
  }
  observe(detail,store){
    const raw=detail?.body,body=raw?.api_data??raw;
    if(!body||typeof body!=='object'||Array.isArray(body)||raw.api_result!=null&&Number(raw.api_result)!==1)return;
    const path=String(detail.path||'').split('?')[0];
    if(path==='/kcsapi/api_port/port'){
      if(this.run?.mode==='sortie')this.add('return');
      this.run=null;return;
    }
    const match=/^\/kcsapi\/api_req_(map|sortie|combined_battle|battle_midnight|practice)\/(\w+)$/.exec(path);
    if(!match)return;
    const [,kind,action]=match,mode=kind==='practice'?'practice':'sortie';
    const time=Number.isFinite(detail.time)?detail.time:null;
    if(time!==null&&this.run?.startTime===time&&this.run.mode===mode&&
       (kind==='map'&&action==='start'||kind==='practice'&&action==='battle'))return;
    const post=detail.postBody,params=typeof post==='string'?new URLSearchParams(post):null;
    const param=name=>params?params.get(name):post?.[name];
    const fleet=positive(param('api_deck_id')??body.api_deck_id,4);
    if(kind==='map'){
      if(action!=='start'&&action!=='next')return;
      const area=areaOf(body.api_maparea_id??param('api_maparea_id'),body.api_mapinfo_no??param('api_mapinfo_no'));
      if(action==='start'){
        this.begin(mode,fleet,area,!area||!fleet,time);this.add('sortie_start');
      }else if(this.run?.mode!==mode)this.begin(mode,fleet,area,true);
      const node=positive(body.api_no),run=this.run;
      if(node&&node===run.node&&!run.phase&&!run.finished)return;
      Object.assign(run,{node,phaseTime:null,phase:null,finished:false});
      if(node)this.add('node');
      return;
    }
    const result=mode==='practice'?action==='battle_result':action==='battleresult';
    const phase=phases.get(kind==='battle_midnight'&&action==='battle'?'midnight_battle':action);
    if(!result&&!phase)return;
    if(mode==='practice'&&action==='battle')this.begin(mode,fleet,null,!fleet,time);
    if(this.run?.mode!==mode){
      const map=positive(store?.sortie?.sortieMapId);
      this.begin(mode,fleet,mode==='sortie'&&map?areaOf(Math.floor(map/10),map%10):null,true);
      if(mode==='sortie')this.run.node=positive(store?.sortie?.currentNode);
    }
    const run=this.run;
    if(run.finished)return;
    if(!run.fleet)run.fleet=fleet;
    if(mode==='sortie'&&!run.node)run.partial=true;
    const combined=kind==='combined_battle';
    if(result){
      run.finished=true;
      const rank=typeof body.api_win_rank==='string'&&/^[SABCDE]$/.test(body.api_win_rank)?body.api_win_rank:null;
      if(!run.phase||!rank)run.partial=true;
      this.add('result',{combined,rank,mvp:positive(body.api_mvp,7),escortMvp:combined?positive(body.api_mvp_combined,7):null,
        dropShipId:mode==='sortie'?positive(body.api_get_ship?.api_ship_id):null,
        damage:mode==='sortie'?damageOf(store?.battle?.result,run,rank):null});
      return;
    }
    const [type,battleType]=phase;
    if(run.phase===type)return;
    if(!run.phase){
      run.phaseTime=time;
      if(type==='night'&&!['opening_night','night_to_day'].includes(battleType))run.partial=true;
    }
    run.phase=type;
    this.add(type,{battleType,combined});
  }
}
module.exports={BattleEvents};
