'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {scoringMode}=require('../../../src/domain/combat/sortie_goal');
const {scoreForecast,fishingYield}=require('../../../src/domain/combat/sortie_score');
const {balancedScore}=require('../../../src/domain/combat/sortie_summary');
const near=(a,b)=>assert(Math.abs(a-b)<1e-9,`${a} != ${b}`);
const cost={fuel:120000,ammo:0,steel:0,repairFuel:0,buckets:0};
function results(id,visits,s,a){
  return {journeys:{samples:100,completed:visits},cost,
    target:id?{id,visits,sVictories:s,aOrBetter:a}:null};
}

test('paired S replaces only the 60% outcome after pooling visits across branches',()=>{
  const {forecastSummary}=require('../../../src/domain/combat/sortie_summary');
  const d={branches:[{...results('Z',80,45,60),weight:.25},{...results('Z',40,10,30),weight:.75}]};
  d.branches[0].target.supportedSVictories=60;
  d.branches[1].target.supportedSVictories=25;
  const read=()=>scoreForecast({},{route:{area:'5-6',encounterStage:'after'}},{},d,.8);
  near(forecastSummary(d).bossS,.375);
  near(read().outcome,.675);near(read().value,.2*.4+.6*.675+.2*.5);
  d.branches[0].target.sVictories=70;
  near(forecastSummary(d).bossS,.5);near(read().outcome,.675);
  d.branches[1].target.sVictories=35;
  near(forecastSummary(d).bossS,.875);near(read().outcome,.675);
  d.branches[1].target.sVictories=10;
  d.branches[0].target.sVictories=45;
  delete d.branches[0].target.supportedSVictories;
  near(read().outcome,.375);
});
test('active gauges pool actual flagship kills per visit, including paired support, then revert to S',()=>{
  const d={branches:[{...results('Z',80,10,60),weight:.25,path:['Z']},{...results('Z',40,5,30),weight:.75,path:['Z']}]};
  Object.assign(d.branches[0].target,{flagshipSunk:40,supportedFlagshipSunk:60,supportedSVictories:20});
  Object.assign(d.branches[1].target,{flagshipSunk:10,supportedFlagshipSunk:30,supportedSVictories:10});
  const read=(encounterStage,extra={})=>scoreForecast({},{route:{area:'5-6',encounterStage,...extra}},{},d,.8);
  for(const stage of ['before','final']){
    const r=read(stage);
    assert.equal(r.mode,'kill');
    near(r.arrival,.4);near(r.outcome,.75);near(r.value,.2*.4+.6*.75+.2*.5);
  }
  for(const r of [read('after'),read('priorCleared'),read('notCleared',{priorGaugeCleared:true})]){
    assert.equal(r.mode,'balanced');near(r.outcome,.25);
  }
  delete d.branches[0].target.supportedFlagshipSunk;
  near(read('before').outcome,.35);
  delete d.branches[0].target.flagshipSunk;
  assert.equal(read('before'),null);
  const empty=scoreForecast({},{route:{area:'5-5',encounterStage:'final'}},{},results('S',0,0,0));
  assert.equal(empty.outcome,0);
});
test('resource score follows the last node, including a battle after pickup and both longer 2-4 paths',()=>{
  for(const [area,nodes,mode] of [['2-4','BGHI','balanced'],['2-4','BGHIK','arrival'],['2-4','BCGHIKN','arrival'],
    ['2-1','CED','balanced'],['2-1','CEF','balanced'],['6-3','ACEGHJ','balanced'],['7-4','O','arrival']]){
    assert.equal(scoringMode({area},{resource:true,nodes:[...nodes]}),mode);
  }
  const d={branches:[{...results(null,80),path:[...'BCFA'],weight:.25,probability:.25},
    {...results('I',50,20,40),path:[...'BCGHI'],weight:.75,probability:.75}]};
  const score=scoreForecast({},{route:{area:'2-4'}},{resource:true},d);
  near(score.value,.25*(.8*.8+.2*.5)+.75*(.2*.5+.6*.4+.2*.5));
  near(score.arrival,.575);near(score.outcome,.4);
});
test('S-rank unlocks, training and specified ranks use conditional S while arrival gimmicks ignore it',()=>{
  for(const [area,id,option,mode] of [['7-5','M',{phase:'gimmick'},'balanced'],['1-6','N',{},'arrival'],
    ['5-6','R',{phase:'gimmick'},'arrival'],['5-2','C',{training:true},'balanced'],
    ['6-5','M',{questRank:'A'},'balanced'],['2-2','B',{questKind:'transport'},'balanced'],
    ['5-1','J',{},'balanced'],['6-5','M',{questRank:'S'},'balanced']]){
    const r=scoreForecast({},{route:{area,encounterStage:'before'}},option,results(id,80,20,70),.75);
    assert.equal(r.mode,mode);
    near(r.value,mode==='arrival'?.8*.6+.2*.5:.2*.6+.6*.25+.2*.5);
  }
});
test('safe arrival favors reliability at 80/20 and uses arrival alone for unknown costs',()=>{
  const reliable=balancedScore(.95,null,1200),cheap=balancedScore(.80,null,600);
  near(reliable,.86);
  near(cheap,.80);
  assert(reliable>cheap);
  assert.equal(balancedScore(.95,null,null),.95);
});
test('saury counts pure A and S at G even when no fleet reaches M, without a second arrival factor',()=>{
  const d={...results('M',0,0,0),nodes:[{id:'G',visits:80,sVictories:40,aOrBetter:60},
    {id:'M',visits:0,sVictories:0,aOrBetter:0}]};
  const r=scoreForecast({},{route:{area:'3-3'}},{saury:true},d);
  near(r.amount,.5*3734/10775+.25*48/443);
  near(r.reference,3734/10775+5853/9252);
  near(r.value,.6*r.amount/r.reference+.2*.5);
  delete d.nodes[0].aOrBetter;
  assert.equal(fishingYield('3-3',[d]),null);
});
test('transport forecast normalizes capped TP against the same stage reference and pools branches',()=>{
  const store={info:{ships:{1:{api_ship_id:1}},maps:{56:{api_gauge_type:3,api_gauge_num:1,
    api_required_defeat_count:280,api_defeat_count:272}}},const:{$ships:{1:{api_stype:16}}}};
  const report={scheme:{ships:[{id:1,slots:[]}]},route:{area:'5-6',phase:'gauge1',encounterStage:'before'}};
  const score=scoreForecast(store,report,{nodes:['G'],tpReference:8},{branches:[
    {...results('G',80,60,70),weight:.5},{...results('G',20,0,10),weight:.5}]});
  near(score.amount,.6*8+.2*6);
  assert.equal(score.sVictoryTP,9,'show full hull capacity even with only 8 TP remaining');
  const bypass=results('G',20,10,20);
  bypass.target.transport={s:0,a:0};
  const unload=results('G',80,60,70);
  unload.target.transport={s:8,a:6};
  const partial=scoreForecast(store,report,{nodes:['G'],tpReference:8},{branches:[
    {...unload,weight:.5},{...bypass,weight:.5}]});
  near(partial.amount,.6*8+.1*6);
  assert.equal(partial.sVictoryTP,9);
  assert.equal(scoreForecast(store,report,{nodes:['G']},bypass).sVictoryTP,0);
  const loaded=scoreForecast(store,report,{nodes:['G'],tpReference:40},results('G',80,0,80));
  assert.equal(loaded.sVictoryTP,9,'an all-A sample still shows the configured fleet S capacity');
  near(loaded.amount,6);
  near(partial.arrival,.5);
  near(score.value,balancedScore(.5,score.amount/8,1200));
  const task=scoreForecast(store,report,{questRank:'A'},results('G',80,60,70));
  assert.equal(task.mode,'balanced');
  near(task.outcome,.75);
});
