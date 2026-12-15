'use strict';
// Offline only. No account files, network, game bridge or shared cache.
// node tools/bench/benchmark-normal-synthetic.cjs [--root <tree>] [--temp <parent>] [--repeat 3] [--threads 6] [--cases 4-4,6-5-quest]
// stdout: one JSON report. Progress goes to stderr. Use the SAME script on both trees.
// variants is search.equipmentVariantsTried (last search only on fallback); gearItems includes BOTH passes.
// bossItems counts scheduled 64-sample seed jobs, not pre-screening or a promise of a usable result.
// Compare simulated/validated and quality (rank, samples, winRate per departure) alongside timings.
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),crypto=require('node:crypto');
const {parseArgs}=require('node:util');
const digest=value=>crypto.createHash('sha256').update(JSON.stringify(value)).digest('hex');
const seed=4026727;

function inventory(load){
  // Empty workbench-shaped store; the only external input is the tree's bundled static catalog.
  const info={basic:{api_level:120},ships:{},equips:{},repairs:[],airbase:[],
    fleets:Array.from({length:4},()=>({api_ship:Array(6).fill(-1),api_mission:[0,0]}))};
  const masters={$ships:{},$equips:{},$missions:{1:{api_use_fuel:0.3,api_use_bull:0}},
    $shipTypes:{},$equipShip:{},$exslotEquips:[],$exslotEquipShips:{},$exslotEquipLimits:{}};
  const store={info,const:masters};
  let state=seed;
  const roll=n=>((state=(Math.imul(state,1664525)+1013904223)>>>0)>>>8)%n;
  // Type, count, slots, HP, armor, fire, torpedo, ASW, LoS, allowed categories, task identities.
  const types=[
    [1,4,[0,0,0],22,35,36,0,94,38,[1,12,14,15],['稲木改二']],
    [2,12,[0,0,0],38,55,69,85,88,50,[1,5,12,14,15,21],['朧改','秋雲改','天霧改二','狭霧改二','涼波改二','浦波改二','吹雪改三','白雪改']],
    [3,5,[0,0,2,2],51,73,78,87,88,74,[1,2,5,10,12,14,15],['鬼怒改二','能代改二']],
    [4,3,[0,0,0],44,64,65,136,78,54,[1,2,5,12,14,15,22]],
    [5,4,[0,0,2,3],58,81,86,82,0,74,[2,5,10,12,13,18],['鳥海改二','青葉改']],
    [6,4,[2,2,6,10],59,82,83,79,0,84,[2,5,10,11,12,13,18,45],['鈴谷改二','最上改二特']],
    [7,4,[24,18,12,6],58,68,56,0,73,79,[6,7,8,9,12,13],['大鷹改二','雲鷹改二']],
    [8,3,[0,0,3,3],89,94,99,0,0,70,[3,10,12,13,18,19],['榛名改二乙','金剛改二丙']],
    [9,3,[0,0,3,5],99,106,128,0,0,72,[3,10,12,13,18,19],['武蔵改二']],
    [10,3,[0,0,5,22,5],98,103,120,0,0,81,[3,10,11,12,13,18,19,45],['大和改二重']],
    [11,4,[34,24,12,9],83,84,65,0,0,96,[6,7,8,9,12,13],['瑞鶴改二甲','翔鶴改二甲']]
  ];
  let id=0;
  for(const [type,count,slots,hp,armor,fire,torpedo,asw,los,allowed,names=[]] of types){
    masters.$shipTypes[type]={api_equip_type:Object.fromEntries(allowed.map(t=>[t,1]))};
    for(let i=0;i<count;i++){
      id++;
      const speed=type===1||type===9||type===10||type===7&&i<2?5:10;
      const pair=n=>[n,n],aa=68+roll(26),name=names[i]||`合成${id}改`;
      masters.$ships[id]={api_id:id,api_name:name,api_yomi:`bench${id}`,api_stype:type,
        api_ctype:type===2&&[6,7].includes(i)?12:0,api_aftershipid:'0',api_slot_num:slots.length,
        api_maxeq:slots.slice(),api_soku:speed,api_leng:type>=8&&type<=10?3:type<=2?1:2,
        api_fuel_max:60,api_bull_max:60,api_houg:pair(fire),api_raig:pair(torpedo),api_tyku:pair(aa),api_souk:pair(armor)};
      info.ships[id]={api_id:id,api_ship_id:id,api_lv:91+roll(35),api_locked:1,api_cond:55,
        api_nowhp:hp,api_maxhp:hp,api_fuel:60,api_bull:60,api_soku:speed,api_slot:slots.map(()=>-1),
        api_onslot:slots.slice(),api_slot_ex:0,api_kyouka:[0,0,0,0,0],api_soukou:pair(armor),api_karyoku:pair(fire),
        api_raisou:pair(torpedo),api_taiku:pair(aa),api_taisen:pair(asw),api_sakuteki:pair(los),
        api_kaihi:pair(76+roll(15)),api_lucky:pair(18+roll(24))};
    }
  }
  let itemId=1000;
  for(const [type,icon,count,name,stats] of [
    [1,16,16,'10cm連装高角砲＋高射装置',{houg:3,tyku:10,houm:1}],
    [2,2,12,'20.3cm(3号)連装砲',{houg:10,tyku:4,houm:1}],
    [3,3,10,'46cm三連装砲',{houg:26,tyku:5,leng:4}],
    [5,5,10,'61cm五連装(酸素)魚雷',{raig:12}],
    [6,6,16,'烈風',{tyku:11}], [7,7,8,'彗星一二型甲',{baku:10,tais:3,saku:1}],
    [8,8,10,'流星改',{raig:13,tais:5,saku:3}], [9,9,4,'彩雲',{saku:9,houm:2}],
    [10,10,8,'零式水上偵察機',{saku:7,tais:2,houm:1}], [11,10,6,'瑞雲',{saku:6,baku:5,tais:4,tyku:2}],
    [12,11,10,'13号対空電探改',{tyku:4,saku:5,houm:2}], [13,11,6,'32号対水上電探',{saku:10,houm:8}],
    [14,18,10,'四式水中聴音機',{tais:12,houm:1}], [15,17,8,'三式爆雷投射機',{tais:8}],
    [18,12,5,'三式弾',{tyku:5}], [19,13,5,'一式徹甲弾',{houg:9,houm:2}],
    [22,5,4,'甲標的 甲型',{raig:12}], [45,43,8,'二式水戦改',{tyku:6,saku:1}]
  ]){
    // Catalog IDs must be in range for combat bonuses to be evaluated; instance IDs are synthetic.
    const master=({1:122,2:50,3:9,5:58,6:22,7:57,8:52,9:54,10:25,11:26,12:106,13:32,14:149,15:44,18:35,19:116,22:41,45:164})[type];
    masters.$equips[master]={api_id:master,api_type:[0,0,type,icon],api_name:name,api_houg:0,api_souk:0,
      api_raig:0,api_baku:0,api_tyku:0,api_tais:0,api_saku:0,api_houm:0,api_houk:0,api_leng:0,
      ...Object.fromEntries(Object.entries(stats).map(([k,v])=>['api_'+k,v]))};
    for(let i=0;i<count;i++)info.equips[++itemId]={api_id:itemId,api_slotitem_id:master,api_level:0,
      ...([6,7,8,9,10,11,45].includes(type)?{api_alv:7}:{})};
  }
  // Enemy air attacks need classification and stats, not owned instances.
  load('data/sortie/enemy_equipment.json').equipment.forEach(({name,equipmentTypeId,iconType,stats},i)=>{
    const k=1501+i;
    masters.$equips[k]={api_id:k,api_name:name,api_type:[0,0,equipmentTypeId,iconType],
      api_baku:stats.bomber||0,api_raig:stats.torpedo||0,api_tyku:stats.antiAir||0};
  });
  // Some enemy formations spell the same radar with a horizontal bar rather than a long vowel.
  for(const [i,name] of ['深海対空レーダー','水上レーダー Mark.I','水上レーダー Mark.II'].entries()){
    const radar=Object.values(masters.$equips).find(e=>e.api_name===name);
    masters.$equips[1999-i]={...radar,api_id:1999-i,api_name:name.replace('ダー','ダ―')};
  }
  return store;
}

function cases(store){
  const ship=name=>Object.values(store.const.$ships).find(m=>m.api_name===name).api_id;
  return [
    ['4-4',null,['By4']],['5-6','gauge3',['B216','B218'],[ship('瑞鶴改二甲')]],['6-5',null,['B143','B182']],
    ['7-4',null,['B179'],[ship('雲鷹改二')]],['7-5','gauge3',['By16'],[ship('青葉改')]]
  ].flatMap(([area,phase,questCodes,fixedShipIds])=>{
    const args={area,...phase?{phase}:{},fleet:1,target:'boss',airGoal:'superiority',
      automaticFilters:{minLevel:0,excludeUnremodeled:false,excludeFatigued:false}};
    return [{name:area,args},{name:area+'-quest',args:{...args,questCodes,...fixedShipIds?{fixedShipIds}:{}}}];
  });
}

function quality(load,store,args,result){
  const {questRequirements,satisfiesQuests}=load('src/recommendation/quest_constraints');
  const {evaluateNormalRoute}=load('src/domain/routes/normal_routes');
  const plans=load('src/domain/routes/route_plans');
  const quests=questRequirements(args.questCodes);
  return result.recommendations.map(row=>{
    const option=result.routeResults.find(r=>r.key===row.routeKey);
    const route=evaluateNormalRoute(store,{area:args.area,phase:args.phase,scheme:row.scheme});
    const {chance,losShortfall}=plans.planningPath(route,row.selectedPath,{allowTentative:false});
    const arrival=plans.adaptiveArrival(route,option)?.arrival||plans.optionPlanning(route,option).chance;
    const target=row.selectedPath.at(-1),plan=row.questPlan;
    const valid=option.status==='available'&&route.targetNodes.includes(target)&&chance.min>0&&losShortfall===0&&
      (args.fixedShipIds||[]).every(id=>row.scheme.ships.some(s=>s.id===id))&&
      satisfiesQuests(store,row.scheme,quests)&&quests.every(q=>q.goals.some(g=>g.kind==='bossWin'&&g.map===args.area&&
        (!g.phase||'gauge'+g.phase===args.phase)&&(!g.node||g.node===target)));
    return {key:row.routeKey,path:row.selectedPath.join('>'),adaptive:!!option.fallback,valid,
      pathProbability:chance.probability,arrival:arrival.probability,airTier:row.scores.airGoalTier,
      fitHash:digest(row.scheme),rank:plan?.rank,winRate:plan?.winRate,arrivalRate:plan?.arrivalRate,
      samples:plan?.samples,comparisons:plan?.comparisons?.length};
  });
}
const sum=(entries,match)=>Object.entries(entries).reduce((s,[k,v])=>s+(match.test(k)?v:0),0);
const median=values=>{
  const sorted=values.slice().sort((a,b)=>a-b),middle=Math.floor(sorted.length/2);
  return (sorted[middle]+sorted[Math.floor((sorted.length-1)/2)])/2;
};
const round=value=>Math.round(value*100)/100;
async function measure(load,store,scenario,settings,temp){
  const {RecommendationWorker}=load('src/infrastructure/workers/recommendation_worker');
  const {summarize}=load('src/shared/performance_trace');
  const cacheDir=fs.mkdtempSync(path.join(temp,'synthetic-normal-'));
  const worker=new RecommendationWorker({cacheDir,getSettings:()=>settings,getDiagnostics:()=>({level:'stages'})});
  const run={};
  try{
    // Keep calculation tables warm for a real re-search; a result hit alone measures no search work.
    for(const mode of ['cold','resultHit','warmCalc']){
      settings.resultCache=mode!=='warmCalc';
      const items={},dispatch={};
      // One completion per yielded batch, including small jobs executed locally. Do not sum intermediate updates.
      const progress=({stage,completed,total})=>{
        if(total>0&&completed===total)items[stage]=(items[stage]||0)+total;
      };
      const start=performance.now();
      const result=await worker.run('recommendNormalFleet',store,scenario.args,progress);
      const wallMs=round(performance.now()-start),profile=worker.lastProfile;
      const {counters,stages,elapsedMs}=summarize(profile);
      const timings=Object.fromEntries(stages.map(r=>[r.name,round(r.ms)]));
      for(const {kind,items:n} of profile.dispatch||[])dispatch[kind]=(dispatch[kind]||0)+n;
      const hit=!!counters['cache.result.hit'];
      if(!profile.implementation||hit!==(mode==='resultHit')||mode==='cold'&&!counters['cache.result.miss'])
        throw Error('Unexpected cache state: '+scenario.name+' '+mode);
      const qualityRows=quality(load,store,scenario.args,result);
      const metrics={wallMs,elapsedMs:round(elapsedMs),gearMs:timings['batch.gear']||0,
        fitMs:round(sum(timings,/^batch\.(gear|path-fit|los-fit|speed-fit|speed-refit|combat|refinement)$/)),
        bossMs:round(sum(timings,/^batch\.boss-/)),gearItems:items.gear||0,
        // Result-cache hits return historic search metadata, not fresh variants.
        variants:hit?0:result.search.equipmentVariantsTried,gearSelected:counters['candidate.gear.selected']||0,
        gearExpanded:counters['candidate.gear.expanded']||0,candidates:counters['candidate.miss']||0,
        bossPilot:items['boss-pilot']||0,bossFinal:items['boss-final']||0,
        bossItems:sum(items,/^boss-(pilot|final|aircraft|dispatch)$/),calcLoaded:sum(counters,/^calculation\..*\.loaded$/),
        recommendations:qualityRows.length,validated:qualityRows.filter(q=>q.valid).length,
        simulated:qualityRows.filter(q=>q.samples>0).length,adaptive:qualityRows.filter(q=>q.adaptive).length};
      run[mode]={metrics,items,dispatch,timings,quality:qualityRows,resultHash:digest(result),implementation:profile.implementation};
    }
  }finally{await worker.dispose();fs.rmSync(cacheDir,{recursive:true,force:true});}
  return run;
}
async function main(){
  const {values}=parseArgs({options:{root:{type:'string'},temp:{type:'string'},cases:{type:'string'},
    repeat:{type:'string',default:'3'},threads:{type:'string',default:'6'}}});
  const root=path.resolve(values.root||path.join(__dirname,'../..')),temp=path.resolve(values.temp||os.tmpdir());
  const load=name=>require(path.join(root,name));
  const threads=Number(values.threads),repeat=Number(values.repeat);
  if(!Number.isInteger(repeat)||repeat<1||!Number.isInteger(threads)||threads<1||threads>8)throw Error('Invalid repeat or threads');
  const store=inventory(load),all=cases(store),selection=values.cases?.split(',')||all.map(c=>c.name);
  const scenarios=all.filter(c=>selection.includes(c.name)).map(c=>({...c,runs:[]}));
  if(!scenarios.length||scenarios.length!==selection.length)throw Error('Expected distinct cases from '+all.map(c=>c.name));
  const settings={threads,resultCache:true,calculationCache:true,cacheLimitMiB:256};
  const report={node:process.version,threads,effectiveThreads:load('src/config/computation_settings').resources(settings).effectiveThreads,
    repeat,seed,inventoryHash:digest(store),ships:Object.keys(store.info.ships).length,equipment:Object.keys(store.info.equips).length,scenarios};
  for(let i=0;i<repeat;i++)for(const scenario of scenarios){
    const run=await measure(load,store,scenario,{...settings},temp);
    scenario.runs.push(run);
    const m=run.cold.metrics;
    console.error(`${scenario.name} ${i+1}/${repeat}: cold ${m.wallMs}, resultHit ${run.resultHit.metrics.wallMs}, warmCalc ${run.warmCalc.metrics.wallMs} ms; valid ${m.validated}/${m.recommendations}, simulated ${m.simulated}, adaptive ${m.adaptive}, fit ${m.variants}, boss ${m.bossItems}`);
  }
  for(const s of scenarios){
    s.medians={};
    for(const mode of Object.keys(s.runs[0]))s.medians[mode]=Object.fromEntries(Object.keys(s.runs[0][mode].metrics)
      .map(key=>[key,round(median(s.runs.map(r=>r[mode].metrics[key])))]));
    const runs=s.runs.flatMap(run=>Object.values(run));
    s.qualityStable=new Set(runs.map(r=>digest(r.quality))).size===1;
    s.resultStable=new Set(runs.map(r=>r.resultHash)).size===1;
    s.success=runs.every(({metrics:m})=>m.validated>0&&m.validated===m.recommendations&&m.simulated===m.recommendations&&
      (!s.args.questCodes||m.adaptive>0));
  }
  report.sameImplementation=new Set(scenarios.flatMap(s=>s.runs.flatMap(run=>Object.values(run).map(r=>r.implementation)))).size===1;
  console.log(JSON.stringify(report,null,2));
  if(!report.sameImplementation||scenarios.some(s=>!s.success))process.exitCode=1;
}
if(require.main===module)main().catch(error=>{console.error(error);process.exitCode=1;});
module.exports={inventory,cases};
