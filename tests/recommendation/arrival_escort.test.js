'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {recommendNormalFleetParallel,recommendNormalEquipment}=require('../../src/recommendation/normal');
const {availableEquipment}=require('../../src/recommendation/loadout/loadout_policy');
const {bestRefit,improvesArrival}=require('../../src/recommendation/loadout/arrival_escort');
const {projectShip,airPower}=require('../../src/domain/fleet/fleet_metrics');
const {reading}=require('../../src/domain/combat/asw_combat');
const {rocketBarrage}=require('../../src/domain/combat/anti_air_cutin');
const {routeAirReference,routeAirMeets}=require('../../src/domain/routes/route_air');
const {previewForMap}=require('../../src/domain/routes/sortie_profile');
const {adaptiveShortlist}=require('../../src/recommendation/gear_shortlist');
const area='1-6',target='N',path=[...'CHKMLIDN'],routeKey=path.join('>');
const profile=previewForMap(area,{target,paths:[path]});
const reference=routeAirReference({},area,profile);
function fixture(){
  const store=require('../helpers/workbench_fixture')();
  const add=(id,masterId,name,caps,types,asw)=>{
    const ship=store.info.ships[id],big=id<=3;
    store.const.$ships[masterId]={...store.const.$ships[id],api_id:masterId,api_name:name,api_stype:big?10:3,
      api_maxeq:caps,api_slot_num:caps.length,api_ctype:id===2||id===3?2:999,api_aftershipid:'0',api_tyku:[80,100]};
    Object.assign(ship,{api_ship_id:masterId,api_lv:99,api_slot:caps.map(()=>-1),api_onslot:caps.slice(),api_slot_ex:big?-1:0,
      api_lucky:[25,60],api_kyouka:[0,0,0,0,0],api_taisen:[asw,100],api_nowhp:60,api_maxhp:60,
      api_karyoku:[big?100:64,120],api_raisou:[big?0:80,100],api_kaihi:[78,95]});
    store.const.$equipShip[masterId]={api_equip_type:Object.fromEntries(types.map(type=>[type,null]))};
  };
  add(1,916,'大和改二重',[2,2,4,4,1],[3,11,13,19,21,45],0);
  add(2,553,'伊勢改二',[2,2,22,22,9],[3,6,11,19,21,45],0);
  add(3,554,'日向改二',[2,2,22,11,9],[3,6,11,19,21,45],0);
  add(4,622,'护卫甲',[0,0,0,0,0],[2,12,14,15,22],66);
  add(5,663,'护卫乙',[2,2,2,2],[2,14,15,45],80);
  add(6,200,'护卫丙',[0,0,0],[2,14,15,22],85);
  store.const.$exslotEquips=[21,13];
  const gear=(first,count,type,name,stats={})=>{
    const masterId=first-1000;
    store.const.$equips[masterId]={api_id:masterId,api_name:name,api_type:[0,0,type,type],...stats};
    for(let id=first;id<first+count;id++)store.info.equips[id]={api_id:id,api_slotitem_id:masterId,api_level:0,api_alv:7};
  };
  gear(1001,6,3,'大主炮',{api_houg:23});gear(1011,3,19,'穿甲弹',{api_houg:9});
  gear(1021,3,11,'瑞雲',{api_tyku:3,api_baku:7,api_tais:3});gear(1031,3,6,'舰战',{api_tyku:14});
  gear(1041,5,45,'水战',{api_tyku:6});gear(1051,1,13,'测距仪',{api_saku:9,api_houg:3});
  gear(1061,2,21,'机枪',{api_tyku:10,api_houg:2});gear(1071,2,21,'12cm30連装噴進砲改二',{api_tyku:8});
  gear(1081,2,22,'甲標的 甲',{api_raig:12});gear(1091,4,2,'中主炮',{api_houg:8});
  gear(1101,4,14,'声呐',{api_tais:13});gear(1111,3,15,'集中配備',{api_tais:12});gear(1121,1,12,'电探',{api_saku:6});
  return store;
}
function incumbent(){return {fleet:1,ships:[
  {id:1,slots:[1001,1002,1021,1045,1011],ex:1051},
  {id:2,slots:[1003,1004,1022,1031,1012],ex:1061},
  {id:3,slots:[1005,1006,1023,1032,1013],ex:1062},
  {id:4,slots:[1091,1092,1081,1101,1121],ex:-1},
  {id:5,slots:[1041,1042,1043,1044],ex:-1},
  {id:6,slots:[1082,1102,1111],ex:-1}]};}
const pairs=(store,scheme)=>scheme.ships.filter(e=>reading(store,e).opening&&reading(store,e).synergy>1).length;
const barrages=(store,scheme)=>scheme.ships.filter(e=>rocketBarrage(projectShip(store,e.id,e),store)?.rate>0).length;
const meets=(store,scheme)=>routeAirMeets(airPower(store,scheme.ships.map(e=>projectShip(store,e.id,e))),reference,'superiority');
const scores={specialAttack:{bonus:1,label:'touch',participants:[1,2,3]},routeAirReference:reference,airGoalRequired:reference.superiority,
  airRankingTier:3,airGoalShortfall:0};
function propose(store,options={}){
  return bestRefit(store,{scheme:incumbent()},availableEquipment(store),{profile,scoreFor:()=>scores,
    evaluate:scheme=>meets(store,scheme)?{scheme}:null,...options})?.scheme;
}
test('two ASW battles: fit three actual synergistic openers, cover and barrage without wasting an AP shell',()=>{
  const store=fixture(),before=structuredClone(store),base=incumbent();
  assert.equal(pairs(store,base),1);assert.equal(meets(store,base),true);
  const fit=propose(store);assert(fit);assert.equal(pairs(store,fit),3);assert.equal(barrages(store,fit),2);
  assert.equal(fit.ships[0].ex,1051);assert.equal(fit.ships[0].slots[4],1011);
  assert.equal(fit.ships.slice(1,3).flatMap(e=>e.slots).filter(id=>id===1033).length,1);
  assert.equal(fit.ships[4].slots.filter(id=>id>=1041&&id<=1044).length,2);
  const withoutCover=incumbent();withoutCover.ships[4]=fit.ships[4];assert.equal(meets(store,withoutCover),false);
  withoutCover.ships[0].slots[4]=1041;assert.equal(meets(store,withoutCover),false);
  assert.equal(fit.ships[3].slots[4],1121);assert(fit.ships[3].slots.includes(1081));assert(fit.ships[5].slots.includes(1082));
  const ids=fit.ships.flatMap(e=>e.slots.concat(e.ex)).filter(id=>id>0);assert.equal(new Set(ids).size,ids.length);
  assert.equal(meets(store,fit),true);assert.deepEqual(store,before);
});
test('no other boss or one-ASW route gets terminal trades; held slots and attack identity survive',()=>{
  const store=fixture();
  for(const other of [{...profile,area:'7-4'},{...profile,targetNodes:['D']},previewForMap(area,{target,paths:[[...'CHKMJDN']]})])
    assert.equal(propose(store,{profile:other}),undefined);
  const heldSlots=[{id:2,keep:{ex:true,4:true}},{id:5,keep:{0:true,1:true,2:true,3:true}}];
  const fit=propose(store,{heldSlots});assert(fit);assert.equal(fit.ships[1].ex,1061);assert.equal(fit.ships[1].slots[4],1012);
  assert.deepEqual(fit.ships[4],incumbent().ships[4]);assert.equal(barrages(store,fit),1);
  assert.equal(propose(store,{scoreFor:row=>row.changed?{...scores,specialAttack:{bonus:0}}:scores,
    evaluate:scheme=>({scheme,changed:true})}),undefined);
});
test('incomplete battle data, ties or fewer arrivals cannot displace the ordinary outfit',t=>{
  const store=fixture(),base={scheme:incumbent(),route:{}},trial={scheme:propose(store),route:{}};
  const result=(completed,samples=64)=>({status:'estimated',diagnostics:{journeys:{samples,completed}}});
  let answer;
  t.mock.method(require('../../src/application/combat_assessment'),'assessComparison',({report})=>
    report.scheme===base.scheme?result(48):answer);
  for(answer of [{status:'unknown'},result(50,32),result(48),result(47)])assert.equal(improvesArrival(store,base,trial,path),false);
  answer=result(49);assert.equal(improvesArrival(store,base,trial,path),true);
});
test('an arrival challenger has one of eight slots even with eight different journeys',()=>{
  const rows=Array.from({length:10},(_,i)=>({n:i,scheme:{ships:[{id:1,slots:[i+1]}]},route:{ships:[{stype:3}]}}));
  const shortlist=adaptiveShortlist(rows,row=>[row.n],()=>true,8,rows[9]);
  assert.equal(shortlist.length,8);assert.equal(shortlist[0],rows[0]);assert(shortlist.includes(rows[9]));
  assert.deepEqual(adaptiveShortlist(rows,row=>[row.n],r=>r!==rows[9],8,rows[9]),rows.slice(0,8));
});
const fixed=()=>incumbent().ships.map(e=>({...e,pin:true,keep:e.id===1?{ex:true}:e.id===2||e.id===3?{0:true,1:true,2:true,3:true}:
  e.id===4?{2:true,3:true,4:true}:e.id===6?{0:true}:{}}));
test('B132 + Bq3: the real gear search sends the same-hull challenger through adaptive pilots',async()=>{
  const store=fixture(),before=structuredClone(store),batches=[];
  const result=await recommendNormalFleetParallel(store,{area,target,heldSlots:fixed(),questCodes:['B132','Bq3'],airGoal:'superiority'},(batch,fallback)=>{
    if(!batch.kind.startsWith('boss-'))return fallback();
    if(batch.kind==='boss-pilot')batches.push(batch.inputs.map(i=>i.report.scheme));
    return batch.items.map(([index])=>{
      const scheme=batch.inputs[index].report.scheme;
      const completed=meets(store,scheme)&&pairs(store,scheme)===3&&barrages(store,scheme)===2?58:42;
      return {wins:completed,arrivals:completed};
    });
  });
  assert.equal(batches.length,1);assert(batches[0].length<=8);
  assert(batches[0].some(s=>pairs(store,s)===3&&barrages(store,s)===2&&meets(store,s)));
  const row=result.recommendations[0];assert.deepEqual(row.selectedPath,path);assert.equal(row.pathChance.probability,1);
  assert.equal(row.scores.airGoalStatus,'meetsAlongRoute');assert.equal(row.scores.specialAttack.participants.length,3);
  assert.equal(pairs(store,row.scheme),3);assert.equal(barrages(store,row.scheme),2);assert.deepEqual(store,before);
});
test('normal and fixed-hull routes compare arrivals and honor unavailable launchers',async t=>{
  const store=fixture(),before=incumbent(),samples=[];
  store.info.ships[7].api_slot=[1072,-1];
  const args={area,target,routeKey,heldSlots:fixed(),automaticFilters:{allowEquipmentBorrowing:false}};
  t.mock.method(require('../../src/application/combat_assessment'),'assessComparison',({report,samples:count})=>{
    samples.push(report.scheme);return {status:'estimated',diagnostics:{journeys:{samples:count,completed:pairs(store,report.scheme)===3?52:40}}};
  });
  const equipment=recommendNormalEquipment(store,{...args,scheme:before});
  const fleet=await recommendNormalFleetParallel(store,args,(_,fallback)=>fallback());
  assert.equal(samples.length,4);
  for(const scheme of [equipment.scheme,fleet.recommendations[0].scheme]){
    assert.equal(pairs(store,scheme),3);assert.equal(barrages(store,scheme),1);assert(!scheme.ships.some(e=>e.slots.concat(e.ex).includes(1072)));
    assert.deepEqual(scheme.ships.map(e=>e.id),before.ships.map(e=>e.id));assert.equal(meets(store,scheme),true);
  }
});
