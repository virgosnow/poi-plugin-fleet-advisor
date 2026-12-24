'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {submarineRoutes}=require('../../tools/bench/submarine-cases.cjs');
const {jetCases}=require('../../tools/bench/jet-cases.cjs');
const {enemyReading}=require('../../tools/bench/combined-cases.cjs');
const {projectedHull}=require('../../src/domain/combat/combat_projection');
const {deriveFriendlyAir}=require('../../src/domain/combat/combat_air_asw');
const {formationRecords}=require('../../src/domain/combat/combat_encounters');
const {formationSlots}=require('../../src/domain/combat/enemy_land_air');
const battle=require('../../src/domain/combat/combat_battle');
const {compile,packet,JOINT,ADVANCED}=require('../../native/combat/packet.cjs');
const {reference,assertMatch}=require('../../native/combat/reference.cjs');
const {summarize}=require('../../native/combat/summary.cjs');
const {Runner,listDevices}=require('../../native/combat/runner.cjs');
const dir=process.env.FA_COMBAT_DIR;
const seeds=Uint32Array.from({length:129},(_,i)=>Math.imul(i+1,0x9e3779b1));

// Reuse only the synthetic tender and carrier, not the submarines or the
// original encounters. The tender's recon slots do not launch any attacks.
function cases(){
  const {store,scheme}=submarineRoutes().find(r=>r.name==='6-1-06'),entry=scheme.ships[0];
  const tender=projectedHull(store,entry),air=deriveFriendlyAir(store,entry,{nodeKind:'battle'});
  const cv=scheme.ships[1],ordinary=projectedHull(store,cv),jets=jetCases()[0].prepared;
  const launch=deriveFriendlyAir(store,cv,{nodeKind:'battle',slotRemaining:store.info.ships[cv.id].api_onslot});
  const node=require('../../data/sortie/encounters/1-4.json').nodes.L;
  const enemy=formationRecords(node).formations.at(-1);
  return [false,true].map(jet=>{
    const prepared=battle.prepareBattle([tender,jet?jets.allies[0]:ordinary],enemy.ships,{area:'1-4',nodeId:'L',hitModel:'route',
      includeNight:true,ownNight:[null,{status:'known',available:false}],enemyFormation:enemy.formation[0],
      ownAir:[air,jet?jets.ownAir[0]:launch],enemyAir:enemy.ships.map(enemyReading)});
    prepared.enemyDay={slots:formationSlots({enemyShips:enemy.ships}),ownAir:60};
    prepared.fleetAirDefense={weights:[64,72],defense:24,states:['parity'],cutins:[]};
    if(jet)prepared.ownJet=[{attacks:[]},jets.ownJet[0]];
    return {name:jet?'1-4-jet':'1-4-air',prepared,options:{conditions:[53,32],ammoByShip:[.8,1]}};
  });
}
const fixtures=cases();
test('surface tender fires as a gunship while other ships conduct air and jet attacks',()=>{
  for(const {prepared:p,options:o,name} of fixtures){
    assert.equal(p.allies[0].stype,20);assert(p.allies[0].hasAircraft);
    assert.equal(compile(p,o)?.[1],p.ownJet?ADVANCED:JOINT,name);
    const seen=new Set();
    for(const seed of seeds){
      const trace=[];battle.runScenario(p,battle.random(seed),{...o,trace});
      for(const a of trace){
        if(a.phase==='airDefense')seen.add('defense');
        if(a.side!=='own'||a.target==null)continue;
        if(a.stage==='jet'||a.stage==='air')assert.equal(a.attacker,1);
        seen.add(a.attacker+':'+a.stage);
      }
    }
    for(const key of ['defense','0:shelling','0:night','1:air'])assert(seen.has(key),key);
    assert.equal(seen.has('1:jet'),!!p.ownJet);
  }
});
test('unresolved or attacking tenders and unverified compound phases stay on JS',()=>{
  for(const mutate of [p=>p.ownAir[0]=null,p=>p.ownAir[0].status='partial',p=>p.ownAir[0].unresolvedAttack=true,
    p=>p.ownAir[0]=p.ownAir[1],p=>p.ownJet[0]=p.ownJet[1],p=>p.ownJet[0]=null,
    p=>p.ownJet[0].status='unknown',p=>p.ownJet[0].unresolvedAttack=true,p=>p.allies[0].asw.opening=null,
    p=>p.allies[0].openingTorpedo=true,p=>p.allies[0].asw.status='unknown',p=>p.allies[0].stype=19,
    p=>p.foes[2].submarine=true,p=>p.foes[2].installation=true,p=>p.special={},p=>p.landBase={}]){
    const p=structuredClone(fixtures[1].prepared);mutate(p);
    assert.equal(compile(p),null,String(mutate));
  }
});
if(dir)test('1-4 tender air and jet details, RNG and summaries match JS on CPU and every GPU',async()=>{
  const rows=fixtures.map(c=>({...c,table:compile(c.prepared,c.options),gold:reference(c.prepared,c.options,seeds)}));
  for(const args of [['--cpu','6'],...(await listDevices(dir)).map((_,i)=>['--gpu',String(i)])]){
    const runner=new Runner(dir,args);
    try{
      for(const row of rows){
        assertMatch(row.gold,await runner.run(packet(row.table,seeds)),row,seeds);
        assert.deepEqual(await runner.run(packet(row.table,seeds,{summary:true})),summarize(row.prepared,row.gold,seeds,row.options));
      }
    }finally{await runner.close();}
  }
});
