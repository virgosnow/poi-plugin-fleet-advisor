'use strict';
const fs=require('node:fs'),path=require('node:path'),{randomUUID}=require('node:crypto');
const {promisify}=require('node:util'),zlib=require('node:zlib');
const gzip=promisify(zlib.gzip),gunzip=promisify(zlib.gunzip),io=fs.promises;
const {DEFAULTS}=require('../../config/computation_settings');
const {cacheFiles,removeCacheFile,reserveCacheSpace}=require('../cache/disk_cache_budget');

// Roll over the active segment, never the archive. Leave headroom for a live
// sortie to grow in place, even after an import has started a new segment.
const TARGET=4*1024**2,MAX_OUTPUT=2*TARGET,MAX_COMPRESSED=MAX_OUTPUT+65536,ROWS=2048;
const messages={
  BUSY:'战斗记录正在维护或已关闭',INVALID:'战斗记录或账号格式无效',CORRUPT:'战斗记录损坏或版本不兼容，未覆盖原记录',
  TOO_LARGE:'单条战斗记录过大',LIMIT:'缓存空间不足，未保存新战斗记录',ENOSPC:'磁盘空间不足，无法保存战斗记录',
  UNSAFE:'战斗记录目录或文件不安全',IO:'战斗记录读写失败，请检查磁盘和目录权限',CLEAR:'部分战斗记录未能清除',
};
function failure(code){return Object.assign(Error(messages[code]),{code});}
function safeError(e){return failure(Object.hasOwn(messages,e?.code)?e.code:'IO');}
function valid(row){
  if(!row||Array.isArray(row)||typeof row.id!=='string'||!row.id.length)return false;
  if(row.nodes===undefined)return true;
  if(!Array.isArray(row.nodes))return false;
  for(const n of row.nodes)if(!n||typeof n!=='object'||Array.isArray(n)||n.fingerprint!=null&&typeof n.fingerprint!=='string')return false;
  return true;
}
function pick(row,fields){return Object.fromEntries(fields.filter(k=>Object.hasOwn(row,k)).map(k=>[k,row[k]]));}
const fields=['id','at','endAt','source','mode','area','fleet','partial','match','combined','ownCombined','responseOnly','rank'];
const nodeFields=['cell','node','boss','at','endAt','fingerprint','rank','mvp','escortMvp','formation','smoke','airState','support','nightSupport','enemyIds',
  'enemyHpAfter','hpAfter','maxHp','combined','dropShipId','exp','eventId','airBaseWaves','enemyHpSource','hpSource','flagshipSunk','enemyCombinedOnly','airBaseIds'];
const forecastFields=['model','at','routeKey','target','paths','samples','questCodes','arrival','sVictory','aOrBetter','bossS','flagship','eligible',
  'area','fleet','phase','applicable','targetNodes','nodes','landBases','support','provenance','routeProbability','pathProbabilities'];
function summary(row){
  const result=pick(row,fields);
  if(typeof row.reason==='string')result.reason=row.reason;
  if(row.nodes)result.nodes=row.nodes.map(node=>pick(node,nodeFields));
  if(row.forecast!==undefined)result.forecast=row.forecast?pick(row.forecast,forecastFields):null;
  return result;
}
function fingerprints(row){return (row.nodes||[]).map(n=>n.fingerprint).filter(Boolean);}
function indexRow(index,segment,row){
  if(index.byId.has(row.id)||fingerprints(row).some(fp=>index.byNode.has(fp)))throw failure('CORRUPT');
  index.byId.set(row.id,{segment,summary:summary(row)});
  for(const fp of fingerprints(row))index.byNode.set(fp,row.id);
}
function sameFile(a,b){return a.file===b.file&&a.size===b.size&&a.time===b.time&&a.changeTime===b.changeTime;}
async function readSegment(index,segment){
  const entry=index.files[segment];
  if(!entry.size||entry.size>MAX_COMPRESSED)throw failure('CORRUPT');
  const handle=await io.open(entry.file,fs.constants.O_RDONLY|(fs.constants.O_NOFOLLOW||0));
  let bytes;
  try{
    const stat=await handle.stat();
    if(!stat.isFile()||stat.size!==entry.size||stat.ctimeMs!==entry.changeTime||stat.mtimeMs!==entry.time)throw failure('CORRUPT');
    // Bound the input even if another process grows the file after stat().
    bytes=Buffer.alloc(entry.size);
    for(let offset=0;offset<bytes.length;){
      const {bytesRead}=await handle.read(bytes,offset,bytes.length-offset);
      if(!bytesRead)throw failure('CORRUPT');offset+=bytesRead;
    }
  }finally{await handle.close();}
  let data;
  try{data=JSON.parse(await gunzip(bytes,{maxOutputLength:MAX_OUTPUT}));}catch(_){throw failure('CORRUPT');}
  if(data?.version!==1||data.key!==index.key||data.segment!==segment||!Array.isArray(data.rows)||
    !data.rows.length||data.rows.length>ROWS||!data.rows.every(valid))throw failure('CORRUPT');
  return data.rows;
}
async function ensureDirectory(directory,recursive=false){
  try{await io.mkdir(directory,{mode:0o700,recursive});}catch(e){if(e.code!=='EEXIST')throw e;}
  const stat=await io.lstat(directory);
  if(!stat.isDirectory()||stat.isSymbolicLink())throw failure('UNSAFE');
}
async function metadata(file){
  const stat=await io.lstat(file);
  if(!stat.isFile()||stat.isSymbolicLink())throw failure('UNSAFE');
  return {file,size:stat.size,time:stat.mtimeMs,changeTime:stat.ctimeMs};
}
async function stage(write){
  const temp=`${write.file}.${randomUUID()}.tmp`,handle=await io.open(temp,'wx',0o600);
  write.temp=temp;
  try{await handle.writeFile(write.bytes);await handle.sync();}finally{await handle.close();}
}
async function publish(write,previous){
  // A file may have changed since the index was read. Never treat a new
  // destination (including a case alias on Windows) as our existing tail.
  let current;
  try{current=await metadata(write.file);}catch(e){if(e.code!=='ENOENT')throw e;}
  if(previous?!current||!sameFile(previous,current):current)throw failure('UNSAFE');
  await io.rename(write.temp,write.file);write.temp=null;
  return metadata(write.file);
}

class BattleArchive{
  constructor(storageDir,{getCacheLimit=()=>DEFAULTS.cacheLimitMiB*1024**2,updateGate,onChange}={}){
    this.root=path.resolve(storageDir,'recommendation-cache');this.directory=path.join(this.root,'battles');
    this.getCacheLimit=getCacheLimit;this.updateGate=updateGate;this.onChange=onChange;
    this.pending=Promise.resolve();this.notifications=Promise.resolve();this.closed=false;this.index=null;this.setError(null);
  }
  setError(code){this.errorCode=code;this.error=code?messages[code]:null;}
  // Admit on the caller's stack, including time spent behind other operations.
  // Notifications are serialized separately: a listener can await list/inspect
  // without deadlocking the writer or causing a read/notification feedback loop.
  enqueue(operation,write=false){
    let release;
    try{if(this.closed)throw failure('BUSY');release=this.updateGate?.enter('observation_write');}
    catch(e){return Promise.reject(safeError(e));}
    const task=this.pending.then(async()=>{
      const previous=this.error;let changed=false;
      try{
        const result=await operation();
        if(write){
          changed=!!(result.added||result.updated||result.removed);
          if(result.failed)this.setError('CLEAR');
          else if(changed||'removed' in result)this.setError(null);
        }
        return result;
      }catch(e){
        const error=safeError(e);this.index=null;this.setError(error.code);throw error;
      }finally{
        if(write&&this.onChange&&(changed||previous!==this.error)){
          this.notifications=this.notifications.then(()=>this.onChange()).catch(()=>{}).finally(()=>release?.());
        }else release?.();
      }
    });
    this.pending=task.catch(()=>{});return task;
  }
  async dispose(){this.closed=true;await this.pending;await this.notifications;this.index=null;}
  filename(key,segment){return path.join(this.directory,`${key}-${segment}.json.gz`);}
  async load(key){
    if(typeof key!=='string'||!/^[a-f0-9]{64}$/.test(key))throw failure('INVALID');
    const files=(await cacheFiles(this.root,'battles')).filter(f=>path.basename(f.file).startsWith(key+'-')&&f.file.endsWith('.gz'));
    files.sort((a,b)=>a.file.length-b.file.length||a.file.localeCompare(b.file));
    if(this.index?.key===key&&files.length===this.index.files.length&&files.every((f,i)=>sameFile(f,this.index.files[i])))return this.index;
    // Only keep one account's lightweight summaries. The gzip files alone are
    // authoritative; no separate manifest can fall behind a committed rename.
    const index={key,files,byId:new Map(),byNode:new Map()};
    for(let i=0;i<files.length;i++){
      if(files[i].file!==this.filename(key,i))throw failure('CORRUPT');
      for(const row of await readSegment(index,i))indexRow(index,i,row);
    }
    this.index=index;return index;
  }
  list(key){return this.enqueue(async()=>structuredClone(Array.from((await this.load(key)).byId.values(),entry=>entry.summary)));}
  page(key,query){return this.enqueue(async()=>{
    // Evaluate the pure projection on cached summaries. Clone only the page,
    // never the entire archive on each filter change or navigation click.
    const {historyPage}=require('../../domain/combat/battle_validation');
    const rows=Array.from((await this.load(key)).byId.values(),entry=>entry.summary);
    return structuredClone(historyPage(rows,query));
  });}
  get(key,id){return this.enqueue(async()=>{
    const index=await this.load(key),entry=index.byId.get(id);if(!entry)return null;
    const row=(await readSegment(index,entry.segment)).find(row=>row.id===id);
    if(!row)throw failure('CORRUPT');return row;
  });}
  append(key,row){return this.appendMany(key,[row]);}
  appendMany(key,records){return this.save(key,records,false);}
  upsert(key,row){return this.save(key,[row],true);}
  save(key,records,update){
    // Capture mutable live snapshots before yielding to the queued operation.
    let rows;try{rows=structuredClone(records);}catch(_){rows=null;}
    return this.enqueue(async()=>{
      if(!Array.isArray(rows)||!rows.every(valid))throw failure('INVALID');
      const index=await this.load(key),ids=new Set(),nodes=new Set(),added=[];
      const result={added:0,duplicates:0,...(update?{updated:0}:{})};
      for(const row of rows){
        const existing=index.byId.get(row.id),fps=fingerprints(row);
        if((existing&&!update)||ids.has(row.id)||fps.some(fp=>nodes.has(fp)||(index.byNode.has(fp)&&index.byNode.get(fp)!==row.id))){
          result.duplicates++;continue;
        }
        if(existing){
          const segment=existing.segment,full=await readSegment(index,segment),pos=full.findIndex(item=>item.id===row.id);
          if(pos<0)throw failure('CORRUPT');
          if(JSON.stringify(full[pos])===JSON.stringify(row)){result.duplicates++;return result;}
          full[pos]=row;
          await this.commit(index,[await this.encode(key,segment,full.map(item=>JSON.stringify(item)))]);
          for(const fp of fingerprints(existing.summary))index.byNode.delete(fp);
          existing.summary=summary(row);for(const fp of fps)index.byNode.set(fp,row.id);
          result.updated++;return result;
        }
        ids.add(row.id);for(const fp of fps)nodes.add(fp);added.push(row);
      }
      if(!added.length)return result;
      let segment=Math.max(0,index.files.length-1);
      let lines=index.files.length?(await readSegment(index,segment)).map(item=>JSON.stringify(item)):[];
      let size=lines.reduce((n,line)=>n+Buffer.byteLength(line)+1,0),start=0;
      const writes=[];
      for(let i=0;i<added.length;i++){
        const line=JSON.stringify(added[i]),length=Buffer.byteLength(line)+1;
        if(length>TARGET)throw failure('TOO_LARGE');
        if(lines.length&&(lines.length>=ROWS||size+length>TARGET)){
          if(i>start)writes.push(await this.encode(key,segment,lines));
          segment++;lines=[];size=0;start=i;
        }
        lines.push(line);size+=length;indexRow(index,segment,added[i]);
      }
      writes.push(await this.encode(key,segment,lines));
      await this.commit(index,writes);result.added=added.length;return result;
    },true);
  }
  async encode(key,segment,lines){
    const text=`{"version":1,"key":"${key}","segment":${segment},"rows":[${lines.join(',')}]}`;
    if(Buffer.byteLength(text)>MAX_OUTPUT)throw failure('TOO_LARGE');
    return {segment,file:this.filename(key,segment),bytes:await gzip(text,{level:3})};
  }
  async commit(index,writes){
    // Preflight the entire batch (including the replaced tail) before touching
    // history. A failed individual rename leaves its previous segment intact.
    const space=await reserveCacheSpace(this.root,{limitBytes:this.getCacheLimit(),replace:writes.map(w=>w.file),
      bytes:writes.reduce((sum,w)=>sum+w.bytes.length,0)});
    if(!space.fits)throw failure('LIMIT');
    await ensureDirectory(path.dirname(this.root),true);await ensureDirectory(this.root);await ensureDirectory(this.directory);
    try{
      // Stage everything first so even ENOSPC on the last write leaves the
      // old tail untouched. A crash between renames can be retried by ID.
      for(const write of writes)await stage(write);
      for(const write of writes)index.files[write.segment]=await publish(write,index.files[write.segment]);
    }finally{for(const write of writes)if(write.temp)await removeCacheFile(write.temp);}
  }
  inspect(){return this.enqueue(async()=>{
    const status=this.error?{writeError:this.error}:{};
    try{
      const files=await cacheFiles(this.root,'battles');
      return {...status,files:files.length,bytes:files.reduce((sum,file)=>sum+file.size,0)};
    }catch(e){return {...status,files:null,bytes:null,error:safeError(e).message};}
  });}
  clear(){return this.enqueue(async()=>{
    this.index=null;let removed=0,failed=0;
    for(const file of await cacheFiles(this.root,'battles')){
      if(await removeCacheFile(file.file))removed++;else failed++;
    }
    return {removed,failed};
  },true);}
}
module.exports={BattleArchive};
