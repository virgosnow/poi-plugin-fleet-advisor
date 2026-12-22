'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),zlib=require('node:zlib');
const {BattleArchive}=require('../../src/infrastructure/persistence/battle_archive');
const {UpdateGate}=require('../../src/infrastructure/update_gate');
const {cacheFiles}=require('../../src/infrastructure/cache/disk_cache_budget');
const A='a'.repeat(64),B='b'.repeat(64);
function fixture(t,options){
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'fleet-battle-test-')),root=path.join(dir,'recommendation-cache');
  const archive=new BattleArchive(dir,options);
  t.after(async()=>{await archive.dispose();fs.rmSync(dir,{force:true,recursive:true});});
  return {dir,root,archive,files:()=>cacheFiles(root,'battles')};
}
function battle(id){return {id,at:10,endAt:30,source:'live',mode:'sortie',area:'5-5',fleet:1,partial:false,reason:'return',match:'applied',
  ships:[{id:12}],nodes:[{cell:2,node:'B',boss:true,at:11,fingerprint:'test-'+id,rank:'A',combined:false,enemyIds:[9],
    hpAfter:[32],maxHp:[45],enemyHpAfter:[0],attacks:[{damage:50}],phases:['day'],aircraft:[{}]}],
  forecast:{model:'test',at:1,paths:['B'],questCodes:['x'],aOrBetter:0.7,eligible:true,heavy:[{}]}};}

test('constructor and empty reads do not create data; queued rows and returned views are independent snapshots',async t=>{
  const {dir,archive,files}=fixture(t);
  assert.deepEqual(await archive.inspect(),{files:0,bytes:0});assert.deepEqual(await archive.list(A),[]);
  assert.equal(await archive.get(A,'absent'),null);assert.deepEqual(fs.readdirSync(dir),[]);
  const input=battle('1'),saving=archive.append(A,input);input.nodes[0].rank='D';
  assert.deepEqual(await saving,{added:1,duplicates:0});
  const [file]=await files();assert.equal(file.primary,true);
  assert.deepEqual(JSON.parse(zlib.gunzipSync(fs.readFileSync(file.file))).rows,[battle('1')]);
  const expected=battle('1');delete expected.ships;delete expected.forecast.heavy;
  for(const key of ['attacks','phases','aircraft'])delete expected.nodes[0][key];
  const list=await archive.list(A);assert.deepEqual(list,[expected]);list[0].nodes[0].hpAfter.length=0;
  const got=await archive.get(A,'1');assert.deepEqual(got,battle('1'));got.nodes[0].attacks.length=0;
  assert.deepEqual(await archive.list(A),[expected]);assert.deepEqual(await archive.get(A,'1'),battle('1'));
  assert.deepEqual(await archive.inspect(),{files:1,bytes:file.size});
});

test('summary retains validation inputs from full reports both live and after reopening',async t=>{
  const {archive,dir}=fixture(t),row=battle('validation');
  const {describe,historyPage}=require('../../src/domain/combat/battle_validation');
  const {FINAL}=require('../../src/domain/combat/forecast_samples');
  Object.assign(row.nodes[0],{eventId:5,flagshipSunk:true,airBaseWaves:2,hpSource:'poi_simulation',enemyHpSource:'poi_simulation',
    formation:[1,2,3],airState:2,smoke:null,mvp:1,support:null,nightSupport:null});
  Object.assign(row.forecast,{area:'5-5',fleet:1,phase:'gauge1',target:'boss',applicable:'boss',targetNodes:['B'],
    nodes:[{id:'B',formation:'lineAhead',arrival:0.9}],paths:[['B']],landBases:[{areaId:5,rid:1,targets:['B','B']}],support:false,provenance:'recommendation',
    routeKey:'test',routeProbability:0.95,samples:FINAL,arrival:0.9,sVictory:0.5,bossS:0.5,flagship:0.6});
  await archive.upsert(A,row);const reopened=new BattleArchive(dir);t.after(()=>reopened.dispose());
  for(const reader of [archive,reopened]){
    const report=await reader.get(A,row.id),[summary]=await reader.list(A);
    assert.equal(describe(report).outcome.eligible,true);assert.equal(describe(report).outcome.flagship,true);
    assert.deepEqual(describe(summary).outcome,describe(report).outcome);
    assert.deepEqual(historyPage([summary]).calibration,historyPage([report]).calibration);
    delete report.ships;delete report.forecast.heavy;
    for(const field of ['attacks','phases','aircraft'])delete report.nodes[0][field];
    assert.deepEqual(summary,report);
  }
});

test('segmented archive retains every ID, reopens, caches summaries and reads only the requested segment',async t=>{
  const {dir,archive,files}=fixture(t),rows=Array.from({length:5500},(_,i)=>battle(String(i)));
  assert.deepEqual(await archive.appendMany(A,rows),{added:rows.length,duplicates:0});
  const count=(await files()).length;assert(count>1&&count<10);
  await archive.dispose();const second=new BattleArchive(dir);t.after(()=>second.dispose());
  assert.equal((await second.list(A)).length,rows.length);
  const open=fs.promises.open.bind(fs.promises);let reads=0;
  t.mock.method(fs.promises,'open',async(file,...args)=>{if(file.endsWith('.gz'))reads++;return open(file,...args);});
  assert.deepEqual((await second.list(A)).map(r=>r.id),rows.map(r=>r.id));assert.equal(reads,0);
  assert.deepEqual(await second.get(A,'4000'),rows[4000]);assert.equal(reads,1);
  const updated={...rows[0],partial:true};assert.equal((await second.upsert(A,updated)).updated,1);
  assert.equal((await second.append(A,battle('last'))).added,1);
  assert.deepEqual(await second.get(A,'0'),updated);assert.deepEqual(await second.get(A,'5499'),rows.at(-1));
  assert.deepEqual(await second.get(A,'last'),battle('last'));assert.equal((await second.list(A)).length,5501);
});

test('dedupes by ID and any fingerprint across batches, within a batch and after reload, isolated by account',async t=>{
  const {archive,dir}=fixture(t),first=battle('first'),other=battle('other');
  const collision={...battle('collision'),nodes:[...battle('tmp').nodes,...other.nodes]};
  assert.deepEqual(await archive.appendMany(A,[first,{...first,partial:true},other,collision]),{added:2,duplicates:2});
  assert.deepEqual(await archive.get(A,first.id),first);
  assert.deepEqual(await archive.append(B,collision),{added:1,duplicates:0});
  assert.deepEqual(await archive.get(B,first.id),null);assert.equal((await archive.list(A)).length,2);
  const second=new BattleArchive(dir);t.after(()=>second.dispose());
  assert.deepEqual(await second.append(A,collision),{added:0,duplicates:1});
  assert.deepEqual(await second.upsert(A,collision),{added:0,updated:0,duplicates:1});
  const more={...first,nodes:first.nodes.concat(battle('second-node').nodes)};
  assert.deepEqual(await second.upsert(A,more),{added:0,updated:1,duplicates:0});
  assert.deepEqual(await second.get(A,first.id),more);
  assert.equal((await second.append(A,battle('second-node'))).duplicates,1);
  assert.equal((await second.upsert(A,more)).duplicates,1);
  assert.deepEqual(await second.upsert(A,battle('new')),{added:1,duplicates:0,updated:0});
});

test('admission covers blocked work, clear serializes across all accounts, dispose drains callbacks and rejects late work',async t=>{
  const gate=new UpdateGate();let notify,unlock;
  const listener=new Promise(resolve=>{notify=resolve;}),wait=new Promise(resolve=>{unlock=resolve;});
  const {archive}=fixture(t,{updateGate:gate,onChange:async()=>{notify();await wait;}});
  const one=archive.append(A,battle('one')),two=archive.append(B,battle('two')),clear=archive.clear(),last=archive.append(B,battle('last'));
  assert.equal(gate.active,4);assert.throws(()=>gate.acquire(),{code:'BUSY'});
  await listener;await one;await two;assert.deepEqual(await clear,{removed:2,failed:0});await last;
  assert.deepEqual(await archive.list(A),[]);assert.deepEqual((await archive.list(B)).map(r=>r.id),['last']);
  let disposed=false;const closing=archive.dispose().then(()=>{disposed=true;});await new Promise(r=>setImmediate(r));
  assert(!disposed);assert.throws(()=>gate.acquire(),{code:'BUSY'});unlock();await closing;assert.equal(gate.active,0);
  await assert.rejects(archive.append(A,battle('late')),{code:'BUSY'});await assert.rejects(archive.clear(),{code:'BUSY'});
});

test('change notifications can read back, never recurse on reads and cannot break the queue; maintenance rejects immediately',async t=>{
  const gate=new UpdateGate(),events=[];
  const {archive}=fixture(t,{updateGate:gate,onChange:async()=>{events.push((await archive.list(A)).length);await archive.inspect();throw Error('listener');}});
  const release=gate.acquire();await assert.rejects(archive.append(A,battle('x')),{code:'BUSY'});release();
  await archive.append(A,battle('x'));await gate.onIdle();await archive.append(A,battle('x'));await gate.onIdle();
  assert.deepEqual(events,[1]);await archive.clear();await gate.onIdle();assert.deepEqual(events,[1,0]);
});

test('quota and disk errors are safe and recoverable, preserving the previous segment, without session failure',async t=>{
  let limit=1e6,failed=false;
  const {archive,files}=fixture(t,{getCacheLimit:()=>limit,updateGate:{enter:()=>()=>{},failed:()=>{failed=true;}}});
  await archive.append(A,battle('old'));const [file]=await files(),original=fs.readFileSync(file.file);
  limit=0;await assert.rejects(archive.append(A,battle('next')),/空间不足/);
  assert.match(archive.error,/空间不足/);assert.equal(archive.errorCode,'LIMIT');assert.equal((await archive.inspect()).writeError,archive.error);
  assert.deepEqual(fs.readFileSync(file.file),original);limit=1e6;
  const rename=t.mock.method(fs.promises,'rename',async()=>{throw Object.assign(Error('SECRET '+file.file),{code:'ENOSPC'});});
  await assert.rejects(archive.append(A,battle('next')),{code:'ENOSPC'});rename.mock.restore();
  assert.equal(archive.errorCode,'ENOSPC');assert(!archive.error.includes('SECRET'));assert(!archive.error.includes(A));assert.equal((await files()).length,1);
  assert.deepEqual(fs.readFileSync(file.file),original);assert.equal(await archive.get(A,'next'),null);
  await archive.append(A,battle('next'));assert.equal(archive.error,null);assert.equal(archive.errorCode,null);assert(!failed);
});

test('multi-segment staging drains before releasing the gate and preserves all prior data on a late disk failure',async t=>{
  const gate=new UpdateGate(),{archive,files}=fixture(t,{updateGate:gate});await archive.append(A,battle('first'));
  const [file]=await files(),before=fs.readFileSync(file.file),open=fs.promises.open.bind(fs.promises);
  let staged=0;
  const fail=t.mock.method(fs.promises,'open',async(name,...args)=>{
    if(name.endsWith('.tmp')&&++staged===2)throw Object.assign(Error('disk full'),{code:'ENOSPC'});
    return open(name,...args);
  });
  const rows=Array.from({length:3000},(_,i)=>({id:String(i)}));
  await assert.rejects(archive.appendMany(A,rows),{code:'ENOSPC'});fail.mock.restore();
  assert.equal(staged,2);assert.equal(gate.active,0);assert.equal((await files()).length,1);
  assert.deepEqual(fs.readFileSync(file.file),before);assert.deepEqual((await archive.list(A)).map(r=>r.id),['first']);
  assert.deepEqual(await archive.appendMany(A,rows),{added:3000,duplicates:0});
  assert.equal((await archive.list(A)).length,3001);
});

test('invalid keys, gzip damage, mismatched account, excessive expansion and duplicate IDs fail closed',async t=>{
  const {archive,files}=fixture(t);
  for(const key of ['../x',A.toUpperCase(),A+'\n','',null])await assert.rejects(archive.append(key,battle('one')),{code:'INVALID'});
  await assert.rejects(archive.append(A,{id:''}),{code:'INVALID'});assert.equal((await files()).length,0);
  await archive.append(A,battle('one'));const [file]=await files(),raw=JSON.parse(zlib.gunzipSync(fs.readFileSync(file.file)));
  for(const data of [Buffer.from('SECRET'),zlib.gzipSync(JSON.stringify({...raw,key:B})),zlib.gzipSync(JSON.stringify({...raw,rows:raw.rows.concat(raw.rows)})),
    zlib.gzipSync(JSON.stringify({...raw,rows:[{id:'bomb',payload:'x'.repeat(9*1024**2)}]}))]){
    fs.writeFileSync(file.file,data);await assert.rejects(archive.list(A),{code:'CORRUPT'});
    await assert.rejects(archive.append(A,battle('two')),{code:'CORRUPT'});assert(!archive.error.includes('SECRET'));
    assert.deepEqual(fs.readFileSync(file.file),data);
  }
  assert.deepEqual(await archive.clear(),{removed:1,failed:0});assert.equal(archive.error,null);
});
