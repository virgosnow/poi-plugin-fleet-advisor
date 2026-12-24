'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const path=require('node:path'),{spawnSync}=require('node:child_process');
const battle=require('../../src/domain/combat/combat_battle');
const {cases}=require('../../tools/bench/combat-cases.cjs');
const {dynamicAirCases}=require('../../tools/bench/dynamic-air-cases.cjs');
const {enemyCombinedCases}=require('../../tools/bench/enemy-combined-cases.cjs');
const {compile,packet,MAX_ENEMY_HP}=require('../../native/combat/packet.cjs');
const {reference,assertMatch}=require('../../native/combat/reference.cjs');
const {summarize}=require('../../native/combat/summary.cjs');
const {Runner,listDevices}=require('../../native/combat/runner.cjs');
const dir=process.env.FA_COMBAT_DIR;
const seeds=Uint32Array.from({length:129},(_,i)=>Math.imul(i+1,0x9e3779b1));

// Only one friendly shot. The sixth draw selects the scratch index after
// target selection, the hit roll and armor. Values are from runScenario.
const boundaries=[ // HP, seed, index, JS damage
  [60,13,5,3],[88,3,9,5],[10016,1,1738,739],[65538,384,534,3974],
  [67108610,54,2063355,4191584],
  // hp*random rounds up to the next integer; mul_hi alone loses one HP.
  [67108861,1859980468,60467880,8863962]
];
function surface(hp){
  const c=cases()[2];
  Object.assign(c.prepared.allies[0],{torpedo:0,torpedoRaw:0,intrinsicTorpedo:0});
  Object.assign(c.prepared.foes[0],{hp,armor:512});
  return c;
}
function combined(){
  const c=enemyCombinedCases()[0];
  for(const s of c.prepared.foes)s.hp=s.index===0?MAX_ENEMY_HP:65535;
  return c;
}

test('single blocked hits preserve binary64 index and scratch rounding at integer boundaries',()=>{
  for(const [hp,seed,index,loss] of boundaries){
    const {prepared,options}=surface(hp),rng=battle.random(seed),rolls=[];
    const result=battle.runScenario(prepared,()=>{const draw=rng();rolls.push(draw);return draw;},options);
    assert.equal(Math.floor(hp*rolls[5]),index);
    assert.deepEqual(result.enemyHp,[hp-loss]);assert.deepEqual(result.mvpDamage,[loss]);
    const exactIndex=Number((BigInt(hp)*BigInt(rolls[5]*2**32))>>32n);
    assert.notEqual(Math.floor((3*hp+4*exactIndex)/50),loss);
  }
});

test('enemy HP does not scale packet size; ordinary and combined packets reject unsafe summary totals',()=>{
  assert.equal(MAX_ENEMY_HP,Math.floor(0xffffffff/64));
  for(const {prepared:p,options:o} of [surface(1),combined()]){
    const target=p.foes.at(-1),length=compile(p,o).length;
    for(const hp of [1,1024,10000,65535,65536,MAX_ENEMY_HP]){
      target.hp=hp;
      const table=compile(p,o);assert.equal(table.length,length);assert.equal(table[table[7]],0x53435231);
    }
    for(const hp of [0,1.5,MAX_ENEMY_HP+1,2**32+1]){target.hp=hp;assert.equal(compile(p,o),null);}
    target.hp=10000;p.allies[0].hp=513;assert.equal(compile(p,o),null);
  }
});

// Recreate a v1 frame with the original triangular table and absolute pointers.
function legacy(c){
  const table=compile(c.prepared,c.options),start=table[7],maxHp=c.prepared.foes[0].hp;
  const extra=maxHp*(maxHp+1)/2-1,t=new Uint32Array(table.length+extra);
  t.set(table.subarray(0,start));t.set(table.subarray(start+1),start+extra+1);t[6]+=extra;
  for(let k=68;k<start;k+=4)if(t[k]===2)t[k+3]+=extra;
  for(let hp=1,k=start;hp<=maxHp;hp++)for(let i=0;i<hp;i++)t[k++]=Math.floor(hp*.06+i*.08);
  return t;
}
if(dir){
  test('CPU and every GPU match JS on blocked hits, high-HP installations, LBAS, main and escort fleets',async()=>{
    const ground=dynamicAirCases()[10];
    assert(ground.prepared.landBase&&ground.prepared.foes[0].installation);
    for(const s of ground.prepared.foes)if(s.installation)s.hp=s.index===0?MAX_ENEMY_HP:65535;
    const fixtures=[];
    function add(c,draws=seeds,table=compile(c.prepared,c.options)){
      assert(table,c.name);
      const gold=reference(c.prepared,c.options,draws);
      fixtures.push({c,draws,table,gold,summary:summarize(c.prepared,gold,draws,c.options)});
    }
    for(const [hp,seed] of boundaries)add(surface(hp),Uint32Array.of(seed));
    for(const hp of [1,10000,65535,MAX_ENEMY_HP])add(surface(hp));
    add(ground);add(combined());
    const old=surface(60);add(old,seeds,legacy(old));
    for(const args of [['--cpu','6'],...(await listDevices(dir)).map((_,i)=>['--gpu',String(i)])]){
      const runner=new Runner(dir,args);
      try{
        for(const {c,draws,table,gold,summary} of fixtures){
          assertMatch(gold,await runner.run(packet(table,draws)),c,draws);
          assert.deepEqual(await runner.run(packet(table,draws,{summary:true})),summary);
        }
      }finally{await runner.close();}
    }
  });
  test('host rejects unknown scratch formats, legacy high HP offsets and summary overflow before dispatch',()=>{
    for(const {prepared,options} of [surface(65535),combined()]){
      const t=compile(prepared,options),hp=prepared.combined?34:38,initial=prepared.combined?16:39;
      for(const change of [d=>d[t[7]]=123,d=>d[t[7]]=0,d=>d[initial]=d[hp]=MAX_ENEMY_HP+1]){
        const input=packet(t,Uint32Array.of(13));change(input);
        const r=spawnSync(path.join(dir,'combat.exe'),['--cpu','1'],{input,timeout:10000,windowsHide:true});
        assert.equal(r.status,1);assert.equal(r.stdout.length,0);assert.match(r.stderr.toString(),/Invalid/);
      }
    }
  });
}
