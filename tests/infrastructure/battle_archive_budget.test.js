'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),{randomUUID}=require('node:crypto');
const {BattleArchive}=require('../../src/infrastructure/persistence/battle_archive');
const {cacheFiles,cacheFilesSync,reserveCacheSpace,reserveCacheSpaceSync}=require('../../src/infrastructure/cache/disk_cache_budget');
const key='1'.repeat(64);
function setup(t,options){
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'fleet-battle-budget-')),root=path.join(dir,'recommendation-cache');
  const archive=new BattleArchive(dir,options),folder=path.join(root,'battles');
  t.after(async()=>{await archive.dispose();fs.rmSync(dir,{recursive:true,force:true});});
  return {dir,root,archive,folder};
}

test('battle storage has an independent kind, shares sync and async limits and survives age/count/byte eviction',async t=>{
  const {dir,root,archive}=setup(t);
  await archive.append(key,{id:'1'});await archive.append('2'.repeat(64),{id:'2'});
  const files=cacheFilesSync(root,'battles');assert.equal(files.length,2);assert.deepEqual(await cacheFiles(root,'battles'),files);
  for(const file of files){assert(file.primary);assert.equal(file.kind,'battles');fs.utimesSync(file.file,new Date(0),new Date(0));}
  const bytes=files.reduce((sum,file)=>sum+file.size,0),quest=path.join(dir,'quest-progress.json');
  fs.writeFileSync(quest,'{}');assert.deepEqual((await cacheFiles(root,'gameData')).map(f=>f.file),[quest]);
  assert.deepEqual(await cacheFiles(root,'results'),[]);
  const cache=path.join(root,key+'.bin');
  for(const reserve of [reserveCacheSpace,reserveCacheSpaceSync]){
    fs.writeFileSync(cache,'cached');const result=await reserve(root,{limitBytes:bytes+2});
    assert.deepEqual(result,{removed:1,failed:0,fits:true,bytes:bytes+2});assert(!fs.existsSync(cache));
    assert.deepEqual(await reserve(root,{limitBytes:0,maxEntries:0}),{removed:0,failed:0,fits:false,bytes:bytes+2});
    for(const file of files)assert(fs.existsSync(file.file));assert(fs.existsSync(quest));
  }
});

test('reservation counts replacement only once, evicts recomputable results, never removes histories or unrelated names',async t=>{
  let limit=1e6;
  const {root,archive,folder}=setup(t,{getCacheLimit:()=>limit});await archive.append(key,{id:'1'});
  const [file]=await cacheFiles(root,'battles');limit=file.size+32;
  const other=path.join(root,key+'.bin');fs.writeFileSync(other,Buffer.alloc(limit));
  await archive.append(key,{id:'2'});assert(!fs.existsSync(other));assert((await archive.inspect()).bytes<=limit);
  const unrelated=['notes.json.gz',key+'-0.json.gz.bak',key+'-01.json.gz',key+'-1.json.gz.bad.tmp',key+'.bin'];
  for(const name of unrelated)fs.writeFileSync(path.join(folder,name),'keep');
  const temp=file.file+'.'+randomUUID()+'.tmp';fs.writeFileSync(temp,'staged');
  assert.equal((await archive.inspect()).files,2);await reserveCacheSpace(root,{limitBytes:0});assert(fs.existsSync(temp));
  assert.deepEqual(await archive.clear(),{removed:2,failed:0});assert.deepEqual(fs.readdirSync(folder).sort(),unrelated.sort());
});

test('directory junctions are rejected by the budget, archive reads, writes, and clear without touching the target',async t=>{
  const {dir,root,folder,archive}=setup(t),outside=path.join(dir,'outside');
  fs.mkdirSync(outside);fs.mkdirSync(root);fs.symlinkSync(outside,folder,'junction');
  const sentinel=path.join(outside,key+'-0.json.gz');fs.writeFileSync(sentinel,'untouched');
  await assert.rejects(cacheFiles(root,'battles'));assert.throws(()=>cacheFilesSync(root,'battles'));
  await assert.rejects(archive.list(key));await assert.rejects(archive.append(key,{id:'1'}));await assert.rejects(archive.clear());
  const status=await archive.inspect();assert.equal(status.files,null);assert(status.error&&!status.error.includes(dir));
  assert.deepEqual(fs.readdirSync(outside),[path.basename(sentinel)]);assert.equal(fs.readFileSync(sentinel,'utf8'),'untouched');
});

test('a link with an owned segment name is not followed, overwritten or removed',async t=>{
  const {dir,root,folder,archive}=setup(t);await archive.append(key,{id:'first'});
  const outside=path.join(dir,'outside');fs.mkdirSync(outside);
  const name=path.join(folder,key+'-1.json.gz');fs.symlinkSync(outside,name,'junction');
  await assert.rejects(cacheFiles(root,'battles'));assert.throws(()=>cacheFilesSync(root,'battles'));
  await assert.rejects(archive.list(key));await assert.rejects(archive.append(key,{id:'2'}));await assert.rejects(archive.clear());
  assert(fs.lstatSync(name).isSymbolicLink());assert.deepEqual(fs.readdirSync(outside),[]);
  fs.unlinkSync(name);assert.deepEqual(await archive.get(key,'first'),{id:'first'});
});
