'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {formationRecords}=require('../../src/domain/combat/combat_encounters');
const {deriveEnemyAir}=require('../../src/domain/combat/combat_air_asw');
const {prepareBattle,runScenario,random}=require('../../src/domain/combat/combat_battle');
const {compile,packet,CONTROL,EXTENDED}=require('../../native/combat/packet.cjs');
const {reference,assertMatch}=require('../../native/combat/reference.cjs');
const {summarize}=require('../../native/combat/summary.cjs');
const {Runner,listDevices}=require('../../native/combat/runner.cjs');
const dir=process.env.FA_COMBAT_DIR;

// Actual D formation, synthetic equipment masters and friendly AA. The final
// installation has three launches but no applicable surface-combat stats.
function raid(){
  const node=require('../../data/sortie/encounters/5-6.json').nodes.D;
  const enemy=formationRecords(node).formations.find(r=>r.pattern===6);
  const $equips=[['深海空要塞(偵察型)',3],['深海解放陸爆Ace',16],['深海双発陸爆',12],['深海解放陸爆',11]]
    .map(([api_name,api_baku],i)=>({api_id:1500+i,api_name,api_baku,api_raig:0,api_type:[0,0,7]}));
  const enemyAir=enemy.ships.map(s=>deriveEnemyAir({const:{$equips}},s,{nodeKind:node.kind}));
  const friendly=Array.from({length:6},()=>({status:'known',stype:2,hp:30,armor:16,evasion:49,
    luck:12,fire:10,torpedo:42,range:1,condition:49}));
  const prepared=prepareBattle(friendly,enemy.ships,{area:'5-6',nodeId:'D',kind:node.kind,enemyAir,
    ownFormation:'diamond',enemyFormation:enemy.formation[0],hitModel:'route'});
  prepared.fleetAirDefense={weights:[100,40,40,40,40,40],defense:30,states:['parity'],
    cutins:[{id:1,position:0,roll:.4,fixed:7,multiplier:1.7}]};
  return {name:'5-6 D',prepared,options:{conditions:[20,29,33,49,52,53],fuel:.6}};
}

test('5-6 D compiles all 15 enemy launches without inventing ground stats',()=>{
  const {prepared:p,options}=raid(),s=p.foes[3];
  assert.equal(s.id,1889);assert(s.installation);
  assert.deepEqual(p.enemyAir[3].attacks.map(a=>a.planesMax),[9,9,12]);
  const table=compile(p,options);
  assert.equal(table?.[1],EXTENDED);assert.equal(table[table[CONTROL+1]],15);
  assert.deepEqual([s.armor,s.fire,s.torpedo],[null,null,null]);
  const trace=[],result=runScenario(p,random(1),{...options,trace});
  assert.equal(result.enemyLost,0);
  assert.equal(trace.filter(a=>a.phase==='airDefense'&&a.enemy===3).length,3);
});

test('missing armor is not valid for defenders, other node kinds or inconsistent raid inputs',()=>{
  const {prepared,options}=raid();
  for(const change of [p=>p.allies[0].armor=null,p=>p.foes[0].armor=null,p=>p.foes[3].installation=false,
    p=>p.foes[3].armor=undefined,p=>p.foes[3].armor=NaN,p=>p.foes[3].armor=513,p=>p.foes[3].fire=0,
    p=>p.foes[3].torpedo=0,p=>p.foes[3].hp=0,p=>p.kind='aerialCombat',p=>p.kind='battle',
    p=>p.enemyAir[3].unresolvedAttack=true,p=>p.enemyAir[3].attacks[0].planesMax=NaN]){
    const p=structuredClone(prepared);change(p);
    assert.equal(compile(p,options),null,String(change));
  }
  // Unlike an enemy-only raid, a raid with land bases can damage installations.
  const base=require('../../tools/bench/dynamic-air-cases.cjs').dynamicAirCases().find(({prepared:p})=>
    p.kind==='aerialRaid'&&p.landBase&&p.foes.some(s=>s.installation));
  assert(base&&compile(base.prepared,base.options));
  Object.assign(base.prepared.foes.find(s=>s.installation),{armor:null,fire:null,torpedo:null});
  assert.equal(compile(base.prepared,base.options),null);
});

if(dir)test('5-6 D native raid matches JS on next draw, interception, damage and summary',async()=>{
  const c=raid(),{prepared,options}=c,table=compile(prepared,options);
  const seeds=Uint32Array.from({length:129},(_,i)=>Math.imul(i+1,0x9e3779b1));
  const detail=reference(prepared,options,seeds),summary=summarize(prepared,detail,seeds,options);
  for(const args of [['--cpu','2'],...(await listDevices(dir)).map((_,i)=>['--gpu',String(i)])]){
    const runner=new Runner(dir,args);
    try{
      assertMatch(detail,await runner.run(packet(table,seeds)),c,seeds);
      assert.deepEqual(await runner.run(packet(table,seeds,{summary:true})),summary);
    }finally{await runner.close();}
  }
});
