'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {random,prepareBattle,runScenario,evaluateBattle,scenarioPower,hitDamage,combinedNightTarget,deriveOwnNight,deriveFleetSpecial}=require('../../../src/domain/combat/combat_battle');
const {enemyRecord}=require('../../../src/domain/combat/combat_encounters');
const {deriveEnemyAir}=require('../../../src/domain/combat/combat_air_asw');
const {buildGroundAttack}=require('../../../src/domain/combat/combat_ground');
const fixture=require('../../helpers/workbench_fixture');
const enemy=id=>enemyRecord({apiId:id,apiIdStatus:'verified'});
const ship={status:'known',stype:2,hp:30,initialHp:30,armor:10,fire:40,torpedo:35,
  intrinsicTorpedo:30,openingTorpedo:false,range:1,condition:49,submarine:false,hasAircraft:false,
  asw:{status:'known',normal:true,opening:true,power:90,penetration:0}};
test('Ts flagship combines verified accuracy with a class proxy instead of fixed hit rolls',()=>{
  const prep=prepareBattle([{...ship,level:99,luck:30,evasion:80}],[enemy(1862)],{hitModel:'route',includeNight:true});
  const foe=prep.foes[0];
  assert.deepEqual(foe.torpedoReferenceStats,{level:1,luck:66,equipmentAccuracy:6});
  assert.equal(foe.evasion,null);
  assert.ok(Number.isFinite(foe.referenceEvasion));
  assert.equal(foe.luck,66);
});
test('night contribution only counts actual flagship HP lost after day combat',()=>{
  const ally={...ship,nightBase:350,hp:98,initialHp:98,armor:100};
  const fight=includeNight=>runScenario(prepareBattle([ally],[enemy(1974)],{includeNight}),random(23));
  const day=fight(false),both=fight(true);
  assert.equal(day.nightFlagshipDamage,undefined);
  assert.ok(day.enemyHp[0]>both.enemyHp[0]);
  assert.equal(both.nightFlagshipDamage,(day.enemyHp[0]-both.enemyHp[0])/888);
});
test('standard boss shelling precedes opening ASW, uses the same course and never retargets or hits subs',()=>{
  const prep=prepareBattle([ship],[enemy(1532),enemy(1501),enemy(1501)],{hitModel:'route'});
  const run=engagement=>{
    const trace=[];
    runScenario(prep,()=>.3,{trace,engagement,supportRng:()=>.3,ammo:0});
    assert.deepEqual(trace.slice(0,6).map(t=>t.stage),Array(6).fill('bossSupport'));
    assert.equal(trace[6].stage,'openingAsw');
    assert.deepEqual(trace.slice(0,6).map(t=>t.target),Array(6).fill(1));
    assert.equal(trace[0].damage,prep.foes[1].hp);
    assert(trace.slice(1,6).every(t=>!t.damage));
    return trace.slice(0,6).map(t=>t.power);
  };
  assert.deepEqual(run(1),[171,171,171,171,74,74]);
  assert.deepEqual(run(1.2),[175,175,175,175,88,88]);
  assert.deepEqual(run(.6),[102,102,102,102,44,44]);
  for(const kind of ['asw','battle']){
    const sub=prepareBattle([ship],[enemy(1532)],{kind,hitModel:'route'});
    assert.deepEqual(runScenario(sub,random(1),{supportRng:()=>assert.fail()}),runScenario(sub,random(1)));
  }
});
test('route shelling rolls once per fight, before day or opening night, without changing the main fleet course',()=>{
  for(const kind of ['battle','nightBattle']){
    const prep=prepareBattle([ship],[enemy(1501)],{kind,hitModel:'route'});
    const trace=[];
    let rolls=0;
    const result=runScenario(prep,random(1),{engagement:.6,trace,routeSupportRng:()=>rolls++?.3:.65999});
    assert.equal(result.enemyHp[0],0);
    assert.deepEqual(result.ownHp,[30]);
    assert.deepEqual(trace.slice(0,6).map(t=>t.stage),Array(6).fill('routeSupport'));
    assert.equal(trace[0].power,102);
    rolls=0;
    const miss=runScenario(prep,random(1),{engagement:.6,routeSupportRng:()=>{rolls++;return .66;}});
    assert.equal(rolls,1);
    assert.deepEqual(miss,runScenario(prep,random(1),{engagement:kind==='battle'?.6:1}));
  }
  for(const kind of ['asw','aerialRaid','aerialCombat','battle']){
    const prep=prepareBattle([ship],[enemy(kind.startsWith('aerial')?1501:1532)],{kind,hitModel:'route'});
    runScenario(prep,random(1),{routeSupportRng:()=>assert.fail(kind)});
  }
});
test('scenario smoke uses individual projected and enemy radars, and critical shares the reduced day hit roll',()=>{
  const friendly={...ship,fire:95,torpedo:0,intrinsicTorpedo:0,hp:1000,initialHp:1000,armor:0,evasion:20,luck:0};
  const target={...enemy(1501),hp:1000,armor:0,fire:95,torpedo:0};
  const make=radar=>prepareBattle([friendly],[target],{hitModel:'route',projected:[{items:radar?[{type:12}]:[]}]});
  const plain=make(false),radar=make(true);
  assert.equal(plain.foes[0].radar,false);assert.equal(radar.allies[0].radar,true);
  assert.equal(prepareBattle([friendly],[enemy(1524)]).foes[0].radar,true);
  const run=(p,x,smokeLevel=1)=>runScenario(p,()=>x,{smokeLevel});
  assert.equal(run(plain,.22).enemyHp[0],1000);assert.equal(run(radar,.22).enemyHp[0],900);
  assert.equal(run(radar,.22,2).enemyHp[0],1000);
  assert.equal(run(plain,.09,0).enemyHp[0],850);assert.equal(run(plain,.09).enemyHp[0],900);
  assert.equal(run(plain,.55).ownHp[0],1000);assert.equal(run(plain,.55,0).ownHp[0],900);
  plain.special={rate:1,hpLimits:[],attacks:[{index:0,power:200,hits:1}]};
  assert.equal(run(plain,.4).specialUsed,true);assert.equal(run(plain,.4).enemyHp[0],1000,'no guaranteed special hit');
});
test('one route engagement applies to both sides before the cap, including spotting but not night',()=>{
  const gun={...ship,hp:1000,initialHp:1000,armor:0,fire:95,torpedo:0,intrinsicTorpedo:0};
  const foe={...enemy(1501),hp:1000,armor:0,fire:95,torpedo:0};
  const prep=options=>prepareBattle([gun],[foe],{hitModel:'route',...options});
  const run=(prepared,engagement)=>runScenario(prepared,()=>.3,{engagement});
  const day=prep(),night=prep({includeNight:true});
  for(const engagement of [.6,.8,1,1.2]){
    const result=run(day,engagement),follow=run(night,engagement);
    assert.equal(result.enemyHp[0],1000-100*engagement);
    assert.deepEqual(result.ownHp,result.enemyHp);
    assert.equal(result.enemyHp[0]-follow.enemyHp[0],95);
  }
  const spot=prep({ownSpotting:[[{id:'double',chance:1,multiplier:1.2,hits:2}]]});
  assert.equal(run(spot,.8).enemyHp[0],1000-96*2);
  const legacy=prep({hitModel:undefined});
  assert.deepEqual(run(legacy,.6),run(legacy,1));
});
test('formation, damage and engagement precede the day cap; light fit is additive only once',()=>{
  const power=(actor,phase,engagement,hp=100,formation='lineAhead')=>
    scenarioPower(actor,hp,phase,formation,()=>.5,0,0,engagement);
  const gun={...ship,side:'own',hp:100,fire:265,dayFit:2*Math.sqrt(2),accuracy:{fit:-7},nightBase:100};
  assert.equal(power(gun,'shelling',.8),218);
  assert.equal(power(gun,'shelling',1.2),230);
  assert.equal(power({...gun,fire:95},'shelling',.8,50,'echelon'),44);
  assert.equal(power(gun,'night',.6).power,100);
  for(const side of ['own','enemy']){
    const torp={...gun,side,torpedo:95,openingTorpedo:true};
    for(const phase of ['openingTorpedo','torpedo']){
      assert.equal(power(torp,phase,1,100,'echelon'),60);
      assert.equal(power(torp,phase,1.2,100,'echelon'),72);
      assert.equal(power({...torp,torpedo:195},phase,.8),160);
    }
    const asw={...gun,side,asw:{...ship.asw,power:100},enemyAsw:{powerMin:100,powerMax:100}};
    for(const phase of ['openingAsw','asw']){
      for(const [hp,expected] of [[51,48],[50,33],[26,33],[25,19],[1,19]])
        assert.equal(power(asw,phase,.8,hp),expected);
    }
  }
});
test('lethal protection rolls current HP before flooring, except for red-fatigue escorts',()=>{
  const {applyDamage}=require('../../../src/domain/combat/combat_battle');
  const flagship={side:'own',index:0,hp:40,condition:19},escort={...flagship,index:1};
  assert.equal(applyDamage(flagship,13,13,()=>.999),3);
  assert.equal(applyDamage(flagship,3,80,()=>.999),1);
  assert.equal(applyDamage(escort,13,99,()=>.999,20),3);
  assert.equal(applyDamage(escort,13,99,assert.fail),1);
  assert.equal(applyDamage(escort,13,10,assert.fail),3);
  assert.equal(applyDamage({...escort,side:'enemy'},13,13,assert.fail),0);
  const severeRolls=hp=>Array.from({length:hp},(_,i)=>applyDamage(flagship,hp,100,()=>(i+.5)/hp))
    .filter(left=>left<=hp/4).length;
  assert.deepEqual([13,14,16,31,36].map(severeRolls),[1,0,2,2,6]);
});
test('smoke leaves night and the default RNG stream unchanged and never mutates a shared plan',()=>{
  const {scenarioPlan}=require('../../../src/domain/combat/combat_battle');
  for(const kind of ['battle','asw','nightBattle']){
    const p=prepareBattle([{...ship,level:60,luck:18,evasion:40,nightBase:90}],
      [enemy(kind==='asw'?1532:1501)],{kind,includeNight:true,hitModel:'route'});
    const plan=scenarioPlan(p);
    const run=options=>{const rng=random(235),trace=[];const out=runScenario(p,rng,{trace,plan,...options});return {out,trace,next:rng()};};
    const base=run({}),active=run({smokeLevel:3});
    if(kind==='nightBattle')assert.deepEqual(active,base);
    assert.deepEqual(run({smokeLevel:0}),base);assert.deepEqual(run({}),base);
  }
});
test('day ASW smoke applies to opening and ordinary attacks, but not a follow-up night action',()=>{
  const friendly={...ship,hp:1000,initialHp:1000,evasion:80,luck:0,level:100,
    asw:{...ship.asw,hull:40,accuracy:{smallSonar:10,improvement:0}}};
  const target={...enemy(1532),hp:1000,armor:0,torpedo:0};
  const run=(includeNight,smokeLevel)=>runScenario(prepareBattle([friendly],[target],{hitModel:'route',includeNight}),()=>.5,{smokeLevel});
  assert(run(false,0).enemyHp[0]<1000);assert.equal(run(false,1).enemyHp[0],1000);
  assert(run(true,1).enemyHp[0]<1000);
});
test('three-ship fleets are forced to line ahead at all battle types',()=>{
  for(const kind of ['asw','battle','aerialRaid','nightBattle']){
    for(const size of [1,2,3]){
      const squad=Array.from({length:size},()=>({...ship}));
      assert.equal(prepareBattle(squad,[enemy(1532)],{kind}).ownFormation,'lineAhead');
      assert.equal(prepareBattle(squad,[enemy(1532)],{kind,ownFormation:'lineAbreast'}).ownFormation,'lineAhead');
    }
  }
  const squad=Array.from({length:4},()=>({...ship}));
  assert.equal(prepareBattle(squad,[enemy(1532)],{kind:'asw'}).ownFormation,'lineAbreast');
  assert.equal(prepareBattle(squad,[enemy(1532)],{kind:'asw',ownFormation:'doubleLine'}).ownFormation,'doubleLine');
});
test('different enemy models use the documented night recipe and normal attacks when it does not activate',()=>{
  const {enemyThreat,equipmentLookup}=require('../../../src/domain/combat/combat_threat');
  for(const [id,mechanism,power,hits] of [
    [1509,'夜战主鱼 CI',96,2],[1522,'夜战连击',133,2],[1508,'夜战鱼雷 CI',108,2],
    [1524,'夜战主副 CI',231,1],[1526,'夜战主炮 CI',36,1],[1561,'夜战主鱼 CI',295,2],[1562,'夜战连击',354,2],
    [1665,'夜战连击',127,2],[1671,'夜战连击',223,2],[1613,'夜战连击',280,2]
  ]){
    const record=enemy(id),actor=prepareBattle([ship],[record],{kind:'nightBattle'}).foes[0];
    const calc=roll=>scenarioPower(actor,actor.hp,'night','lineAhead',()=>roll,0);
    assert.deepEqual(calc(0),{power,hits},String(id));
    assert.equal(calc(.99).hits,1);
    const threat=enemyThreat(record,[ship],'nightBattle',equipmentLookup({}));
    assert.deepEqual(threat.attackPowers,[{mechanism,power,hits}],String(id));
  }
});
test('day spotting adds its documented two-hit attack without changing other battle modes',()=>{
  const target={...enemy(1501),hp:{min:1000,max:1000},armor:{min:0,max:0}};
  const gun={...ship,fire:100,torpedo:0,intrinsicTorpedo:0,asw:{...ship.asw,opening:false}};
  const base=prepareBattle([gun],[target]);
  const spot=prepareBattle([gun],[target],{ownSpotting:[[{chance:1,multiplier:1.2,hits:2}]]});
  const a=runScenario(base,()=>.1),b=runScenario(spot,()=>.1);
  assert(b.enemyHp[0]<a.enemyHp[0],'confirmed observation increases actual battle damage');
  const report=evaluateBattle([gun],[target],{ownSpotting:spot.ownSpotting,samples:1});
  assert(!report.assumptions.some(text=>/未计[^；]*弹着观测/.test(text)));
  const night=prepareBattle([gun],[target],{kind:'nightBattle',ownSpotting:[[{chance:1,multiplier:1.2,hits:2}]]});
  const noNight=prepareBattle([gun],[target],{kind:'nightBattle'});
  assert.equal(runScenario(night,()=>.1).enemyHp[0],runScenario(noNight,()=>.1).enemyHp[0]);
});
test('enemy spotting and carrier CI add damage only under their actual fleet air state',()=>{
  const friendly={...ship,hp:1000,initialHp:1000,armor:0,fire:0,torpedo:0,intrinsicTorpedo:0,
    asw:{...ship.asw,normal:false,opening:false}};
  const slots=[{shipIndex:0,slotIndex:0,count:20,aa:5,type:6,recon:false}];
  const run=(id,ownAir,kind='battle')=>{
    const target={...enemy(id),hp:{min:1000,max:1000}};
    const p=prepareBattle([friendly],[target],{kind});p.enemyDay={slots,ownAir};
    const trace=[],out=runScenario(p,()=>.1,{trace});return {trace,out};
  };
  for(const id of [1527,1618]){
    const loss=run(id,0),parity=run(id,20),superiority=run(id,40);
    assert.equal(loss.trace.find(x=>x.phase==='airControl').state,'loss');
    assert.equal(parity.trace.find(x=>x.phase==='airControl').state,'parity');
    assert.equal(superiority.trace.find(x=>x.phase==='airControl').state,'superiority');
    assert(loss.trace.some(x=>x.side==='enemy'&&x.dayMode),String(id));
    assert(!parity.trace.some(x=>x.side==='enemy'&&x.dayMode));
    assert(!superiority.trace.some(x=>x.side==='enemy'&&x.dayMode));
    assert(loss.out.ownHp[0]<parity.out.ownHp[0],`${id} special damage`);
  }
  assert(!run(1527,0,'nightBattle').trace.some(x=>x.dayMode));
  assert(!run(1527,0,'aerialCombat').trace.some(x=>x.dayMode));
});
test('enemy carrier CI uses surviving attack aircraft after fleet interception',()=>{
  const friendly={...ship,hp:1000,initialHp:1000,armor:0,fire:0,torpedo:0,intrinsicTorpedo:0,
    asw:{...ship.asw,normal:false,opening:false}};
  const target={...enemy(1618),hp:{min:1000,max:1000}};
  const attack=slot=>({slot,planesMin:27,planesMax:27,aircraftStat:5,aircraftType:slot===1?7:8,powerMin:1,powerMax:1});
  const p=prepareBattle([friendly],[target],{enemyAir:[{status:'known',attacks:[attack(1),attack(2)]}]});
  p.enemyDay={ownAir:0,slots:[{shipIndex:0,slotIndex:0,count:27,aa:5,type:6,recon:false}]};
  const active=[],intercepted=[];
  runScenario(p,()=>.1,{trace:active});
  p.fleetAirDefense={weights:[40000],defense:0,cutins:[],states:['loss']};
  runScenario(p,()=>.1,{trace:intercepted});
  assert(active.some(row=>row.dayMode==='FBA'));
  assert(intercepted.some(row=>row.phase==='airDefense'&&row.remaining===0));
  assert(!intercepted.some(row=>row.dayMode),'depleted planes cannot participate in carrier CI');
  const all=prepareBattle([friendly],[{...enemy(1512),hp:{min:1000,max:1000}}],{
    enemyAir:[{status:'known',attacks:[attack(1),attack(2)]}]});
  all.enemyDay=p.enemyDay;all.fleetAirDefense=p.fleetAirDefense;
  const grounded=[];runScenario(all,()=>.1,{trace:grounded});
  assert(!grounded.some(row=>row.side==='enemy'&&row.phase==='shelling'),
    'a carrier with all bombers and torpedo planes shot down cannot fire');
});
test('land-base losses are applied before the formation air-state check',()=>{
  const land=require('../../../src/domain/combat/land_base'),original=land.simulateWaves;
  const friendly={...ship,hp:1000,initialHp:1000,armor:0,fire:0,torpedo:0,intrinsicTorpedo:0,
    asw:{...ship.asw,normal:false,opening:false}};
  const p=prepareBattle([friendly],[{...enemy(1527),hp:{min:1000,max:1000}}]);
  const slot={shipIndex:0,slotIndex:0,count:100,aa:5,type:6,recon:false};
  p.enemyDay={slots:[slot],ownAir:20};p.landBase={waves:[{}],enemySlots:[slot]};
  try{
    land.simulateWaves=()=>({remainingRatio:1,enemySlots:[{...slot,count:9}]});
    const trace=[];runScenario(p,()=>.1,{trace});
    assert.deepEqual(trace.find(row=>row.phase==='airControl'),{
      stage:'airControl',phase:'airControl',side:'own',state:'parity',ownAir:20,enemyAir:15});
    assert(!trace.some(row=>row.dayMode));
  }finally{land.simulateWaves=original;}
});
test('day spotting remains available against surface ships in a mixed installation fleet',()=>{
  const store=fixture(),s=store.info.ships[1];
  store.const.$equips[500]={api_id:500,api_name:'测试主炮',api_type:[0,0,2,2],api_houg:0,api_raig:0,api_baku:0};
  store.info.equips[101]={api_id:101,api_slotitem_id:500,api_level:0};
  Object.assign(s,{api_slot:[101],api_slot_ex:0,api_karyoku:[20,40],api_raisou:[20,40],api_kyouka:[0,0,0,0,0]});
  const land={...enemy(1665),hp:{min:1000,max:1000},armor:{min:0,max:0}};
  const surface={...enemy(1501),hp:{min:1000,max:1000},armor:{min:0,max:0}};
  const gun={...ship,hp:1000,initialHp:1000,armor:1000,fire:100,torpedo:0,intrinsicTorpedo:0,asw:{...ship.asw,opening:false}};
  const reading=buildGroundAttack(store,{id:1,slots:[101],ex:0},land),spotting=[[{chance:1,multiplier:1.2,hits:2}]];
  const compare=(enemies,ground)=>{
    const options={ground:[ground],enemyFormation:'lineAhead'},trace=[];
    const normal=runScenario(prepareBattle([gun],enemies,options),()=>.1,{trace});
    const spot=runScenario(prepareBattle([gun],enemies,{...options,ownSpotting:spotting}),()=>.1);
    assert(trace.some(row=>row.side==='own'&&row.phase==='shelling'&&row.target===0));
    return [normal,spot];
  };
  const [surfaceNormal,surfaceSpot]=compare([surface,land],[null,reading]);
  assert(surfaceSpot.enemyHp[0]<surfaceNormal.enemyHp[0],'surface target receives the spotting attack');
  const [landNormal,landSpot]=compare([land,surface],[reading,null]);
  assert.equal(landSpot.enemyHp[0],landNormal.enemyHp[0],'land damage retains its existing ground calculation');
  const route=prepareBattle([gun],[land,surface],{ground:[[reading,null]],hitModel:'route',ownSpotting:spotting});
  const landHit=engagement=>runScenario(route,()=>.3,{engagement}).damageByOwn[0];
  assert(landHit(.6)<landHit(1)&&landHit(1)<landHit(1.2));
});
test('seeded battle reference is reproducible and limited to at most 32 scenarios',()=>{
  const a=evaluateBattle([ship,ship],[enemy(1501)],{samples:16,seed:42});
  const b=evaluateBattle([ship,ship],[enemy(1501)],{samples:16,seed:42});
  assert.deepEqual(a,b);assert.equal(a.status,'partial');assert(a.assumptions.some(s=>s.includes('不是实际胜率')));
  assert.equal(evaluateBattle([ship],[enemy(1501)],{samples:33}).status,'unknown');
});
test('scenario accepts carried HP, returns each ship, and creates fresh enemy state',()=>{
  const p=prepareBattle([ship,ship],[enemy(1501)]);
  const first=runScenario(p,random(7),{initialHp:[30,15]});
  const second=runScenario(p,random(7),{initialHp:[30,15]});
  assert.deepEqual(first,second);assert.equal(first.ownHp.length,2);assert(first.ownHp[1]<=15);
  assert.equal(runScenario(p,random(7),{initialHp:[31,15]}).status,'unknown');
});
test('damage carried from earlier nodes increases severe-damage exposure in the same fight',()=>{
  const p=prepareBattle([ship],[enemy(1501)]);
  const count=hp=>Array.from({length:32},(_,i)=>runScenario(p,random(i+1),{initialHp:[hp]})).filter(r=>r.severe).length;
  assert(count(15)>count(30));
});
test('prior heavy damage remains severe even when a battle causes no new damage',()=>{
  const p=prepareBattle([ship],[enemy(1501)],{kind:'aerialRaid'});
  const r=runScenario(p,random(9),{initialHp:[7]});
  assert.equal(r.severe,true);assert.equal(r.stopped,true);assert.deepEqual(r.ownHp,[7]);
  assert.deepEqual(r.enemyHp,[20]);
});
test('5-6 D recon installation launches its real aircraft only in an air raid',()=>{
  const data=require('../../../data/sortie/enemy_catalog.json').enemies;
  const catalog=new Map(data.map(row=>[row.apiId,row])),ref={apiId:1889,apiIdStatus:'verified'};
  const enemy=enemyRecord(ref,catalog,{nodeKind:'aerialRaid'}),store=fixture();
  store.const.$equips={
    1594:{api_id:1594,api_name:'深海空要塞(偵察型)',api_type:[3,5,7,7],api_baku:3,api_raig:0},
    1562:{api_id:1562,api_name:'深海解放陸爆Ace',api_type:[3,5,7,7],api_baku:16,api_raig:0}};
  const air=deriveEnemyAir(store,enemy,{nodeKind:'aerialRaid'});
  assert.equal(air.unresolvedAttack,false);assert.equal(air.attacks.length,3);
  assert.deepEqual(air.attacks.map(a=>a.planesMax),[9,9,12]);
  assert(air.attacks.every(a=>a.powerMax>0));
  const p=prepareBattle([ship],[enemy],{kind:'aerialRaid',enemyAir:[air]});
  assert.notEqual(p.status,'unknown');assert.equal(prepareBattle([ship],[enemy],{kind:'battle'}).status,'unknown');
  let attacks=0,damage=0;
  for(let i=1;i<=32;i++){
    const trace=[],out=runScenario(p,random(i),{trace});
    attacks+=trace.filter(row=>row.side==='enemy'&&row.phase==='air').length;
    damage+=30-out.ownHp[0];assert.equal(out.enemyLost,0);
    assert(trace.every(row=>row.phase==='air'));
  }
  assert(attacks>0);assert(damage>0);
  const missing={...store,const:{...store.const,$equips:{1594:store.const.$equips[1594]}}};
  assert.equal(deriveEnemyAir(missing,enemy,{nodeKind:'aerialRaid'}).unresolvedAttack,true);
});
test('opening ASW before the enemy torpedo reduces risk on a pure submarine node',()=>{
  const capable={...ship,fire:0,torpedo:0,asw:{status:'known',normal:true,opening:true,power:170,penetration:0}};
  const without={...capable,asw:{...capable.asw,opening:false}};
  const a=evaluateBattle([capable],[enemy(1532)],{kind:'asw',samples:32,seed:3});
  const b=evaluateBattle([without],[enemy(1532)],{kind:'asw',samples:32,seed:3});
  assert(a.enemyImpact<b.enemyImpact);assert(a.ownImpact>b.ownImpact);
});
test('route torpedoes use enemy formation and friendly evasion in complete scenarios',()=>{
  const hull={...ship,hp:80,initialHp:80,armor:40,evasion:60,luck:0,torpedoEvasionBonus:0,
    fire:0,torpedo:0,intrinsicTorpedo:0,asw:{status:'known',normal:false,opening:false,power:0}};
  const result=(enemyFormation,ownFormation)=>{
    const p=prepareBattle([hull,hull,hull,hull],[enemy(1572)],{kind:'asw',enemyFormation,ownFormation,hitModel:'route'});
    return Array.from({length:256},(_,i)=>runScenario(p,random(i*997+1))).reduce((n,v)=>n+80-v.ownHp[0],0);
  };
  assert(result('echelon','lineAbreast')>result('lineAbreast','lineAbreast'));
  assert(result('echelon','lineAhead')>result('echelon','lineAbreast'));
  const missing=prepareBattle([{...hull,evasion:null}],[enemy(1572)],{kind:'asw',hitModel:'route'});
  assert.equal(runScenario(missing,random(997)).status,'partial');
});
test('opening ASW follows range and can suppress an enemy before its torpedo attack',()=>{
  const slow={...ship,range:1},fast={...ship,range:3};
  const tough={...enemy(1532),hp:{min:1000,max:1000},armor:{min:5,max:5}};
  const p=prepareBattle([slow,fast],[tough],{kind:'asw'}),trace=[];
  runScenario(p,()=>.1,{trace});
  assert.deepEqual(trace.filter(row=>row.stage==='openingAsw'&&row.side==='own').map(row=>row.attacker),[1,0]);
  const easy={...enemy(1532),hp:{min:5,max:5},armor:{min:0,max:0}};
  const capable=prepareBattle([slow,fast],[easy],{kind:'asw'}),before=[];
  const result=runScenario(capable,()=>.1,{trace:before});
  assert.equal(result.enemyHp[0],0);
  assert(!before.some(row=>row.stage==='openingTorpedo'&&row.side==='enemy'));
});
test('a damaged submarine still fires opening torpedoes, with severe damage causing only scratch',()=>{
  const p=prepareBattle([ship],[enemy(1572)],{kind:'asw'}),sub=p.foes[0];
  const full=scenarioPower(sub,sub.hp,'openingTorpedo','lineAhead',random(1));
  const medium=scenarioPower(sub,sub.hp*.5,'openingTorpedo','lineAhead',random(1));
  const severe=scenarioPower(sub,sub.hp*.25,'openingTorpedo','lineAhead',random(1));
  assert(full>medium&&medium>0);assert.deepEqual(severe,{power:0,hits:1});
  const trace=[];
  // A high-HP submarine leaves the opening exchange alive but severely damaged.
  const weakened={...enemy(1572),hp:{min:100,max:100},armor:{min:0,max:0}};
  const attack={...ship,asw:{...ship.asw,power:100}};
  runScenario(prepareBattle([attack],[weakened],{kind:'asw'}),()=>.1,{trace});
  assert(trace.some(row=>row.stage==='openingTorpedo'&&row.side==='enemy'));
});
test('7-4 map ASW bonus changes real battle damage only for eligible hulls and nodes',()=>{
  const sub={...enemy(1572),hp:{min:1000,max:1000},armor:{min:0,max:0}};
  const compare=(stype,area,nodeId)=>runScenario(prepareBattle([{...ship,stype}],[sub],{kind:'asw',area,nodeId}),()=>.1).enemyHp[0];
  assert(compare(1,'7-4','J')<compare(1,'7-4','B'));
  assert.equal(compare(2,'7-4','J'),compare(2,'7-4','B'));
  assert.equal(compare(1,'1-5','J'),compare(1,'7-4','B'));
});
test('route opening ASW actually uses sonar accuracy rather than the old fixed chance',()=>{
  const sub={...enemy(1572),hp:{min:1000,max:1000},armor:{min:0,max:0}};
  const hull={...ship,level:50,luck:12,evasion:60,torpedoEvasionBonus:0,
    asw:{...ship.asw,accuracy:{smallSonar:0,improvement:0}}};
  const sonar={...hull,asw:{...hull.asw,accuracy:{smallSonar:10,improvement:0}}};
  const run=actor=>runScenario(prepareBattle([actor],[sub],{kind:'asw',hitModel:'route',enemyFormation:'lineAhead'}),()=>.85).enemyHp[0];
  assert(run(sonar)<run(hull),'the same roll hits with sonar and misses without it');
});
test('midpoint aircraft references apply symmetrically; bounds are not treated as wipeout odds',()=>{
  const aircraft=[{status:'known',attacks:[{powerMin:0,powerMax:120,referencePowers:[60]}]}];
  const p=prepareBattle([{...ship,hasAircraft:true}],[enemy(1510)],{ownAir:aircraft,enemyAir:aircraft});
  const trace=[];runScenario(p,()=>.1,{trace});
  assert(trace.some(row=>row.stage==='air'&&row.side==='own'));
  assert(trace.some(row=>row.stage==='air'&&row.side==='enemy'));
  const none=[{status:'known',attacks:[{powerMin:0,powerMax:0,referencePowers:[0]}]}];
  const noTrace=[];runScenario(prepareBattle([{...ship,hasAircraft:true}],[enemy(1510)],{ownAir:none,enemyAir:none}),()=>.1,{trace:noTrace});
  assert(!noTrace.some(row=>row.stage==='air'));
});
test('two-round aerial combat uses the second-round aircraft reading and labels fallback',()=>{
  const none=[{status:'known',attacks:[{powerMin:0,powerMax:0,referencePowers:[0]}]}];
  const second=[{status:'partial',reasons:['假设航空攻击不计蓝字加成，仅作基础参考，实际数值可能不同'],
    attacks:[{powerMin:50,powerMax:50,referencePowers:[50]}]}];
  const p=prepareBattle([{...ship,hasAircraft:true}],[enemy(1501)],{kind:'aerialCombat',ownAir:none,ownAirSecond:second}),trace=[];
  runScenario(p,()=>.1,{trace});
  assert(!trace.some(row=>row.stage==='air'&&row.side==='own'));
  assert(trace.some(row=>row.stage==='air2'&&row.side==='own'));
  assert(p.reasons.some(reason=>reason.includes('不计蓝字')));
  const fallback=prepareBattle([{...ship,hasAircraft:true}],[enemy(1501)],{kind:'aerialCombat',ownAir:none});
  assert(fallback.reasons.some(reason=>reason.includes('第二轮航空损耗按第一轮参考')));
});
test('opening night battle never runs aircraft or opening torpedo phases',()=>{
  const air=[{status:'known',attacks:[{powerMin:1000,powerMax:1000}]}];
  const ordinary=evaluateBattle([ship],[enemy(1501)],{kind:'nightBattle',samples:16,seed:11});
  const withAir=evaluateBattle([{...ship,openingTorpedo:true,hasAircraft:true}],[enemy(1501)],
    {kind:'nightBattle',samples:16,seed:11,ownAir:air});
  assert.equal(ordinary.ownImpact,withAir.ownImpact);assert.equal(ordinary.enemyImpact,withAir.enemyImpact);
});
test('partial aircraft and missing enemy anti-submarine data remain disclosed',()=>{
  const surface=evaluateBattle([{...ship,hasAircraft:true}],[enemy(1501)]);
  assert.equal(surface.status,'partial');assert(surface.reasons.some(r=>r.includes('航空')));
  const sub={...ship,stype:13,submarine:true};
  const underwater=evaluateBattle([sub],[enemy(1623)]);
  assert.equal(underwater.status,'partial');assert(underwater.reasons.some(r=>r.includes('对潜')));
});
test('documented enemy ASW is a real attack rather than zero or an invented value',()=>{
  const sub={...ship,stype:13,submarine:true,hp:20,initialHp:20,armor:5};
  const p=prepareBattle([sub],[enemy(1501)]);
  assert.equal(p.enemyMain[0].enemyAsw.status,'known');
  assert(!p.reasons.some(r=>r.includes('敌方对潜攻击力资料不完整')));
  assert.equal(scenarioPower(p.foes[0],p.foes[0].hp,'asw','lineAhead',random(1)),13);
  const traces=[];let damaged=0;
  for(let i=1;i<=32;i++){
    const trace=[],r=runScenario(p,random(i),{trace});
    if(trace.some(row=>row.phase==='asw'&&row.side==='enemy'))traces.push(trace);
    if(r.ownHp[0]<20)damaged++;
  }
  assert(traces.length>0);assert(damaged>0);
});
test('submarine fleet facing a normal carrier and documented destroyer keeps the actual ASW threat',()=>{
  const sub={...ship,stype:13,submarine:true,hp:20,initialHp:20,armor:5};
  const prepared=prepareBattle([sub],[enemy(1512),enemy(1502)],{includeNight:true});
  assert.equal(prepared.foes[0].aswCapable,false);
  assert.equal(prepared.foes[1].enemyAsw.status,'known');
  assert(prepared.foes[1].enemyAsw.powerMin>0);
  assert(!prepared.reasons.some(r=>r.includes('敌方对潜攻击力资料不完整')));
  assert(prepared.reasons.some(r=>r.includes('敌方对潜按已知攻击范围参考')));
});
test('land installation with bombers is not treated as harmless to submarines',()=>{
  const sub={...ship,stype:13,submarine:true,hp:20,initialHp:20,armor:5};
  const prepared=prepareBattle([sub],[enemy(1653)]);
  assert.equal(prepared.foes[0].aswCapable,true);
  assert.equal(prepared.foes[0].enemyAsw.status,'partial');
  assert(prepared.foes[0].enemyAsw.powerMax>0);
  assert(!prepared.reasons.some(r=>r.includes('敌方对潜攻击力资料不完整')));
});
test('Supply Depot daytime ASW needs a surviving bomber in the supplied slot readings',()=>{
  const sub={...ship,stype:13,submarine:true,torpedo:0,intrinsicTorpedo:0};
  const store={const:{$equips:{1:{api_name:'深海解放陸爆',api_type:[0,0,7],api_baku:11}}}};
  const target=enemy(1653);
  for(const count of [0,1]){
    const air=deriveEnemyAir(store,target,{slotRemaining:{0:0,1:0,2:0,3:count}});
    assert.equal(air.attacks.length,4);
    const prep=prepareBattle([sub],[target],{hitModel:'route',enemyAir:[air]}),trace=[];
    runScenario(prep,()=>.1,{trace});
    assert.equal(trace.some(row=>row.side==='enemy'&&row.phase==='asw'),count>0);
  }
});
test('enemy flagship carriers can attack at night using native fire and torpedo, not daytime carrier power',()=>{
  const p=prepareBattle([ship],[enemy(1528)],{kind:'nightBattle'});
  assert.equal(p.foes[0].nightCarrier,true);assert.equal(p.foes[0].nightBase,31);
  const value=scenarioPower(p.foes[0],p.foes[0].hp,'night','lineAhead',()=>.9);
  assert.equal(value.power,31);
  const normal=prepareBattle([ship],[enemy(1510)],{kind:'nightBattle'});
  assert.equal(scenarioPower(normal.foes[0],normal.foes[0].hp,'night','lineAhead',random(1)),0);
  const boss=prepareBattle([ship],[enemy(1586)],{kind:'nightBattle'});
  assert.equal(boss.foes[0].nightBase,193);
  assert.equal(scenarioPower(boss.foes[0],boss.foes[0].hp,'night','lineAhead',()=>.9).power,193);
});
test('missing own range and unreviewed enemy opening torpedo remain uncertain',()=>{
  const p=prepareBattle([{...ship,range:undefined}],[enemy(1501)]);
  assert.equal(p.status,'partial');assert(p.reasons.some(r=>r.includes('射程未知')));
  assert(p.reasons.some(r=>r.includes('先制雷击条件待确认')));
  const withMissingHp=prepareBattle([{...ship,hpEstimated:true}],[enemy(1501)]);
  assert(withMissingHp.reasons.some(r=>r.includes('当前耐久未知')));
});
test('land target is not a surface torpedo target and remains explicitly partial',()=>{
  const land={...enemy(1501),kind:'installation'};
  const p=prepareBattle([{...ship,openingTorpedo:true}],[land]);
  const result=runScenario(p,random(1));
  assert.equal(p.status,'partial');assert(p.reasons.some(r=>r.includes('陆上目标')));
  assert.deepEqual(result.enemyHp,[land.hp.max]);
});
test('verified pillbox accepts a target-specific gun reading while unknown equipment remains disclosed',()=>{
  const store=fixture(),s=store.info.ships[1],m=store.const.$ships[1];
  Object.assign(m,{api_stype:5,api_slot_num:1,api_maxeq:[0],api_ctype:0,api_aftershipid:'0',api_houg:[20,40],api_raig:[20,40]});
  store.const.$equips[500]={api_id:500,api_name:'测试主炮',api_type:[0,0,2,2],api_houg:0,api_raig:0,api_baku:0};
  store.info.equips[101]={api_id:101,api_slotitem_id:500,api_level:0};
  Object.assign(s,{api_slot:[101],api_slot_ex:0,api_karyoku:[20,40],api_raisou:[20,40],api_kyouka:[0,0,0,0,0]});
  const land=enemy(1665),reading=buildGroundAttack(store,{id:1,slots:[101],ex:0},land);
  const p=prepareBattle([ship],[land],{ground:[[reading]],enemyFormation:'lineAhead'});
  assert(!p.reasons.some(r=>r.includes('陆上目标的装备特效')));
  const trace=[];runScenario(p,()=>.2,{trace});
  assert(trace.some(row=>row.side==='own'&&row.phase==='shelling'));
  assert(!trace.some(row=>row.side==='own'&&row.phase.includes('Torpedo')));
  const missing=prepareBattle([ship],[land],{enemyFormation:'lineAhead'});
  assert(missing.reasons.some(r=>r.includes('陆上目标的装备特效')));
});
test('missing enemy formation is disclosed, and night damage reflects medium damage',()=>{
  const unknown=prepareBattle([ship],[enemy(1501)]);
  assert(unknown.reasons.some(r=>r.includes('敌方阵形未知')));
  const known=prepareBattle([ship],[enemy(1501)],{enemyFormation:'lineAhead'});
  assert(!known.reasons.some(r=>r.includes('敌方阵形未知')));
  assert.equal(scenarioPower({...ship,side:'own',nightBase:100},15,'night','lineAhead',()=>.9).power,70);
});
test('carrier shelling applies formation before cap and an unarmed carrier cannot shell',()=>{
  const carrier={...ship,side:'own',stype:7,carrier:true,armedCarrier:true,carrierRaw:300,carrierPower:228};
  assert.equal(scenarioPower(carrier,30,'shelling','doubleLine',random(1)),224);
  assert.equal(scenarioPower({...carrier,armedCarrier:false,carrierRaw:null},30,'shelling','lineAhead',random(1)),0);
  const torp={...ship,side:'own',torpedoRaw:240,torpedoPower:187};
  assert.equal(scenarioPower(torp,30,'torpedo','doubleLine',random(1)),183);
  assert.equal(scenarioPower({...torp,side:'enemy',torpedo:0},30,'torpedo','lineAhead',random(1)),0);
  const enemyCarrier={...carrier,side:'enemy',fire:65,torpedo:4};
  assert.equal(scenarioPower(enemyCarrier,30,'shelling','lineAhead',random(1)),65);
  assert.equal(scenarioPower(enemyCarrier,30,'shelling','lineAhead',random(1),10),80);
  assert.equal(scenarioPower({...carrier,carrierRaw:100},30,'shelling','lineAhead',random(1),5),107);
  assert.equal(scenarioPower(enemyCarrier,30,'torpedo','lineAhead',random(1)),0);
});
test('armor-blocked hits use remaining-HP scratch damage, ignore ammo and cannot sink',()=>{
  const heavy={hp:100,armor:100};
  assert.equal(hitDamage(1,heavy,()=>0,1,false,0,50),3);
  assert.equal(hitDamage(1,heavy,()=>.999,0,false,0,50),6);
  assert.equal(hitDamage(1,heavy,()=>.999,0,false,0,1),0);
});
test('one blocked shell preserves large enemy HP and binary64 scratch rounding in MVP damage',()=>{
  const gun={...ship,torpedo:0,intrinsicTorpedo:0};
  // HP, seed, scratch index, damage. At 10016 HP the sum falls just below 740;
  // in the last case HP * roll rounds up to a whole index before flooring.
  const cases=[
    [60,13,5,3],[88,3,9,5],[9999,1,1735,738],[10000,1,1735,738],
    [10001,1,1735,738],[10016,1,1738,739],[65538,384,534,3974],
    [67108610,54,2063355,4191584],[67108861,1859980468,60467880,8863962]
  ];
  for(const [hp,seed,index,loss] of cases){
    const p=prepareBattle([gun],[{...enemy(1501),hp,armor:512,torpedo:0}]);
    const rng=random(seed),rolls=[];
    const result=runScenario(p,()=>{const roll=rng();rolls.push(roll);return roll;},{conditions:[49]});
    assert.equal(result.status,'estimated');
    assert.equal(Math.floor(hp*rolls[5]),index,`scratch index at ${hp} HP`);
    assert.deepEqual(result.enemyHp,[hp-loss],`remaining HP at ${hp} HP`);
    assert.deepEqual(result.mvpDamage,[loss],`MVP damage at ${hp} HP`);
  }
});
test('route battle includes friendly critical damage without changing legacy battle callers',()=>{
  const foe={...enemy(1501),hp:{min:1000,max:1000},armor:{min:0,max:0}};
  const own={...ship,hp:1000,initialHp:1000,armor:1000,fire:100,torpedo:0,intrinsicTorpedo:0,
    asw:{...ship.asw,opening:false}};
  const legacy=runScenario(prepareBattle([own],[foe],{kind:'battle'}),()=>.1);
  const route=runScenario(prepareBattle([own],[foe],{kind:'battle',hitModel:'route'}),()=>.1);
  assert(route.enemyHp[0]<legacy.enemyHp[0]);
});
test('enemy combined fleets use escort, torpedo, main, then second shelling with correct target groups',()=>{
  const tough=id=>({...enemy(id),hp:{min:1000,max:1000},armor:{min:1000,max:1000}});
  const battleship={...ship,stype:8,hp:1000,initialHp:1000,armor:1000,fire:10};
  const p=prepareBattle([battleship,battleship],[tough(1501)],{
    escort:[tough(1502)],enemyFormation:'第三警戒航行序列'});
  assert.equal(p.combined,true);assert.equal(p.enemyFormation,'combinedThird');
  assert.equal(p.enemyMain.length,1);assert.equal(p.enemyEscort.length,1);
  const trace=[],r=runScenario(p,random(12),{trace});
  const stages=[...new Set(trace.map(e=>e.stage))];
  assert.deepEqual(stages,['escortShell','torpedo','mainShell','secondShell']);
  assert(trace.filter(e=>e.side==='own'&&e.stage==='escortShell').every(e=>e.targetGroup==='escort'));
  assert(trace.filter(e=>e.side==='own'&&e.stage==='mainShell').every(e=>e.targetGroup==='main'));
  assert(trace.filter(e=>e.side==='enemy'&&e.stage==='torpedo').every(e=>e.attacker>=p.mainCount));
  assert.equal(r.enemyMainHp.length,1);assert.equal(r.enemyEscortHp.length,1);
  const targets=new Set();for(let seed=1;seed<=128;seed++){
    const seen=[];runScenario(p,random(seed),{trace:seen});
    for(const e of seen.filter(row=>row.side==='own'&&row.stage==='secondShell'))targets.add(e.targetGroup);
  }
  assert.deepEqual([...targets].sort(),['escort','main']);
});
test('enemy combined 6-5 uses real separate main and escort formations',()=>{
  const {formationRecords}=require('../../../src/domain/combat/combat_encounters');
  const formation=formationRecords(require('../../../data/sortie/encounters/6-5.json').nodes.M).formations[0];
  assert.equal(formation.ships.length,6);assert.equal(formation.escort.length,6);
  const p=prepareBattle([ship,ship],formation.ships,{escort:formation.escort,enemyFormation:formation.formation[0]});
  assert.notEqual(p.status,'unknown');assert.equal(p.enemyMain.length,6);assert.equal(p.enemyEscort.length,6);
  const r=runScenario(p,random(42));assert.equal(r.enemyMainHp.length,6);assert.equal(r.enemyEscortHp.length,6);
  assert(p.reasons.some(reason=>reason.includes('夜战')));
});
test('a carrier sunk by the first base wave cannot launch or contribute fleet air control in combined battle',()=>{
  const carrier=enemy(1512),escort=enemy(1501);
  const store={const:{$equips:{1:{api_name:'深海棲艦戦',api_type:[0,0,6]},
    2:{api_name:'深海棲艦爆',api_type:[0,0,7],api_baku:3},3:{api_name:'深海棲艦攻',api_type:[0,0,8],api_raig:4}}}};
  const air=deriveEnemyAir(store,carrier);
  assert.equal(air.attacks.length,2);
  const prep=prepareBattle([ship],[carrier],{escort:[escort],hitModel:'route',enemyAir:[air]});
  const slots=require('../../../src/domain/combat/enemy_land_air').formationSlots({enemyShips:[carrier]});
  const wave={rid:1,reconMultiplier:1,slots:[{slotId:1,itemId:1,type:47,count:18,aa:0,proficiency:[0,0],torpedo:10}]};
  prep.landBase={waves:[wave,wave],enemyAirPower:10,enemySlots:slots};
  prep.enemyDay={slots,ownAir:10};
  prep.fleetAirDefense={weights:[0],defense:0,cutins:[],states:['loss']};
  const trace=[],out=runScenario(prep,()=>0,{trace});
  assert.deepEqual(trace.filter(row=>row.stage==='landBase').map(row=>row.target),[0,1]);
  assert.equal(trace.find(row=>row.phase==='airControl').enemyAir,0);
  assert(!trace.some(row=>row.phase==='air'&&row.side==='enemy'));
  assert.equal(out.damageByEnemy[0],0);
});
test('combined aircraft strike with destroyed escort skips its shelling round',()=>{
  const main={...enemy(1501),kind:'installation',hp:{min:1000,max:1000},armor:{min:1000,max:1000}};
  const escort={...enemy(1502),hp:{min:2,max:2},armor:{min:0,max:0}};
  const own={...ship,hp:1000,initialHp:1000,armor:1000,hasAircraft:true};
  const p=prepareBattle([own],[main],{escort:[escort],ownAir:[{status:'known',attacks:[{powerMin:1000,powerMax:1000}]}]});
  const trace=[],r=runScenario(p,()=>.6,{trace});
  assert.equal(r.enemyEscortHp[0],0);assert(!trace.some(row=>row.stage==='escortShell'));
});
test('enemy combined night target follows tentative escort damage threshold',()=>{
  const main=[{hp:100}],escort=Array.from({length:3},()=>({hp:100}));
  assert.equal(combinedNightTarget(main,escort,[100],[100,100,100]),'escort');
  assert.equal(combinedNightTarget(main,escort,[100],[0,100,0]),'main');
  assert.equal(combinedNightTarget(main,escort,[0],[0,100,0]),'escort');
  assert.equal(combinedNightTarget(main,escort,[100],[0,0,0]),'main');
});
test('optional combined night engages only selected enemy component',()=>{
  const tough=id=>({...enemy(id),hp:{min:1000,max:1000},armor:{min:1000,max:1000}});
  const own={...ship,hp:1000,initialHp:1000,armor:1000,stype:8};
  const main=[tough(1501)],escort=[tough(1501),tough(1502)];
  const p=prepareBattle([own],main,{escort,includeNight:true});
  const trace=[],r=runScenario(p,random(1),{trace});
  assert.equal(r.nightTarget,'escort');assert(p.reasons.some(reason=>reason.includes('夜战去向为参考')));
  assert(trace.some(row=>row.stage==='night'));
  assert(trace.filter(row=>row.stage==='night'&&row.side==='own').every(row=>row.targetGroup==='escort'));
  assert(trace.filter(row=>row.stage==='night'&&row.side==='enemy').every(row=>row.attacker>=p.mainCount));
});
test('RE intrinsic ASW targets submarines at night even with aircraft emptied',()=>{
  const sub={...ship,stype:13,submarine:true,hp:20,initialHp:20,armor:5};
  const p=prepareBattle([ship,sub],[enemy(1562)],{kind:'nightBattle',enemyAir:[{status:'known',attacks:[{slot:3,planesMin:0,planesMax:0}]}]});
  assert.equal(p.foes[0].nightAswCapable,true);assert.equal(p.foes[0].nightAsw.eligible,true);
  assert(p.foes[0].nightAsw.powerMax>0);
  const trace=[];runScenario(p,()=>.1,{trace});
  assert(trace.some(row=>row.side==='enemy'&&row.phase==='nightAsw'&&row.target===1));
});
test('ordinary enemy aircraft-only carrier does not divert night attack to submarines',()=>{
  const sub={...ship,stype:13,submarine:true,hp:20,initialHp:20};
  const p=prepareBattle([ship,sub],[enemy(1510)],{kind:'nightBattle'});
  assert.equal(p.foes[0].nightAswCapable,false);
  const trace=[];runScenario(p,()=>.1,{trace});
  assert(!trace.some(row=>row.side==='enemy'&&row.phase==='nightAsw'));
});
test('night intrinsic-ASW ship prioritizes submarines; aircraft-only BBV targets surface instead',()=>{
  const escort={...ship,asw:{status:'known',normal:true,opening:true,power:90,penetration:0,hull:50}};
  const tough=id=>({...enemy(id),hp:{min:1000,max:1000},armor:{min:1000,max:1000}});
  const night=prepareBattle([escort],[tough(1532),tough(1501)],{kind:'nightBattle'}),trace=[];
  runScenario(night,()=>.1,{trace});
  assert(trace.some(row=>row.side==='own'&&row.phase==='nightAsw'&&row.target===0));
  const aviation=prepareBattle([{...escort,stype:10,asw:{...escort.asw,hull:0}}],[tough(1532),tough(1501)],{kind:'nightBattle'}),other=[];
  runScenario(aviation,()=>.1,{trace:other});
  assert(other.some(row=>row.side==='own'&&row.phase==='night'&&row.target===1));
});
test('unknown night ASW priority conservatively diverts eligible BBV but not a carrier unable to act',()=>{
  const tough=id=>({...enemy(id),hp:{min:1000,max:1000},armor:{min:1000,max:1000}});
  const bbv={...ship,stype:10,asw:{status:'known',normal:true,opening:false,power:60,penetration:0,hull:40}},
    carrier={...ship,stype:7,hasAircraft:true,asw:{status:'known',normal:true,opening:false,power:60,penetration:0,hull:40}};
  const p=prepareBattle([bbv,carrier],[tough(1532),tough(1501)],{kind:'nightBattle',
    ownNight:[{status:'known',available:false},{status:'known',available:false}]});
  assert(p.reasons.some(reason=>reason.includes('假设')&&reason.includes('低估火力')));
  assert.equal(p.allies[0].nightAswCapable,true);assert.equal(p.allies[1].nightAswCapable,false);
  assert.deepEqual(scenarioPower(p.allies[0],p.allies[0].hp,'nightAsw','lineAhead',random(1)),{power:0,hits:1});
  const trace=[];runScenario(p,()=>.1,{trace});
  assert(trace.some(row=>row.side==='own'&&row.attacker===0&&row.phase==='nightAsw'));
  assert(!trace.some(row=>row.side==='own'&&row.attacker===1&&row.stage==='night'));
});
test('unmodelled aviation against land wastes the launch instead of retargeting a surface ship',()=>{
  const land={...enemy(1501),kind:'installation',hp:{min:1000,max:1000},armor:{min:1000,max:1000}},
    surface={...enemy(1501),hp:{min:1000,max:1000},armor:{min:1000,max:1000}},
    own={...ship,stype:7,hasAircraft:true,armedCarrier:true,carrierRaw:100};
  const ground=[[{status:'unknown'},null]],air=[{status:'known',attacks:[{powerMin:200,powerMax:200}]}];
  const p=prepareBattle([own],[land,surface],{ownAir:air,ground});
  assert(p.reasons.some(reason=>reason.includes('假设航空开幕对陆上目标伤害为零')));
  const trace=[];runScenario(p,()=>0,{trace});
  assert(!trace.some(row=>row.side==='own'&&row.phase==='air'));
});
test('own night carrier requires explicit capability and cannot normally attack at half health',()=>{
  const carrier={...ship,stype:7,hasAircraft:true,armedCarrier:true,carrierRaw:100};
  const p=prepareBattle([carrier],[enemy(1501)],{kind:'nightBattle',ownNight:[{status:'known',available:true,power:100,modes:[]}]});
  assert.equal(p.allies[0].nightCarrier,true);
  const trace=[];runScenario(p,()=>.1,{initialHp:[15],trace});
  assert(!trace.some(row=>row.side==='own'&&row.stage==='night'));
});
test('ordinary boss can opt into night battle, while day-only encounters do not',()=>{
  const tough={...enemy(1501),hp:{min:1000,max:1000},armor:{min:1000,max:1000}};
  const own={...ship,hp:1000,initialHp:1000,armor:1000};
  const day=prepareBattle([own],[tough]),night=prepareBattle([own],[tough],{includeNight:true});
  const t1=[],t2=[];runScenario(day,random(2),{trace:t1});runScenario(night,random(2),{trace:t2});
  assert(!t1.some(row=>row.stage==='night'));assert(t2.some(row=>row.stage==='night'));
});
test('enemy day-to-night ASW is a scratch-only attack rather than opening-night ASW power',()=>{
  const sub={...ship,stype:13,submarine:true,hp:100,initialHp:100,armor:5,fire:0,torpedo:0,intrinsicTorpedo:0};
  const p=prepareBattle([sub],[enemy(1501)],{includeNight:true});
  assert.deepEqual(scenarioPower(p.foes[0],p.foes[0].hp,'nightAsw','lineAhead',random(1)),{power:0,hits:1});
  const trace=[];runScenario(p,()=>.1,{trace});
  assert(trace.some(row=>row.stage==='night'&&row.phase==='nightAsw'));
});
test('enemy combined daytime-to-night ASW retains actual opening-night style power',()=>{
  const sub={...ship,stype:13,submarine:true,hp:100,initialHp:100,armor:5,fire:0,torpedo:0,intrinsicTorpedo:0};
  const p=prepareBattle([sub],[enemy(1502)],{escort:[enemy(1501)],includeNight:true});
  assert.equal(p.foes[1].nightAsw.status,'known');
  assert(scenarioPower(p.foes[1],p.foes[1].hp,'nightAsw','lineAhead',random(1))>0);
});
test('night aviation distinguishes unknown losses, known remaining planes, and ordinary carriers',()=>{
  const store=require('../../helpers/workbench_fixture')(),master=store.const.$ships[1],hull=store.info.ships[1];
  Object.assign(master,{api_name:'赤城改二戊',api_stype:11,api_slot_num:2,api_maxeq:[10,4],api_houg:[30,90],api_raig:[0,0],api_aftershipid:'0',api_ctype:0});
  Object.assign(hull,{api_slot:[-1,-1],api_slot_ex:0,api_maxhp:80,api_nowhp:80,api_kyouka:[0,0,0,0,0],api_lucky:[20,99]});
  store.const.$equips[10]={api_id:10,api_name:'夜间舰攻',api_type:[0,0,8,46],api_raig:10,api_baku:0,api_houg:0,api_tais:0};
  store.info.equips[10]={api_id:10,api_slotitem_id:10,api_level:0};
  const entry={id:1,slots:[10,-1],ex:0},before=JSON.stringify([store,entry]);
  const uncertain=deriveOwnNight(store,entry);
  assert.equal(uncertain.status,'partial');assert.equal(uncertain.available,null);
  assert.equal(uncertain.powerMin,0);assert(uncertain.powerMax>0);
  const known=deriveOwnNight(store,entry,{slotRemaining:{0:[5,5]}});
  assert.equal(known.status,'known');assert.equal(known.available,true);
  assert.equal(known.powerMin,known.powerMax);
  assert.deepEqual(deriveOwnNight(store,entry,{slotRemaining:{0:[0,0]}}),{status:'known',available:false,reasons:[]});
  assert.equal(JSON.stringify([store,entry]),before);
  master.api_name='赤城改二';
  assert.deepEqual(deriveOwnNight(store,entry),{status:'known',available:false,reasons:[]});
});
function specialFleet(names){
  const store=fixture();
  for(let i=1;i<=6;i++){
    Object.assign(store.const.$ships[i],{api_name:names[i-1]||`测试舰${i}`,api_stype:9,
      api_houg:[100,100],api_raig:[20,100],api_ctype:0,api_aftershipid:'0'});
    Object.assign(store.info.ships[i],{api_nowhp:100,api_maxhp:100,api_karyoku:[100,100],api_raisou:[20,100],
      api_kyouka:[0,0,0,0,0],api_lucky:[40,99],api_lv:99});
  }
  const entries=Array.from({length:6},(_,i)=>({id:i+1,slots:[-1,-1],ex:0}));
  const {projectedHull}=require('../../../src/domain/combat/combat_projection');
  return {fleet:entries.map(entry=>projectedHull(store,entry)),special:deriveFleetSpecial(store,entries)};
}
test('salvos keep their gear multiplier after the day cap and never rescale the night badge',()=>{
  const {salvoPower}=require('../../../src/domain/combat/special_attacks');
  assert.equal(salvoPower(270,2,1.5,.8),327);
  assert.equal(salvoPower(270,2,1.5,1.2),345);
  const {fleet,special}=specialFleet(['大和改二','武蔵改二','長門改二']);
  const foe={...enemy(1501),hp:10000,armor:0,fire:0,torpedo:0};
  const prep=kind=>prepareBattle(fleet,[foe],{special:{...special,rate:1},kind,hitModel:'route',ownFormation:special.formation});
  const fire=(p,engagement)=>runScenario(p,()=>.3,{engagement});
  const day=prep('battle'),night=prep('nightBattle');
  assert(fire(day,.6).specialUsed);
  assert(fire(day,.6).damageByOwn[0]<fire(day,1).damageByOwn[0]);
  assert.deepEqual(fire(night,.6),fire(night,1.2));
});
test('Yamato triple charges only the participants, once, and only after a real activation',()=>{
  const {fleet,special}=specialFleet(['大和改二','武蔵改二','長門改二']);
  assert.equal(special.attackKind,'yamatoTriple');
  const foe={...enemy(1501),hp:10000,armor:0,fire:0,torpedo:0};
  const prepare=options=>prepareBattle(fleet,[foe],{special,ownFormation:special.formation,...options});
  const day=prepare(),fire=prep=>runScenario(prep,()=>.1);
  const first=fire(day);
  assert.equal(first.specialUsed,true);
  assert.deepEqual(first.specialAmmoCost,[.16,.16,.16,0,0,0]);
  const sameShots=fire({...day,special:{...special,attackKind:'colorado'}});
  assert.deepEqual(first.damageByOwn,sameShots.damageByOwn);
  assert.equal(sameShots.specialAmmoCost,null);
  const pair=specialFleet(['大和改二','武蔵改二']);
  const pairResult=fire(prepareBattle(pair.fleet,[foe],{special:pair.special,ownFormation:pair.special.formation}));
  assert.equal(pairResult.specialUsed,true);assert.equal(pairResult.specialAmmoCost,null);
  assert.equal(runScenario(day,()=>.1,{specialUsed:true}).specialAmmoCost,null);
  assert.equal(fire(prepare({special:{...special,rate:0}})).specialAmmoCost,null);
  assert.equal(fire(prepare({ownFormation:'lineAhead'})).specialAmmoCost,null);
  assert.equal(runScenario(day,()=>.1,{initialHp:[100,50,100,100,100,100]}).specialAmmoCost,null);
  assert.deepEqual(fire(prepare({kind:'nightBattle'})).specialAmmoCost,[.08,.08,.08,0,0,0]);
  assert.deepEqual(fire(prepare({includeNight:true})).specialAmmoCost,[.24,.24,.24,0,0,0]);
  assert.deepEqual(fire(prepare({includeNight:true,escort:[foe]})).specialAmmoCost,[.24,.24,.24,0,0,0]);
  const swept=prepare({ownAir:[{attacks:[{powerMin:11000,powerMax:11000}]}]});
  assert.equal(fire(swept).specialUsed,false);assert.equal(fire(swept).specialAmmoCost,null);
});
test('prior ammo costs affect each friendly attacker separately, with the scalar as fallback',()=>{
  const foe={...enemy(1501),hp:10000,armor:0,fire:10,torpedo:0};
  const fleet=Array.from({length:4},()=>({...ship,hp:400,initialHp:400,fire:100,torpedo:0,armor:0}));
  const prep=prepareBattle(fleet,[foe],{kind:'nightBattle'});
  const options={specialUsed:true,ammo:.8,ammoByShip:[.48,.54,1]};
  const result=runScenario(prep,()=>.1,options);
  assert.deepEqual(result.damageByOwn,[48,54,100,80]);
  assert.deepEqual(result.damageByEnemy,runScenario(prep,()=>.1).damageByEnemy);
  assert.equal(result.specialAmmoCost,null);
});
test('special shelling requires the explicit matching reference formation and cannot fire twice',()=>{
  const {fleet,special}=specialFleet(['Nelson改']);
  assert.equal(special.status,'known');assert.equal(special.label,'Nelson Touch');
  assert.equal(special.formation,'doubleLine');assert(special.rate>0&&special.rate<1);
  const foe={...enemy(1501),hp:{min:1000,max:1000},armor:{min:1000,max:1000}};
  const unchosen=prepareBattle(fleet,[foe],{special});
  assert.equal(unchosen.special,null);assert(unchosen.reasons.some(reason=>reason.includes('未明确选择')));
  const wrong=prepareBattle(fleet,[foe],{special,ownFormation:'lineAhead'});assert.equal(wrong.special,null);
  const selected=prepareBattle(fleet,[foe],{special,ownFormation:'doubleLine'});
  assert(selected.special);assert(selected.reasons.some(reason=>reason.includes('实际须选阵形')));
  const withSpecial=[],alreadyUsed=[];
  assert.equal(runScenario(selected,()=>.1,{trace:withSpecial}).specialUsed,true);
  assert.equal(runScenario(selected,()=>.1,{specialUsed:true,trace:alreadyUsed}).specialUsed,true);
  assert(withSpecial.filter(row=>row.side==='own'&&row.stage==='shelling').length>
    alreadyUsed.filter(row=>row.side==='own'&&row.stage==='shelling').length);
  const missing={...special,rate:null};assert.equal(prepareBattle(fleet,[foe],{special:missing,ownFormation:'doubleLine'}).special,null);
});
