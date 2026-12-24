'use strict';
const {MAX_WORDS}=require('./batch.cjs');
const {ROUTE,compactWords}=require('./route_packet.cjs');
const {validSummaryPlan}=require('./route_summary.cjs');
const TAG=0x46414b31,WAVE_TAG=0x46414b32,PAGE=256,HEADER=7,MAX_EXPANDED=4*MAX_WORDS,MAX_OUTPUT=64*1024*1024;

const {crc32}=require('node:zlib');
// Restart paging at each table, not at a fixed offset into the overall frame:
// one changed damage row must not shift all subsequent common tables.
function boundaries(data){
  if(!data[6]||data[6]>512)throw Error('Invalid route table count');
  const ends=[];
  for(let i=0;i<data[6];i++){
    const pos=31+5*i,start=data[pos],width=data[pos+1];
    const tiers=data[start+1]===6?5:4;
    const wide=data[1]>=2;
    if(!width||!start||start<(ends.at(-1)??0)||start+(wide?1:tiers)*width>data.length)
      throw Error('Invalid route table offsets');
    if(start!==ends.at(-1))ends.push(start);
    if(wide)ends.push(start+width);
    else for(let j=1;j<=tiers;j++)ends.push(start+j*width);
  }
  if(ends.at(-1)!==data.length)ends.push(data.length);
  return ends;
}
// FAK2 adds (encounters, label count) to each wire entry. All labels precede
// the page references. Neither the labels nor reduced offsets go to the GPU.
function dictionary(wave){
  const pages=[],index=new Map(),refs=[],members=[],entry=wave?5:3;
  let expanded=0,output=0,deviceOutput=0,labels=0;
  function add(request,owner,limit){
    const {data}=request,samples=data[3],steps=data[4],plan=wave?request.plan:null;
    if(!(data instanceof Uint32Array)||data[0]!==ROUTE||data[1]<1||data[1]>(wave?3:2)||data[2]!==data.length||
      (!wave&&data.length>MAX_EXPANDED)||!samples||samples>16384||!steps||steps>12||!Number.isInteger(owner)||owner<1||owner>64)
      throw Error('Invalid route batch member');
    if(plan!=null&&(!validSummaryPlan(data,plan)||plan.variants.some(id=>id>plan.encounters)))
      throw Error('Invalid route batch member summary');
    const compact=compactWords(samples,steps,data[1]>=2),length=plan?.output??compact,n=members.length+1;
    const nextLabels=labels+(plan?.variants.length??0);
    if(members.length&&samples!==members[0].request.data[3])throw Error('Different route sample counts');
    if(n*samples>524288||expanded+data.length>MAX_EXPANDED||deviceOutput+compact>MAX_OUTPUT)return false;
    const oldRefs=refs.length,oldPages=pages.length;
    const ends=boundaries(data);
    const count=ends.reduce((sum,end,j)=>sum+Math.ceil((end-(ends[j-1]??0))/PAGE),0);
    const overhead=HEADER+entry*n+nextLabels+refs.length+count;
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
    output+=length;deviceOutput+=compact;expanded+=data.length;labels=nextLabels;
    return true;
  }
  function finish(){
    if(!members.length)throw RangeError('Route batch member exceeds transport budget');
    const samples=members[0].request.data[3],start=HEADER+entry*members.length+labels;
    const data=new Uint32Array(start+refs.length+pages.length*PAGE);
    data.set([wave?WAVE_TAG:TAG,1,data.length,samples,members.length,expanded,pages.length]);
    let at=start-labels;
    for(const [i,m] of members.entries()){
      const pos=HEADER+entry*i;
      data.set([m.request.data.length,m.owner,m.count],pos);
      if(wave&&m.request.plan){
        const {encounters,variants}=m.request.plan;
        data.set([encounters,variants.length],pos+3);
        data.set(variants,at);at+=variants.length;
      }
    }
    data.set(refs,start);
    const bytes=Buffer.from(data.buffer);
    for(const page of pages)page.bytes.copy(bytes,(start+refs.length+page.id*PAGE)*4);
    return {data,members:wave?members.map(({owner,offset,length})=>({owner,offset,length})):members,output};
  }
  return {add,finish};
}

// A caller can stream prepared requests. At most one page dictionary and the
// next uncommitted candidate need to stay alive at a split boundary.
function* batches(requests,limit,wave){
  if(!Number.isInteger(limit)||limit<1||limit>MAX_WORDS)throw RangeError('Invalid route batch budget');
  let current=dictionary(wave),owner=0;
  for(const request of requests){
    if(!current.add(request,++owner,limit)){
      yield current.finish();
      current=dictionary(wave);
      if(!current.add(request,owner,limit))throw RangeError('Route batch member exceeds transport budget');
    }
  }
  yield current.finish();
}
function* routeBatches(requests,limit=MAX_WORDS){yield* batches(requests,limit,false);}
function* waveBatches(entries,limit=MAX_WORDS){
  if(!Array.isArray(entries)||!entries.length||entries.length>64)throw RangeError('Invalid wave member count');
  yield* batches(entries,limit,true);
}
module.exports={TAG,WAVE_TAG,PAGE,HEADER,MAX_EXPANDED,MAX_OUTPUT,routeBatches,waveBatches};
