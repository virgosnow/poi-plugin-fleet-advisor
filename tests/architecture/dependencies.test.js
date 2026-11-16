'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const src=path.resolve(__dirname,'../../src');
function files(directory){
  return fs.readdirSync(directory,{withFileTypes:true}).flatMap(entry=>{
    const name=path.join(directory,entry.name);
    return entry.isDirectory()?files(name):entry.isFile()&&name.endsWith('.js')?[name]:[];
  });
}
function dependencies(file,known){
  const source=fs.readFileSync(file,'utf8');
  return [...source.matchAll(/require\s*\(\s*['"](\.{1,2}\/[^'"]+)['"]\s*\)/g)].flatMap(match=>{
    const candidate=path.resolve(path.dirname(file),match[1]);
    return [candidate,candidate+'.js',path.join(candidate,'index.js')].filter(name=>known.has(name)).slice(0,1);
  });
}
test('domain modules do not form static dependency cycles',()=>{
  const domain=path.join(src,'domain'),entries=files(domain),known=new Set(entries),active=new Set(),visited=new Set();
  function visit(file,trail=[]){
    assert(!active.has(file),`domain dependency cycle: ${[...trail,file].map(x=>path.relative(src,x)).join(' -> ')}`);
    if(visited.has(file))return;
    active.add(file);for(const next of dependencies(file,known))visit(next,[...trail,file]);active.delete(file);visited.add(file);
  }
  for(const file of entries)visit(file);
});
test('application does not add new dependencies on UI implementations',()=>{
  const all=files(src),known=new Set(all),edges=[];
  for(const file of files(path.join(src,'application')))for(const target of dependencies(file,known)){
    const relative=path.relative(src,target).replace(/\\/g,'/');if(!relative.startsWith('ui/'))continue;
    edges.push(path.relative(src,file).replace(/\\/g,'/')+' -> '+relative);
  }
  assert.deepEqual(edges,[],`application-to-UI dependencies: ${edges.join(', ')}`);
});
