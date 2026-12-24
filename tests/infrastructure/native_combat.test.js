'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const path=require('node:path'),os=require('node:os'),fs=require('node:fs');
const {spawnSync}=require('node:child_process');
const {cases}=require('../../tools/bench/combat-cases.cjs');
const {MAGIC,VERSION,STRIDE,compile,packet,decode}=require('../../native/combat/packet.cjs');
const {reference,assertMatch}=require('../../native/combat/reference.cjs');
const {Runner,simulateBatch,listDevices}=require('../../native/combat/runner.cjs');
const battle=require('../../src/domain/combat/combat_battle');
const dir=process.env.FA_COMBAT_DIR;
const seeds=Uint32Array.from([0,1,0xffffffff,17,17,...Array.from({length:128},(_,i)=>Math.imul(i+1,0x9e3779b1))]);
const equalResults=(p,o,results)=>{
  const plan=battle.scenarioPlan(p);
  for(const [i,seed] of seeds.entries())assert.deepEqual(results[i],battle.runScenario(p,battle.random(seed),{...o,plan}));
};
function boundaries(){
  const [surface,sub]=cases();
  sub.prepared.allies[0].asw.penetration=Math.sqrt(7);
  sub.options={initialHp:[8,15,16,30],conditions:[19,28,32,53],ammoByShip:[0,.2,.5,.9],fuel:.35};
  const stop=structuredClone(sub);stop.options.initialHp[0]=7;
  surface.prepared.foes.push({...surface.prepared.foes[0],index:1,openingTorpedo:true,armor:11.3});
  surface.prepared.allies[0].openingTorpedo=true;
  surface.options={conditions:[100,19],specialUsed:true};
  return [surface,sub,stop];
}

test('integer armor matches JS at both ends of every roll interval, including zero armor',()=>{
  for(let armor=0;armor<=512;armor++){
    const target={armor,hp:1},rolls=Math.max(1,armor);
    for(let i=0;i<rolls;i++){
      const defense=Math.ceil((7*armor+6*i)/10);
      for(const draw of [Math.ceil(i*2**32/rolls),Math.ceil((i+1)*2**32/rolls)-1]){
        const rng=()=>draw/2**32;
        for(const power of [defense,defense+1,65535,196605]){
          const actual=battle.hitDamage(power,target,rng);
          if(actual!==power-defense)assert.fail(`armor ${armor}, draw ${draw}, power ${power}: ${actual}`);
        }
      }
    }
  }
});

test('only full-ammo integer armor uses a bounded three-word damage row',()=>{
  const {prepared:p,options:o}=cases()[2],gun=68+2*12*3*6*4;
  for(const [armor,ammo,expected] of [[0,1,0x41520000],[512,1,0x41520200],[511.5,1,512],[511.5,.99,512],[512,.99,0x414d0200]]){
    p.foes[0].armor=armor;
    const table=compile(p,{...o,ammo});
    assert.equal(table[gun],2);assert.equal(table[table[gun+3]],expected);
  }
});

test('ammo penalty anchors and decrement masks reproduce every JS armor roll including bit 31',()=>{
  const {prepared:p,options:o}=cases()[2],gun=68+2*12*3*6*4;
  p.allies[0].fire=350;
  const power=battle.scenarioPower(p.allies[0],p.allies[0].hp,'shelling',p.ownFormation,null,0,0,o.engagement);
  let highBit=false;
  for(const armor of [1,2,31,32,33,63,64,65,127,160,255,511,512])for(const ammo of [0,.1,.45,.6,.88,.99,1-Number.EPSILON]){
    const target=p.foes[0];target.armor=armor;
    const t=compile(p,{...o,ammo}),row=t[gun+3];
    assert.equal(t[row],0x414d0000|armor);
    for(const crit of [0,1]){
      let damage;
      for(let i=0;i<armor;i++){
        const block=row+1+4*(i>>5)+crit,bit=i%32;
        if(!bit)damage=t[block];
        else if(t[block+2]&(1<<bit)){damage--;if(bit===31)highBit=true;}
        for(const draw of [Math.ceil(i*2**32/armor),Math.ceil((i+1)*2**32/armor)-1]){
          const expected=battle.hitDamage(crit?Math.floor(power*1.5):power,target,()=>draw/2**32,ammo,false,0,1);
          assert.equal(damage,expected,`${armor}/${ammo}/${i}/${crit}`);
        }
      }
    }
  }
  assert(highBit);
});

test('FAC1 round-trips settled JS fields, ordered samples and independent per-node seeds',()=>{
  for(const c of [...cases(),...boundaries()]){
    const {prepared:p,options:o}=c,before=structuredClone(c),table=compile(p,o),msg=packet(table,seeds);
    assert.deepEqual([...msg.slice(0,4)],[MAGIC,VERSION,msg.length,seeds.length]);
    assert.deepEqual(msg.slice(msg[6]),seeds);
    const oracle=reference(p,o,seeds);
    equalResults(p,o,Array.from(seeds,(_,i)=>decode(p,o,oracle,i)));
    assert.deepEqual(c,before);
    assert.deepEqual(oracle.slice(3*STRIDE,3*STRIDE+38),oracle.slice(4*STRIDE,4*STRIDE+38));
    assert.throws(()=>packet(table,new Uint32Array(0)),/seed count/);
    assert.throws(()=>packet(table,new Uint32Array(524289)),/seed count/);
    const wrong=oracle.slice();wrong[33]^=1;
    assert.throws(()=>assertMatch(oracle,wrong,c,seeds),/seed 0 .*openingAsw/);
  }
});

test('unsupported stages, malformed targets, unknown inputs and invalid modifiers never enter the kernel',async()=>{
  const [c,sub]=cases(),p=c.prepared;
  for(const change of [{kind:'aerialRaid'},{status:'unknown'},{hitModel:'practice'},{combined:true},
    {includeNight:true,practiceNightContact:{}},{special:{}},{ownDay:[]},{ownJet:{}},{landBase:{}},{enemyDay:{}},{ownSpotting:[]},
    {blockingReasonCodes:['friendlyAswUnknown']},{foes:p.foes.concat(sub.prepared.foes)},
    {allies:p.allies.map(s=>({...s,stype:7}))}])assert.equal(compile({...p,...change}),null);
  for(const options of [{trace:[]},{initialHp:[31,30]},{conditions:[19]},{ammoByShip:[1,NaN]},
    {smokeLevel:4},{smokeLevel:-1},{fuel:-1},{engagement:2}])assert.equal(compile(p,options),null);
  const options={smokeLevel:2,trace:[]};
  const row=await simulateBatch({prepared:p,options,seeds});
  assert.equal(row.backend,'js');assert.deepEqual(row.failures,[]);equalResults(p,options,row.results);
});

test('missing native binary falls back to JS; cancellation never retries a batch',async t=>{
  const folder=fs.mkdtempSync(path.join(os.tmpdir(),'fa-missing-'));
  t.after(()=>fs.rmdirSync(folder));
  const input={...cases()[0],dir:folder,gpu:0,seeds};
  const row=await simulateBatch(input);
  assert.deepEqual(row.failures.map(f=>f.backend),['gpu','cpu']);assert.equal(row.backend,'js');
  equalResults(input.prepared,input.options,row.results);
  await assert.rejects(simulateBatch({...input,signal:AbortSignal.abort()}),{name:'AbortError'});
});

// Native CI and local builds opt in with an explicit external build directory.
if(dir){
  test('persistent CPU and all visible OpenCL devices match every sample and phase',async()=>{
    const devices=await listDevices(dir);
    for(const args of [['--cpu','1'],['--cpu','6'],...devices.map((_,i)=>['--gpu',String(i)])]){
      const runner=new Runner(dir,args);
      try{
        for(const c of [...cases(),...boundaries()]){
          const {prepared:p,options:o}=c;
          const out=await runner.run(packet(compile(p,o),seeds));
          assertMatch(reference(p,o,seeds),out,c,seeds);
          equalResults(p,o,Array.from(seeds,(_,i)=>decode(p,o,out,i)));
        }
      }finally{assert.equal(await runner.close(),0);}
    }
  });
  test('the native reader rejects invalid lengths, versions, permutations and table references before simulation',()=>{
    const {prepared,options}=cases()[0],msg=packet(compile(prepared,options),seeds);
    const record=msg.findIndex((x,i)=>i>=68&&i%4===0&&x===2);
    assert(record>=68);
    const row=msg[record+3];assert.equal(msg[row]>>>16,0x4152);
    for(const [pos,value] of [[0,0],[1,2],[2,4194305],[3,0],[4,7],[6,10],[8,0],[11,6],
      [record+3,msg.length],[row,0],[row,0x41520201],[row+1,65536],[row+2,196606]]){
      const bad=msg.slice();bad[pos]=value;
      const result=spawnSync(path.join(dir,'combat.exe'),['--cpu','1'],{input:bad,timeout:5000});
      assert.equal(result.status,1);assert.equal(result.stdout.length,0);assert.match(result.stderr.toString(),/Invalid frame/);
    }
  });
  test('AM rows reject out-of-range anchors, impossible masks and truncated blocks before dispatch',()=>{
    const {prepared:p,options:o}=cases()[2];p.foes[0].armor=33;
    const msg=packet(compile(p,{...o,ammo:.88}),seeds),gun=68+2*12*3*6*4;
    const row=msg[gun+3];assert.equal(msg[row],0x414d0021);
    for(const [pos,value] of [[row,0x414d0000],[row,0x414d0201],[row+1,65536],[row+2,196606],
      [row+3,1],[row+8,2],[row+7,0x80000000]]){
      const bad=msg.slice();bad[pos]=value;
      const r=spawnSync(path.join(dir,'combat.exe'),['--cpu','1'],{input:bad,timeout:5000,windowsHide:true});
      assert.equal(r.status,1);assert.equal(r.stdout.length,0);assert.match(r.stderr.toString(),/Invalid frame/);
    }
    const short=msg.slice();short[gun+3]=short[6]-2;short[short[6]-2]=0x414d0001;
    const r=spawnSync(path.join(dir,'combat.exe'),['--cpu','1'],{input:short,timeout:5000,windowsHide:true});
    assert.equal(r.status,1);assert.equal(r.stdout.length,0);assert.match(r.stderr.toString(),/Invalid frame/);
  });
  test('even a correctly framed but numerically wrong GPU probe cannot win',async t=>{
    const c=cases()[0],original=Runner.prototype.run;
    let calls=0;
    t.mock.method(Runner.prototype,'run',async function(input,opts){
      if(calls++===0){
        const probe=seeds.slice(0,64),wrong=reference(c.prepared,c.options,probe);
        wrong[0]++;return wrong;
      }
      return original.call(this,input,opts);
    });
    const row=await simulateBatch({...c,dir,seeds,gpu:0});
    assert.equal(row.backend,'cpu');assert.equal(row.failures.length,1);
    assert.match(row.failures[0].reason,/seed 0/);equalResults(c.prepared,c.options,row.results);
  });
  test('bad device falls back as a whole, in-flight cancellation and deadline terminate the child',async()=>{
    const c=cases()[1],row=await simulateBatch({...c,dir,seeds,gpu:9999});
    assert.equal(row.backend,'cpu');assert.equal(row.failures.length,1);equalResults(c.prepared,c.options,row.results);
    const controller=new AbortController(),pending=simulateBatch({...c,dir,seeds,signal:controller.signal});
    controller.abort();await assert.rejects(pending,{name:'AbortError'});
    const runner=new Runner(dir,['--cpu','1']);
    try{
      const input=packet(compile(c.prepared,c.options),new Uint32Array(524288));
      await assert.rejects(runner.run(input,{timeoutMs:1}),/timeout/);
      await assert.rejects(runner.run(input),/timeout/);
    }finally{await runner.close();}
  });
}
