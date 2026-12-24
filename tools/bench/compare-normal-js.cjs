'use strict';
// node tools/bench/compare-normal-js.cjs --baseline <old tree> --synthetic --output <new file>
// Or --source <trusted local capture module> instead of --synthetic. Never export identities.
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {parseArgs,isDeepStrictEqual:equal}=require('node:util');
const root=path.resolve(__dirname,'../..');
const round=n=>Math.round(n*100)/100;

function scenarios(only){
  const {maps}=require('../../data/normal_route_guides.json');
  const all=Object.entries(maps).filter(([key,m])=>key==='1-6'||m.target==='boss')
    .map(([key,{target,phase}])=>({key,area:key.split(':')[0],target,phase}));
  if(!only)return all;
  const keys=only.split(',');
  if(keys.some(k=>!all.some(q=>q.area===k||q.key===k)))throw Error('Unknown map');
  return all.filter(q=>keys.includes(q.area)||keys.includes(q.key));
}

function selection({selectedRouteKey,recommendations}){
  const rows=fn=>recommendations.map(fn);
  return {selected:selectedRouteKey,routes:rows(r=>[r.routeKey,r.selectedPath]),
    ships:rows(r=>r.scheme.ships.map(s=>s.id)),equipment:rows(r=>r.scheme.ships.map(s=>[s.slots,s.ex])),
    bases:rows(r=>[r.landBases,r.awaitingDispatch]),outcome:rows(({questPlan:p,combat:c,rates})=>[p?.rank,p?.winRate,p?.arrivalRate,p?.samples,
      c?.status,c?.reasonCode,c?.refinementTimedOut,c?.diagnostics?.journeys?.samples??c?.samples,rates])};
}

async function measure(tree,input,q,threads,warm){
  const load=name=>require(path.join(tree,'src',name));
  const {Controller}=load('application/controller'),{FleetAdvisorService}=load('application/fleet_advisor_service');
  const {summarize}=load('shared/performance_trace');
  if(load('config/computation_settings').resources({threads}).effectiveThreads!==threads)throw Error('Unavailable thread count');
  const getStore=()=>input.store,controller=new Controller({getStore});
  const storageDir=fs.mkdtempSync(path.join(os.tmpdir(),'fa-compare-'));
  let service,profile;
  try{
    service=new FleetAdvisorService({controller,getStore,storageDir,eventTarget:null});
    await service.cacheReady;
    service.recommendationFilters=input.filters;service.sauryUiEnabled=input.saury;
    service.recommendations.getDiagnostics=()=>({level:'stages'});
    service.recommendations.onProfile=report=>{if(report.method==='recommendNormalFleet')profile=summarize(report);};
    const timings={};let reference;
    for(const mode of warm?['cold','hit','recompute']:['cold']){
      profile=null;
      service.computationSettings={...input.settings,threads,resultCache:mode!=='recompute',calculationCache:true};
      const start=performance.now(),{snapshotId}=service.createSnapshot();
      const result=await service.recommendNormalWithCombat({snapshotId,area:q.area,phase:q.phase||undefined,
        target:q.target,fleet:1,airGoal:'superiority',fixedShipIds:[],excludedShipIds:[],heldSlots:[]});
      const rows=result.recommendations;
      let invalid=0;
      for(const row of rows)try{controller.preview('fleet',row.scheme);}catch{invalid++;}
      const ms=round(performance.now()-start),{stages,counters}=profile;
      const state={cold:'miss',hit:'hit',recompute:'disabled'}[mode];
      if(!counters['cache.result.'+state])throw Error('Unexpected cache state');
      const selected=selection(result);
      reference??=selected;
      const stage=prefix=>round(stages.reduce((t,r)=>t+(r.name.startsWith(prefix)?r.ms:0),0));
      timings[mode]={ms,count:rows.length,invalid,timeouts:rows.filter(({combat:c})=>c?.reasonCode==='timeBudgetExceeded'||c?.refinementTimedOut).length,
        seeds:stage('batch.seeds'),gear:stage('batch.gear'),boss:stage('batch.boss-'),assessment:stage('batch.assessment'),
        tableHits:counters['loadout.table.hit']||0,tableMisses:counters['loadout.table.miss']||0,
        savedScores:counters['calculation.loadoutScores.loaded']||0,same:equal(reference,selected)};
    }
    return {reference,timings};
  }finally{
    try{await service?.dispose();}finally{fs.rmSync(storageDir,{recursive:true,force:true});}
  }
}

function summary(rows){
  const times=rows.map(r=>r.ms).sort((a,b)=>a-b),n=times.length;
  const total=key=>round(rows.reduce((acc,row)=>acc+row[key],0));
  return {runs:n,ms:total('ms'),medianMs:round((times[Math.floor((n-1)/2)]+times[Math.floor(n/2)])/2),
    p90Ms:times[Math.ceil(n*.9)-1],maxMs:times[n-1],count:total('count'),invalid:total('invalid'),timeouts:total('timeouts'),
    tableHits:total('tableHits'),tableMisses:total('tableMisses')};
}

async function main(){
  const text={type:'string'},flag={type:'boolean'};
  const {values:v}=parseArgs({options:{baseline:text,source:text,synthetic:flag,output:text,only:text,repeat:text,threads:text,warm:flag}});
  const repeat=Number(v.repeat??1),threads=Number(v.threads??6);
  if(!v.baseline||!v.output||!!v.source===!!v.synthetic||!Number.isInteger(repeat)||repeat<1||repeat>10||
    !Number.isInteger(threads)||threads<1||threads>8||v.source&&!path.isAbsolute(v.source))throw Error('Invalid options');
  const trees={old:path.resolve(v.baseline),current:root},cases=scenarios(v.only);
  if(trees.old===root)throw Error('Use a separate baseline tree');
  const input=v.source?await require(v.source).capture():{
    store:require('./benchmark-normal-synthetic.cjs').inventory(name=>require(path.join(root,name))),
    settings:require('../../src/config/computation_settings').normalize(),filters:require('../../src/config/recommendation_filters').normalize(),saury:false};
  const unchanged=structuredClone(input.store),fd=fs.openSync(v.output,'wx',0o600),report=[];
  try{
    for(let i=0;i<repeat;i++)for(const [j,q] of cases.entries()){
      const order=(i+j)%2?['current','old']:['old','current'];
      const line={key:q.key,round:i,threads,order},results={};
      for(const name of order){
        const {reference,timings}=await measure(trees[name],input,q,threads,v.warm);
        if(!equal(input.store,unchanged))throw Error('Input mutated');
        line[name]=timings;results[name]=reference;
        if(Object.values(timings).some(r=>r.invalid||r.timeouts||!r.same))process.exitCode=1;
      }
      line.differences=Object.keys(results.old).filter(k=>!equal(results.old[k],results.current[k]));
      if(line.differences.length)process.exitCode=1;
      report.push(line);fs.writeFileSync(fd,JSON.stringify(line)+'\n');
      console.error(q.key,i+1,line.old.cold.ms,line.current.cold.ms,'ms',line.differences.join(',')||'equal');
    }
  }finally{fs.closeSync(fd);}
  for(const mode of Object.keys(report[0].old))console.log(mode,JSON.stringify({
    old:summary(report.map(r=>r.old[mode])),current:summary(report.map(r=>r.current[mode])),
    faster:report.filter(r=>r.current[mode].ms<r.old[mode].ms).length,differing:report.filter(r=>r.differences.length).length}));
}
if(require.main===module)main().catch(error=>{
  // Service exceptions may contain private inputs. Only print source locations.
  console.error('JS comparison failed',error.code||error.name,error.stack?.split('\n').filter(s=>/^ +at /.test(s)).slice(0,3));process.exitCode=1;
});
