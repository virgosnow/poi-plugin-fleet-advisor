'use strict';
const fs=require('node:fs'),path=require('node:path');

// Only the owning service can reuse a content digest. Never persist a
// generation or infer it from a package version or file modification times.
function watchImplementation(root=path.resolve(__dirname,'../../..'),watch=fs.watch){
  const handles=[];
  let current={},closed=false;
  const invalidate=()=>{current={};};
  const close=()=>{
    if(closed)return;
    closed=true;invalidate();
    for(const handle of handles)handle.close();
  };
  function attach(directory,recursive,listener){
    const handle=watch(directory,{recursive,persistent:false},listener);
    handles.push(handle);
    handle.on('error',close);handle.on('close',close);
  }
  try{
    attach(root,false,(_,name)=>{
      if(!name||/^(src|data)$/i.test(name))close();
      else if(/^package(-lock)?\.json$/i.test(name))invalidate();
    });
    for(const subdir of ['src','data'])attach(path.join(root,subdir),true,invalidate);
  }catch(_){close();}
  return {close,begin:()=>closed?null:current};
}
module.exports={watchImplementation};
