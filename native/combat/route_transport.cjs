'use strict';
const {HEADER}=require('./route_packet.cjs');
const {isDeepStrictEqual}=require('node:util');
const FULL=0x46414431,COMPACT=0x46414352,REPLAY=0x46415631,REPLAY_COMPACT=0x46415632;
const bytes=words=>Buffer.from(words.buffer,words.byteOffset,words.byteLength);

// Compare the entire static prefix and suffix, including initial state,
// directory, tables, morale patches and base appendices. Never retain caller memory.
function routeFrame(input,compact,previous,generation,identity){
  const samples=input[3],steps=input[4],own=input[5],rows=input[6];
  const start=HEADER+rows*5,end=start+4*samples*steps;
  if(!own||own>6||!rows||rows>512||end>=input.length)throw Error('Invalid route directory');
  const tag=compact?COMPACT:FULL;
  if(input[1]!==3&&previous?.tag===tag&&previous.data.length===input.length&&isDeepStrictEqual(previous.identity,identity)&&
    bytes(previous.data.subarray(1,start)).equals(bytes(input.subarray(1,start)))&&
    bytes(previous.data.subarray(end)).equals(bytes(input.subarray(end)))){
    const data=new Uint32Array(8+end-start);
    data.set([compact?REPLAY_COMPACT:REPLAY,input[1],data.length,samples,steps,own,rows,generation]);
    data.set(input.subarray(start,end),8);
    return {data,previous,generation,replay:true};
  }
  if(generation>=0xffffffff)throw Error('Route generation exhausted');
  const data=input.slice();data[0]=tag;
  const saved=input[1]===3?null:{tag,data,identity:structuredClone(identity)};
  return {data,previous:saved,generation:generation+1,replay:false};
}
module.exports={routeFrame,FULL,COMPACT,REPLAY,REPLAY_COMPACT};
