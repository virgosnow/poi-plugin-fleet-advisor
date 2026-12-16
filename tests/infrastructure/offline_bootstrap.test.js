'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),crypto=require('node:crypto');
const {parseArgs,run,windowsPoiExited}=require('../../tools/dev/offline-bootstrap.cjs');
const files=require('../../tools/dev/live-update-files');
const ID='poi-plugin-fleet-advisor',sha=value=>crypto.createHash('sha256').update(value).digest('hex');
const args=(snapshot,draft)=>['apply','--expected-digest',snapshot,'--draft-digest',draft];
const save=(file,object)=>fs.writeFileSync(file,JSON.stringify(object));
const text=file=>fs.readFileSync(file,'utf8');
const old='throw Error("never load the installed plugin");',fresh='throw Error("never execute the replacement");';
function fixture(t){
  const root=fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(),'offline-poi-test-')));
  t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
  const source=path.join(root,'source'),home=path.join(root,'profile'),appData=path.join(home,'AppData','Roaming');
  const installed=path.join(appData,'poi','plugins','node_modules',ID),state=path.join(home,'.'+ID);
  const bootstrap=path.join(state,'bootstrap'),work=path.join(state,'offline-bootstrap-backup');
  const pending=path.join(bootstrap,'pending.json'),ready=path.join(bootstrap,'ready.json');
  const backup=path.join(work,'backup'),stage=path.join(work,'stage'),previous=path.join(work,'previous');
  const pkg={name:ID,main:'index.js',poiPlugin:{id:ID},files:['index.js','src/'],dependencies:{pngjs:'7.0.0'}};
  for(const dir of [source,installed]){
    fs.mkdirSync(path.join(dir,'src'),{recursive:true});save(path.join(dir,'package.json'),pkg);
    fs.writeFileSync(path.join(dir,'index.js'),dir===source?fresh:old);
  }
  fs.mkdirSync(path.join(source,'src','new'));save(path.join(source,'src','new','asset.json'),{ok:true});
  fs.mkdirSync(path.join(installed,'node_modules','empty'),{recursive:true});
  fs.writeFileSync(path.join(installed,'node_modules','legacy.bin'),Buffer.from([0,255,128]));
  fs.mkdirSync(bootstrap,{recursive:true});
  const snapshot=files.prepare(source,installed).digest;
  const value={version:1,accountHash:'a'.repeat(64),installed,snapshotDigest:snapshot,capturedAt:Date.now(),
    draft:{mode:'常规海域',workbenches:['manual','normal','expedition','practice'].map(kind=>({kind,values:{private:'secret draft'}}))}};
  save(pending,value);
  const host={platform:'win32',home,appData,source,checkExited:()=>true};
  const cli=args(snapshot,sha(fs.readFileSync(pending)));
  const execute=()=>run(cli,host);
  const restage=()=>{save(pending,value);cli[4]=sha(fs.readFileSync(pending));};
  return {root,source,installed,bootstrap,work,pending,ready,backup,stage,previous,pkg,snapshot,value,host,cli,execute,restage};
}
function unchanged(f){
  assert.equal(text(path.join(f.installed,'index.js')),old);
  assert(!fs.existsSync(path.join(f.installed,'src','new')));
  assert(!fs.existsSync(f.ready));
}
function rejectBeforeBackup(f,pattern){
  assert.throws(f.execute,pattern);unchanged(f);assert(!fs.existsSync(f.work));
}
function checkBackup(f){
  assert.equal(text(path.join(f.backup,'index.js')),old);
  assert(!fs.existsSync(path.join(f.backup,'src','new')));
  assert.deepEqual(fs.readFileSync(path.join(f.backup,'node_modules','legacy.bin')),Buffer.from([0,255,128]));
  assert(fs.statSync(path.join(f.backup,'node_modules','empty')).isDirectory());
}

test('export, offline directory swap, same-account restore and consumption share one verified receipt',t=>{
  const f=fixture(t),{exportDraft,loadDraft,finishDraft}=require('../../tools/dev/bootstrap-drafts');
  const store=require('../helpers/workbench_fixture')();store.info.basic.api_member_id=101;
  const ship=require('../../src/application/draft_fleet').entry(store,1);ship.pin=true;ship.keep={0:true};
  const draft={mode:'常规海域',workbenches:['manual','normal','expedition','practice'].map((kind,i)=>({kind,
    values:i?{fleet:i,slots:[null,ship,null,null,null,null],selectedQuests:kind==='normal'?['B48']:[]}:{sourceFleet:2}}))};
  assert.equal(sha(fs.readFileSync(f.pending)),f.cli[4]);fs.unlinkSync(f.pending);
  const params={installed:f.installed,store,directory:f.bootstrap};
  const {draftDigest}=exportDraft({...params,snapshotDigest:f.snapshot,draft});
  assert.throws(()=>loadDraft({...params,draftDigest}));
  const result=run(args(f.snapshot,draftDigest),f.host);assert(result.ok);checkBackup(f);
  store.info.basic.api_member_id=102;assert.throws(()=>loadDraft({...params,draftDigest}),/account/);
  store.info.basic.api_member_id=101;assert.deepEqual(loadDraft({...params,draftDigest}),draft);
  finishDraft({directory:f.bootstrap,draftDigest});
  assert.throws(()=>loadDraft({...params,draftDigest}),/consumed/);
});

test('only explicit apply with both SHA-256 approvals is accepted; no path or process overrides',()=>{
  const cli=args('1'.repeat(64),'2'.repeat(64));
  assert.deepEqual(parseArgs(cli),{expectedDigest:cli[2],draftDigest:cli[4]});
  assert.deepEqual(parseArgs(['apply',...cli.slice(3),...cli.slice(1,3)]),parseArgs(cli));
  let attempts=0;
  const host={platform:'win32',checkExited:()=>{attempts++;return true;}};
  for(const input of [[],['apply'],cli.slice(0,3),['apply',...cli.slice(3)],cli.slice(1),['dry-run',...cli.slice(1)],
    args('x'.repeat(64),cli[4]),args(cli[2],'f'.repeat(63)),['apply',...cli.slice(1,3),...cli.slice(1,3)],
    [...cli,'--source-root','elsewhere'],[...cli,'--installed','elsewhere'],[...cli,'--force'],[...cli,'--restart']]){
    assert.throws(()=>run(input,host),/Usage/);
  }
  assert.match(run(['--help'],host),/Usage/);assert.equal(attempts,0);
});

test('Windows probe accepts only the exact positive completion marker from a successful process enumeration',()=>{
  const good={status:0,signal:null,stdout:'POI_EXITED',stderr:''};
  assert.equal(windowsPoiExited((program,argv,options)=>{
    assert.match(program,/^C:\\Windows\\System32\\WindowsPowerShell\\v1\.0\\powershell\.exe$/i);
    assert(argv.includes('-NoProfile')&&argv.includes('-NonInteractive'));assert(options.timeout>0);assert(!options.shell);
    assert.match(argv.at(-1),/GetProcesses/);assert.match(argv.at(-1),/poi/);
    assert.doesNotMatch(argv.at(-1),/Stop-Process|Start-Process|taskkill|\.Kill\(/i);
    return good;
  }),true);
  for(const change of [{status:null},{status:1},{signal:'SIGTERM'},{stdout:''},{stderr:'failed'},{stdout:'POI_EXITED\nwarning'},
    {stdout:'poi.exe'},{error:new Error('probe failed')}])assert.equal(windowsPoiExited(()=>({...good,...change})),false);
});

test('unsupported hosts, running poi, unknown and failed checks refuse without writing',t=>{
  const f=fixture(t);f.host.platform='linux';rejectBeforeBackup(f,/Windows/);f.host.platform='win32';
  for(const result of [false,undefined,null,1,'true',Promise.resolve(true)]){
    f.host.checkExited=()=>result;rejectBeforeBackup(f,/fully exited/);
  }
  f.host.checkExited=()=>{throw Error('sensitive probe output');};rejectBeforeBackup(f,/Offline bootstrap failed/);
  let n=0;f.host.checkExited=()=>++n===1;rejectBeforeBackup(f,/fully exited/);
});

test('only the canonical current-user npm installation with matching plugin identity is eligible',t=>{
  const f=fixture(t),validAppData=f.host.appData;
  f.host.appData=path.join(f.root,'redirected');rejectBeforeBackup(f,/installation path/);
  f.host.appData=validAppData;f.value.installed=path.join(f.root,'other',ID);f.restage();rejectBeforeBackup(f,/identity/);
  f.value.installed=f.installed+path.sep;f.restage();rejectBeforeBackup(f,/identity/);
  f.value.installed=f.installed;f.restage();
  for(const dir of [f.source,f.installed]){
    for(const patch of [{name:'other'},{poiPlugin:{id:'other'}},{main:'alternate.js'}]){
      save(path.join(dir,'package.json'),{...f.pkg,...patch});rejectBeforeBackup(f,/identity/);
    }
    save(path.join(dir,'package.json'),f.pkg);
  }
  save(path.join(f.source,'package.json'),{...f.pkg,dependencies:{pngjs:'8.0.0'}});rejectBeforeBackup(f,/failed/);
});

test('pending.json must be the sole handoff and its exact bytes must match the supplied digest',t=>{
  const f=fixture(t),bytes=fs.readFileSync(f.pending);
  fs.unlinkSync(f.pending);rejectBeforeBackup(f,/handoff/);
  fs.writeFileSync(f.pending,bytes);fs.appendFileSync(f.pending,'\n');rejectBeforeBackup(f,/draft digest/);
  f.restage();
  for(const name of ['ready.json','restoring.json','pending.json.bak','.old-lock']){
    const file=path.join(f.bootstrap,name);fs.writeFileSync(file,'do not replace');
    assert.throws(f.execute,/handoff/);assert.equal(text(file),'do not replace');assert(!fs.existsSync(f.work));fs.unlinkSync(file);
  }
  fs.mkdirSync(f.work);assert.throws(f.execute,/already exists/);assert.deepEqual(fs.readdirSync(f.work),[]);unchanged(f);
});

test('rejects malformed, misbound, partial and duplicate workbenches even if the file digest matches',t=>{
  const f=fixture(t),original=structuredClone(f.value);
  for(const mutate of [v=>v.version=2,v=>v.accountHash='wrong',v=>v.snapshotDigest='b'.repeat(64),v=>v.capturedAt=-1,
    v=>v.capturedAt=Date.now()+60000,v=>v.capturedAt='today',v=>v.draft.mode=null,v=>v.draft.workbenches.pop(),
    v=>v.draft.workbenches[1].kind='manual',v=>v.draft.workbenches[0].kind='other',v=>v.draft.workbenches[1].values=[],
    v=>delete v.draft.workbenches[2].values,v=>v.draft.workbenches.push(v.draft.workbenches[0]),v=>v.draft=null]){
    Object.assign(f.value,structuredClone(original));mutate(f.value);f.restage();rejectBeforeBackup(f,/Invalid pending/);
  }
  const malformed='{secret draft: private-account';fs.writeFileSync(f.pending,malformed);f.cli[4]=sha(malformed);
  assert.throws(f.execute,error=>!/(private-account|secret draft)/.test(error.message));unchanged(f);
});

test('snapshot approval binds source and target bytes; the draft cannot approve changed files',t=>{
  const f=fixture(t);
  f.cli[2]=f.value.snapshotDigest='b'.repeat(64);f.restage();rejectBeforeBackup(f,/snapshot digest/);
  f.cli[2]=f.value.snapshotDigest=f.snapshot;f.restage();
  fs.writeFileSync(path.join(f.source,'index.js'),'module.exports=123;');rejectBeforeBackup(f,/snapshot digest/);
  fs.writeFileSync(path.join(f.source,'index.js'),fresh);fs.writeFileSync(path.join(f.installed,'index.js'),'external edit');
  assert.throws(f.execute,/snapshot digest/);assert.equal(text(path.join(f.installed,'index.js')),'external edit');
  assert(!fs.existsSync(f.work));assert(!fs.existsSync(f.ready));
});

test('rejects traversal, reserved aliases, absolute paths, streams and non-runtime directories before copying',t=>{
  const f=fixture(t);
  for(const bad of ['../outside','src/../index.js','src//new','src\\new','C:/unsafe','CON.txt','name.','index.js:stream',
    '/other','//server/share','Logs/','NODE_MODULES/pkg','src/.GIT/']){
    save(path.join(f.source,'package.json'),{...f.pkg,files:[...f.pkg.files,bad]});rejectBeforeBackup(f,/Unsafe path/);
  }
});

test('rejects linked roots, ancestors, shadow destinations and unlisted contents without following them',t=>{
  const f=fixture(t);
  for(const folder of [f.host.home,f.host.appData,path.dirname(f.installed),f.installed,f.bootstrap,path.dirname(f.bootstrap),
    f.source,path.join(f.source,'src'),path.join(f.installed,'node_modules')]){
    const actual=path.join(f.root,'redirect');fs.renameSync(folder,actual);
    fs.symlinkSync(actual,folder,'junction');assert.throws(f.execute,/Unsafe path/);
    fs.unlinkSync(folder);fs.renameSync(actual,folder);unchanged(f);assert(!fs.existsSync(f.work));
  }
  const extra=path.join(f.installed,'dangling');fs.symlinkSync(path.join(f.root,'missing'),extra,'junction');
  rejectBeforeBackup(f,/Unsafe path/);fs.unlinkSync(extra);
  for(const file of [f.pending,path.join(f.installed,'index.js'),path.join(f.source,'index.js')]){
    const second=path.join(f.root,'another-link');fs.linkSync(file,second);rejectBeforeBackup(f,/Unsafe path/);fs.unlinkSync(second);
  }
});

test('offline success preserves unlisted bytes and a separate old tree, publishing only the exact receipt',t=>{
  const f=fixture(t),draftBytes=fs.readFileSync(f.pending);let checks=0;
  f.host.checkExited=()=>{checks++;return true;};
  const result=f.execute();assert.equal(result.ok,true);assert(checks>=3);
  assert.doesNotMatch(JSON.stringify(result),/secret draft|aaaaaaa|常规海域/);
  assert.equal(text(path.join(f.installed,'index.js')),fresh);
  assert.deepEqual(JSON.parse(text(path.join(f.installed,'src','new','asset.json'))),{ok:true});
  assert.deepEqual(fs.readFileSync(path.join(f.installed,'node_modules','legacy.bin')),Buffer.from([0,255,128]));
  assert(fs.statSync(path.join(f.installed,'node_modules','empty')).isDirectory());
  checkBackup(f);assert.equal(text(path.join(f.previous,'index.js')),old);assert(!fs.existsSync(f.stage));
  assert.deepEqual(fs.readFileSync(f.pending),draftBytes);
  assert.deepEqual(JSON.parse(text(f.ready)),{version:1,draftDigest:sha(draftBytes),snapshotDigest:f.snapshot,installed:f.installed});
  assert.equal(fs.lstatSync(f.ready).nlink,1);assert.deepEqual(fs.readdirSync(f.bootstrap).sort(),['pending.json','ready.json']);
  assert.throws(f.execute,/handoff/);
  fs.writeFileSync(path.join(f.previous,'index.js'),'changed previous');checkBackup(f);
});

test('partial shared apply failure restores only the detached shadow; backup already exists',t=>{
  const f=fixture(t),rename=fs.renameSync,restore=files.restore;
  let failed=false,restored=false;
  t.mock.method(fs,'renameSync',(from,to)=>{
    if(to===path.join(f.stage,'src','new','asset.json')&&!failed){
      failed=true;checkBackup(f);unchanged(f);assert.equal(text(path.join(f.stage,'index.js')),fresh);throw Error('injected');
    }
    return rename(from,to);
  });
  t.mock.method(files,'restore',snapshot=>{restored=true;assert.equal(snapshot.installed,f.stage);restore(snapshot);});
  assert.throws(f.execute);assert(failed&&restored);unchanged(f);checkBackup(f);assert.equal(text(path.join(f.stage,'index.js')),old);
});

test('a failed second rename restores the original directory; retry never overwrites recovery data',t=>{
  const f=fixture(t),rename=fs.renameSync;let failed=false;
  t.mock.method(fs,'renameSync',(from,to)=>{
    if(from===f.stage&&to===f.installed){
      failed=true;assert(!fs.existsSync(f.installed));checkBackup(f);assert.equal(text(path.join(f.previous,'index.js')),old);
      throw Error('locked destination');
    }
    return rename(from,to);
  });
  assert.throws(f.execute);assert(failed);unchanged(f);checkBackup(f);
  assert.throws(f.execute,/already exists/);checkBackup(f);
});

test('lost exit proof or changed pending during staging prevents a live rename and publication',t=>{
  for(const drift of ['exit','draft']){
    const f=fixture(t);let triggered=false;
    f.host.checkExited=()=>{
      if(!fs.existsSync(path.join(f.stage,'src','new','asset.json')))return true;
      triggered=true;if(drift==='exit')return false;
      fs.appendFileSync(f.pending,' ');return true;
    };
    assert.throws(f.execute,/fully exited|draft digest/);assert(triggered);unchanged(f);checkBackup(f);
    assert(!fs.existsSync(f.previous));
  }
});

test('a racing ready.json is never replaced; installed files roll back while offline',t=>{
  const f=fixture(t),link=fs.linkSync;let raced=false;
  t.mock.method(fs,'linkSync',(from,to)=>{
    if(to===f.ready){raced=true;fs.writeFileSync(to,'other handoff',{flag:'wx'});}
    return link(from,to);
  });
  assert.throws(f.execute);assert(raced);assert.equal(text(f.ready),'other handoff');checkBackup(f);
  assert.equal(text(path.join(f.installed,'index.js')),old);assert(!fs.existsSync(path.join(f.installed,'src','new')));
});

test('if poi may have reopened after the swap, never change the live directory again or claim success',t=>{
  const f=fixture(t);f.host.checkExited=()=>!fs.existsSync(f.previous);
  assert.throws(f.execute,/incomplete rollback/);assert(!fs.existsSync(f.ready));checkBackup(f);
  assert.equal(text(path.join(f.previous,'index.js')),old);assert.equal(text(path.join(f.installed,'index.js')),fresh);
});
