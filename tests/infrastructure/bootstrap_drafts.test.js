'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),crypto=require('node:crypto');
const {exportDraft,loadDraft,finishDraft}=require('../../tools/dev/bootstrap-drafts');
const {entry}=require('../../src/application/draft_fleet');
const {observedDraft}=require('../../src/ui/workbench/airbase_editor');
const sha=data=>crypto.createHash('sha256').update(data).digest('hex');
const slots=(ship,i=0)=>Array.from({length:6},(_,at)=>i===at?ship:null);
const page=(draft,kind)=>draft.workbenches.find(row=>row.kind===kind).values;
const otherRoute='guide:6-5-06';
function fixture(t){
  const root=fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()),'poi-drafts-'));
  t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
  const directory=path.join(root,'state','bootstrap'),installed=path.join(root,'old');fs.mkdirSync(installed);
  const store=require('../helpers/workbench_fixture')();
  store.info.basic.api_member_id='private-account-701';store.info.api_token='private-token';
  for(const id of [101,102,103,104,105,106])store.info.equips[id]={api_id:id,api_slotitem_id:501};
  store.info.ships[1].api_slot_ex=-1;store.info.ships[1].api_slot=[101,-1,-1,-1,-1];
  store.info.airbase=[{api_area_id:6,api_rid:1,api_action_kind:1,api_distance:{api_base:4,api_bonus:1},
    api_plane_info:[1,2,3,4].map(n=>({api_squadron_id:n,api_slotid:n===1?105:0,api_count:n===1?18:0,api_max_count:18,api_state:n===1?1:0}))}];
  const bases=observedDraft(store,'6-5');
  Object.assign(bases[0],{modeLocked:true,modePlanned:true,targets:['J','M'],targetsLocked:true});
  Object.assign(bases[0].slots[1],{itemId:106,count:18,locked:true,planned:true,state:1});
  const landBaseEntry={bases,warnings:['stale-warning']};
  const ship={...entry(store,1),ex:102,keep:{0:true,1:true,ex:true},pin:true,imported:true,preselected:true,preselectionComplete:true};
  const second={...entry(store,2),slots:[103,-1],pin:true,keep:{0:true},preselected:true,preselectionComplete:false};
  const secondary={fleet:1,slots:slots(second,4),excluded:[7],prepared:false,draftContext:'stale-settings',pathIndex:1,nodeId:'J',
    routeRulesOpen:true,error:{kind:'recommendationError',base:'stale-error',details:[]},notice:'stale-notice',usable:true,revision:9,combat:{status:'stale-combat'},
    landBaseEntry:structuredClone(landBaseEntry),choices:[{status:'notFound',message:'stale-failure'}]};
  secondary.landBaseEntry.bases[0].targets=['M','M'];
  const normal={slots:slots(ship,2),fleet:1,area:'6-5',purpose:'clear',target:'boss',phase:'',missionId:1,goal:'great',incomeUnit:'trip',
    style:'lower',choices:[{row:{scheme:{ships:[ship]},profile:{message:'stale-profile'}}}],excluded:[3],shipType:'type:3',shipLock:'locked',
    draftContext:'stale-settings',pathIndex:0,nodeId:'M',mapRoute:'guide:6-5-04',autoRouteKey:'guide:6-5-04',routeDrafts:{[otherRoute]:secondary},
    landBaseDrafts:{'6-5':landBaseEntry},includeLandBase:true,routeRulesOpen:true,combatDeferredPhase:'gauge1',routePhaseAnchor:'',
    attributeDetails:{1:true},selectedQuests:['B175','2611B3'],completedQuests:[{code:'B175',id:12,title:'stale-task'}],expeditionCompleted:false};
  const expedition={fleet:3,slots:slots({...entry(store,1),pin:true,automaticFlagship:true}),missionId:33,goal:'shelling',incomeUnit:'hour',
    selectedQuests:['D1'],completedQuests:[],expeditionCompleted:true};
  const practice={fleet:4,slots:slots({...entry(store,4),slots:[104,-1],keep:{0:true}},1),trainingShipIds:[4,5],selectedQuests:['P-unknown-123'],
    opponentId:946372511,openOpponents:{946372511:true},questsOpen:true,practiceGoal:'balanced',practiceFormation:'lineAhead'};
  const draft={mode:'常规海域',workbenches:[{kind:'manual',values:{sourceFleet:2,shipDetails:{1:true,2:false}}},
    {kind:'normal',values:normal},{kind:'expedition',values:expedition},{kind:'practice',values:practice}]};
  return {root,directory,installed,store,draft,snapshotDigest:sha('snapshot'),pending:path.join(directory,'pending.json'),ready:path.join(directory,'ready.json')};
}
function receipt(f){return {version:1,draftDigest:f.draftDigest,snapshotDigest:f.snapshotDigest,installed:f.installed};}
function publish(f){Object.assign(f,exportDraft(f));fs.writeFileSync(f.ready,JSON.stringify(receipt(f)),{flag:'wx'});}
function change(f,update){
  const data=JSON.parse(fs.readFileSync(f.pending));update(data);
  const bytes=JSON.stringify(data);fs.writeFileSync(f.pending,bytes);f.draftDigest=sha(bytes);
  fs.writeFileSync(f.ready,JSON.stringify(receipt(f)));
}

test('exports only the four independent editable drafts, preserving holes, locks, quests and nested base plans',t=>{
  const f=fixture(t),original=structuredClone(f.draft),start=Date.now();
  const result=exportDraft({...f,installed:f.installed+path.sep+'.'});Object.assign(f,result);
  assert.deepEqual(fs.readdirSync(f.directory),['pending.json']);
  const bytes=fs.readFileSync(f.pending),data=JSON.parse(bytes);
  assert.deepEqual(result,{draftDigest:sha(bytes)});
  assert.deepEqual(Object.keys(data).sort(),['accountHash','capturedAt','draft','installed','snapshotDigest','version']);
  assert.equal(data.accountHash,sha('private-account-701'));assert.equal(data.version,1);
  assert.equal(data.installed,fs.realpathSync(f.installed));assert.equal(data.snapshotDigest,f.snapshotDigest);
  assert(data.capturedAt>=start&&data.capturedAt<=Date.now());
  assert.doesNotMatch(bytes.toString(),/private-|stale-|946372511|api_|observation|profile|scheme|recommendation/);
  assert.deepEqual(f.draft,original);assert.throws(()=>loadDraft(f));
  fs.writeFileSync(f.ready,JSON.stringify(receipt(f)));
  const restored=loadDraft(f),normal=page(restored,'normal'),secondary=normal.routeDrafts[otherRoute];
  assert.deepEqual(restored,data.draft);assert.equal(restored.mode,original.mode);
  assert.deepEqual(page(restored,'manual'),page(original,'manual'));
  for(const name of ['slots','fleet','excluded','selectedQuests','mapRoute','autoRouteKey','includeLandBase','attributeDetails'])
    assert.deepEqual(normal[name],page(original,'normal')[name]);
  assert.deepEqual(secondary.slots,page(original,'normal').routeDrafts[otherRoute].slots);
  assert.equal(secondary.prepared,false);assert.equal(secondary.routeRulesOpen,true);
  assert.equal(secondary.combat,null);assert.equal(secondary.usable,false);assert.equal(secondary.revision,undefined);
  assert.equal(normal.draftContext,null);assert.deepEqual(normal.completedQuests,[]);assert.deepEqual(normal.choices,[]);
  assert.equal(normal.combatDeferredPhase,'');assert.deepEqual(secondary.choices,[]);
  const base=normal.landBaseDrafts['6-5'].bases[0];
  assert.deepEqual(base.targets,['J','M']);assert(base.targetsLocked&&base.modeLocked&&base.modePlanned);
  assert.deepEqual(base.slots,page(original,'normal').landBaseDrafts['6-5'].bases[0].slots);
  assert.deepEqual(secondary.landBaseEntry.bases[0].targets,['M','M']);
  const expedition=page(restored,'expedition'),practice=page(restored,'practice');
  assert.deepEqual(expedition,{...page(original,'expedition'),expeditionCompleted:false});
  assert.deepEqual(practice,{...page(original,'practice'),opponentId:null,openOpponents:{},practiceFormation:'auto'});
  normal.slots[2].slots[0]=-1;assert.equal(expedition.slots[0].slots[0],101);
  assert.deepEqual(loadDraft(f),data.draft);assert.deepEqual(fs.readFileSync(f.pending),bytes);
});

test('refuses overwrite, premature consumption and replay; successful finish keeps an exact backup',t=>{
  const f=fixture(t);publish(f);
  const old=fs.readFileSync(f.pending),ready=fs.readFileSync(f.ready);
  assert.throws(()=>exportDraft(f));assert.throws(()=>finishDraft(f));
  assert.deepEqual(fs.readFileSync(f.pending),old);assert.deepEqual(fs.readFileSync(f.ready),ready);
  loadDraft(f);assert.throws(()=>finishDraft({...f,draftDigest:sha('wrong')}));
  finishDraft(f);assert(!fs.existsSync(f.pending));assert(!fs.existsSync(f.ready));
  const backup=path.join(f.directory,`consumed-${f.draftDigest}.json`);
  assert.deepEqual(fs.readFileSync(backup),old);assert.throws(()=>finishDraft(f));assert.throws(()=>exportDraft(f));
  fs.writeFileSync(f.pending,old);fs.writeFileSync(f.ready,ready);
  assert.throws(()=>loadDraft(f),/consumed/);assert.deepEqual(fs.readFileSync(backup),old);
});

test('a cleanup failure after atomic consumption leaves a backup and blocks replay',t=>{
  const f=fixture(t);publish(f);loadDraft(f);
  const unlink=fs.unlinkSync;
  try{
    fs.unlinkSync=file=>{if(file===f.ready)throw Error('locked');unlink(file);};
    assert.deepEqual(finishDraft(f),{cleanupRequired:true});
  }finally{fs.unlinkSync=unlink;}
  const backup=path.join(f.directory,`consumed-${f.draftDigest}.json`);
  assert.equal(sha(fs.readFileSync(backup)),f.draftDigest);assert.throws(()=>loadDraft(f),/consumed/);
});

test('binding covers exact bytes, both digests, account, installation and receipt schema',t=>{
  const f=fixture(t);publish(f);
  const bytes=fs.readFileSync(f.pending),other=path.join(f.root,'other');fs.mkdirSync(other);
  for(const patch of [{draftDigest:sha('other')},{draftDigest:null},{installed:other},{installed:'relative'},{installed:path.join(f.root,'absent')},
    {store:{info:{basic:{api_member_id:'another'}}}},{store:{info:{basic:{}}}}])assert.throws(()=>loadDraft({...f,...patch}));
  fs.appendFileSync(f.pending,' ');assert.throws(()=>loadDraft(f),/digest/);fs.writeFileSync(f.pending,bytes);
  for(const patch of [{version:2},{installed:other},{installed:'relative'},{snapshotDigest:sha('other')},{draftDigest:sha('other')},
    {snapshotDigest:undefined},{api_token:'secret'}]){
    fs.writeFileSync(f.ready,JSON.stringify({...receipt(f),...patch}));assert.throws(()=>loadDraft(f));
  }
  fs.writeFileSync(f.ready,'{broken-SECRET');assert.throws(()=>loadDraft(f),error=>!error.message.includes('SECRET'));
  fs.writeFileSync(f.ready,JSON.stringify(receipt(f)));loadDraft(f);
  fs.appendFileSync(f.ready,' ');assert.throws(()=>finishDraft(f));
  assert.deepEqual(fs.readFileSync(f.pending),bytes);
});

test('revalidates every referenced instance against live inventory, independently per route and page',t=>{
  const f=fixture(t);publish(f);
  for(const edit of [s=>delete s.info.ships[2],s=>delete s.info.ships[3],s=>delete s.info.ships[5],s=>delete s.info.ships[7],
    s=>delete s.info.equips[102],s=>delete s.info.equips[103],s=>delete s.info.equips[104],s=>delete s.info.equips[106],
    s=>s.info.equips[105].api_id=200,s=>s.info.ships[1].api_id=100,s=>s.info.ships[1].api_slot_ex=0,
    s=>s.const.$ships[1].api_slot_num=1,s=>s.info.airbase=[],s=>s.info.airbase[0].api_plane_info[0].api_count--]){
    const store=structuredClone(f.store);edit(store);assert.throws(()=>loadDraft({...f,store}),String(edit));
    assert.throws(()=>finishDraft(f));
  }
  assert.deepEqual(loadDraft(f).workbenches.map(row=>row.kind),['manual','normal','expedition','practice']);
});

test('refuses malformed and sensitive content at any depth before creating pending.json',t=>{
  const f=fixture(t);
  for(const patch of [{snapshotDigest:'xyz'},{installed:'relative'},{store:{info:{basic:{api_member_id:''}}}},{store:null}])
    assert.throws(()=>exportDraft({...f,...patch}));
  for(const edit of [d=>d.text='old-editor',d=>d.mode={},d=>d.workbenches.pop(),d=>d.workbenches[2].kind='normal',
    d=>page(d,'manual').sourceFleet=0,d=>page(d,'normal').slots.pop(),d=>delete page(d,'normal').slots[0],
    d=>page(d,'normal').slots[0]=page(d,'normal').slots[2],d=>page(d,'normal').slots[2].ex=101,
    d=>page(d,'normal').slots[2].keep[2]=true,d=>page(d,'normal').slots[2].keep.ex=false,
    d=>page(d,'normal').slots[2].pin=1,d=>page(d,'normal').slots[2].slots[0]='101',d=>page(d,'normal').slots[2].slots[1]=106,
    d=>page(d,'normal').routeDrafts[otherRoute].slots[4].slots[1]=103,
    d=>page(d,'normal').routeDrafts[otherRoute].landBaseEntry.bases[0].slots[2].slotId=2,
    d=>page(d,'normal').routeDrafts[otherRoute].combat.observation={raw:'secret'},d=>page(d,'normal').choices[0].row.api_token='secret',
    d=>page(d,'normal').routeDrafts[otherRoute].landBaseEntry.bases[0].slots[2].account='secret',
    d=>page(d,'normal').draftContext='{"api_member_id":"secret"}',d=>page(d,'practice').selectedQuests=[{api_data:'secret'}],
    d=>page(d,'practice').openOpponents.response={secret:true},d=>page(d,'practice').trainingShipIds=[4,4],
    d=>page(d,'normal').routeDrafts=JSON.parse('{"__proto__":{}}'),d=>page(d,'expedition').fleet=1,
    d=>page(d,'normal').slots[2].toJSON=()=>({api_token:'secret'}),d=>Object.defineProperty(d,'mode',{get:()=>assert.fail('getter invoked')})]){
    const draft=structuredClone(f.draft);edit(draft);
    assert.throws(()=>exportDraft({...f,draft}),error=>!error.message.includes('secret')&&!error.message.includes('getter invoked'),String(edit));
    assert(!fs.existsSync(f.pending));
  }
});

test('even a matching receipt cannot authorize stale, malformed or unprojected disk data',t=>{
  const f=fixture(t);publish(f);const original=fs.readFileSync(f.pending);
  for(const edit of [d=>d.version=2,d=>d.capturedAt=Date.now()-86400001,d=>d.capturedAt=Date.now()+60000,
    d=>d.capturedAt='1',d=>d.accountHash=sha('other'),d=>d.api_data={},d=>d.installed='relative',d=>d.snapshotDigest='bad',
    d=>page(d.draft,'normal').routeDrafts[otherRoute].combat={status:'complete'},d=>page(d.draft,'normal').choices=[{row:{}}],
    d=>page(d.draft,'normal').landBaseDrafts['6-5'].bases[0].slots[1].itemId=999,d=>page(d.draft,'practice').opponentId=12345,
    d=>page(d.draft,'expedition').slots[0].keep.bad=true,d=>page(d.draft,'normal').routeDrafts[otherRoute].slots[4].id=999]){
    fs.writeFileSync(f.pending,original);change(f,edit);assert.throws(()=>loadDraft(f),String(edit));assert.throws(()=>finishDraft(f));
  }
  fs.writeFileSync(f.pending,Buffer.alloc(1024*1024+1));assert.throws(()=>loadDraft(f));
});

test('pre-existing pending/ready, symlinked ancestors and aliased files fail closed',t=>{
  const f=fixture(t);fs.mkdirSync(f.directory,{recursive:true});
  for(const file of [f.pending,f.ready]){
    fs.writeFileSync(file,'sentinel');assert.throws(()=>exportDraft(f));assert.equal(fs.readFileSync(file,'utf8'),'sentinel');fs.unlinkSync(file);
  }
  const target=path.join(f.root,'real'),alias=path.join(f.root,'link');fs.mkdirSync(target);
  fs.symlinkSync(target,alias,process.platform==='win32'?'junction':'dir');
  assert.throws(()=>exportDraft({...f,directory:path.join(alias,'nested')}));assert.deepEqual(fs.readdirSync(target),[]);
  assert.throws(()=>exportDraft({...f,installed:alias}));
  fs.symlinkSync(target,f.pending,process.platform==='win32'?'junction':'dir');assert.throws(()=>exportDraft(f));fs.unlinkSync(f.pending);
  publish(f);
  for(const file of [f.pending,f.ready]){
    const another=file+'.alias';fs.linkSync(file,another);assert.throws(()=>loadDraft(f));fs.unlinkSync(another);
    fs.renameSync(file,another);fs.symlinkSync(target,file,process.platform==='win32'?'junction':'dir');
    assert.throws(()=>loadDraft(f));fs.unlinkSync(file);fs.renameSync(another,file);
  }
  loadDraft(f);const backup=path.join(f.directory,`consumed-${f.draftDigest}.json`);
  fs.writeFileSync(backup,'sentinel');assert.throws(()=>finishDraft(f));assert.equal(fs.readFileSync(backup,'utf8'),'sentinel');
  assert(fs.existsSync(f.ready)&&fs.existsSync(f.pending));
});

test('failed write does not strand a partial export; changed pending cannot be marked consumed',t=>{
  const f=fixture(t),write=fs.writeFileSync;
  try{
    fs.writeFileSync=(fd,data,...args)=>{
      if(typeof fd!=='number')return write(fd,data,...args);
      write(fd,data.subarray(0,5));throw Error('simulated partial write');
    };
    assert.throws(()=>exportDraft(f),/partial write/);
  }finally{fs.writeFileSync=write;}
  assert(!fs.existsSync(f.pending));publish(f);loadDraft(f);
  fs.appendFileSync(f.pending,'!');assert.throws(()=>finishDraft(f));
  assert.deepEqual(fs.readdirSync(f.directory).sort(),['pending.json','ready.json']);
});
