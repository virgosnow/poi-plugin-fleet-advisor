'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {spawnSync}=require('node:child_process'),path=require('node:path');
const {destroyers}=require('../../tools/bench/ground-cases.cjs');
const {projectedHull}=require('../../src/domain/combat/combat_projection');
const {formationRecords}=require('../../src/domain/combat/combat_encounters');
const {buildGroundAttack}=require('../../src/domain/combat/combat_ground');
const {prepareBattle,runScenario}=require('../../src/domain/combat/combat_battle');
const {compile,packet,CONTROL}=require('../../native/combat/packet.cjs');
const {reference,assertMatch}=require('../../native/combat/reference.cjs');
const {Runner,listDevices}=require('../../native/combat/runner.cjs');
const dir=process.env.FA_COMBAT_DIR;

function fixture(radar,level=80,kind='nightBattle'){
  const store={info:{ships:{},equips:{}},const:{$ships:{},$equips:{}}};
  const [entry]=destroyers(store,1);
  const target=formationRecords(require('../../data/sortie/encounters/6-4.json').nodes.N)
    .formations.flatMap(f=>f.ships).find(s=>s.apiId===1665);
  store.const.$equips[14]={api_id:14,api_name:'61cm四連装魚雷',api_type:[0,0,5,5],api_raig:7,api_houg:0,api_leng:1};
  store.const.$equips[88].api_saku=5;
  store.info.equips[entry.slots[1]].api_slotitem_id=14;
  if(radar)store.info.equips[entry.slots[2]].api_slotitem_id=88;
  store.info.ships[entry.id].api_lv=level;
  const ground=[[buildGroundAttack(store,entry,target)]],friendly=[projectedHull(store,entry)];
  const prepared=prepareBattle(friendly,[target],{kind,includeNight:kind==='battle',ground,hitModel:'route',
    area:'6-4',nodeId:'N',ownFormation:'lineAhead',enemyFormation:'lineAhead'});
  prepared.foes[0].hp=10000;
  return {name:`ground-${kind}-${radar}-${level}`,prepared,options:{conditions:[53]}};
}

test('a generic surface gun/torpedo CI never rolls against land; radar tests once, with a separate hit count draw',()=>{
  const run=(c,rolls)=>{
    let pos=0;
    const r=runScenario(c.prepared,()=>rolls[pos++]??.99,c.options);
    assert.equal(r.status,'estimated');return [pos,r.enemyHp[0]];
  };
  const plain=fixture(false),radar=fixture(true),young=fixture(true,79);
  for(const c of [plain,radar,young])assert.deepEqual(c.prepared.blockingReasonCodes,[]);
  assert.equal(plain.prepared.allies[0].nightModes[0].id,'mainTorpedo');
  const original=run(plain,[]);
  const unarmed=structuredClone(plain);unarmed.prepared.allies[0].nightModes=[];
  assert.deepEqual(original,run(unarmed,[]));
  assert.equal(run(radar,[.5,.99])[0],original[0]+1);
  assert.equal(run(young,[.5,0])[0],original[0]+1);
  assert.equal(run(radar,[.5,0,2/3])[0],original[0]+2);
  assert.equal(run(radar,[.5,0,2/3-1e-9])[0],original[0]+3);
});

if(dir)test('ground radar CI and single-hit fallback match JS on CPU and OpenCL, including contact and pursuit',async()=>{
  const seeds=Uint32Array.from({length:1025},(_,i)=>Math.imul(i+1,0x9e3779b1));
  const cases=[fixture(false),fixture(true,79),fixture(true),fixture(true,95,'battle')];
  cases[2].prepared.practiceNightContact={states:['openingNight'],own:{candidates:[{shipIndex:0,rate:.8,bonus:7}]},enemy:{candidates:[]}};
  const rows=cases.map((c,i)=>{
    const t=compile(c.prepared,c.options);assert(t,c.name);
    const row=t[t[CONTROL+1]+19]+5;
    assert.equal(t[row+6],[0,1,3,3][i]);
    return {c,input:packet(t,seeds),row,expected:reference(c.prepared,c.options,seeds)};
  });
  for(const args of [['--cpu','6'],...(await listDevices(dir)).map((_,i)=>['--gpu',String(i)])]){
    const runner=new Runner(dir,args);
    try{for(const {c,input,expected} of rows)assertMatch(expected,await runner.run(input),c,seeds);}
    finally{await runner.close();}
  }
  const {input,row}=rows[2];input[row+6]=4;
  const result=spawnSync(path.join(dir,'combat.exe'),['--cpu','1'],{input,windowsHide:true,timeout:5000});
  assert.equal(result.status,1);assert.equal(result.stdout.length,0);assert.match(result.stderr.toString(),/Invalid frame/);
});
