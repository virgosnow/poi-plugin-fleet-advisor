'use strict';
const fs=require('node:fs'),path=require('node:path');
const gunzip=require('node:util').promisify(require('node:zlib').gunzip);
const {historicalRecord}=require('../sync/battle_recorder');
const io=fs.promises,MAX_INPUT=2*1024**2,MAX_OUTPUT=8*1024**2;

async function read(file){
  const stat=await io.lstat(file);
  if(!stat.isFile()||stat.isSymbolicLink()||!stat.size||stat.size>MAX_INPUT)return null;
  const handle=await io.open(file,fs.constants.O_RDONLY|(fs.constants.O_NOFOLLOW||0));
  let bytes;
  try{
    const opened=await handle.stat();
    if(!opened.isFile()||opened.dev!==stat.dev||opened.ino!==stat.ino||opened.size!==stat.size)return null;
    bytes=Buffer.alloc(stat.size);
    for(let offset=0;offset<bytes.length;){
      const {bytesRead}=await handle.read(bytes,offset,bytes.length-offset);
      if(!bytesRead)return null;offset+=bytesRead;
    }
  }finally{await handle.close();}
  const data=JSON.parse(await gunzip(bytes,{maxOutputLength:MAX_OUTPUT}));
  return historicalRecord(data);
}

// Only read battle-detail's top-level reports; never follow its trash/index
// or infer a whole sortie from the proximity of two encounter timestamps.
async function importReports(directory,archive,key,current){
  const result={added:0,duplicates:0,failed:0,skipped:0},batch=[];
  async function flush(){
    if(!current())throw Error('session');
    const saved=await archive.appendMany(key,batch);
    result.added+=saved.added;result.duplicates+=saved.duplicates;batch.length=0;
  }
  try{
    const stat=await io.lstat(directory);
    if(!stat.isDirectory()||stat.isSymbolicLink())throw Error('directory');
    const entries=await io.opendir(directory);
    for await(const entry of entries){
      if(!/^\d{13}\.json\.gz$/.test(entry.name))continue;
      if(!current())throw Error('session');
      if(!entry.isFile()){result.skipped++;continue;}
      try{
        const record=await read(path.join(directory,entry.name));
        if(record&&record.at===Number(entry.name.slice(0,13))&&record.endAt>=record.at)batch.push(record);else result.skipped++;
      }catch(_){result.failed++;}
      if(batch.length>=128)await flush();
    }
    if(batch.length)await flush();
  }catch(_){result.error=true;result.failed+=batch.length;}
  return result;
}
module.exports={importReports};
