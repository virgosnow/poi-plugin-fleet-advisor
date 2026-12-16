'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {UpdateGate}=require('../../src/infrastructure/update_gate');
const {MapResourceCache}=require('../../src/infrastructure/cache/map_resource_cache');
const W=require('../../src/ui/workbench/workbench_model'),fixture=require('../helpers/workbench_fixture');
const tick=()=>new Promise(resolve=>setImmediate(resolve));
const walk=node=>node&&typeof node==='object'?[node,...(node.children||[]).flatMap(walk)]:[];
const busy=gate=>assert.throws(()=>gate.acquire(),{code:'BUSY'});
function deferred(){let resolve;const promise=new Promise(done=>{resolve=done;});return {promise,resolve};}

// Drive the actual page effects and the same leading state hooks used for
// restoration. No React dependency, host, game, network or live cache.
function mount(t,create,options){
  const hooks=[];let cursor,pending,dirty,tree,props={};
  const React={createElement:(type,props,...children)=>({type,props:props||{},children:children.flat()}),
    useRef(value){const i=cursor++;return hooks[i]||={current:value};},
    useState(initial){const i=cursor++;if(!(i in hooks))hooks[i]={value:typeof initial==='function'?initial():initial};
      return [hooks[i].value,value=>{const next=typeof value==='function'?value(hooks[i].value):value;
        if(!Object.is(hooks[i].value,next)){hooks[i].value=next;dirty=true;}}];},
    useEffect(fn,deps){const i=cursor++,old=hooks[i];if(!old||deps.some((v,j)=>!Object.is(v,old.deps[j])))
      pending.push(()=>{old?.cleanup?.();hooks[i]={deps,cleanup:fn()};});}};
  const Page=create(React,options);
  const names=[...String(Page).split('React.useRef')[0].matchAll(/\[\s*(\w+)\s*,\s*\w+\s*\]\s*=\s*React\.useState\(/g)].map(m=>m[1]);
  const state=name=>{assert(names.includes(name),name);return hooks[names.indexOf(name)];};
  const unmount=()=>{for(const entry of hooks.splice(0))entry?.cleanup?.();};t.after(unmount);
  return {render(next){props={...props,...next};for(let i=0;i<15;i++){
    dirty=false;cursor=0;pending=[];tree=Page(props);pending.forEach(run=>run());if(!dirty)return tree;
  }throw Error('Unstable render');},get dirty(){return dirty;},unmount,
    restore(data){for(const [name,value] of Object.entries(data))state(name).value=value;},
    get:name=>state(name).value,find:predicate=>walk(tree).find(predicate)};
}
function setup(){
  const store=fixture(),gate=new UpdateGate(),listeners=new Set(),calls=[];
  const subscribe=fn=>{listeners.add(fn);return()=>listeners.delete(fn);};
  const service={updateGate:gate,subscribe,preview:()=>({}),createSnapshot:()=>{calls.push('snapshot');return {snapshotId:'fixture'};},
    listNormalMaps:()=>({maps:[]}),listExpeditions:()=>({missions:[]}),setRecommendationPageActive:(kind,on)=>{if(on)calls.push(kind);}};
  const options={getStore:()=>store,getController:()=>service,subscribe,setQuestPageActive:(kind,on)=>{if(on)calls.push('quest:'+kind);}};
  return {store,gate,calls,service,options,emit:(type='updateReady')=>listeners.forEach(fn=>fn({type}))};
}

test('staged panel resumes on updateReady, keeps the restored away fleet and only renders the manual preview',async t=>{
  t.mock.timers.enable({apis:['setTimeout','setInterval']});
  const {gate,store,options,calls,emit}=setup(),release=gate.acquire();
  store.info.fleets[2].api_mission=[1,1];store.info.fleets[2].api_ship=[1,2];
  const panel=mount(t,require('../../src/ui/shell/panel'),options);
  panel.render();panel.find(n=>n.children.includes('远征')).props.onClick();panel.render();
  const page=kind=>{
    const node=panel.find(n=>n.props.kind===kind);
    const ui=mount(t,require(kind==='manual'?'../../src/ui/fleet/current_fleet':'../../src/ui/workbench/workbench'),options);
    ui.render(node.props);return ui;
  };
  const manual=page('manual'),expedition=page('expedition');
  manual.restore({sourceFleet:3});manual.render();
  assert.equal(walk(manual.render()).filter(n=>n.props.className==='paa-wb-ship').length,2);
  const slots=[W.entry(store,1),null,null,null,null,null];
  expedition.restore({fleet:3,slots,expeditionCompleted:true});expedition.render();t.mock.timers.tick(2000);
  assert.deepEqual(calls,[]);assert.equal(gate.active,0);assert.equal(expedition.get('slots'),slots);
  release();emit();assert(panel.dirty);panel.render();expedition.render();
  assert(calls.includes('snapshot'));assert(calls.includes('quest:expedition'));assert.equal(expedition.get('fleet'),3);
  busy(gate);t.mock.timers.tick(80);await tick();assert.equal(gate.active,0);assert.equal(expedition.get('slots'),slots);
});

test('a mounted hidden expedition page retains the restored fleet across a maintenance pause',async t=>{
  t.mock.timers.enable({apis:['setTimeout','setInterval']});
  const {gate,store,options,emit}=setup();store.info.fleets[2].api_mission=[1,1];
  const panel=mount(t,require('../../src/ui/shell/panel'),options);
  const page=mount(t,require('../../src/ui/workbench/workbench'),options);
  panel.render();page.render({kind:'expedition',hidden:true});
  const release=gate.acquire();emit('updatePaused');assert(panel.dirty);panel.render();
  page.render({hidden:false});page.restore({fleet:3,slots:[W.entry(store,1),null,null,null,null,null]});
  page.render();release();emit();panel.render();page.render();
  assert.equal(page.get('fleet'),3);assert.equal(page.get('slots')[0].id,1);
});

test('staged normal map waits for admission and an unmounted load still owns its original gate',async t=>{
  t.mock.timers.enable({apis:['setTimeout','setInterval']});
  const {gate,store,options,calls,service}=setup(),release=gate.acquire(),load=deferred();
  t.mock.method(require('../../src/host/map_resources'),'createPoiMapResources',({updateGate})=>{
    calls.push('cache');assert.equal(updateGate,gate);return {loadMap:()=>load.promise};
  });
  const ui=mount(t,require('../../src/ui/workbench/workbench'),options);
  ui.render({kind:'normal'});const draft=[W.entry(store,1),null,null,null,null,null];
  ui.restore({slots:draft,area:'3-5',mapRoute:'guide:3-5-01'});ui.render();t.mock.timers.tick(1000);
  assert.deepEqual(calls,[]);assert.equal(ui.get('mapRoute'),'guide:3-5-01');assert.equal(ui.get('slots'),draft);
  release();ui.render();assert(calls.includes('cache'));busy(gate);
  assert.equal(gate.reason,'forecast','the pending inspection also blocks the update');
  ui.unmount();service.updateGate=new UpdateGate();busy(gate);assert.equal(service.updateGate.active,0);
  assert.equal(gate.reason,'map_load','the old map request is still alive after the timer was cancelled');
  load.resolve({status:'ready',parts:[]});await gate.onIdle();assert.equal(gate.active,0);
});

test('a failed route image cannot release the map layer while another image is still decoding',async t=>{
  const {gate,options}=setup(),images=[],previous=global.document;
  global.document={createElement(){const image={};images.push(image);return image;}};
  t.after(()=>{if(previous===undefined)delete global.document;else global.document=previous;});
  const ui=mount(t,(React,options)=>{
    const load=require('../../src/ui/maps/map_loading')(React,{...options,createCache:()=>({
      loadMap:async()=>({status:'ready',parts:[{image:'first'},{image:'second'}]})
    })});
    return ()=>load('5-6',true);
  },options);
  ui.render();await tick();ui.render();assert.equal(images.length,2);
  images[0].onerror();ui.unmount();await tick();busy(gate);
  images[1].onload();await gate.onIdle();assert.equal(gate.active,0);
});

test('practice forecast is suspended during restore, cancelled before dispatch or tracked through late completion',async t=>{
  t.mock.timers.enable({apis:['setTimeout','setInterval']});
  const {store,gate,calls,options,service}=setup(),release=gate.acquire(),result=deferred();
  store.practiceState={known:true,opponents:[{id:10,ships:[{masterId:1,level:50}]}]};
  service.assessPracticeCombat=()=>{calls.push('forecast');return result.promise;};
  const page=mount(t,require('../../src/ui/practice/practice_page'),options);
  page.render();const slots=[W.entry(store,1),null,null,null,null,null];
  page.restore({slots,opponentId:10,practiceFormation:'lineAhead'});page.render();t.mock.timers.tick(1000);
  assert.deepEqual(calls,[]);assert.equal(page.get('practiceFormation'),'lineAhead');assert.equal(page.get('slots'),slots);
  release();page.render();busy(gate);page.render({hidden:true});assert.equal(gate.active,0);
  page.render({hidden:false});t.mock.timers.tick(150);assert(calls.includes('forecast'));page.unmount();busy(gate);
  result.resolve(null);await gate.onIdle();assert.equal(gate.active,0);
});

test('UI admission precedes delayed recommendation and includes the route batch after foreground completion',async t=>{
  t.mock.timers.enable({apis:['setTimeout','setInterval']});
  const {gate,options,service,store}=setup(),batch=deferred();
  t.mock.method(require('../../src/host/map_resources'),'createPoiMapResources',()=>({loadMap:async()=>({status:'ready'})}));
  const routes=require('../../src/domain/routes/route_plans').recommendedOptions('3-5','boss').slice(0,2);
  const scheme=W.scheme([W.entry(store,1)],1);
  service.recommendNormalFleet=async()=>({recommendations:routes.map(o=>({routeKey:o.key,scheme})),
    routeResults:routes.map((o,i)=>({...o,status:'available',chance:{probability:1},recommendationIndex:i}))});
  service.assessWorkbenchCombat=({option})=>option.key===routes[0].key?{status:'estimated'}:batch.promise;
  const ui=mount(t,require('../../src/ui/workbench/workbench'),options);ui.render({kind:'normal'});
  ui.restore({area:'3-5',mapRoute:routes[0].key});ui.render();t.mock.timers.tick(200);await tick();assert.equal(gate.active,0);
  const click=ui.find(n=>n.props.className==='paa-wb-complete').props.onClick;
  const release=gate.acquire();click();assert.equal(ui.get('working'),false);release();
  const done=click();busy(gate);assert.equal(ui.get('working'),true);
  for(let i=0;i<10;i++){t.mock.timers.tick(100);await tick();}
  assert.equal(ui.get('working'),false);await done;busy(gate);
  batch.resolve({status:'estimated'});await gate.onIdle();assert.equal(gate.active,0);
});

test('panel leases cover failure presentation, final logging and asynchronous MCP changes, including stale clicks',async t=>{
  t.mock.timers.enable({apis:['setTimeout','setInterval']});
  const {gate,options,service}=setup(),pending=deferred();let logs=0,runs=0,saves=0;
  service.getExperimentalSettings=()=>({automaticOperations:true});service.run=async()=>{runs++;throw Error('failed');};
  const panel=mount(t,require('../../src/ui/shell/panel'),{...options,getMcpStatus:()=>({}),
    appendLog:()=>{logs++;busy(gate);},setMcpEnabled:()=>{saves++;return pending.promise;}});
  panel.render();const apply=panel.find(n=>n.props.kind==='normal').props.onApply;
  const toggle=panel.find(n=>n.props['aria-label']==='MCP 接入开关').props.onClick;
  const job=apply({fleet:1,ships:[1]});await tick();busy(gate);assert.equal(logs,0);
  t.mock.timers.tick(500);await job;assert.equal(logs,1);assert.equal(gate.active,0);
  const saving=toggle();busy(gate);pending.resolve();await saving;assert.equal(gate.active,0);
  const release=gate.acquire();toggle();await apply({fleet:1,ships:[1]});release();
  assert.deepEqual([runs,logs,saves],[1,1,1]);
});

test('map stages and timed-out host reads block maintenance until the actual promises settle',async t=>{
  const gate=new UpdateGate(),read=deferred(),started=deferred();
  t.mock.method(require('fs').promises,'readFile',async()=>{throw Error('cache miss');});
  const cache=new MapResourceCache({directory:'unused',updateGate:gate,timeoutMs:15,
    readResource:()=>{started.resolve();return read.promise;}});
  const resource={path:'/kcs2/resources/map/001/01_image.png',width:1,height:1,sha256:'a'.repeat(64)};
  const release=gate.acquire();await assert.rejects(cache.loadMap({resources:[resource]}),{code:'BUSY'});release();
  await assert.rejects(cache.loadMap({resources:[resource,{}]}),/无效/);await started.promise;busy(gate);
  await assert.rejects(cache.loadResource(resource),/海图暂未加载/);assert.equal(cache.pending.size,0);busy(gate);
  read.resolve(null);await gate.onIdle();assert.equal(gate.active,0);
});
