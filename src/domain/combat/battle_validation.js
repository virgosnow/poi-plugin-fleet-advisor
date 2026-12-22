'use strict';
const {FINAL,EXTENDED}=require('./forecast_samples');
const formation=[null,'lineAhead','doubleLine','diamond','echelon','lineAbreast','vanguard'];
const matched=row=>row.match==='manual'||row.match==='applied';
const probability=p=>Number.isFinite(p)&&p>=0&&p<=1;
const isS=rank=>rank==='S'||rank==='SS';

function outcome(row){
  const f=row.forecast,nodes=row.nodes||[];
  const result={eligible:false,arrived:null,rank:null,flagship:null,reason:null};
  const exclude=reason=>({...result,reason});
  if(row.source==='import')return exclude('import');
  if(row.mode==='practice')return exclude('practice');
  if(row.partial)return exclude('partial');
  if(row.match==='changed')return exclude('changed');
  if(!matched(row)||!f)return exclude('unmatched');
  if(row.source!=='live'||row.mode!=='sortie'||!f.model||f.area!==row.area||f.fleet!==row.fleet||
    !Number.isFinite(f.at)||!(f.at<=row.at&&row.at<=row.endAt)||![FINAL,EXTENDED].includes(f.samples))return exclude('unverified');
  if(row.ownCombined||row.combined&&!nodes.some(n=>n.enemyCombinedOnly)||
    nodes.some(n=>n.combined&&!n.enemyCombinedOnly))return exclude('unsupported');
  if(!nodes.length||!nodes.some(n=>n.rank)||nodes.some(n=>!n.rank&&(n.fingerprint||n.boss||n.eventId===4)))return exclude('incomplete');
  if(!f.paths?.length||!f.targetNodes?.length||!Array.isArray(f.nodes))return exclude('route');
  const boss=f.target==='boss',targets=nodes.filter(n=>f.targetNodes.includes(n.node)||boss&&n.boss);
  if(targets.length>1||nodes.some(n=>!n.node&&!(boss&&n.boss&&f.targetNodes.length===1)))return exclude('ambiguous');
  const target=targets[0];
  const passive=row.area==='1-6'&&f.target==='N';
  if(target&&!target.rank&&!passive)return exclude('incomplete');
  result.arrived=!!target;result.rank=target?.rank??null;
  // Air raids can award S without sinking the enemy flagship. Use the
  // server's result flag, not the rank or reconstructed remaining HP.
  if(typeof target?.flagshipSunk==='boolean')result.flagship=target.flagshipSunk;
  if(!f.eligible||!probability(f.arrival))return exclude('unverified');
  const route=target?nodes.slice(0,nodes.indexOf(target)+1):nodes;
  const name=n=>n.node||f.targetNodes[0];
  const prefix=f.paths.some(path=>route.every((n,i)=>name(n)===path[i])&&(!target||path.length===route.length));
  // Count a random wrong turn only when the forecast included its missing
  // mass. Do not credit an unexpected alternative path into the target.
  if(!prefix&&(target||!probability(f.routeProbability)||f.routeProbability>=1-1e-8))return exclude('route');
  for(const n of route){
    if(!n.rank)continue;
    const id=name(n),plan=f.nodes.find(p=>p.id===id);
    if(n.support||n.nightSupport||f.support)return exclude('unsupported');
    if(!plan){if(!prefix&&!target)break;return exclude('route');}
    if(plan.formation&&formation[n.formation?.[0]]!==plan.formation)return exclude('changed');
    // An attempted smoke screen can legitimately fail. Only an unexpected
    // activation contradicts a no-smoke forecast.
    if(n.smoke>0&&!plan.smoke)return exclude('changed');
    const waves=(f.landBases||[]).flatMap(b=>b.targets.filter(t=>t===id).map(()=>b.rid));
    if(waves.length!==(n.airBaseWaves??0)||n.airBaseIds&&waves.sort().join()!==[...n.airBaseIds].sort().join())return exclude('changed');
  }
  result.eligible=true;return result;
}
function describe(row){
  const last=row.nodes?.findLast(n=>n.rank);
  return {...row,rank:last?.rank??null,outcome:outcome(row)};
}
function accumulate(groups,f,{arrived,rank,flagship}){
  const actual={arrival:arrived,sVictory:arrived&&isS(rank),aOrBetter:arrived&&(isS(rank)||rank==='A'),
    bossS:arrived?isS(rank):null,flagship:arrived?flagship:null};
  for(const [metric,value] of Object.entries(actual)){
    const p=f[metric];if(value==null||!probability(p))continue;
    const {area,model}=f,band=Math.min(9,Math.floor(p*10)),key=JSON.stringify([area,model,metric,band]);
    const group=groups.get(key)||{area,model,metric,band,count:0,predicted:0,actual:0};
    group.count++;group.predicted+=p;group.actual+=Number(value);groups.set(key,group);
  }
}
function historyPage(rows,{area,mode,match,rank,from,to,offset=0,limit=20}={}){
  const groups=new Map(),items=[];let eligible=0,matches=0;
  for(const row of rows){
    if(area&&area!==row.area||mode&&mode!==row.mode||match&&match!==row.match||from!=null&&row.at<from||to!=null&&row.at>=to)continue;
    const entry=describe(row);
    if(matched(row))matches++;
    if(entry.outcome.eligible){eligible++;accumulate(groups,row.forecast,entry.outcome);}
    // Rank is an outcome, never a sampling criterion for calibration.
    if(!rank||rank===entry.rank||rank==='S'&&isS(entry.rank))items.push(entry);
  }
  items.sort((a,b)=>b.at-a.at||a.id.localeCompare(b.id));
  const calibration=[...groups.values()].sort((a,b)=>a.area.localeCompare(b.area)||a.model.localeCompare(b.model)||
    a.metric.localeCompare(b.metric)||a.band-b.band);
  for(const row of calibration){row.predicted/=row.count;row.actual/=row.count;row.bias=row.actual-row.predicted;}
  const start=Number.isSafeInteger(offset)&&offset>0?offset:0,size=Number.isSafeInteger(limit)&&limit>0?Math.min(100,limit):20;
  return {items:items.slice(start,start+size),total:items.length,matched:matches,eligible,calibration};
}
module.exports={describe,historyPage};
