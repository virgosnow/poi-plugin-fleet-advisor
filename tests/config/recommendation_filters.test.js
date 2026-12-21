'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const fs=require('fs'),os=require('os'),path=require('path');
const F=require('../../src/config/recommendation_filters'),fixture=require('../helpers/workbench_fixture');
const {FleetAdvisorService}=require('../../src/application/fleet_advisor_service'),{Controller}=require('../../src/application/controller');
const clean=dir=>{if(!path.resolve(dir).startsWith(path.resolve(os.tmpdir())+path.sep+'paa-filter-'))throw Error('unsafe test cleanup');fs.rmSync(dir,{recursive:true,force:true});};
function source(){
  const s=fixture();
  for(const ship of Object.values(s.info.ships))Object.assign(ship,{api_locked:1,api_nowhp:20,api_maxhp:20});
  s.const.$ships[1].api_aftershipid='2';s.const.$ships[2].api_aftershipid='3';s.const.$ships[3].api_aftershipid='2';
  s.info.ships[4].api_lv=29;s.info.ships[5].api_cond=39;s.info.ships[6].api_nowhp=5;s.info.ships[7].api_locked=0;
  return s;
}
test('target fleet members bypass only the fleet-membership exclusion',()=>{
  const s=source();s.info.fleets[0].api_ship=[2,5];s.info.fleets[1].api_ship=[3];
  for(const kind of ['normal','expedition','practice']){
    const settings={...F.DEFAULTS[kind],excludeFleetShips:true};
    assert.deepEqual(F.evaluator(s,kind,settings,1)(2),[]);
    assert(F.evaluator(s,kind,settings,1)(3).includes('编队内的舰娘'));
    assert.deepEqual(F.evaluator(s,kind,settings,1)(5),['士气低于 40']);
    assert(F.evaluator(s,kind,settings,2)(2).includes('编队内的舰娘'));
    s.info.fleets[0].api_mission=[1,1];
    assert(F.evaluator(s,kind,settings,1)(2).includes('远征中'));
    assert(F.evaluator(s,kind,settings,1)(2).includes('编队内的舰娘'));
    s.info.fleets[0].api_mission=[0,0];
  }
  const W=require('../../src/ui/workbench/workbench_model');
  assert.deepEqual(W.prepareReplacementCandidates(s,{kind:'practice',fleet:1}).find(row=>row.id===2).preferenceReasons,[]);
  assert(W.prepareReplacementCandidates(s,{kind:'practice',fleet:2}).find(row=>row.id===2).preferenceReasons.includes('编队内的舰娘'));
  const {context}=require('../../src/recommendation/context');
  for(const defaultFleet of [1,2]){
    const settings={...F.DEFAULTS[defaultFleet===1?'normal':'expedition'],excludeFleetShips:true};
    const first=context(s,{fleet:1,automaticFilters:settings},defaultFleet);
    const second=context(s,{fleet:2,automaticFilters:settings},defaultFleet);
    assert.equal(first.byId.get(2).available,true);assert.equal(first.byId.get(3).available,false);
    assert.equal(second.byId.get(2).available,false);assert.equal(second.byId.get(3).available,true);
  }
});
test('independent defaults, remodel graph, inclusive level boundary and sortie-specific exclusions',()=>{
  const s=source(),normal=F.evaluator(s,'normal',{minLevel:30,excludeUnremodeled:true}),exp=F.evaluator(s,'expedition');
  assert.equal(F.DEFAULTS.normal.minLevel,1);
  assert.deepEqual(F.evaluator(s,'normal')(1),[]);
  assert.deepEqual(F.evaluator(s,'normal')(4),[]);
  assert.deepEqual(normal(1),['未改造']);assert.deepEqual(normal(2),[]);assert.deepEqual(normal(3),[]);
  assert.deepEqual(normal(4),['等级低于 30']);s.info.ships[4].api_lv=30;assert.deepEqual(normal(4),[]);
  assert.deepEqual(normal(5),['士气低于 40']);assert.deepEqual(normal(6),['大破']);assert.deepEqual(normal(7),['未锁定']);
  assert.deepEqual(exp(1),[]);assert.deepEqual(exp(5),['士气低于 40']);assert.deepEqual(exp(6),['大破']);
  assert.deepEqual(F.evaluator(s,'expedition',{excludeHeavyDamage:false})(6),[]);
  assert.equal(F.normalizeGroup('expedition',{minLevel:5}).excludeHeavyDamage,true,'older saved settings adopt the new default');
  s.info.ships[6].api_nowhp=6;assert.deepEqual(F.evaluator(s,'expedition')(6),['中破']);s.info.ships[6].api_nowhp=5;
  assert.deepEqual(normal(8),[],'no remodel available is eligible');
  s.info.fleets[0].api_ship=[8];assert.deepEqual(F.evaluator(s,'expedition')(8),['编队内的舰娘']);
  assert.deepEqual(F.evaluator(s,'normal')(8),[]);
  s.info.fleets[2]={api_ship:[8],api_mission:[1,1]};s.info.repairs=[{api_ship_id:2}];s.info.ships[3].api_situation=2;
  for(const kind of ['normal','expedition']){
    assert(F.evaluator(s,kind)(8).includes('远征中'));assert(F.evaluator(s,kind)(2).includes('入渠中'));assert(F.evaluator(s,kind)(3).includes('入渠中'));
    const relaxed=F.evaluator(s,kind,{...F.DEFAULTS[kind],excludeExpedition:false,excludeRepairing:false,excludeFleetShips:false});
    assert.deepEqual(relaxed(8),[]);assert.deepEqual(relaxed(2),[]);
  }
});
test('damage exclusion covers moderate and heavy damage without changing the saved switch or manual selection',()=>{
  const s=source(),{context}=require('../../src/recommendation/context');
  for(const kind of ['normal','expedition','practice']){
    const settings={...F.DEFAULTS[kind],minLevel:0,excludeUnremodeled:false,excludeFleetShips:false};
    const evaluate=F.evaluator(s,kind,settings);
    for(const [hp,expected] of [[11,[]],[10,['中破']],[6,['中破']],[5,['大破']],[1,['大破']],[null,[]]]){
      s.info.ships[6].api_nowhp=hp;assert.deepEqual(evaluate(6),expected,`${kind}: HP ${hp}/20`);
    }
    s.info.ships[6].api_nowhp=10;
    assert.deepEqual(F.evaluator(s,kind,{...settings,excludeHeavyDamage:false})(6),[]);
    const options={fleet:kind==='expedition'?2:1,automaticFilters:settings};
    assert.equal(context(s,options,options.fleet).byId.get(6).available,false);
    assert.equal(context(s,{...options,fixedShipIds:[6]},options.fleet).byId.get(6).available,true);
    assert.equal(F.normalizeGroup(kind,{excludeHeavyDamage:false}).excludeHeavyDamage,false);
  }
});
test('fleet search filters automatic choices while manual candidates remain visible with reasons',()=>{
  const s=source(),R=require('../../src/recommendation/index'),W=require('../../src/ui/workbench/workbench_model');
  const automaticFilters={...F.DEFAULTS.normal,minLevel:30,excludeUnremodeled:true};
  const r=R.recommendNormalFleet(s,{area:'1-1',automaticFilters});
  assert(r.recommendations.length);assert(r.recommendations.every(r=>r.scheme.ships.every(s=>[2,3,8].includes(s.id))));
  const fixed=R.recommendNormalFleet(s,{area:'1-1',automaticFilters,fixedShipIds:[1]});
  assert(fixed.recommendations.length);assert(fixed.recommendations.every(r=>r.scheme.ships.some(s=>s.id===1)));
  const slots=[W.entry(s,1)];
  const candidates=W.replacementCandidates(s,slots,0,'','all',{kind:'normal',filters:automaticFilters});
  const eligible=candidates.map(r=>r.id);
  assert(eligible.includes(1),'current explicit ship stays visible');assert(eligible.includes(4));assert(eligible.includes(5));
  assert.deepEqual(candidates.find(r=>r.id===4).preferenceReasons,['等级低于 30']);
  assert.deepEqual(candidates.find(r=>r.id===5).preferenceReasons,['士气低于 40']);
  assert(W.replacementCandidates(s,slots,0,'','all').some(r=>r.id===4),'manual JSON is not filtered');
  s.info.fleets[0].api_ship=[1,2,3];
  const expedition=R.recommendExpeditionFleet(s,{missionId:1,fleet:2});
  assert(expedition.recommendations.length);
  assert(expedition.recommendations.every(r=>r.scheme.ships.every(s=>![1,2,3,6,7].includes(s.id))));
  const fixedExpedition=R.recommendExpeditionFleet(s,{missionId:1,fleet:2,fixedShipIds:[6]});
  assert(fixedExpedition.recommendations.length);assert(fixedExpedition.recommendations.every(r=>r.scheme.ships.some(ship=>ship.id===6)));
  const {context}=require('../../src/recommendation/context');
  assert.equal(context(s,{fleet:2},2).byId.get(6).available,false);
  assert.equal(context(s,{fleet:2,automaticFilters:{excludeHeavyDamage:false}},2).byId.get(6).available,true);
});
test('preferences persist independently, migrate old settings, and roll back on save failure',async()=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'paa-filter-')),store=source();
  let service,restored;
  try{
    fs.writeFileSync(path.join(dir,'mcp-state.json'),JSON.stringify({mcpEnabled:false,httpPort:47615,jobs:[]}));
    const create=()=>new FleetAdvisorService({storageDir:dir,getStore:()=>store,controller:new Controller({getStore:()=>store})});
    service=create();assert.deepEqual(service.getRecommendationFilters(),F.DEFAULTS);
    service.setRecommendationFilters({normal:{allowEquipmentBorrowing:false,minLevel:60,excludeUnremodeled:false},expedition:{allowEquipmentBorrowing:false,excludeHeavyDamage:false}});
    restored=create();assert.equal(restored.getRecommendationFilters().normal.minLevel,60);
    assert.equal(restored.getRecommendationFilters().normal.borrowIdleShips,false);
    for(const allowEquipmentBorrowing of [0,1,null,'false'])assert.throws(()=>restored.setRecommendationFilters({normal:{allowEquipmentBorrowing}}),/无效/);
    assert.equal(F.normalizeGroup('normal',{maxRoutes:2}).borrowIdleShips,true);
    assert(!('maxRoutes' in F.normalizeGroup('normal',{maxRoutes:2})));
    assert.deepEqual(restored.getRecommendationFilters().expedition,{...F.DEFAULTS.expedition,borrowIdleShips:false,excludeHeavyDamage:false});
    for(const allowEquipmentBorrowing of [0,1,null,'false'])assert.throws(()=>restored.setRecommendationFilters({expedition:{allowEquipmentBorrowing}}),/无效/);
    assert.equal(F.normalizeGroup('expedition',{defaultGoal:'success'}).borrowIdleShips,true);
    assert.equal(F.normalizeGroup('expedition',{excludeFirstFleet:true}).excludeFatigued,true);
    assert.equal(F.normalizeGroup('expedition',{excludeFirstFleet:false}).excludeFleetShips,false);
    assert.equal(F.normalizeGroup('practice',{}).borrowFleetShips,false);
    for(const kind of ['expedition','practice']){
      assert.equal(F.normalizeGroup(kind,{allowEquipmentBorrowing:true}).borrowFleetShips,false,'legacy choice does not enable borrowing from fleet ships');
      assert.equal(F.normalizeGroup(kind,{allowEquipmentBorrowing:false}).borrowIdleShips,false);
      assert.equal(F.normalizeGroup(kind,{allowEquipmentBorrowing:true,borrowFleetShips:true}).borrowFleetShips,true,'explicit new selection is preserved');
    }
    assert.equal(F.normalizeGroup('normal',{allowEquipmentBorrowing:true}).borrowFleetShips,true);
    assert(!('defaultGoal' in F.normalizeGroup('expedition',{defaultGoal:'success'})));
    assert.equal(restored.mcpEnabled,false);
    const copy=restored.getRecommendationFilters();copy.normal.minLevel=1;assert.equal(restored.getRecommendationFilters().normal.minLevel,60);
    assert.throws(()=>restored.setRecommendationFilters({normal:{minLevel:-1}}),/无效/);
    assert.throws(()=>restored.setRecommendationFilters({normal:{excludeUnremodeled:'false'}}),/无效/);
    restored.persist=()=>{throw Error('disk unavailable');};
    assert.throws(()=>restored.setRecommendationFilters({normal:{minLevel:80}}),/保存失败/);
    assert.equal(restored.getRecommendationFilters().normal.minLevel,60);
  }finally{await service?.dispose();await restored?.dispose();clean(dir);}
});
test('service injects global preferences into workers and future planning never releases live busy ships',async()=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'paa-filter-')),store=fixture(),before=JSON.stringify(store);
  const service=new FleetAdvisorService({storageDir:dir,getStore:()=>store,controller:new Controller({getStore:()=>store})});
  try{
    const {snapshotId}=service.createSnapshot();
    service.setRecommendationFilters({normal:{minLevel:999}});
    const empty=await service.recommendNormalFleet({snapshotId,area:'1-1',automaticFilters:{minLevel:0}});
    assert.equal(empty.recommendations.length,0);assert.match(empty.reason,/全局排除.*999/);
    assert.equal(empty.selectionFilters.excluded,8);assert.equal(JSON.stringify(store),before);
    service.setRecommendationFilters({normal:{minLevel:0,excludeExpedition:false,excludeRepairing:false}});
    store.info.fleets[2]={api_ship:[2],api_mission:[1,1]};store.info.repairs=[{api_ship_id:3}];
    const busyBefore=JSON.stringify(store),snapshot=service.createSnapshot();
    const result=await service.recommendNormalFleet({snapshotId:snapshot.snapshotId,area:'1-1',fixedShipIds:[2,3]});
    assert(result.recommendations.length);assert(result.recommendations[0].planningOnly);
    assert.throws(()=>service.preview('fleet',result.recommendations[0].scheme),/expedition|远征|repair|修理/);
    assert.equal(JSON.stringify(store),busyBefore);
    service.setRecommendationFilters({expedition:{minLevel:0,excludeExpedition:false,excludeRepairing:false}});
    const expedition=await service.recommendExpeditionFleet({snapshotId:snapshot.snapshotId,missionId:1,fleet:2,fixedShipIds:[2,3]});
    for(const goal of ['success','great']){
      assert(expedition.goals[goal].recommendations.length);
      assert(expedition.goals[goal].recommendations.every(r=>r.planningOnly));
      assert.equal(expedition.goals[goal].snapshotId,snapshot.snapshotId);
      assert.deepEqual(expedition.goals[goal].selectionFilters,expedition.selectionFilters);
    }
    assert.equal(JSON.stringify(store),busyBefore);

  }finally{await service.dispose();clean(dir);}
});

 test('the full catalog reaches the UI and the ordinary stage search ignores legacy route budgets',()=>{
  const P=require('../../src/domain/routes/route_plans'),W=require('../../src/ui/workbench/workbench_model'),R=require('../../src/recommendation/index');
  const store=fixture(),full=P.routeOptions('2-3');assert.equal(full.filter(r=>r.recommend!==false&&!r.fallback).length,5);
  assert.equal(new Set(full.flatMap(P.optionPaths).map(p=>p.join('>'))).size,16,'all physical journeys remain queryable');
  assert.equal(P.recommendedOptions('2-3').filter(r=>!r.fallback).length,5);
  assert.equal(W.mapOverview('2-3').options.filter(r=>!r.fallback).length,5);
  assert.equal(W.mapOverview('2-3','boss',undefined,{maxRoutes:2}).options.filter(r=>!r.fallback).length,5);
  assert.equal(W.mapOverview('2-3').options.filter(r=>r.fallback).length,1);
  assert.equal(W.mapOverview('2-3').profile.routePaths.length,16);
  for(const [area,maxRoutes]of [['1-4',2],['7-2',2]]){
    const result=R.recommendNormalFleet(store,{area,automaticFilters:{maxRoutes}});
    const fallbackSearched=result.routeResults.some(r=>r.fallback);
    const options=P.recommendedOptions(area,'boss',P.currentPhase(area,store),{maxRoutes})
      .filter(r=>!r.saury&&(!r.fallback||fallbackSearched));
    assert.deepEqual(result.routeResults.map(r=>[r.phase,r.groupKey||r.key]),
      P.groupOptions(options).map(([r])=>[r.phase,r.groupKey||r.key]));
    assert(result.routeResults.every(r=>options.some(o=>o.key===r.key)));
    if(fallbackSearched)assert(result.routeResults.filter(r=>!r.fallback).every(r=>r.status!=='available'));
    assert(options.length>maxRoutes);
  }
  assert.equal(P.recommendedOptions('2-3','boss',undefined,{maxRoutes:20}).filter(r=>!r.fallback).length,5);
  assert.equal(P.recommendedOptions('1-1').filter(r=>!r.fallback&&!r.saury).length,4);
 });
test('all stages retain every curated route regardless of progress or old route limits',()=>{
  const P=require('../../src/domain/routes/route_plans'),W=require('../../src/ui/workbench/workbench_model');
  const counts=(area,store,maxRoutes=5,phase)=>Object.fromEntries(
    P.recommendedOptions(area,'boss',phase,{maxRoutes},store).filter(row=>!row.fallback).reduce((groups,row)=>
      groups.set(row.phase,(groups.get(row.phase)||0)+1),new Map()));
  const store={info:{maps:{73:{api_gauge_num:2},56:{api_gauge_num:3}}}};
  assert.deepEqual(counts('7-3',store),{gauge1:3,gauge2:4});
  assert.deepEqual(counts('7-3',store,3),{gauge1:3,gauge2:4});
  assert.deepEqual(counts('7-3',store,1),{gauge1:3,gauge2:4});
  assert.deepEqual(counts('5-6',store),{gauge1:3,gauge2:4,gauge3:6});
  assert.deepEqual(counts('5-6',store,1),{gauge1:3,gauge2:4,gauge3:6});
  store.info.maps[56].api_gauge_num=2;
  assert.deepEqual(counts('5-6',store),{gauge1:3,gauge2:4,gauge3:6});
  store.info.maps[75]={api_gauge_num:2};
  assert.deepEqual(counts('7-5',store),{gauge1:5,gauge2:5,gauge3:5});
  assert.deepEqual(counts('7-3',store,3,'gauge2'),{gauge2:4},'explicit phase still selects only that stage');
  for(const value of [undefined,null,0,9,1.5]){
    store.info.maps[73].api_gauge_num=value;
    assert.deepEqual(counts('7-3',store),{gauge1:3,gauge2:4},'unknown progress must not hide stages');
  }
  store.info.maps[73].api_gauge_num=2;
  assert.deepEqual(W.mapOverview('7-3','boss',undefined,{maxRoutes:3},store).options,
    P.recommendedOptions('7-3','boss',undefined,{maxRoutes:3},store));
});
test('snapshot worker searches only the observed phase while the UI retains the full catalog',async()=>{
  const store=fixture(),P=require('../../src/domain/routes/route_plans');
  store.info.maps={72:{api_gauge_num:2}};
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'paa-filter-'));
  const service=new FleetAdvisorService({storageDir:dir,getStore:()=>store,controller:new Controller({getStore:()=>store})});
  try{
    const {snapshotId}=service.createSnapshot();
    const result=await service.recommendNormalFleet({snapshotId,area:'7-2',});
    const catalog=P.recommendedOptions('7-2','boss','gauge2');
    assert.deepEqual(result.routeResults.map(r=>[r.phase,r.groupKey||r.key]),
      P.groupOptions(catalog).map(([r])=>[r.phase,r.groupKey||r.key]));
    assert.equal(catalog.filter(r=>!r.fallback).length,4);
    assert.equal(result.routeResults.filter(r=>r.phase==='gauge2'&&!r.fallback).length,3);
    assert.equal(result.routeResults.filter(r=>r.phase==='gauge2'&&r.fallback).length,1);
    assert.equal(result.routeResults.filter(r=>r.phase==='gauge1').length,0);
    assert.deepEqual(require('../../src/ui/workbench/workbench_model').mapOverview('7-2','boss',undefined,undefined,store).profile.targetNodes,['M']);
  }finally{await service.dispose();clean(dir);}
});
 test('settings expose independent borrowing controls for all three activities',()=>{
  const React={createElement:(type,props,...children)=>({type,props:props||{},children:children.flat()})};
  let changed;const view=require('../../src/ui/settings/recommendation_settings')(React),props={value:F.normalize(),onChange:value=>{changed=value;},disabled:false},tree=view(props);
  const nodes=n=>n&&typeof n==='object'?[n,...n.children.flatMap(nodes)]:[];
  assert(!nodes(tree).some(n=>n.props['aria-label']==='推荐路线上限'));
  const borrowing=nodes(tree).find(n=>n.props['aria-label']==='出击装备借用');
  assert.equal(borrowing.props.role,'group');
  const inputs=group=>nodes(group).filter(n=>n.type==='input');
  assert.deepEqual(inputs(borrowing).map(n=>n.props.checked),[true,true]);
  inputs(borrowing)[0].props.onChange({target:{checked:false}});assert.equal(changed.normal.borrowIdleShips,false);
  assert.deepEqual(changed.expedition,F.DEFAULTS.expedition);
  const expeditionBorrowing=nodes(tree).find(n=>n.props['aria-label']==='远征装备借用');
  assert.equal(expeditionBorrowing.props.role,'group');
  assert.deepEqual(inputs(expeditionBorrowing).map(n=>n.props.checked),[true,false]);
  changed=undefined;inputs(expeditionBorrowing)[1].props.onChange({target:{checked:true}});
  assert.equal(changed.expedition.borrowFleetShips,true);assert.deepEqual(changed.normal,F.DEFAULTS.normal);
  const practiceBorrowing=nodes(tree).find(n=>n.props['aria-label']==='演习装备借用');
  assert.deepEqual(inputs(practiceBorrowing).map(n=>n.props.checked),[true,false]);
  assert(!nodes(tree).some(n=>n.props['aria-label']==='远征默认目标'));
  const helps=nodes(tree).filter(n=>n.props['data-tooltip']);
  assert.deepEqual(helps.map(n=>n.props['aria-label']),['出击设置说明','远征设置说明','演习设置说明']);
  const damaged=nodes(tree).find(n=>n.props['aria-label']==='远征设置：排除中大破舰');
  assert.equal(damaged.props.checked,true);damaged.props.onChange({target:{checked:false}});assert.equal(changed.expedition.excludeHeavyDamage,false);
  assert(helps.every(n=>n.type==='button'&&n.props.className==='paa-settings-help'));
  assert(nodes(tree).filter(n=>n.props.className==='paa-selection-options').every(n=>!nodes(n).some(c=>c.props.className==='paa-settings-help')),'individual filters have no question marks');
  changed=undefined;
  const disabledGoal=nodes(view({...props,disabled:true})).find(n=>n.props['aria-label']==='远征装备借用');
  assert(inputs(disabledGoal).every(n=>n.props.disabled));
  const disabledBorrowing=nodes(view({...props,disabled:true})).find(n=>n.props['aria-label']==='出击装备借用');
  assert(inputs(disabledBorrowing).every(n=>n.props.disabled));
  const strings=nodes(tree).flatMap(n=>n.children.filter(c=>typeof c==='string'));
  assert.equal(strings.filter(s=>s==='排除以下舰娘').length,3);
  assert.equal(strings.filter(s=>s==='中大破').length,3);
  assert(!strings.some(s=>/^排除.*舰$/.test(s)));assert.equal(strings.filter(s=>s==='编队内的舰娘').length,3);
  assert.equal(strings.filter(s=>s==='疲劳（士气 < 40）').length,3);
  for(const [title,checked] of [['出击设置',false],['远征设置',true],['演习设置',true]]){
    const filter=nodes(tree).find(n=>n.props['aria-label']===title+'：排除编队内的舰娘');
    assert.equal(filter.props.checked,checked);
  }
  assert.equal(nodes(tree).filter(n=>n.props.className?.includes('paa-selection-ship-filter')).length,3);
 });

test('fleet exclusion covers four fleets, leaves manual ships intact, and never changes borrowing permissions',()=>{
  const s=source();s.info.fleets.forEach((fleet,i)=>{fleet.api_ship=[i+1];fleet.api_mission=[0,0];});
  const {context}=require('../../src/recommendation/context');
  for(const kind of ['normal','expedition','practice']){
    const settings={...F.DEFAULTS[kind],minLevel:0,excludeUnremodeled:false,excludeFatigued:false,excludeHeavyDamage:false,excludeUnlocked:false};
    const evalShip=F.evaluator(s,kind,settings);
    for(let id=1;id<=4;id++)assert.equal(evalShip(id).includes('编队内的舰娘'),kind!=='normal');
    assert(!evalShip(8).includes('编队内的舰娘'));
    const selection=context(s,{fleet:kind==='expedition'?2:1,automaticFilters:settings,fixedShipIds:[2]},kind==='expedition'?2:1);
    assert(selection.byId.get(2).available,'explicitly selected ships bypass the automatic filter');
    if(kind!=='normal')assert.equal(selection.byId.get(3).available,false);
    assert.equal(F.normalizeGroup(kind,{...settings,borrowFleetShips:true}).excludeFleetShips,settings.excludeFleetShips);
    assert.equal(F.normalizeGroup(kind,{...settings,excludeFleetShips:!settings.excludeFleetShips}).borrowFleetShips,settings.borrowFleetShips);
  }
  assert.equal(F.normalizeGroup('expedition',{excludeFirstFleet:false}).excludeFleetShips,false);
  assert.equal(F.normalizeGroup('expedition',{excludeFirstFleet:false,excludeFleetShips:true}).excludeFleetShips,true);
});

test('routing ship warnings distinguish ownership, filters, alternatives and manual overrides',()=>{
  const s=source(),settings={...F.DEFAULTS.normal,minLevel:30,excludeUnremodeled:true};
  s.const.$ships[1].api_name='神風';s.const.$ships[2].api_name='羽黒改二';
  const makeContext=()=>({excluded:[],byId:new Map(Object.entries(s.info.ships).map(([id,ship])=>{
    const master=s.const.$ships[ship.api_ship_id];return [Number(id),{id:Number(id),ship,master,name:master.api_name,level:ship.api_lv,available:!F.evaluator(s,'normal',settings)(id).length}];}))});
  const ctx=makeContext(),requirement=[{from:'G',to:'P',alternatives:[[{prefixes:['羽黒'],min:1},{prefixes:['神風'],min:1}]]}];
  let warnings=F.shipRequirementWarnings(s,requirement,ctx,settings);
  assert.equal(warnings.length,1);assert.match(warnings[0],/神風 Lv.50 已持有.*出击设置「未改造」/);
  assert(!warnings[0].includes('羽黒改二'),'do not report a usable routing ship as missing');
  assert.deepEqual(F.shipRequirementWarnings(s,requirement,ctx,settings,{compact:true}),['G → P：神風 Lv.50（未改造，已排除）']);
  ctx.byId.delete(1);warnings=F.shipRequirementWarnings(s,requirement,ctx,settings);
  assert.match(warnings[0],/神風：未持有/);
  ctx.byId=makeContext().byId;ctx.byId.get(1).available=true;
  assert.deepEqual(F.shipRequirementWarnings(s,requirement,ctx,settings),[],'manual inclusion overrides automatic preferences');
  ctx.byId.get(1).available=false;
  const alternatives=[{from:'A',to:'C',alternatives:[[{prefixes:['神風'],min:1}],[{prefixes:['羽黒'],min:1}]]}];
  assert.deepEqual(F.shipRequirementWarnings(s,alternatives,ctx,settings),[],'an available alternative prevents a mandatory-ship claim');
  const choice=[{from:'A',to:'C',alternatives:[[{prefixes:['神風','羽黒'],min:1}]]}];
  assert.deepEqual(F.shipRequirementWarnings(s,choice,ctx,settings),[]);
  // Report every active setting, not just the first one, and explicit exclusions.
  Object.assign(s.info.ships[1],{api_lv:1,api_cond:1,api_locked:0,api_nowhp:1});
  s.info.fleets[2].api_ship=[1];s.info.fleets[2].api_mission=[1,1];s.info.repairs=[{api_ship_id:1}];
  ctx.excluded=[1];warnings=F.shipRequirementWarnings(s,requirement,ctx,settings);
  for(const reason of ['等级低于 30','未改造','士气低于 40','未锁定','大破','远征中','入渠中','手动排除'])assert(warnings[0].includes(reason));
});

test('named routing counts do not count duplicate instances as different ships',()=>{
  const s=source(),ctx={excluded:[],byId:new Map()};
  for(const id of [1,2])ctx.byId.set(id,{id,ship:s.info.ships[id],master:{api_yomi:'かみかぜ'},name:'神風',level:50,available:true});
  const requirements=[{from:'G',to:'P',alternatives:[[{prefixes:['神風','羽黒'],min:2}]]}];
  const warnings=F.shipRequirementWarnings(s,requirements,ctx,F.DEFAULTS.normal);
  assert.match(warnings[0],/可用 1\/2/);assert.match(warnings[0],/羽黒：未持有/);
});

test('routing warnings distinguish settings from busy ships without repeating the same reason',()=>{
  const s=source();s.const.$ships[1].api_name='神風';
  s.info.fleets[2]={api_ship:[1],api_mission:[1,1]};s.info.repairs=[{api_ship_id:1}];
  const ship=s.info.ships[1],row={id:1,ship,master:s.const.$ships[1],name:'神風',level:ship.api_lv,available:false};
  const ctx={excluded:[],byId:new Map([[1,row]])};
  const requirements=[{from:'A',to:'B',alternatives:[[{prefixes:['神風'],min:1}]]}];
  const full=F.shipRequirementWarnings(s,requirements,ctx,F.DEFAULTS.normal)[0];
  const compact=F.shipRequirementWarnings(s,requirements,ctx,F.DEFAULTS.normal,{compact:true})[0];
  assert.equal((full.match(/远征中/g)||[]).length,1);
  assert.equal((full.match(/入渠中/g)||[]).length,1);
  assert.match(full,/出击设置「远征中」/);
  assert.match(compact,/远征中、入渠中/);
  const relaxed={...F.DEFAULTS.normal,excludeExpedition:false,excludeRepairing:false};
  const unavailable=F.shipRequirementWarnings(s,requirements,ctx,relaxed)[0];
  assert.match(unavailable,/远征中，当前不能编入/);
  assert.match(unavailable,/入渠中，当前不能编入/);
});
