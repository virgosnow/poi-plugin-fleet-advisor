'use strict';
const fs=require('fs'),path=require('path'),crypto=require('crypto');
const {atomicWriteSync}=require('./atomic_write');
const {trackPending,drainPending}=require('../sync/read_scheduler');
const {reserveCacheSpaceSync}=require('../cache/disk_cache_budget');
const {DEFAULTS}=require('../../config/computation_settings');
const {nodes,inventory}=require('../../domain/routes/saury');
const {estimateField}=require('../../domain/routes/saury_field_estimate');
const cells=require('../../../data/saury_cell_routes.json');
const account=store=>{const id=store?.info?.basic?.api_member_id;return id?crypto.createHash('sha256').update(String(id)).digest('hex'):null;};
const param=(body,key)=>typeof body==='string'?new URLSearchParams(body).get(key):body?.[key];
const fieldGroups=[['api_get_eventitem'],['api_get_item1','api_get_item2'],['api_get_useitem'],['api_itemget']];
function fishResult(body,store){
  for(const group of fieldGroups){let count=0;
    for(const key of group){const value=body[key];for(const item of Array.isArray(value)?value:[value]){
      if(!item||typeof item!=='object')continue;
      const id=Number(item.api_id??item.api_useitem_id??item.api_item_id);
      const name=String(item.api_name??item.api_useitem_name??item.api_item_name??store?.const?.$useitems?.[id]?.api_name??'');
      if(id!==68&&!/秋刀魚|秋刀鱼|さんま|サンマ|saury/i.test(name))continue;
      const n=Number(item.api_getcount??item.api_count??item.api_useitem_count??item.api_num??item.api_value??1);
      if(Number.isSafeInteger(n)&&n>0&&n<=99)count+=n;
    }}
    if(count>0)return count;
  }
  // Only an explicit no-event flag with a known non-full inventory is
  // negative evidence. Missing fields and an inventory cap remain unknown.
  const current=inventory(store);
  return body.api_get_eventflag===0&&current!==null&&current<99?0:null;
}
function summarize(rows,area){
  const matches=(rows||[]).filter(row=>row.area===area),points=[];
  for(const node of nodes[area]||[]){
    const all=matches.filter(row=>row.node===node),known=all.filter(row=>row.fish!==null),recent=known.slice(-10),before=known.slice(-20,-10);
    let trend='insufficient';
    if(recent.length===10&&before.length===10){
      const a=before.filter(row=>row.fish>0).length,b=recent.filter(row=>row.fish>0).length;
      trend=a>=2&&a-b>=2&&b*2<=a?'lower':'noClearDecline';
    }
    if(all.length)points.push({node,observations:all.length,known:known.length,drops:known.filter(row=>row.fish>0).length,fish:known.reduce((n,row)=>n+row.fish,0),
      recent:recent.length,recentDrops:recent.filter(row=>row.fish>0).length,trend});
  }
  return {points,total:matches.length};
}
class SauryHistory{
  constructor(directory,{now=()=>Date.now(),onChange=()=>{},getCacheLimit=()=>DEFAULTS.cacheLimitMiB*1024**2,updateGate}={}){this.directory=directory;this.now=now;this.updateGate=updateGate;this.pendingWrites=new Set();this.closed=false;this.onChange=onChange;this.getCacheLimit=getCacheLimit;this.key=null;this.rows=[];this.sortie=null;this.error=null;this.badPrimary=false;}
  file(){return path.join(this.directory,'saury-history-'+this.key+'.json');}
  sync(store){
    const key=account(store);if(this.closed||key===this.key)return;
    const release=this.updateGate?.enter();
    this.key=key;this.rows=[];this.sortie=null;this.error=null;this.badPrimary=false;
    try{
      if(!key)return;
      const read=file=>{const data=JSON.parse(fs.readFileSync(file,'utf8'));
        if(Number.isInteger(data?.version)&&data.version>1)throw Error('记录版本过新');
        if(data?.version!==1||!Array.isArray(data.rows))throw new SyntaxError('记录格式无效');return data;};
      let data;try{data=read(this.file());}catch(main){
        if(main.code!=='ENOENT'&&!(main instanceof SyntaxError))throw main;
        try{data=read(this.file()+'.bak');this.badPrimary=main.code!=='ENOENT';}
        catch(backup){if(main.code==='ENOENT'&&backup.code==='ENOENT')return;throw Error(`主记录：${main.message}；备份：${backup.message}`);}
      }
      this.rows=data.rows.filter(r=>r&&Number.isFinite(r.at)&&typeof r.area==='string'&&nodes[r.area]?.includes(r.node)&&['S','A'].includes(r.rank)&&(r.fish===null||Number.isSafeInteger(r.fish)&&r.fish>=0&&r.fish<=99)).slice(-2000);
    }catch(e){if(e.code!=='ENOENT')this.error=e.message;}finally{release?.();}
  }
  dispose(){this.closed=true;return drainPending(this.pendingWrites);}
  resetSession(){this.key=null;this.rows=[];this.sortie=null;this.error=null;this.badPrimary=false;}
  view(store,area){this.sync(store);if(!this.key)return {points:[],total:0,pending:true};
    return {...summarize(this.rows,area),field:estimateField(this.rows,area,this.now()),error:this.error};}
  observe(detail,store){
    if(this.closed)return;
    this.sync(store);if(!this.key||this.error||new Date(this.now()).getUTCFullYear()!==2026)return;
    const api=String(detail?.path||'').split('?')[0],raw=detail?.body;
    if(!raw||raw.api_result!=null&&Number(raw.api_result)!==1)return;
    const body=raw.api_data??raw;if(!body||typeof body!=='object')return;
    if(api==='/kcsapi/api_req_map/start'){
      const area=`${Number(param(detail.postBody,'api_maparea_id'))}-${Number(param(detail.postBody,'api_mapinfo_no'))}`;
      this.sortie=cells[area]?{area,node:null,consumed:false}:null;
      if(this.sortie)this.node(body);
    }else if(api==='/kcsapi/api_req_map/next')this.node(body);
    else if(api==='/kcsapi/api_port/port')this.sortie=null;
    else if(['/kcsapi/api_req_sortie/battleresult','/kcsapi/api_req_combined_battle/battleresult'].includes(api)&&this.sortie&&!this.sortie.consumed){
      const s=this.sortie;s.consumed=true;
      const rank=String(body.api_win_rank||'').toUpperCase();
      if(!s.node||!nodes[s.area]?.includes(s.node)||!['S','A'].includes(rank))return;
      const row={at:this.now(),area:s.area,node:s.node,rank,fish:fishResult(body,store)},next=[...this.rows,row].slice(-2000);
      const release=this.updateGate?.enter();
      try{fs.mkdirSync(this.directory,{recursive:true,mode:0o700});const file=this.file(),backup=file+'.bak',content=JSON.stringify({version:1,rows:next});
        const previous=JSON.stringify({version:1,rows:this.rows.length?this.rows:next});
        const space=reserveCacheSpaceSync(path.join(this.directory,'recommendation-cache'),{limitBytes:this.getCacheLimit(),replace:[file,backup],bytes:Buffer.byteLength(content)+Buffer.byteLength(previous),now:this.now()});
        if(!space.fits)throw Error('缓存空间不足');
        if(this.badPrimary){try{fs.copyFileSync(file,`${file}.corrupt-${crypto.randomUUID()}`,fs.constants.COPYFILE_EXCL);}catch(e){if(e.code!=='ENOENT')throw e;}}
        atomicWriteSync(backup,previous);atomicWriteSync(file,content);this.badPrimary=false;this.rows=next;}
      catch(e){this.error=e.message;this.updateGate?.failed?.('saury_write');}
      finally{void trackPending(this.pendingWrites,()=>this.onChange(),release).catch(()=>{});}
    }
  }
  node(body){if(!this.sortie)return;const n=Number(body?.api_no);if(!Number.isSafeInteger(n)||n<=0){this.sortie.node=null;return;}
    if(this.sortie.cell===n)return;this.sortie.cell=n;this.sortie.node=cells[this.sortie.area]?.[n]||null;this.sortie.consumed=false;}
}
module.exports={SauryHistory,fishResult,summarize};
