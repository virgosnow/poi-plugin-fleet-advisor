'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const make=require('../../helpers/workbench_fixture');
const battle=require('../../../src/domain/combat/combat_battle');
const land=require('../../../src/domain/combat/land_base');
const {enemyRecord}=require('../../../src/domain/combat/combat_encounters');
const {evaluateRoute}=require('../../../src/domain/combat/route_estimate');
const {previewForMap}=require('../../../src/domain/routes/sortie_profile');
const {airPower,projectShip}=require('../../../src/domain/fleet/fleet_metrics');
const {simulateAirPath}=require('../../../src/domain/routes/route_air');
const {routeJetAttacks,deriveFriendlyAir}=require('../../../src/domain/combat/combat_air_asw');
const jets=require('../../../src/domain/combat/jet_aviation');
const {buildGroundAttack}=require('../../../src/domain/combat/combat_ground');
const foe=(apiId=1501)=>({...enemyRecord({apiId,apiIdStatus:'verified'}),hp:1000,armor:0,fire:0,torpedo:0});
function fixture(types=[6,7,8],counts=types.map(()=>18),stype=11){
  const store=make(),slots=types.map((_,i)=>101+i),entry={id:1,slots,ex:0};
  Object.assign(store.const.$ships[1],{api_stype:stype,api_ctype:0,api_aftershipid:'0',api_houg:[65,65],api_raig:[0,0],
    api_slot_num:types.length,api_maxeq:types.map(()=>34),api_leng:2});
  Object.assign(store.info.ships[1],{api_slot:slots,api_slot_ex:0,api_onslot:counts,api_lucky:[25,99],api_sakuteki:[60,90],
    api_nowhp:90,api_maxhp:90,api_karyoku:[65,65],api_raisou:[0,0],api_soukou:[70,70],api_kyouka:[0,0,0,0],api_kaihi:[60,60]});
  store.info.resources={steel:1000};
  types.forEach((type,i)=>{
    const id=slots[i],mid=type===56?548:type===57?199:type;
    store.info.equips[id]={api_id:id,api_slotitem_id:mid,api_level:0,api_alv:0};
    store.const.$equips[mid]={api_id:mid,api_name:'测试装备'+type,api_type:[0,0,type,type],api_houg:0,api_baku:[7,57].includes(type)?15:0,
      api_raig:type===8?10:0,api_saku:3,api_tyku:5,api_tais:0,api_souk:0,api_houk:0};
  });
  return {store,entry,target:projectShip(store,1,entry)};
}
// Capture the actual route preparation, including calculated (not hand-set)
// conditional rates. Reuse it against durable targets to isolate shelling.
function forecast(t,{store,entry}){
  const profile={...previewForMap('1-1',{paths:[['A','C']]}),referenceOnly:false,selectedPathsVerified:true,incomplete:false,truncated:false};
  const run=battle.runScenario,seen=new Map();
  const mock=t.mock.method(battle,'runScenario',(prep,rng,options)=>{
    if(options?.initialHp)seen.set(prep.nodeId,prep);
    return run(prep,rng,options);
  });
  const before=JSON.stringify(store);
  const result=evaluateRoute(store,{fleet:1,ships:[entry]},profile,{route:{area:'1-1'},now:()=>0,
    airPower:airPower(store,[projectShip(store,1,entry)])});
  mock.mock.restore();
  assert.equal(result.status,'estimated',result.reasons?.join('；'));
  assert.equal(JSON.stringify(store),before);
  const prep=seen.get('A');assert(prep);
  return {prep,next:seen.get('C'),result};
}
function isolate(prep,options={},enemies=[foe()]){
  const p=battle.prepareBattle(prep.allies,enemies,{hitModel:'route',...options});
  return {...p,ownDay:prep.ownDay,enemyDay:prep.enemyDay};
}
function simulate(prep,roll=.2,options={}){
  const trace=[],rng=typeof roll==='function'?roll:()=>roll;
  const out=battle.runScenario(prep,rng,{trace,...options});
  return {trace,out,modes:trace.filter(e=>e.side==='own'&&e.dayMode).map(e=>e.dayMode)};
}
test('night-capable carriers use residual fighters and make a real CI roll even with exact aircraft counts',t=>{
  const f=fixture([6,8,35],[18,18,0],18),{store,entry}=f;
  store.const.$equips[6].api_type[3]=45;store.const.$equips[8].api_type[3]=46;
  store.const.$equips[35].api_name='夜間作戦航空要員';
  const {next}=forecast(t,f),actor=next.allies[0];
  assert.equal(actor.nightCarrierMode,'aviation');assert.equal(actor.nightPowerRange,null);
  assert.equal(actor.nightOptions[0].multiplier,1.2);
  const option=actor.nightOptions[0];let rolls=0;
  const mode=battle.scenarioPower(actor,90,'night','lineAhead',()=>{rolls++;return .01;});
  assert.equal(rolls,1);assert.equal(mode.power,option.power);
  const capped={...actor,nightRawBase:400,nightOptions:[{...option,basePower:400,rate:1}]};
  assert.equal(battle.scenarioPower(capped,45,'night','lineAhead',()=>0).power,336);
  const states=[11,18].map(stype=>{
    const p=battle.prepareBattle([{...actor,stype}],[foe()],{kind:'nightBattle',hitModel:'route',
      ownNight:[battle.deriveOwnNight(store,entry,{slotRemaining:[18,18,0]})]});
    return simulate(p,.2,{initialHp:[45]}).trace.some(e=>e.side==='own'&&e.phase==='night');
  });
  assert.deepEqual(states,[false,true]);
  store.info.ships[1].api_onslot=[0,0,0];
  assert.equal(forecast(t,f).next.allies[0].nightCarrier,false);
});
test('route double activation is distinct from hit chance and never assigned to a single strike',()=>{
  const actor={status:'known',hp:60,initialHp:60,stype:4,level:99,armor:20,fire:60,torpedo:100,nightBase:160,
    nightModes:[{id:'doubleAttack',multiplier:1.2,hits:2,coefficient:null}]};
  const hits=(h,r)=>battle.scenarioPower(battle.prepareBattle([h],[foe()],{hitModel:'route',kind:'nightBattle'}).allies[0],60,'night','lineAhead',()=>r).hits;
  assert.equal(hits(actor,.94),2);assert.equal(hits(actor,.95),1);
  assert.equal(hits({...actor,nightModes:[]},.01),1);
});

test('computed carrier modes use ordered conditional rolls, one post-cap multiplier and no badge power',t=>{
  const {prep}=forecast(t,fixture([6,7,7,8]));
  const rows=prep.ownDay[0].supremacy;
  assert.deepEqual(rows.map(row=>row.id),['FBA','BBA','BA']);
  // Base LoS 48, term 11; floor(15 + .7*(11 + 1.6*12 + 10)) + 15 = 58.
  assert.deepEqual(rows.map(row=>row.chance),[58/125,58/140,58/155]);
  const p=isolate(prep);p.allies[0].carrierRaw=300;p.ownFormation='doubleLine';
  // The two simultaneous opening-torpedo target selections precede shelling.
  const run=rolls=>{rolls.unshift(.2,.2);return simulate(p,()=>rolls.shift()??.3,{engagement:1.2});};
  const fba=run([.2,.3]),bba=run([.2,.8,.35]),ba=run([.2,.8,.8,.3]),normal=run([.2,.8,.8,.8]);
  assert.deepEqual([fba.modes,bba.modes,ba.modes,normal.modes],[['FBA'],['BBA'],['BA'],[]]);
  // 300 * .8 * 1.2 = 288 -> cap 228 -> once-only CI.
  assert.deepEqual([fba,bba,ba,normal].map(r=>1000-r.out.enemyHp[0]),[285,273,262,228]);
  assert.deepEqual(simulate(p,.2,{initialHp:[45]}).modes,[]);
  p.allies[0].stype=18;
  assert.equal(1000-simulate(p,.2,{initialHp:[45]}).out.enemyHp[0],210);
  assert.deepEqual(simulate(p,.2,{initialHp:[22]}).modes,[]);
});
test('live air state after land bases selects both carrier and gun rolls; no parity or unknown-state activation',t=>{
  const slot={shipIndex:0,slotIndex:0,count:100,type:6,aa:5,recon:false};
  let remaining=100;
  t.mock.method(land,'simulateWaves',()=>({remainingRatio:1,enemySlots:[{...slot,count:remaining}]}));
  for(const [f,mode] of [[fixture(),'FBA'],[fixture([3,3,10,6],[18,18,18,18],9),'doubleAttack']]){
    const p=isolate(forecast(t,f).prep);
    p.enemyDay={slots:[slot],ownAir:50};p.landBase={waves:[{}],enemySlots:[slot]};
    const rates=p.ownDay[0],mid=(rates.superiority[0].chance+rates.supremacy[0].chance)/2;
    remaining=100;assert.deepEqual(simulate(p).modes,[]);
    remaining=36;assert.equal(simulate(p).modes[0],mode);assert.notEqual(simulate(p,mid).modes[0],mode);
    remaining=9;assert.equal(simulate(p,mid).modes[0],mode);
    p.enemyDay=undefined;assert.deepEqual(simulate(p).modes,[]);
    p.enemyDay={slots:[],ownAir:0};assert.deepEqual(simulate(p).modes,[]);
  }
});
test('live slots remove the fighter or attack recipe; known complete depletion grounds actual route carriers',t=>{
  const depleted=forecast(t,fixture([6,7,8],[0,18,18])).prep;
  assert.deepEqual(depleted.ownDay[0].supremacy.map(r=>r.id),['BA']);
  const one=forecast(t,fixture([6,7,8],[18,0,18])).prep;
  assert(!one.ownDay);assert.equal(one.allies[0].armedCarrier,true);
  const none=forecast(t,fixture([6,7,8],[18,0,0])).prep;
  assert(!none.ownDay);assert.equal(none.allies[0].armedCarrier,false);
  assert(!simulate(none).trace.some(row=>row.side==='own'&&row.phase==='shelling'));
  const missing=fixture();delete missing.store.info.ships[1].api_sakuteki;
  const {prep,result}=forecast(t,missing);assert(!prep.ownDay);assert(result.reasons.some(r=>r.includes('基础索敌资料不足')));
  const zero={status:'known',attacks:[{slot:1,referencePlanes:0,powerMin:0,powerMax:0}]};
  const cvl={...one.allies[0],stype:7,asw:{status:'known',mode:'air',normal:true,opening:true,power:100}};
  const sub=battle.prepareBattle([cvl],[foe(1532)],{hitModel:'route',ownAir:[zero]});
  assert(!simulate(sub).trace.some(row=>row.side==='own'));
  assert(battle.prepareBattle([cvl],[foe()],{hitModel:'route',escort:[foe()],ownAir:[zero]}).allies[0].armedCarrier);
  assert(battle.prepareBattle([cvl],[foe()],{ownAir:[zero]}).allies[0].armedCarrier);
});
test('only ordinary day surface shelling consumes the carrier option, including a second round',t=>{
  const f=fixture(),{prep}=forecast(t,f);
  const night={status:'known',available:true,power:80,modes:[]};
  for(const kind of ['nightBattle','aerialRaid','aerialCombat']){
    const p=isolate(prep,{kind,ownNight:[night],ownAir:prep.ownAir});
    assert.deepEqual(simulate(p).modes,[]);
  }
  const p=isolate(prep,{includeNight:true,ownNight:[night],ownAir:prep.ownAir},[foe(1511)]);
  p.foes[0].battleship=true;
  const result=simulate(p);
  assert.deepEqual(result.trace.filter(row=>row.dayMode).map(row=>row.stage),['shelling','secondShell']);
  assert(result.trace.some(row=>row.side==='own'&&row.phase==='night'));
  const sub=isolate(prep,{},[foe(1532)]);sub.allies[0].aswCapable=true;
  sub.allies[0].asw={status:'known',normal:true,opening:true,power:100};
  const asw=simulate(sub);assert.deepEqual(asw.modes,[]);assert(asw.trace.some(row=>row.phase==='asw'));
  const ground=foe(1665),reading=buildGroundAttack(f.store,f.entry,ground,{slotRemaining:{0:18,1:18,2:18}});
  const mixed=isolate(prep,{ground:[[reading,null]]},[ground,foe()]);
  // Explicitly make this installation selectable to exercise the target gate.
  mixed.allies[0].ground[0].day.eligible=true;
  assert.deepEqual(simulate(mixed).modes,[]);
  const surface=isolate(prep,{ground:[[null,reading]]},[foe(),ground]);
  assert.deepEqual(simulate(surface).modes,['FBA']);
});
test('a single land jet assault precedes fleet jets and both regular base waves',t=>{
  const {prep}=forecast(t,fixture([56,57,57,7,8]));
  const p=isolate(prep,{ownAir:prep.ownAir});
  p.ownJet=prep.ownJet;
  const slot={slotId:1,itemId:18,count:18,rank:0,masterId:561,type:57,aa:8,fire:16,proficiency:[0,0],jet:jets.baseSpec(561,57)};
  const wave={rid:1,slots:[slot],reconMultiplier:1,steel:500};
  p.landBase={waves:[wave,wave],enemyAirPower:0,enemySlots:[],jetSteel:60};
  p.enemyDay={slots:[],ownAir:10};
  const state={counts:{}},before=structuredClone(p.landBase);
  const {trace}=simulate(p,.2,{landBaseState:state});
  assert.deepEqual(trace.slice(0,6).map(e=>e.stage),['landBaseJet','jet','jet','landBase','landBase','airControl']);
  assert.equal(state.steelSpent,60);
  assert.deepEqual(p.landBase,before);
});
test('ship jets precede base waves and air control; sunk ships contribute neither fighters nor targets',t=>{
  const {prep}=forecast(t,fixture([56,57,57,7,8]));
  assert.deepEqual(prep.ownDay[0].supremacy.map(row=>row.id),['jFjBjB','jFjB','jFBA','BA']);
  assert.equal(prep.ownJet[0].attacks.length,2);
  const enemyAir=[{status:'known',attacks:[{slot:1,planesMax:18,aircraftStat:10,aircraftType:7,powerMin:20,powerMax:70}]}];
  const p=isolate(prep,{ownAir:prep.ownAir,enemyAir},[{...foe(1510),hp:10},foe()]);
  p.fleetAirDefense={weights:[0],defense:0,states:['supremacy'],cutins:[],barrages:[{position:0,rate:.1}]};
  const slot={shipIndex:0,slotIndex:0,count:100,type:6,aa:15,recon:false};
  p.ownJet=prep.ownJet;p.enemyDay={slots:[slot],ownAir:10};p.landBase={waves:[{}],enemySlots:[slot]};
  let jets=true;
  t.mock.method(land,'simulateWaves',(_waves,_power,_enemies,hp,_rng,options)=>{
    jets=false;
    assert.equal(hp[0],0);assert.deepEqual(options.enemySlots,[]);
    options.trace.push({stage:'landBase'});return {remainingRatio:1,enemySlots:[]};
  });
  // Select the flagship and miss the 45% line-ahead protection roll.
  const before=JSON.stringify(p),{trace,modes}=simulate(p,()=>jets?.46:.2);
  assert.deepEqual(trace.slice(0,5).map(row=>row.stage),['jet','jet','landBase','airControl','air']);
  assert.equal(trace[3].state,'supremacy');assert.deepEqual(modes,['jFjBjB']);
  assert(trace.filter(row=>row.stage==='air'&&row.side==='own').every(row=>row.target===1));
  assert(!trace.some(row=>['airDefense','rocketBarrage'].includes(row.phase)||row.phase==='air'&&row.side==='enemy'));
  assert.equal(JSON.stringify(p),before);
  const simultaneous=simulate({...p,ownJet:null,landBase:null},.46);
  assert.equal(simultaneous.out.enemyHp[0],0);
  assert(simultaneous.trace.some(row=>row.phase==='air'&&row.side==='enemy'));
});
test('route jet survivors are read once at each stage and ambiguous or missing steel gives no free assault',t=>{
  const f=fixture([57],[34]);
  const antiAir={status:'known',proportion:.1,fixed:6},node={id:'Z',kind:'aerialCombat',enemyAirPower:22,antiAir};
  const path=simulateAirPath(airPower(f.store,[f.target]),[node]);
  const stage=path.steps[0].jetAssault;
  assert(!path.steps[1].jetAssault);
  const jet=routeJetAttacks([f.target],stage,assert.fail)[0].attacks[0];
  assert.equal(jet.referencePlanes,29);assert.equal(jet.powerMin,jets.jetPower(15,29));
  const normal=path.steps.map(step=>deriveFriendlyAir(f.store,f.entry,{jetStageKnown:true,slotRemaining:{0:step.aircraft[0].planes}}));
  assert(normal[0].attacks[0].referencePlanes<jet.referencePlanes);
  assert(normal[1].attacks[0].referencePlanes<normal[0].attacks[0].referencePlanes);
  for(const reading of normal){const attack=reading.attacks[0];assert.equal(attack.referencePowers[0],jets.jetPower(15,attack.referencePlanes,{phase:'ordinary'}));}
  const warnings=[];
  const uncertain={...stage,active:[false,true],steelRemaining:[100,10],
    attacks:[{...stage.attacks[0],before:[0,31],planes:[0,31]}]};
  assert.equal(routeJetAttacks([f.target],uncertain,assert.fail)[0].attacks[0].referencePlanes,16);
  assert.equal(routeJetAttacks([f.target],{...stage,active:[true,false],steelRemaining:[5,0]},r=>warnings.push(r)),null);
  assert.match(warnings[0],/钢材/);
  f.store.info.resources.steel=1;const first=forecast(t,f);
  assert(first.prep.ownJet);assert(!first.next.ownJet);assert(first.next.ownAir[0].attacks[0].referencePlanes>0);
  f.store.info.resources.steel=0;const none=forecast(t,f);
  assert(!none.prep.ownJet);assert(none.prep.ownAir[0].attacks[0].referencePlanes>0);
  delete f.store.info.resources;const missing=forecast(t,f);
  assert(!missing.prep.ownJet);assert(missing.result.reasons.some(r=>r.includes('钢材')));
});
