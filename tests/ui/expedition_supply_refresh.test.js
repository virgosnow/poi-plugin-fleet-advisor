'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const fixture=require('../helpers/workbench_fixture'),W=require('../../src/ui/workbench/workbench_model');
const {Controller}=require('../../src/application/controller');
const {evaluateExpedition}=require('../../src/domain/expeditions/expeditions');

// Exercise effects and timers as React does, without interacting with poi or the game.
function harness(t,{unsupplied=false,sparkled=false}={}){
  const hooks=[],timeouts=[],intervals=[];let index=0,changed=false,pending=[],props={},tree;
  t.mock.method(global,'setTimeout',(fn,ms)=>{const timer={fn,ms,active:true};timeouts.push(timer);return timer;});
  t.mock.method(global,'clearTimeout',timer=>{if(timer)timer.active=false;});
  t.mock.method(global,'setInterval',(fn,ms)=>{const timer={fn,ms,active:true};intervals.push(timer);return timer;});
  t.mock.method(global,'clearInterval',timer=>{if(timer)timer.active=false;});
  const React={createElement:(type,props,...children)=>({type,props:props||{},children:children.flat()}),
    useState(initial){const i=index++;if(!(i in hooks))hooks[i]={value:typeof initial==='function'?initial():initial};return [hooks[i].value,value=>{const next=typeof value==='function'?value(hooks[i].value):value;if(!Object.is(next,hooks[i].value)){hooks[i].value=next;changed=true;}}];},
    useRef(initial){const i=index++;return hooks[i]||(hooks[i]={current:initial});},
    useEffect(fn,deps){const i=index++,previous=hooks[i];if(!previous||deps.some((value,j)=>!Object.is(value,previous.deps[j]))){pending.push(()=>{previous?.cleanup?.();hooks[i]={deps,cleanup:fn()};});}}};
  const store=fixture();if(unsupplied){store.info.ships[1].api_fuel=0;store.info.ships[2].api_bull=0;}
  if(sparkled)for(const id of [1,2,3,4])store.info.ships[id].api_cond=60;
  const controller=new Controller({getStore:()=>store});
  const service={getRecommendationFilters:()=>({}),createSnapshot:()=>({snapshotId:'readonly'}),listExpeditions:()=>({missions:[]}),preview:(...args)=>controller.preview(...args)};
  const Component=require('../../src/ui/workbench/workbench')(React,{getStore:()=>store,getController:()=>service});
  const names=[...String(Component).split('React.useRef')[0].matchAll(/\[\s*(\w+)\s*,\s*\w+\s*\]\s*=\s*React\.useState\(/g)].map(m=>m[1]);
  const render=next=>{props={...props,...next};for(let turn=0;turn<20;turn++){changed=false;index=0;pending=[];tree=Component(props);for(const effect of pending)effect();if(!changed)return tree;}throw Error('Render did not settle');};
  const set=(name,value)=>{const i=names.indexOf(name);assert(i>=0,name);hooks[i].value=value;};
  const get=name=>{const i=names.indexOf(name);assert(i>=0,name);return hooks[i].value;};
  const flush=()=>{const active=timeouts.filter(timer=>timer.active&&timer.ms===80);for(const timer of active){timer.active=false;timer.fn();}render();return active.length;};
  const poll=()=>{const timer=intervals.find(timer=>timer.active&&String(timer.fn).includes('const next=getStore()'));assert(timer,'workbench observation timer');timer.fn();render();};
  t.after(()=>{for(const hook of hooks)hook?.cleanup?.();});
  render({kind:'expedition',busy:false,hidden:false});
  set('slots',[1,2,3,4].map(id=>W.entry(store,id)).concat([null,null]));render();flush();
  return {store,service,render,get,set,flush,poll,get tree(){return tree;}};
}
const supply=h=>h.get('report').expedition.checks.find(check=>check.type==='resupply');
const find=(node,predicate)=>node&&typeof node==='object'&&(predicate(node)?node:(node.children||[]).map(child=>find(child,predicate)).find(Boolean));
const text=node=>typeof node==='string'?node:(node?.children||[]).map(text).join('');
const probabilities=h=>{
  const heading=find(h.tree,n=>n.props.className==='paa-exp-income-row paa-exp-income-heading');
  assert(heading,'reward probability heading');
  return heading.children.filter(Boolean).slice(1).map(cell=>text(cell));
};
const assertObservedChecks=h=>{
  const report=h.get('report'),actual=evaluateExpedition(h.store,2,1,report.scheme);
  assert.equal(report.expedition.eligible,actual.eligible);
  assert.deepEqual(report.expedition.checks,actual.checks,'display estimate must not alter real dispatch checks');
};

for(const outcome of ['success','failure','partial'])test(`expedition ${outcome} refresh uses only observed supply after execution`,t=>{
  const h=harness(t,{unsupplied:true,sparkled:true}),ship=h.store.info.ships[1],other=h.store.info.ships[2];
  assert.equal(supply(h).sat,false);assert.equal(h.get('report').expedition.eligible,false);
  assert.deepEqual(h.get('report').expedition.checks.filter(c=>!c.sat).map(c=>c.type),['resupply']);
  assertObservedChecks(h);
  const beforeProbability=probabilities(h);
  assert.deepEqual(beforeProbability,['成功 20%','大成功 80%']);
  const before=h.get('report');h.render({busy:true});
  if(outcome!=='failure')ship.api_fuel=h.store.const.$ships[1].api_fuel_max;
  if(outcome==='success')other.api_bull=h.store.const.$ships[2].api_bull_max;
  h.render({busy:true,operationFeedback:outcome});assert.equal(h.get('report'),before,'running execution freezes evaluation');
  h.render({busy:false});assert.equal(h.get('report'),before,'old evaluation remains until validation');
  assert.equal(h.flush(),1);assert.equal(supply(h).sat,outcome==='success');
  assert.equal(h.get('report').expedition.eligible,outcome==='success');
  assertObservedChecks(h);
  assert.deepEqual(probabilities(h),beforeProbability,'estimate remains the same after observed supply outcome');
  const requirements=find(h.tree,n=>n.type==='details'&&n.props.className==='paa-exp-requirements');
  assert.equal(find(requirements,n=>n.props['data-type']==='resupply')?.props['data-satisfied'],outcome==='success');
  if(outcome==='partial'){
    assert.match(supply(h).detail,/测试舰2/);
    assert.doesNotMatch(supply(h).detail,/测试舰1/,'the completed portion is reflected without assuming full supply');
  }
  assert.equal(h.flush(),0);
  if(outcome==='failure'){
    ship.api_fuel=h.store.const.$ships[1].api_fuel_max;
    other.api_bull=h.store.const.$ships[2].api_bull_max;
    h.poll();assert.equal(h.flush(),1);assert.equal(supply(h).sat,true,'a later observed update is not lost after a failure');
    assertObservedChecks(h);assert.deepEqual(probabilities(h),beforeProbability);
  }
});

test('other unmet expedition requirements suppress probabilities despite a supply shortfall',t=>{
  const h=harness(t,{unsupplied:true,sparkled:true}),slots=h.get('slots').slice();
  slots[1]=slots[2]=slots[3]=null;h.set('slots',slots);h.render();assert.equal(h.flush(),1);
  assert.equal(h.get('report').expedition.eligible,false);assertObservedChecks(h);
  const failed=h.get('report').expedition.checks.filter(c=>!c.sat).map(c=>c.type);
  assert(failed.includes('resupply'));assert(failed.some(type=>type!=='resupply'));
  assert.deepEqual(probabilities(h),['成功 —']);
  h.store.info.ships[1].api_fuel=h.store.const.$ships[1].api_fuel_max;h.poll();assert.equal(h.flush(),1);
  assert.equal(supply(h).sat,true);assert.equal(h.get('report').expedition.eligible,false);assertObservedChecks(h);
  assert.deepEqual(probabilities(h),['成功 —'],'other failures remain failures after real supply');
});

test('apply button offers supply only with available controls and a supply-only shortfall',t=>{
  const h=harness(t,{unsupplied:true}),button=()=>find(h.tree,n=>n.type==='button'&&n.props.className==='paa-primary paa-wb-apply');
  const text=node=>typeof node==='string'?node:(node?.children||[]).map(text).join('');
  h.service.getExperimentalSettings=()=>({recognitionMode:'controls'});
  h.render({automaticOperations:true});
  assert.equal(h.get('report').expedition.checks.filter(c=>!c.sat).length,1);
  assert.equal(button().props.disabled,false);assert.match(text(button()),/应用并补给/);assert.equal(button().props['data-warning'],false);
  h.service.getExperimentalSettings=()=>({recognitionMode:'image'});h.render();
  assert.equal(button().props.disabled,false);assert.match(text(button()),/未达标，仍应用/);assert.equal(button().props['data-warning'],true);
  h.render({automaticOperations:false});assert.equal(button(),undefined,'automatic operations off hides the apply action');
  h.service.getExperimentalSettings=()=>({recognitionMode:'controls'});h.render({automaticOperations:true});
  h.store.info.fleets[2].api_mission=[1,1];h.store.info.fleets[3].api_mission=[1,1];h.poll();
  h.store.info.fleets[1].api_mission=[1,1];h.poll();h.flush();
  assert.equal(button().props.disabled,true);assert.doesNotMatch(text(button()),/应用并补给/);
  h.store.info.fleets[1].api_mission=[0,0];h.poll();h.flush();
  const slots=h.get('slots').slice();slots[1]=slots[2]=slots[3]=null;h.set('slots',slots);h.render();h.flush();
  assert.equal(button().props.disabled,false);assert.match(text(button()),/未达标，仍应用/);assert.equal(button().props['data-warning'],true);
});

test('a hidden expedition page refreshes on return only when observation changed',t=>{
  const h=harness(t),ship=h.store.info.ships[1],draft=h.get('slots'),before=h.get('report');
  h.render({hidden:true});ship.api_bull=0;h.render({hidden:true});
  assert.equal(h.get('report'),before);assert.equal(h.flush(),0);
  h.render({hidden:false});assert.equal(h.flush(),1);assert.equal(supply(h).sat,false);
  assert.equal(h.get('slots'),draft);
  h.render({hidden:true});h.render({hidden:false});assert.equal(h.flush(),0);
});

test('target fleet departure and return refresh busy evaluation without unrelated fleet recalculation',t=>{
  const h=harness(t),fleets=h.store.info.fleets,draft=h.get('slots');
  fleets[2].api_mission=[1,1,0,0];fleets[3].api_mission=[1,1,0,0];h.poll();
  assert.equal(h.flush(),0,'another fleet becoming busy does not invalidate the target evaluation');
  assert.equal(h.get('report').expedition.fleetBusy,false);
  fleets[1].api_mission=[1,1,0,0];h.poll();assert.equal(h.get('fleet'),2);
  assert.equal(h.flush(),1);assert.equal(h.get('report').expedition.fleetBusy,true);
  fleets[1].api_mission=[0,0,0,0];h.poll();assert.equal(h.flush(),1);
  assert.equal(h.get('report').expedition.fleetBusy,false);assert.equal(h.get('slots'),draft);
  h.poll();assert.equal(h.flush(),0);
});

for(const follows of [true,false])test(`a dispatched draft keeps its calculation and waits for return (follow idle fleet: ${follows})`,t=>{
  const h=harness(t),fleets=h.store.info.fleets,departing=fleets[1],draft=h.get('slots');
  const apply=()=>find(h.tree,n=>n.props.className==='paa-primary paa-wb-apply');
  const income=()=>find(h.tree,n=>n.props.className==='paa-exp-income');
  h.render({automaticOperations:true});
  if(!follows)fleets[2].api_mission=fleets[3].api_mission=[1,5,0];
  departing.api_ship=[1,2,3,4,-1,-1];h.poll();h.flush();
  const before=h.get('report').expedition,rate=income().props['data-rate'];
  assert(before.eligible);assert.notEqual(rate,'unknown');assert.equal(apply().props.disabled,false);
  departing.api_mission[0]=1;departing.api_mission[1]=1;h.poll();
  assert.equal(h.get('fleet'),follows?3:2);assert.equal(h.get('slots'),draft);
  assert.equal(apply().props.disabled,true);assert.equal(income().props['data-rate'],rate);
  assert.equal(h.flush(),1);
  const report=h.get('report');
  assert.equal(report.valid,false);assert.equal(report.expedition.draftOnly,true);
  assert.deepEqual(report.expedition.greatSuccess,before.greatSuccess);
  assert.deepEqual(report.expedition.checks,before.checks);
  assert.equal(income().props['data-rate'],rate);assert.equal(apply().props.disabled,true);
  departing.api_mission[2]=123456;h.poll();assert.equal(h.flush(),0);
  departing.api_mission[0]=0;h.poll();assert.equal(h.flush(),1);
  assert.equal(h.get('report').valid,true);assert.equal(apply().props.disabled,false);
  assert.equal(h.get('slots'),draft);
});

test('a borrowed drum remains in the estimate while its donor is away and an illegal duplicate cannot inherit it',t=>{
  const h=harness(t),store=h.store,donor=store.info.fleets[2];
  store.const.$equips[75]={api_id:75,api_name:'运输桶',api_type:[0,0,30,30]};
  store.const.$shipTypes[3]={api_equip_type:{30:1}};
  store.info.equips[101]={api_id:101,api_slotitem_id:75,api_level:0};
  donor.api_ship=[8];store.info.ships[8].api_slot[0]=101;
  const slots=h.get('slots').slice();slots[0]={...slots[0],slots:[101,-1]};
  h.set('slots',slots);h.render();h.flush();assert.equal(h.get('report').valid,true);
  donor.api_mission=[1,5,0];h.poll();assert.equal(h.flush(),1);
  assert.equal(h.get('report').valid,false);assert.equal(h.get('report').expedition.greatSuccess.drums,1);
  h.set('slots',[{...slots[0],slots:[101,101]},...slots.slice(1)]);h.render();h.flush();
  assert.equal(h.get('report').expedition,null);
  h.set('slots',slots);h.render();h.flush();assert.equal(h.get('report').expedition.draftOnly,true);
  donor.api_mission[0]=0;h.poll();assert.equal(h.flush(),1);assert.equal(h.get('report').valid,true);
});

test('observed mission master updates refresh the evaluated mission',t=>{
  const h=harness(t),mission=h.store.const.$missions[1];
  mission.api_name='更新后的远征';h.poll();assert.equal(h.flush(),1);
  assert.equal(h.get('report').expedition.name,'更新后的远征');
  h.poll();assert.equal(h.flush(),0);
});

test('observed equipment changes revalidate the draft and unrelated changes do not',t=>{
  const h=harness(t),ship=h.store.info.ships[1];
  h.store.const.$equips[75]={api_id:75,api_name:'运输桶',api_type:[0,0,30,30]};
  h.store.const.$shipTypes[3]={api_equip_type:{30:1}};
  h.store.info.equips[101]={api_id:101,api_slotitem_id:75,api_level:0};
  const slots=h.get('slots').slice();slots[0]={...slots[0],slots:[101,-1]};
  h.set('slots',slots);h.render();assert.equal(h.flush(),1);
  assert.equal(h.get('report').expedition.greatSuccess.drums,1);
  h.store.const.$equips[75].api_name='运输桶（观察更新）';h.poll();assert.equal(h.flush(),1);
  assert.equal(h.get('report').expedition.greatSuccess.drums,1);
  h.store.info.ships[8].api_cond=20;h.poll();assert.equal(h.flush(),0);
});

test('observed in-place supply and later ship state changes refresh expedition evaluation',t=>{
  const h=harness(t),ship=h.store.info.ships[1],draft=h.get('slots');
  ship.api_fuel=0;h.poll();assert.equal(h.flush(),1);assert.equal(supply(h).sat,false);
  ship.api_fuel=h.store.const.$ships[1].api_fuel_max;h.poll();assert.equal(h.flush(),1);assert.equal(supply(h).sat,true);
  ship.api_cond=60;h.poll();assert.equal(h.flush(),1);
  assert.equal(h.get('report').expedition.greatSuccess.sparkledCount,1);
  assert.equal(h.get('slots'),draft,'observation never replaces the draft');
  h.poll();assert.equal(h.flush(),0,'unchanged observation does not revalidate');
});
