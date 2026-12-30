'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {gaugeGoal}=require('../../src/domain/combat/sortie_goal');
const {capacity,expectedTP,alternatives,selectTransport}=require('../../src/recommendation/loadout/transport_gauge');
const progress=require('../../src/recommendation/boss_progress');
const {balancedScore}=require('../../src/domain/combat/sortie_summary');

test('the selected gauge determines progress until clear and explicit quests retain priority',()=>{
  const route={area:'7-5',encounterStage:'notCleared'},goal={destination:'T',rank:'S'};
  assert.equal(progress.mode(route,goal),'kill');
  assert.equal(progress.mode(route,{...goal,code:'task'}),'balanced');
  assert.equal(progress.mode({...route,encounterStage:'after'},goal),'balanced');
  assert.equal(progress.mode({...route,encounterStage:'unknown'},goal),'balanced');
  assert.equal(gaugeGoal(route,'M'),'balanced');
  assert.equal(gaugeGoal({area:'5-6'},'G'),'transport');
  assert.equal(gaugeGoal({area:'5-6',encounterStage:'after'},'G'),'balanced');
  assert.equal(gaugeGoal({area:'1-6'},'N'),'arrival');
});
test('an already beaten phase uses S while later active gauges use kills without changing enemy formations',()=>{
  const {evaluateNormalRoute}=require('../../src/domain/routes/normal_routes');
  const store=require('../helpers/workbench_fixture')();
  for(const [area,prior,active] of [['5-6','N','Z'],['7-5','Q','T']]){
    store.info.maps={[Number(area.replace('-',''))]:{api_gauge_type:1,api_gauge_num:3,api_required_defeat_count:3,api_defeat_count:2}};
    const earlier=evaluateNormalRoute(store,{area,phase:'gauge2'});
    const current=evaluateNormalRoute(store,{area,phase:'gauge3'});
    assert.equal(earlier.encounterStage,'notCleared');
    assert.equal(progress.mode(earlier,{destination:prior,rank:'S'}),'balanced');
    assert.equal(current.encounterStage,'final');
    assert.equal(progress.mode(current,{destination:active,rank:'S'}),'kill');
    assert.equal(progress.mode(current,{destination:active,rank:'S',code:'task'}),'balanced');
  }
});
test('transport counts hulls and equipped copies, floors a fleet A once and includes retreats',()=>{
  const store=require('../helpers/workbench_fixture')();
  const ships=[4,2,2,2,16,16].map((type,i)=>{
    store.const.$ships[i+1].api_stype=type;
    return {id:i+1,slots:[-1,-1],ex:-1};
  });
  const scheme={ships};
  assert.equal(capacity(store,scheme),33);
  for(const [id,type] of [[68,24],[75,30]]){
    store.info.equips[id]={api_slotitem_id:id};
    store.const.$equips[id]={api_id:id,api_type:[0,0,type,0]};
  }
  store.const.$shipTypes[16]={api_equip_type:{24:1,30:1}};
  store.const.$shipTypes[4]=store.const.$shipTypes[2]={api_equip_type:{}};
  const stock=[68,75].map(id=>({id,master:store.const.$equips[id]}));
  const rows=alternatives(store,{scheme},stock,[{id:5,keep:{0:true,1:true}},{id:6,keep:{0:true}}]);
  assert.equal(rows.length,1);
  assert.deepEqual(rows[0].scheme.ships[5].slots,[-1,68]);
  assert.equal(capacity(store,rows[0].scheme),41);
  assert.equal(expectedTP(41,.5,.75,1),41*.5+28*.25);
  assert.equal(expectedTP(41,.25,.375,.5),41*.5+28*.25);
  assert.equal(expectedTP(41,.5,.75,1,20),20*.75);
  assert.equal(expectedTP(41,.5,.75,1,35),35*.5+28*.25);
  assert.equal(expectedTP(41,0,0,0),0);
  const {remainingTransport}=require('../../src/domain/routes/map_gauge');
  store.info.maps={56:{api_gauge_type:3,api_gauge_num:1,api_required_defeat_count:280,api_defeat_count:265}};
  assert.equal(remainingTransport(store,'5-6','gauge1'),15);
  assert.equal(remainingTransport(store,'5-6','gauge2'),null);
  store.info.maps[56].api_gauge_type=1;
  assert.equal(remainingTransport(store,'5-6','gauge1'),null);
  assert.equal(expectedTP(41,.7,.6,1),null);
  assert.equal(expectedTP(41,.5,null,1),null);
  assert.equal(alternatives(store,{scheme:rows[0].scheme},stock).every(t=>t.gain===5),true);
  assert.equal(capacity(store,scheme),33);
});
test('transport uses one reference across fleets and counts each retreat and S victory once',()=>{
  const plan=(tp,s,arrival=.8)=>({questPlan:{winRate:s,arrivalRate:arrival,progress:{
    mode:'transport',arrivals:arrival,a:arrival,expectedTP:expectedTP(tp,s,arrival,arrival),usefulTP:tp,
    cost:{fuel:1200,ammo:0,steel:0,repairFuel:0,buckets:0}}}});
  const light=plan(33,.6),loaded=plan(41,.4),other=plan(50,.1,.25);
  const [winner]=selectTransport([[light,loaded],[other]]);
  assert.equal(winner,loaded);
  const score=row=>progress.value(row.questPlan.progress,row.questPlan.winRate);
  assert.equal(loaded.questPlan.progress.tpReference,50);
  assert(Math.abs(score(loaded)-(.2*.8+.6*(.5*41+.5*28)/50+.2*.5))<1e-9);
  assert(score(loaded)>score(other));
  const weaker=plan(41,.2,.4);
  selectTransport([[weaker],[other]]);
  assert(Math.abs(score(loaded)-score(weaker)-.2*(.8-.4))<1e-9);
  weaker.questPlan.progress.cost.fuel=0;
  assert(Math.abs(score(loaded)-score(weaker)+.02)<1e-9);
});
test('resource curve prefers efficient repeat runs but preserves hard-map combat gains',()=>{
  assert(balancedScore(.814,.967,1002)>balancedScore(.891,.997,1898));
  assert(balancedScore(.956,.962,657)>balancedScore(.986,.991,1026));
  assert(balancedScore(.771,.968,1533)>balancedScore(.618,.885,944));
  assert(balancedScore(.814,.967,1002)<balancedScore(.724,.940,609));
  assert.equal(balancedScore(0,0,1200),.1);
  assert(Math.abs(balancedScore(.8,.6,null)-.65)<1e-9);
  for(const cost of [0,50,250,899,900,1500,3000])
    assert(balancedScore(.9,.9,cost)>balancedScore(.9,.9,cost+1));
});
