'use strict';
const {MAGIC,SUMMARY_MAGIC,VERSION,DAY,JOINT,ADVANCED,COMBINED,CONTROL,detailWidth}=require('./packet.cjs');
const stats=require('./summary.cjs');
const FULL=0x46414d31,RESEED=0x46415231,MAX_WORDS=4194304;
const bytes=a=>Buffer.from(a.buffer,a.byteOffset,a.byteLength);
function layout(table,summary,count){
  const version=table[1],combined=version===COMBINED;
  if(!Number.isInteger(version)||version<VERSION||version>COMBINED)throw Error('Unknown combat protocol');
  const day=!combined&&version>=DAY&&table[CONTROL+1];
  const ext=combined&&table[48]>72?table[48]&0xffffff:0;
  const unionBase=combined&&!!(table[48]>>>31);
  const base=unionBase?table[table[ext]]:day&&version>=JOINT&&table[day+20];
  const counts=base?version===ADVANCED||unionBase?table.slice(base+6,base+54):table.slice(base+5,base+9):null;
  const initial=combined?table.slice(10,28):Array.from({length:12},(_,i)=>table[9+5*i]);
  const canFire=!!(ext?table[ext+1]&&!table[ext+2]:day&&table[day+3]&&!table[day+4]);
  const canPursue=combined?!!table[9]:version!==VERSION&&table[CONTROL]===2;
  const stride=summary?stats.width(combined):unionBase?101:detailWidth(version);
  return {version,counts,initial,canFire,canPursue,combined,foes:table[5],summary,stride,
    length:stride*(summary?Math.ceil(count/stats.GROUP):count)};
}
function verify(words,seeds,row,identity=0){
  const {summary,stride,version,counts,canFire,canPursue}=row;
  const tag=summary?SUMMARY_MAGIC:MAGIC;
  for(let k=summary?23:39;k<words.length;k+=stride){
    if(words[k]!==((tag^identity)>>>0))throw Error('Invalid combat result owner');
    words[k]=tag;
  }
  if(summary){stats.validateSummary(words,seeds,row.initial,canFire,canPursue,row.foes);return;}
  for(let i=0,k=0;i<seeds.length;i++,k+=stride){
    const flags=words[k+31]&255;
    if(words[k+37]!==seeds[i]||words[k+38]!==i||words[k+30]>1||flags>6||
      (flags&1)&&flags!==1||(flags&2)&&!canPursue||(flags&4)&&!canFire)
      throw Error('Invalid combat sample identity or status');
    if(row.combined&&((canPursue&&!(flags&1))?![1,2].includes(words[k+52]):words[k+52]!==0))throw Error('Invalid night target');
    if(version!==JOINT&&words[k+31]>255)throw Error('Unexpected packed aircraft counts');
    if(version===ADVANCED||version===JOINT||stride===101)for(let j=0;j<(version===JOINT?4:48);j++){
      const n=stride===101?words[k+53+j]:version===ADVANCED?words[k+40+j]:(words[k+31]>>>(8+6*j))&63;
      if(n>(counts?.[j]??0))throw Error('Invalid land base survivors');
    }
  }
}
function batch(tables,seeds,summary,previous){
  const n=tables.length,count=seeds.length;
  if(!Array.isArray(tables)||!n||n>64||!(seeds instanceof Uint32Array)||!count||count*n>524288)throw RangeError('Invalid combat batch size');
  const rows=tables.map(t=>{
    if(!(t instanceof Uint32Array)||t[6]!==t.length||t.length<8)throw Error('Invalid combat table');
    return layout(t,summary,count);
  });
  if(rows.some(r=>r.length!==rows[0].length))throw Error('Different combat result widths');
  // Compare bytes against an owned snapshot, never against an object reference
  // that the caller might have modified between requests.
  const same=previous&&previous.count===count&&previous.summary===summary&&previous.tables.length===n&&
    previous.tables.every((t,i)=>bytes(t).equals(bytes(tables[i])));
  let cursor=7+(same?0:n);
  const offsets=[],unique=[];
  if(!same)for(const table of tables){
    let entry=unique.find(x=>x.table.length===table.length&&bytes(x.table).equals(bytes(table)));
    if(!entry){entry={table,at:cursor};unique.push(entry);cursor+=table.length;}
    offsets.push(entry.at);
  }
  if(cursor+count>MAX_WORDS)throw RangeError('Combat batch exceeds transport budget');
  const data=new Uint32Array(cursor+count);
  data.set([same?RESEED:FULL,1,data.length,count,n,Number(summary),cursor,...offsets]);
  data.set(seeds,cursor);
  const snapshots=new Map();
  for(const {table,at} of unique){
    data.set(table,at);data[at]=summary?SUMMARY_MAGIC:MAGIC;
    data[at+2]=table.length+count;data[at+3]=count;
    snapshots.set(at,table.slice());
  }
  return {data,rows,resident:same?previous:{count,summary,tables:offsets.map(at=>snapshots.get(at))}};
}
module.exports={layout,verify,batch,FULL,RESEED,MAX_WORDS};
