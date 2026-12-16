'use strict';
// File-only portion of the local updater. No npm, lifecycle or game calls.
const fs=require('fs'),path=require('path'),crypto=require('crypto');
const hash=data=>crypto.createHash('sha256').update(data).digest('hex');
function inside(root,name) {
  const dest=path.resolve(root,name),rel=path.relative(root,dest);
  if(!rel||rel.startsWith('..')||path.isAbsolute(rel))throw Error('Path escapes package: '+name);
  // Refuse symlinks in either source or destination, including parent folders.
  let at=root;
  for(const part of rel.split(path.sep)) {
    at=path.join(at,part);
    const stat=fs.lstatSync(at,{throwIfNoEntry:false});
    if(stat&&(stat.isSymbolicLink()||!stat.isDirectory()&&(!stat.isFile()||stat.nlink!==1)))throw Error('Linked package entry: '+name);
  }
  return dest;
}
// Bind the canonical roots, complete ordered manifest, and both sides' bytes.
function snapshotDigest(snapshot) {
  return hash(JSON.stringify({version:1,source:snapshot.source,installed:snapshot.installed,
    files:snapshot.files.map(f=>[f.name.replace(/\\/g,'/'),f.sha256,f.beforeHash])}));
}
function prepare(sourceRoot,installedRoot) {
  const source=fs.realpathSync(sourceRoot),installed=fs.realpathSync(installedRoot);
  if(source===installed)throw Error('Source and installed package must differ');
  const pkg=JSON.parse(fs.readFileSync(inside(source,'package.json'),'utf8'));
  const old=JSON.parse(fs.readFileSync(inside(installed,'package.json'),'utf8'));
  if(pkg.name!=='poi-plugin-fleet-advisor'||old.name!==pkg.name)throw Error('Only poi-plugin-fleet-advisor is supported');
  if(pkg.type==='module'||(pkg.main||'index.js')!==(old.main||'index.js'))throw Error('Entry/module type changes require a full install');
  for(const key of ['dependencies','optionalDependencies','peerDependencies','type']) {
    if(JSON.stringify(pkg[key]||{})!==JSON.stringify(old[key]||{}))throw Error('Dependency/module contract changed: '+key);
  }
  if(!Array.isArray(pkg.files))throw Error('Missing package file manifest');
  const names=new Set(['package.json']);
  function walk(name) {
    // Match the distribution's development-map exclusion during hot updates.
    if(path.basename(name)==='.npmignore'||/^data[\\/]sortie[\\/]maps[\\/]\d+-\d+\.png$/.test(name))return;
    if(name.split(/[\\/]/).some(x=>['node_modules','logs','.git'].includes(x)))throw Error('Non-runtime directory in manifest');
    const target=inside(source,name);
    if(fs.statSync(target).isDirectory())for(const child of fs.readdirSync(target))walk(path.join(name,child));
    else names.add(name);
  }
  pkg.files.forEach(walk);
  if(!names.has(pkg.main||'index.js'))throw Error('Entry missing from file manifest');
  const files=[...names].sort().map(name=>{
    const from=inside(source,name),to=inside(installed,name),data=fs.readFileSync(from);
    const before=fs.existsSync(to)?fs.readFileSync(to):null;
    if(name.endsWith('.json'))JSON.parse(data.toString('utf8'));
    if(name.endsWith('.js'))new (require('vm').Script)(data.toString('utf8'),{filename:name});
    return {name,sha256:hash(data),beforeHash:before?hash(before):null,data:data.toString('base64'),before:before?.toString('base64')??null};
  });
  const snapshot={source,installed,files};
  snapshot.digest=snapshotDigest(snapshot);
  return snapshot;
}
function apply(snapshot,expectedDigest) {
  snapshot.written=[];
  if(typeof expectedDigest!=='string'||!/^[a-f0-9]{64}$/.test(expectedDigest)||snapshotDigest(snapshot)!==expectedDigest||
    snapshot.files.some(f=>hash(Buffer.from(f.data,'base64'))!==f.sha256||
      (f.before===null?null:hash(Buffer.from(f.before,'base64')))!==f.beforeHash))
    throw Error('Snapshot digest missing or does not match approval');
  // Re-enumerate the manifest after the asynchronous disable: additions,
  // removals and edits on either side must all invalidate the approval.
  const current=prepare(snapshot.source,snapshot.installed);
  if(current.digest!==expectedDigest)throw Error('Snapshot changed during preparation; run dry-run again');
  for(const f of snapshot.files) {
    const dest=inside(snapshot.installed,f.name),actual=fs.existsSync(dest)?hash(fs.readFileSync(dest)):null;
    if(actual!==f.beforeHash)throw Error('Installed file changed during preparation: '+f.name);
    if(f.sha256===f.beforeHash)continue;
    fs.mkdirSync(path.dirname(dest),{recursive:true});
    const temp=dest+'.'+crypto.randomUUID()+'.tmp';
    let owned=false;
    try{
      const fd=fs.openSync(temp,'wx',0o600);owned=true;
      try{fs.writeFileSync(fd,Buffer.from(f.data,'base64'));}finally{fs.closeSync(fd);}
      if(hash(fs.readFileSync(temp))!==f.sha256)throw Error('Copy verification failed: '+f.name);
      if((fs.existsSync(dest)?hash(fs.readFileSync(dest)):null)!==f.beforeHash)throw Error('Destination changed before replace: '+f.name);
      fs.renameSync(temp,dest);owned=false;snapshot.written.push(f.name);
    }finally{if(owned)fs.unlinkSync(temp);}
    if(hash(fs.readFileSync(dest))!==f.sha256)throw Error('Copy verification failed: '+f.name);
  }
}
function verify(snapshot,previous=false){
  for(const f of snapshot.files){
    const dest=inside(snapshot.installed,f.name);
    const actual=fs.existsSync(dest)?hash(fs.readFileSync(dest)):null;
    if(actual!==(previous?f.beforeHash:f.sha256))throw Error('Installed file verification failed: '+f.name);
  }
}
function restore(snapshot) {
  const written=new Set(snapshot.written);
  if(!written.size)return;
  if(snapshotDigest(snapshot)!==snapshot.digest)throw Error('Invalid rollback digest');
  for(const f of snapshot.files){
    if(!written.has(f.name))continue;
    const dest=inside(snapshot.installed,f.name),actual=fs.existsSync(dest)?hash(fs.readFileSync(dest)):null;
    if(actual!==f.sha256&&actual!==f.beforeHash)throw Error('External change during rollback: '+f.name);
    if((f.before===null?null:hash(Buffer.from(f.before,'base64')))!==f.beforeHash)throw Error('Invalid rollback bytes');
  }
  for(const f of snapshot.files) {
    if(!written.has(f.name))continue;
    const dest=inside(snapshot.installed,f.name);
    if(f.before===null){if(fs.existsSync(dest))fs.unlinkSync(dest);}
    else {fs.mkdirSync(path.dirname(dest),{recursive:true});fs.writeFileSync(dest,Buffer.from(f.before,'base64'));}
  }
  verify(snapshot,true);
}
module.exports={prepare,apply,restore,verify};
