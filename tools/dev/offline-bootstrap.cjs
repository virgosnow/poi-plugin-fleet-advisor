'use strict';
// One-time Windows migration, not a hot updater. Never load the installed module.
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const {createHash}=require('node:crypto'),{isDeepStrictEqual}=require('node:util');
const files=require('./live-update-files');
const ID='poi-plugin-fleet-advisor',SOURCE=path.resolve(__dirname,'../..');
// Match the exporter's limits; a draft that cannot be restored must not authorize a swap.
const MAX_DRAFT_BYTES=1024*1024,MAX_AGE=24*60*60*1000;
const USAGE='Usage: node tools/dev/offline-bootstrap.cjs apply --expected-digest SHA256 --draft-digest SHA256 (Windows only; exit poi manually first)';
const digest=value=>typeof value==='string'&&/^[a-f0-9]{64}$/.test(value);
const hash=data=>createHash('sha256').update(data).digest('hex');
class Refusal extends Error {}
function requireSafe(condition,message){if(!condition)throw new Refusal(message);}
function parseArgs(args){
  if(args.length===1&&['--help','-h'].includes(args[0]))return {help:true};
  requireSafe(args.length===5&&args[0]==='apply',USAGE);
  const options=new Map();
  for(let i=1;i<args.length;i+=2){
    requireSafe(['--expected-digest','--draft-digest'].includes(args[i])&&!options.has(args[i])&&digest(args[i+1]),USAGE);
    options.set(args[i],args[i+1]);
  }
  return {expectedDigest:options.get('--expected-digest'),draftDigest:options.get('--draft-digest')};
}

// No PATH lookup, profiles, localized tasklist parsing or reliance on an absent
// debugger port. Require a complete successful enumeration including both callers.
function windowsPoiExited(spawn){
  const script=`$ErrorActionPreference='Stop'
    $profilePath=[Environment]::GetFolderPath('UserProfile')
    if (!$profilePath -or $profilePath -ne $env:USERPROFILE -or [Environment]::GetFolderPath('ApplicationData') -ne $env:APPDATA) {exit 1}
    foreach ($root in @($profilePath, $env:BOOTSTRAP_SOURCE)) {
      if ([IO.DriveInfo]::new([IO.Path]::GetPathRoot($root)).DriveType -ne 'Fixed') {exit 1}
    }
    $seenSelf=$false; $seenNode=$false
    foreach ($p in [Diagnostics.Process]::GetProcesses()) {
      $name=$p.ProcessName
      if (!$name -or $name -match '^(poi|electron)') {exit 1}
      if ($p.Id -eq $PID) {$seenSelf=$true}
      if ($p.Id -eq ${process.pid}) {$seenNode=$true}
    }
    if ($seenSelf -and $seenNode) {[Console]::Write('POI_EXITED')} else {exit 1}`;
  const result=spawn('C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe',
    ['-NoLogo','-NoProfile','-NonInteractive','-Command',script],{
      cwd:'C:\\Windows\\System32',windowsHide:true,timeout:10000,encoding:'utf8',
      env:{...process.env,BOOTSTRAP_SOURCE:SOURCE}
    });
  return result?.status===0&&!result.error&&!result.signal&&result.stderr===''&&result.stdout==='POI_EXITED';
}
function localHost(){
  requireSafe(process.platform==='win32','Windows is required');
  const home=os.homedir();
  requireSafe(home===os.userInfo().homedir&&/^c:\\windows$/i.test(process.env.SystemRoot),'Cannot verify Windows user or system directory');
  return {platform:process.platform,home,appData:process.env.APPDATA,source:SOURCE,
    checkExited:()=>windowsPoiExited(require('node:child_process').spawnSync)};
}

const unsafe='Unsafe path, link or file type';
function component(name){
  // Include Win32 aliases, device names, alternate streams and trailing dots.
  requireSafe(name&&!/[\\/:*?"<>|\x00-\x1f]|[. ]$/.test(name)&&
    !/^(con|prn|aux|nul|com[1-9¹²³]|lpt[1-9¹²³])(?:\.|$)/i.test(name),unsafe);
}
function entry(file){
  const stat=fs.lstatSync(file,{bigint:true});
  requireSafe(!stat.isSymbolicLink()&&(stat.isDirectory()||stat.isFile()&&stat.nlink===1n),unsafe);
  return stat;
}
function directory(dir){
  const root=path.parse(dir).root;
  requireSafe(path.isAbsolute(dir)&&dir!==root&&path.resolve(dir)===dir&&
    (process.platform!=='win32'||/^[a-z]:\\$/i.test(root)),unsafe);
  let current=root;
  for(const part of dir.slice(root.length).split(path.sep)){
    component(part);current=path.join(current,part);
    requireSafe(entry(current).isDirectory(),unsafe);
  }
  requireSafe(path.relative(fs.realpathSync.native(dir),dir)==='',unsafe);
}
function absent(file){requireSafe(!fs.lstatSync(file,{throwIfNoEntry:false}),'Destination already exists; manual inspection required');}
function read(file,limit=Infinity){
  const before=entry(file);
  requireSafe(before.isFile()&&before.size<=limit,unsafe);
  const fd=fs.openSync(file,fs.constants.O_RDONLY|(fs.constants.O_NOFOLLOW||0));
  try{
    const opened=fs.fstatSync(fd,{bigint:true});
    requireSafe(opened.dev===before.dev&&opened.ino===before.ino&&opened.nlink===1n&&opened.size===before.size,unsafe);
    const data=fs.readFileSync(fd),after=entry(file);
    requireSafe(BigInt(data.length)===before.size&&after.dev===before.dev&&after.ino===before.ino,unsafe);
    return data;
  }finally{fs.closeSync(fd);}
}
function write(file,data){fs.writeFileSync(file,data,{flag:'wx',mode:0o600,flush:true});}
function json(bytes){return JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes));}
function checkPending({bootstrap,installed,expectedDigest,draftDigest}){
  directory(bootstrap);
  const names=fs.readdirSync(bootstrap);
  requireSafe(names.length===1&&names[0]==='pending.json','Expected only pending.json; conflicting or missing handoff');
  const bytes=read(path.join(bootstrap,'pending.json'),MAX_DRAFT_BYTES);
  requireSafe(hash(bytes)===draftDigest,'Pending draft digest mismatch');
  const value=json(bytes),draft=value?.draft,benches=draft?.workbenches;
  const record=v=>v!==null&&typeof v==='object'&&!Array.isArray(v);
  const kinds=new Set(['manual','normal','expedition','practice']);
  const age=Date.now()-value?.capturedAt;
  requireSafe(value?.version===1&&Object.keys(value).length===6&&digest(value.accountHash)&&
    value.installed===installed&&value.snapshotDigest===expectedDigest&&
    Number.isSafeInteger(value.capturedAt)&&age>=0&&age<=MAX_AGE&&
    typeof draft?.mode==='string'&&draft.mode.trim()&&Object.keys(draft).length===2&&Array.isArray(benches)&&benches.length===4&&
    benches.every(b=>kinds.delete(b?.kind)&&Object.keys(b).length===2&&record(b.values))&&
    bytes.equals(Buffer.from(JSON.stringify(value))),
    'Invalid pending draft or installation identity');
}

// Inspect even unlisted installed files: they must survive the directory swap.
// null denotes a directory. Every path is relative and parents precede children.
function tree(root){
  directory(root);
  const contents=new Map();
  function walk(parent){
    for(const name of fs.readdirSync(path.join(root,parent))){
      component(name);
      const rel=path.join(parent,name),file=path.join(root,rel),stat=entry(file);
      if(stat.isDirectory()){contents.set(rel,null);walk(rel);}
      else contents.set(rel,hash(read(file)));
    }
  }
  walk('');return contents;
}
function verify(root,expected){requireSafe(isDeepStrictEqual(tree(root),expected),'Directory changed or copy verification failed');}
function copy(root,dest,contents){
  directory(root);directory(path.dirname(dest));fs.mkdirSync(dest);
  for(const [rel,sha] of contents){
    const target=path.join(dest,rel);
    if(sha===null)fs.mkdirSync(target);
    else write(target,read(path.join(root,rel)));
  }
  verify(dest,contents);
}
function checkPackage(root){
  directory(root);
  const pkg=json(read(path.join(root,'package.json')));
  requireSafe(pkg?.name===ID&&pkg.poiPlugin?.id===ID&&pkg.main==='index.js'&&entry(path.join(root,'index.js')).isFile(),
    'Unsupported plugin identity or entry');
  return pkg;
}
function prepare(source,installed){
  const pkg=checkPackage(source);checkPackage(installed);
  requireSafe(Array.isArray(pkg.files),unsafe);
  // Validate components before the shared helper resolves manifest paths.
  function inspect(parent,name){
    component(name);requireSafe(!/^(node_modules|logs|\.git)$/i.test(name),unsafe);
    const file=path.join(parent,name);
    if(entry(file).isDirectory())for(const child of fs.readdirSync(file))inspect(file,child);
  }
  for(const rel of pkg.files){
    requireSafe(typeof rel==='string',unsafe);
    const parts=rel.replace(/\/$/,'').split('/'),name=parts.pop();let parent=source;
    for(const part of parts){
      component(part);requireSafe(!/^(node_modules|logs|\.git)$/i.test(part),unsafe);
      parent=path.join(parent,part);requireSafe(entry(parent).isDirectory(),unsafe);
    }
    inspect(parent,name);
  }
  const snapshot=files.prepare(source,installed);
  requireSafe(snapshot.source===source&&snapshot.installed===installed,unsafe);
  return snapshot;
}
function updatedTree(snapshot,before){
  const after=new Map(before),names=new Set();
  for(const file of snapshot.files){
    const name=path.normalize(file.name),key=name.toLowerCase();
    requireSafe(!names.has(key)&&(before.has(name)?before.get(name)===file.beforeHash&&file.beforeHash!==null:file.beforeHash===null),unsafe);
    names.add(key);
    if(file.beforeHash!==null){
      const target=path.join(snapshot.installed,name);
      requireSafe(entry(target).mode&0o222n,'Cannot replace a read-only file');fs.accessSync(target,fs.constants.W_OK);
    }
    for(let dir=path.dirname(name);dir!=='.';dir=path.dirname(dir)){
      requireSafe(!after.has(dir)||after.get(dir)===null,unsafe);after.set(dir,null);
    }
    after.set(name,file.sha256);
  }
  requireSafe(new Set([...after.keys()].map(k=>k.toLowerCase())).size===after.size,unsafe);
  return after;
}

function install(options,host){
  const {home,appData,source,checkExited}=host;
  requireSafe(host.platform==='win32','Windows is required');
  const offline=()=>requireSafe(checkExited()===true,'Cannot confirm poi has fully exited');
  offline();
  requireSafe(appData===path.join(home,'AppData','Roaming'),'Unsupported user installation path');
  const installed=path.join(appData,'poi','plugins','node_modules',ID),state=path.join(home,'.'+ID);
  const bootstrap=path.join(state,'bootstrap'),work=path.join(state,'offline-bootstrap-backup');
  const backup=path.join(work,'backup'),stage=path.join(work,'stage'),previous=path.join(work,'previous');
  const ready=path.join(bootstrap,'ready.json'),temp=path.join(work,'ready.tmp');
  directory(home);directory(source);directory(installed);
  for(const root of [state,path.join(appData,'poi')]){
    const nested=(a,b)=>{const rel=path.relative(a,b);return !path.isAbsolute(rel)&&rel!=='..'&&!rel.startsWith('..'+path.sep);};
    requireSafe(!nested(root,source)&&!nested(source,root),unsafe);
  }
  const pending=()=>checkPending({...options,bootstrap,installed});
  pending();absent(work);
  const before=tree(installed),approved=prepare(source,installed);
  requireSafe(approved.digest===options.expectedDigest,'Reviewed snapshot digest mismatch');
  const after=updatedTree(approved,before);
  offline();pending();
  // One exclusive, persistent transaction directory. A crash or a second
  // invocation never reuses (or removes) a previous attempt's recovery data.
  fs.mkdirSync(work,{mode:0o700});
  copy(installed,backup,before);
  copy(backup,stage,before);
  const staged=prepare(source,stage);
  // The shared digest includes the destination root. Only rebind it after
  // matching every ordered name, old/new hash and byte against the approval.
  requireSafe(isDeepStrictEqual(staged.files,approved.files),'Staged snapshot differs from approval');
  let moved=false,swapped=false;
  try{
    files.apply(staged,staged.digest);verify(stage,after);
    const receipt=JSON.stringify({version:1,draftDigest:options.draftDigest,snapshotDigest:options.expectedDigest,installed});
    write(temp,receipt);
    requireSafe(prepare(source,installed).digest===options.expectedDigest,'Snapshot changed before installation');
    verify(backup,before);verify(installed,before);
    offline();pending();directory(installed);directory(stage);absent(previous);
    fs.renameSync(installed,previous);moved=true;
    absent(installed);fs.renameSync(stage,installed);swapped=true;
    verify(installed,after);verify(previous,before);
    offline();pending();directory(work);
    requireSafe(read(temp).equals(Buffer.from(receipt)),'Receipt verification failed');
    // Atomic publish without replace, unlike rename on Windows. This is the
    // commit point: never roll the install back after publishing ready.json.
    fs.linkSync(temp,ready);
  }catch(error){
    try{
      if(moved){
        offline();verify(previous,before);directory(path.dirname(installed));
        if(swapped){verify(installed,after);absent(stage);fs.renameSync(installed,stage);}
        absent(installed);fs.renameSync(previous,installed);verify(installed,before);
      }
      // The helper writes only the detached shadow, never the live directory.
      if(staged.written?.length){tree(stage);files.restore(staged);}
    }catch{throw new Refusal('Unsafe or incomplete rollback; keep poi closed and inspect offline-bootstrap-backup');}
    throw error;
  }
  try{fs.unlinkSync(temp);}catch{return {ok:true,backup,warning:'Receipt published; inspect remaining ready.tmp'};}
  return {ok:true,backup};
}
function run(args,host){
  const options=parseArgs(args);
  if(options.help)return USAGE;
  try{return install(options,host??localHost());}
  catch(error){
    // Native errors (notably JSON.parse) can contain private input or paths.
    if(error instanceof Refusal)throw error;
    throw new Refusal('Offline bootstrap failed; keep poi closed and inspect offline-bootstrap-backup');
  }
}
if(require.main===module){
  try{const result=run(process.argv.slice(2));console.log(typeof result==='string'?result:JSON.stringify(result));}
  catch(error){console.error(error.message);process.exitCode=1;}
}
module.exports={parseArgs,run,windowsPoiExited};
