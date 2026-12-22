'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {BattlePrediction}=require('../../src/application/battle_prediction');
const {Controller}=require('../../src/application/controller');
const W=require('../../src/ui/workbench/workbench_model');
const fixture=require('../helpers/air_support_fixture');

// Run real commit effects without a browser. In particular, do not call the
// observer directly: a hidden render or an uncommitted candidate must not win.
function workbench(t,{cached=true}={}){
  const {store}=fixture(),area='1-1',fleet=1,option=W.mapOverview(area).options[0];
  const controller=new Controller({getStore:()=>store}),prediction=new BattlePrediction();
  const combat={status:'estimated',path:option.nodes,samples:1024,balance:{label:'明显优势',blueShare:.7},
    diagnostics:{journeys:{samples:1024,completed:512,stoppedBeforeTarget:512},
      target:{id:'C',visits:512,sVictories:256,aOrBetter:512,flagshipSunk:256},nodes:[]}};
  const calls=[],invalidations=[],service={getRecommendationFilters:()=>({}),createSnapshot:()=>({snapshotId:'test'}),listNormalMaps:()=>({maps:[]}),
    preview:(...args)=>controller.preview(...args),getCachedWorkbenchCombat:()=>cached?combat:null,
    assessWorkbenchCombat:async()=>combat,rememberBattlePrediction:input=>{calls.push(input);return prediction.remember(input);},
    invalidateBattlePrediction:id=>{invalidations.push(id);prediction.invalidate(id);}};
  const timers=[],hooks=[];let index,changed,pending,submitted,resolve,tree;
  t.mock.method(global,'setTimeout',(fn,ms)=>{const timer={fn,ms,active:true};timers.push(timer);return timer;});
  t.mock.method(global,'clearTimeout',timer=>{if(timer)timer.active=false;});
  t.mock.method(global,'setInterval',()=>0);t.mock.method(global,'clearInterval',()=>{});
  require('../../src/ui/maps/map_loading');t.mock.method(require.cache[require.resolve('../../src/ui/maps/map_loading')],'exports',()=>()=>({status:'ready'}));
  const React={createElement:(type,props,...children)=>({type,props:props||{},children:children.flat()}),
    useState(initial){const i=index++;if(!(i in hooks))hooks[i]={value:typeof initial==='function'?initial():initial};
      return [hooks[i].value,update=>{const next=typeof update==='function'?update(hooks[i].value):update;
        if(!Object.is(next,hooks[i].value)){hooks[i].value=next;changed=true;}}];},
    useRef(initial){const i=index++;return hooks[i]||(hooks[i]={current:initial});},
    useEffect(fn,deps){const i=index++,previous=hooks[i];if(!previous||deps.some((d,j)=>!Object.is(d,previous.deps[j])))
      pending.push(()=>{previous?.cleanup?.();hooks[i]={deps,cleanup:fn()};});}};
  const Workbench=require('../../src/ui/workbench/workbench')(React,{getStore:()=>store,getController:()=>service});
  const names=[...String(Workbench).split('React.useRef')[0].matchAll(/\[\s*(\w+)\s*,\s*\w+\s*\]\s*=\s*React\.useState\(/g)].map(m=>m[1]);
  const set=(name,value)=>{assert(names.includes(name));hooks[names.indexOf(name)].value=value;};
  const props={kind:'normal',busy:false,hidden:false,historyEnabled:true,automaticOperations:true,onApply:scheme=>{submitted=scheme;return new Promise(r=>resolve=r);}};
  function render(updates){
    Object.assign(props,updates);
    for(let n=0;n<15;n++){
      index=0;changed=false;pending=[];tree=Workbench(props);for(const fn of pending)fn();if(!changed)return;
    }
    assert.fail('Unstable render');
  }
  const flush=async ms=>{const timer=timers.find(t=>t.active&&t.ms===ms);assert(timer,`missing ${ms} ms operation`);
    timer.active=false;await timer.fn();render();};
  t.after(()=>{for(const hook of hooks)hook?.cleanup?.();});
  render();store.info.fleets[0].api_ship=[1];
  store.info.equips[900]={...store.info.equips[11],api_id:900};
  const slots=[W.entry(store,1),null,null,null,null,null];slots[0].slots[0]=900;
  set('area',area);set('slots',slots);set('mapRoute',option.key);
  set('choices',[{key:option.key,row:{scheme:W.scheme(slots,fleet),routeKey:option.key}}]);
  set('routeCombatResults',{'guide:1-1-03':{...combat,samples:4096}});
  const find=node=>node?.props?.className==='paa-primary paa-wb-apply'?node:node?.children?.map(find).find(Boolean);
  const apply=async success=>{
    const promise=find(tree).props.onClick();render({busy:true});
    assert.equal(submitted.ships[0].slots[0],11,'the submitted equivalent, not draft instance 900');
    resolve(success);await promise;render({busy:false});await flush(80);
  };
  return {store,service,calls,invalidations,render,flush,apply,option,set,take:()=>prediction.take(store,{area,fleet})};
}

test('the opt-in gate suppresses forecast capture without disabling the displayed calculation',async t=>{
  const h=workbench(t);h.render({historyEnabled:false});await h.flush(80);assert.equal(h.calls.length,0);
  h.render({historyEnabled:true});assert.equal(h.calls.length,1);
  h.render({historyEnabled:false,hidden:true});h.render({historyEnabled:true,hidden:true});assert.equal(h.calls.length,1);
  h.render({hidden:false});assert.equal(h.calls.length,2);
});

test('the selected cache hit is captured once; a verified application binds the submitted equivalent and ranked provenance',async t=>{
  const h=workbench(t);h.render();await h.flush(80);
  assert.equal(h.calls.length,1);assert.equal(h.calls[0].option.key,h.option.key);assert.equal(h.calls[0].combat.samples,1024);
  assert.equal(h.calls[0].applied,false);assert.equal(h.calls[0].recommended,true);
  h.render({hidden:true});h.render({hidden:false});assert.equal(h.calls.length,1);
  await h.apply(true);assert.equal(h.calls.length,2);assert.equal(h.calls[1].applied,true);
  const {match,forecast}=h.take();assert.equal(match,'applied');assert.equal(forecast.provenance,'recommendation');
  assert.equal(forecast.sVictory,.2);assert.equal(forecast.routeKey,h.option.key);
});

test('async publication observes only the displayed final result; paused, hidden or failed runs cannot claim an application',async t=>{
  const h=workbench(t,{cached:false});h.render();await h.flush(80);assert.equal(h.calls.length,0);
  await h.flush(350);assert.equal(h.calls.length,1);
  const invalidations=h.invalidations.length;h.render({hidden:true});h.service.updateGate={isHeld:true};h.render({hidden:false});
  assert.equal(h.calls.length,1);assert.equal(h.invalidations.length,invalidations);
  delete h.service.updateGate;h.render();await h.apply(false);
  assert(!h.calls.some(call=>call.applied));assert.equal(h.take().match,'changed');
});

test('a temporarily unverified observer retries on the next sync; cleared selections invalidate the prior display',async t=>{
  const h=workbench(t),publish=h.service.rememberBattlePrediction;
  h.service.rememberBattlePrediction=()=>false;h.render();await h.flush(80);assert.equal(h.calls.length,0);
  h.service.rememberBattlePrediction=publish;h.set('pickerRevision',1);h.render();assert.equal(h.calls.length,1);
  h.set('mapRoute','');h.render();assert.equal(h.take().reason,'invalidated');
});
