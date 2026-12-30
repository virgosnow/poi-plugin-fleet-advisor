'use strict';
const fs=require('node:fs'),path=require('node:path');
const {mapMonth}=require('./basic_data_sync');
const {atomicWriteSync}=require('./atomic_write');
const {reserveCacheSpaceSync}=require('../cache/disk_cache_budget');
const {unlocks}=require('../../domain/routes/target_nodes');
const cells=require('../../../data/battle_cell_routes.json');

// The observation session owns this plain state across hot reloads. Never
// persist a voyage, a raw response or a claim based on a planned route.
function load(directory,key,now){
  const month=mapMonth(now),file=path.join(directory,'map-unlocks-'+key+'.json');
  const state={key,month,file,flags:Object.freeze({}),sortie:null};
  try{
    const record=JSON.parse(fs.readFileSync(file,'utf8'));
    if(record?.version!==1||!Array.isArray(record.completed))throw Error('Invalid map unlock record');
    if(record.month===month)state.flags=Object.freeze(Object.fromEntries(unlocks
      .filter(g=>record.completed.includes(g.key)).map(g=>[g.key,true])));
  }catch(error){if(error.code!=='ENOENT')state.unreadable=true;}
  return state;
}
function observe(state,detail,{updateGate,getCacheLimit}){
  const api=String(detail?.path||'').split('?')[0],raw=detail?.body;
  const start=api==='/kcsapi/api_req_map/start',next=api==='/kcsapi/api_req_map/next';
  const result=api==='/kcsapi/api_req_sortie/battleresult'||api==='/kcsapi/api_req_combined_battle/battleresult';
  if(start||api==='/kcsapi/api_port/port')state.sortie=null;
  if(!start&&!next&&!result)return;
  const body=raw?.api_data??raw;
  if(!body||typeof body!=='object'||raw.api_result!=null&&Number(raw.api_result)!==1){state.sortie=null;return;}
  if(start){
    const post=typeof detail.postBody==='string'?Object.fromEntries(new URLSearchParams(detail.postBody)):detail.postBody;
    const area=Number(body.api_maparea_id??post?.api_maparea_id)+'-'+Number(body.api_mapinfo_no??post?.api_mapinfo_no);
    if(unlocks.some(g=>g.area===area&&!state.flags[g.key]))state.sortie={area};
  }
  const run=state.sortie;
  if(!run)return;
  if(start||next){
    const [world,map]=run.area.split('-').map(Number);
    if(Number(body.api_maparea_id??world)!==world||Number(body.api_mapinfo_no??map)!==map){state.sortie=null;return;}
    const cell=Number(body.api_no);
    if(run.cell===cell)return;
    run.cell=cell;run.node=cells[run.area]?.[cell];run.consumed=false;
  }else{
    if(run.consumed)return;
    run.consumed=true;
  }
  const goal=unlocks.find(g=>{
    if(g.area!==run.area||state.flags[g.key])return false;
    if(!result)return g.openedNodes.includes(run.node)||g.rank==='arrival'&&run.node===g.target;
    return g.rank!=='arrival'&&run.node===g.target&&
      (body.api_win_rank===g.rank||g.rank==='S'&&body.api_win_rank==='SS');
  });
  if(!goal)return;
  state.flags=Object.freeze({...state.flags,[goal.key]:true});
  const release=updateGate.enter();
  try{
    if(state.unreadable)throw Error('Cannot replace unknown map unlock record');
    const dir=path.dirname(state.file),data=JSON.stringify({version:1,month:state.month,completed:Object.keys(state.flags)});
    fs.mkdirSync(dir,{recursive:true,mode:0o700});
    if(!reserveCacheSpaceSync(path.join(dir,'recommendation-cache'),{limitBytes:getCacheLimit(),replace:state.file,bytes:Buffer.byteLength(data)}).fits)
      throw Error('Map unlock storage full');
    atomicWriteSync(state.file,data);
  }finally{release();}
}
module.exports={load,observe};
