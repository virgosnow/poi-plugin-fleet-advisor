'use strict';
const {MAX_WORDS}=require('./batch.cjs');
const {MAX_OUTPUT,MAX_EXPANDED}=require('./route_batch.cjs');
const {compactWords}=require('./route_packet.cjs');
const {validSummaryPlan}=require('./route_summary.cjs');
const {createResident,TAG}=require('./resident.cjs');
const sessions=new WeakMap();

function compiledEntry(request,plan){
  const {data,recipes}=request;
  const labels=plan?.variants.length??0;
  const extra=new Uint32Array(2+labels+recipes.length);
  extra[0]=plan?.encounters??0;extra[1]=labels;
  if(labels)extra.set(plan.variants,2);
  extra.set(recipes,2+labels);
  return {data,extra,plan};
}

// Only a Runner owns a resident session. The shared GPU host packs here,
// never in an individual preparation worker. A new child always starts empty.
function packCompiled(runner,entries){
  if(!sessions.has(runner))sessions.set(runner,createResident());
  const samples=entries[0].data[3],members=[];
  let device=0,output=0,expanded=0;
  for(const {data,extra,plan} of entries){
    if(data[3]!==samples||!(extra instanceof Uint32Array)||extra.length<2||extra[0]!== (plan?.encounters??0)||
      extra[1]!== (plan?.variants.length??0)||plan&&!validSummaryPlan(data,plan))throw Error('Mixed compiler inputs');
    const full=compactWords(samples,data[4],data[1]>=2),length=plan?.output??full;
    device+=full;expanded+=data.length+extra.length;
    if(members.length>=64||(members.length+1)*samples>524288||device>MAX_OUTPUT||expanded>MAX_EXPANDED)break;
    members.push({owner:members.length+1,offset:output,length});output+=length;
  }
  if(!members.length)return null;
  const packed=sessions.get(runner).pack(entries.slice(0,members.length),MAX_WORDS);
  if(!packed)return null;
  const {data,count,reusedWords,literalWords}=packed;
  if(!count||count>members.length||data[0]!==TAG||data[1]!==1||data.length!==data[2]||data[3]!==samples||
      data[5]!==count||data[6]!==reusedWords+literalWords||data.length>MAX_WORDS)throw Error('Invalid resident envelope');
  members.length=count;
  const last=members.at(-1);
  return {data,output:last.offset+last.length,members,reusedWords,literalWords};
}
async function runCompiled(runner,frame,options){
  const {data,output}=frame;
  // Compiler counts are outside the member directory and are not combat rows.
  const result=await runner.exchange(data,[{length:output+4,route:true,compact:true}],null,options);
  const [damageRows,damageHits,attackRows,attackHits]=result.subarray(output);
  if(result.length!==output+4||damageHits>damageRows||attackHits>attackRows||damageRows+attackRows>data[6]){
    const error=Error('Invalid compiler reply');runner.fail(error);throw error;
  }
  frame.compiler={damageRows,damageHits,attackRows,attackHits,residentFrames:1,
    literalWords:frame.literalWords,reusedWords:frame.reusedWords};
  return result.subarray(0,output);
}
module.exports={compiledEntry,packCompiled,runCompiled};
