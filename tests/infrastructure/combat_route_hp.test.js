'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {edgeCases}=require('../../tools/bench/route-edge-cases.cjs');
const {scenarioPlan}=require('../../src/domain/combat/combat_battle');
const {routeReference}=require('../../native/combat/route_reference.cjs');
const {routeMetrics}=require('../../native/combat/route_metrics.cjs');
const {routePacket,unpackRoute,summarizeRoute}=require('../../native/combat/route_packet.cjs');
const {routeBatches}=require('../../native/combat/route_batch.cjs');
const {Runner,listDevices}=require('../../native/combat/runner.cjs');
const dir=process.env.FA_COMBAT_DIR,seed=7,samples=129;
const mixedHp=[65535,1024,9999,10000,16384];

// Copy prepared actors only. In particular, keep the distribution's formation
// identities and never edit a shared enemy master or the real map records.
function withHp(step,values){
  const foes=step.prep.foes.map((foe,i)=>({...foe,hp:values[i]??foe.hp}));
  const prep={...step.prep,foes,enemyMain:foes};
  return {...step,prep,plan:scenarioPlan(prep)};
}
function fixture(name,base,steps=base.steps){
  const context={...base,steps,samples};
  const journeys=routeReference(context,seed,samples);
  return {name,context,journeys,expected:{probe:journeys.slice(0,64),metrics:routeMetrics(context,journeys)}};
}
let rows;
test.before(()=>{
  const cases=Object.fromEntries(edgeCases().map(({name,context})=>[name,context]));
  const exit=cases['1-6-terminal-exit'],smoke=cases['smoke-enemy-distribution'];
  const salvo=cases['yamato-salvo-ammo'],base=cases['lbas-split'];
  const [opening,target]=smoke.steps;
  rows=[
    fixture('v1 terminal',exit,[withHp(exit.steps[0],[9999])]),
    // Only a non-default enemy draw needs wide HP, and not on its flagship.
    fixture('v2 variants',smoke,[opening,{...target,alternatives:target.alternatives.map((row,i)=>
      i===2?withHp(row,{3:10000}):row)}]),
    fixture('v4 ordinary',base),
    fixture('v4 mixed',base,base.steps.map(step=>withHp(step,mixedHp))),
    fixture('v3 boundary',salvo,[salvo.steps[0],withHp(salvo.steps[1],{5:1024})])
  ];
});

test('JS journeys fight wide enemies beyond the qualification prefix, including damaged and intact HP',()=>{
  const [exit,variants,ordinary,mixed,boundary]=rows.map(row=>row.journeys.slice(64));
  assert(exit.some(j=>!j.steps[0].result.stopped&&j.steps[0].result.enemyHp[0]===9999));
  const draws=variants.filter(j=>j.reachedTarget).map(j=>j.steps[1]);
  assert.deepEqual(new Set(draws.map(s=>s.variant)),new Set([1,2,3]));
  assert(draws.some(s=>s.variant===3&&s.result.enemyHp[3]>1023));
  assert(boundary.some(j=>j.reachedTarget&&j.steps[1].result.enemyHp[5]===1024));
  assert(ordinary.some(j=>j.reachedTarget&&j.steps[1].result.enemyHp.every(hp=>hp<=1023)));
  assert(mixed.some(j=>j.stoppedBeforeTarget&&j.steps.length===1&&j.steps[0].result.severe));
  const targets=mixed.filter(j=>j.reachedTarget).map(j=>j.steps[1].result.enemyHp);
  for(const [i,hp] of mixedHp.entries()){
    assert(targets.some(values=>values[i]===hp),`missing intact ${hp} HP`);
    assert(targets.some(values=>values[i]>0&&values[i]<hp),`missing damaged ${hp} HP`);
  }
});

function packets(){
  return rows.map(({name,context})=>{
    const request=routePacket(context,seed,samples);
    assert(request,`${name}: routePacket rejected prepared route`);
    return request;
  });
}
test('JS route packets and FAK1 accept ordinary and wide v1–4 routes without a mode override',()=>{
  const requests=packets(),frames=[...routeBatches(requests)];
  assert.notDeepEqual(requests[2].data,requests[3].data);
  assert.equal(frames.length,1);
  const [{members,output}]=frames;
  assert.equal(members.length,requests.length);
  let end=0;
  for(const [i,{request,owner,offset,length}] of members.entries()){
    assert.equal(request,requests[i]);assert.equal(owner,i+1);
    assert.equal(offset,end);assert(length>0);end+=length;
  }
  assert.equal(end,output);
});

if(dir)test('full, resident compact and mixed FAK1 results preserve exact wide HP against JS on CPU and GPU',async()=>{
  const requests=packets();
  for(const args of [['--cpu','2'],...(await listDevices(dir)).map((_,i)=>['--gpu',String(i)])]){
    const runner=new Runner(dir,args);
    try{
      for(const [i,request] of requests.entries()){
        const {name,journeys,expected}=rows[i],label=`${args.join(' ')} ${name}`;
        const actual=unpackRoute(request,await runner.runRoute(request));
        assert.deepEqual(actual,journeys,`${label} detail`);
        for(const mode of ['resident','replay']){
          const words=await runner.runRoute(request,{resident:true,compact:true});
          assert.equal(runner.lastTransfer.reseed,mode==='replay',label);
          assert.deepEqual(summarizeRoute(request,words,64,true),expected,`${label} ${mode}`);
        }
      }
      for(const frame of routeBatches(requests)){
        const words=await runner.runRoutes(frame);
        for(const {request,owner,offset,length} of frame.members){
          const {name,expected}=rows[owner-1],part=words.subarray(offset,offset+length);
          assert.deepEqual(summarizeRoute({...request,owner},part,64,true),expected,`${args.join(' ')} FAK1 ${name}`);
        }
      }
    }finally{await runner.close();}
  }
});
