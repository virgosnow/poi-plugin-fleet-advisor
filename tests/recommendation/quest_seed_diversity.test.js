'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const fixture=require('../helpers/workbench_fixture');
const {context,schemeOf}=require('../../src/recommendation/context');
const {questRequirements,questSeeds,questRouteSeeds,createQuestPrecheck,createQuestChecker,routeCoverageAnchors}=require('../../src/recommendation/quest_constraints');
const {recommendedOptions,optionPlanning}=require('../../src/domain/routes/route_plans');
const {evaluateSearchRoute}=require('../../src/domain/routes/normal_routes');

function roster(types,names=[]){
  const store=fixture(),ship=store.info.ships[1],master=store.const.$ships[1];
  store.info.ships={};store.const.$ships={};
  types.forEach((type,index)=>{
    const id=index+1;
    store.const.$ships[id]={...structuredClone(master),api_id:id,api_stype:type,api_name:names[index]||`测试舰${id}`};
    store.info.ships[id]={...structuredClone(ship),api_id:id,api_ship_id:id,api_lv:150-id};
  });
  return store;
}
const repeatTypes=(types,length)=>Array.from({length},(_,i)=>types[i%types.length]);
const fallback=args=>recommendedOptions(args.area,'boss',args.phase).filter(route=>route.fallback);
const six=seeds=>seeds.filter(rows=>rows.length===6);
const ids=rows=>rows.map(row=>row.id);
const structures=seeds=>new Set(seeds.map(rows=>rows.map(row=>row.stype).sort().join(','))).size;
const escortKey=rows=>[rows[0].id,...ids(rows.slice(1)).sort()].join(',');

test('4-4 B94 ranks before the cutoff and broadens hull mixes, flagships and roles within the seed budget',()=>{
  const store=roster(repeatTypes([11,18,7,16,9,8,2,3,4,5,6,1],60));
  store.const.$ships[52].api_maxeq=[40,40];
  store.info.ships[56].api_taisen=[120,120];
  store.info.ships[57].api_raisou=[150,150];
  store.info.ships[53].api_karyoku=[160,160];
  const before=structuredClone(store),args={area:'4-4',fleet:1},ctx=context(store,args,1,true);
  const quests=questRequirements(['B94']),routes=fallback(args),matches=createQuestChecker(store,quests);
  // No route hints: exercise the original acquisition order shared with practice/expedition.
  const baseline=six(questSeeds(store,ctx,args,quests));
  let reads=0;
  const counted={get fleet(){reads++;return quests[0].fleet;}};
  const seeds=six(questSeeds(store,ctx,args,[counted],{routes}));
  assert(reads<128,`equivalent compositions must share static checks, got ${reads} rule reads`);
  assert(seeds.length<=24+routeCoverageAnchors(args.area,routes).length);
  assert.deepEqual(ids(seeds[0]).sort(),[1,2,3,4,5,6],'strongest legal six rank first');
  assert(structures(seeds)>structures(baseline));
  assert(new Set(seeds.map(rows=>rows[0].id)).size>=3);
  assert.equal(new Set(seeds.map(escortKey)).size,seeds.length,'reordered free escorts do not consume the quota');
  for(const id of [52,56,57,53])assert(seeds.some(rows=>ids(rows).includes(id)),`missing role specialist ${id}`);
  assert(seeds.every(rows=>matches(schemeOf(1,rows))));
  const combat=six(questSeeds(store,ctx,args,quests,{routes,rankPower:row=>row.id}));
  assert.deepEqual(ids(combat[0]).sort(),[52,56,57,58,59,60],'a different supplied ranking reaches the front');
  assert.deepEqual(store,before);
});

test('7-3 B157 retains both low-ranked routing names beyond the same-type cutoff',()=>{
  const store=roster([2,2,2,2,2,5,...repeatTypes([2,5,11,8,9,18,3,4,16],54)],
    ['秋雲改二','夕雲改二','巻雲改二','風雲改二','神風改','羽黒改二']);
  for(let id=1;id<=6;id++)store.info.ships[id].api_lv=65-id;
  const args={fleet:1,area:'7-3',phase:'gauge2'},ctx=context(store,args,1,true),routes=fallback(args);
  const quests=questRequirements(['B157']),pair=rows=>[5,6].every(id=>ids(rows).includes(id));
  assert(!questSeeds(store,ctx,args,quests).some(pair));
  const rows=questSeeds(store,ctx,args,quests,{routes}).find(pair);
  assert(rows,'the two routing hulls must be retained together, not just independently');
  const scheme=schemeOf(1,rows);
  assert(createQuestChecker(store,quests)(scheme));
  const path=optionPlanning(evaluateSearchRoute(store,{...args,scheme}),routes[0]);
  assert.equal(path.nodes.at(-1),'P');assert.equal(path.chance.probability,1);
});

test('5-4 Bq13 ranks free destroyers by strength with a movable or last-slot 由良改二偵',()=>{
  const store=roster([3,3,4,6,2,2,2,2,2,2],['夕張改二特','由良改二偵','北上改二','最上改二特',
    '望月改','弥生改','雪風改','時雨改二','秋月改','朝潮改二丁']);
  const levels=[96,94,99,96,61,69,98,97,84,95];
  levels.forEach((level,i)=>{store.info.ships[i+1].api_lv=level;});
  const quests=questRequirements(['Bq13']),matches=createQuestChecker(store,quests);
  const templates=[[[3],[4],[6],[2],[2],[3]]];
  for(const holdPosition of [true,false]){
    const args={fleet:1,area:'5-4',fixedShipIds:[1,2],heldSlots:[{id:1,pin:true},null,null,null,null,{id:2,pin:true,holdPosition}]};
    const ctx=context(store,args,1,true);
    const rows=six(questSeeds(store,ctx,args,quests,{routes:fallback(args),templates}))
      .filter(group=>group.some(r=>r.stype===4)&&group.some(r=>r.stype===6)&&group.filter(r=>r.stype===2).length===2);
    assert(rows.length);
    assert.deepEqual(ids(rows[0]).sort(),[1,2,3,4,7,8]);
    assert(rows.every(group=>group[0].id===1&&(!holdPosition||group[5].id===2)&&matches(schemeOf(1,group))));
  }
});

test('Bq13 retains both branches through a one-entry beam and fills them with route-compatible escorts',()=>{
  const store=roster([3,3,2,2,2,2,10,18,17,3,3,2,2],['夕張改二特','由良改二偵','望月改','卯月改','綾波改二','朝潮改二丁']);
  // Master IDs 1 and 2 are themselves two of the qualifying destroyers.
  for(const [id,mid] of [[1,623],[2,750]]){
    store.info.ships[id].api_ship_id=mid;
    store.const.$ships[mid]={...store.const.$ships[id],api_id:mid};
    delete store.const.$ships[id];
  }
  const args={area:'6-4',fleet:1},ctx=context(store,args,1,true);
  const quests=questRequirements(['Bq13']),matches=createQuestChecker(store,quests),cores=new Map();
  const routes=recommendedOptions('6-4').filter(r=>['6-4-06','6-4-07'].includes(r.id));
  questSeeds(store,ctx,args,quests,{limit:1,routes,cores});
  assert.deepEqual([...cores.values()].map(ids),[[1,2],[1,3,4]]);
  const hulls=[[10,7,8,9,12,13],[10,11,7,8,5,6]].map(fleet=>fleet.map(id=>ctx.byId.get(id)));
  const filled=questRouteSeeds(cores.values(),hulls,2);
  assert.deepEqual(filled.map(ids),[[1,2,7,8,5,6],[1,3,4,7,8,9]]);
  assert(filled.every(rows=>matches(schemeOf(1,rows))));
  assert.equal(questRouteSeeds(cores.values(),hulls,1).length,1);
  assert.deepEqual(questRouteSeeds(cores.values(),[hulls[1],hulls[1]]).map(ids),[[1,2,7,8,5,6],[1,3,4,10,7,8]]);
});

test('B102 protects both eligible first-pair orders, explicit positions and distinct escort sets across templates',()=>{
  const store=roster([10,10,3,2,2,...repeatTypes([7,8,9,11,18,6,4,5],32)],['伊勢改二','日向改二']);
  const args={fleet:1,area:'2-5',fixedShipIds:[4],heldSlots:[null,null,null,{id:4,pin:true}]};
  const quests=questRequirements(['B102']),ctx=context(store,args,1,true),routes=fallback(args);
  const templates=[[[10],[10],[3],[2],[2],[7,8,9,11,18,6,4,5]]];
  const seeds=six(questSeeds(store,ctx,args,quests,{routes,templates}));
  assert.deepEqual(new Set(seeds.map(rows=>ids(rows.slice(0,2)).join(','))),new Set(['1,2','2,1']));
  const matches=createQuestChecker(store,quests);
  assert(seeds.every(rows=>rows[3].id===4&&matches(schemeOf(1,rows))));
  assert.equal(new Set(seeds.map(escortKey)).size,seeds.length);
});

test('By16 preserves each qualifying second ship but collapses permutations of the remaining free escorts',()=>{
  const store=roster(Array(6).fill(2),['吹雪改三','白雪改','初雪改','深雪改']);
  for(let id=1;id<=6;id++)store.const.$ships[id].api_ctype=id<=4?12:1;
  const args={fleet:1,area:'5-1',fixedShipIds:[1,2,3,4,5,6],heldSlots:[null,null,null,null,{id:5,pin:true}]};
  const ctx=context(store,args,1,true),quests=questRequirements(['By16']),matches=createQuestChecker(store,quests);
  const seeds=questSeeds(store,ctx,args,quests,{routes:fallback(args)});
  assert.deepEqual(seeds.map(rows=>rows[1].id).sort(),[2,3,4]);
  assert(seeds.every(rows=>rows[0].id===1&&rows[4].id===5&&matches(schemeOf(1,rows))));
});

test('B86 static equivalence still rejects duplicate remodel families, overlapping roles and the forbidden fifth destroyer',()=>{
  const store=roster([3,2,2,2,2,2,5,5],['鬼怒改二','浦波改']);
  // Give two otherwise interchangeable free choices different family conflicts.
  store.const.$ships[2].api_aftershipid=7;
  const args={fleet:1,area:'2-2',automaticFilters:{minLevel:0,excludeUnremodeled:false,excludeFatigued:false}};
  const quests=questRequirements(['B86']),ctx=context(store,args,1,true),routes=fallback(args);
  const seeds=questSeeds(store,ctx,args,quests,{routes}),matches=createQuestChecker(store,quests);
  assert(seeds.some(rows=>rows.length===5));assert(seeds.some(rows=>ids(rows).includes(8)));
  assert(seeds.every(rows=>!ids(rows).includes(7)&&rows.filter(row=>row.stype===2).length===4&&matches(schemeOf(1,rows))));
});

test('B11 leaves a speed-dependent sixth role open until fitting, but requires a confirmed final speed',()=>{
  const store=roster([5,5,5,5,3,9],['古鷹','加古','青葉','鳥海','天龍','長門改二']);
  store.const.$ships[6].api_soku=store.info.ships[6].api_soku=5;
  store.info.equips[301]={api_slotitem_id:33,api_level:0};
  store.info.equips[302]={api_slotitem_id:34,api_level:0};
  const args={fleet:1,area:'1-3'},ctx=context(store,args,1,true),routes=fallback(args);
  const quests=questRequirements(['B11']),strict=createQuestChecker(store,quests);
  assert.deepEqual(questSeeds(store,ctx,args,quests),[],'non-route consumers still require the original full check');
  const [rows]=questSeeds(store,ctx,args,quests,{routes});
  assert(rows);const scheme=schemeOf(1,rows);
  assert(createQuestPrecheck(store,quests)(scheme));assert(!strict(scheme));
  const sixth=scheme.ships.find(ship=>ship.id===6);
  sixth.slots=[301,302];assert(strict(scheme));
  sixth.slots=[301,-1];assert(!strict(scheme),'cached prechecks cannot approve a later loadout');
});

test('B99 can seed both maps with 陸奥改二 in second position and keeps deck and order mandatory',()=>{
  const store=roster([2,2,9,9,11,7],['吹雪改','白雪改','陸奥改二','長門改二','赤城改','瑞鳳改']);
  for(const [id,mid] of [[3,573],[4,541]]){
    store.const.$ships[mid]={...store.const.$ships[id],api_id:mid};
    delete store.const.$ships[id];store.info.ships[id].api_ship_id=mid;
  }
  store.const.$ships[276]={api_id:276,api_name:'陸奥改',api_aftershipid:'573'};
  const quests=questRequirements(['B99']),check=createQuestChecker(store,quests),pre=createQuestPrecheck(store,quests);
  for(const area of ['4-5','5-5']){
    const args={fleet:1,area},ctx=context(store,args,1,true);
    const seeds=six(questSeeds(store,ctx,args,quests,{routes:fallback(args)}));
    assert(seeds.length,area);
    const plan=schemeOf(1,seeds[0]);
    assert.deepEqual(plan.ships.slice(0,2).map(row=>row.id),[4,3]);
    assert(pre(plan)&&check(plan));
    assert(!check({...plan,fleet:2}));
    assert(!check({...plan,ships:[plan.ships[1],plan.ships[0],...plan.ships.slice(2)]}));
  }
});
