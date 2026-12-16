'use strict';
const fs=require('fs'),path=require('path'),crypto=require('crypto');
const {cacheFiles,removeCacheFile,reserveCacheSpace}=require('../cache/disk_cache_budget');
const {DEFAULTS}=require('../../config/computation_settings');
const DAY=86400000;
const accountKey=store=>{const id=store?.info?.basic?.api_member_id;return id?crypto.createHash('sha256').update(String(id)).digest('hex'):null;};
// Previous releases keyed objectives by their full definition. These earlier
// stricter targets are valid evidence for the corrected, less strict goals.
const PREVIOUS_GOAL_KEYS={
  B10:{'41eb7d0b7af1e0331b9861a24157b326d3401d8ebf281c9cb2c90f7b934cf8b8':'6ee2ba1512791f8fc95aa95cee800feac1bc1c3aaf0dad678f065ac5da3b3080'},
  B139:{
    '0cc62b4442e1f05182196c13384cf412e29c97096d27add1947f558ae53995b8':'8ad9bde797ee5032d80b4bfb2c54895670798437dd474beab913459d66872a3c',
    '94aa02b5b1a0f84de7b956c5115b2414694d034fa83702e765bf77ede20c1d7d':'12a22f5d8d6aa058c25e6685494bb4f56a87b61a9a8c1ba3ad7f423e6f4d8c0c'
  }
};
function observedGoalValue(task,goal,row){
  const oldKey=PREVIOUS_GOAL_KEYS[task.code]?.[goal.key];
  return Math.max(Number(row?.goals?.[goal.key])||0,oldKey?Number(row?.goals?.[oldKey])||0:0);
}
// P318's second objective is a current, claim-time equipment condition, not
// an accumulated event. Only unlocked instances actually carried by owned
// ships are counted; missing inventory/lock data never invents a match.
function equippedGoalCount(store,task,goal){
  if(task?.code!=='P318'||goal?.kind!=='equippedItems'||goal.ownerScope!=='anyShip'||
    goal.unlockedAtClaim!==true||!Array.isArray(goal.masterIds)||!Number.isSafeInteger(goal.count)||
    !task.goals?.some(item=>item.key===goal.key))return null;
  const ships=store?.info?.ships,items=store?.info?.equips;
  if(!ships||!items||typeof ships!=='object'||typeof items!=='object')return 0;
  const worn=new Set(Object.values(ships).flatMap(ship=>[...(Array.isArray(ship.api_slot)?ship.api_slot:[]),ship.api_slot_ex]).filter(id=>Number.isSafeInteger(id)&&id>0));
  let count=0;for(const id of worn){const item=items[id];
    if(item?.api_locked===0&&goal.masterIds.includes(Number(item.api_slotitem_id)))count++;}
  return Math.min(goal.count,count);
}
// Quest resets use 05:00 JST; quarterly resets start in March, June,
// September and December. Annual reset dates differ by quest, so they are
// cleared when a claim is observed rather than guessed from the calendar.
function cycle(period,now){
  const date=new Date(now+4*3600000),day=Math.floor((now+4*3600000)/DAY);
  if(String(period).includes('日常')||period==='daily')return `day:${day}`;
  if(String(period).includes('周常')||period==='weekly')return `week:${day-(date.getUTCDay()+6)%7}`;
  if(String(period).includes('月常')||period==='monthly')return `month:${date.getUTCFullYear()}-${date.getUTCMonth()+1}`;
  if(String(period).includes('季常')||period==='quarterly'){
    let year=date.getUTCFullYear(),month=Math.floor((date.getUTCMonth()+1)/3)*3-1;
    if(month<0){year--;month=11;}return `quarter:${year}-${month+1}`;
  }
  return 'claim';
}
// Same-day objectives reset independently from the task's own yearly,
// weekly, or one-time lifecycle. Other goals retain their original cycle.
const goalCycle=(goal,now)=>goal?.withinDay===true||goal?.within==='sameDay'?cycle('daily',now):null;

// A correction is an independent counter, not an offset: the observation may
// already be capped when the player lowers the displayed count.
function correction(row,goal,day){
  const entry=row?.manual?.[goal.key];
  if(!Number.isSafeInteger(entry?.value)||entry.value<0||entry.value>goal.count)return null;
  if(day&&entry.day!==day&&!(goal.latchUntilMonthlyReset&&entry.value===goal.count))return 0;
  return entry.value;
}
function readCount(store,task,goal,row,now,corrected,observedOnly=false){
  const equipped=equippedGoalCount(store,task,goal);if(equipped!==null)return equipped;
  if(!row)return 0;
  const day=goalCycle(goal,now),manual=observedOnly?null:correction(row,goal,day);
  if(manual!==null){corrected?.add(`${task.id}:${goal.key}`);return manual;}
  const latched=goal.latchUntilMonthlyReset===true&&Number(row.goals?.[goal.key])>=goal.count;
  if(day&&row.goalCycles?.[goal.key]!==day&&!latched)return 0;
  const n=observedGoalValue(task,goal,row);
  return Number.isSafeInteger(n)&&n>0?Math.min(n,goal.count):0;
}
const isMap=value=>value!==null&&typeof value==='object'&&!Array.isArray(value);
function readRecord(file){
  const body=fs.readFileSync(file,'utf8'),saved=JSON.parse(body);
  if(Number.isInteger(saved?.version)&&saved.version>1)throw Error('任务记录版本过新');
  if(saved?.version!==1||!isMap(saved.records)||('snapshots' in saved&&!isMap(saved.snapshots)))throw new SyntaxError('任务记录格式无效');
  return {body,saved};
}
async function syncDirectory(file){
  // Windows flushes the file handle before rename and does not open directory handles this way.
  if(process.platform==='win32')return;
  const directory=await fs.promises.open(path.dirname(file),'r');
  try{await directory.sync();}finally{await directory.close();}
}
function loadRecord(file,backup){
  try{return readRecord(file);}catch(mainError){
    if(mainError.code!=='ENOENT'&&!(mainError instanceof SyntaxError))throw mainError;
    let valid;
    try{valid=readRecord(backup);}catch(backupError){
      if(backupError.code==='ENOENT'){
        if(mainError.code==='ENOENT')return null;
        throw mainError;
      }
      throw Error(`主文件：${mainError.message}；备份：${backupError.message}`);
    }
    return {...valid,fromBackup:true};
  }
}
async function writeRecord(file,body){
  const temp=`${file}.${crypto.randomUUID()}.tmp`;
  const handle=await fs.promises.open(temp,'wx',0o600);
  try{
    try{await handle.writeFile(body);await handle.sync();}finally{await handle.close();}
    for(let attempt=0;;attempt++)try{await fs.promises.rename(temp,file);break;}
    catch(e){if(!['EBUSY','EPERM','EACCES'].includes(e.code)||attempt>=3)throw e;await new Promise(r=>setTimeout(r,40*(attempt+1)));}
    await syncDirectory(file);
  }finally{await fs.promises.rm(temp,{force:true});}
}
class QuestProgress {
  constructor(storageDir,{now=()=>Date.now(),getCacheLimit=()=>DEFAULTS.cacheLimitMiB*1024**2,updateGate}={}){
    const releaseInitialization=updateGate?.enter();
    try{
    // Old progress files mix manual and observed values, so preserve them but
    // do not treat them as game observations in the new store.
    this.file=path.join(storageDir,'quest-observations.json');this.root=path.join(storageDir,'recommendation-cache');
    this.now=now;this.getCacheLimit=getCacheLimit;this.updateGate=updateGate;this.closed=false;this.pending=Promise.resolve();this.records={};this.snapshots={};this.error=null;this.lastError=null;
    this.backup=this.file+'.bak';this.lastBody=null;
    try{
      const record=loadRecord(this.file,this.backup);
      if(record){this.records=record.saved.records;this.snapshots=record.saved.snapshots||{};this.lastBody=record.body;}
      // Serve the validated backup immediately. Serialize its repair ahead of every later save.
      if(record?.fromBackup){const release=this.updateGate?.enter();this.pending=writeRecord(this.file,record.body).catch(e=>{this.lastError=`任务记录主文件恢复失败：${e.message}`;}).finally(()=>release?.());}
    }catch(e){this.error=`任务记录读取失败：${e.message}`;}
    }finally{releaseInitialization?.();}
  }
  dispose(){this.closed=true;return this.pending;}
  enqueue(fn){
    if(this.closed)return Promise.reject(Object.assign(Error('任务记录已关闭'),{code:'BUSY'}));
    let release;try{release=this.updateGate?.enter();}catch(e){return Promise.reject(e);}
    const result=this.pending.then(fn).catch(e=>{this.lastError=e.message;this.updateGate?.failed?.('quest_write');throw e;}).finally(()=>release?.());
    this.pending=result.catch(()=>{});return result;
  }
  getQuestSnapshot(account){
    if(typeof account!=='string'||!/^[a-f0-9]{64}$/.test(account))return null;
    const value=this.snapshots[account];return value?JSON.parse(JSON.stringify(value)):null;
  }
  saveQuestSnapshot(account,value){
    if(typeof account!=='string'||!/^[a-f0-9]{64}$/.test(account)||!value||typeof value!=='object')return Promise.resolve(false);
    const snapshot=JSON.parse(JSON.stringify(value));
    return this.enqueue(async()=>{
      if(this.error)throw Error(this.error);
      const snapshots={...this.snapshots,[account]:snapshot};
      await this.persist(this.records,snapshots);this.snapshots=snapshots;return true;
    });
  }
  get(store,task,goal,{observedOnly=false}={}){
    const now=this.now(),account=accountKey(store),row=account&&this.records[account]?.[task.code||task.progressCode];
    const valid=row&&row.id===task.id&&row.cycle===cycle(task.period,now);
    return readCount(store,task,goal,valid?row:null,now,null,observedOnly);
  }
  getMany(store,tasks,corrected){
    const account=accountKey(store),now=this.now(),entries=account?this.records[account]||{}:{},result=new Map();
    for(const task of tasks||[]){
      const row=entries[task.code||task.progressCode],valid=row&&row.id===task.id&&row.cycle===cycle(task.period,now);
      for(const goal of task.goals||[])if(goal.key)
        result.set(`${task.id}:${goal.key}`,readCount(store,task,goal,valid?row:null,now,corrected));
    }
    return result;
  }
  correct(resolve,updates,start){
    return this.enqueue(async()=>{
      // Validate only changed rows, after earlier observations settle. Build a
      // private patch first: a stale or invalid row must reject the whole edit.
      const current=resolve();if(!current)return false;
      const {store,task}=current,account=accountKey(store),code=task.code||task.progressCode;
      const now=this.now(),period=cycle(task.period,now),patch={};
      if(!account||!code||!updates.length||period!==cycle(task.period,start))return false;
      const tasks=this.records[account]||{},old=tasks[code];
      const row=old?.id===task.id&&old.cycle===period?{...old}:{id:task.id,cycle:period,goals:{}};
      for(const {key,expected,value} of updates){
        const goal=task.goals.find(item=>item.key===key);
        if(!goal||!key||Object.hasOwn(patch,key)||!Number.isSafeInteger(value)||value<0||value>goal.count||
          readCount(store,task,goal,row,now)!==expected||goalCycle(goal,now)!==goalCycle(goal,start))return false;
        patch[key]={value,day:goalCycle(goal,now)};
      }
      if(this.error)throw Error(this.error);
      row.manual={...row.manual,...patch};
      if([0,1,2].includes(task.progressFlag))row.flag=task.progressFlag;
      const records={...this.records,[account]:{...tasks,[code]:row}};
      await this.persist(records);this.records=records;return true;
    });
  }
  increment(store,task,goal){
    return this.incrementMany(store,[{task,goal}]);
  }
  incrementMany(store,updates){
    // Batch one observed event in a single atomic write and serialize it with
    // reconciliation and explicit cache clearing.
    const account=accountKey(store),at=this.now();
    if(!account||!updates.length)return Promise.resolve(false);
    const prepared=updates.map(({task,goal,amount=1})=>({task,goal,amount:Number.isSafeInteger(amount)&&amount>0?amount:0,period:cycle(task.period,at)}));
    return this.enqueue(async()=>{
      if(this.error)throw Error(this.error);
      const records=JSON.parse(JSON.stringify(this.records)),tasks=records[account]||{};let changed=false;
      for(const {task,goal,amount,period} of prepared){
        if(!amount)continue;
        const code=task.code||task.progressCode;if(!code)continue;
        const old=tasks[code],row=old?.cycle===period&&old.id===task.id?old:{id:task.id,cycle:period,goals:{}};
        const day=goalCycle(goal,at);
        const latched=goal.latchUntilMonthlyReset===true&&Number(row.goals?.[goal.key])>=goal.count;
        if(day&&row.goalCycles?.[goal.key]!==day&&!latched){row.goalCycles={...row.goalCycles,[goal.key]:day};row.goals[goal.key]=0;changed=true;}
        if([0,1,2].includes(task.progressFlag)&&(![0,1,2].includes(row.flag)||task.progressFlag>row.flag)){row.flag=task.progressFlag;changed=true;}
        const before=observedGoalValue(task,goal,row),next=Math.min(goal.count,before+amount);
        if(next!==before){row.goals[goal.key]=next;changed=true;}
        const manual=correction(row,goal,day);
        if(manual!==null&&manual<goal.count){
          row.manual[goal.key]={value:Math.min(goal.count,manual+amount),day};changed=true;
        }
        tasks[code]=row;
      }
      if(!changed)return false;
      records[account]=tasks;await this.persist(records);this.records=records;return true;
    });
  }
  reconcile(store,liveTasks){
    const account=accountKey(store);if(!account||!Array.isArray(liveTasks))return Promise.resolve();
    const observed=liveTasks.filter(row=>Number.isSafeInteger(Number(row?.api_no))&&[1,2,3].includes(Number(row?.api_state)))
      .map(row=>({id:Number(row.api_no),state:Number(row.api_state),flag:row.api_progress_flag==null?null:Number(row.api_progress_flag)}));
    return this.enqueue(async()=>{
      if(this.error)throw Error(this.error);
      const records=JSON.parse(JSON.stringify(this.records)),tasks=records[account];if(!tasks)return;
      let changed=false;
      for(const row of Object.values(tasks)){
        const actual=observed.find(item=>item.id===row.id);if(!actual)continue;
        if(actual.state===3)continue;
        if(![0,1,2].includes(actual.flag))continue;
        if([0,1,2].includes(row.flag)&&actual.flag<row.flag){row.goals={};delete row.manual;changed=true;}
        if(row.flag!==actual.flag){row.flag=actual.flag;changed=true;}
      }
      if(!Object.keys(tasks).length)delete records[account];
      if(changed){await this.persist(records);this.records=records;}
    });
  }
  clearTask(store,id){
    const account=accountKey(store);if(!account)return Promise.resolve();
    return this.enqueue(async()=>{
      const records=JSON.parse(JSON.stringify(this.records)),tasks=records[account]||{};
      for(const [code,row] of Object.entries(tasks))if(row.id===id)delete tasks[code];
      if(!Object.keys(tasks).length)delete records[account];
      if(JSON.stringify(records)!==JSON.stringify(this.records)){await this.persist(records);this.records=records;}
    });
  }
  async persist(records,snapshots=this.snapshots){
    const body=JSON.stringify({version:1,records,...Object.keys(snapshots).length?{snapshots}:{}});
    const previous=this.lastBody;
    await fs.promises.mkdir(path.dirname(this.file),{recursive:true,mode:0o700});
    const space=await reserveCacheSpace(this.root,{limitBytes:this.getCacheLimit(),replace:[this.file,this.backup],
      bytes:Buffer.byteLength(body)+Buffer.byteLength(previous??body),allowEviction:false});
    if(!space.fits)throw Error('游戏数据缓存空间不足，请清理缓存或提高上限');
    if(previous!==null)await writeRecord(this.backup,previous);
    await writeRecord(this.file,body);
    this.lastBody=body;this.lastError=null;
    if(previous===null){
      // The primary is already committed. Keep memory consistent even if seeding the backup fails.
      try{await writeRecord(this.backup,body);}catch(e){this.lastError=`任务记录备份失败：${e.message}`;}
    }
  }
  inspectCache(){return this.enqueue(async()=>{try{const files=await cacheFiles(this.root,'gameData');return {files:files.length,bytes:files.reduce((n,f)=>n+f.size,0),...(this.error||this.lastError?{writeError:this.error||this.lastError}:{})};}catch(e){return {files:null,bytes:null,error:e.message};}});}
  clearCache(){return this.enqueue(async()=>{const files=await cacheFiles(this.root,'gameData');let removed=0,failed=0;
    for(const file of [this.backup,this.file])if(files.some(f=>f.file===file)){
      if(!await removeCacheFile(file))return {removed,failed:1};removed++;
    }
    this.records={};this.snapshots={};this.lastBody=null;this.error=null;this.lastError=null;
    for(const f of files)if(f.file!==this.file&&f.file!==this.backup){if(await removeCacheFile(f.file))removed++;else failed++;}
    return {removed,failed};});}
}
module.exports={QuestProgress,accountKey,cycle};
