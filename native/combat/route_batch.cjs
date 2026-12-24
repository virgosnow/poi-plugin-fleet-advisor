'use strict';
const {MAX_WORDS}=require('./batch.cjs');
const {ROUTE,compactWords}=require('./route_packet.cjs');
const TAG=0x46414b31,PAGE=256,HEADER=7,MAX_EXPANDED=4*MAX_WORDS,MAX_OUTPUT=64*1024*1024;

const {crc32}=require('node:zlib');
// Restart paging at each table, not at a fixed offset into the overall frame:
// one changed damage row must not shift all subsequent common tables.
function boundaries(data){
  if(!data[6]||data[6]>512)throw Error('Invalid route table count');
  const ends=[];
  for(let i=0;i<data[6];i++){
    const pos=31+5*i,start=data[pos],width=data[pos+1];
    const tiers=data[start+1]===6?5:4;
    const wide=data[1]===2;
    if(!width||!start||start<(ends.at(-1)??0)||start+(wide?1:tiers)*width>data.length)
      throw Error('Invalid route table offsets');
    if(start!==ends.at(-1))ends.push(start);
    if(wide)ends.push(start+width);
    else for(let j=1;j<=tiers;j++)ends.push(start+j*width);
  }
  if(ends.at(-1)!==data.length)ends.push(data.length);
  return ends;
}
function dictionary(){
  const pages=[],index=new Map(),refs=[],members=[];
  let expanded=0,output=0;
  function add(request,owner,limit){
    const {data}=request,samples=data[3],steps=data[4];
    if(!(data instanceof Uint32Array)||data[0]!==ROUTE||![1,2].includes(data[1])||data[2]!==data.length||data.length>MAX_EXPANDED||
      !samples||samples>16384||!steps||steps>12||!Number.isInteger(owner)||owner<1||owner>64)
      throw Error('Invalid route batch member');
    const length=compactWords(samples,steps,data[1]===2),n=members.length+1;
    if(members.length&&samples!==members[0].request.data[3])throw Error('Different route sample counts');
    if(n*samples>524288||expanded+data.length>MAX_EXPANDED||output+length>MAX_OUTPUT)return false;
    const oldRefs=refs.length,oldPages=pages.length;
    const ends=boundaries(data);
    const count=ends.reduce((sum,end,j)=>sum+Math.ceil((end-(ends[j-1]??0))/PAGE),0);
    const overhead=HEADER+3*n+refs.length+count;
    for(let at=0,part=0;at<data.length;){
      const end=Math.min(at+PAGE,ends[part]);
      if(end===ends[part])part++;
      let view=Buffer.from(data.buffer,data.byteOffset+at*4,(end-at)*4);
      if(end-at<PAGE){const padded=Buffer.alloc(PAGE*4);view.copy(padded);view=padded;}
      const key=crc32(view);
      let page=index.get(key);
      while(page&&!page.bytes.equals(view))page=page.prior;
      if(!page){
        if(overhead+(pages.length+1)*PAGE>limit){
          // A member is atomic. Undo its new references/pages and retry it as
          // the first member of a fresh frame, never an incomplete sample set.
          refs.length=oldRefs;pages.length=oldPages;
          return false;
        }
        page={id:pages.length,bytes:view,prior:index.get(key)};
        pages.push(page);index.set(key,page);
      }
      refs.push(page.id|((end-at-1)<<24));at=end;
    }
    if(overhead+pages.length*PAGE>limit){refs.length=oldRefs;return false;}
    members.push({request,owner,offset:output,length,count});
    output+=length;expanded+=data.length;
    return true;
  }
  function finish(){
    if(!members.length)throw RangeError('Route batch member exceeds transport budget');
    const samples=members[0].request.data[3],start=HEADER+3*members.length;
    const data=new Uint32Array(start+refs.length+pages.length*PAGE);
    data.set([TAG,1,data.length,samples,members.length,expanded,pages.length]);
    for(const [i,m] of members.entries())data.set([m.request.data.length,m.owner,m.count],HEADER+3*i);
    data.set(refs,start);
    const bytes=Buffer.from(data.buffer);
    for(const page of pages)page.bytes.copy(bytes,(start+refs.length+page.id*PAGE)*4);
    return {data,members,output};
  }
  return {add,finish};
}

// A caller can stream prepared requests. At most one page dictionary and the
// next uncommitted candidate need to stay alive at a split boundary.
function* routeBatches(requests,limit=MAX_WORDS){
  if(!Number.isInteger(limit)||limit<1||limit>MAX_WORDS)throw RangeError('Invalid route batch budget');
  let current=dictionary(),owner=0;
  for(const request of requests){
    if(!current.add(request,++owner,limit)){
      yield current.finish();
      current=dictionary();
      if(!current.add(request,owner,limit))throw RangeError('Route batch member exceeds transport budget');
    }
  }
  yield current.finish();
}
module.exports={TAG,PAGE,HEADER,MAX_EXPANDED,MAX_OUTPUT,routeBatches};
