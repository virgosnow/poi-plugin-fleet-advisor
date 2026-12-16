'use strict';
// File-only handoff. Never require either installation or serialize a poi store.
const fs=require('fs'),path=require('path'),os=require('os'),crypto=require('crypto');
const hash=bytes=>crypto.createHash('sha256').update(bytes).digest('hex');
const MAX_BYTES=1024*1024,MAX_AGE=24*60*60*1000;
const loaded=new Map();
function check(ok,message='Invalid bootstrap draft structure'){
  if(!ok)throw Error(message);
}
function digest(value){
  check(typeof value==='string'&&/^[a-f0-9]{64}$/.test(value),'Invalid bootstrap digest');return value;
}
function accountHash(store){
  const id=store?.info?.basic?.api_member_id;
  check(Number.isSafeInteger(id)&&id>0||typeof id==='string'&&id.trim()===id&&id.length>0&&!/^(?:0+|null|undefined)$/.test(id),
    'Missing bootstrap account');
  return hash(String(id));
}

// captureWorkbenches produces JSON data. Reject private data even in branches
// we discard, and never invoke caller-provided getters or serialization hooks.
const privateKey=/^(?:__proto__|prototype|constructor|toJSON|api_token|api_member_id|api_data|api_result|api_basic|memberId|account(?:Id|Hash)?|(?:raw)?observation|(?:raw|game|api)?response|postBody|token|cookie|authorization|store)$/i;
function checkInput(value,depth=0){
  check(depth<64);
  if(typeof value==='string'){
    check(!/api_token|api_member_id|["']api_data["']\s*:/i.test(value),'Sensitive bootstrap field');return;
  }
  if(value===null||typeof value==='boolean'||Number.isFinite(value))return;
  check(typeof value==='object');
  const array=Array.isArray(value),proto=Object.getPrototypeOf(value);
  check(array||proto===null||Object.getPrototypeOf(proto)===null);
  const keys=Reflect.ownKeys(value);
  if(array)check(keys.length===value.length+1);
  for(const key of keys){
    if(array&&key==='length')continue;
    check(typeof key==='string'&&!privateKey.test(key),'Sensitive bootstrap field');
    if(array)check(/^(?:0|[1-9]\d*)$/.test(key)&&Number(key)<value.length);
    const prop=Object.getOwnPropertyDescriptor(value,key);
    check(prop.enumerable&&Object.hasOwn(prop,'value'));checkInput(prop.value,depth+1);
  }
}
function record(value){check(value&&typeof value==='object'&&!Array.isArray(value));return value;}
function fields(value,schema,required=[]){
  record(value);
  for(const name of required)check(Object.hasOwn(value,name));
  const result={};
  for(const [key,item] of Object.entries(value)){
    check(Object.hasOwn(schema,key),'Unexpected bootstrap draft field');
    const projected=schema[key](item);
    if(projected!==undefined)result[key]=projected;
  }
  return result;
}
function list(value,max,min=0){check(Array.isArray(value)&&value.length>=min&&value.length<=max);return value;}
function integer(value,min=1,max=Number.MAX_SAFE_INTEGER){check(Number.isSafeInteger(value)&&value>=min&&value<=max);return value;}
const bool=value=>{check(typeof value==='boolean');return value;};
const oneOf=(...options)=>value=>{check(options.includes(value));return value;};
const text=pattern=>value=>{check(typeof value==='string'&&pattern.test(value));return value;};
const nullable=read=>value=>value===null?null:read(value);
const reset=(read,empty)=>value=>{read(value);return empty;};
const emptyList=value=>{check(Array.isArray(value));return [];};
const fleet=value=>integer(value,1,4),index=value=>integer(value,0,10000);
const phase=oneOf('','gauge1','gauge2','gauge3','gimmick');
const area=text(/^[1-7]-[1-6]$/),node=text(/^(?:[A-Z]\d?|Start\d*|\d{1,2})$/);
const routeKey=text(/^(?!(?:constructor|prototype|__proto__)$)[A-Za-z0-9][A-Za-z0-9:._+>\-]{0,191}$/);
const currentRoute=value=>value===''?'':routeKey(value);
const kinds=['manual','normal','expedition','practice'];
const mode=oneOf(...kinds,'settings','当前舰队','常规海域','远征','演习','设置','現在の艦隊','通常海域','遠征','演習','設定','目前艦隊','常規海域','自定义 JSON','编成方案','手动方案');
function unique(values){check(new Set(values).size===values.length,'Duplicate bootstrap instance or selection');return values;}
function owned(table,id){
  integer(id);check(table&&Object.hasOwn(table,id)&&table[id]?.api_id===id,'Missing or changed bootstrap instance');return table[id];
}
function shipIds(store,ids){return unique(list(ids,4096).map(id=>owned(store.info.ships,id).api_id));}
function disclosures(store,value){
  for(const [key,open] of Object.entries(record(value))){
    check(/^[1-9]\d*$/.test(key));owned(store.info.ships,Number(key));bool(open);
  }
  return value;
}
function equipment(store,used,id){
  if(id===-1)return id;
  owned(store.info.equips,id);check(!used.has(id),'Duplicate bootstrap equipment instance');used.add(id);return id;
}
function shipSlots(store,used,value){
  const ships=new Set();
  return list(value,6,6).map(row=>{
    if(row===null)return null;
    const ship=owned(store.info.ships,record(row).id);
    check(!ships.has(row.id),'Duplicate bootstrap ship instance');ships.add(row.id);
    const count=store.const?.$ships?.[ship.api_ship_id]?.api_slot_num??ship.api_slotnum;
    const slots=list(row.slots,5);
    check((count==null||slots.length===count)&&(!Array.isArray(ship.api_slot)||ship.api_slot.length>=slots.length),'Changed bootstrap ship slots');
    check(ship.api_slot_ex!==0||row.ex===-1&&!row.keep?.ex,'Closed bootstrap expansion slot');
    return fields(row,{
      id:integer,slots:items=>items.map(id=>equipment(store,used,id)),ex:id=>equipment(store,used,id),pin:bool,
      keep:locks=>{for(const [key,on] of Object.entries(record(locks)))check(on===true&&(key==='ex'||/^[0-4]$/.test(key)&&Number(key)<slots.length));return locks;},
      imported:bool,preselected:bool,preselectionComplete:bool,automaticFlagship:bool
    },['id','slots','ex','pin','keep']);
  });
}

// The base editor uses zero for an empty plane, unlike ship equipment (-1).
// Keep its plan, not raw api_distance or the last recommendation's warnings.
function landBase(store,map,used,entry){
  const bases=new Set();
  return fields(entry,{warnings:emptyList,bases:rows=>list(rows,3).map(base=>{
    const {areaId,rid}=record(base);
    check(area(map)[0]===String(areaId)&&!bases.has(rid),'Invalid bootstrap airbase');bases.add(rid);
    const live=store.info.airbase?.filter(row=>Number(row.api_area_id)===areaId&&Number(row.api_rid)===rid);
    check(live?.length===1,'Missing or changed bootstrap airbase');
    return fields(base,{
      areaId:integer,rid:id=>integer(id,1,3),mode:m=>integer(m,0,4),modeLocked:bool,modePlanned:bool,targetsLocked:bool,
      targets:targets=>list(targets,2).map(id=>id===''?'':node(id)),
      range:range=>{
        if(range!=null&&typeof range==='object')fields(range,{api_base:index,api_bonus:index},['api_base','api_bonus']);
        else nullable(index)(range);
        return null;
      },
      api_distance:reset(oneOf(null),undefined),
      slots:slots=>list(slots,4,4).map((slot,i)=>{
        check(record(slot).slotId===i+1,'Invalid bootstrap airbase slot');
        const plane=fields(slot,{
          slotId:integer,itemId:nullable(id=>integer(id,0)===0?0:equipment(store,used,id)),
          count:nullable(index),maxCount:nullable(index),state:nullable(index),locked:bool,planned:bool,withinBase:bool
        },['slotId','itemId']);
        if(!plane.planned){
          const actual=live[0].api_plane_info?.find(row=>Number(row.api_squadron_id)===plane.slotId);
          check((actual?.api_slotid??null)===plane.itemId&&(!plane.itemId||
            ['count','maxCount','state'].every((name,k)=>plane[name]==null||plane[name]===actual[['api_count','api_max_count','api_state'][k]])),
          'Changed bootstrap airbase slot');
        }
        return plane;
      })
    },['areaId','rid','mode','slots','targets']);
  })},['bases']);
}
function dictionary(value,keyCheck,read){
  return Object.fromEntries(Object.entries(record(value)).map(([key,item])=>[keyCheck(key),read(item,key)]));
}
function workbench(store,kind,values){
  const used=new Set(),details=value=>disclosures(store,value);
  if(kind==='manual')return fields(values,{sourceFleet:fleet,shipDetails:details},['sourceFleet']);
  const shared={
    slots:value=>shipSlots(store,used,value),fleet:value=>integer(value,kind==='expedition'?2:1,4),attributeDetails:details,
    selectedQuests:codes=>unique(list(codes,1024).map(text(/^[A-Za-z0-9][A-Za-z0-9_.:\-]{0,47}$/))),completedQuests:emptyList,
    shipType:text(/^(?:all|destroyer|coastal|cruiser|battleship|carrier|submarine|other|type:[1-9]\d?)$/),shipLock:oneOf('all','locked','unlocked')
  };
  if(kind==='practice')return fields(values,{
    ...shared,trainingShipIds:ids=>shipIds(store,ids),questsOpen:bool,practiceGoal:text(/^[a-zA-Z-]{1,24}$/),
    // Practice opponent IDs are other players' account numbers, not ship IDs.
    opponentId:reset(nullable(value=>integer(value,0)),null),openOpponents:reset(record,{}),
    practiceFormation:reset(oneOf('auto','lineAhead','doubleLine','lineAbreast','echelon','diamond'),'auto')
  },['slots','fleet']);
  const common={fleet,excluded:ids=>shipIds(store,ids),pathIndex:index,nodeId:nullable(node),routeRulesOpen:bool,
    choices:emptyList,draftContext:reset(nullable(text(/^[\s\S]*$/)),null)};
  function secondary(saved){
    const items=new Set();
    // prepared distinguishes a preselection from an editable fleet. Selecting
    // it runs W.inspect again; no usable flag, revision or forecast survives.
    return fields(saved,{
      ...common,slots:slots=>shipSlots(store,items,slots),prepared:bool,
      landBaseEntry:nullable(entry=>landBase(store,values.area,items,entry)),
      usable:reset(bool,false),revision:reset(index,undefined),combat:reset(nullable(record),null),
      error:reset(value=>{if(typeof value!=='string')oneOf('sortieConflict','recommendationError')(record(value).kind);},''),
      notice:reset(text(/^[\s\S]*$/),'')
    },['slots']);
  }
  const result=fields(values,{
    ...common,...shared,area,purpose:oneOf('clear'),target:id=>id==='boss'?id:node(id),phase,missionId:integer,
    goal:oneOf('great','success','shelling','aviation','asw','torpedo'),incomeUnit:oneOf('trip','hour'),style:oneOf('lower','upper','middle'),
    mapRoute:currentRoute,autoRouteKey:currentRoute,routePhaseAnchor:phase,combatDeferredPhase:reset(phase,''),
    routeDrafts:routes=>dictionary(routes,routeKey,secondary),includeLandBase:bool,
    landBaseDrafts:entries=>dictionary(entries,area,(entry,map)=>landBase(store,map,map===values.area?used:new Set(),entry)),
    expeditionCompleted:reset(bool,false)
  },['slots','fleet']);
  check(!result.autoRouteKey||result.autoRouteKey===result.mapRoute);
  return result;
}
function project(draft,store){
  checkInput(draft);
  const seen=new Set();
  return fields(draft,{mode,workbenches:rows=>list(rows,4,4).map(row=>{
    const kind=oneOf(...kinds)(record(row).kind);
    check(!seen.has(kind),'Duplicate bootstrap workbench');seen.add(kind);
    return fields(row,{kind:oneOf(kind),values:value=>workbench(store,kind,value)},['kind','values']);
  })},['mode','workbenches']);
}

// Check every existing component before creating children; never follow a
// junction, a dangling link or an alias to another handoff file.
function directoryPath(value,create=false){
  check(typeof value==='string'&&path.isAbsolute(value),'Expected absolute bootstrap directory');
  const absolute=path.resolve(value),root=path.parse(absolute).root;
  check(absolute!==root&&(process.platform!=='win32'||/^[a-z]:[\\/]$/i.test(path.parse(value).root)),'Invalid bootstrap directory');
  let current=root;
  for(const part of absolute.slice(root.length).split(path.sep).filter(Boolean)){
    if(process.platform==='win32')check(!/[:*?"<>|\x00-\x1f]|[. ]$/.test(part),'Unsafe bootstrap directory');
    current=path.join(current,part);
    if(create&&!fs.lstatSync(current,{throwIfNoEntry:false}))fs.mkdirSync(current,{mode:0o700});
    const stat=fs.lstatSync(current);
    check(!stat.isSymbolicLink()&&stat.isDirectory(),'Linked or invalid bootstrap directory');
  }
  const real=fs.realpathSync(absolute);
  check(path.relative(absolute,real)==='','Linked bootstrap directory');return real;
}
function paths(directory=path.join(os.homedir(),'.poi-plugin-fleet-advisor','bootstrap'),create=false){
  const root=directoryPath(directory,create);
  return {root,pending:path.join(root,'pending.json'),ready:path.join(root,'ready.json'),
    consumed:id=>path.join(root,`consumed-${digest(id)}.json`)};
}
const stat=file=>fs.lstatSync(file,{bigint:true,throwIfNoEntry:false});
function same(a,b){return a&&b&&a.dev===b.dev&&a.ino===b.ino;}
function absent(file){check(!stat(file),'Bootstrap file already exists or draft already consumed');}
function read(file,max){
  const before=stat(file);
  check(before?.isFile()&&before.nlink===1n&&before.size>0&&before.size<=max,'Missing, linked or invalid bootstrap file');
  const fd=fs.openSync(file,fs.constants.O_RDONLY|(fs.constants.O_NOFOLLOW||0));
  try{
    const opened=fs.fstatSync(fd,{bigint:true});
    check(same(before,opened)&&opened.nlink===1n,'Bootstrap file changed');
    const bytes=Buffer.alloc(Number(before.size)+1);
    const length=fs.readSync(fd,bytes,0,bytes.length,0);
    check(length===Number(before.size)&&same(before,stat(file)),'Bootstrap file changed');
    return {bytes:bytes.subarray(0,length),before};
  }finally{fs.closeSync(fd);}
}
function parse(bytes){
  try{return JSON.parse(bytes.toString('utf8'));}catch{throw Error('Invalid bootstrap JSON');}
}
function exportDraft({installed,snapshotDigest,draft,store,directory}){
  const data={version:1,accountHash:accountHash(store),installed:directoryPath(installed),snapshotDigest:digest(snapshotDigest),
    draft:project(draft,store),capturedAt:Date.now()};
  const bytes=Buffer.from(JSON.stringify(data)),draftDigest=hash(bytes);
  check(bytes.length<=MAX_BYTES,'Bootstrap draft too large');
  const files=paths(directory,true);
  // The offline installer accepts a single pending.json and no other state.
  check(fs.readdirSync(files.root).length===0,'Bootstrap handoff already exists; inspect before exporting');
  const fd=fs.openSync(files.pending,'wx',0o600);
  let created;
  try{
    created=fs.fstatSync(fd,{bigint:true});
    fs.writeFileSync(fd,bytes);fs.fsyncSync(fd);
    check(same(created,stat(files.pending))&&hash(read(files.pending,MAX_BYTES).bytes)===draftDigest,'Bootstrap write verification failed');
  }catch(error){
    if(same(created,stat(files.pending)))fs.unlinkSync(files.pending);
    throw error;
  }finally{fs.closeSync(fd);}
  return {draftDigest};
}
function verified(files,draftDigest,installed){
  absent(files.consumed(draftDigest));
  const pending=read(files.pending,MAX_BYTES),ready=read(files.ready,16384);
  check(hash(pending.bytes)===draftDigest,'Bootstrap draft digest mismatch');
  const data=parse(pending.bytes),proof=parse(ready.bytes);
  const header={version:oneOf(1),snapshotDigest:digest,installed:oneOf(installed)};
  const envelope={...header,draft:record,accountHash:digest,capturedAt:integer};
  const receipt={...header,draftDigest:oneOf(draftDigest)};
  fields(data,envelope,Object.keys(envelope));fields(proof,receipt,Object.keys(receipt));
  check(proof.snapshotDigest===data.snapshotDigest,'Bootstrap snapshot digest mismatch');
  const age=Date.now()-data.capturedAt;
  check(age>=0&&age<=MAX_AGE,'Stale bootstrap draft');
  return {data,pending,ready};
}
function loadDraft({installed,draftDigest,store,directory}){
  const files=paths(directory);loaded.delete(files.root);
  const root=directoryPath(installed),{data,ready,pending}=verified(files,digest(draftDigest),root);
  check(accountHash(store)===data.accountHash,'Bootstrap account mismatch');
  const draft=project(data.draft,store);
  // Only the exporter writes pending.json. Do not silently strip unexpected
  // cached data, duplicate JSON keys or other alterations from disk on load.
  check(Buffer.from(JSON.stringify({...data,draft})).equals(pending.bytes),'Noncanonical bootstrap draft');
  loaded.set(files.root,{draftDigest,installed:root,readyDigest:hash(ready.bytes)});
  return draft;
}
function finishDraft({draftDigest,directory}){
  const files=paths(directory),previous=loaded.get(files.root);
  check(previous&&previous.draftDigest===digest(draftDigest),'Bootstrap draft not loaded');
  const {pending,ready}=verified(files,draftDigest,directoryPath(previous.installed));
  check(previous.readyDigest===hash(ready.bytes),'Bootstrap receipt changed');
  // link is the exclusive atomic commit: unlike rename it cannot clobber an
  // existing backup. Even a crash before cleanup leaves a replay blocker.
  const backup=files.consumed(draftDigest);
  fs.linkSync(files.pending,backup);
  loaded.delete(files.root);
  // A post-commit cleanup failure must not roll the restored UI back while
  // leaving the draft consumed. Any leftovers still block another attempt.
  try{
    if(!same(pending.before,stat(backup))||!same(pending.before,stat(files.pending))||!same(ready.before,stat(files.ready)))
      return {cleanupRequired:true};
    fs.unlinkSync(files.ready);fs.unlinkSync(files.pending);
  }catch{return {cleanupRequired:true};}
}
module.exports={exportDraft,loadDraft,finishDraft,project};
