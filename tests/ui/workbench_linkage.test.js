'use strict';
require('../fixtures/quests/historical');
const test=require('node:test'),assert=require('node:assert/strict');
const fixture=require('../helpers/workbench_fixture'),W=require('../../src/ui/workbench/workbench_model');
const {Controller}=require('../../src/application/controller');
const {recommendNormalEquipment}=require('../../src/recommendation/index');
const normalDraftContext=area=>JSON.stringify(['normal',area,'boss','','clear','lower',1,'great',JSON.stringify([null,false])]);

test('manual slot gaps give immediate feedback without shifting gear in either workbench',()=>{
  for(const kind of ['normal','expedition']){
    const h=harness(kind);
    h.store.info.ships[1].api_slot=[101,102];
    h.store.info.equips={101:{api_slotitem_id:1},102:{api_slotitem_id:1}};
    h.store.const.$equips[1]={api_name:'主砲',api_type:[0,0,1,1]};
    h.store.const.$shipTypes[3]={api_equip_type:{1:1}};
    h.set('slots',[W.entry(h.store,1)]);
    const clear=slot=>{
      h.set('popup',{index:0,slot});
      h.find(h.render(),n=>n.type==='button'&&n.children.includes('清空此槽')).props.onClick();
    };
    clear(0);
    const alert=h.find(h.render(),n=>n.props.role==='alert');
    assert.match(alert.children[0],/「测试舰1」第 1 槽为空，第 2 槽已有装备。请填补前面的空槽，或将后面的装备前移/);
    assert.deepEqual(h.get('slots')[0].slots,[-1,102]);
    assert.equal(h.get('slots')[0].keep[0],true);
    const report=W.inspect(h.service,h.store,h.get('slots'),{kind,fleet:kind==='normal'?1:2,missionId:1,area:'3-5',target:'boss'});
    assert.equal(report.valid,false);assert.equal(report.error,alert.children[0]);
    clear(1);assert.equal(h.get('error'),'');
    assert.deepEqual(h.store.info.ships[1].api_slot,[101,102]);
  }
});

test('all support modes retain the ordinary expedition metrics above the ship cards',()=>{
  const h=harness('expedition'),E=require('../../src/domain/expeditions/expeditions');
  for(const id of [4,5])h.store.const.$ships[id].api_stype=8;
  h.store.info.ships[2].api_cond=50;
  h.set('catalog',E.listExpeditions(h.store));
  const slots=[2,3,4,5].map(id=>W.entry(h.store,id)),scheme=W.scheme(slots,2);
  h.set('slots',slots);
  for(const missionId of [33,34]){
    h.set('missionId',missionId);
    const base=E.evaluateExpedition(h.store,2,missionId,scheme);
    for(const goal of ['shelling','aviation','asw','torpedo']){
      h.set('goal',goal);
      h.set('report',{valid:true,scheme,expedition:base,settingsKey:JSON.stringify({kind:'expedition',fleet:2,area:'3-5',target:'boss',phase:'',missionId,revision:0})});
      const right=h.find(h.render(),n=>n.props.className==='paa-wb-fleet-results-content');
      const [region,ships]=right.children.filter(Boolean);
      assert.equal(region.props['data-result-region'],'expedition-metrics');
      assert.equal(ships.props.className,'paa-wb-ships');
      const bars=h.find(region,n=>n.props['aria-label']==='舰队远征状态').children;
      assert.deepEqual(bars.map(bar=>bar.children[0].children[1]),['部分有闪','无需运输桶','无收益加成']);
      assert.deepEqual(bars.map(bar=>bar.children[1].children[0]),['1 / 4','0 个','—']);
      assert.equal(bars[2].children[2].children[0],'支援远征无资源奖励');
    }
  }
});

test('departure changes the expedition target without clearing its draft',()=>{
  const h=harness('expedition');
  h.store.info.fleets[1].api_mission=[0,0,0];h.store.info.fleets[2].api_mission=[0,0,0];
  h.set('slots',[W.entry(h.store,2),null,null,null,null,null]);
  const before=JSON.stringify(h.get('slots'));
  const observe=()=>{h.render();const effect=h.effects.filter(item=>String(item.fn).includes('afterExpeditionDeparture')).at(-1);return effect.fn();};
  let stop=observe();stop();
  h.store.info.fleets[1].api_mission[0]=1;
  stop=observe();stop();
  assert.equal(h.get('fleet'),3);assert.equal(JSON.stringify(h.get('slots')),before);
  assert.equal(h.calls.fleet,0);assert.equal(h.calls.equipment,0);
});

test('one expedition poll observes both departure and display changes from the same live read',t=>{
  let reads=0;const h=harness('expedition',undefined,state=>{reads++;return state;});
  const timers=new Set();t.mock.method(global,'setInterval',fn=>{timers.add(fn);return fn;});
  t.mock.method(global,'clearInterval',timer=>timers.delete(timer));
  h.effects.length=0;h.render();
  const watchers=h.effects.filter(({fn})=>/afterExpeditionDeparture|expeditionDisplayKey/.test(String(fn)));
  assert.equal(watchers.length,1);const stop=watchers[0].fn();assert.equal(timers.size,1);
  const before=h.get('pickerRevision');reads=0;h.store.info.fleets[1].api_mission[0]=1;
  for(const tick of timers)tick();
  assert.equal(reads,1);assert.equal(h.get('fleet'),3);assert(h.get('pickerRevision')>before);
  stop();assert.equal(timers.size,0);
});

test('equipment-only recommendation keeps exact hulls, gaps, pins and manually reserved equipment',()=>{
  const store=fixture();
  store.const.$equips[500]={api_id:500,api_name:'测试主炮',api_type:[0,0,1,1],api_houg:5};
  store.const.$shipTypes[2]={api_equip_type:{1:1}};
  for(let i=101;i<110;i++)store.info.equips[i]={api_id:i,api_slotitem_id:500,api_level:0};
  const slots=[{...W.entry(store,2),slots:[101,-1],keep:{0:true},pin:true},null,W.entry(store,3),null,null,null];
  const before=JSON.stringify({store,slots});
  const result=recommendNormalEquipment(store,{area:'1-1',scheme:W.scheme(slots,1),heldSlots:slots.filter(Boolean)});
  const next=W.withEquipment(slots,result.scheme);
  assert.deepEqual(next.map(s=>s?.id||null),[2,null,3,null,null,null]);
  assert(next[0].pin);assert(next[0].keep[0]);assert.equal(next[0].slots[0],101);
  assert(next[2].slots.some(id=>id>0),'replacement gets an actual equipment suggestion');
  const items=next.filter(Boolean).flatMap(s=>s.slots.concat(s.ex)).filter(id=>id>0);
  assert.equal(new Set(items).size,items.length);
  assert.doesNotThrow(()=>new Controller({getStore:()=>store}).preview('fleet',W.scheme(next,1)));
  assert.equal(JSON.stringify({store,slots}),before);
  assert.throws(()=>W.withEquipment(slots,{ships:result.scheme.ships.slice().reverse()}),/顺序/);
});

test('expedition workbench preserves fixed flagship and separates conditions from probability bonuses',async()=>{
  const h=harness('expedition'),expeditions=require('../../src/domain/expeditions/expeditions');
  for(let id=2;id<=8;id++)h.store.info.ships[id].api_taisen=[60,60];
  h.store.info.ships[2].api_lv=127;
  for(const id of [2,3,4,5])h.store.info.ships[id].api_cond=60;
  h.set('missionId',101);h.set('goal','great');h.set('catalog',expeditions.listExpeditions(h.store));
  h.set('slots',[{...W.entry(h.store,2),pin:true},null,null,null,null,null]);
  let query;h.service.recommendExpeditionFleet=args=>{query=args;return require('../../src/recommendation/index').recommendExpeditionFleet(h.store,args);};
  let tree=h.render();await h.find(tree,n=>n.props.className==='paa-wb-complete').props.onClick();
  assert.equal(query.fixedFlagshipId,2);assert.equal(h.get('slots')[0].id,2);
  const final=expeditions.evaluateExpedition(W.projected(h.store,h.get('slots'),2),2,101);
  const inspected=await h.inspectDraft();assert.deepEqual(inspected.expedition,final);tree=h.render();
  const text=node=>typeof node==='string'?node:(node?.children||[]).map(text).join(' ');
  const content=text(tree).replace(/\s+/g,' ');
  assert(content.includes('大成功 100%'));assert(content.includes('成功 0%'));assert(content.includes('全部满足'));
  assert(text(tree).includes('总对潜'));
  assert(!h.find(tree,n=>n.props.className==='paa-exp-probability'));
  const outcome=h.find(tree,n=>n.props.className==='paa-exp-outcome');
  assert(!h.find(outcome,n=>n.props.className==='paa-exp-duration'));
  assert(h.find(tree,n=>n.props['aria-label']==='远征时间'));
  assert(h.find(tree,n=>n.props['aria-label']==='舰队远征状态'));
  assert(h.find(tree,n=>n.props['data-mechanism']==='expedition-morale'));
  assert(h.find(tree,n=>n.props['data-mechanism']==='speed'),'expedition cards retain ship speed');
  assert(!text(tree).includes('gsFlagshipHighestLevel'));
});

test('hourly income selection preserves the draft, while changing expedition clears it and keeps the income unit',()=>{
  const h=harness('expedition');let searches=0;
  h.service.recommendExpeditionFleet=()=>{searches++;throw Error('Income unit must not search');};
  h.set('slots',[W.entry(h.store,2),null,null,null,null,null]);
  const settle=()=>h.set('report',{valid:true,scheme:W.scheme(h.get('slots'),2),settingsKey:JSON.stringify({kind:'expedition',fleet:2,area:'3-5',target:'boss',phase:'',missionId:h.get('missionId'),revision:0})});
  settle();
  const hourly=h.find(h.render(),n=>n.type==='button'&&n.children.includes('每小时'));
  hourly.props.onClick();
  assert.equal(h.get('incomeUnit'),'hour');
  assert.equal(h.find(h.render(),n=>n.props['aria-label']==='扣补给后的远征收益').props['data-unit'],'hour');
  h.find(h.render(),n=>n.type?.name==='AreaPicker').props.onChange(21);
  settle();
  assert.equal(h.find(h.render(),n=>n.type==='button'&&n.children.includes('每小时')).props['aria-pressed'],true);
  assert(h.get('slots').every(s=>s===null));assert.equal(searches,0);
});

test('expedition selection clears drafts and late recommendations cannot refill the previous expedition',async()=>{
  const h=harness('expedition');let finish;
  h.service.recommendExpeditionFleet=()=>new Promise(resolve=>{finish=resolve;});
  const pending=h.find(h.render(),n=>n.props.className==='paa-wb-complete').props.onClick();
  await new Promise(r=>setTimeout(r,30));assert(finish);
  h.set('slots',[W.entry(h.store,2),null,null,null,null,null]);h.set('excluded',[8]);
  h.set('search','旧搜索');h.set('popup',{index:0});h.set('error','旧错误');h.set('choices',[{key:'old'}]);
  const before=JSON.stringify(h.store);
  h.find(h.render(),n=>n.type?.name==='AreaPicker').props.onChange(37);h.render();
  finish({recommendations:[{scheme:{fleet:2,ships:[{id:2}]}}]});await pending;
  assert.equal(h.get('missionId'),37);assert(h.get('slots').every(s=>s===null));assert.deepEqual(h.get('choices'),[]);
  assert.deepEqual(h.get('excluded'),[]);assert.equal(h.get('popup'),null);assert.equal(h.get('draftContext'),null);
  for(const name of ['search','error','activity'])assert.equal(h.get(name),'');
  assert.equal(h.get('working'),false);assert.equal(JSON.stringify(h.store),before);
});

test('expedition goal changes remain idle until completion, then update automatic hulls',async()=>{
  const h=harness('expedition'),queries=[];
  h.service.recommendExpeditionFleet=args=>{queries.push(args);return {recommendations:[{scheme:{fleet:2,ships:[{id:args.goal==='success'?7:1},{id:2}]}}]};};
  await h.chooseGoal(h.render(),'success');h.render();
  assert.equal(queries.length,0);assert.equal(h.get('goal'),'success');assert(h.get('slots').every(slot=>!slot));
  await h.find(h.render(),n=>n.props.className==='paa-wb-complete').props.onClick();h.render();
  assert.equal(queries.length,1);assert.equal(queries[0].goal,'success');
  for(const goal of ['success','great']){
    if(goal===h.get('goal'))continue;
    const pending=h.chooseGoal(h.render(),goal);h.render();await pending;
    assert.equal(queries.at(-1).goal,goal);assert.equal(h.get('goal'),goal);
    assert.equal(h.get('slots')[0].id,goal==='success'?7:1);
    assert.equal(JSON.parse(h.get('draftContext'))[7],goal);
  }
  assert.equal(queries.length,2);
});

test('expedition goal changes preserve manually selected ships until completion, and clearing resets the behavior',async()=>{
  const h=harness('expedition'),queries=[];
  h.service.recommendExpeditionFleet=args=>{queries.push(args);return {recommendations:[{scheme:{fleet:2,ships:[{id:2},{id:3}]}}]};};
  const selected={...W.entry(h.store,2),pin:true};h.set('slots',[selected,null,null,null,null,null]);
  const before=JSON.stringify(h.get('slots'));
  await h.chooseGoal(h.render(),'success');h.render();
  assert.equal(queries.length,0);assert.equal(JSON.stringify(h.get('slots')),before);assert.equal(h.get('goal'),'success');
  await h.find(h.render(),n=>n.props.className==='paa-wb-complete').props.onClick();h.render();assert.equal(queries.length,1);
  h.find(h.render(),n=>n.props.className==='paa-wb-quiet'&&n.children.includes('一键清空')).props.onClick();h.render();
  await h.chooseGoal(h.render(),'great');h.render();
  assert.equal(queries.length,1);assert(h.get('slots').every(slot=>!slot));assert.equal(h.get('goal'),'great');
});

test('switching expeditions and failed completion do not enable automatic goal recommendations',async()=>{
  const h=harness('expedition');let calls=0;
  h.service.recommendExpeditionFleet=()=>{calls++;return {recommendations:[{scheme:{fleet:2,ships:[{id:2},{id:3}]}}]};};
  await h.find(h.render(),n=>n.props.className==='paa-wb-complete').props.onClick();h.render();assert.equal(calls,1);
  h.find(h.render(),n=>n.type?.name==='AreaPicker').props.onChange(2);h.render();
  await h.chooseGoal(h.render(),'success');h.render();assert.equal(calls,1);
  h.service.recommendExpeditionFleet=()=>{calls++;return {recommendations:[],reason:'没有可用方案'};};
  await h.find(h.render(),n=>n.props.className==='paa-wb-complete').props.onClick();h.render();assert.equal(calls,2);
  await h.chooseGoal(h.render(),'great');h.render();assert.equal(calls,2);
});

test('expedition single-ship replacement fits drums without searching or replacing the other hulls',async()=>{
  const h=harness('expedition');h.set('missionId',37);
  h.store.const.$equips[75]={api_id:75,api_name:'ドラム缶',api_type:[0,0,25,30]};
  for(const type of [2,3])h.store.const.$shipTypes[type]={api_equip_type:{25:1}};
  for(let id=101;id<=106;id++)h.store.info.equips[id]={api_id:id,api_slotitem_id:75};
  const slots=[1,2,3,4,5,6].map(id=>W.entry(h.store,id));slots[5].slots[0]=101;slots[5].keep={0:true};h.set('slots',slots);
  let fits=0;h.service.recommendExpeditionFleet=()=>{throw Error('Must not search hulls');};
  h.service.recommendExpeditionEquipment=args=>{fits++;return require('../../src/recommendation/index').recommendExpeditionEquipment(h.store,args);};
  h.set('popup',{index:1});
  const button=h.find(h.render(),n=>n.props['data-ship-index']!==undefined&&n.props.key===8);
  assert(button);await button.props.onClick();
  assert.equal(fits,1);assert.deepEqual(h.get('slots').map(s=>s?.id),[1,8,3,4,5,6]);
  assert.equal(h.get('slots')[5].slots[0],101);
  const result=require('../../src/domain/expeditions/expeditions').evaluateExpedition(W.projected(h.store,h.get('slots'),2),2,37);
  assert(result.eligible);assert.equal(result.greatSuccess.drums,5);assert(result.greatSuccess.drumCarriers>=3);
});

test('expedition chain navigation preserves drafts and does not start recommendations',()=>{
  const h=harness('expedition'),missions=require('../../src/domain/expeditions/expeditions').listExpeditions(h.store);
  h.set('catalog',missions);h.set('missionId',43);
  h.store.expeditionProgress={period:'2026-10',records:{},list:{period:'2026-10',ids:[],catalogIds:missions.map(m=>m.missionId)}};
  let searches=0;h.service.recommendExpeditionFleet=()=>{searches++;throw Error('Navigation must not search');};
  const before=JSON.stringify(h.store);
  const link=()=>h.find(h.render(),n=>n.props['data-mission-id']===42);
  assert(link());assert.equal(link().type,'button');assert.equal(link().props.disabled,false);
  assert.equal(h.find(h.render({busy:true}),n=>n.props['data-mission-id']===42).props.disabled,true);
  h.find(h.render({busy:true}),n=>n.props['data-mission-id']===42).props.onClick();assert.equal(h.get('missionId'),43);
  const navigate=link().props.onClick;
  h.set('slots',[W.entry(h.store,2),null,null,null,null,null]);h.set('excluded',[8]);h.set('choices',[{key:'old'}]);
  h.set('search','旧搜索');h.set('popup',{index:0});
  navigate();
  assert.equal(h.get('missionId'),42);assert.equal(h.get('slots')[0].id,2);assert.deepEqual(h.get('choices'),[]);
  assert.deepEqual(h.get('excluded'),[]);assert.equal(h.get('popup'),null);assert.equal(h.get('draftContext'),null);
  for(const name of ['search',])assert.equal(h.get(name),'');
  assert.equal(h.find(h.render(),n=>n.type?.name==='AreaPicker').props.value,42);
  assert(h.find(h.render(),n=>n.props['data-mission-id']===41),'locked prerequisite can continue to its own prerequisite');
  h.find(h.render(),n=>n.type?.name==='AreaPicker').props.onChange(23);
  const map=h.find(h.render(),n=>n.type==='span'&&n.children.includes('通关海域 1-5'));
  assert(map);assert.equal(map.props.onClick,undefined);
  assert.equal(searches,0);assert.equal(JSON.stringify(h.store),before);
});

function harness(kind='normal',automaticFilters,storeView=store=>store){
  const state=[],refs=[],effects=[];let index=0,refIndex=0;
  const React={createElement:(type,props,...children)=>({type,props:props||{},children:children.flat()}),
    useState(initial){const i=index++;if(!(i in state))state[i]=typeof initial==='function'?initial():initial;
      return [state[i],value=>{state[i]=typeof value==='function'?value(state[i]):value;}];},
    useRef(initial){const i=refIndex++;return refs[i]||(refs[i]={current:initial});},useEffect:(fn,deps)=>effects.push({fn,deps})};
  const store=fixture(),controller=new Controller({getStore:()=>store}),calls={fleet:0,equipment:0};
  const plan=(id,routeKey)=>({routeKey,scheme:W.scheme([W.entry(store,id)],1)});
  const service={createSnapshot:()=>({snapshotId:'test'}),preview:(...args)=>controller.preview(...args),
    recommendNormalFleet:()=>{calls.fleet++;return {recommendations:[plan(2,'guide:3-5-01'),plan(1,'guide:3-5-05')]};},
    recommendNormalEquipment:args=>{calls.equipment++;return {scheme:args.scheme};}};
  const renderShipPicker=require('../helpers/ship_picker_react')(React);
  const renderEquipmentPicker=require('../helpers/ship_picker_react')(React,'EquipmentPickerTable');
  const Workbench=require('../../src/ui/workbench/workbench')(React,{getController:()=>service,getStore:()=>storeView(store)});
  const names=[...String(Workbench).split('React.useRef')[0].matchAll(/\[\s*(\w+)\s*,\s*\w+\s*\]\s*=\s*React\.useState\(/g)].map(m=>m[1]);
  const stateIndex=name=>{const index=names.indexOf(name);assert(index>=0,'Unknown workbench state: '+name);return index;};
  const get=name=>state[stateIndex(name)],set=(name,value)=>{state[stateIndex(name)]=value;};
  const render=(props={})=>{index=0;refIndex=0;return renderShipPicker(()=>renderEquipmentPicker(()=>Workbench({kind,busy:false,automaticFilters,automaticOperations:true,...props})));};
  const find=(node,predicate)=>{if(!node||typeof node!=='object')return;return predicate(node)?node:node.children?.map(n=>find(n,predicate)).find(Boolean);};
  const control=(tree,label)=>{
    if(['参考路线','攻略流派'].includes(label)){
      const picker=find(tree,n=>n.type?.name==='RoutePicker');
      return picker?{...picker,props:{...picker.props,onChange:e=>picker.props.onChange(e.target.value)},
        children:[['','选择路线'],...picker.props.options.map(o=>[o.key,o.label])].map(([value,label])=>({type:'option',props:{value},children:[label]}))}:null;
    }
    return find(tree,n=>n.props['aria-label']===label);
  };
  const chooseGoal=(tree,goal)=>find(tree,n=>n.type==='button'&&n.children.includes(goal==='great'?'优先大成功':'成功即可')).props.onClick();
  const inspectionEffect=()=>{const effect=effects.filter(({fn})=>String(fn).includes('W.inspect(getController(),current,slots,settings)')).at(-1);
    assert(effect,'workbench inspection effect');return effect;};
  const inspectDraft=async()=>{render();const cleanup=inspectionEffect().fn();await new Promise(resolve=>setTimeout(resolve,110));cleanup?.();return get('report');};
  render();set('area','3-5');set('catalog',[{area:'3-5',bossNodes:['K']},{area:'1-1',bossNodes:['B']}]);
  return {render,find,control,chooseGoal,get,set,service,calls,store,effects,refs,inspectionEffect,inspectDraft};
}

test('support expeditions select an attack goal and preview its effect before fleet completion',async()=>{
  const h=harness('expedition'),missions=require('../../src/domain/expeditions/expeditions').listExpeditions(h.store);
  h.set('catalog',missions);
  const change=id=>h.find(h.render(),n=>n.type?.name==='AreaPicker').props.onChange(id);
  const selector=tree=>h.find(tree,n=>n.props.role==='group'&&n.props['aria-label']==='支援类型');
  const buttons=tree=>h.find(selector(tree),n=>n.props.className==='paa-exp-goal-options').children;
  const effect=tree=>h.find(tree,n=>n.type==='section'&&n.props['aria-label']==='支援效果');
  const queries=[];
  h.service.recommendExpeditionFleet=args=>{queries.push(args);return {recommendations:[]};};
  for(const id of [33,34]){
    change(id);
    const initial=buttons(h.render());
    assert.deepEqual(initial.map(b=>b.children[0]),['炮击','航空','对潜','雷击']);
    assert.deepEqual(initial.filter(b=>b.props['aria-pressed']).map(b=>b.props['data-goal']),['shelling']);
    for(const [goal,label] of [['shelling','炮击支援'],['asw','对潜支援哨戒'],['aviation','航空支援'],['torpedo','雷击支援']]){
      buttons(h.render()).find(b=>b.props['data-goal']===goal).props.onClick();
      const tree=h.render(),card=effect(tree);
      assert.deepEqual(buttons(tree).filter(b=>b.props['aria-pressed']).map(b=>b.props['aria-label']),[label]);
      assert(h.find(card,n=>n.type==='h4'&&n.props['data-tooltip'].startsWith(label)));
      const departure=h.find(tree,n=>n.type==='details'&&n.props['aria-label']==='出航条件');
      const formation=h.find(departure,n=>n.props['data-type']==='supportFormation');
      assert(h.find(formation,n=>n.children.includes(goal==='asw'?'航空支援':label)));
      assert(h.find(formation,n=>n.type==='small'&&n.props.className==='paa-exp-condition-detail'));
      assert.equal(formation.props['data-satisfied'],undefined);
      assert.equal(Boolean(h.find(departure,n=>n.props['data-type']==='supportLoadout')),['aviation','asw'].includes(goal));
      assert(!h.find(card,n=>n.props['data-type']==='supportFormation'||n.children.includes('编成要求')));
      assert(h.find(card,n=>n.type==='b'&&n.children.includes('—')));
      assert(h.find(card,n=>n.props['data-tooltip']===(id===33?'道中各战分别判定，建议全队有闪。':'在 Boss 战判定，优先让旗舰有闪。')));
      assert(!h.find(tree,n=>n.props['aria-label']==='远征基础奖励'));
    }
    await h.find(h.render(),n=>n.props.className==='paa-wb-complete').props.onClick();
    assert.equal(queries.at(-1).goal,'torpedo');assert.equal(queries.at(-1).missionId,id);
  }
  change(1);assert.equal(selector(h.render()),undefined);assert.equal(effect(h.render()),undefined);
  assert(h.find(h.render(),n=>n.props['aria-label']==='远征基础奖励'));
});

test('sortie shows fishing sources only on fishing maps and follows the seasonal switch',()=>{
  const {setLocale}=require('../../src/shared/i18n');
  const h=harness('normal'),s=h.store;
  const gear=(id,masterId,name,type,stars=0)=>{
    s.const.$equips[masterId]={api_id:masterId,api_name:name,api_type:[0,0,type,0]};
    s.info.equips[id]={api_id:id,api_slotitem_id:masterId,api_level:stars};return id;
  };
  const large=gear(800,140,'96式150cm探照灯',42,8),lookout=gear(801,129,'熟練見張員',39);
  const passive=gear(802,149,'四式水中聴音機',14);
  s.info.ships[2].api_slot=[large,-1];
  const destroyer={...W.entry(s,2),slots:[large,-1],ex:lookout},escort=W.entry(s,7);
  h.set('slots',[destroyer,escort,null,null,null,null]);h.set('area','1-4');
  const badge=(tree,id)=>h.find(h.find(tree,n=>n.props['data-ship-id']===id),n=>n.props['data-mechanism']==='saury');
  let tree=h.render({sauryUiEnabled:true});
  const data=JSON.parse(badge(tree,2).props['data-tooltip-content']);
  assert.equal(badge(tree,2).props['data-category'],'asw');
  assert(badge(tree,2).props['data-tooltip']);
  assert(h.find(badge(tree,2),n=>n.props.className==='paa-saury-shape'));
  assert.equal(h.find(badge(tree,2),n=>n.props.className==='paa-saury-badge'),undefined);
  assert(h.find(badge(tree,2),n=>n.type==='svg'&&n.props.className?.includes('paa-wb-mechanism-icon')&&n.props.width===14));
  assert.deepEqual(data.sections[0].rows,[['96式150cm探照灯 ★8','强光诱鱼，★8 改修加成生效'],['熟練見張員','瞭望鱼群']]);
  assert.match(data.notes[0],/具体数值尚未公开/);
  assert.match(badge(tree,7).props['aria-label'],/海防舰捕鱼支援/);
  h.set('area','2-2');
  for(const id of [2,7])assert.equal(badge(h.render({sauryUiEnabled:true}),id),undefined);
  h.set('area','6-5');
  for(const id of [2,7])assert(badge(h.render({sauryUiEnabled:true}),id));
  for(const id of [2,7])assert.equal(badge(h.render({sauryUiEnabled:false}),id),undefined);
  try{
    for(const [locale,label,effect] of [['zh-TW','捕魚加成','瞭望魚群'],['ja-JP','秋刀魚漁支援','魚群の見張り']]){
      setLocale(locale);const tag=badge(h.render({sauryUiEnabled:true}),2);
      const tip=JSON.parse(tag.props['data-tooltip-content']);
      assert(tag.children.includes(label));assert.equal(tip.title,label);assert(tag.props['aria-label'].includes(effect));
      assert.deepEqual(tip.sections[0].rows[1],['熟練見張員',effect]);
    }
  }finally{setLocale('zh-CN');}
  h.set('slots',[{...destroyer,slots:[passive,-1],ex:-1},escort,null,null,null,null]);
  tree=h.render({sauryUiEnabled:true});
  assert.equal(badge(tree,2),undefined,'old worn searchlight does not leak into the new draft');
  assert(badge(tree,7),'intrinsic support needs no equipment');
  const expedition=harness('expedition');expedition.set('slots',[escort,null,null,null,null,null]);
  assert.equal(badge(expedition.render({sauryUiEnabled:true}),7),undefined);
});

test('workbench preserves hook order when hidden and shown',()=>{
  for(const kind of ['normal','expedition']){
    const h=harness(kind),count=hidden=>{const start=h.effects.length;h.render({hidden});return h.effects.slice(start).map(entry=>String(entry.fn));};
    assert.deepEqual(count(true),count(false),`${kind} must call the same effects before its hidden return`);
  }
});

test('retained and unrelated renders do not rebuild the selected map route catalog',t=>{
  const plans=require('../../src/domain/routes/route_plans'),h=harness('normal');
  const route=plans.recommendedOptions('7-3').find(option=>option.phase==='gauge2');
  h.set('area','7-3');h.set('mapRoute',route.key);
  const lookup=t.mock.method(plans,'routeOptions');h.render({hidden:true});
  assert.equal(lookup.mock.callCount(),0);
  h.render();const initial=lookup.mock.callCount();assert(initial>0);
  h.set('attributeDetails',{1:true});h.render();h.render({hidden:true});
  assert.equal(lookup.mock.callCount(),initial);
  h.set('area','3-5');h.set('mapRoute','guide:3-5-01');h.render();
  assert(lookup.mock.calls.slice(initial).some(call=>call.arguments[0]==='3-5'));
});

test('saury switch hides route options and field estimates, and clears only the selected special route',()=>{
  const h=harness('normal');h.set('area','1-4');h.set('target','boss');h.set('mapRoute','guide:1-4-light-saury');h.set('catalog',[{area:'1-4',bossNodes:['L']}]);
  let tree=h.render({sauryUiEnabled:true}),picker=h.find(tree,n=>n.type?.name==='RoutePicker');
  assert(picker.props.options.some(option=>option.saury));
  assert(h.find(tree,n=>n.props.className==='paa-wb-progress paa-saury-progress paa-saury-field'));
  tree=h.render();picker=h.find(tree,n=>n.type?.name==='RoutePicker');
  assert(picker.props.options.every(option=>!option.saury));
  assert(!h.find(tree,n=>n.props.className==='paa-wb-progress paa-saury-progress paa-saury-field'));
  h.set('slots',[W.entry(h.store,2),null,null,null,null,null]);const before=JSON.stringify(h.get('slots'));
  h.set('selectedQuests',['2611B1','Bd7']);
  h.set('target','boss');h.set('mapRoute','guide:1-4-light-saury');h.render({sauryUiEnabled:false});
  const effect=h.effects.filter(item=>String(item.fn).includes('if(sauryUiEnabled||kind')).at(-1);effect.fn();
  assert.deepEqual(h.get('selectedQuests'),['2611B1','Bd7']);
  assert.equal(h.get('target'),'boss');assert.equal(h.get('mapRoute'),'');assert.equal(JSON.stringify(h.get('slots')),before);
});

test('a collection task still opens its map and stays selected without enabling a hidden fishing route',()=>{
  const h=harness('normal'),q=require('../fixtures/quests/2026-saury.json').quests[0];
  h.store.questState={known:true,tasks:[{api_no:q.ids[0],api_title:q.title,api_category:2,api_state:2}]};
  const intent={kind:'normal',area:'1-4',target:'boss',routeKey:'guide:1-4-light-saury',code:q.code,id:12};
  h.set('area','1-1');h.render({navigationIntent:intent,sauryUiEnabled:false});
  h.effects.filter(item=>String(item.fn).includes('handledNavigation.current===intent.id')).at(-1).fn();
  assert.equal(h.get('area'),'1-4');assert.deepEqual(h.get('selectedQuests'),[q.code]);assert.equal(h.get('mapRoute'),'');
});

test('saury field uses one row and all known nodes remain marked without a fishing route',()=>{
  const h=harness('normal');h.set('area','3-2');h.set('catalog',[{area:'3-2',bossNodes:['L']}]);
  h.store.const.$useitems={68:{api_name:'秋刀魚'}};h.store.info.useitems={68:{api_count:7}};
  const now=Date.now(),rows=Array.from({length:20},(_,i)=>({at:now-i,area:'3-2',node:'J',fish:i<5?1:0}));
  h.service.getSauryHistory=()=>({...require('../../src/infrastructure/persistence/saury_history').summarize(rows,'3-2'),field:require('../../src/domain/routes/saury_field_estimate').estimateField(rows,'3-2',now)});
  let tree=h.render({sauryUiEnabled:true}),map=h.find(tree,n=>n.props['aria-label']==='海域地图与攻略进度');
  assert(h.find(map,n=>n.props.className==='paa-wb-progress paa-saury-progress paa-saury-field'));
  assert(!h.find(tree,n=>n.props['data-kind']==='saury'));
  assert(!h.find(tree,n=>n.props.className==='paa-resource-guidance'));
  h.set('target','boss');h.set('mapRoute','guide:3-2-01');tree=h.render({sauryUiEnabled:true});map=h.find(tree,n=>n.props['aria-label']==='海域地图与攻略进度');
  const list=h.find(map,n=>n.props.className==='paa-wb-progress-list');assert(list);
  const field=h.find(list,n=>n.props.className==='paa-wb-progress paa-saury-progress paa-saury-field');assert(field);
  assert(h.find(field,n=>n.props.className==='paa-saury-icon'));assert.match(JSON.stringify(field),/偏少/);
  assert(!h.find(list,n=>n.props['aria-label']==='秋刀鱼出鱼记录'));
  const fish=h.find(map,n=>n.props.className==='paa-map-saury-marker');assert(fish);
  assert.match(fish.props['data-tooltip'],/秋刀鱼打捞点/);assert.match(fish.props['data-tooltip'],/近期出鱼率约 25%（5\/20）/);
  assert.match(h.find(map,n=>n.props.className==='paa-wb-progress paa-saury-progress paa-saury-field').props['data-tooltip'],/秋刀鱼库存：7 条[\s\S]*J 点：5 条/);
  assert(!h.find(h.render({sauryUiEnabled:false}),n=>n.props.className==='paa-map-saury-marker'));
  assert(!h.find(h.render({sauryUiEnabled:false}),n=>n.props.className==='paa-wb-progress paa-saury-progress paa-saury-field'));
});

test('boss and fishing progress share the list and use the selected locale',()=>{
  const i18n=require('../../src/shared/i18n'),previous=i18n.getLocale();
  try{for(const [locale,name,observing] of [['zh-CN','秋刀鱼','观察中'],['zh-TW','秋刀魚','觀察中'],['ja-JP','秋刀魚','観察中']]){
    i18n.setLocale(locale);
    const h=harness('normal');h.set('area','7-4');h.set('catalog',[{area:'7-4',bossNodes:['P']}]);
    h.store.info.maps={74:{api_gauge_type:1,api_gauge_num:1,api_required_defeat_count:5,api_defeat_count:1}};
    const group=h.find(h.render({sauryUiEnabled:true}),n=>n.props.className==='paa-wb-progress-reveal');
    const [list]=group.children;assert.equal(list.props.className,'paa-wb-progress-list');
    const [bases,boss,fish]=list.children;assert.equal(bases.props['data-state'],'pending');assert(boss.props['data-state']);assert(h.find(boss,n=>n.type==='progress'));
    const bossIcon=h.find(boss,n=>n.props.className==='paa-map-boss-icon'),fishIcon=h.find(fish,n=>n.props.className==='paa-saury-icon');
    assert.equal(fishIcon.props.width,bossIcon.props.width);assert.equal(fishIcon.props.height,bossIcon.props.height);
    assert.equal(boss.children.length,3);assert.equal(fish.children.length,3);
    assert.equal(fish.children[0].children[1],name);assert.equal(fish.children[2].children[0],observing);
  }}finally{i18n.setLocale(previous);}
});

test('both map sizes show rates on the fishing node and badge without a separate rate row',async()=>{
  const h=harness('normal'),key='guide:3-2-01';
  h.set('area','3-2');h.set('target','boss');h.set('mapRoute',key);h.set('catalog',[{area:'3-2',bossNodes:['L']}]);
  h.service.recommendNormalFleet=()=>({recommendations:[{routeKey:key,scheme:W.scheme([W.entry(h.store,7)],1)}]});
  const check=map=>{
    const node=h.find(map,n=>n.props.key==='J'&&n.props.className?.startsWith('paa-map-node '));assert(node);
    const fish=h.find(node,n=>n.props.className==='paa-map-saury-marker');assert(fish);
    assert.equal(fish.props['data-tooltip'],'J 点 · 秋刀鱼打捞点\nS 胜出鱼率约 48%');
    assert(node.props['data-tooltip'].includes(fish.props['data-tooltip']));
    const field=h.find(map,n=>n.props.className==='paa-wb-progress paa-saury-progress paa-saury-field');assert(field);
    assert.equal(field.children[0].children[1],'秋刀鱼');
    assert(!h.find(map,n=>n.props['data-kind']==='saury'));
    assert(!h.find(map,n=>n.props.className==='paa-saury-point-rates'));
  };
  const compact=()=>h.find(h.render({sauryUiEnabled:true}),n=>n.props['aria-label']==='海域地图与攻略进度');
  check(compact());await h.find(h.render({sauryUiEnabled:true}),n=>n.props.className==='paa-wb-complete').props.onClick();check(compact());
  h.set('mapExpanded',true);check(h.find(h.render({sauryUiEnabled:true}),n=>n.type==='dialog'));
  assert(!h.find(h.render({sauryUiEnabled:false}),n=>n.props.className==='paa-map-saury-marker'));
});

test('ordinary routes mark known fishing points on both maps while the event is enabled',()=>{
  for(const [area,target,key] of [['1-4','I','guide:1-4-01'],['1-5','H','guide:1-5-01'],['3-4','N','guide:3-4-01']]){
    const h=harness('normal');h.set('area',area);h.set('target','boss');h.set('mapRoute',key);
    h.set('catalog',[{area,bossNodes:[area==='1-4'?'L':area==='1-5'?'J':'P']}]);
    const tree=h.render({sauryUiEnabled:true});assert(require('../../src/domain/routes/saury').nodes[area].includes(target));
    assert(h.find(tree,n=>n.props.className==='paa-map-saury-marker'),`${area} ${target} marker`);
    assert(h.find(tree,n=>n.props.className==='paa-wb-progress paa-saury-progress paa-saury-field'));
    h.set('mapExpanded',true);const expanded=h.render({sauryUiEnabled:true}),dialog=h.find(expanded,n=>n.type==='dialog');
    assert(h.find(dialog,n=>n.props.className==='paa-map-saury-marker'));assert(h.find(dialog,n=>n.props.className==='paa-wb-progress paa-saury-progress paa-saury-field'));
    assert(!h.find(h.render({sauryUiEnabled:false}),n=>n.props.className==='paa-map-saury-marker'));
  }
  const h=harness('normal');h.set('area','3-4');h.set('target','boss');h.set('catalog',[{area:'3-4',bossNodes:['P']}]);
  const picker=h.find(h.render({sauryUiEnabled:true}),n=>n.type?.name==='RoutePicker');
  assert(picker.props.options.every(option=>!option.saury));
});

test('changing areas hides the fishing row on both maps and preserves independent boss progress',()=>{
  const h=harness('normal');
  h.set('catalog',[{area:'1-4',bossNodes:['L']},{area:'2-2',bossNodes:['K']},{area:'2-5',bossNodes:['O']}]);
  h.set('target','boss');h.set('mapExpanded',true);
  h.store.info.maps={25:{api_gauge_num:1,api_required_defeat_count:4,api_defeat_count:1}};
  for(const area of ['1-4','2-2','2-5','1-4']){
    h.set('area',area);
    const tree=h.render({sauryUiEnabled:true});
    const compact=h.find(tree,n=>n.props['aria-label']==='海域地图与攻略进度');
    const expanded=h.find(tree,n=>n.type==='dialog');
    for(const map of [compact,expanded]){
      assert.ok(map);
      assert.equal(!!h.find(map,n=>n.props.className?.includes('paa-saury-field')),area==='1-4');
      assert.equal(!!h.find(map,n=>n.props.className==='paa-map-saury-marker'),area==='1-4');
    }
    const list=h.find(compact,n=>n.props.className==='paa-wb-progress-list');
    if(area==='2-2')assert.equal(list,undefined);
    if(area==='2-5'){
      const boss=h.find(list,n=>n.type==='progress');
      assert.equal(boss.props.value,3);assert.equal(boss.props.max,4);
    }
  }
});

test('drag swaps keep attribute expansion on each ship',()=>{
  for(const kind of ['normal','expedition'])for(const firstOpen of [true,false]){
    const h=harness(kind),slots=[W.entry(h.store,1),W.entry(h.store,2),W.entry(h.store,3),null,null,null];
    h.set('slots',slots);h.set('attributeDetails',{1:firstOpen,2:true,3:!firstOpen});
    const tree=h.render(),grid=require('../helpers/ship_drag_grid')([1,2,3]);
    h.find(tree,n=>n.props.className==='paa-wb-ships').props.ref.current=grid.root;
    const effect=h.effects.filter(item=>String(item.fn).includes('shipDrag(grid.current')).at(-1);
    const dispose=effect.fn();grid.swap(0,2);dispose();
    assert.deepEqual(h.get('slots').filter(Boolean).map(slot=>slot.id),[3,2,1]);
    assert.deepEqual(h.get('attributeDetails'),{1:firstOpen,2:true,3:!firstOpen});
  }
});

test('importing a fleet preserves exact ships and equipment and evaluates the actual route',()=>{
  for(const kind of ['normal','expedition']){
    const h=harness(kind),store=h.store,target=kind==='normal'?1:2;
    store.info.fleets[2].api_ship=[2,3,-1,-1,-1,-1];
    store.const.$shipTypes[2]={api_equip_type:{1:1}};
    store.const.$equips[500]={api_id:500,api_name:'测试炮',api_type:[0,0,1,1]};
    store.info.equips[101]={api_id:101,api_slotitem_id:500};store.info.ships[2].api_slot=[101,-1];
    if(kind==='normal')h.set('mapRoute',require('../../src/domain/routes/route_plans').recommendedOptions('3-5').find(r=>!r.fallback).key);
    const before=JSON.stringify(store),picker=h.find(h.render(),n=>n.type?.name==='FleetImportPicker');
    assert(picker);picker.props.onImport(3);const tree=h.render(),draft=h.get('slots');
    assert.deepEqual(draft.filter(Boolean).map(s=>s.id),[2,3]);
    assert.deepEqual(draft[0].slots,[101,-1]);assert(draft.filter(Boolean).every(s=>s.pin));
    assert.equal(h.get('fleet'),target);
    if(kind==='normal'){
      assert(h.get('report').valid);assert(h.get('report').route);
      assert(String(h.get('mapRoute')).startsWith('fallback:'),'import uses actual routes instead of a stale fleet strategy');
      assert(draft.filter(Boolean).every(s=>s.preselected&&s.preselectionComplete===true));
      assert.equal(h.find(tree,n=>n.props.className==='paa-wb-ship'&&n.props['data-ship-id']===2).props['data-preselected'],true);
    }else{assert(h.get('report').valid);assert(h.get('report').expedition);assert.equal(h.get('report').planningOnly,false);}
    assert.equal(JSON.stringify(store),before);assert.deepEqual(h.calls,{fleet:0,equipment:0});
    assert(h.find(tree,n=>n.props.className==='paa-wb-ship'&&n.props['data-ship-id']===2));
  }
});

test('an expedition fleet can be imported for analysis but cannot be applied while its ships are away',()=>{
  for(const kind of ['normal','expedition']){
    const h=harness(kind);h.store.info.fleets[2].api_ship=[2,3];h.store.info.fleets[2].api_mission=[1,1];
    const before=JSON.stringify(h.store);
    h.find(h.render(),n=>n.type?.name==='FleetImportPicker').props.onImport(3);
    const tree=h.render();
    if(kind==='normal'){assert(h.get('report').valid);assert.equal(h.get('report').planningOnly,true);assert(h.get('report').route);assert(h.get('slots').filter(Boolean).every(s=>s.preselected));}
    else{assert(h.get('report').valid);assert.equal(h.get('report').planningOnly,true);assert(h.get('report').expedition);}
    assert.equal(h.find(tree,n=>n.props.className==='paa-primary paa-wb-apply').props.disabled,true);
    const planningMessage=h.find(tree,n=>n.props.className==='paa-operation-feedback'&&n.children.includes('导入舰队当前仅供参考，暂不可应用'));
    assert.equal(!!planningMessage,kind==='normal','the expedition page omits the redundant warning');
    assert.equal(JSON.stringify(h.store),before);
  }
});

test('expedition import reevaluates the actual equipment and mission without running a recommendation',()=>{
  const h=harness('expedition'),store=h.store;
  store.info.fleets[2].api_ship=[2,3,-1,-1,-1,-1];
  store.const.$shipTypes[2]={api_equip_type:{1:1}};
  store.const.$equips[500]={api_id:500,api_name:'测试炮',api_type:[0,0,1,1],api_houg:5};
  store.info.equips[101]={api_id:101,api_slotitem_id:500};store.info.ships[2].api_slot=[101,-1];
  const before=JSON.stringify(store);
  h.find(h.render(),n=>n.type?.name==='FleetImportPicker').props.onImport(3);
  const tree=h.render(),report=h.get('report'),draft=h.get('slots');
  assert(report.valid);assert(report.expedition);assert.deepEqual(report.scheme,W.scheme(draft,h.get('fleet')));
  assert.deepEqual(report.scheme.ships.map(s=>s.id),[2,3]);assert.deepEqual(report.scheme.ships[0].slots,[101,-1]);
  assert(h.find(tree,n=>n.props.className==='paa-wb-metrics'||String(n.props.className||'').includes('paa-exp')));
  assert.deepEqual(h.calls,{fleet:0,equipment:0});assert.equal(JSON.stringify(store),before);
});

test('an imported 1-1 fleet is assessed without imposing a previous curated fleet strategy',()=>{
  const h=harness(),plans=require('../../src/domain/routes/route_plans');h.set('area','1-1');
  const guide=plans.recommendedOptions('1-1').find(option=>!option.fallback&&option.fleetRequirement);
  assert(guide);h.set('mapRoute',guide.key);h.store.info.fleets[0].api_ship=[2,3,-1,-1,-1,-1];
  h.find(h.render(),n=>n.type?.name==='FleetImportPicker').props.onImport(1);
  h.render();const report=h.get('report'),selected=plans.recommendedOptions('1-1').find(option=>option.key===h.get('mapRoute'));
  assert(report.valid);assert(selected?.fallback);assert.equal(W.draftRouteIssue(report,selected,true),null);
  assert.equal(h.get('error'),'');assert.deepEqual(h.calls,{fleet:0,equipment:0});
  assert.deepEqual(report.scheme.ships.map(ship=>ship.id),[2,3]);
});

test('failed recommendation renders structured exclusion counts in the active language',async()=>{
  const {setLocale}=require('../../src/shared/i18n'),h=harness();
  h.service.recommendNormalFleet=()=>({recommendations:[],reason:'Chinese detail for MCP',reasonBase:'本轮未找到同时满足攻略舰种、练度、关键装备和可达路线的编成；可调整固定舰娘、装备或制空目标',selectionFilters:{details:[{code:'minimumLevel',minimum:30,count:140},{code:'expedition',count:15}]}});
  try{
    setLocale('ja');await h.find(h.render(),n=>n.props.className==='paa-wb-complete').props.onClick();
    let tree=h.render(),toast=h.find(tree,n=>n.props.className==='paa-error-toast');assert(toast);
    let error=h.find(tree,n=>n.props.className==='paa-operation-feedback'&&n.props['data-state']==='error');
    assert.match(error.children.join(''),/練度 30 未満 140隻/);assert.match(error.children.join(''),/遠征中 15隻/);
    const firstErrorKey=toast.props.key;
    await h.find(tree,n=>n.props.className==='paa-wb-complete').props.onClick();
    tree=h.render();toast=h.find(tree,n=>n.props.className==='paa-error-toast');
    assert.notEqual(toast.props.key,firstErrorKey,'the same error can animate again');
    let copied='';await h.find(toast,n=>n.type==='button'&&n.children.includes('エラーをコピー')).props.onClick({currentTarget:{ownerDocument:{defaultView:{navigator:{clipboard:{writeText:async text=>{copied=text;}}}}}}});
    assert.match(copied,/練度 30 未満 140隻/);
    setLocale('zh-TW');error=h.find(h.render(),n=>n.props.className==='paa-operation-feedback'&&n.props['data-state']==='error');
    assert.match(error.children.join(''),/等級低於 30/);assert.match(error.children.join(''),/全域排除/);
  }finally{setLocale('zh-CN');}
});

test('expedition failure translates its reason and exclusion counts after importing a fleet',async()=>{
  const {setLocale}=require('../../src/shared/i18n'),h=harness('expedition');
  h.store.info.fleets[2].api_ship=[2,3];h.find(h.render(),n=>n.type?.name==='FleetImportPicker').props.onImport(3);
  const before=JSON.stringify(h.get('slots'));
  h.service.recommendExpeditionFleet=()=>({recommendations:[],reason:'legacy',reasonBase:'未找到可预览的参考编成；请检查可用舰娘、排除设置与固定舰娘',selectionFilters:{details:[{code:'expedition',count:3}]}});
  try{
    setLocale('ja');await h.find(h.render(),n=>n.props.className==='paa-wb-complete').props.onClick();
    let error=h.find(h.render(),n=>n.props.className==='paa-operation-feedback'&&n.props['data-state']==='error');
    assert.match(error.children.join(''),/参考編成が見つかりません/);assert.match(error.children.join(''),/遠征中 3隻/);
    setLocale('zh-TW');error=h.find(h.render(),n=>n.props.className==='paa-operation-feedback'&&n.props['data-state']==='error');
    assert.match(error.children.join(''),/未找到可預覽的參考編成/);assert.match(error.children.join(''),/遠征中 3 艘/);
    assert.equal(JSON.stringify(h.get('slots')),before);
  }finally{setLocale('zh-CN');}
});

test('changing the workbench display language preserves the ship draft and recommendation inputs',()=>{
  const {setLocale}=require('../../src/shared/i18n'),h=harness();
  h.store.const.$equips[501]={api_name:'Test Plane',api_type:[0,0,7,7]};
  h.store.info.equips[101]={api_id:101,api_slotitem_id:501,api_level:3,api_alv:7};
  h.store.info.ships[2].api_slot[0]=101;
  h.store.info.maps={35:{api_gauge_num:1,api_defeat_count:1,api_required_defeat_count:4}};
  const original=[W.entry(h.store,2),null,null,null,null,null];h.set('slots',original);
  const before=JSON.stringify(original),findComplete=tree=>h.find(tree,n=>n.props.className==='paa-wb-complete');
  try{
    setLocale('ja-JP');let tree=h.render();
    assert(findComplete(tree).children.includes('一括補完'));
    assert(h.find(tree,n=>n.props.className==='paa-wb-ship'));
    const gearName=h.find(tree,n=>n.props.className==='paa-wb-gear-name'),gear=h.find(tree,n=>n.props.className==='paa-wb-gear');
    assert.equal(h.find(gearName,n=>n.props.className==='paa-aircraft-name').children[0],'Test Plane ★3');
    assert.equal(h.find(gearName,n=>n.props.className==='paa-aircraft-proficiency').props.alt,'熟練度 7');
    assert(gearName.props['data-tooltip-content']);assert.equal(gear.props['data-tooltip-focus-only'],true);
    assert.equal(gear.children[0].props['data-tooltip'],undefined);
    assert.equal(h.find(tree,n=>n.props.className==='paa-wb-progress').props['data-tooltip'],undefined);
    assert.equal(h.find(tree,n=>n.props.className==='paa-wb-progress-value').children[0],'残り 3 / 4');
    assert.equal(JSON.stringify(h.get('slots')),before);
    setLocale('zh-TW');tree=h.render();
    assert(findComplete(tree).children.includes('一鍵補全'));
    assert.equal(JSON.stringify(h.get('slots')),before);
    assert.deepEqual(h.calls,{fleet:0,equipment:0});
  }finally{setLocale('zh-CN');}
});

test('language changes invalidate only the visible airbase view cache',()=>{
  const {setLocale}=require('../../src/shared/i18n');setLocale('zh-CN');
  const h=harness();h.set('area','6-4');
  h.store.info.airbase=[{api_area_id:6,api_rid:1,api_name:'User Base',api_action_kind:1,api_distance:5,api_plane_info:[]}];
  const draft=[W.entry(h.store,2),null,null,null,null,null];h.set('slots',draft);
  const stop=h.effects.find(e=>String(e.fn).includes('subscribe(setCurrent)'))?.fn();assert.equal(typeof stop,'function');
  try{
    h.render();const view=h.refs.find(ref=>ref.current?.dependencies?.includes('6-4')&&ref.current?.value?.view?.map?.id==='6-4');
    assert(view);const before=view.current.value;
    setLocale('ja-JP');h.render();
    assert.equal(view.current.dependencies.at(-1),'ja-JP');assert.notEqual(view.current.value,before,'display cache was rebuilt');
    assert.equal(h.get('slots'),draft);assert.deepEqual(h.calls,{fleet:0,equipment:0});
  }finally{stop();setLocale('zh-CN');}
});

test('the shared calculation veil covers the airbase along with the route',()=>{
  const h=harness();
  h.store.info.airbase=[{api_area_id:6,api_rid:1,api_action_kind:1,api_plane_info:[]}];
  h.set('area','6-4');h.render();
  const region=()=>h.find(h.render(),n=>n.props['data-result-region']==='route');
  for(const activity of ['complete','route','equipment']){
    h.set('working',true);h.set('activity',activity);
    const result=region(),content=h.find(result,n=>n.props.className==='paa-wb-calculation-content');
    assert(h.find(h.render(),n=>n.props.className==='paa-airbase-strips'));
    assert.equal(content.props.inert,'');
    assert(h.find(h.render(),n=>n.props.className==='paa-wb-calculating paa-wb-shared-calculation'&&n.props.role==='status'));
  }
  h.set('working',false);h.set('activity','');
  assert.equal(region().props['aria-busy'],false);
});

test('visible idle work has no map or base request, one-click keeps its reservations',async t=>{
  const h=harness();h.set('area','6-4');h.set('target','boss');
  h.store.airbaseSync={complete:true};
  h.store.info.airbase=[{api_area_id:6,api_rid:1,api_action_kind:1,
    api_plane_info:[{api_squadron_id:1,api_slotid:101,api_state:1}]}];
  let idle,manual;
  h.service.precomputeShared=async (...args)=>{idle=args;return true;};
  h.service.cancelNormalPrecompute=()=>{};
  h.service.recommendNormalFleet=async({snapshotId,...query})=>{manual=query;return {recommendations:[]};};
  const schedule=props=>{
    h.render(props);return h.effects.filter(e=>String(e.fn).includes('service.precomputeShared')).at(-1).fn();
  };
  assert.equal(schedule({hidden:true}),undefined);
  h.set('selectedQuests',['B132']);
  const timer=t.mock.method(global,'setTimeout',()=>1);
  const cleanup=schedule();
  const [start,delay]=timer.mock.calls.at(-1).arguments;timer.mock.restore();
  assert.equal(delay,2000);await start();cleanup();
  assert.equal(idle.length,1);assert.equal(typeof idle[0],'function');
  h.set('selectedQuests',[]);
  assert(!h.get('slots').some(Boolean));
  await h.find(h.render(),n=>n.props.className==='paa-wb-complete').props.onClick();
  assert.deepEqual(manual.landBaseEquipmentIds,[101]);
});

test('supported normal maps show read-only airbase strips directly below the map',()=>{
  const h=harness();
  h.store.info.airbase=[{api_area_id:6,api_rid:1,api_action_kind:1,api_distance:{api_base:5,api_bonus:0},
    api_plane_info:[{api_squadron_id:1,api_slotid:0,api_state:0}]}];
  h.set('area','6-4');let tree=h.render();
  const left=h.find(tree,n=>n.props.className==='paa-wb-left');
  const fragment=left.children.find(n=>n?.children?.some?.(child=>child?.props?.className==='paa-wb-map-section'));
  assert(fragment);
  const map=fragment.children.findIndex(n=>n?.props?.className==='paa-wb-map-section');
  const gauges=h.find(fragment.children[map],n=>n.props.className==='paa-wb-progress-list');
  assert.equal(gauges.children[0].props.className,'paa-airbase-strips');
  assert.equal(h.find(tree,n=>n.props.className==='paa-airbase-editor'),undefined);
  assert.equal(h.find(gauges,n=>n.props.className==='paa-airbase-config'),undefined);
  assert.equal(h.find(gauges,n=>n.type==='select'||n.props['aria-haspopup']==='dialog'),undefined);
  h.store.info.airbase=[{...h.store.info.airbase[0],api_area_id:7}];
  h.set('area','7-4');h.set('mapExpanded',true);
  const dialog=enabled=>h.find(h.render({sauryUiEnabled:enabled}),n=>n.type==='dialog');
  const shared=h.find(dialog(true),n=>n.props.className==='paa-map-dialog-gauges');
  assert.deepEqual(shared.children.map(n=>n.props.className),['paa-airbase-strips','paa-wb-progress paa-saury-progress paa-saury-field']);
  assert(dialog(false).children.some(n=>n?.props.className==='paa-airbase-strips'));
  h.set('area','7-5');tree=h.render();assert.equal(h.find(tree,n=>n.props.className==='paa-airbase-strips'),undefined);
  assert.equal(h.calls.equipment+h.calls.fleet,0);
});

test('6-4 expanded rules explain the exception for M without a duplicate preset description',()=>{
  const h=harness();h.set('area','6-4');h.set('mapRoute','guide:6-4-04');h.set('routeRulesOpen',true);
  const text=n=>typeof n==='string'?n:(n?.children||[]).map(text).join(' ');
  const rules=text(h.find(h.render(),n=>n.props.className==='paa-wb-route-rules-scroll'));
  assert.doesNotMatch(rules,/长门改二＋陆奥改二＋秋津洲＋驱逐×2/);
  assert.match(rules,/→ M.*战舰系至少 2 艘.*长门改二和陆奥改二.*除外/);
  assert.doesNotMatch(rules,/不满足 包含 長門/);
});

test('both maps follow the local airbase draft and enlarged formation tabs switch without a game operation',()=>{
  const h=harness();h.set('area','6-4');h.set('mapRoute','guide:6-4-01');h.store.airbaseSync={complete:true};
  const planes=Array.from({length:4},(_,i)=>({api_squadron_id:i+1,api_slotid:i?0:1001,api_count:i?0:18,api_max_count:18,api_state:i?0:1}));
  h.store.info.airbase=[{api_area_id:6,api_rid:1,api_name:'第一航空队',api_action_kind:1,api_distance:8,api_plane_info:planes}];
  h.store.info.equips[1001]={api_slotitem_id:501,api_level:2,api_alv:7};
  h.store.const.$equips[501]={api_name:'测试陆攻',api_type:[0,0,47,47],api_distance:8,api_tyku:3};
  const draft=require('../../src/ui/workbench/airbase_editor').observedDraft(h.store,'6-4');
  draft[0].targets=['C','N'];draft[0].targetsLocked=true;
  h.set('landBaseDrafts',{'6-4':{bases:draft,warnings:[]}});h.set('mapExpanded',true);h.set('nodeId','C');
  const before=JSON.stringify(h.store);let tree=h.render();
  const collect=(n,p)=>!n||typeof n!=='object'?[]:[...(p(n)?[n]:[]),...(n.children||[]).flatMap(c=>collect(c,p))];
  assert.equal(collect(tree,n=>n.props.className==='paa-map-airstrike-marker').length,4,'two targets appear on both maps');
  const strips=collect(tree,n=>n.props.className==='paa-airbase-strips');
  assert.equal(strips.length,2);
  assert(strips.every(strip=>!h.find(strip,n=>n.type==='select'||n.props['aria-haspopup']==='dialog')));
  const row=h.find(strips[1],n=>n.props.className==='paa-airbase-strip');
  row.props.onPointerEnter();tree=h.render();
  assert.equal(collect(tree,n=>n.props.className==='paa-airstrike-flight').length,1);
  assert.equal(collect(tree,n=>n.props.className==='paa-airstrike-wave').length,1);
  const playing=h.get('airstrikePreview');row.props.onPointerEnter();assert.equal(h.get('airstrikePreview'),playing);
  row.props.onPointerLeave();tree=h.render();assert.equal(collect(tree,n=>n.props.className==='paa-airstrike-flight').length,0);
  let dialog=h.find(tree,n=>n.type==='dialog');assert(h.find(dialog,n=>n.props['aria-label']==='攻击此点的基地航空队'));
  let tabs=collect(dialog,n=>n.props.role==='tab');assert(tabs.length>1);tabs[1].props.onClick();
  assert.equal(h.get('mapFormationIndex'),1);tree=h.render();dialog=h.find(tree,n=>n.type==='dialog');
  tabs=collect(dialog,n=>n.props.role==='tab');assert.equal(tabs[1].props['aria-selected'],true);
  h.find(dialog,n=>n.props.role==='button'&&n.props['aria-label']?.startsWith('N 点')).props.onClick({stopPropagation(){}});
  assert.equal(h.get('mapFormationIndex'),0);assert.equal(h.get('nodeId'),'N');
  assert.equal(JSON.stringify(h.store),before);assert.equal(h.calls.fleet+h.calls.equipment,0);
});

test('6-5 changing to a fleet-checked lower route removes stale automatic targets but preserves manual targets with a warning',()=>{
  const h=harness();h.set('area','6-5');h.set('mapRoute','guide:6-5-02');h.store.airbaseSync={complete:true};
  [10,10,3,2,2,2].forEach((type,i)=>{const ship=h.store.info.ships[i+1];
    h.store.const.$ships[ship.api_ship_id].api_stype=type;ship.api_sakuteki=[1000,1000];});
  const planes=()=>Array.from({length:4},(_,i)=>({api_squadron_id:i+1,api_slotid:0,api_count:0,api_max_count:18,api_state:0}));
  h.store.info.airbase=[{api_area_id:6,api_rid:1,api_name:'第一队',api_action_kind:0,api_distance:{api_base:5,api_bonus:0},api_plane_info:planes()},
    {api_area_id:6,api_rid:2,api_name:'第二队',api_action_kind:0,api_distance:{api_base:5,api_bonus:0},api_plane_info:planes()}];
  const slots=[1,2,3,4,5,6].map(id=>W.entry(h.store,id));h.set('slots',slots);
  const settings={kind:'normal',fleet:1,area:'6-5',target:'boss',phase:'',missionId:1,revision:0};
  const report=W.inspect(h.service,h.store,slots,settings);assert(report.valid);h.set('report',report);
  const draft=require('../../src/ui/workbench/airbase_editor').observedDraft(h.store,'6-5');
  draft[0].targets=['C','G'];draft[1].targets=['C','G'];draft[1].targetsLocked=true;
  h.set('landBaseDrafts',{'6-5':{bases:draft,warnings:[]}});
  const tree=h.render(),rows=h.find(tree,n=>n.props.className==='paa-airbase-units').children;
  assert.doesNotMatch(rows[0].props['data-tooltip'],/C 点/);
  assert.equal(rows[1].props['data-tooltip'],'中部海域基地 · 第二队\n轰炸：C 点 → G 点\n出击制空：0');
  assert.equal(h.find(tree,n=>n.props.className==='paa-airbase-strip-heading').props['data-tooltip'],undefined);
  assert.deepEqual(h.get('landBaseDrafts')['6-5'].bases[0].targets,['C','G'],'read-only rendering never mutates stored draft');
  assert.equal(h.calls.fleet+h.calls.equipment,0);
});

test('route changes save and restore each route base draft independently',()=>{
  const h=harness();h.set('area','6-5');h.set('mapRoute','guide:6-5-02');h.store.airbaseSync={complete:true};
  const planes=Array.from({length:4},(_,i)=>({api_squadron_id:i+1,api_slotid:0,api_count:0,api_max_count:18,api_state:0}));
  h.store.info.airbase=[{api_area_id:6,api_rid:1,api_action_kind:0,api_distance:{api_base:5,api_bonus:0},api_plane_info:planes}];
  [10,10,3,2,2,2].forEach((type,i)=>{const ship=h.store.info.ships[i+1];h.store.const.$ships[ship.api_ship_id].api_stype=type;ship.api_sakuteki=[1000,1000];});
  const slots=[1,2,3,4,5,6].map(id=>W.entry(h.store,id));h.set('slots',slots);
  h.set('report',W.inspect(h.service,h.store,slots,{kind:'normal',fleet:1,area:'6-5',target:'boss',phase:'',missionId:1,revision:0}));
  const draft=require('../../src/ui/workbench/airbase_editor').observedDraft(h.store,'6-5');draft[0].targets=['F','I'];draft[0].targetsLocked=true;
  h.set('landBaseDrafts',{'6-5':{bases:draft,warnings:['下路']}});
  const choose=value=>h.find(h.render(),n=>n.type?.name==='RoutePicker').props.onChange(value);
  choose('guide:6-5-04');h.render();
  const other=structuredClone(draft);other[0].targets=['C','G'];
  h.set('landBaseDrafts',{'6-5':{bases:other,warnings:['中路']}});
  choose('guide:6-5-02');h.render();
  assert.deepEqual(h.get('landBaseDrafts')['6-5'].bases[0].targets,['F','I']);
  assert.deepEqual(h.get('landBaseDrafts')['6-5'].warnings,['下路']);
  assert.deepEqual(h.get('routeDrafts')['guide:6-5-04'].landBaseEntry.bases[0].targets,['C','G']);
});

test('base changes during completion discard the result and preserve the fleet draft',async()=>{
  const h=harness();h.set('area','6-5');h.store.airbaseSync={complete:true};
  h.store.info.airbase=[{api_area_id:6,api_rid:1,api_action_kind:1,api_distance:{api_base:5,api_bonus:0},
    api_plane_info:Array.from({length:4},(_,i)=>({api_squadron_id:i+1,api_slotid:0,api_count:0,api_max_count:18,api_state:0}))},
    {api_area_id:7,api_rid:1,api_action_kind:0,api_plane_info:[{api_squadron_id:1,api_slotid:0,api_count:0,api_state:0}]}];
  h.set('slots',[W.entry(h.store,1),null,null,null,null,null]);const before=JSON.stringify(h.get('slots'));
  let finish;h.service.recommendNormalFleet=()=>new Promise(resolve=>{finish=resolve;});
  const pending=h.find(h.render(),n=>n.props.className==='paa-wb-complete').props.onClick();
  await new Promise(resolve=>setTimeout(resolve,30));assert(finish);
  h.store.info.airbase[1].api_plane_info[0].api_slotid=1001;
  finish({recommendations:[{routeKey:'guide:6-5-02',scheme:W.scheme([W.entry(h.store,2)],1)}]});
  await pending;assert.equal(JSON.stringify(h.get('slots')),before);assert.match(h.get('error'),/基地航空队资料已变化/);
});

function airRouteHarness(){
  const h=harness(),routes=require('../../src/domain/routes/route_plans').recommendedOptions('6-4','boss').filter(o=>!o.fallback);
  h.set('area','6-4');h.store.airbaseSync={complete:true,relocationsComplete:true};
  h.store.info.airbase=[{api_area_id:6,api_rid:1,api_action_kind:0,api_distance:8,
    api_plane_info:Array.from({length:4},(_,i)=>({api_squadron_id:i+1,api_slotid:0,api_count:0,api_max_count:18,api_state:0}))}];
  const calls=[],keys=routes.map(o=>o.key);
  h.service.recommendNormalFleet=async()=>{
    h.calls.fleet++;
    return {routeResults:routes.map((o,i)=>({...o,status:'available',chance:{probability:1},recommendationIndex:i})),
      recommendations:keys.map((routeKey,i)=>({routeKey,scheme:W.scheme([W.entry(h.store,i+1)],1)}))};
  };
  const assessment=samples=>({status:'estimated',samples,balance:require('../../src/domain/combat/combat_balance').fromRatio(2)});
  h.service.compareWorkbenchRoutes=async(_store,rows)=>rows.map(row=>assessment(row.samples));
  h.service.assessWorkbenchCombat=async args=>assessment(args.samples);
  const dispatch=async({option,proposal,report})=>{
    calls.push({key:option.key,id:report.scheme.ships[0].id,working:h.get('working')});
    return {proposal:{bases:proposal.bases,warnings:[option.key]},assessment:assessment(1024)};
  };
  h.service.selectWorkbenchLandBaseCombat=dispatch;
  const complete=()=>h.find(h.render(),n=>n.props.className==='paa-wb-complete').props.onClick();
  const wait=async check=>{
    for(let i=0;i<200&&!check();i++)await new Promise(resolve=>setTimeout(resolve,10));
    assert(check(),JSON.stringify(calls));
  };
  return {h,calls,keys,complete,wait,dispatch,result:key=>h.get('routeCombatResults')[key]};
}

test('6-4 completes all dispatches after the foreground choice and reuses each prepared route',async()=>{
  const {h,calls,keys,complete,wait,dispatch,result}=airRouteHarness();
  let release;
  h.service.selectWorkbenchLandBaseCombat=async input=>{
    const selected=await dispatch(input);
    if(calls.length===3)await new Promise(resolve=>{release=resolve;});
    return selected;
  };
  await complete();
  assert.equal(calls.length,1);
  const winner=h.get('mapRoute'),draft=h.get('landBaseDrafts'),slots=h.get('slots');
  assert.equal(winner,calls[0].key);
  assert.equal(result(winner).samples,1024);
  await wait(()=>!!release);
  try{
    assert.equal(result(calls[1].key).samples,1024);
    assert.equal(result(calls[2].key).status,'pending');
  }finally{release();}
  await wait(()=>keys.every(key=>result(key)?.samples===1024));
  assert.equal(calls.length,keys.length);
  assert.deepEqual(calls.map(c=>c.working),keys.map((_,i)=>i===0));
  for(const [i,key] of keys.entries())assert.equal(calls.find(c=>c.key===key).id,i+1);
  assert.equal(h.get('mapRoute'),winner);assert.equal(h.get('slots'),slots);assert.equal(h.get('landBaseDrafts'),draft);
  const other=calls[1];
  await h.find(h.render(),n=>n.type?.name==='RoutePicker').props.onChange(other.key);
  assert.equal(h.get('slots')[0].id,other.id);
  assert.deepEqual(h.get('landBaseDrafts')['6-4'].warnings,[other.key]);
  assert.equal(calls.length,keys.length);assert.equal(h.calls.fleet,1);
});

test('6-4 groups only remaining routes after the foreground selection and publishes each completion',async()=>{
  const {h,calls,keys,complete,wait,dispatch,result}=airRouteHarness();
  const batches=[];
  h.service.selectWorkbenchLandBaseBatch=async(store,rows,isCurrent,notify)=>{
    batches.push(rows.map(row=>row.option.key));
    for(const [i,row] of rows.entries()){
      assert(isCurrent());
      notify(i,await dispatch({...row,store}));
      assert.equal(result(row.option.key).samples,1024);
    }
  };
  await complete();
  await wait(()=>keys.every(key=>result(key)?.samples===1024));
  assert.deepEqual(batches,[keys.filter(k=>k!==h.get('mapRoute'))]);
  assert.deepEqual(calls.map(c=>c.working),keys.map((_,i)=>i===0));
});

test('switching during dispatch gives the clicked route priority and still finishes the other routes',async()=>{
  const {h,calls,keys,complete,wait,dispatch,result}=airRouteHarness();
  let release;
  h.service.selectWorkbenchLandBaseCombat=async input=>{
    const selected=await dispatch(input);
    if(calls.length===2)await new Promise(resolve=>{release=resolve;});
    return selected;
  };
  await complete();await wait(()=>!!release);
  const other=keys.find(key=>!calls.some(c=>c.key===key));
  try{
    await h.find(h.render(),n=>n.type?.name==='RoutePicker').props.onChange(other);
    assert.equal(h.get('mapRoute'),other);
  }finally{release();}
  await wait(()=>keys.every(key=>result(key)?.samples===1024));
  assert.equal(h.get('mapRoute'),other);
  assert.deepEqual(h.get('landBaseDrafts')['6-4'].warnings,[other]);
});

test('in-place inventory changes retire pending support and preserve the completed route',async()=>{
  const {h,calls,complete,wait,dispatch,result}=airRouteHarness();
  let release;
  h.service.selectWorkbenchLandBaseCombat=async input=>{
    const selected=await dispatch(input);
    if(calls.length===2)await new Promise(resolve=>{release=resolve;});
    return selected;
  };
  await complete();await wait(()=>!!release);
  h.store.info.ships[7].api_lv++;release();
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(calls.length,2);
  assert.equal(result(calls[0].key).samples,1024);
  assert.equal(result(calls[1].key),undefined);
});

test('a failed dispatch does not strand the rest, and clearing the draft cancels late results',async()=>{
  const {h,calls,complete,wait,dispatch,result}=airRouteHarness();
  let release;
  h.service.selectWorkbenchLandBaseCombat=async input=>{
    const selected=await dispatch(input);
    if(calls.length===2)throw Error('failed');
    if(calls.length===3)await new Promise(resolve=>{release=resolve;});
    return selected;
  };
  await complete();await wait(()=>!!release);
  try{
    assert.equal(result(calls[1].key).status,'unknown');
    assert.equal(h.get('error'),'');
    h.find(h.render(),n=>n.type==='button'&&n.children.includes('一键清空')).props.onClick();
  }finally{release();}
  await new Promise(resolve=>setImmediate(resolve));
  assert.deepEqual(h.get('routeCombatResults'),{});assert.equal(calls.length,3);
});

test('7-4 completion does not wait for another route after the selected group winner is ready',async()=>{
  const h=harness(),routes=require('../../src/domain/routes/route_plans').recommendedOptions('7-4','boss');
  const [first,second]=routes.filter(o=>o.groupKey==='guide:7-4-01');
  const options=[routes.find(o=>o.key==='guide:7-4-04'),second];
  h.set('area','7-4');h.set('mapRoute',first.key);
  h.store.airbaseSync={complete:true,relocationsComplete:true};
  h.store.info.airbase=[{api_area_id:7,api_rid:1,api_action_kind:0,api_distance:8,
    api_plane_info:Array.from({length:4},(_,i)=>({api_squadron_id:i+1,api_slotid:0,api_count:0,api_max_count:18,api_state:0}))}];
  const scheme=W.scheme([W.entry(h.store,1)],1);
  h.service.recommendNormalFleet=async()=>({routeResults:options.map((o,i)=>({...o,status:'available',chance:{probability:1},recommendationIndex:i})),
    recommendations:options.map(o=>({routeKey:o.key,scheme}))});
  let release;const seen=[];
  h.service.selectWorkbenchLandBaseCombat=async args=>{
    assert.equal(args.proposal.autoFit,true);
    assert.equal(args.proposal.bases.length,1);
    assert(!args.proposal.bases[0].targets.some(Boolean),'each worker plans its own waves');
    seen.push(args.option.key);
    return {assessment:{status:'estimated',samples:1024},proposal:args.proposal};
  };
  h.service.assessWorkbenchCombat=async({option,samples,landBases})=>{
    assert.equal(option.key,options[0].key);
    assert.equal(samples,256);
    assert(!landBases?.length);
    assert.equal(h.get('working'),false,'background fleet comparison starts after the selected route finishes');
    await new Promise(resolve=>{release=resolve;});return {status:'estimated'};
  };
  const completed=h.find(h.render(),n=>n.props.className==='paa-wb-complete').props.onClick();
  let settled=false;completed.then(()=>{settled=true;});
  for(let i=0;i<100&&!release;i++)await new Promise(resolve=>setTimeout(resolve,10));
  assert(release,'the remaining route begins in the background');
  for(let i=0;i<40&&!settled;i++)await new Promise(resolve=>setTimeout(resolve,10));
  try{assert(settled,'selected route completion does not wait for the other route');
    assert.deepEqual(seen,[options[1].key]);assert.equal(h.get('working'),false);
    assert.equal(h.get('mapRoute'),second.key);
    assert.equal(h.get('routeCombatResults')[options[1].key].status,'estimated','selected forecast is available while other routes are still being assessed');
  }finally{release();await completed;}
  for(let i=0;i<100&&seen.length<2;i++)await new Promise(resolve=>setTimeout(resolve,10));
  assert.deepEqual(seen,[options[1].key,options[0].key]);
});

test('completion uses current base aircraft instead of an unlocked stale proposal',async()=>{
  const h=harness();h.set('area','6-5');h.store.airbaseSync={complete:true,relocationsComplete:true};
  const planes=Array.from({length:4},(_,i)=>({api_squadron_id:i+1,api_slotid:i?0:1001,
    api_count:i?0:18,api_max_count:18,api_state:i?0:1}));
  h.store.info.airbase=[{api_area_id:6,api_rid:1,api_action_kind:1,api_distance:8,api_plane_info:planes}];
  for(const id of [1001,1002]){h.store.info.equips[id]={api_id:id,api_slotitem_id:id,api_level:0,api_alv:0};
    h.store.const.$equips[id]={api_id:id,api_name:`飞机${id}`,api_type:[0,0,47],api_distance:8,api_tyku:1};}
  const draft=require('../../src/ui/workbench/airbase_editor').observedDraft(h.store,'6-5');
  h.set('landBaseDrafts',{'6-5':{bases:draft,warnings:[]}});planes[0].api_slotid=1002;
  let request;h.service.recommendNormalFleet=async input=>{request=input;throw Error('test stop');};
  await h.find(h.render(),n=>n.props.className==='paa-wb-complete').props.onClick();
  assert(request);assert(request.landBaseEquipmentIds.includes(1002));assert(!request.landBaseEquipmentIds.includes(1001));
  assert.equal(h.get('landBaseDrafts')['6-5'].bases[0].slots[0].itemId,1001,'a failed completion does not overwrite the saved draft');
});

test('B143 hull comparison uses the rebased squadrons and invalidates the search when only a held target changes',async()=>{
  const h=harness(),quest=require('../../data/quests/requirements.json').quests.find(q=>q.code==='B143');
  h.store.questState={known:true,tasks:[{api_no:quest.ids[0],api_title:quest.title,api_state:2}]};
  h.set('area','6-5');h.set('selectedQuests',['B143']);
  h.store.airbaseSync={complete:true,relocationsComplete:true};
  h.store.info.airbase=[{api_area_id:6,api_rid:1,api_action_kind:1,api_plane_info:[]}];
  const [base]=require('../../src/ui/workbench/airbase_editor').observedDraft(h.store,'6-5');
  const queries=[];
  h.service.recommendNormalFleet=query=>{queries.push(query);return {recommendations:[],routeResults:[]};};
  for(const target of ['C','M']){
    h.set('landBaseDrafts',{'6-5':{bases:[{...base,targets:[target,target],targetsLocked:true}]}});
    await h.find(h.render(),node=>node.props.className==='paa-wb-complete').props.onClick();
  }
  assert.deepEqual(queries.map(query=>query.landBases[0].targets),[['C','C'],['M','M']]);
});

test('7-4 boss search receives its own observed base targets without selecting a quest',async()=>{
  const h=harness();h.set('area','7-4');h.set('target','boss');
  h.store.airbaseSync={complete:true,relocationsComplete:true};
  h.store.info.airbase=[{api_area_id:7,api_rid:1,api_action_kind:1,api_plane_info:[]}];
  const [base]=require('../../src/ui/workbench/airbase_editor').observedDraft(h.store,'7-4');
  h.set('landBaseDrafts',{'7-4':{bases:[{...base,targets:['P','P'],targetsLocked:true}]}});
  let query;h.service.recommendNormalFleet=args=>{query=args;return {recommendations:[],routeResults:[]};};
  await h.find(h.render(),node=>node.props.className==='paa-wb-complete').props.onClick();
  assert.equal(query.questCodes,undefined);assert.deepEqual(query.landBases[0].targets,['P','P']);
});

test('in-place ship changes during completion discard the result and preserve the draft',async()=>{
  const h=harness();h.set('area','6-5');h.set('mapRoute','guide:6-5-02');
  h.set('slots',[W.entry(h.store,1),null,null,null,null,null]);const before=JSON.stringify(h.get('slots'));
  let finish;h.service.recommendNormalFleet=()=>new Promise(resolve=>{finish=resolve;});
  const pending=h.find(h.render(),n=>n.props.className==='paa-wb-complete').props.onClick();
  await new Promise(resolve=>setTimeout(resolve,30));assert(finish);
  h.store.info.ships[1].api_nowhp=(h.store.info.ships[1].api_nowhp||10)-1;
  finish({recommendations:[{routeKey:'guide:6-5-02',scheme:W.scheme([W.entry(h.store,2)],1)}]});
  await pending;assert.equal(JSON.stringify(h.get('slots')),before);assert.match(h.get('error'),/舰队或装备资料已变化/);
});

test('recreated poi state wrappers reuse a completed fleet until the business inputs change',async()=>{
  const h=harness('normal',undefined,store=>({...store,info:{...store.info},const:{...store.const}}));
  const complete=()=>h.find(h.render(),n=>n.props.className==='paa-wb-complete').props.onClick();
  await complete();assert.equal(h.get('error'),'');await complete();
  assert.equal(h.calls.fleet,1);assert.equal(h.get('error'),'');
  h.store.info.useitems={68:{api_count:10}};await complete();
  assert.equal(h.calls.fleet,2);assert.equal(h.get('error'),'');
});

test('switching routes does not reuse a cached fleet after in-place account changes',async()=>{
  const h=harness(),options=require('../../src/domain/routes/route_plans').recommendedOptions('3-5').filter(o=>!o.fallback).slice(0,2);
  h.set('mapRoute',options[0].key);let calls=0;
  h.service.recommendNormalFleet=()=>{calls++;return {routeResults:options.map((o,i)=>({...o,status:'available',chance:{min:1,max:1},recommendationIndex:i})),
    recommendations:options.map(o=>({routeKey:o.key,scheme:W.scheme([W.entry(h.store,1)],1)}))};};
  await h.find(h.render(),n=>n.props.className==='paa-wb-complete').props.onClick();h.render();assert.equal(calls,1);
  h.store.info.ships[1].api_nowhp=(h.store.info.ships[1].api_nowhp||10)-1;
  await h.control(h.render(),'参考路线').props.onChange({target:{value:options[1].key}});h.render();
  assert.equal(calls,2,'same object references must not reuse a pre-change recommendation');
});

test('3-4 opening the picker after a battle mutation retires the old score without a background search',async()=>{
  const h=harness(),{fromRatio}=require('../../src/domain/combat/combat_balance');
  h.set('area','3-4');h.store.sortie={sortieStatus:[true]};
  const options=W.mapOverview('3-4').options.filter(o=>['guide:3-4-05','guide:3-4-06'].includes(o.key));
  const queries=[];
  h.service.recommendNormalFleet=args=>{queries.push(args);return {
    routeResults:options.map((o,i)=>({...o,status:'available',chance:{probability:1},recommendationIndex:i})),
    recommendations:options.map((o,i)=>({routeKey:o.key,scheme:W.scheme([W.entry(h.store,i+1)],1),
      questPlan:{objectiveKey:'boss-S',winRate:.6-i*.1}}))};};
  const assessments=[];h.service.assessWorkbenchCombat=async({option})=>{assessments.push(option.key);return {status:'estimated',samples:1024,balance:fromRatio(2)};};
  const menu=()=>h.find(h.render(),n=>n.type?.name==='RoutePicker').props;
  await h.find(h.render(),n=>n.props.className==='paa-wb-complete').props.onClick();
  const old=menu(),draft=h.get('slots');assert.equal(old.value,options[0].key);
  assert(old.options.find(o=>o.key===options[1].key).combat.balance);
  h.store.info.ships[1].api_nowhp=12;
  old.onOpen?.();const fresh=menu();
  assert(!fresh.options.some(o=>o.combat?.balance||o.row?.questPlan));
  assert.equal(h.get('slots'),draft);assert.equal(queries.length,1);assert.equal(assessments.length,2);
  assert(!h.find(h.render(),n=>n.props.className==='paa-balance-tier'));
  await fresh.onChange(options[1].key);assert.equal(queries.length,2);assert.equal(queries[1].routeKey,options[1].key);
  assert.equal(menu().value,options[1].key);assert(!h.get('routeDrafts')[options[0].key].combat?.balance);
});

test('completed route assessments switch immediately and preserve each route draft',async()=>{
  const h=harness(),options=require('../../src/domain/routes/route_plans').recommendedOptions('3-5').filter(o=>!o.fallback).slice(0,2);
  h.set('mapRoute',options[0].key);let searches=0;
  h.service.recommendNormalFleet=()=>{searches++;return {routeResults:options.map((o,i)=>({...o,status:'available',chance:{probability:1},recommendationIndex:i})),
    recommendations:options.map((o,i)=>({routeKey:o.key,scheme:W.scheme([W.entry(h.store,i+1)],1)}))};};
  await h.find(h.render(),n=>n.props.className==='paa-wb-complete').props.onClick();h.render();
  for(let i=0;i<100&&!h.get('batchRouteChoices')[options[1].key];i++){
    await new Promise(resolve=>setTimeout(resolve,10));h.render();
  }
  assert(h.get('batchRouteChoices')[options[1].key]);
  const inspected=W.inspect;let inspections=0;W.inspect=(...args)=>{inspections++;return inspected(...args);};
  try{
    const pending=h.find(h.render(),n=>n.type?.name==='RoutePicker').props.onChange(options[1].key);
    assert.equal(pending,undefined,'a ready route switches synchronously');
    assert.equal(h.get('working'),false);assert.equal(h.get('slots')[0].id,2);assert.equal(searches,1);
    assert.equal(inspections,0,'a ready route does not inspect the same fleet again');
    h.render();h.find(h.render(),n=>n.type?.name==='RoutePicker').props.onChange(options[0].key);h.render();
    assert.equal(h.get('slots')[0].id,1);assert.equal(searches,1);
    const count=inspections;
    h.find(h.render(),n=>n.type?.name==='RoutePicker').props.onChange(options[1].key);h.render();
    assert.equal(h.get('slots')[0].id,2);assert.equal(inspections,count,'returning to the unchanged prepared draft reuses its inspection');
  }finally{W.inspect=inspected;}
});

test('in port only the affected route loses its score, while a new search still checks the full inventory',async()=>{
  const h=harness(),routes=require('../../src/domain/routes/route_plans').recommendedOptions('3-5').filter(o=>!o.fallback).slice(0,2);
  h.set('mapRoute',routes[0].key);let searches=0;
  h.service.recommendNormalFleet=()=>{searches++;return {
    routeResults:routes.map((o,i)=>({...o,status:'available',chance:{probability:1},recommendationIndex:i})),
    recommendations:routes.map((o,i)=>({routeKey:o.key,scheme:W.scheme([W.entry(h.store,i+1)],1)}))};};
  h.service.assessWorkbenchCombat=async()=>({status:'estimated',samples:1024,balance:{label:'明显优势',blueShare:.7}});
  const menu=()=>h.find(h.render(),n=>n.type?.name==='RoutePicker').props;
  const complete=()=>h.find(h.render(),n=>n.props.className==='paa-wb-complete').props.onClick();
  await complete();h.render();
  for(let i=0;i<100&&!h.get('batchRouteChoices')[routes[1].key];i++){
    await new Promise(resolve=>setTimeout(resolve,10));h.render();
  }
  const results=()=>routes.map(o=>h.get('routeCombatResults')[o.key]?.samples);
  assert.deepEqual(results(),[1024,1024]);
  h.store.info.ships[7].api_lv++;menu().onOpen();h.render();
  assert.deepEqual(results(),[1024,1024]);
  h.store.info.ships[2].api_nowhp=5;menu().onOpen();h.render();
  assert.deepEqual(results(),[1024,undefined]);assert.equal(searches,1);
  await complete();assert.equal(searches,2);
});

test('completed route assessments are not reused after an in-place account change',async()=>{
  const h=harness(),options=require('../../src/domain/routes/route_plans').recommendedOptions('3-5').filter(o=>!o.fallback).slice(0,2);
  h.set('mapRoute',options[0].key);let searches=0;
  h.service.recommendNormalFleet=()=>{searches++;return {routeResults:options.map((o,i)=>({...o,status:'available',chance:{probability:1},recommendationIndex:i})),
    recommendations:options.map((o,i)=>({routeKey:o.key,scheme:W.scheme([W.entry(h.store,i+1)],1)}))};};
  await h.find(h.render(),n=>n.props.className==='paa-wb-complete').props.onClick();h.render();
  for(let i=0;i<100&&!h.get('batchRouteChoices')[options[1].key];i++){
    await new Promise(resolve=>setTimeout(resolve,10));h.render();
  }
  assert(h.get('batchRouteChoices')[options[1].key]);
  h.store.info.ships[1].api_nowhp=(h.store.info.ships[1].api_nowhp||10)-1;
  await h.find(h.render(),n=>n.type?.name==='RoutePicker').props.onChange(options[1].key);
  assert.equal(searches,2,'a changed account must not reuse the completed assessment');
});

test('in-flight requests with different in-place account states are not deduplicated',async()=>{
  const h=harness(),option=require('../../src/domain/routes/route_plans').recommendedOptions('3-5').find(o=>!o.fallback);
  h.set('mapRoute',option.key);const finish=[];let calls=0;
  h.service.recommendNormalFleet=()=>{calls++;return new Promise(resolve=>finish.push(resolve));};
  const click=h.find(h.render(),n=>n.props.className==='paa-wb-complete').props.onClick;
  const first=click();await new Promise(resolve=>setTimeout(resolve,30));
  h.store.info.ships[1].api_nowhp=(h.store.info.ships[1].api_nowhp||10)-1;
  const second=click();await new Promise(resolve=>setTimeout(resolve,30));assert.equal(calls,2);
  for(const resolve of finish)resolve({recommendations:[{routeKey:option.key,scheme:W.scheme([W.entry(h.store,1)],1)}]});
  await Promise.all([first,second]);
});

test('normal and expedition portraits reveal attributes independently without changing the draft',()=>{
  for(const kind of ['normal','expedition']){
    const h=harness(kind);h.set('slots',[W.entry(h.store,1),W.entry(h.store,2),W.entry(h.store,3),null,null,null]);
    const draft=JSON.stringify(h.get('slots'));
    const grid={children:[1,2,3].map((id,i)=>({dataset:{shipId:String(id)},classList:{contains:()=>true},
      querySelector:()=>true,getBoundingClientRect:()=>({top:i<2?100:300})}))};
    grid.children.forEach(card=>card.parentElement=grid);
    const event=id=>({currentTarget:{closest:()=>grid.children[id-1]}});
    const button=(tree,id)=>h.find(tree,n=>n.props['aria-controls']===`paa-workbench-stats-${kind}-${id}`);
    const detail=(tree,id)=>h.find(tree,n=>n.props.id===`paa-workbench-stats-${kind}-${id}`);
    let tree=h.render();assert.equal(button(tree,1).props['aria-expanded'],false);assert.equal(button(tree,1).props['data-tooltip'],'查看属性');
    button(tree,1).props.onClick(event(1));tree=h.render();
    assert.equal(button(tree,1).props['aria-expanded'],true);assert.equal(button(tree,2).props['aria-expanded'],false);
    assert.equal(button(tree,3).props['aria-expanded'],false);assert.equal(detail(tree,1).props.inert,undefined);
    assert.equal(button(tree,1).props['data-tooltip'],undefined);assert.equal(button(tree,2).props['data-tooltip'],'查看属性');assert.equal(button(tree,3).props['data-tooltip'],'查看属性');
    const attrs=h.find(detail(tree,1),n=>n.props.className==='paa-fleet-ship-stats');
    assert.equal(attrs.props['aria-label'],'草稿配装属性');assert.equal(attrs.props['data-tooltip'],undefined);
    assert(h.find(attrs,n=>n.type==='dd'&&n.children.includes(20)));
    assert.deepEqual(attrs.children.map(row=>h.find(row,n=>n.type==='svg').props['data-stat']),
      ['火力','雷装','对空','装甲','对潜','索敌','回避','运']);
    button(tree,2).props.onClick(event(2));tree=h.render();assert.equal(button(tree,1).props['aria-expanded'],true);
    assert.equal(button(tree,2).props['aria-expanded'],true);assert.equal(button(tree,1).props['data-tooltip'],undefined);assert.equal(JSON.stringify(h.get('slots')),draft);
    h.find(tree,n=>n.type==='button'&&n.children.includes('一键清空')).props.onClick();
    assert.deepEqual(h.get('attributeDetails'),{});
    h.set('slots',[W.entry(h.store,1),null,null,null,null,null]);tree=h.render();assert.equal(button(tree,1).props['aria-expanded'],false);
    assert.equal(h.calls.equipment+h.calls.fleet,0);assert.equal(button(h.render({busy:true}),1).props.disabled,true);
  }
});

test('normal and expedition ship attributes update immediately with draft equipment',()=>{
  for(const kind of ['normal','expedition']){
    const h=harness(kind);Object.assign(h.store.const.$ships[1],{api_ctype:1,api_aftershipid:'0'});
    h.store.const.$equips[1]={api_id:1,api_name:'测试炮',api_type:[0,0,1,1],api_houg:5};
    h.store.info.equips[101]={api_id:101,api_slotitem_id:1,api_level:0};
    h.set('slots',[W.entry(h.store,1),null,null,null,null,null]);
    const findStats=tree=>h.find(tree,n=>n.props['aria-label']==='草稿配装属性');
    const fire=tree=>h.find(findStats(tree),n=>n.type==='div'&&n.children[0]?.type==='dt'&&n.children[0].children.includes('火力')).children[1].children[0];
    let tree=h.render();h.find(tree,n=>n.props['aria-controls']===`paa-workbench-stats-${kind}-1`).props.onClick({currentTarget:{closest:()=>null}});
    tree=h.render();assert.equal(fire(tree),20);
    h.set('slots',[{...W.entry(h.store,1),slots:[101,-1]},null,null,null,null,null]);tree=h.render();assert.equal(fire(tree),25);
    assert.deepEqual(h.store.info.ships[1].api_slot,[-1,-1],'preview does not change real equipment');
    h.find(tree,n=>n.props['aria-controls']===`paa-workbench-stats-${kind}-1`).props.onClick({currentTarget:{closest:()=>null}});
    assert.equal(fire(h.render()),25,'closing retains the last visible draft value');
    h.set('slots',[W.entry(h.store,1),null,null,null,null,null]);tree=h.render();assert.equal(fire(tree),25,'hidden cards retain their last visible value');
    h.find(tree,n=>n.props['aria-controls']===`paa-workbench-stats-${kind}-1`).props.onClick({currentTarget:{closest:()=>null}});
    assert.equal(fire(h.render()),20,'reopening uses the latest draft');
  }
});

test('picker typing and disclosures reuse fleet and route derivations until the draft changes',()=>{
  const h=harness(),original=W.mapOverview;let calculations=0;
  W.mapOverview=(...args)=>{calculations++;return original(...args);};
  try{
    h.set('slots',[W.entry(h.store,2),null,null,null,null,null]);h.render();
    assert.equal(calculations,1);
    h.set('popup',{index:1});h.render();
    h.set('search','村');h.render();
    h.set('shipSort','name');h.render();
    h.set('routeRulesOpen',true);h.render();
    h.set('nodeId','A');h.render();
    assert.equal(calculations,1,'ordinary controls must not recompute map and fleet derivations');
    h.set('slots',[W.entry(h.store,3),null,null,null,null,null]);h.render();
    assert.equal(calculations,2,'changing the draft must recompute derived values');
  }finally{W.mapOverview=original;}
});

test('normal polling never reinspects after modernization, including a draft ship',()=>{
  const h=harness(),originalInterval=global.setInterval,originalClear=global.clearInterval;
  h.set('slots',[W.entry(h.store,1),null,null,null,null,null]);h.render();
  const effect=[...h.effects].reverse().find(entry=>String(entry.fn).includes('const next=getStore()')&&String(entry.fn).includes('setInterval'));
  assert(effect);let tick,stop;
  try{
    global.setInterval=fn=>{tick=fn;return 1;};global.clearInterval=()=>{};
    stop=effect.fn();assert.equal(typeof tick,'function');
    h.store.info.ships={...h.store.info.ships,2:{...h.store.info.ships[2],api_karyoku:[35,40]}};
    tick();assert.equal(h.get('revision'),0,'unrelated modernization must not inspect or rerun combat');
    h.store.info.ships[1].api_karyoku=[30,40];tick();assert.equal(h.get('revision'),0,'selected hull changes also wait for an explicit action');
    tick();assert.equal(h.get('revision'),0,'unchanged data must not repeatedly invalidate');
  }finally{stop?.();global.setInterval=originalInterval;global.clearInterval=originalClear;}
});

test('workbench discards an asynchronous forecast if a draft ship changes before it returns',async()=>{
  const h=harness(),plans=require('../../src/domain/routes/route_plans');
  h.set('area','1-1');h.set('mapRoute',plans.recommendedOptions('1-1')[0].key);
  const slots=[W.entry(h.store,1),null,null,null,null,null];h.set('slots',slots);
  const settings={kind:'normal',fleet:1,area:'1-1',target:'boss',phase:'',missionId:1,revision:0};
  h.set('report',W.inspect(h.service,h.store,slots,settings));
  assert(h.get('report').valid);
  let finish;h.service.assessWorkbenchCombat=()=>new Promise(resolve=>{finish=resolve;});
  h.render();
  const effect=[...h.effects].reverse().find(entry=>String(entry.fn).includes('service.assessWorkbenchCombat({store,report'));
  assert(effect);const cleanup=effect.fn();
  try{
    await new Promise(resolve=>setTimeout(resolve,390));assert.equal(typeof finish,'function');
    h.store.info.ships[1].api_karyoku=[90,90];finish({status:'estimated',balance:{ratio:.5}});
    await new Promise(resolve=>setImmediate(resolve));
    assert.equal(h.get('combatRevision'),1);
    const text=node=>typeof node==='string'?node:(node?.children||[]).map(text).join(' ');
    assert.match(text(h.render()),/点击按当前阵容重算/,'a forecast for the old hull must never be published');
  }finally{cleanup?.();}
});

test('a content-cached draft forecast renders immediately without scheduling a worker',()=>{
  const h=harness(),plans=require('../../src/domain/routes/route_plans');
  h.set('area','1-1');h.set('mapRoute',plans.recommendedOptions('1-1')[0].key);
  const slots=[W.entry(h.store,1),null,null,null,null,null];h.set('slots',slots);
  const settings={kind:'normal',fleet:1,area:'1-1',target:'boss',phase:'',missionId:1,revision:0};
  h.set('report',W.inspect(h.service,h.store,slots,settings));assert(h.get('report').valid);
  let requests=0,captured;h.service.assessWorkbenchCombat=()=>{requests++;throw Error('cached battle should not start a worker');};
  const {WorkbenchCombatCache,key}=require('../../src/application/workbench_combat_cache'),cache=new WorkbenchCombatCache();
  h.service.getCachedWorkbenchCombat=input=>{captured=input;return cache.get(input);};
  h.render();assert(key(captured));cache.putKey(key(captured),{status:'estimated',balance:{label:'明显优势',blueShare:.7}});
  h.set('report',W.inspect(h.service,h.store,slots,settings));
  const tree=h.render();assert(h.find(tree,n=>n.props.className==='paa-combat-balance'));
  const effect=[...h.effects].reverse().find(entry=>String(entry.fn).includes('service.assessWorkbenchCombat({store,report'));
  assert(effect);assert.equal(effect.fn(),undefined);assert.equal(requests,0);
});

test('game data changes do not recalculate a retained draft until explicitly edited',()=>{
  const h=harness(),original=W.mapOverview;let calculations=0;
  h.set('area','3-5');h.store.info.maps={35:{api_gauge_type:1,api_required_defeat_count:5,api_defeat_count:1}};
  h.store.info.useitems={95:{api_count:2}};h.store.info.resources={api_fuel:10};
  h.store.const.$equips[600]={api_id:600,api_name:'装备',api_type:[0,0,1,1]};
  h.store.info.equips[600]={api_id:600,api_slotitem_id:600,api_level:0};
  h.set('slots',[{...W.entry(h.store,2),slots:[600,-1]}]);
  W.mapOverview=(...args)=>{calculations++;return original(...args);};
  try{
    const readProgress=()=>h.find(h.render(),n=>n.props.className==='paa-wb-progress-value').children.join('');
    assert.match(readProgress(),/剩余 4/);assert.equal(calculations,1);
    h.store.info.maps[35].api_defeat_count=2;assert.match(readProgress(),/剩余 4/);
    h.store.info.useitems[95].api_count=3;h.render();
    h.store.info.resources.api_fuel=11;h.render();
    h.store.info.fleets[0].api_ship[0]=2;h.render();
    h.store.info.ships[2].api_cond=32;h.render();
    h.store.const.$ships[2].api_soku=5;h.render();
    h.store.info.equips[600].api_level=2;h.render();
    h.store.const.$equips[600].api_name='变化的装备';h.render();
    assert.equal(calculations,1);
    h.set('slots',[...h.get('slots')]);assert.match(readProgress(),/剩余 3/);
    assert.equal(calculations,2,'an explicit draft edit uses the latest data');
  }finally{W.mapOverview=original;}
});

test('in-place mission master updates invalidate expedition income without a new draft',()=>{
  const h=harness('expedition'),original=W.income;let calculations=0;
  h.set('slots',[W.entry(h.store,2)]);const mission=h.store.const.$missions[h.get('missionId')];
  W.income=(...args)=>{calculations++;return original(...args);};
  try{h.render();assert.equal(calculations,1);mission.api_use_fuel=0.9;h.render();assert.equal(calculations,2);}
  finally{W.income=original;}
});

test('map gauge changes wait for an explicit route calculation',()=>{
  const h=harness();h.set('area','7-3');h.store.info.maps={73:{api_gauge_num:1}};h.render();
  const phase=()=>h.refs.find(ref=>ref.current?.dependencies?.[1]==='7-3'&&ref.current?.dependencies?.[0]==='normal');
  assert.equal(phase().current.value,'gauge1');
  h.store.info.maps[73].api_gauge_num=2;h.render();
  assert.equal(phase().current.value,'gauge1');
  h.set('revision',1);h.render();assert.equal(phase().current.value,'gauge2');
});

test('only current final forecasts supply map formations, including prepared raids without a combat tier',()=>{
  const h=harness(),slots=[1,2,3,4,5,6].map(id=>W.entry(h.store,id));h.set('slots',slots);
  const select=(area,target)=>{
    h.set('area',area);h.set('target',target);h.set('mapRoute',W.mapOverview(area,target).options.find(o=>o.fallback).key);
    const settings={kind:'normal',fleet:1,area,target,phase:'',missionId:1,revision:0};
    h.set('report',W.inspect(h.service,h.store,slots,settings));assert(h.get('report').valid);
  };
  const marker=(tree,role)=>h.find(tree,n=>n.props.role===role&&n.props['aria-label']?.startsWith('C 点')).props;
  const smoke={rate:.8,layers:[.5,.2,.1]};
  const forecast={status:'estimated',path:['A','C'],samples:1024,diagnostics:{nodes:[{id:'C',kind:'battle',ownFormation:'lineAhead',smoke}]}};
  let result=forecast;h.service.getCachedWorkbenchCombat=()=>result;
  select('1-1','boss');h.set('mapExpanded',true);
  const hint=()=>marker(h.render(),'img')['data-tooltip'];
  assert(!h.get('combatDetailsOpen'));assert.match(hint(),/我方推荐阵形：单纵阵/);
  for(const role of ['img','button'])assert.match(marker(h.render(),role)['data-tooltip'],/我方推荐阵形：单纵阵\n建议施放烟幕 · 发动率 80%/);
  h.set('nodeId','C');const label=()=>h.find(h.render(),n=>n.props.className==='paa-map-own-formation')?.children[0];
  const hasSmoke=()=>!!h.find(h.render(),n=>n.props.className==='paa-map-smoke-marker'||n.props.className==='paa-map-smoke-details');
  assert.equal(label(),'我方推荐阵形：单纵阵');assert(hasSmoke());
  assert.match(h.find(h.render(),n=>n.props.className==='paa-map-smoke-details').children[0],/一层 50% · 二层 20% · 三层 10%/);
  for(const change of [{samples:256},{status:'unknown'},{status:'pending'},{status:'awaitingCompletion'},{path:['B','C']}]){
    result={...forecast,...change};h.set('combatRevision',h.get('combatRevision')+1);
    assert.doesNotMatch(hint(),/推荐阵形|烟幕/);assert.equal(label(),undefined);assert(!hasSmoke());
  }
  result={status:'unknown',reasonCode:'airRaidOnly',path:['B','C'],samples:1024,diagnostics:{nodes:[{id:'C',kind:'aerialRaid',ownFormation:'diamond',smoke}]}};
  select('5-2','C');assert.match(hint(),/我方推荐阵形：轮形阵/);assert.equal(label(),'我方推荐阵形：轮形阵');
  assert(!hasSmoke());assert.doesNotMatch(hint(),/烟幕/);
  assert(!h.find(h.render(),n=>n.props.className==='paa-balance-tier'));
  h.set('draftContext','old');assert.doesNotMatch(hint(),/推荐阵形/);h.set('draftContext',null);
  assert.equal(label(),'我方推荐阵形：轮形阵');
  h.store.info.ships[1].api_cond=21;h.set('returnRefresh',1);
  assert.doesNotMatch(hint(),/推荐阵形/);assert.equal(label(),undefined);
});

test('map node selection preserves the collapsed assessment without exposing threats',()=>{
  const h=harness(),slots=[W.entry(h.store,2)],settings={kind:'normal',fleet:1,area:'1-1',target:'boss',phase:'',missionId:1,revision:0};
  h.set('area','1-1');h.set('slots',slots);h.set('mapRoute',W.mapOverview('1-1').options[0].key);
  h.set('report',W.inspect(h.service,h.store,slots,settings));
  const section=()=>h.find(h.render(),n=>n.props.className==='paa-wb-threat');
  const text=n=>typeof n==='string'?n:(n?.children||[]).map(text).join(' ');
  const before=text(section());assert.match(before,/战况预测/);assert.doesNotMatch(before,/最大威胁/);
  assert.doesNotMatch(before,/目标点最大威胁|道中最大威胁|资料待确认/);
  h.set('nodeId','A');assert.equal(text(section()),before);
  h.set('nodeId','C');assert.equal(text(section()),before);
  h.set('nodeId',null);assert.equal(text(section()),before);
  assert.equal(h.calls.fleet+h.calls.equipment,0);
});

test('combat prediction does not reserve a line for the final-stage notice',()=>{
  const h=harness();h.set('area','3-5');
  const option=W.mapOverview('3-5').options.find(o=>require('../../src/domain/routes/route_plans').optionPaths(o).some(p=>p.includes('H')));
  assert(option);h.set('mapRoute',option.key);
  const section=()=>h.find(h.render(),n=>n.props.className==='paa-wb-threat');
  assert.equal(h.find(section(),n=>n.props.className==='paa-balance-stage-note'),undefined);
  h.set('area','1-1');h.set('mapRoute',W.mapOverview('1-1').options[0].key);
  assert.equal(h.find(section(),n=>n.props.className==='paa-balance-stage-note'),undefined);
});

test('battle comparison result appears beside its heading without hover details',t=>{
  // This is a rendering check, not a test of the simulation's wall-clock budget.
  t.mock.method(performance,'now',()=>0);
  const h=harness(),ship=h.store.info.ships[1],master=h.store.const.$ships[1];
  Object.assign(ship,{api_nowhp:30,api_maxhp:30,api_soukou:[12,12],api_karyoku:[35,35],api_raisou:[30,30],api_kyouka:[0,0,0,0],api_lucky:[20,20],api_kaihi:[60,60]});
  Object.assign(master,{api_houg:[35,35],api_raig:[30,30],api_leng:2});
  const slots=[W.entry(h.store,1)],settings={kind:'normal',fleet:1,area:'1-1',target:'boss',phase:'',missionId:1,revision:0};
  h.set('area','1-1');h.set('slots',slots);h.set('mapRoute',W.mapOverview('1-1').options.find(o=>o.name==='单巡洋流').key);
  h.set('report',W.inspect(h.service,h.store,slots,settings));
  const section=()=>h.find(h.render(),n=>n.props.className==='paa-wb-threat');
  const head=h.find(section(),n=>n.props.className==='paa-wb-section-head');
  const tier=h.find(head,n=>n.props.className==='paa-balance-tier');
  assert(tier);assert.equal(tier.props['data-tooltip'],undefined);
  const comparison=h.find(section(),n=>n.props.className==='paa-combat-balance');
  assert(comparison);assert.equal(comparison.props['data-tooltip'],undefined);
  assert.equal(h.find(comparison,n=>n.props.className==='paa-balance-tier'),undefined);
  assert(!head.children.some(child=>child?.props?.className==='paa-muted'));
  const toggle=h.find(head,n=>n.props.className==='paa-balance-toggle');
  assert(toggle);assert.equal(toggle.props['aria-expanded'],false);
  const detail=()=>h.find(section(),n=>n.props.id==='normal-combat-details');
  assert.equal(detail().props['aria-hidden'],true);assert.equal(detail().props.inert,'');
  const preview=()=>h.find(section(),n=>n.props.className==='paa-forecast-preview');
  const figures=root=>h.find(root,n=>n.props.className==='paa-balance-summary').children
    .filter(n=>n?.props?.className==='paa-balance-summary-row').map(row=>row.children.map(cell=>cell.children[0]));
  const compact=figures(preview());
  assert(h.find(preview(),n=>n.props.className==='paa-balance-table-scroll'));
  assert(!h.find(section(),n=>n.props.className==='paa-threat-cards'));
  assert.deepEqual(compact.map(([label])=>label),['目标点抵达率','抵达目标点后 S 胜率（含夜战）','综合资源消耗']);
  assert.match(compact[0][1],/%$/);
  assert.match(compact[2][1],/^(?:极低|较低|平衡|较高|极高)$/);
  assert.equal(h.find(detail(),n=>n.props.className==='paa-balance-details'),undefined);
  toggle.props.onClick();assert.equal(h.find(section(),n=>n.props.className==='paa-balance-toggle').props['aria-expanded'],true);
  assert.equal(preview(),undefined);
  assert.equal(detail().props['aria-hidden'],false);assert.equal(detail().props.inert,undefined);
  assert.deepEqual(figures(detail()),compact);
  assert(h.find(detail(),n=>n.props.className==='paa-balance-table-scroll'));
  const scroller=h.find(section(),n=>n.props.className==='paa-balance-scroll');
  assert.equal(scroller.props.role,'region');assert.equal(scroller.props.tabIndex,0);
  assert(h.find(scroller,n=>n.props.className==='paa-balance-details'));
  assert(h.find(scroller,n=>n.props.className==='paa-threat-cards'),'the threat cards share the same scroll area');
  assert(scroller.children.findIndex(n=>n?.props?.className==='paa-threat-cards')>
    scroller.children.findIndex(n=>n?.props?.id==='normal-combat-details'),'expanded threats follow all simulation details');
  assert(h.find(scroller,n=>n.props.className==='paa-enemy-detail-card'),'expanded enemies show the detailed card');
  h.find(section(),n=>n.props.className==='paa-balance-toggle').props.onClick();
  assert.equal(detail().props['aria-hidden'],true);
  assert(!h.find(section(),n=>n.props.className==='paa-threat-cards'));
  assert.equal(h.find(head,n=>n.props.className==='paa-balance-title').children[0],'战况预测');
  const click=(target={},selection=null,extra={})=>({button:0,target,currentTarget:{ownerDocument:{getSelection:()=>selection},contains:()=>true},...extra});
  assert.equal(section().props['data-expandable'],true);
  section().props.onClick(click({closest:()=>null}));assert.equal(detail().props['aria-hidden'],false);
  for(const area of ['.paa-threat-cards','.paa-collapse','.paa-balance-table-scroll']){
    section().props.onClick(click({closest:s=>s.includes(area)?{}:null}));
    assert.equal(detail().props['aria-hidden'],true,area+' closes the forecast');
    section().props.onClick(click({closest:s=>s.includes('.paa-forecast-preview')?{}:null}));
    assert.equal(detail().props['aria-hidden'],false,'preview reopens the forecast');
  }
  section().props.onClick(click({closest:()=>({})}));assert.equal(detail().props['aria-hidden'],false,'nested controls remain independently usable');
  section().props.onClick(click({closest:()=>null},{isCollapsed:false,anchorNode:{}}));assert.equal(detail().props['aria-hidden'],false,'selecting text does not toggle');
  section().props.onClick(click({closest:()=>null},null,{button:2}));assert.equal(detail().props['aria-hidden'],false,'secondary click does not toggle');
  section().props.onClick(click({closest:()=>null}));assert.equal(detail().props['aria-hidden'],true,'expanded card whitespace closes the forecast');
  section().props.onClick(click({closest:()=>null}));assert.equal(detail().props['aria-hidden'],false);
  const scroll={closest:()=>null,matches:s=>s.includes('.paa-balance-scroll'),getBoundingClientRect:()=>({left:10}),clientLeft:0,clientWidth:200};
  const bar={closest:selector=>selector==='.paa-balance-scroll'?scroll:selector==='.paa-combat-balance'?{}:null};
  section().props.onClick(click(bar,null,{clientX:100}));assert.equal(detail().props['aria-hidden'],true,'the comparison bar closes as well as opens');
  section().props.onClick(click(bar,null,{clientX:100}));assert.equal(detail().props['aria-hidden'],false);
  section().props.onClick(click(scroll,null,{clientX:211}));assert.equal(detail().props['aria-hidden'],false,'scrollbar stays usable');
  h.find(section(),n=>n.props.className==='paa-balance-toggle').props.onClick();assert.equal(detail().props['aria-hidden'],true);
  h.set('report',{valid:false});
  const calculating=h.render(),region=h.find(calculating,n=>n.props['data-result-region']==='route');
  assert.equal(region.props['aria-busy'],true);
  assert.equal(h.find(region,n=>n.props.className==='paa-wb-calculation-content').props['aria-hidden'],true);
  assert(h.find(calculating,n=>n.props.className==='paa-wb-calculating paa-wb-shared-calculation'));
  h.set('report',{valid:false,scheme:W.scheme(slots,1),settingsKey:JSON.stringify(settings)});
  const pending=section();assert.equal(h.find(pending,n=>n.props.className==='paa-balance-tier'),undefined);
  assert(h.find(pending,n=>n.props.className==='paa-balance-pending'));
});

function expandForecast(t,h){
  t.mock.method(require('../../src/ui/components/combat_balance'),'renderTier',(_h,combat)=>{combat.balance={label:'势均力敌',blueShare:0.5};return {type:'strong',props:{},children:[]};});
  h.set('combatDetailsOpen',true);
}

test('expanded 1-6 forecast shows two distinct enroute enemies under one title',t=>{
  const h=harness();h.set('area','1-6');h.set('target','N');h.set('mapRoute',W.mapOverview('1-6','N').options[0].key);
  expandForecast(t,h);
  const tree=h.render(),findAll=(node,pred)=>!node||typeof node!=='object'?[]:
    [...(pred(node)?[node]:[]),...(node.children||[]).flatMap(child=>findAll(child,pred))];
  const section=h.find(tree,n=>n.props.className==='paa-wb-threat');
  const cards=findAll(section,n=>n.props.className==='paa-threat-card');
  const text=n=>typeof n==='string'?n:(n?.children||[]).map(text).join(' ');
  assert.equal(cards.length,2);assert.match(text(section),/最大威胁/);
  assert.notEqual(text(cards[0]),text(cards[1]));assert.doesNotMatch(text(section),/资料待确认/);
});
test('noncombat destination reserves a blank second slot when fewer than two threats exist',t=>{
  const h=harness();h.set('area','1-6');h.set('target','N');h.set('mapRoute',W.mapOverview('1-6','N').options[0].key);
  const original=W.displayThreat;let enemies=1,status='partial';
  t.mock.method(W,'displayThreat',(...args)=>{const result=original(...args);return {...result,status,enemies:(result?.enemies||[]).slice(0,enemies)};});
  expandForecast(t,h);
  const findAll=(node,pred)=>!node||typeof node!=='object'?[]:
    [...(pred(node)?[node]:[]),...(node.children||[]).flatMap(child=>findAll(child,pred))];
  const text=n=>typeof n==='string'?n:(n?.children||[]).map(text).join(' ');
  for(const count of [1,0])for(const detailed of [false,true]){
    enemies=count;status=count?'partial':'none';h.set('revision',count*2+Number(detailed));h.set('combatDetailsOpen',detailed);
    const section=h.find(h.render(),n=>n.props.className==='paa-wb-threat');
    const grid=h.find(section,n=>n.props.className==='paa-threat-cards');
    const cards=findAll(section,n=>n.props.className==='paa-threat-card');
    const placeholders=findAll(section,n=>n.props.className==='paa-threat-placeholder');
    if(!detailed){assert.equal(grid,undefined);continue;}
    assert.equal(grid.props['data-detailed'],true);
    assert.equal(cards.length,1);assert.equal(placeholders.length,1);
    assert.equal(grid.children.length,3);assert.equal(grid.children[2],placeholders[0]);
    assert.equal(placeholders[0].props['aria-hidden'],true);assert.equal(text(placeholders[0]),'');
    if(count)assert.doesNotMatch(text(section),/无战斗/);
    else assert.match(text(cards[0]),/无战斗/);
  }
});
test('resource threats use both enroute enemies, deduplicate and preserve unknown evidence',t=>{
  const h=harness(),area='2-1',target='R2',overview=W.mapOverview(area,target);
  h.set('area',area);h.set('target',target);h.set('mapRoute',overview.options[0].key);
  h.set('phase','gauge1');h.set('combatDeferredPhase','gauge1');
  const base=W.displayThreat(overview.profile,null).enemies[0];assert(base);
  expandForecast(t,h);
  const a={...base,identityVerified:false,familyKey:'test-a',name:'测试敌甲'},b={...base,identityVerified:false,familyKey:'test-b',name:'测试敌乙'};
  let targetData,enrouteData;
  t.mock.method(W,'displayThreat',(_profile,node)=>node?targetData:enrouteData);
  t.mock.method(W,'displayBossFlagship',()=>targetData);
  const findAll=(node,pred)=>!node||typeof node!=='object'?[]:
    [...(pred(node)?[node]:[]),...(node.children||[]).flatMap(child=>findAll(child,pred))];
  const text=n=>typeof n==='string'?n:(n?.children||[]).map(text).join(' ');
  const check=(revision)=>{h.set('revision',revision);const grid=h.find(h.render(),n=>n.props.className==='paa-threat-cards');
    return {cards:findAll(grid,n=>n.props.className==='paa-threat-card'),empty:findAll(grid,n=>n.props.className==='paa-threat-placeholder')};};
  targetData={status:'none',enemies:[]};enrouteData={status:'qualitative',enemies:[a,b]};
  let result=check(1);assert.equal(result.cards.length,2);assert.equal(result.empty.length,0);
  assert.match(text(result.cards[0]),/测试敌甲/);assert.match(text(result.cards[1]),/测试敌乙/);
  targetData={status:'qualitative',enemies:[a]};enrouteData={status:'qualitative',enemies:[a,b]};
  result=check(2);assert.equal(result.cards.length,2);assert.match(text(result.cards[0]),/测试敌甲/);assert.match(text(result.cards[1]),/测试敌乙/);
  targetData={status:'unknown',enemies:[]};enrouteData={status:'qualitative',enemies:[a]};
  result=check(3);assert.equal(result.cards.length,2);assert.equal(result.empty.length,0);assert.match(text(result.cards[1]),/敌情暂不可用/);
  targetData={status:'none',enemies:[]};enrouteData={status:'qualitative',enemies:[a]};
  result=check(4);assert.equal(result.cards.length,1);assert.equal(result.empty.length,1);
  targetData={status:'none',enemies:[]};enrouteData={status:'qualitative',enemies:[a]};
  h.set('slots',[W.entry(h.store,2)]);
  result=check(5);assert.equal(result.cards.length,1);assert.equal(result.empty.length,1);
  h.set('slots',[]);enrouteData={status:'incomplete',enemies:[a]};
  result=check(6);assert.equal(result.cards.length,2);assert.match(text(result.cards[1]),/敌情暂不可用/);
  targetData={status:'qualitative',enemies:[{...a,nodes:['H']}]};
  enrouteData={status:'qualitative',enemies:[{...a,nodes:['E']}]};
  result=check(7);assert.equal(result.cards.length,1);assert.match(text(result.cards[0]),/H.*E|E.*H/);
});
test('expanded resource routes keep two threat positions for empty and populated fleets',t=>{
  const h=harness(),findAll=(node,pred)=>!node||typeof node!=='object'?[]:
    [...(pred(node)?[node]:[]),...(node.children||[]).flatMap(child=>findAll(child,pred))];
  const text=n=>typeof n==='string'?n:(n?.children||[]).map(text).join(' ');
  expandForecast(t,h);
  for(const [area,target] of [['2-1','R1'],['2-1','R2'],['2-4','R1'],['6-3','R1'],['7-4','O']]){
    const overview=W.mapOverview(area,target),option=overview.options[0];
    h.set('area',area);h.set('target',target);h.set('mapRoute',option.key);
    for(const slots of [[],[W.entry(h.store,2)]]){
    h.set('slots',slots);
    const section=h.find(h.render(),n=>n.props.className==='paa-wb-threat');
    const cards=findAll(section,n=>n.props.className==='paa-threat-card');
    const placeholders=findAll(section,n=>n.props.className==='paa-threat-placeholder');
    assert.equal(cards.length+placeholders.length,2,area+target);
    if(placeholders.length)assert.equal(text(placeholders[0]),'');
    }
  }
});
test('expanded battle target keeps target then enroute threat as independent cards',t=>{
  const h=harness(),slots=[W.entry(h.store,2)],settings={kind:'normal',fleet:1,area:'1-1',target:'boss',phase:'',missionId:1,revision:0};
  h.set('area','1-1');h.set('slots',slots);h.set('mapRoute',W.mapOverview('1-1').options[0].key);
  h.set('report',W.inspect(h.service,h.store,slots,settings));
  expandForecast(t,h);
  const section=h.find(h.render(),n=>n.props.className==='paa-wb-threat');
  const findAll=(node,pred)=>!node||typeof node!=='object'?[]:
    [...(pred(node)?[node]:[]),...(node.children||[]).flatMap(child=>findAll(child,pred))];
  const cards=findAll(section,n=>n.props.className==='paa-threat-card');
  const text=n=>typeof n==='string'?n:(n?.children||[]).map(text).join(' ');
  assert.equal(cards.length,2);assert.match(text(cards[0]),/C 点/);assert.match(text(cards[1]),/A 点/);
  assert.match(text(cards[0]),/轻巡|軽巡/,'Boss card shows the first main-fleet flagship');
  for(const card of cards)assert.equal(findAll(card,n=>n.props?.className==='paa-enemy-node-chip').length,1);
  for(const card of cards){const name=findAll(card,n=>n.props?.className==='paa-threat-name')[0];
    assert(name);assert.equal(name.props['data-tooltip'],name.children[0]);assert.equal(name.props['data-tooltip-overflow'],true);}
});

test('route selection uses a grouped anchored component and keeps names separate from path letters',()=>{
  const h=harness(),options=W.mapOverview('1-4').options;
  h.set('area','1-4');
  const visible=h.find(h.render(),n=>n.type?.name==='RoutePicker').props.options;
  for(const option of options){
    assert.equal(visible.some(o=>o.key===option.key),!option.saury);
    h.set('mapRoute',option.key);
    const picker=h.find(h.render({sauryUiEnabled:true}),n=>n.type?.name==='RoutePicker');
    assert.equal(picker.props.value,option.key);
    assert(picker.props.options.some(o=>o.key===option.key&&o.name===option.name));
  }
  h.set('mapRoute','');assert.equal(h.find(h.render(),n=>n.type?.name==='RoutePicker').props.value,'');
  assert.equal(h.calls.fleet,0);assert.equal(h.calls.equipment,0);
});

test('route choices retain each recommended fleet name and clear it with the fleet',()=>{
  const h=harness(),P=require('../../src/domain/routes/route_plans'),types=[16,3,6,2,2,2];
  for(let i=0;i<types.length;i++)h.store.const.$ships[i+1].api_stype=types[i];
  const slots=types.map((_,i)=>W.entry(h.store,i+1)),settings={kind:'normal',fleet:1,area:'2-2',target:'boss',phase:'',revision:0};
  const report=W.inspect(h.service,h.store,slots,settings),base=P.recommendedOptions('2-2').find(o=>o.id==='2-2-04');
  const saved=P.fleetPathOption(report.route,base);assert.equal(saved.name,'下路水母流');
  h.set('area','2-2');h.set('slots',slots);h.set('report',report);h.set('choices',[saved]);h.set('mapRoute','');
  const choice=()=>h.find(h.render(),n=>n.type?.name==='RoutePicker').props.options.find(o=>o.key===base.key);
  assert.equal(choice().name,'下路水母流','an unselected saved recommendation must keep its fixed-path name');
  h.set('mapRoute',base.key);assert.equal(choice().name,'下路水母流');
  h.set('slots',[]);h.set('mapRoute','');assert.equal(choice().name,base.name,'empty drafts do not retain a previous fleet verdict');
});

test('both charts follow a pending unlock in a restored draft until a stage is chosen or the unlock is recorded',()=>{
  for(const [area,gauge,goal,locked,line] of [
    ['5-6',2,'R',['start#2','I','N'],'2>I'],['7-5',3,'M',['R','S','T'],'P>T']
  ]){
    const h=harness(),slots=[W.entry(h.store,2)];
    h.store.mapUnlocks={};
    h.store.info.maps={[area.replace('-','')]:{api_gauge_num:gauge,api_gauge_type:1,api_required_defeat_count:3,api_defeat_count:0}};
    h.set('area',area);h.set('slots',slots);h.set('mapExpanded',true);
    const check=opened=>{
      const tree=h.render();
      const bar=h.find(tree,n=>n.props.className==='paa-wb-progress');
      if(opened)assert(h.find(bar,n=>n.props.className==='paa-wb-progress-heading').children.includes(area==='5-6'?'N 点':'T 点'));
      else{
        assert(!bar,area+' unlock has no gauge');
        assert(!h.find(tree,n=>n.props.className==='paa-wb-progress-reveal'),area+' has no empty progress container');
      }
      for(const chart of [h.control(tree,'海域地图与攻略进度'),h.find(tree,n=>n.type==='dialog')]){
        const point=id=>h.find(chart,n=>n.type==='g'&&n.props['data-kind']&&n.props.key===id);
        assert(point(goal),area);
        for(const id of locked)assert.equal(!!point(id),opened,area+' '+id);
        assert.equal(!!h.find(chart,n=>n.props.key==='muted-'+line),opened,area+' '+line);
      }
      return h.find(tree,n=>n.type?.name==='RoutePicker').props;
    };
    assert.equal(check(false).currentPhase,'gimmick');
    h.store.mapUnlocks[area+':'+goal]=true;h.set('progressRevision',1);
    assert.equal(check(true).currentPhase,'gauge'+gauge);
    assert.equal(h.get('slots'),slots);assert.equal(h.get('target'),'boss');
    h.store.mapUnlocks={};h.set('progressRevision',2);
    const choose=(picker,phase)=>picker.onChange(picker.options.find(o=>o.phase===phase&&!o.fallback).key);
    choose(check(false),'gauge'+gauge);
    choose(check(true),'gimmick');check(false);
  }
});

test('5-6 switches from transport to R planning and then to N after local arrival evidence',()=>{
  const h=harness();
  const row={api_gauge_type:3,api_gauge_num:1,api_required_defeat_count:280,api_defeat_count:279};
  h.store.info.maps={56:row};h.store.mapUnlocks={};
  const enter=area=>h.find(h.render(),n=>n.type?.name==='AreaPicker').props.onChange(area);
  const picker=()=>h.find(h.render(),n=>n.type?.name==='RoutePicker').props;
  enter('5-6');assert.equal(picker().currentPhase,'gauge1');assert.equal(h.get('target'),'boss');
  enter('1-1');Object.assign(row,{api_gauge_type:1,api_gauge_num:2,api_required_defeat_count:2,api_defeat_count:0});
  enter('5-6');assert.equal(picker().currentPhase,'gimmick');assert.equal(h.get('target'),'R');
  picker().onChange('guide:5-6-07');h.render();assert.equal(h.get('mapRoute'),'guide:5-6-07');
  h.store.mapUnlocks={'5-6:R':true};
  h.find(h.render(),n=>n.props.className==='paa-wb-quiet'&&n.children.includes('一键清空')).props.onClick();
  assert.equal(picker().currentPhase,'gauge2');assert.equal(h.get('target'),'boss');
  picker().onChange('guide:5-6-06');h.render();assert.equal(h.get('target'),'R');
});
test('7-5 defaults to the unrecorded M unlock, isolates its search and keeps T selectable',async()=>{
  const h=harness(),queries=[],plans=require('../../src/domain/routes/route_plans');
  h.store.mapUnlocks={};h.store.info.maps={75:{api_gauge_num:3,api_gauge_type:1,api_required_defeat_count:3,api_defeat_count:0}};
  const enter=area=>h.find(h.render(),n=>n.type?.name==='AreaPicker').props.onChange(area);
  const picker=()=>h.find(h.render(),n=>n.type?.name==='RoutePicker').props;
  const choose=phase=>picker().onChange(picker().options.find(o=>o.phase===phase&&!o.fallback).key);
  h.service.recommendNormalFleet=args=>{
    queries.push([args.target,args.phase]);const options=plans.recommendedOptions(args.area,args.target,args.phase).filter(o=>!o.fallback);
    return {phase:args.phase,routeResults:options.map((o,i)=>({...o,status:'available',chance:{probability:1},recommendationIndex:i})),
      recommendations:options.map(o=>({routeKey:o.key,scheme:W.scheme([W.entry(h.store,1),W.entry(h.store,2)],1)}))};
  };
  enter('7-5');assert.equal(picker().currentPhase,'gimmick');assert.equal(h.get('target'),'M');
  choose('gauge3');h.render();assert.equal(h.get('target'),'boss');assert.equal(h.get('routePhaseAnchor'),'gauge3');
  h.set('slots',[{...W.entry(h.store,2),pin:true}]);choose('gimmick');h.render();
  assert.equal(h.get('target'),'M');assert.equal(h.get('combatDeferredPhase'),'gimmick');
  assert(h.get('slots').every(s=>!s));assert.deepEqual(queries,[]);
  await h.find(h.render(),n=>n.props.className==='paa-wb-complete').props.onClick();h.render();
  assert.deepEqual(queries,[['M','gimmick']]);
  choose('gauge3');h.render();assert.equal(h.get('target'),'boss');assert(h.get('slots').every(s=>!s));
  await h.find(h.render(),n=>n.props.className==='paa-wb-complete').props.onClick();h.render();
  assert.deepEqual(queries,[['M','gimmick'],['boss','gauge3']]);
  enter('1-1');h.store.mapUnlocks={'7-5:M':true};enter('7-5');
  assert.equal(picker().currentPhase,'gauge3');assert.equal(h.get('target'),'boss');
});
test('multi-stage completion only evaluates the chosen gauge until the player explicitly completes another',async()=>{
  const h=harness(),plans=require('../../src/domain/routes/route_plans'),queries=[];
  h.set('area','5-6');h.store.info.maps={56:{api_gauge_num:3}};
  h.set('slots',[{...W.entry(h.store,2),pin:true},null,null,null,null,null]);
  h.service.recommendNormalFleet=args=>{
    queries.push(args);const options=plans.recommendedOptions(args.area,'boss',args.phase);
    return {phase:args.phase,routeResults:options.map((o,i)=>({...o,status:'available',chance:{probability:1},recommendationIndex:i})),
      recommendations:options.map(o=>({routeKey:o.key,scheme:W.scheme([W.entry(h.store,1),W.entry(h.store,2)],1)}))};
  };
  const first=plans.recommendedOptions('5-6','boss','gauge1'),third=plans.recommendedOptions('5-6','boss','gauge3');
  const picker=()=>h.find(h.render(),n=>n.type?.name==='RoutePicker');
  await h.find(h.render(),n=>n.props.className==='paa-wb-complete').props.onClick();h.render();
  for(let i=0;i<80&&Object.keys(h.get('batchRouteChoices')||{}).length<third.length;i++){
    await new Promise(resolve=>setTimeout(resolve,10));h.render();
  }
  assert.deepEqual(queries.map(q=>q.phase),['gauge3']);
  assert(third.every(o=>h.get('routeCombatResults')[o.key]?.status!=='pending'));
  assert(first.every(o=>!h.get('routeCombatResults')[o.key]),'other stages are not marked as calculating');
  assert.equal(h.get('slots')[1].id,2);assert.equal(h.get('slots')[1].pin,true,'automatic placement may move a held ship');
  await h.control(h.render(),'参考路线').props.onChange({target:{value:first[0].key}});h.render();
  await new Promise(resolve=>setTimeout(resolve,40));h.render();
  assert.deepEqual(queries.map(q=>q.phase),['gauge3'],'selecting another gauge alone never starts recommendation');
  assert.equal(h.get('mapRoute'),first[0].key);assert.equal(h.get('combatDeferredPhase'),'gauge1');
  assert(h.get('slots').every(s=>s===null),'changing stages clears even manually fixed ships');
  assert(first.every(o=>!h.get('routeCombatResults')[o.key]),'selected gauge remains unassessed until completion');
  await h.control(h.render(),'参考路线').props.onChange({target:{value:first[1].key}});h.render();
  await new Promise(resolve=>setTimeout(resolve,40));h.render();
  assert.deepEqual(queries.map(q=>q.phase),['gauge3'],'another route in the unassessed gauge also waits for explicit completion');
  assert.equal(h.get('combatDeferredPhase'),'gauge1');
  await h.find(h.render(),n=>n.props.className==='paa-wb-complete').props.onClick();h.render();
  for(let i=0;i<80&&first.some(o=>!h.get('routeCombatResults')[o.key]||h.get('routeCombatResults')[o.key].status==='pending');i++){
    await new Promise(resolve=>setTimeout(resolve,10));h.render();
  }
  assert.deepEqual(queries.map(q=>q.phase),['gauge3','gauge1']);
  assert(first.every(o=>h.get('routeCombatResults')[o.key]?.status!=='pending'));
  assert(third.every(o=>!h.get('routeCombatResults')[o.key]),'clearing the old constraints invalidates their results');
  assert(queries.every(q=>q.routeKey===undefined));assert(queries[0].fixedShipIds.includes(2));assert.deepEqual(queries[1].fixedShipIds,[]);
  assert.equal(h.get('combatDeferredPhase'),'');assert(picker().props.options.some(o=>o.phase==='gauge2'));
});

test('changing stages does not run a new stage battle simulation until explicit completion',async()=>{
  const assessment=require('../../src/application/combat_assessment');
  const workbenchPath=require.resolve('../../src/ui/workbench/workbench'),cached=require.cache[workbenchPath];
  const original=assessment.assessCombat,phases=[];
  assessment.assessCombat=args=>{phases.push(args.option?.phase);return original(args);};delete require.cache[workbenchPath];
  try{
    const h=harness(),plans=require('../../src/domain/routes/route_plans');
    h.set('area','7-3');const first=plans.recommendedOptions('7-3','boss','gauge1')[0],second=plans.recommendedOptions('7-3','boss','gauge2')[0];
    const slots=[W.entry(h.store,2)],settings={kind:'normal',fleet:1,area:'7-3',target:'boss',phase:'gauge1',missionId:1,revision:0};
    h.set('slots',slots);h.set('mapRoute',first.key);h.set('report',W.inspect(h.service,h.store,slots,settings));
    h.render();phases.length=0;
    await h.control(h.render(),'参考路线').props.onChange({target:{value:second.key}});const tree=h.render();
    assert(!phases.includes('gauge2'),'stage selection never invokes combat assessment for the new stage');
    assert.equal(h.calls.fleet,0);
    const pending=h.find(tree,n=>n.props.className==='paa-balance-pending');
    assert(pending);assert.equal(pending.children[0].children[1].children[0],'一键补全后计算');
  }finally{
    assessment.assessCombat=original;delete require.cache[workbenchPath];if(cached)require.cache[workbenchPath]=cached;
  }
});

test('same-stage route changes keep a preselected fleet but a different stage clears it',async()=>{
  const h=harness(),plans=require('../../src/domain/routes/route_plans');
  h.set('area','5-6');h.store.info.maps={56:{api_gauge_num:3}};
  const third=plans.recommendedOptions('5-6','boss','gauge3'),first=plans.recommendedOptions('5-6','boss','gauge1');
  const ship={...W.entry(h.store,2),pin:true,preselected:true,preselectionComplete:false,keep:{0:true}};
  h.set('slots',[ship,null,null,null,null,null]);h.set('mapRoute',third[0].key);
  await h.control(h.render(),'参考路线').props.onChange({target:{value:third[1].key}});h.render();
  assert.equal(h.get('slots')[0],ship);assert.equal(h.calls.fleet,0);
  await h.control(h.render(),'参考路线').props.onChange({target:{value:first[0].key}});h.render();
  assert(h.get('slots').every(s=>s===null));assert.equal(h.get('phase'),'');
  assert.equal(h.get('mapRoute'),first[0].key);assert.equal(h.get('combatDeferredPhase'),'gauge1');
  assert.equal(h.calls.fleet,0);assert.equal(h.calls.equipment,0);
});

test('clearing route selection keeps its phase anchored for the current fleet',async()=>{
  const h=harness(),plans=require('../../src/domain/routes/route_plans');
  h.set('area','5-6');h.store.info.maps={56:{api_gauge_num:3}};
  const first=plans.recommendedOptions('5-6','boss','gauge1'),third=plans.recommendedOptions('5-6','boss','gauge3');
  await h.control(h.render(),'参考路线').props.onChange({target:{value:first[0].key}});h.render();
  const ship={...W.entry(h.store,2),pin:true,preselected:true,preselectionComplete:false,keep:{0:true}};
  h.set('slots',[ship,null,null,null,null,null]);h.render();
  await h.control(h.render(),'参考路线').props.onChange({target:{value:''}});h.render();
  assert.equal(h.get('routePhaseAnchor'),'gauge1');assert.equal(h.get('slots')[0],ship);
  await h.control(h.render(),'参考路线').props.onChange({target:{value:first[1].key}});h.render();
  assert.equal(h.get('slots')[0],ship,'another route in the anchored stage keeps the fleet');
  await h.control(h.render(),'参考路线').props.onChange({target:{value:''}});h.render();
  await h.control(h.render(),'参考路线').props.onChange({target:{value:third[0].key}});h.render();
  assert(h.get('slots').every(s=>s===null),'a genuinely different stage clears the fleet');
  assert.equal(h.get('routePhaseAnchor'),'gauge3');assert.equal(h.get('mapRoute'),third[0].key);
  assert.equal(h.calls.fleet,0);assert.equal(h.calls.equipment,0);
});

test('one-click completion without a selected route uses the anchored stage',async()=>{
  const h=harness(),plans=require('../../src/domain/routes/route_plans');
  h.set('area','5-6');h.store.info.maps={56:{api_gauge_num:3}};
  const first=plans.recommendedOptions('5-6','boss','gauge1');let query;
  await h.control(h.render(),'参考路线').props.onChange({target:{value:first[0].key}});h.render();
  const ship={...W.entry(h.store,2),pin:true,preselected:true,preselectionComplete:false};
  h.set('slots',[ship,null,null,null,null,null]);h.render();
  await h.control(h.render(),'参考路线').props.onChange({target:{value:''}});h.render();
  h.service.recommendNormalFleet=args=>{query=args;return {routeResults:[{...first[0],status:'available',chance:{probability:1},recommendationIndex:0}],
    recommendations:[{routeKey:first[0].key,scheme:W.scheme([W.entry(h.store,2)],1)}]};};
  await h.find(h.render(),n=>n.props.className==='paa-wb-complete').props.onClick();h.render();
  assert.equal(query.phase,'gauge1');assert.deepEqual(query.fixedShipIds,[2]);assert.equal(h.get('slots')[0].id,2);
});

test('every grouped main route requests the stage without pinning a concrete fleet',async()=>{
  const routes=require('../../src/domain/routes/route_plans');
  for(const [scope,entry] of Object.entries(require('../../data/normal_route_guides.json').maps)){
    const area=scope.split(':')[0],phase=entry.phase||undefined;
    const groups=routes.groupOptions(routes.recommendedOptions(area,entry.target,phase));
    for(const group of groups.filter(g=>g.length>1)){
      const h=harness();h.set('area',area);h.set('target',entry.target);
      const queries=[];
      h.service.recommendNormalFleet=query=>{queries.push(query);return {recommendations:[],routeResults:[]};};
      const menu=h.find(h.render(),n=>n.type?.name==='RoutePicker').props;
      await menu.onChange(group[0].key);
      assert.equal(queries.length,0,scope);
      await h.find(h.render(),n=>n.props.className==='paa-wb-complete').props.onClick();
      assert.equal(queries.length,1,scope);
      const [query]=queries;
      assert.equal(query.phase,phase,scope);assert.equal(query.target,entry.target,scope);
      assert.equal(query.preferredRouteKey,undefined,scope);assert.equal(query.routeKey,undefined,scope);
    }
  }
});

test('manual ship selection follows the active gauge on every main map and leaves special targets alone',async()=>{
  for(const [scope,entry] of Object.entries(require('../../data/normal_route_guides.json').maps)){
    const h=harness(),area=scope.split(':')[0];
    h.set('area',area);h.set('target',entry.target);h.set('routePhaseAnchor',entry.phase||'');
    const menu=()=>h.find(h.render(),n=>n.type?.name==='RoutePicker').props;
    const adaptive=menu().options.find(o=>o.fallback&&(o.phase||'')===(entry.phase||''));
    h.set('popup',{index:0});
    const list=h.find(h.render(),n=>n.props.className==='paa-wb-popup-list');
    await list.children.find(n=>n?.type==='button'&&n.props.key===1).props.onClick();
    if(entry.target==='boss'||scope==='1-6'){
      assert(adaptive,scope);assert.equal(menu().value,adaptive.key,scope);
      assert.equal(h.get('autoRouteKey'),adaptive.key,scope);
    }else assert.equal(menu().value,'',scope);
    assert.equal(h.calls.fleet+h.calls.equipment,0,scope);
  }
});

test('3-4 manual ship selection displays the hidden adaptive option without starting searches or overriding a preset',async()=>{
  const h=harness();h.set('area','3-4');
  const menu=()=>h.find(h.render(),n=>n.type?.name==='RoutePicker').props;
  const pick=async(index,id)=>{
    h.set('popup',{index});
    const list=h.find(h.render(),n=>n.props.className==='paa-wb-popup-list');
    await list.children.find(n=>n?.type==='button'&&n.props.key===id).props.onClick();
  };
  const adaptive=menu().options.find(o=>o.fallback);
  await pick(0,1);assert.equal(menu().value,adaptive.key);
  await pick(0,2);assert.equal(menu().value,adaptive.key);
  const card=h.find(h.render(),n=>n.props['data-ship-id']===2);
  await h.find(card,n=>n.props.className==='paa-wb-remove').props.onClick();
  assert.equal(menu().value,'');
  await menu().onChange('guide:3-4-05');await pick(0,1);
  assert.equal(menu().value,'guide:3-4-05');assert.equal(h.calls.fleet+h.calls.equipment,0);
});

test('3-4 free completion prefers more S wins per departure and retains a manual fast fleet',async()=>{
  const h=harness(),picker=require('../../src/ui/components/route_picker'),{fromRatio}=require('../../src/domain/combat/combat_balance');
  h.set('area','3-4');
  const options=['guide:3-4-four-carriers','guide:3-4-05'].map(key=>W.mapOverview('3-4').options.find(o=>o.key===key));
  const [carriers,fast]=options.map(o=>o.key);
  h.service.recommendNormalFleet=()=>({routeResults:options.map((o,i)=>({...o,status:'available',chance:{probability:1},recommendationIndex:i})),
    recommendations:options.map((o,i)=>({routeKey:o.key,scheme:W.scheme([W.entry(h.store,i+1)],1),
      questPlan:{code:null,rank:'S',objectiveKey:JSON.stringify(['3-4','',null,'S']),winRate:i===0?0.8:0.65,arrivalRate:0.9}}))});
  h.service.assessWorkbenchCombat=async({option})=>({status:'estimated',samples:1024,balance:fromRatio(option.key===fast?3.8:3.1)});
  const menu=()=>h.find(h.render(),n=>n.type?.name==='RoutePicker').props;
  const complete=()=>h.find(h.render(),n=>n.props.className==='paa-wb-complete').props.onClick();
  h.set('mapRoute',fast);h.set('autoRouteKey',fast);
  await complete();assert.equal(menu().value,carriers);assert.equal(h.get('slots')[0].id,1);
  assert.equal(picker.routeGroups(menu().options,'',carriers)[0].options[0].key,carriers);
  assert.equal(picker.routeNeighbor(menu().options,carriers,'',1),fast);
  await menu().onChange(fast);await complete();assert.equal(menu().value,fast,'keep a deliberate choice');
});

test('3-4 during battle uses the same final forecast for the default, the menu and the fast-plus draft',async()=>{
  const h=harness(),{fromRatio}=require('../../src/domain/combat/combat_balance');
  const picker=require('../../src/ui/components/route_picker');
  h.set('area','3-4');h.store.sortie={sortieStatus:[true,false,false,false]};
  const options=['guide:3-4-06','guide:3-4-05'].map(key=>W.mapOverview('3-4').options.find(o=>o.key===key));
  const calls=[];h.service.recommendNormalFleet=()=>({routeResults:options.map((o,i)=>({...o,status:'available',chance:{probability:1},recommendationIndex:i})),
    recommendations:options.map((o,i)=>({routeKey:o.key,scheme:W.scheme([W.entry(h.store,i+1)],1)}))});
  h.service.assessWorkbenchCombat=async({option,samples,adaptive})=>{
    calls.push([option.key,samples,adaptive]);const fast=option.key===options[1].key;
    return {status:'estimated',samples:fast&&adaptive?4096:samples,balance:fromRatio(!fast?2.99:adaptive?3.1383:2.9382)};
  };
  const menu=()=>h.find(h.render(),n=>n.type?.name==='RoutePicker').props;
  await h.find(h.render(),n=>n.props.className==='paa-wb-complete').props.onClick();
  assert.equal(h.get('mapRoute'),options[1].key);assert.equal(h.get('slots')[0].id,2);
  assert.equal(picker.routeNeighbor(menu().options,'','',1),options[1].key);
  for(const o of options){
    const before=menu().options.find(x=>x.key===o.key).combat;
    assert(before.samples>=1024);await menu().onChange(o.key);
    const after=menu().options.find(x=>x.key===o.key).combat;
    assert.deepEqual(after,before);assert.equal(h.find(h.render(),n=>n.props.className==='paa-balance-tier').props['data-tier'],before.balance.label);
  }
  assert.equal(calls.length,2);assert(calls.every(([,samples,adaptive])=>samples===1024&&adaptive));
});

test('completion without a preselected route chooses the first ranked option and its matching fleet',async()=>{
  const assessment=require('../../src/application/route_combat_assessments'),original=assessment.assessRouteChoices;
  const workbenchPath=require.resolve('../../src/ui/workbench/workbench'),cached=require.cache[workbenchPath];
  const {fromRatio}=require('../../src/domain/combat/combat_balance');
  try{
    const plans=require('../../src/domain/routes/route_plans'),options=plans.recommendedOptions('3-5').filter(o=>!o.fallback);
    const combat={[options[0].key]:{status:'estimated',balance:fromRatio(.5)},[options[1].key]:{status:'estimated',balance:fromRatio(4)}};
    let evaluations=0;assessment.assessRouteChoices=async(args,deps)=>{
      evaluations++;
      for(const option of args.options.filter(o=>o.row)){
        const slots=deps.merge(args.store,args.slots,option.row.scheme,{preservePositions:false});
        const report=deps.inspect(args.service,args.store,slots,args.settings);
        args.onPrepared(option,{slots,report,combat:combat[option.key]});
      }
      return combat;
    };
    delete require.cache[workbenchPath];const h=harness();
    const held={...W.entry(h.store,2),pin:true};h.set('slots',[held,null,null,null,null,null]);
    h.service.recommendNormalFleet=()=>({routeResults:options.slice(0,2).map((option,i)=>({...option,status:'available',chance:{probability:1},recommendationIndex:i}))
      .concat({...options[2],status:'notFound',chance:null,recommendationIndex:null}),
      recommendations:options.slice(0,2).map((option,i)=>({routeKey:option.key,scheme:W.scheme([held,W.entry(h.store,i===0?1:3)],1)}))});
    await h.find(h.render(),n=>n.props.className==='paa-wb-complete').props.onClick();
    assert.equal(h.get('mapRoute'),options[1].key);assert.equal(evaluations,1);
    assert.deepEqual(h.get('slots').filter(Boolean).map(s=>s.id),[2,3]);assert(h.get('slots').find(s=>s?.id===2).pin);
    const picker=h.find(h.render(),n=>n.type?.name==='RoutePicker');
    assert.equal(require('../../src/ui/components/route_picker').routeNeighbor(picker.props.options,'','',1),h.get('mapRoute'));
    assert.deepEqual(h.get('report').scheme,W.scheme(h.get('slots'),1));
    // A player-selected route continues to be an explicit request.
    h.set('mapRoute',options[0].key);
    await h.find(h.render(),n=>n.props.className==='paa-wb-complete').props.onClick();
    assert.equal(h.get('mapRoute'),options[0].key);
    // A previous selection with no matching plan must not swallow the result.
    h.set('mapRoute',options[2].key);
    await h.find(h.render(),n=>n.props.className==='paa-wb-complete').props.onClick();
    assert.equal(h.get('mapRoute'),options[1].key);
    assert.deepEqual(h.get('slots').filter(Boolean).map(s=>s.id),[2,3]);
    assert.match(h.get('notice'),/已切换路线/);
  }finally{assessment.assessRouteChoices=original;delete require.cache[workbenchPath];if(cached)require.cache[workbenchPath]=cached;}
});

test('default route selection waits for assessments and discards a changed game snapshot',async()=>{
  const assessment=require('../../src/application/route_combat_assessments'),original=assessment.assessRouteChoices;
  const workbenchPath=require.resolve('../../src/ui/workbench/workbench'),cached=require.cache[workbenchPath];
  try{
    let finish;assessment.assessRouteChoices=()=>new Promise(resolve=>{finish=resolve;});
    delete require.cache[workbenchPath];const h=harness(),option=require('../../src/domain/routes/route_plans').recommendedOptions('3-5')[0];
    const held={...W.entry(h.store,2),pin:true};h.set('slots',[held,null,null,null,null,null]);
    h.service.recommendNormalFleet=()=>({routeResults:[{...option,status:'available',chance:{probability:1},recommendationIndex:0}],
      recommendations:[{routeKey:option.key,scheme:W.scheme([held,W.entry(h.store,1)],1)}]});
    const pending=h.find(h.render(),n=>n.props.className==='paa-wb-complete').props.onClick();
    for(let i=0;!finish&&i<30;i++)await new Promise(resolve=>setTimeout(resolve,5));
    assert(finish);assert.equal(h.get('working'),true);assert.equal(h.get('mapRoute'),'');
    assert.deepEqual(h.get('slots').filter(Boolean).map(s=>s.id),[2],'do not display a provisional fleet');
    h.store.info={...h.store.info,repairs:[{api_ship_id:2}]};finish({});await pending;
    assert.equal(h.get('mapRoute'),'');assert.deepEqual(h.get('slots').filter(Boolean).map(s=>s.id),[2]);
    assert.match(h.get('error'),/资料已变化/);
  }finally{assessment.assessRouteChoices=original;delete require.cache[workbenchPath];if(cached)require.cache[workbenchPath]=cached;}
});

test('ranked default selection stays within the phase being completed',async()=>{
  const assessment=require('../../src/application/route_combat_assessments'),original=assessment.assessRouteChoices;
  const workbenchPath=require.resolve('../../src/ui/workbench/workbench'),cached=require.cache[workbenchPath];
  try{
    const plans=require('../../src/domain/routes/route_plans'),{fromRatio}=require('../../src/domain/combat/combat_balance');
    const current=plans.recommendedOptions('7-3','boss','gauge2').filter(o=>!o.fallback).slice(0,2),
      other=plans.recommendedOptions('7-3','boss','gauge1').find(o=>!o.fallback);
    const combat=Object.fromEntries([current[0],current[1],other].map((option,i)=>[option.key,{status:'estimated',balance:fromRatio([.5,4,20][i])}]));
    assessment.assessRouteChoices=async()=>combat;delete require.cache[workbenchPath];const h=harness();
    h.set('area','7-3');h.store.info.maps={73:{api_gauge_num:2}};
    h.service.recommendNormalFleet=()=>({routeResults:[...current,other].map((option,i)=>({...option,status:'available',chance:{probability:1},recommendationIndex:i})),
      recommendations:[...current,other].map((option,i)=>({routeKey:option.key,scheme:W.scheme([W.entry(h.store,i+2)],1)}))});
    await h.find(h.render(),n=>n.props.className==='paa-wb-complete').props.onClick();
    assert.equal(h.get('mapRoute'),current[1].key);assert.equal(h.get('slots')[0].id,3);
  }finally{assessment.assessRouteChoices=original;delete require.cache[workbenchPath];if(cached)require.cache[workbenchPath]=cached;}
});

test('a delayed battle assessment cannot refill state after a phase change',async()=>{
  const modulePath=require.resolve('../../src/application/route_combat_assessments');
  const workbenchPath=require.resolve('../../src/ui/workbench/workbench'),cached=require.cache[workbenchPath];
  const module=require(modulePath),original=module.assessRouteChoices;
  try{
    for(const shouldFail of [false,true]){
      let finish;module.assessRouteChoices=()=>new Promise((resolve,reject)=>{finish=()=>shouldFail?reject(Error('late')):resolve({stale:{status:'estimated'}});});
      delete require.cache[workbenchPath];const h=harness(),plans=require('../../src/domain/routes/route_plans');
      h.set('area','5-6');h.store.info.maps={56:{api_gauge_num:3}};
      const first=plans.recommendedOptions('5-6','boss','gauge1')[0],third=plans.recommendedOptions('5-6','boss','gauge3')[0];
      h.set('mapRoute',third.key);
      h.service.recommendNormalFleet=()=>({routeResults:[{...third,status:'available',chance:{probability:1},recommendationIndex:0}],
        recommendations:[{routeKey:third.key,scheme:W.scheme([W.entry(h.store,2)],1)}]});
      await h.find(h.render(),n=>n.props.className==='paa-wb-complete').props.onClick();h.render();
      for(let i=0;!finish&&i<30;i++)await new Promise(resolve=>setTimeout(resolve,5));
      assert(finish,'the original assessment must already be in flight');
      await h.control(h.render(),'参考路线').props.onChange({target:{value:first.key}});h.render();
      finish();await new Promise(resolve=>setTimeout(resolve,20));h.render();
      assert.equal(h.get('mapRoute'),first.key);assert(h.get('slots').every(s=>s===null));
      assert.deepEqual(h.get('routeCombatResults'),{});assert.deepEqual(h.get('batchRouteChoices'),{});assert.equal(h.get('error'),'');
    }
  }finally{module.assessRouteChoices=original;delete require.cache[workbenchPath];if(cached)require.cache[workbenchPath]=cached;}
});

test('changing stages clears saved fleets and battle results without operating the game',async()=>{
  const assessment=require('../../src/application/combat_assessment');
  const workbenchPath=require.resolve('../../src/ui/workbench/workbench'),cached=require.cache[workbenchPath];
  const original=assessment.assessCombat,phases=[],oldArrival=W.routeArrival,oldIssue=W.draftRouteIssue;
  W.routeArrival=()=>({value:'固定到达',label:'最终抵达 Boss',tone:'good',warnings:[],noteLines:[]});W.draftRouteIssue=()=>null;
  assessment.assessCombat=args=>{phases.push(args.option?.phase);return original(args);};delete require.cache[workbenchPath];
  try{
    const h=harness(),plans=require('../../src/domain/routes/route_plans');
    h.set('area','7-3');const first=plans.recommendedOptions('7-3','boss','gauge1')[0],second=plans.recommendedOptions('7-3','boss','gauge2')[0];
    const slots=[{...W.entry(h.store,2),pin:true,keep:{0:true}},null,null,null,null,null],settings={kind:'normal',fleet:1,area:'7-3',target:'boss',phase:'gauge2',missionId:1,revision:0};
    h.set('slots',slots);h.set('mapRoute',second.key);h.set('report',W.inspect(h.service,h.store,slots,settings));
    const cachedCombat={status:'estimated',balance:{label:'明显优势',rank:3,ratio:2,blueShare:2/3}};
    const draft={slots,excluded:[],prepared:true,usable:true,revision:0,fleet:1,combat:cachedCombat,choices:[]};
    const snapshots=h.refs.find(ref=>ref.current instanceof WeakMap)?.current;assert(snapshots);
    snapshots.set(draft,{info:h.store.info,master:h.store.const});h.set('routeDrafts',{[first.key]:draft});
    h.set('excluded',[3]);h.set('choices',[{key:second.key,status:'available'}]);h.set('routeCombatResults',{[second.key]:cachedCombat});
    h.set('batchRouteChoices',{[second.key]:{key:second.key,status:'available'}});h.set('pathIndex',1);h.set('routeRulesOpen',true);
    const before=JSON.stringify(h.store);h.render();phases.length=0;
    await h.control(h.render(),'参考路线').props.onChange({target:{value:first.key}});h.render();
    assert(!phases.includes('gauge1'),'the prior stage is not re-simulated on selection');
    assert.equal(h.calls.fleet,0);assert.equal(h.calls.equipment,0);assert.equal(JSON.stringify(h.store),before);
    assert.equal(h.get('area'),'7-3');assert.equal(h.get('mapRoute'),first.key);assert.equal(h.get('combatDeferredPhase'),'gauge1');
    assert(h.get('slots').every(s=>s===null));assert.deepEqual(h.get('excluded'),[]);assert.deepEqual(h.get('routeDrafts'),{});
    assert.deepEqual(h.get('routeCombatResults'),{});assert.deepEqual(h.get('batchRouteChoices'),{});assert.deepEqual(h.get('choices'),[]);
    assert.equal(h.get('report').valid,false);assert.equal(h.get('pathIndex'),0);assert.equal(h.get('routeRulesOpen'),false);
    await h.control(h.render(),'参考路线').props.onChange({target:{value:second.key}});h.render();
    assert(h.get('slots').every(s=>s===null),'returning to a former stage does not restore its old fleet');
  }finally{
    W.routeArrival=oldArrival;W.draftRouteIssue=oldIssue;
    assessment.assessCombat=original;delete require.cache[workbenchPath];if(cached)require.cache[workbenchPath]=cached;
  }
});

test('hot reload includes the deferred phase gate and route phase anchor',()=>{
  const fs=require('node:fs'),path=require('node:path');
  const source=fs.readFileSync(path.join(__dirname,'../../tools/dev/hot-reload.js'),'utf8');
  const fields=source.match(/const draftFields=\[([^\]]+)\]/)?.[1]||'';
  assert.match(fields,/'combatDeferredPhase'/);
  assert.match(fields,/'routePhaseAnchor'/);
  assert.match(fields,/'shipLock'/);
});

test('4-5 B132 accepts the adaptive result across battle XP and mapinfo refreshes, but keeps the full cache check',async()=>{
  const h=harness(),quest=require('../../data/quests/requirements.json').quests.find(q=>q.code==='B132');
  h.set('area','4-5');h.set('selectedQuests',[quest.code]);
  h.store.questState={known:true,complete:true,tasks:[{api_no:quest.ids[0],api_title:quest.title,api_state:2}]};
  h.store.airbaseSync={complete:true,relocationsComplete:true};
  const option=W.mapOverview('4-5').options.find(o=>o.fallback),queries=[];
  const refresh=()=>{
    const {info,airbaseSync}=h.store;
    h.store.info={...info,basic:{...info.basic,api_experience:(info.basic.api_experience||0)+50}};
    h.store.airbaseSync={...airbaseSync,complete:!airbaseSync.complete};
  };
  const scheme=W.scheme([1,2,3,4,5,6].map(id=>W.entry(h.store,id)),1);
  let forecasts=0;
  h.service.recommendNormalFleet=async query=>{
    queries.push(query);if(queries.length===1)refresh();
    return {routeResults:[{...option,status:'available',chance:{probability:1},recommendationIndex:0}],
      recommendations:[{routeKey:option.key,scheme}]};
  };
  h.service.assessWorkbenchCombat=async()=>{
    if(++forecasts===1)refresh();
    return {status:'estimated',samples:1024};
  };
  const complete=()=>h.find(h.render(),n=>n.props.className==='paa-wb-complete').props.onClick();
  await complete();h.render();
  assert.deepEqual(queries[0].questCodes,['B132']);assert.equal(h.get('error'),'');
  assert.equal(h.get('mapRoute'),option.key);assert.equal(h.get('slots').filter(Boolean).length,6);
  assert.equal(h.get('routeCombatResults')[option.key].status,'estimated');
  await complete();assert.equal(queries.length,2,'a refreshed account requires a new full search');
  await complete();assert.equal(queries.length,2,'stable inputs reuse that search');
});

test('a changed snapshot during foreground completion cannot apply a stale recommendation',async()=>{
  const h=harness();let finish;h.set('area','1-1');
  h.set('slots',[{...W.entry(h.store,2),pin:true},null,null,null,null,null]);
  h.service.recommendNormalFleet=()=>new Promise(resolve=>{finish=resolve;});
  const before=JSON.stringify(h.get('slots'));
  const pending=h.find(h.render(),n=>n.props.className==='paa-wb-complete').props.onClick();
  for(let i=0;i<40&&!finish;i++)await new Promise(resolve=>setTimeout(resolve,5));
  assert(finish);h.store.info={...h.store.info,repairs:[{api_ship_id:2}]};
  finish({recommendations:[{routeKey:'guide:1-1-01',scheme:W.scheme([W.entry(h.store,3)],1)}]});
  await pending;h.render();assert.equal(h.get('error'),'舰队资料已变化，请重新补全');
  assert.equal(JSON.stringify(h.get('slots')),before);assert.deepEqual(h.get('routeCombatResults'),{});
});

test('expedition completion accepts a freshly wrapped synchronized store with unchanged account data',async()=>{
  const h=harness('expedition',undefined,store=>({...store,info:{...store.info,maps:{synced:true},presets:{synced:true}}}));
  h.service.recommendExpeditionFleet=()=>({recommendations:[{scheme:W.scheme([W.entry(h.store,2)],2)}]});
  await h.find(h.render(),n=>n.props.className==='paa-wb-complete').props.onClick();
  assert.equal(h.get('error'),'');assert.equal(h.get('slots')[0].id,2);
});

test('expedition completion rejects in-place ship or equipment changes during calculation',async()=>{
  for(const change of [store=>store.info.ships[2].api_cond--,store=>store.info.equips[101].api_level++]){
    const h=harness('expedition',undefined,store=>({...store,info:{...store.info}}));let finish;
    h.store.info.equips[101]={api_id:101,api_slotitem_id:75,api_level:0};
    h.set('slots',[{...W.entry(h.store,2),pin:true},null,null,null,null,null]);
    h.service.recommendExpeditionFleet=()=>new Promise(resolve=>{finish=resolve;});
    const before=JSON.stringify(h.get('slots'));
    const pending=h.find(h.render(),n=>n.props.className==='paa-wb-complete').props.onClick();
    for(let i=0;i<40&&!finish;i++)await new Promise(resolve=>setTimeout(resolve,5));
    assert(finish);change(h.store);
    finish({recommendations:[{scheme:W.scheme([W.entry(h.store,3)],2)}]});await pending;
    assert.equal(h.get('error'),'舰队资料已变化，请重新补全');assert.equal(JSON.stringify(h.get('slots')),before);
  }
});

test('resuming a hidden page keeps unaffected battle results but retires changed combat inputs',async()=>{
  const h=harness(),plans=require('../../src/domain/routes/route_plans');
  h.set('area','1-1');h.set('slots',[{...W.entry(h.store,2),pin:true},null,null,null,null,null]);
  h.service.recommendNormalFleet=args=>{const options=plans.recommendedOptions(args.area,'boss',args.phase);return {
    routeResults:options.map((o,i)=>({...o,status:'available',chance:{probability:1},recommendationIndex:i})),
    recommendations:options.map(o=>({routeKey:o.key,scheme:W.scheme([W.entry(h.store,2)],1)}))};};
  await h.find(h.render(),n=>n.props.className==='paa-wb-complete').props.onClick();h.render();
  for(let i=0;i<80&&!Object.keys(h.get('batchRouteChoices')||{}).length;i++){await new Promise(resolve=>setTimeout(resolve,10));h.render();}
  assert(Object.keys(h.get('routeCombatResults')).length);
  const scores=h.get('routeCombatResults'),choices=h.get('batchRouteChoices');
  const resume=()=>{
    h.render({hidden:false});
    const effect=h.effects.filter(e=>String(e.fn).includes('expireRouteResults(getStore())')).at(-1);
    assert(effect);effect.fn();h.render();
  };
  h.render({hidden:true});
  h.store.info={...h.store.info,ships:{...h.store.info.ships}};
  h.store.info.ships[8].api_lv++;h.store.info.fleets[2].api_mission=[1,1,123];
  Object.assign(h.store.info.ships[2],{api_bull:0,api_exp:[100,200]});
  resume();
  for(const [key,choice] of Object.entries(choices))if(choice.row){
    assert.equal(h.get('batchRouteChoices')[key],choice);
    assert.equal(h.get('routeCombatResults')[key],scores[key]);
  }
  h.render({hidden:true});h.store.info.ships[2].api_cond=46;resume();
  assert.deepEqual(h.get('routeCombatResults'),{});assert.deepEqual(h.get('batchRouteChoices'),{});
});

test('automatic 1-5 completion selects the first reachable recommended route',async()=>{
  const h=harness();h.set('area','1-5');
  const result=require('../../src/recommendation').recommendNormalFleet(h.store,{area:'1-5'});
  assert.equal(result.routeResults[0].key,'guide:1-5-01');
  assert.equal(result.routeResults[0].status,'notFound');
  const reachable=result.routeResults.find(route=>route.chance&&result.recommendations.some(row=>row.routeKey===route.key));
  assert(reachable,'the search fixture must include a later reachable route');
  h.service.recommendNormalFleet=()=>result;
  await h.find(h.render(),n=>n.props.className==='paa-wb-complete').props.onClick();
  assert.equal(h.get('mapRoute'),reachable.key);
  assert.deepEqual(h.get('slots').filter(Boolean).map(row=>row.id),
    result.recommendations.find(row=>row.routeKey===reachable.key).scheme.ships.map(row=>row.id));
  assert.equal(h.get('error'),'');
  assert(!h.find(h.render(),node=>node.props.className==='paa-wb-no-plan-dialog'));
});

test('automatic completion leaves the route unset when no route has a reachable recommendation',async()=>{
  const h=harness();h.set('area','1-5');
  const options=require('../../src/domain/routes/route_plans').recommendedOptions('1-5');
  h.service.recommendNormalFleet=()=>({routeResults:options.map(option=>({...option,status:'notFound',chance:null})),recommendations:[]});
  await h.find(h.render(),n=>n.props.className==='paa-wb-complete').props.onClick();
  assert.equal(h.get('mapRoute'),'');
  assert.match(h.get('error'),/没有可到达的路线方案/);
  assert(h.get('slots').every(slot=>!slot));
  const dialog=h.find(h.render(),node=>node.props.className==='paa-wb-no-plan-dialog');
  assert(dialog);assert.equal(dialog.props['aria-labelledby'],'paa-wb-no-plan-title');
  assert(h.find(dialog,node=>node.children.includes('本轮未找到符合路线和当前条件的编成。')));
  let focused=0,restored=0;
  const mock={open:false,ownerDocument:{activeElement:{isConnected:true,focus(){restored++;}}},
    showModal(){this.open=true;},close(){this.open=false;},querySelector(){return {focus(){focused++;}};}};
  // Locate the dialog ref through the rendered element so this also covers the effect's native modal lifecycle.
  dialog.props.ref.current=mock;
  const effect=h.effects.filter(item=>String(item.fn).includes('noPlanDialog.current')).at(-1),cleanup=effect.fn();
  assert(mock.open);assert.equal(focused,1);cleanup();assert(!mock.open);assert.equal(restored,1);
  h.find(dialog,node=>node.type==='button'&&node.children.includes('知道了')).props.onClick();
  assert(!h.find(h.render(),node=>node.props.className==='paa-wb-no-plan-dialog'));
});

test('adaptive routes cannot be selected manually, even after a successful preset search',async()=>{
  const h=harness(),plans=require('../../src/domain/routes/route_plans');h.set('area','1-2');
  const options=plans.recommendedOptions('1-2'),fallback=options.find(option=>option.fallback),guide=options.find(option=>!option.fallback),queries=[];
  const row={routeKey:guide.key,scheme:W.scheme([W.entry(h.store,2)],1)};
  h.service.recommendNormalFleet=args=>{queries.push(args);return {routeResults:[{...guide,status:'available',chance:{probability:1},recommendationIndex:0}],recommendations:[row]};};
  await h.find(h.render(),node=>node.props.className==='paa-wb-complete').props.onClick();
  const before=JSON.stringify(h.get('slots'));
  await h.find(h.render(),node=>node.type?.name==='RoutePicker').props.onChange(fallback.key);
  assert.equal(queries.length,1);assert.equal(h.get('mapRoute'),guide.key);
  assert.equal(JSON.stringify(h.get('slots')),before);assert(!h.find(h.render(),node=>node.props.className==='paa-wb-no-plan-dialog'));
});

test('completion automatically displays the adaptive result after all presets fail, including a preselected preset',async()=>{
  const h=harness(),plans=require('../../src/domain/routes/route_plans');h.set('area','1-2');
  const options=plans.recommendedOptions('1-2'),fallback=options.find(option=>option.fallback),guide=options.find(option=>!option.fallback),queries=[];
  const pinned={...W.entry(h.store,2),pin:true,preselected:true,preselectionComplete:false};
  h.set('slots',[pinned,null,null,null,null,null]);h.set('mapRoute',guide.key);
  h.service.recommendNormalFleet=args=>{
    queries.push(args);
    if(queries.length>1)return {routeResults:[{...guide,status:'available',chance:{probability:1},recommendationIndex:0}],
      recommendations:[{routeKey:guide.key,scheme:W.scheme([pinned],1)}]};
    return {routeResults:[{...guide,status:'notFound',chance:null,recommendationIndex:null},
      {...fallback,status:'available',chance:{probability:.7},recommendationIndex:0}],
      recommendations:[{routeKey:fallback.key,scheme:W.scheme([pinned],1)}]};
  };
  await h.find(h.render(),n=>n.props.className==='paa-wb-complete').props.onClick();
  h.render();assert.equal(queries.length,1);assert.equal(queries[0].routeKey,undefined);
  assert.deepEqual(queries[0].fixedShipIds,[2]);assert.equal(h.get('mapRoute'),fallback.key);
  assert(h.get('slots').some(slot=>slot?.id===2));
  assert(h.get('choices').some(choice=>choice.key===fallback.key&&choice.status==='available'));
  assert.equal(h.get('error'),'');
  await h.find(h.render(),n=>n.props.className==='paa-wb-complete').props.onClick();
  assert.equal(queries.length,1);assert.equal(h.get('mapRoute'),fallback.key);
  h.store.info.ships[2].api_cond++;
  await h.find(h.render(),n=>n.props.className==='paa-wb-complete').props.onClick();
  assert.equal(queries.length,2);assert.equal(queries[1].routeKey,undefined);
  assert.equal(h.get('mapRoute'),guide.key,'a fresh snapshot can replace the temporary adaptive result');
  assert.equal(h.get('error'),'');
});

test('adaptive route completion finishes after its priority assessment without waiting on its own release',async()=>{
  const assessment=require('../../src/application/route_combat_assessments'),original=assessment.assessRouteChoices;
  const workbenchPath=require.resolve('../../src/ui/workbench/workbench'),cached=require.cache[workbenchPath];
  try{
    let gatePassed=false;const assessed=[];
    assessment.assessRouteChoices=(args,deps)=>{
      gatePassed=typeof args.waitAfterPriority==='function';
      // A timeout only releases the regression fixture if the old deadlock
      // returns; production must not wait on this gate for an adaptive route.
      const wait=args.waitAfterPriority;
      return assessment.createRouteCombatAssessor({...deps,assess:async({option})=>{
        assessed.push(option.key);return {status:'estimated'};},yieldControl:async()=>{}})({
          ...args,waitAfterPriority:wait?()=>Promise.race([wait(),new Promise(resolve=>setTimeout(resolve,50))]):undefined});
    };
    delete require.cache[workbenchPath];const h=harness(),plans=require('../../src/domain/routes/route_plans');
    h.set('area','1-3');const routes=plans.recommendedOptions('1-3');
    const fallback=routes.find(option=>option.fallback),guide=routes.find(option=>!option.fallback);
    h.set('mapRoute',fallback.key);
    const chosen=W.entry(h.store,2);
    h.service.recommendNormalFleet=()=>({routeResults:[{...guide,status:'notFound',chance:null},
      {...fallback,status:'available',chance:{probability:.25},recommendationIndex:0}],
      recommendations:[{routeKey:fallback.key,scheme:W.scheme([chosen],1)}]});
    await h.find(h.render(),node=>node.props.className==='paa-wb-complete').props.onClick();h.render();
    assert.equal(gatePassed,false,'adaptive selection waits for the whole batch, so it cannot gate that batch');
    assert(assessed.includes(fallback.key));assert.equal(h.get('working'),false);
    assert.equal(h.get('mapRoute'),fallback.key);assert.equal(h.get('slots')[0].id,2);assert.equal(h.get('error'),'');
  }finally{assessment.assessRouteChoices=original;delete require.cache[workbenchPath];if(cached)require.cache[workbenchPath]=cached;}
});

test('the completion button stops a pending search without applying its late result',async()=>{
  for(const kind of ['normal','expedition']){
    const h=harness(kind),original=W.entry(h.store,2),late=W.entry(h.store,3);
    h.set('slots',[original,null,null,null,null,null]);
    let resolveSearch,isCurrent,cancellations=0;
    const search=(_args,_progress,current)=>{isCurrent=current;return new Promise(resolve=>{resolveSearch=resolve;});};
    if(kind==='normal')h.service.recommendNormalFleet=search;else h.service.recommendExpeditionFleet=search;
    h.service.cancelStaleWorkbenchRecommendation=async()=>{cancellations++;assert.equal(isCurrent(),false);};
    const button=()=>h.find(h.render(),node=>node.props.className==='paa-wb-complete');
    const pending=button().props.onClick();
    for(let i=0;i<50&&!resolveSearch;i++)await new Promise(resolve=>setTimeout(resolve,5));
    assert(resolveSearch,'the test must stop a running search');
    assert.equal(button().props.disabled,false);assert(button().children.includes('停止计算'));
    await button().props.onClick();assert.equal(cancellations,1);assert.equal(h.get('working'),false);
    assert.deepEqual(h.get('slots').filter(Boolean).map(ship=>ship.id),[2]);
    resolveSearch({recommendations:[{scheme:W.scheme([late],kind==='expedition'?2:1)}]});
    await pending;assert.deepEqual(h.get('slots').filter(Boolean).map(ship=>ship.id),[2]);
    assert.equal(h.get('error'),'');assert(button().children.includes('一键补全'));
  }
});

test('stopping before the search starts prevents the worker request',async()=>{
  const h=harness();let calls=0;h.service.recommendNormalFleet=()=>{calls++;return {recommendations:[]};};
  const button=()=>h.find(h.render(),node=>node.props.className==='paa-wb-complete');
  const pending=button().props.onClick();await button().props.onClick();await pending;
  assert.equal(calls,0);assert.equal(h.get('working'),false);assert.equal(h.get('error'),'');
});

test('stopping during route assessment preserves the draft and discards a late forecast',async()=>{
  const module=require('../../src/application/route_combat_assessments'),original=module.assessRouteChoices;
  const workbenchPath=require.resolve('../../src/ui/workbench/workbench'),cached=require.cache[workbenchPath];
  try{
    let finish,wasCancelled;module.assessRouteChoices=(args,deps)=>{
      wasCancelled=args.isCancelled;
      return module.createRouteCombatAssessor({...deps,assess:()=>new Promise(resolve=>{finish=resolve;}),yieldControl:async()=>{}})(args);
    };
    delete require.cache[workbenchPath];const h=harness(),plans=require('../../src/domain/routes/route_plans');
    h.set('area','1-3');const fallback=plans.recommendedOptions('1-3').find(option=>option.fallback);
    h.set('mapRoute',fallback.key);h.set('slots',[W.entry(h.store,2),null,null,null,null,null]);
    h.service.recommendNormalFleet=()=>({routeResults:[{...fallback,status:'available',chance:{probability:.25},recommendationIndex:0}],
      recommendations:[{routeKey:fallback.key,scheme:W.scheme([W.entry(h.store,3)],1)}]});
    const button=()=>h.find(h.render(),node=>node.props.className==='paa-wb-complete');
    const pending=button().props.onClick();
    for(let i=0;i<50&&!finish;i++)await new Promise(resolve=>setTimeout(resolve,5));
    assert(finish);assert.equal(h.get('working'),true);
    await button().props.onClick();assert.equal(wasCancelled(),true);finish({status:'estimated'});
    await pending;assert.equal(h.get('working'),false);assert.deepEqual(h.get('slots').filter(Boolean).map(ship=>ship.id),[2]);
    assert.deepEqual(h.get('routeCombatResults'),{});assert.equal(h.get('error'),'');
  }finally{module.assessRouteChoices=original;delete require.cache[workbenchPath];if(cached)require.cache[workbenchPath]=cached;}
});

test('automatic switching without a cached plan searches only the chosen preset',async()=>{
  const h=harness(),plans=require('../../src/domain/routes/route_plans');h.set('area','1-2');
  const guides=plans.recommendedOptions('1-2').filter(option=>!option.fallback),queries=[];
  h.service.recommendNormalFleet=args=>{
    queries.push(args);
    if(args.routeKey)return {routeResults:[{...guides[1],status:'notFound',chance:null}],recommendations:[]};
    return {routeResults:[{...guides[0],status:'available',chance:{probability:1},recommendationIndex:0}],
      recommendations:[{routeKey:guides[0].key,scheme:W.scheme([W.entry(h.store,2)],1)}]};
  };
  await h.find(h.render(),n=>n.props.className==='paa-wb-complete').props.onClick();
  const before=JSON.stringify(h.get('slots'));
  await h.find(h.render(),n=>n.type?.name==='RoutePicker').props.onChange(guides[1].key);
  assert.equal(queries.length,2);assert.equal(queries[1].routeKey,guides[1].key);
  assert.equal(JSON.stringify(h.get('slots')),before,'failed automatic switch preserves the draft');
  assert(!String(h.get('mapRoute')).startsWith('fallback:'));
});

test('a route missing from a completed recommendation is marked unknown instead of pending',async()=>{
  const h=harness(),plans=require('../../src/domain/routes/route_plans');h.set('area','1-4');
  h.set('slots',[{...W.entry(h.store,2),pin:true},null,null,null,null,null]);
  const options=plans.recommendedOptions('1-4');
  h.service.recommendNormalFleet=()=>({routeResults:[{...options[0],status:'available',chance:{probability:1},recommendationIndex:0}],
    recommendations:[{routeKey:options[0].key,scheme:W.scheme([W.entry(h.store,2)],1)}]});
  await h.find(h.render(),n=>n.props.className==='paa-wb-complete').props.onClick();h.render();
  for(let i=0;i<80&&h.get('routeCombatResults')?.[options[1].key]?.status!=='unknown';i++){
    await new Promise(resolve=>setTimeout(resolve,10));h.render();
  }
  assert.equal(h.get('routeCombatResults')[options[1].key].status,'unknown');
});
test('manual completion and cached forecasts stay within the selected fishing or ordinary routes',async()=>{
  const h=harness(),plans=require('../../src/domain/routes/route_plans');
  const guides=plans.recommendedOptions('3-3'),fish=guides.find(option=>option.saury),ordinary=guides.find(option=>!option.saury&&!option.fallback);
  h.set('area','3-3');h.set('target','boss');h.set('mapRoute',ordinary.key);
  const requests=[],forecasts=[];
  h.service.recommendNormalFleet=({routeKey})=>{
    requests.push(routeKey);
    const option=routeKey===fish.key?fish:ordinary;
    return {routeResults:[{...option,status:'available',chance:{probability:1},recommendationIndex:0}],
      recommendations:[{routeKey:option.key,scheme:W.scheme([W.entry(h.store,option.saury?2:1)],1)}]};
  };
  h.service.assessWorkbenchCombat=async({option})=>{forecasts.push(option.key);return {status:'estimated'};};
  const complete=async key=>{
    h.set('mapRoute',key);
    await h.find(h.render({sauryUiEnabled:true}),node=>node.props.className==='paa-wb-complete').props.onClick();
    for(let i=0;i<100&&!h.get('batchRouteChoices')[key];i++)await new Promise(resolve=>setTimeout(resolve,10));
    assert.equal(h.get('error'),'');assert.equal(h.get('mapRoute'),key);
    assert(h.get('batchRouteChoices')[key]);
  };
  await complete(ordinary.key);
  assert.equal(h.get('routeCombatResults')[fish.key],undefined);
  await complete(fish.key);
  assert.equal(h.get('routeCombatResults')[ordinary.key],undefined);
  await complete(ordinary.key);
  await complete(fish.key);
  assert.deepEqual(requests,[undefined,fish.key]);
  assert.deepEqual(forecasts,[ordinary.key,fish.key,ordinary.key,fish.key]);
});
test('selecting fishing retires the ordinary forecasts still queued behind the selected route',async()=>{
  const h=harness(),plans=require('../../src/domain/routes/route_plans'),options=plans.recommendedOptions('3-3');
  const regular=options.filter(option=>!option.saury&&!option.fallback),fish=options.find(option=>option.saury);
  h.set('area','3-3');h.set('target','boss');h.set('mapRoute',regular[0].key);
  const requests=[],forecasts=[];
  h.service.recommendNormalFleet=({routeKey})=>{
    requests.push(routeKey);
    const batch=routeKey===fish.key?[fish]:regular;
    return {routeResults:batch.map((o,i)=>({...o,status:'available',chance:{probability:1},recommendationIndex:i})),
      recommendations:batch.map(o=>({routeKey:o.key,scheme:W.scheme([W.entry(h.store,1)],1)}))};
  };
  h.service.assessWorkbenchCombat=async({option})=>{forecasts.push(option.key);return {status:'estimated'};};
  await h.find(h.render({sauryUiEnabled:true}),node=>node.props.className==='paa-wb-complete').props.onClick();
  await h.find(h.render({sauryUiEnabled:true}),node=>node.type?.name==='RoutePicker').props.onChange(fish.key);
  assert.equal(h.get('mapRoute'),fish.key);assert.deepEqual(requests,[undefined,fish.key]);
  assert(!regular.slice(1).some(option=>forecasts.includes(option.key)));
  assert(!regular.some(option=>h.get('routeCombatResults')[option.key]?.status==='pending'));
});

test('route picker prefers a matching saved draft battle result over a recommendation',()=>{
  const h=harness(),options=W.mapOverview('1-4').options;h.set('area','1-4');
  const saved={status:'estimated',balance:{label:'压倒性优势',rank:4,ratio:3,blueShare:.75}};
  const recommended={status:'estimated',balance:{label:'明显劣势',rank:1,ratio:.5,blueShare:1/3}};
  h.set('routeCombatResults',{[options[0].key]:recommended});
  const draft={usable:true,revision:0,fleet:1,combat:saved,slots:[W.entry(h.store,2)]};
  const snapshots=h.refs.find(ref=>ref.current instanceof WeakMap)?.current;assert(snapshots);
  const inputKey=require('../../src/ui/workbench/state_signature').normalForecastKey(h.store,draft.slots,{area:'1-4',fleet:1});
  snapshots.set(draft,{inputKey});h.set('routeDrafts',{[options[0].key]:draft});
  const choice=()=>h.find(h.render(),n=>n.type?.name==='RoutePicker').props.options.find(o=>o.key===options[0].key);
  assert.equal(choice().combat,saved);
  h.store.info={...h.store.info};h.set('routeDrafts',{[options[0].key]:draft});assert.equal(choice().combat,saved);
  h.set('revision',1);assert.equal(choice().combat,recommended,'a stale draft result is not displayed');
});

test('saved route drafts do not serialize the account store or master data',async()=>{
  const h=harness(),options=W.mapOverview('1-4').options;h.set('area','1-4');
  h.store.info.ships[2].privateTestMarker='private-account-store-marker';
  h.store.const.$ships[2].privateTestMarker='private-master-store-marker';
  h.set('slots',[W.entry(h.store,2),null,null,null,null,null]);h.set('mapRoute',options[0].key);
  await h.control(h.render(),'参考路线').props.onChange({target:{value:options[1].key}});h.render();
  const draft=h.get('routeDrafts')[options[0].key];assert(draft);
  const serialized=JSON.stringify(draft);
  assert(!serialized.includes('private-account-store-marker'));assert(!serialized.includes('private-master-store-marker'));
  assert.equal(draft.snapshotInfo,undefined);assert.equal(draft.snapshotMaster,undefined);
});

test('resetting a route keeps its selected gauge and preserves the draft',async()=>{
  const h=harness(),plans=require('../../src/domain/routes/route_plans');h.set('area','5-6');h.store.info.maps={56:{api_gauge_num:3}};
  const first=plans.recommendedOptions('5-6','boss','gauge1').filter(o=>!o.fallback);
  h.set('mapRoute',first[0].key);h.set('slots',[W.entry(h.store,2),null,null,null,null,null]);
  const before=JSON.stringify(h.get('slots'));
  const picker=h.find(h.render(),n=>n.type?.name==='RoutePicker');
  assert.equal(picker.props.value,first[0].key);await picker.props.onChange('');
  assert.equal(h.get('mapRoute'),'');assert.equal(h.get('routePhaseAnchor'),'gauge1');
  assert.equal(JSON.stringify(h.get('slots')),before);assert.equal(h.calls.fleet+h.calls.equipment,0);
});

test('changing phases clears prior unavailable route results',async()=>{
  const h=harness(),plans=require('../../src/domain/routes/route_plans');h.set('area','5-6');h.store.info.maps={56:{api_gauge_num:3}};
  const first=plans.recommendedOptions('5-6','boss','gauge1'),third=plans.recommendedOptions('5-6','boss','gauge3');
  h.set('slots',[{...W.entry(h.store,2),pin:true},null,null,null,null,null]);h.set('mapRoute',first[0].key);
  h.set('choices',[{key:first[1].key,phase:'gauge1',status:'notFound'}]);
  h.service.recommendNormalFleet=args=>({routeResults:third.map((o,i)=>({...o,status:'available',chance:{probability:1},recommendationIndex:i})),
    recommendations:third.map(o=>({routeKey:o.key,scheme:W.scheme([W.entry(h.store,2)],1)}))});
  await h.control(h.render(),'参考路线').props.onChange({target:{value:third[0].key}});
  assert.deepEqual(h.get('choices'),[]);
  await h.control(h.render(),'参考路线').props.onChange({target:{value:first[1].key}});assert.equal(h.get('mapRoute'),first[1].key);
  h.find(h.render(),n=>n.type==='button'&&n.children.includes('一键清空')).props.onClick();
  assert.equal(h.get('mapRoute'),'');assert.deepEqual(h.get('choices'),[]);
});

test('blocked ship replacement shows red routing reasons without searching or switching routes',async()=>{
  for(const fittingFails of [true,false]){
    const h=harness(),routes=require('../../src/domain/routes/route_plans').recommendedOptions('3-2');
    h.set('area','3-2');h.set('mapRoute',routes[0].key);h.store.const.$ships[1].api_soku=5;
    h.set('slots',[1,2,3,4,5,6].map(id=>W.entry(h.store,id)));h.render();
    h.service.recommendNormalEquipment=args=>{h.calls.equipment++;if(fittingFails)throw Error('当前舰娘及保留装备无法配出路线方案');return {scheme:args.scheme};};
    h.service.recommendNormalFleet=()=>{h.calls.fleet++;throw Error('换船时不应搜索其他路线');};
    h.set('popup',{index:5});const list=h.find(h.render(),n=>n.props.className==='paa-wb-popup-list');
    await list.children.find(n=>n?.type==='button'&&n.props.key===7).props.onClick();
    assert.equal(h.get('slots')[5].id,7);assert.equal(h.calls.fleet,0);assert.equal(h.get('mapRoute'),routes[0].key);
    const tree=h.render(),arrival=h.find(tree,n=>n.props.className==='paa-wb-arrival');
    assert.equal(arrival.props['data-tone'],'bad');assert(h.find(arrival,n=>n.type==='strong').children.includes('无法沿此路线抵达'));
    const warnings=h.find(tree,n=>n.props['aria-label']==='路线条件');assert(warnings);assert.equal(warnings.props['data-tone'],'bad');
    assert(warnings.children.some(n=>n.children.join('').includes('速力要求')));assert.equal(h.get('error'),'');
  }
});

test('route reset remains available after replacing a ship and clearing stale recommendations',async()=>{
  const h=harness(),plans=require('../../src/domain/routes/route_plans'),routes=plans.recommendedOptions('3-5');
  h.set('slots',[{...W.entry(h.store,2),pin:true},W.entry(h.store,1),null,null,null,null]);
  h.set('mapRoute',routes[0].key);h.set('choices',routes.map((o,i)=>({...o,status:i===1?'notFound':'available',row:{}})));
  const picker=()=>h.find(h.render(),n=>n.type?.name==='RoutePicker');
  assert.equal(picker().props.value,routes[0].key);h.set('popup',{index:1});
  const list=h.find(h.render(),n=>n.props.className==='paa-wb-popup-list');
  await list.children.find(n=>n?.type==='button'&&n.props.key===3).props.onClick();
  assert.equal(h.calls.equipment,1);assert.equal(h.get('choices').length,1);assert.equal(h.get('choices')[0].status,'notFound');
  assert.equal(picker().props.value,routes[0].key);
  const before=JSON.stringify(h.get('slots'));await picker().props.onChange('');
  assert.equal(h.get('mapRoute'),'');assert.equal(JSON.stringify(h.get('slots')),before);
});

test('selecting another gauge before completion only selects the route; late completion cannot refill a changed map',async()=>{
  const h=harness(),plans=require('../../src/domain/routes/route_plans');
  h.set('area','5-6');h.store.info.maps={56:{api_gauge_num:3}};
  const first=plans.recommendedOptions('5-6','boss','gauge1')[0];let finish,query;
  h.service.recommendNormalFleet=args=>{query=args;return new Promise(resolve=>{finish=resolve;});};
  await h.control(h.render(),'参考路线').props.onChange({target:{value:first.key}});
  assert.equal(query,undefined);assert.equal(h.get('mapRoute'),first.key);
  const pending=h.find(h.render(),n=>n.props.className==='paa-wb-complete').props.onClick();
  h.render();await new Promise(resolve=>setTimeout(resolve,30));assert.equal(query.phase,'gauge1');
  h.find(h.render(),n=>n.type?.name==='AreaPicker').props.onChange('1-1');h.render();
  finish({recommendations:[{routeKey:first.key,scheme:W.scheme([W.entry(h.store,2)],1)}]});await pending;
  assert.equal(h.get('area'),'1-1');assert(h.get('slots').every(s=>!s));assert.equal(h.get('mapRoute'),'');
});

test('adding ships before normal-map completion retains worn gear and skips fitting and route inspection',async()=>{
  const h=harness();let previews=0;
  const preview=h.service.preview;h.service.preview=(...args)=>{previews++;return preview(...args);};
  h.store.const.$equips[500]={api_id:500,api_name:'现有主炮',api_type:[0,0,1,1],api_houg:5};
  h.store.const.$shipTypes[2]={api_equip_type:{1:1}};
  for(const id of [2,3]){
    h.store.info.equips[id+100]={api_id:id+100,api_slotitem_id:500};
    h.store.info.ships[id].api_slot=[id+100,-1];
  }
  const pick=async(index,id)=>{
    h.set('popup',{index});
    const list=h.find(h.render(),n=>n.props.className==='paa-wb-popup-list');
    await list.children.find(n=>n?.type==='button'&&n.props.key===id).props.onClick();
    assert.deepEqual(h.get('slots')[index].slots,h.store.info.ships[id].api_slot);
    assert.equal(h.get('working'),false);
  };
  await pick(0,2);await pick(1,3);
  assert.equal(h.calls.equipment+h.calls.fleet,0);assert.equal(previews,0);
  let tree=h.render();
  for(const id of [2,3]){
    const card=h.find(tree,n=>n.props['data-ship-id']===id);
    assert.equal(card.props['data-preselected'],true);
    assert(h.find(card,n=>n.props.className==='paa-wb-preselected'&&n.children.includes('预选')));
    const gear=h.find(card,n=>n.props.className==='paa-wb-gear');
    assert.equal(gear.props.disabled,true);assert(gear.children.some(n=>n?.children?.includes('现有主炮')));
    assert.equal(h.get('slots').find(s=>s?.id===id).preselected,true);
  }
  assert.equal(h.find(tree,n=>n.props['data-result-region']==='metrics').props['aria-busy'],false,'preselection does not start a calculation veil');
  await h.control(h.render(),'攻略流派').props.onChange({target:{value:'guide:3-5-05'}});
  assert.equal(previews,0,'selecting a route before completion does not inspect the partial fleet');
  h.render();
  const inspectEffect=h.inspectionEffect();
  const cleanup=inspectEffect.fn();await new Promise(r=>setTimeout(r,110));cleanup?.();
  assert.equal(previews,0);assert.equal(h.get('report').valid,false);
  assert.equal(h.calls.equipment+h.calls.fleet,0);
  h.service.recommendNormalFleet=args=>{
    h.calls.fleet++;
    assert.deepEqual(args.fixedShipIds,[2,3]);
    assert.equal(args.heldSlots[0].holdPosition,true);
    assert.equal(args.heldSlots[1].holdPosition,false);
    return {recommendations:[{routeKey:'guide:3-5-05',scheme:W.scheme([2,1,3,4,5,6].map(id=>W.entry(h.store,id)),1)}]};
  };
  await h.find(h.render(),n=>n.props.className==='paa-wb-complete').props.onClick();
  assert.equal(h.get('error'),'');assert.deepEqual(h.get('slots').map(s=>s.id),[2,1,3,4,5,6]);
  assert(h.get('slots')[0].pin&&h.get('slots')[2].pin);
  assert(h.get('slots')[0].preselected&&h.get('slots')[0].preselectionComplete);
  assert(h.get('slots')[2].preselected&&h.get('slots')[2].preselectionComplete);
  assert(!h.get('slots')[1].preselected);
  assert.equal(h.find(h.render(),n=>n.props['data-ship-id']===3).props['data-preselected'],true);
  assert.equal(h.calls.fleet,1);assert(previews>0,'completion inspects the final formation');
  h.find(h.render(),n=>n.type?.name==='AreaPicker').props.onChange('1-1');
  await pick(0,2);assert.equal(h.calls.equipment,0,'changing maps resets the deferred fitting state');
});

test('adding to an existing normal or expedition draft keeps worn equipment without refitting',async()=>{
  for(const kind of ['normal','expedition']){
    const h=harness(kind);h.store.const.$equips[500]={api_id:500,api_name:'现有装备',api_type:[0,0,1,1]};
    h.store.info.equips[102]={api_id:102,api_slotitem_id:500};h.store.info.ships[2].api_slot=[102,-1];
    h.set('slots',[{...W.entry(h.store,1),preselectionComplete:true},null,null,null,null,null]);
    if(kind==='normal')h.set('mapRoute','guide:3-5-05');
    const method=kind==='normal'?'recommendNormalEquipment':'recommendExpeditionEquipment';
    h.service[method]=args=>{h.calls.equipment++;return {scheme:args.scheme};};
    h.set('popup',{index:1});let list=h.find(h.render(),n=>n.props.className==='paa-wb-popup-list');
    await list.children.find(n=>n?.type==='button'&&n.props.key===2).props.onClick();
    assert.deepEqual(h.get('slots')[1].slots,[102,-1]);assert.equal(h.calls.equipment,0,kind);assert.equal(h.get('working'),false);
    h.set('popup',{index:1});list=h.find(h.render(),n=>n.props.className==='paa-wb-popup-list');
    await list.children.find(n=>n?.type==='button'&&n.props.key===3).props.onClick();
    assert.equal(h.calls.equipment,1,`${kind} replacement still refits`);
  }
});

test('replacing a preselected ship stays idle but does not mark the replacement as preselected',async()=>{
  const h=harness();const pick=async(index,id)=>{h.set('popup',{index});const list=h.find(h.render(),n=>n.props.className==='paa-wb-popup-list');
    await list.children.find(n=>n?.type==='button'&&n.props.key===id).props.onClick();};
  await pick(0,2);assert(h.get('slots')[0].preselected);
  await pick(0,3);assert(!h.get('slots')[0].preselected);assert.equal(h.get('slots')[0].preselectionComplete,false);
  assert(!h.find(h.render(),n=>n.props.className==='paa-wb-preselected'));assert.equal(h.calls.equipment+h.calls.fleet,0);
  await pick(1,4);assert(h.get('slots')[1].preselected);assert.equal(h.calls.equipment+h.calls.fleet,0);
});

test('replacing or removing a preselected ship recalculates when a route is selected',async()=>{
  for(const action of ['replace','remove']){
    const h=harness();h.set('mapRoute','guide:3-5-05');h.set('slots',[
      {...W.entry(h.store,2),pin:true,preselected:true,preselectionComplete:false},
      {...W.entry(h.store,3),pin:true,preselected:true,preselectionComplete:false},null,null,null,null]);
    let query;h.service.recommendNormalEquipment=args=>{h.calls.equipment++;query=args;return {scheme:args.scheme};};
    if(action==='replace'){
      h.set('popup',{index:0});const list=h.find(h.render(),n=>n.props.className==='paa-wb-popup-list');
      await list.children.find(n=>n?.type==='button'&&n.props.key===4).props.onClick();assert(!h.get('slots')[0].preselected);
    }else{
      const card=h.find(h.render(),n=>n.props['data-ship-id']===2);await h.find(card,n=>n.props.className==='paa-wb-remove').props.onClick();
    }
    assert.equal(h.calls.equipment,1);assert.equal(h.calls.fleet,0);assert.equal(query.routeKey,'guide:3-5-05');
    assert(h.get('slots').filter(s=>s?.preselected).every(s=>s.preselectionComplete));
  }
});

test('5-1 cruiser replacements default to the ordinary fit without losing a selected fast+ fit',()=>{
  const store=fixture(),options=W.mapOverview('5-1').options;
  const slots=[9,9,10,3,5,6].map((type,i)=>{store.const.$ships[i+1].api_stype=type;return W.entry(store,i+1);});
  const refit=id=>W.refitRoute(store,slots,options,options.find(o=>o.id==='5-1-heavy-'+id)).id;
  assert.equal(refit('dd'),'5-1-heavy-ca');
  assert.equal(refit('ca-fast'),'5-1-heavy-ca-fast');
  store.const.$ships[5].api_stype=store.const.$ships[6].api_stype=2;
  assert.equal(refit('ca-fast'),'5-1-heavy-dd');
});

test('5-1 swapping a light carrier for a battleship changes the fit without leaving the upper route',async()=>{
  const h=harness();h.set('area','5-1');h.set('mapRoute','guide:5-1-02');
  [10,7,6,3,2,2,9].forEach((type,i)=>{h.store.const.$ships[i+1].api_stype=type;});
  h.set('slots',[1,2,3,4,5,6].map(id=>W.entry(h.store,id)));
  let query;h.service.recommendNormalEquipment=args=>{query=args;return {scheme:args.scheme};};
  h.set('popup',{index:1});const list=h.find(h.render(),n=>n.props.className==='paa-wb-popup-list');
  await list.children.find(n=>n?.type==='button'&&n.props.key===7).props.onClick();
  assert.equal(query.routeKey,'guide:5-1-01');assert.equal(h.get('mapRoute'),query.routeKey);
  assert.deepEqual(query.scheme.ships.map(s=>s.id),[1,7,3,4,5,6]);assert.equal(h.calls.fleet,0);
});
test('5-5 replacing a supply ship by a cruiser keeps the center path but requests the fast-plus fit',async()=>{
  const h=harness();h.set('area','5-5');h.set('mapRoute','guide:5-5-supply-center');
  [10,9,11,22,2,2,6].forEach((type,i)=>{h.store.const.$ships[i+1].api_stype=type;});
  h.set('slots',[1,2,3,4,5,6].map(id=>W.entry(h.store,id)));
  let query;h.service.recommendNormalEquipment=args=>{query=args;return {scheme:args.scheme};};
  h.set('popup',{index:3});const list=h.find(h.render(),n=>n.props.className==='paa-wb-popup-list');
  await list.children.find(n=>n?.type==='button'&&n.props.key===7).props.onClick();
  assert.equal(query.routeKey,'guide:5-5-03');assert.equal(h.get('mapRoute'),query.routeKey);
  assert.deepEqual(query.scheme.ships.map(s=>s.id),[1,2,3,7,5,6]);assert.equal(h.calls.fleet,0);
});

test('a restored unfinished replacement without a marker does not activate fitting',async()=>{
  const h=harness();h.set('slots',[{...W.entry(h.store,2),pin:true,preselectionComplete:false},null,null,null,null,null]);
  h.render();h.set('popup',{index:1});const list=h.find(h.render(),n=>n.props.className==='paa-wb-popup-list');
  await list.children.find(n=>n?.type==='button'&&n.props.key===3).props.onClick();
  assert.equal(h.calls.equipment+h.calls.fleet,0);assert(h.get('slots')[1].preselected);
});

test('normal preselection resumes fitting only after successful completion and resets on clear',async()=>{
  const h=harness(),queries=[];
  h.service.recommendNormalFleet=args=>{queries.push(args);return {recommendations:[{routeKey:'guide:3-5-05',
    scheme:W.scheme(args.fixedShipIds.map(id=>W.entry(h.store,id)).concat(W.entry(h.store,1)),1)}]};};
  const pick=async(index,id)=>{h.set('popup',{index});const list=h.find(h.render(),n=>n.props.className==='paa-wb-popup-list');
    await list.children.find(n=>n?.type==='button'&&n.props.key===id).props.onClick();};
  await pick(0,2);assert.equal(h.calls.equipment,0);
  await h.find(h.render(),n=>n.props.className==='paa-wb-complete').props.onClick();
  assert.deepEqual(queries[0].fixedShipIds,[2]);assert(h.get('slots')[0].preselected);
  assert(h.get('slots')[0].preselectionComplete);
  assert(h.find(h.render(),n=>n.props.className==='paa-wb-preselected'));
  await pick(1,3);assert.equal(h.calls.equipment,1,'ship replacement refits after completion');
  assert(!h.get('slots')[1].preselected,'replacement after completion is not preselected');
  h.find(h.render(),n=>n.type==='button'&&n.children.includes('一键清空')).props.onClick();
  await pick(0,4);assert.equal(h.calls.equipment,1,'clearing returns to preselection');
  assert.equal(h.get('slots')[0].preselected,true);
  assert(h.find(h.render(),n=>n.props.className==='paa-wb-preselected'));
});

test('restored completed preselection keeps its marker and enables replacement fitting',async()=>{
  const h=harness();h.set('slots',[{...W.entry(h.store,2),pin:true,preselected:true,preselectionComplete:true},W.entry(h.store,1),null,null,null,null]);
  assert(h.find(h.render(),n=>n.props['data-ship-id']===2).props['data-preselected']);
  h.set('popup',{index:1});const list=h.find(h.render(),n=>n.props.className==='paa-wb-popup-list');
  await list.children.find(n=>n?.type==='button'&&n.props.key===3).props.onClick();
  assert.equal(h.calls.equipment,1);assert(!h.get('slots')[1].preselected);
});

test('manual removal refits the remaining fleet for the current route without replacing the removed ship',async()=>{
  const h=harness();h.set('slots',[W.entry(h.store,1),W.entry(h.store,2),W.entry(h.store,3),null,null,null]);
  h.set('mapRoute','guide:3-5-05');let request;
  h.service.recommendNormalEquipment=args=>{h.calls.equipment++;request=args;return {scheme:args.scheme};};
  const card=h.find(h.render(),n=>n.props['data-ship-id']===2);
  await h.find(card,n=>n.props.className==='paa-wb-remove').props.onClick();
  assert.deepEqual(h.get('slots').filter(Boolean).map(s=>s.id),[1,3]);assert.equal(request.routeKey,'guide:3-5-05');
  assert.deepEqual(request.scheme.ships.map(s=>s.id),[1,3]);assert.equal(h.calls.fleet,0);assert.equal(h.calls.equipment,1);
});

test('removing the last ship returns manual additions to idle preselection',async()=>{
  const h=harness();h.set('mapRoute','guide:3-5-05');h.set('slots',[W.entry(h.store,2),null,null,null,null,null]);
  const card=h.find(h.render(),n=>n.props['data-ship-id']===2);await h.find(card,n=>n.props.className==='paa-wb-remove').props.onClick();
  assert(h.get('slots').every(s=>!s));h.set('popup',{index:0});const list=h.find(h.render(),n=>n.props.className==='paa-wb-popup-list');
  await list.children.find(n=>n?.type==='button'&&n.props.key===3).props.onClick();
  assert(h.get('slots')[0].preselected);assert.equal(h.calls.equipment,0);assert.equal(h.calls.fleet,0);
});

test('uncompleted preselection drafts are preserved independently for each route',async()=>{
  const h=harness(),options=W.mapOverview('3-5').options,first=options[0],second=options[1];h.set('mapRoute',first.key);
  const pick=async(index,id)=>{h.set('popup',{index});const list=h.find(h.render(),n=>n.props.className==='paa-wb-popup-list');
    await list.children.find(n=>n?.type==='button'&&n.props.key===id).props.onClick();};
  await pick(0,2);await h.control(h.render(),'参考路线').props.onChange({target:{value:second.key}});await pick(1,3);
  await h.control(h.render(),'参考路线').props.onChange({target:{value:first.key}});
  assert.deepEqual(h.get('slots').filter(Boolean).map(s=>s.id),[2]);assert(h.get('slots')[0].preselected);
  await h.control(h.render(),'参考路线').props.onChange({target:{value:second.key}});
  assert.deepEqual(h.get('slots').filter(Boolean).map(s=>s.id),[2,3]);assert(h.get('slots')[1].preselected);
  assert.equal(h.calls.fleet+h.calls.equipment,0);assert.equal(h.get('error'),'');
});

test('each route restores its own edited fleet and state without another recommendation search',async()=>{
  const h=harness(),options=W.mapOverview('3-5').options,first=options[0],second=options[1];
  const original=[{...W.entry(h.store,2),pin:true,preselected:true,preselectionComplete:true},W.entry(h.store,1),null,null,null,null];
  original[1].keep={0:true};h.set('slots',original);h.set('mapRoute',first.key);h.set('pathIndex',1);h.set('nodeId','A');h.set('routeRulesOpen',true);h.set('notice','保留的状态');
  h.set('draftContext',normalDraftContext('3-5'));
  h.service.recommendNormalFleet=()=>{h.calls.fleet++;return {routeResults:[{...second,status:'available',chance:{probability:1},recommendationIndex:0}],
    recommendations:[{routeKey:second.key,scheme:W.scheme([W.entry(h.store,2),W.entry(h.store,1),W.entry(h.store,3)],1)}]};};
  await h.control(h.render(),'参考路线').props.onChange({target:{value:second.key}});
  assert.deepEqual(h.get('slots').filter(Boolean).map(s=>s.id),[2,1,3]);assert.equal(h.calls.fleet,1);
  h.set('popup',{index:2});let list=h.find(h.render(),n=>n.props.className==='paa-wb-popup-list');
  await list.children.find(n=>n?.type==='button'&&n.props.key===4).props.onClick();
  assert.deepEqual(h.get('slots').filter(Boolean).map(s=>s.id),[2,1,4]);assert(!h.get('slots')[2].preselected);
  h.set('routeRulesOpen',false);h.set('nodeId','C');
  await h.control(h.render(),'参考路线').props.onChange({target:{value:first.key}});
  assert.deepEqual(h.get('slots').filter(Boolean).map(s=>s.id),[2,1]);assert(h.get('slots')[0].preselected);assert.deepEqual(h.get('slots'),original);assert.equal(h.get('notice'),'保留的状态');
  assert.equal(h.get('nodeId'),'A');assert.equal(h.get('pathIndex'),1);assert.equal(h.get('routeRulesOpen'),true);assert.equal(h.calls.fleet,1);
  await h.control(h.render(),'参考路线').props.onChange({target:{value:second.key}});
  assert.deepEqual(h.get('slots').filter(Boolean).map(s=>s.id),[2,1,4]);assert.equal(h.get('nodeId'),'C');assert.equal(h.get('routeRulesOpen'),false);
  assert.equal(h.calls.fleet,1);assert(h.get('report').valid);
  h.find(h.render(),n=>n.type==='button'&&n.children.includes('一键清空')).props.onClick();
  assert.equal(h.get('mapRoute'),'');assert.deepEqual(h.get('routeDrafts'),{});assert(h.get('slots').every(s=>!s));
});

test('a valid saved route stays selectable when another fleet cannot satisfy it',async()=>{
  const h=harness(),options=W.mapOverview('3-2').options,first=options.find(o=>o.id==='3-2-03'),second=options.find(o=>o.id==='3-2-01');
  h.set('area','3-2');h.set('mapRoute',first.key);h.set('slots',[1,2,3,4,5,6].map(id=>W.entry(h.store,id)));
  const settings={kind:'normal',fleet:1,area:'3-2',target:'boss',phase:'',missionId:1,revision:0};
  const report=W.inspect(h.service,h.store,h.get('slots'),settings);assert(report.valid);assert.equal(W.draftRouteIssue(report,first,true),null);
  h.set('report',report);h.set('draftContext',normalDraftContext('3-2'));
  h.service.recommendNormalFleet=()=>({routeResults:[{...first,status:'notFound',recommendationIndex:null},{...second,status:'available',chance:{probability:1},recommendationIndex:0}],
    recommendations:[{routeKey:second.key,scheme:W.scheme([1,2,3,4,5,6].map(id=>W.entry(h.store,id)),1)}]});
  await h.control(h.render(),'参考路线').props.onChange({target:{value:second.key}});
  const picker=h.find(h.render(),n=>n.type?.name==='RoutePicker');assert.equal(picker.props.options.find(o=>o.key===first.key).status,'available');
  await h.control(h.render(),'参考路线').props.onChange({target:{value:first.key}});assert.equal(h.get('mapRoute'),first.key);
});

test('restored preselection and failed completion do not activate fitting',async()=>{
  const h=harness();h.set('slots',[{...W.entry(h.store,2),pin:true,preselected:true},null,null,null,null,null]);
  h.set('choices',[]);h.service.recommendNormalFleet=()=>{throw Error('没有可用编成');};
  assert(h.find(h.render(),n=>n.props.className==='paa-wb-preselected'));
  await h.find(h.render(),n=>n.props.className==='paa-wb-complete').props.onClick();
  assert.match(h.get('error'),/没有可用编成/);assert(h.get('slots')[0].preselected);
  h.set('popup',{index:1});const list=h.find(h.render(),n=>n.props.className==='paa-wb-popup-list');
  await list.children.find(n=>n?.type==='button'&&n.props.key===3).props.onClick();
  assert.equal(h.calls.equipment,0);assert(h.get('slots')[1].preselected);
});

test('ship picker filters by lock and broad ship groups and sorts without changing the game',async()=>{
  const h=harness('normal',{minLevel:90});
  Object.values(h.store.info.ships).forEach(ship=>{ship.api_locked=[2,4].includes(ship.api_id)?1:0;});
  h.store.const.$ships[2].api_name='朝潮改二丁';h.store.info.ships[2].api_cond=20;
  h.store.info.fleets[0].api_ship=[2,4];h.store.info.ships[4].api_lv=70;
  h.store.info.ships[1].api_lv=99;h.store.info.ships[2].api_lv=50;
  h.store.const.$ships[8].api_stype=6;
  for(const [id,sortId] of [[2,105],[3,101],[4,104],[5,103],[6,102]])h.store.const.$ships[id].api_sort_id=sortId;
  const before=JSON.stringify(h.store);h.set('popup',{index:0});
  const list=()=>h.find(h.render(),n=>n.props.className==='paa-wb-popup-list');
  const ids=()=>list().children.filter(n=>n?.type==='button').map(n=>n.props.key);
  const group=label=>h.control(h.render(),label);
  const button=(label,text)=>h.find(group(label),n=>n.type==='button'&&n.children.includes(text));
  assert.equal(h.get('shipLock'),'locked');assert.equal(h.get('shipType'),'all');
  assert.equal(button('排序方式','等级').props['aria-pressed'],true);assert.equal(ids()[0],4);
  button('锁定筛选','已锁定').props.onClick();assert.deepEqual(ids(),[4,2]);
  button('锁定筛选','全部').props.onClick();button('舰种筛选','驱逐').props.onClick();
  assert(ids().every(id=>h.store.const.$ships[h.store.info.ships[id].api_ship_id].api_stype===2));
  button('排序方式','等级').props.onClick();
  const levels=ids().map(id=>h.store.info.ships[id].api_lv);assert.deepEqual(levels,levels.slice().sort((a,b)=>a-b));
  button('排序方式','士气').props.onClick();assert.equal(ids().at(-1),2);
  button('排序方式','士气').props.onClick();assert.equal(ids()[0],2);
  assert.equal(button('排序方式','舰名').props['aria-label'],'按舰型排序');
  button('排序方式','舰名').props.onClick();assert.deepEqual(ids(),[3,6,5,4,2]);
  button('排序方式','舰名').props.onClick();assert.deepEqual(ids(),[2,4,5,6,3]);
  h.control(h.render(),'搜索候选').props.onChange({target:{value:'朝潮'}});assert.deepEqual(ids(),[2]);
  const choice=list().children.find(n=>n?.props?.key===2);assert.equal(choice.props.disabled,false);
  assert(h.find(choice,n=>n.type==='small'&&n.children.some(s=>typeof s==='string'&&s.includes('疲劳'))));
  assert.equal(choice.props['data-tooltip'],undefined);
  await choice.props.onClick();assert.equal(h.get('slots')[0].id,2);assert.equal(h.calls.equipment,0);
  h.find(h.render(),n=>n.props.className==='paa-wb-replace').props.onClick();
  assert.equal(h.get('shipType'),'type:2');assert.equal(h.get('shipLock'),'all');assert.equal(h.get('shipSort'),'level-desc');
  assert(!ids().includes(7),'same ship type does not include other ships in the broad group');
  button('舰种筛选','巡洋舰').props.onClick();assert.deepEqual(ids(),[1,8]);
  button('舰种细类','航巡').props.onClick();assert.deepEqual(ids(),[8]);
  assert.equal(button('舰种筛选','巡洋舰').props['aria-pressed'],true);
  assert.equal(button('舰种细类','航巡').props['aria-pressed'],true);
  button('舰种细类','不限').props.onClick();assert.deepEqual(ids(),[1,8]);
  button('舰种细类','轻巡').props.onClick();assert.deepEqual(ids(),[1]);
  h.control(h.render(),'搜索候选').props.onChange({target:{value:'朝潮'}});assert.deepEqual(ids(),[]);
  assert.equal(h.calls.equipment+h.calls.fleet,0);assert.equal(JSON.stringify(h.store),before);
});

test('all nine ship panel columns sort in both directions and keep unknowns last',()=>{
  for(const kind of ['normal','expedition']){
    const h=harness(kind),ships=h.store.info.ships;
    for(const ship of Object.values(ships))ship.api_locked=ship.api_id<=3?1:0;
    for(const [key,label] of [['api_maxhp','耐久'],['api_karyoku','火力'],['api_raisou','雷装'],['api_taiku','对空'],
      ['api_soukou','装甲'],['api_taisen','对潜'],['api_sakuteki','索敌'],['api_kaihi','回避'],['api_lucky','运']]){
      ships[1][key]=key==='api_maxhp'?20:[0,90];ships[2][key]=key==='api_maxhp'?40:[40,90];delete ships[3][key];
    }
    const before=JSON.stringify(h.store);h.set('popup',{index:0});
    const list=()=>h.control(h.render(),'舰娘列表').children.filter(n=>n?.type==='button');
    const ids=()=>list().map(n=>n.props.key);
    for(const label of ['耐久','火力','雷装','对空','装甲','对潜','索敌','回避','运']){
      const header=()=>h.find(h.control(h.render(),'排序方式'),n=>n.type==='button'&&n.children.includes(label));
      assert.match(header().props['aria-label'],/裸装.*从高到低/);
      header().props.onClick();assert.deepEqual(ids(),[2,1,3],label);
      assert.equal(header().props['aria-pressed'],true);
      const active=list().map(row=>h.find(row,n=>n.props['data-active']===true).children[0]);
      assert.deepEqual(active,[40,label==='耐久'?20:0,'—']);
      header().props.onClick();assert.deepEqual(ids(),[1,2,3],label);
    }
    assert.equal(JSON.stringify(h.store),before);assert.equal(h.calls.equipment+h.calls.fleet,0);
  }
});

test('ship picker groups owned destroyers and coastal ships by class without losing siblings or changing the draft',()=>{
  for(const kind of ['normal','expedition']){
    const h=harness(kind),masters=h.store.const.$ships;
    for(const [id,name,stype,ctype] of [[2,'白露',2,23],[3,'時雨改三',2,23],[4,'浦風丁改',2,30],[5,'Верный',2,5],
      [6,'占守改',1,74],[7,'松輪改',1,77],[8,'択捉',1,77]]){
      Object.assign(masters[id],{api_name:name,api_stype:stype,api_ctype:ctype});
    }
    h.store.info.ships[3].api_locked=0;
    h.store.const.$shipTypes[12]={api_name:'超弩級戦艦'};
    h.set('slots',[W.entry(h.store,2),null,null,null,null,null]);
    h.find(h.render(),n=>n.props.className==='paa-wb-replace').props.onClick();
    const buttons=label=>h.control(h.render(),label).children.filter(n=>n?.type==='button');
    const tags=()=>buttons('舰种细类').map(n=>n.children[0]);
    const choose=(label,group='舰种细类')=>buttons(group).find(n=>n.children.includes(label)).props.onClick();
    const ids=()=>h.control(h.render(),'舰娘列表').children.filter(n=>n?.type==='button').map(n=>n.props.key);
    assert.deepEqual(tags(),['不限','晓级','白露级','阳炎级']);
    assert.equal(buttons('舰种细类')[0].props['aria-pressed'],true);
    choose('白露级');assert.deepEqual(ids(),[2]);
    choose('全部','锁定筛选');assert.deepEqual(ids(),[2,3]);
    h.control(h.render(),'搜索候选').props.onChange({target:{value:'時雨'}});assert.deepEqual(ids(),[3]);
    assert.deepEqual(tags(),['不限','晓级','白露级','阳炎级']);
    h.control(h.render(),'搜索候选').props.onChange({target:{value:''}});
    choose('阳炎级');assert.deepEqual(ids(),[4]);
    masters[5].api_ctype=30;assert.deepEqual(ids(),[4,5]);
    choose('不限');assert.deepEqual(ids(),[2,3,4,5]);
    choose('海防','舰种筛选');assert.deepEqual(tags(),['不限','占守级','择捉级']);
    choose('择捉级');assert.deepEqual(ids(),[7,8]);
    choose('战舰','舰种筛选');assert.deepEqual(tags(),['不限','高速战舰','战舰','航战']);
    assert.equal(h.get('slots')[0].id,2);assert.equal(h.calls.equipment+h.calls.fleet,0);
  }
});

test('overseas class filters merge only the foreign classes of the selected ship type',()=>{
  const h=harness('normal');
  for(const [id,name,stype,ctype] of [[1,'Fletcher Mk.II',2,91],[2,'Z1 zwei',2,48],[3,'Ташкент改',2,81],
    [4,'Верный',2,5],[5,'丹陽',2,30],[6,'占守改',1,74],[7,'Norge',1,133],[8,'Thonburi',1,137]]){
    Object.assign(h.store.const.$ships[id],{api_name:name,api_stype:stype,api_ctype:ctype});
  }
  h.set('popup',{index:0});
  const buttons=group=>h.control(h.render(),group).children.filter(n=>n?.type==='button');
  const choose=(group,label)=>buttons(group).find(n=>n.children.includes(label)).props.onClick();
  const tags=()=>buttons('舰种细类').map(n=>n.children[0]);
  const ids=()=>buttons('舰娘列表').map(n=>n.props.key);
  choose('舰种筛选','驱逐');assert.deepEqual(tags(),['不限','晓级','阳炎级','海外舰']);
  choose('舰种细类','海外舰');assert.deepEqual(ids(),[1,2,3]);
  assert.equal(buttons('舰种细类').at(-1).props['aria-pressed'],true);
  h.control(h.render(),'搜索候选').props.onChange({target:{value:'Fletcher'}});assert.deepEqual(ids(),[1]);
  h.control(h.render(),'搜索候选').props.onChange({target:{value:''}});
  choose('舰种细类','不限');assert.deepEqual(ids(),[1,2,3,4,5]);
  choose('舰种筛选','海防');assert.deepEqual(tags(),['不限','占守级','海外舰']);
  choose('舰种细类','海外舰');assert.deepEqual(ids(),[7,8]);
  choose('舰种细类','占守级');assert.deepEqual(ids(),[6]);
});

test('ship picker remembers the lock filter across empty slots and replacements',()=>{
  for(const kind of ['normal','expedition']){
    const h=harness(kind);h.store.info.fleets.forEach((fleet,i)=>{fleet.api_ship=[[2,4],[3],[7],[8]][i];});
    Object.values(h.store.info.ships).forEach(ship=>{ship.api_locked=[2,4,7].includes(ship.api_id)?1:0;});
    h.set('slots',[W.entry(h.store,2),null,null,null,null,null]);
    const ids=()=>h.find(h.render(),n=>n.props.className==='paa-wb-popup-list').children.filter(n=>n?.type==='button').map(n=>n.props.key);
    const button=(group,label)=>h.find(h.control(h.render(),group),n=>n.type==='button'&&n.children.includes(label));
    h.find(h.render(),n=>n.props.className==='paa-wb-replace').props.onClick();
    const dialog=h.find(h.render(),n=>n.props.className==='paa-wb-popup');
    assert.equal(dialog.props['data-picker'],'ship');assert.equal(h.get('shipType'),'type:2');assert.equal(h.get('shipLock'),'locked');
    assert.equal(button('舰种筛选','驱逐').props['aria-pressed'],true);
    assert(ids().includes(2));assert(!ids().includes(3));assert(!ids().includes(7));
    button('舰种筛选','海防').props.onClick();assert(ids().includes(7));assert(!ids().includes(2));
    h.find(h.render(),n=>n.props.className==='paa-wb-empty').props.onClick();
    assert.equal(h.get('shipType'),'all');assert.equal(h.get('shipLock'),'locked');assert.equal(ids().length,3);
    for(const [label,expected] of [['已锁定',[2,4,7]],['未锁定',[1,3,5,6,8]]]){
      button('锁定筛选',label).props.onClick();assert.deepEqual(ids().sort((a,b)=>a-b),expected,label);
    }
    h.find(h.render(),n=>n.props.className==='paa-wb-replace').props.onClick();
    assert.equal(h.get('shipLock'),'unlocked','switching slot keeps the lock filter');
    h.find(h.render(),n=>n.props.className==='paa-wb-empty').props.onClick();
    assert.equal(h.get('shipLock'),'unlocked','opening an empty slot keeps the lock filter');
    button('锁定筛选','全部').props.onClick();assert.equal(ids().length,8);
    h.find(h.render(),n=>n.props.className==='paa-wb-replace').props.onClick();
    assert.equal(h.get('shipType'),'type:2');assert.equal(h.get('shipLock'),'all');assert.equal(h.calls.equipment+h.calls.fleet,0);
  }
});

test('resetting a map or expedition and clearing the draft reset the temporary lock filter',()=>{
  for(const kind of ['normal','expedition']){
    const h=harness(kind);h.set('shipLock','locked');h.set('popup',null);
    h.find(h.render(),n=>n.props.className==='paa-wb-quiet'&&n.children.includes('一键清空')).props.onClick();
    assert.equal(h.get('shipLock'),'locked');
    h.set('shipLock','unlocked');
    h.find(h.render(),n=>n.type?.name==='AreaPicker').props.onChange(kind==='normal'?'1-1':37);
    assert.equal(h.get('shipLock'),'locked');
  }
});

test('ship picker warms roster data in the background and reuses it on open and filter changes',async()=>{
  const V=require('../../src/ui/models/presentation_model'),original=V.rosterRows,originalPortrait=V.portraitUrl,h=harness();let builds=0;
  V.rosterRows=(...args)=>{builds++;return original(...args);};
  V.portraitUrl=()=>'/fixture/banner.png';
  try{
    h.render();const effect=h.effects.filter(item=>String(item.fn).includes('pickerCache.current.get(getStore()')).at(-1);
    const cleanup=effect.fn();await new Promise(resolve=>setTimeout(resolve,230));assert.equal(builds,1);
    h.find(h.render(),node=>node.props.className==='paa-wb-empty').props.onClick();h.render();
    assert.equal(builds,1,'opening reuses the warmed roster');
    h.set('shipLock','all');
    const image=h.find(h.render(),node=>node.type==='img'&&node.props.src==='/fixture/banner.png');
    assert(image);assert.equal(image.props.loading,'lazy');assert.equal(image.props.decoding,'async');
    h.set('shipLock','all');h.set('search','测试');h.render();
    h.set('shipSort','level-asc');h.render();assert.equal(builds,1,'filters do not rebuild the roster');
    h.store.info.ships[2].api_lv=1;h.render();assert.equal(builds,2,'in-place roster changes refresh the cache');
    cleanup();
    h.render({busy:true});const paused=h.effects.filter(item=>String(item.fn).includes('pickerCache.current.get(getStore()')).at(-1);
    assert.equal(paused.fn(),undefined,'background preparation stops during game operations');
  }finally{V.rosterRows=original;V.portraitUrl=originalPortrait;}
});

test('broad ship filters include related types and retain unknown types under auxiliary ships',()=>{
  const h=harness();for(const [id,type] of [[1,1],[2,2],[3,6],[4,10],[5,18],[6,14],[7,22],[8,99]])h.store.const.$ships[id].api_stype=type;
  h.set('popup',{index:0});const ids=()=>h.find(h.render(),n=>n.props.className==='paa-wb-popup-list').children.filter(n=>n?.type==='button').map(n=>n.props.key).sort((a,b)=>a-b);
  const filter=label=>h.find(h.control(h.render(),'舰种筛选'),n=>n.type==='button'&&n.children.includes(label)).props.onClick();
  for(const [label,expected] of [['驱逐',[2]],['海防',[1]],['巡洋舰',[3]],['战舰',[4]],['空母',[5]],['潜艇',[6]],['辅助舰',[7,8]],['全部',[1,2,3,4,5,6,7,8]]]){
    filter(label);assert.deepEqual(ids(),expected,label);
  }
});

test('related tasks occupy the bottom of the correct left workbench and follow the draft context',()=>{
  for(const kind of ['normal','expedition']){
    const h=harness(kind),slots=[W.entry(h.store,2),null,W.entry(h.store,1),null,null,null];
    h.set('slots',slots);h.set('fleet',3);h.set('area','2-5');h.set('missionId',23);
    const left=h.find(h.render(),n=>n.props.className==='paa-wb-left'),tasks=left.children.at(-1);
    assert.equal(typeof tasks.type,'function');
    assert.equal(tasks.props.kind,kind);assert.equal(tasks.props.deckId,3);
    assert.equal(tasks.props.slots,slots);
    assert.equal(tasks.props.mapId,kind==='normal'?'2-5':undefined);
    assert.equal(tasks.props.missionId,kind==='expedition'?23:undefined);
    assert.equal(h.calls.fleet+h.calls.equipment,0);
  }
});

test('overview task navigation selects map and phase and preserves same-map selections',()=>{
  const h=harness(),catalog=require('../../data/quests/requirements.json').quests;
  const live=code=>{const q=catalog.find(row=>row.code===code);return {api_no:q.ids[0],api_title:q.title,api_state:2};};
  h.store.questState={known:true,tasks:[live('B131'),live('B143')]};
  h.set('slots',[W.entry(h.store,2),null,null,null,null,null]);
  const navigate=intent=>{
    const props={navigationIntent:intent};h.render(props);
    h.effects.filter(item=>String(item.fn).includes('handledNavigation.current===intent.id')).at(-1).fn();
    return h.render(props);
  };
  const base={kind:'normal',area:'7-2',target:'boss',phase:'gauge2'};
  h.find(h.render(),node=>node.type?.name==='QuestSection').props.onOpenChange(true);
  let tree=navigate({...base,id:1,code:'B131'});
  assert.equal(h.get('area'),'7-2');assert.equal(h.get('target'),'boss');assert.equal(h.get('phase'),'gauge2');
  assert.deepEqual(h.get('selectedQuests'),['B131']);assert(h.get('slots').every(row=>!row));
  let tasks=h.find(tree,node=>node.type?.name==='QuestSection');assert.equal(tasks.props.open,false);
  assert.deepEqual(tasks.props.selectedQuests,['B131']);assert.equal(tasks.props.key,1);
  const slots=[W.entry(h.store,2),null,null,null,null,null];h.set('slots',slots);tasks.props.onOpenChange(true);
  tree=navigate({...base,id:2,code:'B143'});
  assert.deepEqual(h.get('selectedQuests'),['B131','B143']);assert.deepEqual(h.get('slots'),slots);
  tasks=h.find(tree,node=>node.type?.name==='QuestSection');assert.equal(tasks.props.key,2);assert.equal(tasks.props.open,false);
  tasks.props.onOpenChange(true);tree=navigate({...base,id:2,code:'B143'});
  assert.equal(h.find(tree,node=>node.type?.name==='QuestSection').props.open,true,'repeated intent does not close a manually reopened section');
  tree=navigate({...base,phase:'gauge1',id:3,code:'B131'});
  assert.equal(h.get('phase'),'gauge1');assert(h.get('slots').every(row=>!row),'changing phases clears the draft');
  assert.deepEqual(h.get('selectedQuests'),['B131','B143']);assert.equal(h.find(tree,node=>node.type?.name==='QuestSection').props.open,false);
  assert.equal(h.calls.fleet+h.calls.equipment,0,'navigation does not start a recommendation or game operation');
});

test('workbench navigation waits while hidden, busy or calculating before closing task focus',()=>{
  for(const kind of ['normal','expedition']){
    const h=harness(kind),code=kind==='normal'?'B1':'Dw2';
    const q=require('../../data/quests/requirements.json').quests.find(row=>row.code===code);
    h.store.questState={known:true,tasks:[{api_no:q.ids[0],api_title:q.title,api_state:2}]};
    const intent={kind,code,id:1,...(kind==='expedition'?{missionId:38}:{})};
    const slots=[W.entry(h.store,2),null,null,null,null,null];h.set('slots',slots);
    h.find(h.render(),node=>node.type?.name==='QuestSection').props.onOpenChange(true);
    const consume=props=>{h.render({navigationIntent:intent,...props});
      h.effects.filter(item=>String(item.fn).includes('handledNavigation.current===intent.id')).at(-1).fn();};
    for(const props of [{hidden:true},{busy:true}]){
      consume(props);assert.equal(h.get('questFocusOpen'),true);assert.deepEqual(h.get('selectedQuests'),[]);
    }
    h.set('working',true);consume({});assert.equal(h.get('questFocusOpen'),true);assert.deepEqual(h.get('selectedQuests'),[]);
    h.set('working',false);consume({});assert.equal(h.get('questFocusOpen'),false);assert.deepEqual(h.get('selectedQuests'),[code]);
    if(kind==='normal')assert.deepEqual(h.get('slots'),slots);
    assert.equal(h.calls.fleet+h.calls.equipment,0);
  }
});

test('transport quest navigation keeps the selected non-boss encounter as its target',()=>{
  const h=harness(),q=require('../../data/quests/requirements.json').quests.find(row=>row.code==='Bd5');
  h.store.questState={known:true,tasks:[{api_no:q.ids[0],api_title:q.title,api_state:2}]};
  const intent={kind:'normal',area:'2-2',target:'B',node:'B',code:'Bd5',id:1};
  h.find(h.render(),node=>node.type?.name==='QuestSection').props.onOpenChange(true);
  h.render({navigationIntent:intent});
  h.effects.filter(item=>String(item.fn).includes('handledNavigation.current===intent.id')).at(-1).fn();
  h.render({navigationIntent:intent});
  assert.equal(h.get('area'),'2-2');assert.equal(h.get('target'),'B');assert.equal(h.get('questFocusOpen'),false);
  assert.deepEqual(h.get('selectedQuests'),['Bd5']);
  assert.equal(h.calls.fleet+h.calls.equipment,0,'navigation never performs a game operation');
});

test('switching between regular and task routes changes target and restores each route draft',()=>{
  const h=harness(),plans=require('../../src/domain/routes/route_plans');
  h.set('area','2-2');h.set('target','boss');h.set('phase','');
  const regular=plans.recommendedOptions('2-2','boss').find(o=>!o.fallback);
  const task=plans.recommendedOptions('2-2','B').find(o=>o.id==='2-2-transport-carriers');
  const initial=[{...W.entry(h.store,2),preselected:true,preselectionComplete:false},null,null,null,null,null];
  h.set('mapRoute',regular.key);h.set('slots',initial);
  const select=key=>{let tree=h.render();h.find(tree,n=>n.type?.name==='RoutePicker').props.onChange(key);
    h.render();h.effects.filter(item=>String(item.fn).includes('pendingRouteTarget.current')).at(-1).fn();return h.render();};
  let tree=select(task.key);assert.equal(h.get('target'),'B');assert.equal(h.get('mapRoute'),task.key);
  assert.deepEqual(h.get('slots'),initial);assert(h.find(tree,n=>n.type?.name==='RoutePicker').props.options.some(o=>o.key===regular.key));
  const changed=[{...W.entry(h.store,1),preselected:true,preselectionComplete:false},null,null,null,null,null];
  h.set('slots',changed);tree=select(regular.key);
  assert.equal(h.get('target'),'boss');assert.equal(h.get('mapRoute'),regular.key);assert.deepEqual(h.get('slots'),initial);
  tree=select(task.key);assert.equal(h.get('target'),'B');assert.equal(h.get('mapRoute'),task.key);assert.deepEqual(h.get('slots'),changed);
  assert.equal(h.calls.fleet+h.calls.equipment,0,'switching preselected drafts does not operate the game');
});

test('switching a completed regular route to a task route recalculates for its target',async()=>{
  const h=harness(),plans=require('../../src/domain/routes/route_plans'),queries=[];
  h.set('area','2-2');h.set('target','boss');h.set('phase','');
  const regular=plans.recommendedOptions('2-2','boss').find(o=>!o.fallback);
  const task=plans.recommendedOptions('2-2','B').find(o=>o.id==='2-2-transport-carriers');
  h.set('mapRoute',regular.key);h.set('slots',[W.entry(h.store,2),null,null,null,null,null]);
  h.service.recommendNormalFleet=args=>{queries.push(args);return {routeResults:[{...task,status:'notFound',chance:null}],recommendations:[]};};
  h.find(h.render(),n=>n.type?.name==='RoutePicker').props.onChange(task.key);
  h.render();h.effects.filter(item=>String(item.fn).includes('pendingRouteTarget.current')).at(-1).fn();
  for(let i=0;i<60&&!queries.length;i++)await new Promise(resolve=>setTimeout(resolve,10));
  assert.equal(queries.length,1);assert.equal(queries[0].target,'B');assert.equal(queries[0].routeKey,task.key);
  assert.equal(h.calls.fleet+h.calls.equipment,0,'recommendation does not operate the game');
});
test('2-2 transport routes omit conditional recovery guidance for a populated fleet',()=>{
  const h=harness('normal'),plans=require('../../src/domain/routes/route_plans');
  const area='2-2',target='B',slots=[1,2,3,4,5,6].map(id=>W.entry(h.store,id));
  h.set('area',area);h.set('target',target);h.set('phase','');h.set('slots',slots);
  for(const id of ['2-2-transport-carriers','2-2-transport-aviation-battleships']){
    const option=plans.recommendedOptions(area,target).find(row=>row.id===id);assert(option);
    h.set('mapRoute',option.key);
    const report=W.inspect(h.service,h.store,slots,{kind:'normal',fleet:1,area,target,phase:'',missionId:1,revision:0});
    assert(report.valid,report.error);h.set('report',report);
    const card=h.find(h.render(),node=>node.props.className==='paa-wb-route-status');assert(card);
    assert(!h.find(card,node=>node.props.className==='paa-resource-guidance'),id);
    assert(h.find(card,node=>node.props.className==='paa-wb-arrival'),id);
    assert(h.find(card,node=>node.props.className==='paa-wb-route-rule'),id);
    assert.equal(h.get('mapRoute'),option.key);
  }
  assert.equal(h.calls.fleet+h.calls.equipment,0);
});
test('resource selection changes to the multi-endpoint objective without executing or losing the draft',()=>{
  const h=harness(),plans=require('../../src/domain/routes/route_plans');
  h.set('area','2-4');h.set('target','boss');h.set('phase','');
  const item=plans.recommendedOptions('2-4','R1').find(row=>row.id==='2-4-resource-both');
  const initial=[{...W.entry(h.store,2),preselected:true,preselectionComplete:false},null,null,null,null,null];h.set('slots',initial);
  h.find(h.render(),node=>node.type?.name==='RoutePicker').props.onChange(item.key);
  h.render();h.effects.filter(effect=>String(effect.fn).includes('pendingRouteTarget.current')).at(-1).fn();const tree=h.render();
  assert.equal(h.get('target'),'R1');assert.equal(h.get('mapRoute'),item.key);assert.deepEqual(h.get('slots'),initial);
  const card=h.find(tree,node=>node.props.className==='paa-wb-route-status');assert(card);
  assert(!h.find(card,node=>node.props.className==='paa-resource-guidance'));
  assert.equal(h.calls.fleet+h.calls.equipment,0);
});
test('6-3 route card shows node outcomes and expands into the matching score bands',()=>{
  const h=harness('normal'),s=h.store,area='6-3',target='R1';
  s.const.$ships[1].api_stype=16;s.const.$ships[2].api_stype=3;s.info.basic.api_level=1;
  s.const.$shipTypes[16]={api_equip_type:{10:1}};
  for(const ship of Object.values(s.info.ships))ship.api_sakuteki=[100,100];
  s.const.$ships[1].api_maxeq=[6,0];s.info.ships[1].api_onslot=[6,0];
  s.const.$equips[700]={api_id:700,api_name:'紫雲',api_type:[0,0,10,10],api_saku:8};
  s.info.equips[70]={api_id:70,api_slotitem_id:700};s.info.ships[1].api_slot=[70,-1];
  const slots=[1,2,3,4,5,6].map(id=>W.entry(s,id));
  h.set('area',area);h.set('target',target);h.set('mapRoute','guide:6-3-resource-recon');h.set('slots',slots);
  const report=W.inspect(h.service,s,slots,{kind:'normal',fleet:1,area,target,phase:'',missionId:1,revision:0});
  assert(report.valid,report.error);h.set('report',report);
  const text=node=>typeof node==='string'?node:(node?.children||[]).map(text).join('');
  const card=()=>h.find(h.render(),n=>n.props.className==='paa-wb-route-status');
  let tree=card();
  assert.match(text(h.find(tree,n=>n.props.className==='paa-recon-summary')),/12\.52G 点 成功H 点 失败/);
  assert(!h.find(tree,n=>n.props.className==='paa-resource-guidance'));
  h.find(tree,n=>n.props.className==='paa-wb-arrival').props.onClick();
  tree=card();
  const details=h.find(tree,n=>n.props.className==='paa-wb-route-requirements');
  assert.equal(details.props['data-open'],true);
  const table=h.find(details,n=>n.type==='table'&&n.props['aria-label']==='航空侦察分歧');
  assert(table);
  const current=table.children[1].children.flatMap(row=>row.children.filter(cell=>cell.props['aria-current']==='true').map(text));
  assert.deepEqual(current,['≈ x < 16','≈ 12 ≤ x < 19.2']);
  const scroll=h.find(details,n=>n.props.className==='paa-wb-route-rules-scroll');
  const recon=h.find(scroll,n=>n.props.className==='paa-recon-details');
  assert(h.find(recon,n=>n===table));
  assert(!h.find(recon,n=>n.props.className==='paa-resource-guidance'),'recon details do not contain resource guidance');
  assert(!h.find(recon,n=>n.props.className==='paa-wb-rule-legend'));
  const title=scroll.children[scroll.children.indexOf(recon)+1];
  assert.equal(title.type,'h4');assert.equal(text(title),'详细带路规则');
  assert(h.find(details,n=>n.props.className==='paa-wb-route-rule'),'navigation checks remain available');
  h.set('slots',[]);tree=card();
  assert(!text(h.find(tree,n=>n.props.className==='paa-recon-summary')).includes('12.52'));
});
test('5-2 training routes retain route details without training guidance',()=>{
  const h=harness(),plans=require('../../src/domain/routes/route_plans');
  h.set('area','5-2');h.set('target','C');h.set('phase','');
  for(const id of ['5-2-training-barrage','5-2-training-submarine']){
    const option=plans.recommendedOptions('5-2','C').find(row=>row.id===id);assert(option);
    h.set('mapRoute',option.key);
    const tree=h.render(),card=h.find(tree,node=>node.props.className==='paa-wb-route-status');
    assert(card);assert(!h.find(card,node=>node.props.className==='paa-training-guidance'),id);
    assert(h.find(card,node=>node.props.className==='paa-wb-arrival'),id);
    assert(h.find(card,node=>node.props.className==='paa-wb-route-rule'),id);
    assert.equal(h.get('mapRoute'),option.key);
  }
  assert.equal(h.calls.fleet+h.calls.equipment,0);
});
test('5-2 one-click training keeps a manually selected flagship in position',async()=>{
  const h=harness(),plans=require('../../src/domain/routes/route_plans'),queries=[];
  h.set('area','5-2');h.set('target','C');h.set('phase','');
  h.set('mapRoute',plans.recommendedOptions('5-2','C').find(row=>row.id==='5-2-training-barrage').key);
  h.set('slots',[{...W.entry(h.store,2),pin:true,preselected:true,preselectionComplete:false},null,null,null,null,null]);
  h.service.recommendNormalFleet=args=>{queries.push(args);return {routeResults:[],recommendations:[],reason:'fixture'};};
  await h.find(h.render(),node=>node.props.className==='paa-wb-complete').props.onClick();
  assert.equal(queries.length,1);assert.equal(queries[0].target,'C');
  assert.equal(queries[0].heldSlots[0].id,2);assert.notEqual(queries[0].heldSlots[0].holdPosition,false);
  assert.equal(h.get('slots')[0].id,2);assert.equal(h.calls.fleet+h.calls.equipment,0);
});

test('5-3 one-click holds the selected flagship in the search and optimizes the escort order',async()=>{
  const h=harness(),routeKey='guide:5-3-01';
  h.set('area','5-3');h.set('mapRoute',routeKey);
  const slots=[{...W.entry(h.store,2),pin:true},null,{...W.entry(h.store,3),pin:true},null,null,null];
  h.set('slots',slots);
  let query;
  h.service.recommendNormalFleet=args=>{
    query=args;
    const scheme=W.scheme([1,4,3,2,5,6].map(id=>W.entry(h.store,id)),1);
    const {holdDraftEquipment}=require('../../src/recommendation/context');
    return {recommendations:[{routeKey,scheme:holdDraftEquipment(h.store,scheme,args.heldSlots)}]};
  };
  await h.find(h.render(),node=>node.props.className==='paa-wb-complete').props.onClick();
  assert.equal(h.get('error'),'');
  assert.deepEqual(query.fixedShipIds,[2,3]);assert.equal(query.questCodes,undefined);
  assert.notEqual(query.heldSlots[0].holdPosition,false);
  assert.equal(query.heldSlots[2].holdPosition,false);
  assert.deepEqual(h.get('slots').map(s=>s.id),[2,1,4,3,5,6]);
});

test('5-3 holding only flagship equipment leaves its hull free to move',async()=>{
  const h=harness();h.set('area','5-3');h.set('mapRoute','guide:5-3-01');
  h.set('slots',[{...W.entry(h.store,2),slots:[-1,-1],keep:{0:true}},null,null,null,null,null]);
  let query;
  h.service.recommendNormalFleet=args=>{query=args;return {recommendations:[],reason:'fixture'};};
  await h.find(h.render(),node=>node.props.className==='paa-wb-complete').props.onClick();
  assert.equal(query.heldSlots[0].holdPosition,false);
  assert.deepEqual(query.heldSlots[0].keep,{0:true});
});

test('overview task navigation selects expedition and ignores stale tasks',()=>{
  const h=harness('expedition'),q=require('../../data/quests/requirements.json').quests.find(row=>row.code==='Dw2');
  h.store.questState={known:true,tasks:[{api_no:q.ids[0],api_title:q.title,api_state:2}]};
  h.set('slots',[W.entry(h.store,2),null,null,null,null,null]);
  const intent={kind:'expedition',missionId:38,code:'Dw2',id:1};
  h.find(h.render(),node=>node.type?.name==='QuestSection').props.onOpenChange(true);
  h.render({navigationIntent:intent});h.effects.filter(item=>String(item.fn).includes('handledNavigation.current===intent.id')).at(-1).fn();
  const tree=h.render({navigationIntent:intent});
  assert.equal(h.get('missionId'),38);assert.deepEqual(h.get('selectedQuests'),['Dw2']);assert(h.get('slots').every(row=>!row));
  const section=h.find(tree,node=>node.type?.name==='QuestSection');assert.equal(section.props.open,false);
  section.props.onOpenChange(true);
  h.store.questState={known:true,tasks:[]};const stale={...intent,id:2,missionId:37};
  h.render({navigationIntent:stale});h.effects.filter(item=>String(item.fn).includes('handledNavigation.current===intent.id')).at(-1).fn();
  assert.equal(h.get('missionId'),38);assert.match(h.get('error'),/任务已变化或未同步/);
  assert.equal(h.find(h.render(),node=>node.type?.name==='QuestSection').props.open,true,'failed validation leaves task focus unchanged');
});

test('task map navigation retains previously selected quests related to the destination',()=>{
  const h=harness(),catalog=require('../../data/quests/requirements.json').quests;
  const live=code=>{const q=catalog.find(row=>row.code===code);return {api_no:q.ids[0],api_title:q.title,api_state:2};};
  h.store.questState={known:true,tasks:['B201','B210','B2'].map(live)};
  h.set('area','1-1');h.set('target','boss');h.set('phase','');
  h.set('selectedQuests',['B201','B2']);h.set('slots',[W.entry(h.store,2),null,null,null,null,null]);
  const navigate=intent=>{const props={navigationIntent:intent};h.render(props);
    h.effects.filter(item=>String(item.fn).includes('handledNavigation.current===intent.id')).at(-1).fn();return h.render(props);};
  let tree=navigate({kind:'normal',area:'1-2',target:'boss',code:'B210',id:1});
  assert.equal(h.get('area'),'1-2');assert.deepEqual(h.get('selectedQuests'),['B201','B210']);
  assert(h.get('slots').every(row=>!row),'changing maps clears the old fleet draft');
  assert.deepEqual(h.find(tree,node=>node.type?.name==='QuestSection').props.selectedQuests,['B201','B210']);
  tree=navigate({kind:'normal',area:'1-1',target:'boss',code:'B201',id:2});
  assert.deepEqual(h.get('selectedQuests'),['B201','B210'],'selected quests remain if both apply to the next map');
  assert.deepEqual(h.find(tree,node=>node.type?.name==='QuestSection').props.selectedQuests,['B201','B210']);
  assert.equal(h.calls.fleet+h.calls.equipment,0,'navigation does not recommend or perform game operations');
});

test('generic task navigation keeps its current destination and draft',()=>{
  const h=harness(),q=require('../../data/quests/requirements.json').quests.find(row=>row.code==='B1');
  h.store.questState={known:true,tasks:[{api_no:q.ids[0],api_title:q.title,api_state:2}]};
  const slots=[W.entry(h.store,2),null,null,null,null,null];h.set('slots',slots);
  const intent={kind:'normal',area:null,target:null,code:'B1',id:1};
  h.find(h.render(),node=>node.type?.name==='QuestSection').props.onOpenChange(true);
  h.render({navigationIntent:intent});h.effects.filter(item=>String(item.fn).includes('handledNavigation.current===intent.id')).at(-1).fn();
  h.render({navigationIntent:intent});
  assert.equal(h.get('area'),'3-5');assert.deepEqual(h.get('slots'),slots);assert.deepEqual(h.get('selectedQuests'),['B1']);assert.equal(h.get('questFocusOpen'),false);
});

test('left-side calculation also covers related tasks',()=>{
  for(const kind of ['normal','expedition']){
    const h=harness(kind);h.set('slots',[W.entry(h.store,2),null,null,null,null,null]);
    h.set('working',true);h.set('activity','complete');
    const tree=h.render(),left=h.find(tree,n=>n.props.className==='paa-wb-left');
    const tasks=h.find(left,n=>n.type?.name==='QuestSection');
    const result=h.find(left,n=>n.props['data-result-region']===(kind==='normal'?'route':'expedition'));
    const veil=h.find(left,n=>n.props.className==='paa-wb-calculating paa-wb-shared-calculation');
    assert(tasks&&result&&veil,kind);
    assert.equal(left.children.at(-1),tasks,'related tasks retain their layout and focus behavior');
    assert.equal(result.props['aria-busy'],true);assert.equal(veil.props.role,'status');
    assert.equal(tasks.props.calculating,true,'the shared veil also disables task controls');
    if(kind==='expedition'){
      const content=h.find(result,n=>n.props.className==='paa-wb-calculation-content');
      assert.equal(content.props['aria-hidden'],undefined,'expedition time and status stay visible');
      assert.equal(content.props.inert,'','the previous result cannot be edited');
      const goal=h.find(left,n=>n.props.className==='paa-exp-goal-field');
      assert(goal.children[0].children[1].children.every(button=>button.props.disabled),'goal choices are disabled during calculation');
      assert.equal(h.find(left,n=>n.type?.name==='AreaPicker').props.disabled,true);
    }
    const regionNode={getClientRects:()=>[1],getBoundingClientRect:()=>({top:120,left:30,right:330,width:300})};
    const outcomeNode={getClientRects:()=>[1],getBoundingClientRect:()=>({top:160,left:30,right:330,width:300})};
    const taskNode={getBoundingClientRect:()=>({top:420,bottom:480,left:30,right:330,width:300})};
    const root={clientTop:1,clientLeft:1,getBoundingClientRect:()=>({top:20,left:10}),
      querySelector:selector=>selector.includes('data-result-region')?regionNode:selector==='.paa-exp-outcome'?outcomeNode:taskNode,
      ownerDocument:{defaultView:{addEventListener(){},removeEventListener(){}}}};
    const overlay={style:{},offsetParent:root};left.props.ref.current=root;veil.props.ref.current=overlay;
    const effect=h.effects.filter(item=>String(item.fn).includes('veil.offsetParent')).at(-1);
    const cleanup=effect.fn();
    assert.deepEqual(overlay.style,{top:kind==='expedition'?'139px':'99px',left:'19px',width:'300px',height:kind==='expedition'?'320px':'360px'},
      'one overlay reaches from the result, starting at expedition departure conditions, to the bottom of the task panel');
    cleanup();left.props.ref.current=null;veil.props.ref.current=null;
    h.set('working',false);h.set('activity','');h.set('slots',[]);
    assert.equal(h.find(h.render(),n=>n.type?.name==='QuestSection').props.calculating,false);
  }
});

test('selected task codes reach both workbench searches and reset on destination changes',async()=>{
  const catalog=require('../../data/quests/requirements.json').quests;
  for(const kind of ['normal','expedition']){
    const h=harness(kind),quest=kind==='normal'?catalog.find(q=>q.code==='B48'):catalog.find(q=>q.code==='D1');
    h.store.questState={known:true,complete:false,tasks:[{api_no:quest.ids[0],api_title:quest.title,api_state:2}]};h.set('questState',h.store.questState);
    if(kind==='normal')h.set('area','1-5');
    const section=()=>h.find(h.render(),n=>n.type?.name==='QuestSection');
    section().props.onToggleQuest(quest.code);assert.deepEqual(h.get('selectedQuests'),[quest.code]);
    let args;
    h.service[kind==='normal'?'recommendNormalFleet':'recommendExpeditionFleet']=query=>{args=query;throw Error('测试结束');};
    await h.find(h.render(),n=>n.props.className==='paa-wb-complete').props.onClick();
    assert.deepEqual(args.questCodes,[quest.code]);
    h.find(h.render(),n=>n.type?.name==='AreaPicker').props.onChange(kind==='normal'?'1-1':2);
    assert.deepEqual(h.get('selectedQuests'),[]);
  }
});

test('sortie and expedition guard the quest selection used by completion before applying',async()=>{
 const catalog=require('../../data/quests/requirements.json').quests;
 for(const kind of ['normal','expedition']){
  const h=harness(kind),quest=catalog.find(q=>q.code===(kind==='normal'?'B48':'D1'));
  h.store.questState={known:true,complete:true,tasks:[{api_no:quest.ids[0],api_category:kind==='normal'?2:4,api_title:quest.title,api_state:1}]};h.set('questState',h.store.questState);
  if(kind==='normal')h.set('area','1-5');
  h.find(h.render(),n=>n.type?.name==='QuestSection').props.onToggleQuest(quest.code);
  if(kind==='normal'){
   const route=require('../../src/domain/routes/route_plans').recommendedOptions('1-5').find(option=>!option.fallback);
   h.service.recommendNormalFleet=()=>({recommendations:[{routeKey:route.key,scheme:W.scheme([W.entry(h.store,2)],1)}]});
  }else h.service.recommendExpeditionFleet=()=>({recommendations:[{scheme:W.scheme([W.entry(h.store,2)],2)}]});
  await h.find(h.render(),n=>n.props.className==='paa-wb-complete').props.onClick();
  assert.deepEqual(h.get('completedQuests').map(task=>task.code),[quest.code],kind);
  let applied=0;const apply=()=>h.find(h.render({onApply:()=>applied++}),n=>n.props.className==='paa-primary paa-wb-apply');
  assert.equal(apply().props.disabled,false,kind);apply().props.onClick();
  assert.equal(applied,0,kind);assert.match(h.get('error'),/还未接取预选任务/);assert(h.get('error').includes(quest.title));
  h.store.questState.tasks[0].api_state=2;apply().props.onClick();assert.equal(applied,1,kind);assert.equal(h.get('error'),'');
 }
});

test('sortie guards a quest selected after completing a manually preselected ship',async()=>{
  const h=harness(),quest=require('../../data/quests/requirements.json').quests.find(q=>q.code==='B48');
  h.set('area','1-5');h.store.questState={known:true,complete:true,tasks:[{api_no:quest.ids[0],api_category:2,api_title:quest.title,api_state:1}]};
  h.set('questState',h.store.questState);
  h.find(h.render(),n=>n.props.className==='paa-wb-empty').props.onClick();
  const list=h.find(h.render(),n=>n.props.className==='paa-wb-popup-list');
  await list.children.find(node=>node?.type==='button'&&node.props.key===2).props.onClick();
  assert(h.get('slots')[0].preselected);
  const route=require('../../src/domain/routes/route_plans').recommendedOptions('1-5').find(option=>!option.fallback);
  h.service.recommendNormalFleet=()=>({recommendations:[{routeKey:route.key,scheme:W.scheme([W.entry(h.store,2)],1)}]});
  await h.find(h.render(),n=>n.props.className==='paa-wb-complete').props.onClick();
  h.find(h.render(),n=>n.type?.name==='QuestSection').props.onToggleQuest(quest.code);
  assert.deepEqual(h.get('completedQuests'),[]);
  let applied=0;const apply=()=>h.find(h.render({onApply:()=>applied++}),n=>n.props.className==='paa-primary paa-wb-apply');
  assert.equal(apply().props.disabled,false);apply().props.onClick();assert.equal(applied,0);assert.match(h.get('error'),/还未接取预选任务/);
  h.store.questState.tasks[0].api_state=2;apply().props.onClick();assert.equal(applied,1);
});

test('expedition guards selected quests after manually selecting a draft',async()=>{
  const catalog=require('../../data/quests/requirements.json').quests;
  for(const kind of ['expedition']){
    const h=harness(kind),quest=catalog.find(q=>q.code===(kind==='normal'?'B48':'D1'));
    if(kind==='normal')h.set('area','1-5');
    h.store.questState={known:true,complete:true,tasks:[{api_no:quest.ids[0],api_category:kind==='normal'?2:4,api_title:quest.title,api_state:1}]};
    h.set('questState',h.store.questState);
    h.find(h.render(),n=>n.type?.name==='QuestSection').props.onToggleQuest(quest.code);
    h.find(h.render(),n=>n.props.className==='paa-wb-empty').props.onClick();
    const list=h.find(h.render(),n=>n.props.className==='paa-wb-popup-list');
    await list.children.find(node=>node?.type==='button'&&node.props.key===2).props.onClick();
    assert.equal(h.get('slots')[0].id,2,kind);assert.deepEqual(h.get('completedQuests'),[],kind);
    await h.inspectDraft();
    let applied=0;const apply=()=>h.find(h.render({onApply:()=>applied++}),n=>n.props.className==='paa-primary paa-wb-apply');
    assert.equal(apply().props.disabled,false,kind);apply().props.onClick();
    assert.equal(applied,0,kind);assert.match(h.get('error'),/还未接取预选任务/);
    h.store.questState.tasks[0].api_state=2;apply().props.onClick();assert.equal(applied,1,kind);
  }
});

test('sortie and expedition guard selected quests after importing a fleet without completion',async()=>{
  const catalog=require('../../data/quests/requirements.json').quests;
  for(const kind of ['normal','expedition']){
    const h=harness(kind),quest=catalog.find(q=>q.code===(kind==='normal'?'B48':'D1'));
    if(kind==='normal')h.set('area','1-5');
    h.store.info.fleets[2].api_ship=[2,3,-1,-1,-1,-1];
    h.store.questState={known:true,complete:true,tasks:[{api_no:quest.ids[0],api_category:kind==='normal'?2:4,api_title:quest.title,api_state:1}]};
    h.set('questState',h.store.questState);
    const section=()=>h.find(h.render(),n=>n.type?.name==='QuestSection');
    section().props.onToggleQuest(quest.code);
    h.find(h.render(),n=>n.type?.name==='FleetImportPicker').props.onImport(3);
    assert.deepEqual(h.get('completedQuests'),[],kind);
    let applied=0;const apply=()=>h.find(h.render({onApply:()=>applied++}),n=>n.props.className==='paa-primary paa-wb-apply');
    assert.equal(apply().props.disabled,false,kind);apply().props.onClick();
    assert.equal(applied,0,kind);assert.match(h.get('error'),/还未接取预选任务/);assert(h.get('error').includes(quest.title));
    h.store.questState.tasks[0].api_state=2;apply().props.onClick();assert.equal(applied,1,kind);
    section().props.onToggleQuest(quest.code);section().props.onToggleQuest(quest.code);
    h.store.questState.tasks[0].api_state=1;apply().props.onClick();
    assert.equal(applied,1,`${kind}: reselected quest is still guarded`);
    assert.match(h.get('error'),/还未接取预选任务/);
    h.store.questState={known:true,complete:false,tasks:[]};apply().props.onClick();
    assert.equal(applied,1,`${kind}: partial state is not acceptance`);assert.match(h.get('error'),/状态尚未同步/);
    h.store.questState={known:true,complete:true,tasks:[]};h.set('questState',h.store.questState);
    h.render();h.effects.filter(e=>String(e.fn).includes('unclaimedQuests(selectedQuests,questState)')).at(-1).fn();
    assert.deepEqual(h.get('selectedQuests'),[quest.code],`${kind}: synchronization effect preserves the missing selection`);
    apply().props.onClick();assert.equal(applied,1,`${kind}: absence from a complete list is not proof of a claim`);assert.match(h.get('error'),/状态尚未同步/);
    h.store.questState={known:true,complete:false,tasks:[],claimedTaskIds:[quest.ids[0]]};apply().props.onClick();
    assert.equal(applied,2,`${kind}: an observed claim no longer blocks application`);
  }
});

test('a selected task that disappears blocks search and can still be cleared',async()=>{
  const h=harness(),quest=require('../fixtures/quests/2026-halloween.json').quests.find(q=>q.code==='2610B1');
  h.set('area','1-3');h.store.questState={known:true,tasks:[{api_no:quest.ids[0],api_title:quest.title,api_state:2}]};
  h.set('questState',h.store.questState);
  const section=()=>h.find(h.render(),n=>n.type?.name==='QuestSection');
  section().props.onToggleQuest(quest.code);h.store.questState={known:true,tasks:[]};
  await h.find(h.render(),n=>n.props.className==='paa-wb-complete').props.onClick();
  assert.equal(h.calls.fleet,0);assert.match(h.get('error'),/任务已变化或未同步/);
  section().props.onClearQuests();assert.deepEqual(h.get('selectedQuests'),[]);assert.equal(h.get('error'),'');
});

test('a uniquely identified claimed one-time quest is removed and cannot block immediate completion',async()=>{
  for(const kind of ['normal','expedition']){
    const h=harness(kind),quest=require('../../data/quests/requirements.json').quests.find(q=>q.code===(kind==='normal'?'B48':'D1'));
    if(kind==='normal')h.set('area','1-5');
    h.set('selectedQuests',[quest.code]);h.store.questState={known:true,complete:false,tasks:[],claimedTaskIds:[quest.ids[0]]};
    h.set('questState',h.store.questState);let args;
    h.service[kind==='normal'?'recommendNormalFleet':'recommendExpeditionFleet']=query=>{args=query;throw Error('测试结束');};
    await h.find(h.render(),n=>n.props.className==='paa-wb-complete').props.onClick();
    assert(args,kind);assert.equal(args.questCodes,undefined);
    const effect=h.effects.filter(e=>String(e.fn).includes('unclaimedQuests(selectedQuests,questState)')).at(-1);effect.fn();
    assert.deepEqual(h.get('selectedQuests'),[]);
  }
});

test('historical periodic quest claims preserve selections and block completion and application until synchronized',async()=>{
  const catalog=require('../../data/quests/requirements.json').quests;
  for(const kind of ['normal','expedition']){
    const h=harness(kind),quest=catalog.find(q=>q.code===(kind==='normal'?'Bd5':'Dw2'));
    if(kind==='normal')h.set('area','2-2');else h.set('missionId',38);
    h.store.info.fleets[2].api_ship=[2,3,-1,-1,-1,-1];
    h.store.questState={known:true,complete:true,tasks:[],claimedTaskIds:[quest.ids[0]]};
    h.set('questState',h.store.questState);h.set('selectedQuests',[quest.code]);
    h.find(h.render(),n=>n.type?.name==='FleetImportPicker').props.onImport(3);
    h.render();h.effects.filter(e=>String(e.fn).includes('unclaimedQuests(selectedQuests,questState)')).at(-1).fn();
    assert.deepEqual(h.get('selectedQuests'),[quest.code],`${kind}: historical claim must not erase a recurring selection`);
    let applied=0;const apply=()=>h.find(h.render({onApply:()=>applied++}),n=>n.props.className==='paa-primary paa-wb-apply');
    assert.equal(apply().props.disabled,false,kind);apply().props.onClick();
    assert.equal(applied,0,kind);assert.match(h.get('error'),/状态尚未同步/);
    let searches=0;h.service[kind==='normal'?'recommendNormalFleet':'recommendExpeditionFleet']=()=>{searches++;};
    await h.find(h.render(),n=>n.props.className==='paa-wb-complete').props.onClick();
    assert.equal(searches,0,kind);assert.match(h.get('error'),/任务已变化或未同步/);
    assert.deepEqual(h.get('selectedQuests'),[quest.code],kind);
    h.store.questState={known:true,complete:true,claimedTaskIds:[quest.ids[0]],tasks:[{api_no:quest.ids[0],api_category:kind==='normal'?2:4,api_title:quest.title,api_state:2}]};
    apply().props.onClick();assert.equal(applied,1,`${kind}: the current accepted row takes precedence over historical claims`);
  }
});

test('a selected achieved quest remains active until its reward is claimed',async()=>{
  for(const kind of ['normal','expedition']){
    const h=harness(kind),quest=kind==='normal'?require('../../data/quests/requirements.json').quests.find(q=>q.code==='B48'):
      require('../../data/quests/requirements.json').quests.find(q=>q.code==='D1');
    if(kind==='normal')h.set('area','1-5');
    h.set('selectedQuests',[quest.code]);h.store.questState={known:true,complete:true,tasks:[{api_no:quest.ids[0],api_title:quest.title,api_state:3}]};
    h.set('questState',h.store.questState);let args;
    h.service[kind==='normal'?'recommendNormalFleet':'recommendExpeditionFleet']=query=>{args=query;throw Error('测试结束');};
    await h.find(h.render(),n=>n.props.className==='paa-wb-complete').props.onClick();assert.deepEqual(args.questCodes,[quest.code]);
    const effect=h.effects.filter(e=>String(e.fn).includes('unclaimedQuests(selectedQuests,questState)')).at(-1);effect.fn();
    assert.deepEqual(h.get('selectedQuests'),[quest.code]);
  }
});

test('task observations refresh on resume without running route inspection or changing draft revision',()=>{
  const h=harness(),revision=h.get('revision'),oldInterval=global.setInterval,oldClear=global.clearInterval;
  const callbacks=[];global.setInterval=fn=>{callbacks.push(fn);return 1;};global.clearInterval=()=>{};
  try{
    const poll=h.effects.find(e=>String(e.fn).includes('setQuestState(previous=>'));
    h.store.questState={known:true,tasks:[{api_no:201,api_state:1}]};
    const cleanup=poll.fn();
    assert.equal(h.get('questState'),h.store.questState,'resuming the page must not wait for the first poll');
    h.store.questState={known:true,tasks:[{api_no:201,api_state:2}]};callbacks[0]();
    assert.equal(h.get('questState'),h.store.questState);
    assert.equal(h.get('revision'),revision);assert.equal(h.calls.fleet+h.calls.equipment,0);
    cleanup();
  }finally{global.setInterval=oldInterval;global.clearInterval=oldClear;}
});

test('5-5 expanded S panel follows a cleared mapinfo replacement and monthly reset without replacing the draft',async()=>{
  const h=harness(),oldInterval=global.setInterval,oldClear=global.clearInterval,callbacks=[];
  global.setInterval=fn=>{callbacks.push(fn);return 1;};global.clearInterval=()=>{};
  let cleanup;
  try{
    const clear={api_id:55,api_cleared:1,api_gauge_type:1,api_gauge_num:1};
    h.store.airbaseSync={complete:true};h.store.info.basic.api_level=120;
    h.store.info.maps={11:{api_id:11},55:{...clear,api_required_defeat_count:5,api_defeat_count:4}};
    h.set('area','5-5');h.set('mapRoute','guide:5-5-01');h.set('nodeId','S');h.set('mapExpanded',true);
    const slots=[W.entry(h.store,2)];h.set('slots',slots);h.set('mapFormationIndex',4);
    const panel=()=>h.find(h.render(),n=>n.props.className==='paa-map-formations');
    const labels=()=>h.find(panel(),n=>n.props.role==='tablist').children.map(n=>n.children[0]);
    assert.deepEqual(labels(),['1','2','3','4','5']);
    cleanup=h.effects.filter(e=>String(e.fn).includes('const next=getStore()')).at(-1).fn();
    h.store.info.maps[55]=clear;callbacks.at(-1)();
    assert.equal(h.get('mapFormationIndex'),0);assert.equal(h.get('nodeId'),'S');
    assert.deepEqual(labels(),['6','7','8']);
    assert.match(h.find(panel(),n=>n.props.className==='paa-map-formation-sample').children[0],/459\/1643/);
    assert.equal((await h.inspectDraft()).route.encounterStage,'after');
    Object.assign(clear,{api_required_defeat_count:5,api_defeat_count:0});callbacks.at(-1)();
    assert.deepEqual(labels(),['1','2','3','4','5']);
    assert.equal((await h.inspectDraft()).route.encounterStage,'before');
    assert.equal(h.get('slots'),slots);assert.equal(h.calls.fleet,0);assert.equal(h.calls.equipment,0);
  }finally{cleanup?.();global.setInterval=oldInterval;global.clearInterval=oldClear;}
});

test('7-2 recognizes a synchronized counterless replacement and its reset without touching the selected route or draft',async()=>{
  const h=harness(),oldInterval=global.setInterval,oldClear=global.clearInterval,callbacks=[];
  global.setInterval=fn=>{callbacks.push(fn);return 1;};global.clearInterval=()=>{};
  let cleanup;
  try{
    const clear={api_id:72,api_cleared:1,api_gauge_type:1,api_gauge_num:1};
    h.store.airbaseSync={complete:true};
    h.store.info.maps={11:{api_id:11},72:{...clear,api_gauge_num:2,api_required_defeat_count:4,api_defeat_count:3}};
    h.set('area','7-2');h.set('mapRoute','guide:7-2-06');
    const slots=[W.entry(h.store,2)];h.set('slots',slots);h.render();
    cleanup=h.effects.filter(e=>String(e.fn).includes('const next=getStore()')).at(-1).fn();
    h.store.info.maps[72]=clear;h.store.airbaseSync.complete=false;callbacks.at(-1)();
    const pending=h.get('progressRevision');
    h.store.airbaseSync.complete=true;callbacks.at(-1)();
    assert(h.get('progressRevision')>pending);
    assert.equal((await h.inspectDraft()).route.encounterStage,'after');
    Object.assign(clear,{api_required_defeat_count:3,api_defeat_count:0});callbacks.at(-1)();
    assert.equal((await h.inspectDraft()).route.encounterStage,'notCleared');
    assert.equal(h.get('mapRoute'),'guide:7-2-06');assert.equal(h.get('slots'),slots);
    assert.equal(h.calls.fleet+h.calls.equipment,0);
  }finally{cleanup?.();global.setInterval=oldInterval;global.clearInterval=oldClear;}
});

test('gauge progress is reflected in the route and boss only after explicit inspection',async()=>{
  const h=harness(),oldInterval=global.setInterval,oldClear=global.clearInterval,callbacks=[];
  global.setInterval=fn=>{callbacks.push(fn);return 1;};global.clearInterval=()=>{};
  try{
    h.store.info.maps={45:{api_gauge_type:1,api_required_defeat_count:5,api_defeat_count:0}};
    h.set('area','4-5');const slots=[W.entry(h.store,2)];h.set('slots',slots);
    h.set('mapRoute',W.mapOverview('4-5').options[0].key);
    const settings={kind:'normal',fleet:1,area:'4-5',target:'boss',phase:'',missionId:1,revision:0};
    h.set('report',W.inspect(h.service,h.store,slots,settings));h.render();
    assert.equal(h.get('report').route.encounterStage,'before');
    const poll=h.effects.filter(e=>String(e.fn).includes('const next=getStore()')).at(-1),cleanup=poll.fn();
    h.store.info.maps[45].api_defeat_count=4;callbacks.at(-1)();
    assert.equal(h.get('revision'),0,'a game update must not start route analysis');
    h.set('revision',1);
    h.render();let inspect=h.inspectionEffect();
    let stop=inspect.fn();await new Promise(resolve=>setTimeout(resolve,110));stop?.();
    assert.equal(h.get('report').route.encounterStage,'final');
    assert.equal(W.displayBossFlagship(h.get('report').profile,'T').enemies[0].apiId,1613);
    h.store.info.maps[45].api_defeat_count=5;callbacks.at(-1)();
    assert.equal(h.get('revision'),1);h.set('revision',2);
    h.render();inspect=h.inspectionEffect();
    stop=inspect.fn();await new Promise(resolve=>setTimeout(resolve,110));stop?.();
    assert.equal(h.get('report').route.encounterStage,'after');
    assert.deepEqual(h.get('slots').map(ship=>ship.id),[2]);cleanup();
  }finally{global.setInterval=oldInterval;global.clearInterval=oldClear;}
});

test('task page synchronization does not invalidate fleet previews or recommendation snapshots',()=>{
  const {businessState,fingerprint}=require('../../src/application/snapshots');
  const state=fixture(),before=fingerprint(state),snapshot=JSON.stringify(businessState(state));
  state.questState={known:true,tasks:[{api_no:201,api_state:1}]};
  assert.equal(fingerprint(state),before);assert.equal(JSON.stringify(businessState(state)),snapshot);
  state.questState={known:true,tasks:[{api_no:201,api_state:2}]};
  assert.equal(fingerprint(state),before);assert.equal(JSON.stringify(businessState(state)),snapshot);
});

test('expedition uses success as its initial goal and borrowing changes preserve drafts',()=>{
  const h=harness('expedition',{allowEquipmentBorrowing:true,defaultGoal:'success'});
  assert.equal(h.get('goal'),'success');
  const slots=[W.entry(h.store,2),null,null,null,null,null];h.set('slots',slots);
  h.render({automaticFilters:{allowEquipmentBorrowing:false}});
  assert.equal(h.get('goal'),'success');assert.deepEqual(h.get('slots'),slots);
  assert.equal(h.calls.fleet+h.calls.equipment,0);
});

test('expedition completion loads the closest reference draft instead of throwing an empty-result error',async()=>{
  const h=harness('expedition');h.set('missionId',113);
  h.service.recommendExpeditionFleet=()=>({recommendations:[],reason:'未找到达标方案',
    closestRecommendation:{status:'closest',departureReady:false,scheme:W.scheme([W.entry(h.store,2)],2),evaluation:{eligible:false}}});
  const before=JSON.stringify(h.store);
  await h.find(h.render(),n=>n.props.className==='paa-wb-complete').props.onClick();
  assert.equal(h.get('slots').filter(Boolean)[0].id,2);assert.equal(h.get('error'),'');
  assert.equal(JSON.stringify(h.store),before);
  const dialog=h.find(h.render(),node=>node.props.className==='paa-wb-no-plan-dialog');
  assert(dialog);assert(h.find(dialog,node=>node.children.includes('本轮未找到达标的远征编成。')));
  assert(h.find(dialog,node=>node.children.includes('已显示最接近的参考编成，请检查任务及未满足的出航条件。')));
  h.find(dialog,node=>node.type==='button'&&node.children.includes('知道了')).props.onClick();
  assert(!h.find(h.render(),node=>node.props.className==='paa-wb-no-plan-dialog'));
  const checks=[{type:'totalFirepower',left:456,right:500,sat:false},{type:'totalAsw',left:251,right:280,sat:false}];
  const E=require('../../src/ui/expedition/expedition_model'),conditions=E.requirements({checks});
  assert.deepEqual(conditions.map(c=>c.deficit),[44,29]);
  const React={Fragment:'fragment',createElement:(type,props,...children)=>({type,props:props||{},children:children.flat()})};
  const view=require('../../src/ui/expedition/expedition_view')(React).overview({mission:{missionId:113},master:{},hasShips:true,
    expedition:{eligible:false,checks},rate:null});
  const shortfalls=h.find(view,n=>n.props['aria-label']==='未满足的出航条件');
  const text=n=>typeof n==='string'?n:(n?.children||[]).map(text).join('');
  assert(text(shortfalls).includes('差 44'));assert(text(shortfalls).includes('差 29'));
  assert(text(shortfalls).includes('尚未满足出航条件'));assert(text(view).includes('达标后净收益'));
});

test('expedition with no reference fleet shows a dismissible no-plan dialog without changing the draft',async()=>{
  const h=harness('expedition'),slots=[{...W.entry(h.store,2),pin:true},null,null,null,null,null];
  h.set('slots',slots);const before=JSON.stringify(h.get('slots'));
  h.service.recommendExpeditionFleet=()=>({recommendations:[],reason:'没有可用舰娘'});
  await h.find(h.render(),node=>node.props.className==='paa-wb-complete').props.onClick();
  const dialog=h.find(h.render(),node=>node.props.className==='paa-wb-no-plan-dialog');
  assert(dialog);assert(h.find(dialog,node=>node.children.includes('本轮未找到符合远征和当前条件的编成。')));
  assert.equal(h.get('error'),'没有可用舰娘');assert.equal(JSON.stringify(h.get('slots')),before);
  dialog.props.onCancel({preventDefault(){}});
  assert(!h.find(h.render(),node=>node.props.className==='paa-wb-no-plan-dialog'));
});

test('expedition completion works while its selected destination fleet is away',async()=>{
  const h=harness('expedition'),actual=require('../../src/recommendation/expedition');
  h.store.info.fleets[1]={api_ship:[8],api_mission:[1,1]};
  const before=JSON.stringify(h.store);
  h.service.recommendExpeditionFleet=args=>{
    const planning=require('../../src/domain/fleet/expedition_planning_store')(h.store,args.fleet);
    const result=actual.recommendExpeditionFleet(planning,args);
    return {...result,recommendations:result.recommendations.map(row=>({...row,planningOnly:true}))};
  };
  const tree=h.render({automaticOperations:false});
  await h.find(tree,n=>n.type==='button'&&n.props.className==='paa-wb-complete').props.onClick();
  assert(h.get('slots').some(Boolean));assert(h.get('slots').filter(Boolean).every(ship=>ship.id!==8));
  assert.equal(h.get('report').valid,true);assert.equal(h.get('report').expedition.fleetBusy,true);
  const view=h.render({automaticOperations:true}),apply=h.find(view,n=>n.props.className==='paa-primary paa-wb-apply');
  assert.equal(apply.props.disabled,true);assert.match(apply.props['data-tooltip'],/目标舰队正在远征/);
  const destination=h.find(view,n=>n.type?.name==='FleetTargetPicker'),away=destination.props.options.find(option=>option.value===2);
  assert.equal(away.disabled,false);assert.match(away.label,/远征中/);
  assert.equal(JSON.stringify(h.store),before);
});

test('a successful or obsolete expedition search does not open a no-plan dialog',async()=>{
  const h=harness('expedition');let finish;
  h.service.recommendExpeditionFleet=()=>({recommendations:[{scheme:W.scheme([W.entry(h.store,2)],2)}]});
  await h.find(h.render(),node=>node.props.className==='paa-wb-complete').props.onClick();
  assert(!h.find(h.render(),node=>node.props.className==='paa-wb-no-plan-dialog'));
  h.service.recommendExpeditionFleet=()=>new Promise(resolve=>{finish=resolve;});
  const pending=h.find(h.render(),node=>node.props.className==='paa-wb-complete').props.onClick();
  await new Promise(resolve=>setTimeout(resolve,30));
  h.find(h.render(),node=>node.type?.name==='AreaPicker').props.onChange(2);h.render();
  finish({recommendations:[],reason:'旧远征没有方案'});await pending;
  assert(!h.find(h.render(),node=>node.props.className==='paa-wb-no-plan-dialog'));
  assert.equal(h.get('error'),'');
});

test('switching expeditions resets the goal without starting a search',()=>{
  for(const manual of ['success','great']){
    const h=harness('expedition',{});
    h.set('goal',manual);h.set('slots',[W.entry(h.store,2),null,null,null,null,null]);
    const before=JSON.stringify(h.store),picker=()=>h.find(h.render(),n=>n.type?.name==='AreaPicker');
    picker().props.onChange('1');assert.equal(h.get('goal'),manual,'reselecting the same expedition preserves the manual goal');
    picker().props.onChange('2');assert.equal(h.get('missionId'),2);assert.equal(h.get('goal'),'success');
    assert(h.get('slots').every(s=>s===null));
    h.find(h.render({automaticFilters:{allowEquipmentBorrowing:false}}),n=>n.type?.name==='AreaPicker').props.onChange(3);
    assert.equal(h.get('goal'),'success');
    assert.equal(h.calls.fleet+h.calls.equipment,0);assert.equal(JSON.stringify(h.store),before);
  }
});

test('workbench unmount discards pending recommendations and places errors beside fleet actions',async()=>{
  const h=harness();let finish;
  h.service.listNormalMaps=()=>({maps:[]});
  const cleanup=h.effects.find(e=>String(e.fn).includes('alive.current=true')).fn();
  h.service.recommendNormalFleet=()=>new Promise(resolve=>{finish=resolve;});
  const tree=h.render(),pending=h.find(tree,n=>n.props.className==='paa-wb-complete').props.onClick();
  await new Promise(resolve=>setTimeout(resolve,30));assert(finish);
  cleanup();finish({recommendations:[{routeKey:'guide:3-5-01',scheme:W.scheme([W.entry(h.store,2)],1)}]});
  await pending;assert(h.get('slots').every(s=>s===null));assert.deepEqual(h.get('choices'),[]);
  h.set('error','装备资料已变化');
  const failed=h.render(),right=h.find(failed,n=>n.props.className==='paa-wb-right');
  assert(h.find(right,n=>n.props.role==='alert'&&n.children.includes('装备资料已变化')));
  assert(!h.find(failed,n=>n.props.className==='paa-wb-error'));
});

test('identical manual completion skips the worker and reopening can reuse the persistent result',async t=>{
  const fs=require('fs'),os=require('os'),path=require('path');
  const {RecommendationCache}=require('../../src/infrastructure/cache/recommendation_cache');
  const directory=fs.mkdtempSync(path.join(os.tmpdir(),'paa-ui-cache-'));
  t.after(()=>{assert(path.resolve(directory).startsWith(path.resolve(os.tmpdir())+path.sep));fs.rmSync(directory,{recursive:true,force:true});});
  const cache=new RecommendationCache(directory,{version:'test'}),h=harness(),calculate=h.service.recommendNormalFleet;
  const keys=[];let misses=0;
  h.service.recommendNormalFleet=args=>{
    const key=cache.key('recommendNormalFleet',h.store,args);keys.push(key);
    const hit=cache.read(key);if(hit)return hit.result;
    misses++;const result=calculate(args);cache.write(key,result);return result;
  };
  const before=JSON.stringify(h.store);
  let tree=h.render();await h.find(tree,n=>n.props.className==='paa-wb-complete').props.onClick();
  const draft=JSON.stringify(h.get('slots'));assert(h.get('slots').some(Boolean));
  tree=h.render();await h.find(tree,n=>n.props.className==='paa-wb-complete').props.onClick();
  assert.equal(keys.length,1,'same workbench skips dispatch');assert.equal(misses,1);
  const reopened=harness();reopened.service.recommendNormalFleet=h.service.recommendNormalFleet;
  await reopened.find(reopened.render(),n=>n.props.className==='paa-wb-complete').props.onClick();
  assert.equal(keys.length,2);assert.equal(keys[0],keys[1]);assert.equal(misses,1);
  assert.equal(JSON.stringify(h.get('slots')),draft);assert.equal(JSON.stringify(h.store),before);
});

test('ground power and AA bonus values appear in anchored tooltips',()=>{
  const h=harness();h.set('area','3-5');h.set('mapRoute','guide:3-5-05');h.store.const.$ships[2].api_name='秋月改';
  h.store.const.$ships[2].api_slot_num=4;h.store.info.ships[2].api_slot=[-1,-1,-1,-1];
  const gear=[['三式弾',18,0,0],['高角炮',1,10,16],['高角炮',1,10,16],['电探',12,4,11]];
  gear.forEach(([name,type,aa,icon],i)=>{h.store.const.$equips[600+i]={api_id:600+i,api_name:name,api_type:[0,0,type,icon],api_tyku:aa};
    h.store.info.equips[600+i]={api_id:600+i,api_slotitem_id:600+i,api_level:0};});
  h.set('slots',[{...W.entry(h.store,2),slots:[600,601,602,603]}]);
  const tree=h.render(),ground=h.find(tree,n=>n.props['data-mechanism']==='ground'),aa=h.find(tree,n=>n.props['data-mechanism']==='aaci');
  assert.equal(ground.props['data-category'],'ground');assert.match(ground.props['data-tooltip'],/北方.*（H 点）\n昼战攻击力：/);
  for(const badge of [ground,aa])assert(h.find(badge,n=>n.props.className==='paa-wb-mechanism-icon'));
  assert(ground.children.includes('对地攻击'));assert.match(ground.props['data-tooltip'],/^攻击陆上目标时固定生效\n\n北方/);
  assert.match(aa.props['data-tooltip'],/固定击坠×1.7/);assert.match(aa.props['data-tooltip'],/保底\+7机/);
  h.store.const.$equips[604]={api_id:604,api_name:'WG42 (Wurfgerät 42)',api_type:[0,0,37,37]};
  h.store.info.equips[604]={api_id:604,api_slotitem_id:604,api_level:0};
  h.set('slots',[{...W.entry(h.store,2),slots:[600,601,602,604]}]);
  const edited=h.render();
  const rocket=h.find(edited,n=>n.props['data-mechanism']==='ground'&&n.children.includes('对地·火箭弹'));
  assert(rocket);assert(!h.find(edited,n=>n.props['data-mechanism']==='ground'&&n.children.includes('对地攻击')));
  assert.match(rocket.props['data-tooltip'],/\n\n北方/);
  h.store.const.$equips[600].api_name='大発動艇(八九式中戦車&陸戦隊)';h.store.const.$equips[600].api_type=[0,0,24,24];
  h.set('slots',[...h.get('slots')]);
  const mixed=h.render(),landing=h.find(mixed,n=>n.props['data-mechanism']==='ground'&&n.children.includes('对地·登陆／火箭'));
  assert(landing);assert(!h.find(mixed,n=>n.props['data-mechanism']==='ground'&&n!==landing));
  assert(h.find(landing,n=>n.props['data-equipment-icon']===20));assert(h.find(landing,n=>n.props['data-equipment-icon']===31));
  assert.equal(landing.props['data-tooltip'].split('昼战攻击力：').length-1,1,'the entire loadout has one power result per target');
  h.store.info.equips[605]={api_id:605,api_slotitem_id:604,api_level:0};
  h.set('slots',[{...W.entry(h.store,2),slots:[604,601,602,605]}]);
  const doubled=h.render(),groundTags=[];
  const visit=n=>{if(n&&typeof n==='object'){if(n.props?.['data-mechanism']==='ground')groundTags.push(n);n.children?.forEach(visit);}};visit(doubled);
  assert.equal(groundTags.length,1);assert(groundTags[0].children.includes('对地·火箭弹'));
  assert(!/集积地|炮台|离岛/.test(groundTags[0].props['data-tooltip']));assert(!groundTags[0].props['data-tooltip'].includes('配装：'));
  h.set('mapRoute','');assert.match(h.find(h.render(),n=>n.props['data-mechanism']==='ground').props['data-tooltip'],/选择路线/);
  h.set('mapRoute','guide:3-5-01');
  const reference=h.find(h.render(),n=>n.props['data-mechanism']==='ground');
  assert(reference,'ground capability remains visible on routes without land targets');
  assert.match(reference.props['data-tooltip'],/当前路线无陆上敌人，以下为能力参考/);
});

test('ship mechanism tags follow the edited draft immediately without a fresh report',()=>{
  const h=harness();h.store.const.$ships[2].api_name='夕張改二丁';
  h.store.const.$equips[500]={api_id:500,api_name:'甲標的 甲型',api_type:[0,0,22,22]};
  h.store.info.equips[101]={api_id:101,api_slotitem_id:500};
  h.set('slots',[{...W.entry(h.store,2),slots:[101,-1]}]);
  let tree=h.render();assert(h.find(tree,n=>n.props['data-mechanism']==='torpedo'));
  assert.equal(h.find(tree,n=>n.props['data-mechanism']==='torpedo').props['data-category'],'torpedo');
  assert(h.find(h.find(tree,n=>n.props['data-mechanism']==='torpedo'),n=>n.props.className==='paa-wb-mechanism-icon'&&n.props['aria-hidden']===true));
  assert.equal(h.find(tree,n=>n.props['data-mechanism']==='asw').props['data-state'],'ready');
  h.set('slots',[{...W.entry(h.store,2),slots:[-1,-1]}]);tree=h.render();
  assert(!h.find(tree,n=>n.props['data-mechanism']==='torpedo'));
  assert(h.find(tree,n=>n.props['data-mechanism']==='asw'));
});

test('normal top metrics show the current fleet speed and update when the draft changes',()=>{
  const h=harness();h.store.info.ships[2].api_soku=5;h.store.const.$ships[2].api_soku=5;
  const settle=ids=>{h.set('slots',ids.map(id=>W.entry(h.store,id)));h.set('report',W.inspect(h.service,h.store,h.get('slots'),{kind:'normal',fleet:1,area:'3-5',target:'boss',phase:'',missionId:1,revision:0}));};
  const text=n=>typeof n==='string'?n:(n?.children||[]).map(text).join(' ');
  settle([2,3]);let metric=h.find(h.render(),n=>n.props.className==='paa-wb-metric speed');
  assert.equal(metric.children[1].children[0],'含低速舰');assert.equal(metric.props['data-tier'],1);assert.match(metric.props['data-tooltip'],/低速/);
  assert.equal(metric.children[0].type,'svg');assert(!h.find(metric,n=>n.type==='span'),'only a single conclusion, no repeated speed heading');
  settle([3]);metric=h.find(h.render(),n=>n.props.className==='paa-wb-metric speed');assert.equal(metric.children[1].children[0],'高速统一');
  h.store.info.ships[3].api_soku=15;settle([3]);metric=h.find(h.render(),n=>n.props.className==='paa-wb-metric speed');assert.equal(metric.children[1].children[0],'高速+统一');assert.equal(metric.props['data-tier'],3);
  h.store.info.ships[3].api_soku=20;settle([3]);metric=h.find(h.render(),n=>n.props.className==='paa-wb-metric speed');assert.equal(metric.children[1].children[0],'最速统一');
  settle([]);metric=h.find(h.render(),n=>n.props.className==='paa-wb-metric speed');assert.equal(metric.children[1].children[0],'—');
});

test('speed shows selected route gate hints, clears them on deselection, and no LoS requirement is positive',()=>{
  const h=harness();h.set('area','3-2');
  h.set('mapRoute',W.mapOverview('3-2').options.find(o=>o.strategy?.minimumSpeed==='fastPlus').key);
  let metric=h.find(h.render(),n=>n.props.className==='paa-wb-metric speed');
  assert.equal(metric.props['data-has-requirement'],'true');
  assert.equal(h.find(metric,n=>n.type==='small').children[0],'C/E/G 点 · 高速+以上');
  assert.match(metric.props['data-tooltip'],/C\/E\/G 点/);
  h.set('mapRoute','');metric=h.find(h.render(),n=>n.props.className==='paa-wb-metric speed');
  assert.equal(metric.props['data-has-requirement'],undefined);assert(!h.find(metric,n=>n.type==='small'));
  h.set('area','1-1');h.set('mapRoute',W.mapOverview('1-1').options[0].key);
  const los=h.find(h.render(),n=>n.props.className==='paa-wb-metric los');
  assert.equal(los.props['data-tone'],'green');
  assert(h.find(los,n=>n.props.className==='paa-wb-metric-state').children.includes('无需索敌'));
  assert.deepEqual(h.calls,{fleet:0,equipment:0});
});

test('speed badges expose four color tiers and distinct filled bars, with no empty fallback',()=>{
  const h=harness();
  for(const [code,label,tier] of [[5,'低速',1],[10,'高速',2],[15,'高速+',3],[20,'最速',4]]){
    h.store.info.ships[2].api_soku=code;h.set('slots',[W.entry(h.store,2)]);
    const tree=h.render(),badge=h.find(tree,n=>n.props['data-mechanism']==='speed');
    assert(badge.children.includes(label));assert.equal(badge.props['data-category'],'speed');
    assert.equal(badge.props['data-tier'],tier);
    const icon=h.find(badge,n=>n.type==='svg');assert.equal(icon.props['data-tier'],tier);
    assert.equal(icon.children.filter(n=>n.props.fill==='currentColor').length,tier);
    assert(!h.find(tree,n=>n.props.className==='paa-wb-mechanism-empty'));
    assert(!h.find(tree,n=>n.props.className==='paa-wb-ship-speed'),'speed only belongs in the mechanism row');
  }
  delete h.store.info.ships[2].api_soku;delete h.store.const.$ships[2].api_soku;
  h.set('slots',[...h.get('slots')]);
  const unknown=h.find(h.render(),n=>n.props['data-mechanism']==='speed');
  assert(unknown.children.includes('速力待确认'));assert.equal(h.find(unknown,n=>n.type==='svg').props['data-tier'],0);
  assert.equal(h.calls.fleet+h.calls.equipment,0,'display updates never launch a recommendation');
});

test('carrier badge asks for air superiority and night attacks update when expansion guns are removed',()=>{
  const h=harness(),store=h.store;
  const equip=(id,type)=>{store.const.$equips[id]={api_id:id,api_name:'装备'+id,api_type:[0,0,type,0]};store.info.equips[id]={api_id:id,api_slotitem_id:id};};
  equip(600,6);equip(601,7);equip(602,8);equip(603,2);equip(604,2);equip(605,4);
  Object.assign(store.const.$ships[1],{api_stype:11,api_slot_num:3,api_maxeq:[12,12,12]});
  store.info.ships[1].api_slot=[600,601,602];store.info.ships[1].api_onslot=[12,12,12];
  store.const.$ships[2].api_stype=6;store.info.ships[2].api_slot_ex=-1;
  h.set('slots',[W.entry(store,1),{...W.entry(store,2),slots:[603,604],ex:605}]);
  let tree=h.render();const text=n=>typeof n==='string'?n:(n?.children||[]).map(text).join(' ');
  const carrier=h.find(tree,n=>n.props['data-mechanism']==='carrier-ci');
  assert.equal(text(carrier).trim(),'战爆联合·FBA');assert.match(carrier.props['data-tooltip'],/需空优／空确/);
  assert.equal(carrier.props['data-category'],'day');
  const dayAir=h.find(tree,n=>n.props['data-mechanism']==='opening-air');
  assert(dayAir.children.includes('开幕航空攻击'));assert.equal(dayAir.props['data-category'],'aviation');
  for(const badge of [carrier,dayAir])assert(h.find(badge,n=>n.props.className==='paa-wb-mechanism-icon'&&n.props['aria-hidden']===true));
  assert.match(dayAir.props['data-tooltip'],/开幕航空战中攻击敌舰/);
  equip(605,11);Object.assign(store.const.$ships[1],{api_slot_num:3,api_maxeq:[18,18,18]});
  store.info.ships[1].api_slot=[-1,-1,-1];
  h.set('slots',[{...W.entry(store,1),slots:[601,602,605]}]);
  const mixedTree=h.render(),plane=h.find(mixedTree,n=>n.props['data-mechanism']==='opening-air'&&n.props.key==='opening-air:aircraft'),seaplane=h.find(mixedTree,n=>n.props['data-mechanism']==='opening-air'&&n.props.key==='opening-air:seaplane');
  assert(plane&&seaplane);assert(h.find(plane,n=>n.props['data-mechanism-art']==='aircraft'));
  assert.equal(plane.props['data-category'],'aviation');assert.equal(seaplane.props['data-category'],'aviation');
  assert(h.find(seaplane,n=>n.props['data-mechanism-art']==='seaplane'));assert.notEqual(plane.props.key,seaplane.props.key);
  assert.match(text(h.find(tree,n=>n.props['data-mechanism']==='night')),/夜战炮击 CI/);
  assert.equal(h.find(tree,n=>n.props['data-mechanism']==='night').props['data-category'],'night');
  h.set('slots',[W.entry(store,1),{...W.entry(store,2),slots:[603,604],ex:-1}]);tree=h.render();
  assert.match(text(h.find(tree,n=>n.props['data-mechanism']==='night')),/夜战连击/);
});

test('compact tooltips use the actual loadout detail for every mechanism without category prefixes or hidden conditions',()=>{
  const cases=[
    ['asw-synergy',2,[['四式水中聴音機',14],['三式爆雷投射機',15]],/小型声呐＋投射机/],
    ['torpedo',3,[['甲標的 甲型',22]],/甲标的/],
    ['barrage',6,[['12cm30連装噴進砲改二',21]],/不保护其他舰/],
    ['smoke',2,[['発煙装置(煙幕)',54]],/本舰数量：1 件/],
    ['spotting',6,[['主炮',2],['主炮',2],['水上侦察机',10]],/攻击力：.* × 2击/],
    ['carrier-ci',11,[['舰战',6],['舰爆',7],['舰攻',8]],/FBA\n攻击力：/]
  ];
  for(const [key,type,gear,expected]of cases){
    const h=harness(),store=h.store;
    Object.assign(store.const.$ships[1],{api_stype:type,api_slot_num:gear.length,api_maxeq:gear.map(()=>12)});
    Object.assign(store.info.ships[1],{api_nowhp:30,api_maxhp:30,api_slot_ex:-1});
    const slots=gear.map(([name,type],i)=>{
      const id=600+i;store.const.$equips[id]={api_id:id,api_name:name,api_type:[0,0,type,0]};
      store.info.equips[id]={api_id:id,api_slotitem_id:id};return id;
    });
    const entries=[{...W.entry(store,1),slots}];h.set('slots',entries);
    const badge=h.find(h.render(),n=>n.props['data-mechanism']===key),detail=badge.props['data-tooltip'];
    const actual=require('../../src/domain/combat/ship_mechanisms').fleetMechanisms(store,entries).get(1).find(b=>b.key===key);
    assert.equal(detail,actual.detail);assert.match(detail,expected);
    assert(!/^(?:对空|对潜|雷击|昼战|夜战|辅助)：/.test(detail));
    assert(!/按出击前补满判断|各组合优先级不在此预测|未套用CI公式/.test(detail));
    assert(detail.length<=160,key+' tooltip too verbose');assert.equal(h.calls.fleet+h.calls.equipment,0);
  }
});

test('illumination and smoke keep their text and show distinct decorative auxiliary icons',()=>{
  const h=harness(),store=h.store;
  store.const.$equips[600]={api_id:600,api_name:'探照灯',api_type:[0,0,29,24]};
  store.info.equips[600]={api_id:600,api_slotitem_id:600};
  h.set('slots',[{...W.entry(store,2),slots:[600,-1]}]);
  const badge=h.find(h.render(),n=>n.props['data-mechanism']==='illumination');
  assert(badge.children.includes('照明'));assert.equal(badge.props['data-category'],'support');
  const lightIcon=h.find(badge,n=>n.props.className==='paa-wb-mechanism-icon');
  assert(lightIcon);assert.equal(lightIcon.props['aria-hidden'],true);assert.equal(lightIcon.props['data-equipment-icon'],27);
  assert.equal(lightIcon.props.style.backgroundColor,'currentColor');
  assert.match(badge.props['data-tooltip'],/探照灯.*集火/);
  store.const.$equips[600].api_name='発煙装置(煙幕)';store.const.$equips[600].api_type=[0,0,54,0];
  h.set('slots',[...h.get('slots')]);
  const smoke=h.find(h.render(),n=>n.props['data-mechanism']==='smoke');assert(smoke.children.includes('烟幕'));
  const smokeIcon=h.find(smoke,n=>n.props.className==='paa-wb-mechanism-icon');
  assert(smokeIcon);assert.equal(smokeIcon.props['aria-hidden'],true);assert.equal(smokeIcon.props['data-equipment-icon'],54);
  assert.notEqual(lightIcon.props.style.maskImage,smokeIcon.props.style.maskImage);
  h.set('slots',[{...W.entry(store,2),slots:[-1,-1]}]);assert(!h.find(h.render(),n=>n.props['data-mechanism']==='illumination'));
  assert.equal(h.calls.fleet+h.calls.equipment,0);
});

test('expedition badge icons retain a single sparkle and cover morale, transport drums and income',()=>{
  const h=harness('expedition'),store=h.store;
  store.const.$equips[75]={api_id:75,api_name:'ドラム缶(輸送用)',api_type:[0,0,30,0]};
  store.info.equips[700]={api_id:700,api_slotitem_id:75};store.info.ships[1].api_slot=[700,-1];
  store.info.ships[1].api_cond=65;h.set('slots',[W.entry(store,1)]);
  const findIcon=badge=>h.find(badge,n=>n.props.className==='paa-wb-mechanism-icon');
  let tree=h.render(),morale=h.find(tree,n=>n.props['data-mechanism']==='expedition-morale');
  assert(morale.children.includes('有闪 65'));assert.match(morale.props['data-tooltip'],/\n\n士气：65\n/);assert.equal(findIcon(morale).props['data-mechanism-art'],'sparkle');
  const drums=findIcon(h.find(tree,n=>n.props['data-mechanism']==='expedition-drums'));assert(drums);
  assert.match(h.find(tree,n=>n.props['data-mechanism']==='expedition-drums').props['data-tooltip'],/\n\n运输桶：1 个\n/);assert.equal(drums.props['aria-hidden'],true);assert.equal(drums.props.tabIndex,undefined);assert.equal(drums.props['data-equipment-icon'],25);
  store.const.$equips[68]={api_id:68,api_name:'大発動艇',api_type:[0,0,24,20]};store.info.equips[701]={api_id:701,api_slotitem_id:68};
  h.set('slots',[{...W.entry(store,1),slots:[700,701]}]);tree=h.render();
  const income=h.find(tree,n=>n.props['data-mechanism']==='expedition-income');assert(income);assert(income.children.includes('基础收益 +5%'));
  assert.match(income.props['data-tooltip'],/\n\n装备加成：\+5%/);assert.equal(income.props['data-category'],'income');assert.equal(findIcon(income).props['data-equipment-icon'],20);
  const row=h.find(tree,n=>n.props.className==='paa-wb-mechanisms');assert(row.children.includes(income));assert(row.children.some(n=>n.props?.['data-mechanism']==='expedition-drums'));
  store.info.ships[1].api_cond=49;tree=h.render();morale=h.find(tree,n=>n.props['data-mechanism']==='expedition-morale');
  assert(morale.children.includes('士气 49'));assert.equal(morale.props['data-state'],'ready');
  store.info.ships[1].api_cond=null;tree=h.render();morale=h.find(tree,n=>n.props['data-mechanism']==='expedition-morale');
  assert(morale.children.includes('士气'));assert.equal(morale.props['data-state'],'unknown');assert.equal(h.calls.fleet+h.calls.equipment,0);
});

test('sortie and expedition drafts show one shared morale badge including preselected ships',()=>{
  for(const kind of ['normal','expedition']){
    const h=harness(kind);h.store.info.ships[1].api_cond=19;h.store.info.ships[2].api_cond=35;
    h.set('slots',[W.entry(h.store,1),W.entry(h.store,2),null,null,null,null]);
    const badges=[];const visit=node=>{if(!node||typeof node!=='object')return;if(node.props?.['data-mechanism']==='expedition-morale')badges.push(node);(node.children||[]).forEach(visit);};
    visit(h.render());assert.equal(badges.length,2,kind);assert(badges[0].children.includes('红脸 19'));assert(badges[1].children.includes('疲劳 35'));
    for(const badge of badges){assert.match(badge.props['data-tooltip'],/士气：/);}
    h.store.info.ships[1].api_cond=49;delete h.store.info.ships[2].api_cond;
    h.set('slots',[...h.get('slots')]);
    badges.length=0;visit(h.render());assert.equal(badges.length,2,kind);
    assert(badges[0].children.includes('士气 49'));assert(badges[1].children.includes('士气'));
    assert.equal(badges[1].props['data-state'],'unknown');
  }
});

test('mechanism masks reuse bundled game silhouettes and inherit each badge color',()=>{
  const fs=require('fs'),{fileURLToPath}=require('url');
  const icon=require('../../src/ui/components/mechanism_badges').createIcon({createElement:(type,props,...children)=>({type,props,children})});
  const cases=[['asw',null,18],['asw-synergy',null,17],
    ['torpedo',null,5],['spotting',null,2],['special-shelling',null,3],['special-night',null,3],['special-submarine',null,5],
    ['ground',null,12],['ground','rocket',31],['ground','landing',20],['ground','beaching',52],
    ['smoke',null,54],['illumination',null,27],['expedition-drums',null,25],['expedition-income',null,20]];
  for(const [key,variant,type] of cases){
    const node=icon({key,variant}),style=node.props.style,file=fileURLToPath(style.maskImage.match(/^url\("(.+)"\)$/)[1]),png=fs.readFileSync(file);
    assert.equal(node.props['data-equipment-icon'],type);assert.equal(node.props['aria-hidden'],true);assert.equal(node.props.tabIndex,undefined);
    assert.equal(node.type,'span');assert.equal(style.maskMode,'alpha');assert.equal(style.backgroundColor,'currentColor');
    assert.equal(png.subarray(0,8).toString('hex'),'89504e470d0a1a0a');
    const size=style.maskSize.split(' ').map(parseFloat),position=style.maskPosition.split(' ').map(parseFloat);
    assert(size.every(n=>Number.isFinite(n)&&n>0)&&position.every(Number.isFinite));
    assert.equal(size[0]/size[1],png.readUInt32BE(16)/png.readUInt32BE(20));
    assert.equal(style.width,16);assert.equal(style.height,14);assert.equal(style.transform,undefined);
    if(['asw','asw-synergy'].includes(key)){const bounds=key==='asw'?[32,32]:[36,34];assert(Math.max(...bounds)*size[0]/png.readUInt32BE(16)<=13.01);}
    assert.equal(style.maskImage,`url("${require('../../src/ui/models/presentation_model').equipmentIconUrl(type)}")`);
  }
  const aa=icon({key:'aaci'});assert.equal(aa.type,'svg');assert.equal(aa.props['data-equipment-icon'],16);assert.equal(aa.props.fill,'currentColor');assert.equal(aa.props.width,14);assert.equal(aa.props.height,14);assert.equal(aa.props.viewBox,'13 10 32 32');assert.equal(aa.children.length,1);assert.equal(aa.children[0].type,'path');
  for(const key of ['night-contact','night-zuiun','opening-air']){
    const node=icon({key,variant:key==='opening-air'?'seaplane':undefined});assert.equal(node.type,'svg');assert.equal(node.props['data-equipment-icon'],10);
    assert.equal(node.props['data-mechanism-art'],'seaplane');assert.equal(node.props.fill,'currentColor');
    assert.equal(node.props.width,18);assert.equal(node.props.height,14);assert.equal(node.children.length,1);
    assert.equal(node.children[0].type,'path');
    assert.equal(node.children[0].props.d,icon({key:'night-contact'}).children[0].props.d);
  }
  for(const key of ['asw']){
    const plane=icon({key,effect:'aviation'});assert.equal(plane.props['data-mechanism-art'],'aircraft');
    assert.equal(plane.props.fill,'currentColor');assert.equal(plane.props.width,18);assert.equal(plane.props.height,14);
    assert.equal(plane.props['data-equipment-icon'],undefined);
  }
  assert.equal(icon({key:'asw-synergy',effect:'aviation'}).props['data-equipment-icon'],17,'synergy keeps its original depth-charge silhouette');
  for(const [key,variant] of [['opening-air'],['carrier-ci'],['night-air'],['night-carrier-ci'],['ground','aircraft']]){
    const node=icon({key,variant});
    assert.equal(node.type,'svg');assert.equal(node.props.fill,'currentColor');assert.equal(node.props['data-mechanism-art'],'aircraft');
    assert.equal(node.props.width,18);assert.equal(node.props.height,14);assert.equal(node.props['aria-hidden'],true);assert.equal(node.props.focusable,false);
    assert.equal(node.children.length,1);assert.equal(node.children[0].type,'path');
    assert.equal(node.props['data-equipment-icon'],undefined,'plane must not include the equipment emblem');
  }
  for(const [label,effect,type] of [['夜战连击','shelling',2],['夜战炮击 CI','shelling',2],['夜战雷击 CI','torpedo',5]])
    assert.equal(icon({key:'night',label,effect}).props['data-equipment-icon'],type);
  const barrage=icon({key:'barrage'});assert.equal(barrage.type,'svg');assert.equal(barrage.props.fill,'currentColor');assert.equal(barrage.props.width,14);assert.equal(barrage.props.height,14);assert.equal(barrage.children.length,1);
  assert.equal(icon({key:'speed'}),null);assert.equal(icon({key:'expedition-morale',category:'morale'}).type,'svg');
});

test('jet assault has its own silver icon and precedes torpedo and ordinary aviation without changing badge height',()=>{
  const fs=require('fs'),{fileURLToPath}=require('url'),React={createElement:(type,props,...children)=>({type,props,children})};
  const badges=require('../../src/ui/components/mechanism_badges')(React)([
    {key:'opening-air',label:'开幕航空攻击',state:'ready'},{key:'torpedo',label:'先制雷击',state:'ready'},
    {key:'jet-assault',label:'喷式强袭',state:'ready'}]);
  assert.deepEqual(badges.map(b=>b.props['data-mechanism']),['jet-assault','torpedo','opening-air']);
  assert.equal(badges[0].props['data-category'],'jet');assert.equal(badges[0].props.className,'paa-wb-mechanism');
  const icon=require('../../src/ui/components/mechanism_badges').createIcon(React)({key:'jet-assault'});
  assert.equal(icon.props.style.width,18);assert.equal(icon.props.style.height,14);
  assert.equal(icon.props.style.backgroundColor,'currentColor');
  const asset=fileURLToPath(icon.props.style.maskImage.match(/^url\("(.+)"\)$/)[1]);
  assert.match(asset,/jet-assault\.svg$/);assert.match(fs.readFileSync(asset,'utf8'),/<path/);
});

test('jet SVG preserves selected twin-engine B instead of filling the transparent exterior',()=>{
  const svg=require('fs').readFileSync(require('path').join(__dirname,'../../data/icons/material/jet-assault.svg'),'utf8');
  const box=svg.match(/viewBox="([^"]+)"/)[1].split(' ').map(Number);
  assert(!svg.includes('transform='),'compare the actual exported coordinates');
  const values=svg.match(/ d="([^"]+)"/)[1].match(/-?\d+(?:\.\d+)?/g).map(Number);
  const polygon=[];for(let i=0;i<values.length;i+=2)polygon.push([values[i],values[i+1]]);
  // Independent 48x32 alpha reference from selected B, before tracing its exterior.
  const reference=[
    '000000000000','000000000180','000000000300','000000000300','000000000300','000000020700','00000003c700','60000000ff00',
    'f80000003f80','3e0000003ff0','1f8000007efe','0fe00003fe02','07fc001ffc00','03fe00fff800','01ff83ffe000','00ffefffc000',
    '003fffff8000','007fffff0000','01fffffc0000','03f3fffc0000','03f3fffe0000','01e7ffff8000','001ffffff000','003ffffffc00',
    '007ff8ffff00','00ffe01fffc0','01ff803fffe0','03fe007f3ff8','03f800fe03fe','03e000fc003f','000000f00000','000000400000'
  ].map(row=>BigInt('0x'+row));
  let intersection=0,union=0;
  for(let y=0;y<32;y++)for(let x=0;x<48;x++){
    const px=box[0]+(x+.5)*box[2]/48,py=box[1]+(y+.5)*box[3]/32;let inside=false;
    for(let i=0,j=polygon.length-1;i<polygon.length;j=i++){
      const [ax,ay]=polygon[i],[bx,by]=polygon[j];
      if((ay>py)!==(by>py)&&px<(bx-ax)*(py-ay)/(by-ay)+ax)inside=!inside;
    }
    const expected=!!(reference[y]&(1n<<BigInt(47-x)));
    if(inside&&expected)intersection++;if(inside||expected)union++;
  }
  assert(intersection/union>.97,'the silhouette must match B, including transparent space outside wings and tail');
});

test('combined ground icons retain each game silhouette once inside a single noninteractive group',()=>{
  const icon=require('../../src/ui/components/mechanism_badges').createIcon({createElement:(type,props,...children)=>({type,props,children})});
  for(const ids of [['landing','rocket'],['landing','aircraft']]){
    const group=icon({key:'ground',variant:'combined',categories:ids.concat(ids[0]).map(id=>({id}))});
    assert.equal(group.props.className,'paa-wb-mechanism-icons');assert.equal(group.props['aria-hidden'],true);
    assert.equal(group.props.tabIndex,undefined);assert.equal(group.children.length,2);
    assert.equal(group.children[0].children[0].props['data-equipment-icon'],20);
    const second=group.children[1].children[0];
    if(ids[1]==='rocket')assert.equal(second.props['data-equipment-icon'],31);
    else assert.equal(second.props['data-mechanism-art'],'aircraft');
  }
});

test('special attack tags follow formation positions and expose formation and blocker details without search',()=>{
  const h=harness(),store=h.store;
  Object.assign(store.const.$ships[1],{api_name:'大和改二重',api_stype:10});
  Object.assign(store.const.$ships[2],{api_name:'武蔵改二',api_stype:9});
  for(const ship of Object.values(store.info.ships))Object.assign(ship,{api_nowhp:100,api_maxhp:100});
  const slots=[1,2,3,4,5,6].map(id=>W.entry(store,id));h.set('slots',slots);
  let badge=h.find(h.render(),n=>n.props['data-mechanism']==='special-shelling');
  assert(badge.children.includes('大和型齐射'));assert.equal(badge.props['data-category'],'special');
  assert.equal(badge.props['data-state'],'conditional');assert.match(badge.props['data-tooltip'],/梯形阵/);
  assert.match(badge.props['data-tooltip'],/第 2 位 武蔵改二\n昼战攻击力：/);assert(!badge.props['data-tooltip'].includes('发动后带动'));
  for(const id of [2,3,4,5,6]){
    const card=h.find(h.render(),n=>n.props['data-ship-id']===id);
    assert(!h.find(card,n=>n.props['data-mechanism']==='special-shelling'),'participants must not repeat the trigger badge');
  }
  const reordered=slots.slice();[reordered[1],reordered[2]]=[reordered[2],reordered[1]];h.set('slots',reordered);
  badge=h.find(h.render(),n=>n.props['data-mechanism']==='special-shelling');
  assert.equal(badge.props['data-state'],'blocked');assert.match(badge.props['data-tooltip'],/第 2 位需指定战舰/);
  [reordered[0],reordered[3]]=[reordered[3],reordered[0]];h.set('slots',reordered.slice());
  assert(!h.find(h.render(),n=>n.props['data-mechanism']==='special-shelling'));
  Object.assign(store.const.$ships[4],{api_name:'金剛改二丙',api_stype:8});
  Object.assign(store.const.$ships[3],{api_name:'比叡改二丙',api_stype:8});
  h.set('slots',[...h.get('slots')]);
  badge=h.find(h.render(),n=>n.props['data-mechanism']==='special-night');
  assert.equal(badge.props['data-category'],'special');assert.match(badge.props['data-tooltip'],/单纵阵／梯形阵/);
  assert.equal(h.calls.fleet+h.calls.equipment,0);
});

test('French and submarine special tags keep gold category and only mark the commander',()=>{
  const h=harness(),store=h.store;
  Object.assign(store.const.$ships[1],{api_name:'Richelieu改',api_stype:8});
  Object.assign(store.const.$ships[2],{api_name:'Jean Bart改',api_stype:8});
  h.set('slots',[1,2,3,4,5,6].map(id=>W.entry(store,id)));
  let badge=h.find(h.render(),n=>n.props['data-mechanism']==='special-shelling');
  assert(badge.children.includes('Richelieu级齐射'));assert.equal(badge.props['data-category'],'special');
  assert.match(badge.props['data-tooltip'],/^参考发动率：待确认/);assert.match(badge.props['data-tooltip'],/复纵阵/);
  for(const id of [1,2])Object.assign(store.info.ships[id],{api_lv:99,api_lucky:[40,99]});
  h.set('slots',[...h.get('slots')]);
  let frenchTree=h.render();badge=h.find(frenchTree,n=>n.props['data-mechanism']==='special-shelling');
  assert.match(badge.props['data-tooltip'],/^参考发动率：65.0%/);
  assert(!h.find(h.find(frenchTree,n=>n.props['data-ship-id']===2),n=>n.props['data-mechanism']==='special-shelling'));
  Object.assign(store.const.$ships[1],{api_name:'Colorado改',api_stype:9});
  Object.assign(store.const.$ships[2],{api_name:'Maryland改',api_stype:9});
  Object.assign(store.const.$ships[3],{api_name:'長門改二',api_stype:9});
  Object.assign(store.info.ships[3],{api_lv:99,api_lucky:[40,99]});
  h.set('slots',[...h.get('slots')]);
  badge=h.find(h.render(),n=>n.props['data-mechanism']==='special-shelling');
  assert.match(badge.props['data-tooltip'],/^参考发动率：63.0%（待验证）/);
  Object.assign(store.const.$ships[1],{api_name:'迅鯨改',api_stype:20});
  Object.assign(store.const.$ships[2],{api_name:'伊58改',api_stype:14});
  Object.assign(store.const.$ships[3],{api_name:'伊168改',api_stype:13});
  store.info.useitems={95:{api_id:95,api_count:2}};h.set('slots',[1,2,3].map(id=>W.entry(store,id)));
  const tree=h.render();badge=h.find(tree,n=>n.props['data-mechanism']==='special-submarine');
  assert(badge.children.includes('潜水舰队攻击'));assert.equal(badge.props['data-category'],'special');
  assert.equal(badge.props['data-state'],'conditional');assert.match(badge.props['data-tooltip'],/持有物资：2 件/);
  assert.match(badge.props['data-tooltip'],/^参考发动率：66.0%（待验证）/);
  assert.equal(h.find(badge,n=>n.props['data-equipment-icon']===5)?.type,'span');
  for(const id of [2,3])assert(!h.find(h.find(tree,n=>n.props['data-ship-id']===id),n=>n.props['data-mechanism']==='special-submarine'));
  store.const.$equips[214]={api_id:214,api_name:'潜水艦搭載電探＆水防式望遠鏡',api_type:[0,0,51,11]};
  store.info.equips[214]={api_id:214,api_slotitem_id:214};
  h.set('slots',[W.entry(store,1),{...W.entry(store,2),ex:214},W.entry(store,3)]);
  badge=h.find(h.render(),n=>n.props['data-mechanism']==='special-submarine');
  assert.match(badge.props['data-tooltip'],/^参考发动率：76.0%（待验证）/);
  delete store.info.ships[3].api_lucky;
  h.set('slots',[...h.get('slots')]);
  badge=h.find(h.render(),n=>n.props['data-mechanism']==='special-submarine');
  assert.match(badge.props['data-tooltip'],/^参考发动率：待确认\n要求阵型：[^\n]+\n缺少第 3 位运/);
  assert.equal(h.calls.fleet+h.calls.equipment,0);
});

test('night Zuiun tag follows equipment edits and preserves night fallback in the same category',()=>{
  const h=harness(),store=h.store;
  Object.assign(store.const.$ships[1],{api_name:'最上改二特',api_stype:6,api_slot_num:3,api_maxeq:[0,0,12]});
  Object.assign(store.info.ships[1],{api_nowhp:30,api_maxhp:30});
  for(const [id,type,name] of [[600,2,'主炮'],[601,2,'主炮'],[602,11,'試製 夜間瑞雲(攻撃装備)']]){
    store.const.$equips[id]={api_id:id,api_name:name,api_type:[0,0,type,0]};
    store.info.equips[id]={api_id:id,api_slotitem_id:id};
  }
  h.set('slots',[{...W.entry(store,1),slots:[600,601,602]}]);
  const tree=h.render(),badge=h.find(tree,n=>n.props['data-mechanism']==='night-zuiun');
  assert(badge.children.includes('夜战瑞云 CI'));assert.equal(badge.props['data-category'],'night');
  assert.match(badge.props['data-tooltip'],/照明效果/);assert(h.find(tree,n=>n.props['data-mechanism']==='night'));
  h.set('slots',[{...W.entry(store,1),slots:[600,601,-1]}]);assert(!h.find(h.render(),n=>n.props['data-mechanism']==='night-zuiun'));
  assert.equal(h.calls.fleet+h.calls.equipment,0);
});

test('night contact follows draft equipment immediately, uses a night scout icon and retains its concise conditions',()=>{
  const h=harness(),store=h.store;
  Object.assign(store.const.$ships[1],{api_stype:6,api_maxeq:[0,4]});
  store.const.$equips[600]={api_id:600,api_name:'Walrus',api_type:[0,0,10,50]};
  store.info.equips[600]={api_id:600,api_slotitem_id:600};
  h.set('slots',[{...W.entry(store,1),slots:[-1,600]}]);
  let badge=h.find(h.render(),n=>n.props['data-mechanism']==='night-contact');
  assert(badge.children.includes('夜间接触'));assert.equal(badge.props['data-category'],'night');
  assert.equal(badge.props['data-state'],'conditional');assert.match(badge.props['data-tooltip'],/开幕夜战不限/);
  assert.equal(h.find(badge,n=>n.props.className==='paa-wb-mechanism-icon').props['data-equipment-icon'],10);
  h.set('slots',[{...W.entry(store,1),slots:[600,-1]}]);
  badge=h.find(h.render(),n=>n.props['data-mechanism']==='night-contact');
  assert.equal(badge.props['data-state'],'blocked');assert.match(badge.props['data-tooltip'],/容量：0 架/);
  h.set('slots',[{...W.entry(store,1),slots:[-1,-1]}]);
  assert(!h.find(h.render(),n=>n.props['data-mechanism']==='night-contact'));assert.equal(h.calls.fleet+h.calls.equipment,0);
});

test('night aviation tag follows equipment edits without a recommendation and uses the night category',()=>{
  const h=harness(),store=h.store;
  Object.assign(store.const.$ships[1],{api_name:'赤城改二戊',api_stype:11,api_slot_num:3,api_maxeq:[12,12,12]});
  Object.assign(store.const.$ships[1],{api_houg:[50,100],api_raig:[0,0]});
  Object.assign(store.info.ships[1],{api_lucky:[30,99],api_lv:99,api_kyouka:[10,0,0,0,0]});
  store.const.$equips[600]={api_id:600,api_name:'F6F-5N',api_type:[3,5,6,45,21]};
  store.info.equips[600]={api_id:600,api_slotitem_id:600};
  h.set('slots',[{...W.entry(store,1),slots:[600,-1,-1]}]);
  const badge=h.find(h.render(),n=>n.props['data-mechanism']==='night-air');
  assert(badge.children.includes('夜间航空攻击'));assert.equal(badge.props['data-category'],'night');
  assert.match(badge.props['data-tooltip'],/不要求空优/);
  store.const.$equips[601]={api_id:601,api_name:'TBM-3D',api_type:[3,5,8,46,0]};store.info.equips[601]={api_id:601,api_slotitem_id:601};
  h.set('slots',[{...W.entry(store,1),slots:[600,601,-1]}]);
  const tree=h.render(),cutin=h.find(tree,n=>n.props['data-mechanism']==='night-carrier-ci');
  assert(cutin.children.includes('空母夜袭 CI'));assert.equal(cutin.props['data-category'],'night');assert.match(cutin.props['data-tooltip'],/^发动率：55.8%\n\n夜战＋夜攻\n攻击力：.* × 1击/);
  assert.match(cutin.props['data-tooltip'],/发动率：55.8%/);
  assert(!/完好基准|临时加成|敌甲|Lv\.|运 /.test(cutin.props['data-tooltip']));
  const oldDetail=cutin.props['data-tooltip'];
  h.set('slots',[null,{...W.entry(store,1),slots:[600,601,-1]}]);
  const moved=h.find(h.render(),n=>n.props['data-mechanism']==='night-carrier-ci');
  assert.match(moved.props['data-tooltip'],/发动率：43.3%/);
  assert.notEqual(moved.props['data-tooltip'],oldDetail);
  assert(!h.find(tree,n=>n.props['data-mechanism']==='night-air'));assert(h.find(cutin,n=>n.props['data-mechanism-art']==='aircraft'));
  h.set('slots',[{...W.entry(store,1),slots:[-1,-1,-1]}]);assert(!h.find(h.render(),n=>n.props['data-mechanism']==='night-air'));
  assert.equal(h.calls.fleet+h.calls.equipment,0);
});

test('night tooltip recalculates blue combination bonuses after a manual radar change without searching',()=>{
  const h=harness(),store=h.store;
  store.const.$ships[543]={...store.const.$ships[1],api_id:543,api_name:'長波改二',api_stype:2,
    api_houg:[30,100],api_raig:[50,100],api_ctype:38,api_aftershipid:'0',api_slot_num:3};
  Object.assign(store.info.ships[1],{api_ship_id:543,api_kyouka:[10,20,0,0,0],api_lv:99,api_lucky:[30,99]});
  store.const.$equips[267]={api_id:267,api_name:'12.7cm連装砲D型改二',api_type:[0,0,1,1],api_houg:3};
  store.const.$equips[28]={api_id:28,api_name:'22号対水上電探',api_type:[0,0,12,11],api_saku:5};
  for(const [id,master]of [[600,267],[601,267],[602,28]])store.info.equips[id]={api_id:id,api_slotitem_id:master,api_level:0};
  // Base 110 + two D guns (6 raw, 6 bonus) + 9 from the radar pair, times 1.2.
  const entry={...W.entry(store,1),slots:[600,601,602]};h.set('slots',[entry]);
  let badge=h.find(h.render(),n=>n.props['data-mechanism']==='night');
  assert.match(badge.props['data-tooltip'],/\n\n双炮连击\n攻击力：157 × 2击/);assert(!/完好基准|未计临时|未扣敌甲|Lv\.|运 /.test(badge.props['data-tooltip']));
  h.set('slots',[{...entry,slots:[600,601,-1]}]);badge=h.find(h.render(),n=>n.props['data-mechanism']==='night');
  assert.match(badge.props['data-tooltip'],/\n\n双炮连击\n攻击力：146 × 2击/);assert.equal(h.calls.fleet+h.calls.equipment,0);
});

test('aircraft rows show full destination capacity alongside pins and update after equipment changes',()=>{
  const h=harness(),store=h.store;
  for(const [id,type] of [[600,6],[601,10],[602,2]]){
    store.const.$equips[id]={api_id:id,api_name:'装备'+id,api_type:[0,0,type,0]};
    store.info.equips[id]={api_id:id,api_slotitem_id:id};
  }
  Object.assign(store.const.$ships[1],{api_stype:11,api_slot_num:4,api_maxeq:[18,4,0,0]});
  Object.assign(store.info.ships[1],{api_slot:[600,601,602,-1],api_onslot:[0,1,0,0]});
  const draft={...W.entry(store,1),keep:{0:true}};h.set('slots',[draft]);
  const quantities=tree=>{const rows=[];const walk=n=>{if(!n||typeof n!=='object')return;
    if(n.props.className==='paa-wb-aircraft-count')rows.push(n);(n.children||[]).forEach(walk);};walk(tree);return rows;};
  let tree=h.render();assert.deepEqual(quantities(tree).map(n=>n.children[0]),['18 架','4 架']);
  assert.equal(quantities(tree)[0].props['aria-label'],'满载 18 架');assert(h.find(tree,n=>n.props.className==='paa-wb-kept'));
  const aircraft=h.find(tree,n=>n.props.className==='paa-wb-gear kept');
  const hover=JSON.parse(aircraft.props['data-tooltip-content']);
  assert(hover.notes.includes('一键补全时保留'));
  assert(!hover.notes.some(note=>note.includes('满载')));
  assert.doesNotMatch(aircraft.props['data-tooltip'],/满载/);
  h.set('slots',[{...draft,slots:[602,600,601,-1],ex:602}]);tree=h.render();
  assert.deepEqual(quantities(tree).map(n=>n.children[0]),['4 架','0 架']);
  store.const.$ships[1].api_maxeq=undefined;tree=h.render();
  assert.deepEqual(quantities(tree).map(n=>n.children[0]),['— 架','— 架']);
  assert.equal(quantities(tree)[0].props['aria-label'],'满载数量未知');
});

test('manual branch directions appear before filling a fleet and never claim a matched rule',()=>{
  const h=harness();h.set('area','5-3');h.set('mapRoute','guide:5-3-01');
  const tree=h.render(),choice=h.find(tree,n=>n.props.className==='paa-wb-player-choice');
  const text=n=>typeof n==='string'?n:(n?.children||[]).map(text).join(' ');
  assert(choice);assert.match(text(choice),/能动分歧.*请在游戏中选择 K 点/);
  assert(!h.find(tree,n=>n.props['data-state']==='matched'));
});

test('expanded map keeps the selected route and node without changing the fleet draft',()=>{
  const h=harness();h.set('mapRoute','guide:3-5-01');h.set('slots',[1,2,3,4,5,6].map(id=>W.entry(h.store,id)));
  for(const id of [1,2,3,4,5,6])h.store.info.ships[id].api_sakuteki=[200,200];
  h.set('report',W.inspect(h.service,h.store,h.get('slots'),{kind:'normal',fleet:1,area:'3-5',target:'boss',phase:'',missionId:1,revision:0}));
  const before=JSON.stringify(h.get('slots'));let tree=h.render();
  const viewport=h.find(tree,n=>n.props.className==='paa-map-viewport');
  assert(viewport.children.some(n=>n?.props?.className==='paa-map-expand'),'magnifier belongs to the map viewport');
  h.find(tree,n=>n.props['aria-label']==='放大海域地图').props.onClick();tree=h.render();
  let dialog=h.find(tree,n=>n.type==='dialog');assert(dialog);
  const maps=[];
  const walk=n=>{if(!n||typeof n!=='object')return;if(n.type==='svg'&&n.props.role==='group')maps.push(n);(n.children||[]).forEach(walk);};
  walk(tree);assert.equal(maps.length,2);
  const text=n=>typeof n==='string'?n:(n?.children||[]).map(text).join(' ');
  const routeLabels=map=>{const labels=[];const visit=n=>{if(!n||typeof n!=='object')return;
    if(['button','img'].includes(n.props.role)&&n.props.className?.split(' ').includes('active'))labels.push(n.props['aria-label']);
    (n.children||[]).forEach(visit);};visit(map);return labels;};
  assert.deepEqual(routeLabels(maps[0]),routeLabels(maps[1]));assert(routeLabels(maps[0]).length>1);
  const ids=n=>{const result=[];const visit=x=>{if(!x||typeof x!=='object')return;if(x.props.id)result.push(x.props.id);(x.children||[]).forEach(visit);};visit(n);return result;};
  assert(!ids(maps[0]).some(id=>ids(maps[1]).includes(id)),'map SVG masks and clips must not collide');
  h.find(dialog,n=>n.props.role==='button'&&n.props['aria-label']?.startsWith('F 点')).props.onClick({stopPropagation(){}});
  assert.equal(h.get('nodeId'),'F');tree=h.render();dialog=h.find(tree,n=>n.type==='dialog');
  const popover=h.find(dialog,n=>n.props.className==='paa-map-node-popover');
  assert(popover);assert.match(text(popover),/F 点/);
  assert(!h.find(dialog,n=>n.props.className==='paa-node-detail'),'node info must not add a row below the map');
  h.find(popover,n=>n.props['aria-label']==='关闭节点详情').props.onClick();tree=h.render();
  assert.equal(h.get('nodeId'),null);assert(!h.find(tree,n=>n.props.className==='paa-map-node-popover'));
  dialog=h.find(tree,n=>n.type==='dialog');assert(dialog,'closing node info keeps the enlarged map open');
  dialog.props.onCancel({preventDefault(){}});tree=h.render();
  assert(!h.find(tree,n=>n.type==='dialog'));assert.equal(h.get('mapRoute'),'guide:3-5-01');
  assert.equal(JSON.stringify(h.get('slots')),before);assert.equal(h.calls.fleet,0);
});

test('map route arrows select neighboring routes without applying a fleet',()=>{
  const h=harness();h.set('area','1-4');let tree=h.render();
  const previous=h.find(tree,n=>n.props['aria-label']==='上一条路线');
  const next=h.find(tree,n=>n.props['aria-label']==='下一条路线');
  assert(previous&&!previous.props.disabled);assert(next&&!next.props.disabled);
  const viewport=h.find(tree,n=>n.props.className==='paa-map-viewport');
  assert(viewport.children.some(n=>n?.props?.className==='paa-map-route-controls'));
  next.props.onClick();tree=h.render();const first=h.get('mapRoute');assert(first);
  h.find(tree,n=>n.props['aria-label']==='下一条路线').props.onClick();tree=h.render();
  assert.notEqual(h.get('mapRoute'),first);
  h.find(tree,n=>n.props['aria-label']==='上一条路线').props.onClick();h.render();
  assert.equal(h.get('mapRoute'),first);assert.equal(h.calls.fleet,0);
});

test('enlarged map route arrows keep the dialog open while switching and calculating',()=>{
  const h=harness();h.set('area','1-4');h.set('mapExpanded',true);
  let tree=h.render(),dialog=h.find(tree,n=>n.type==='dialog');
  const next=h.find(dialog,n=>n.props['aria-label']==='下一条路线');
  assert(next&&!next.props.disabled);next.props.onClick();tree=h.render();
  const first=h.get('mapRoute');assert(first);dialog=h.find(tree,n=>n.type==='dialog');assert(dialog);
  h.find(dialog,n=>n.props['aria-label']==='下一条路线').props.onClick();tree=h.render();
  assert.notEqual(h.get('mapRoute'),first);dialog=h.find(tree,n=>n.type==='dialog');assert(dialog);
  h.find(dialog,n=>n.props['aria-label']==='上一条路线').props.onClick();tree=h.render();
  assert.equal(h.get('mapRoute'),first);assert(h.find(tree,n=>n.type==='dialog'));
  let closes=0;const element={open:true,ownerDocument:{activeElement:null},close(){closes++;this.open=false;}};
  h.find(tree,n=>n.type==='dialog').props.ref.current=element;h.set('working',true);h.render();
  const effect=()=>h.effects.filter(e=>String(e.fn).includes('mapDialog.current')).at(-1).fn();
  effect();assert.equal(closes,0);assert.equal(h.get('mapExpanded'),true);
  h.render({busy:true});effect();assert.equal(closes,1);assert.equal(h.get('mapExpanded'),false);
  assert.equal(h.calls.fleet,0);
});

test('ship cards retain editable empty slots and controls without loadout explanations or donor provenance',()=>{
  const h=harness();h.set('area','1-1');h.set('slots',[W.entry(h.store,2),null,null,null,null,null]);
  const tree=h.render(),text=node=>typeof node==='string'?node:(node?.children||[]).map(text).join(' ');
  assert(!h.find(tree,n=>n.props.className==='paa-wb-loadout-reasons'));
  assert(!text(tree).includes('配装理由'));assert(text(tree).includes('空槽'));
  assert(h.find(h.find(tree,n=>n.props.className==='paa-wb-ship-head'),n=>n.props.className==='paa-wb-ship-actions'));
  assert(!h.find(tree,n=>n.props.className==='paa-wb-ship-footer'));
  assert(!h.find(tree,n=>n.props.className?.includes('paa-wb-gear changed')));
  assert(!text(tree).includes('借用自'));
});

test('direct ship removal preserves remaining drafts and equipment clearing stays in its picker',()=>{
  for(const kind of ['normal','expedition']){
    const h=harness(kind),draft=[W.entry(h.store,2),W.entry(h.store,3),{...W.entry(h.store,4),keep:{0:true},pin:true},null,null,null];
    h.set('slots',draft);const before=JSON.stringify(h.store);
    const card=tree=>h.find(tree,n=>n.props['data-ship-id']===3);
    let tree=h.render();h.find(card(tree),n=>n.props.className==='paa-wb-replace').props.onClick();
    tree=h.render();const text=n=>typeof n==='string'?n:(n?.children||[]).map(text).join(' ');
    assert(!text(h.find(tree,n=>n.props.className==='paa-wb-popup')).includes('移除'));
    h.set('popup',null);tree=h.render({busy:true});assert(h.find(card(tree),n=>n.props.className==='paa-wb-remove').props.disabled);
    tree=h.render();h.find(card(tree),n=>n.props.className==='paa-wb-remove').props.onClick();
    assert.deepEqual(h.get('slots'),[draft[0],draft[2],null,null,null,null]);
    assert.equal(h.get('popup'),null);assert.equal(JSON.stringify(h.store),before);
    assert.equal(h.calls.fleet,0);assert.equal(h.calls.equipment,0);
    tree=h.render();h.find(tree,n=>n.props.className==='paa-wb-gear').props.onClick();tree=h.render();
    assert(text(h.find(tree,n=>n.props.className==='paa-wb-popup')).includes('清空此槽'));
  }
});

test('apply becomes the same-position stop action during execution even when the draft is invalid',()=>{
  for(const kind of ['normal','expedition']){
    const h=harness(kind);let stops=0,applies=0,stopEvent;
    const props={onStop:event=>{stops++;stopEvent=event;},onApply:()=>applies++};
    const button=tree=>h.find(tree,n=>n.props.className==='paa-primary paa-wb-apply');
    let action=button(h.render(props));assert.equal(action.children[0],'应用编成');assert(action.props.disabled);
    action=button(h.render({...props,busy:true}));
    assert.equal(action.children[0],'停止操作');assert.equal(action.props.disabled,false);const event={nativeEvent:{detail:0}};action.props.onClick(event);
    assert.equal(stops,1);assert.equal(stopEvent,event);assert.equal(applies,0);
    action=button(h.render({...props,busy:true,stopping:true}));
    assert.equal(action.children[0],'正在停止…');assert(action.props.disabled);action.props.onClick();assert.equal(stops,1);
    action=button(h.render(props));assert.equal(action.children[0],'应用编成');assert(action.props.disabled);
  }
});

test('normal and expedition application keep the currently equipped equivalent instance',async()=>{
  for(const kind of ['normal','expedition']){
    const h=harness(kind),fleet=kind==='normal'?1:2;
    h.store.const.$equips[500]={api_id:500,api_name:'测试主炮',api_type:[0,0,1,1],api_houg:5};
    h.store.const.$shipTypes[2]={api_equip_type:{1:1}};
    for(const id of [101,102])h.store.info.equips[id]={api_id:id,api_slotitem_id:500,api_level:0,api_alv:0};
    h.store.info.ships[2].api_slot=[101,-1];
    const slots=[{...W.entry(h.store,2),slots:[102,-1]}];h.set('slots',slots);
    const settings={kind,fleet,area:'3-5',target:'boss',phase:'',missionId:1,revision:0};
    const report=kind==='expedition'?await h.inspectDraft():W.inspect(h.service,h.store,slots,settings);assert(report.valid);if(kind==='normal')h.set('report',report);
    let received;const button=h.find(h.render({onApply:scheme=>{received=scheme;}}),n=>n.props.className==='paa-primary paa-wb-apply');
    assert(!button.props.disabled);button.props.onClick();
    assert.equal(received.ships[0].slots[0],101);assert.equal(h.get('slots')[0].slots[0],102);
  }
});

test('normal apply can include or exclude its planned base configuration',()=>{
  const h=harness(),slots=[W.entry(h.store,1)];h.set('area','6-4');h.set('slots',slots);
  const settings={kind:'normal',fleet:1,area:'6-4',target:'boss',phase:'',missionId:1,revision:0};
  const report=W.inspect(h.service,h.store,slots,settings);assert(report.valid);h.set('report',report);
  const planned={areaId:6,rid:1,mode:1,modePlanned:true,targets:['C','N'],slots:[{slotId:1,itemId:7,planned:true}]};
  const unchanged={areaId:6,rid:2,mode:0,slots:[]};
  h.set('landBaseDrafts',{'6-4':{bases:[planned,unchanged],warnings:[]}});
  let received;const render=()=>h.render({onApply:(scheme,options)=>{received={scheme,options};}});
  const option=tree=>h.find(tree,n=>n.props.className==='paa-wb-include-base');
  const button=tree=>h.find(tree,n=>n.props.className==='paa-primary paa-wb-apply');
  let tree=render(),checkbox=h.find(option(tree),n=>n.type==='input');
  assert.equal(checkbox.props.checked,true);assert.equal(button(tree).props['data-base'],true);
  assert(!button(tree).props.disabled);button(tree).props.onClick();
  assert.equal(received.options.landBase.area,'6-4');assert.equal(received.options.landBase.bases.length,1);
  assert.equal(received.options.landBase.bases[0].rid,1);assert(!('targets' in received.options.landBase.bases[0]));
  checkbox.props.onChange({target:{checked:false}});tree=render();checkbox=h.find(option(tree),n=>n.type==='input');
  assert.equal(checkbox.props.checked,false);assert.equal(button(tree).props['data-base'],false);assert.match(button(tree).props['data-tooltip'],/仅应用舰队/);
  button(tree).props.onClick();assert.equal(received.options,undefined);assert.deepEqual(received.scheme.ships.map(s=>s.id),[1]);
  assert.equal(h.get('landBaseDrafts')['6-4'].bases[0].slots[0].itemId,7,'the unchecked base plan is preserved');
  checkbox.props.onChange({target:{checked:true}});tree=render();button(tree).props.onClick();assert.equal(received.options.landBase.bases[0].rid,1);
  assert(!option(h.render({automaticOperations:false})),'the option is hidden with the application controls');
});

test('include-base application retains an unchanged sortie squadron so it can be supplied',()=>{
  const h=harness(),slots=[W.entry(h.store,1)];h.set('area','6-4');h.set('slots',slots);
  h.store.info.airbase=[{api_area_id:6,api_rid:1,api_action_kind:1,api_plane_info:[1,2,3,4].map(n=>
    ({api_squadron_id:n,api_slotid:n===3?7:0,api_state:n===3?1:0,api_count:0,api_max_count:n===3?18:0}))}];
  const report=W.inspect(h.service,h.store,slots,{kind:'normal',fleet:1,area:'6-4',target:'boss',phase:'',missionId:1,revision:0});
  assert(report.valid);h.set('report',report);
  const sortie={areaId:6,rid:1,mode:1,targets:['C','N'],slots:[{slotId:3,itemId:7,count:0,maxCount:18,state:1}]};
  const standby={areaId:6,rid:2,mode:0,slots:[]};
  h.set('landBaseDrafts',{'6-4':{bases:[sortie,standby],warnings:[]}});
  let received;const tree=h.render({onApply:(_scheme,options)=>{received=options;}});
  const button=h.find(tree,n=>n.props.className==='paa-primary paa-wb-apply');
  assert.equal(button.props['data-base'],true);button.props.onClick();
  assert.deepEqual(received.landBase.bases.map(base=>base.rid),[1]);
});
test('include-base application checks defense and standby teams using actual unplanned aircraft',()=>{
 const live=[{areaId:6,rid:1,mode:1,slots:[{itemId:1}]},
  {areaId:6,rid:2,mode:0,slots:[{itemId:2}]},{areaId:6,rid:3,mode:2,slots:[{itemId:3}]}];
 const drafts=[{...live[0],slots:[{itemId:99}]}, {...live[1],modePlanned:true,mode:0}, {...live[2],slots:[{itemId:88}]}];
 const bases=W.landBasesForApplication(drafts,live);
 assert.deepEqual(bases.map(base=>base.rid),[1,2,3]);
 assert.equal(bases[0].slots[0].itemId,1);assert.equal(bases[2].slots[0].itemId,3);
 assert.equal(bases[1],drafts[1]);
});

test('the base option appears only for a normal map with an observed or planned base',()=>{
 const h=harness(),option=tree=>h.find(tree,n=>n.props.className==='paa-wb-include-base');
 assert.equal(option(h.render()),undefined);
 h.set('area','6-4');h.store.info.airbase=[{api_area_id:6,api_rid:1,api_action_kind:0,api_plane_info:[]}];
 const checkbox=h.find(option(h.render()),n=>n.type==='input');assert.equal(checkbox.props.checked,true);
 const expedition=harness('expedition');assert.equal(option(expedition.render()),undefined);
});

test('the base option cannot change during calculations or pending result refresh',()=>{
 const h=harness(),slots=[W.entry(h.store,1)];h.set('area','6-4');h.set('slots',slots);
 h.store.info.airbase=[{api_area_id:6,api_rid:1,api_action_kind:0,api_plane_info:[]}];
 const settings={kind:'normal',fleet:1,area:'6-4',target:'boss',phase:'',missionId:1,revision:0};
 h.set('report',W.inspect(h.service,h.store,slots,settings));
 const option=()=>h.find(h.render(),n=>n.props.className==='paa-wb-include-base');
 const input=()=>h.find(option(),n=>n.type==='input');
 assert.equal(input().props.disabled,false);assert.equal(h.get('includeLandBase'),true);
 h.set('working',true);h.set('activity','complete');assert.equal(input().props.disabled,true);assert.equal(option().props['data-disabled'],true);
 input().props.onChange({target:{checked:false}});assert.equal(h.get('includeLandBase'),true);
 h.set('working',false);h.set('activity','');h.set('report',{valid:false});
 assert.equal(input().props.disabled,true,'the option stays disabled while results refresh');
 input().props.onChange({target:{checked:false}});assert.equal(h.get('includeLandBase'),true);
 h.set('report',W.inspect(h.service,h.store,slots,settings));assert.equal(input().props.disabled,false);
 input().props.onChange({target:{checked:false}});assert.equal(h.get('includeLandBase'),false);
});

test('automatic operations off hides the entire application module, preserves drafts, and keeps stop available',()=>{
  for(const kind of ['normal','expedition']){
    const h=harness(kind),slots=[W.entry(h.store,1),null,null,null,null,null];h.set('slots',slots);
    const module=tree=>h.find(tree,n=>n.props.className==='paa-wb-apply-controls');
    const before=JSON.stringify(h.get('slots'));
    assert(module(h.render({automaticOperations:true})));
    const off=h.render({automaticOperations:false});
    assert.equal(module(off),undefined);
    assert(h.find(off,n=>n.props.className==='paa-wb-complete'));
    assert(h.find(off,n=>n.type==='button'&&n.children.includes('一键清空')));
    assert.equal(JSON.stringify(h.get('slots')),before);
    let stops=0;const running=h.render({automaticOperations:false,busy:true,onStop:()=>stops++});
    const stop=h.find(running,n=>n.type==='button'&&n.children.includes('停止操作'));
    assert(stop);stop.props.onClick();assert.equal(stops,1);
    assert(module(h.render({automaticOperations:true})));
    assert.equal(JSON.stringify(h.get('slots')),before);
  }
});

test('ineligible expeditions and impossible Boss routes warn on apply without blocking intentional application',async()=>{
  for(const kind of ['expedition','normal']){
    const h=harness(kind),fleet=kind==='expedition'?2:1,slots=[W.entry(h.store,1)],settings={kind,fleet,area:'3-5',target:'boss',phase:'',missionId:1,revision:0};
    h.set('slots',slots);
    const report=kind==='expedition'?await h.inspectDraft():W.inspect(h.service,h.store,slots,settings);
    assert(report.valid);
    if(kind==='expedition')report.expedition={...report.expedition,eligible:false};
    else report.route={...report.route,verdict:'unreachable',probability:0,chanceRange:[0,0]};
    h.set('report',report);let applied=0;
    const button=props=>h.find(h.render({onApply:()=>applied++,...props}),n=>n.props.className==='paa-primary paa-wb-apply');
    let action=button();assert.equal(action.props['data-warning'],true);assert(!action.props.disabled);
    assert.match(action.children[0],kind==='expedition'?/未达标/:/不可达/);
    action.props.onClick();assert.equal(applied,1);
    action=button({busy:true});assert.equal(action.children[0],'停止操作');assert.equal(action.props['data-warning'],false);
    if(kind==='expedition')report.expedition.eligible=true;
    else report.route={...report.route,verdict:'possibleRandom',probability:.4,chanceRange:[.4,.4]};
    h.set('report',{...report});
    action=button();assert.equal(action.children[0],'应用编成');assert.equal(action.props['data-warning'],false);
  }
});

test('normal apply combines supply guidance with route warnings without changing availability',()=>{
  const {setLocale}=require('../../src/shared/i18n'),h=harness(),slots=[W.entry(h.store,1)],settings={kind:'normal',fleet:1,area:'3-5',target:'boss',phase:'',missionId:1,revision:0};
  h.set('slots',slots);h.service.getExperimentalSettings=()=>({recognitionMode:'controls'});
  const report=W.inspect(h.service,h.store,slots,settings);assert(report.valid);report.route={...report.route,verdict:'possibleRandom',probability:.4,chanceRange:[.4,.4]};h.set('report',report);
  const action=props=>h.find(h.render(props),n=>n.props.className==='paa-primary paa-wb-apply');
  assert.equal(action().children[0],'应用编成');
  h.store.info.ships[1].api_fuel--;
  h.set('supplyRevision',h.get('supplyRevision')+1);
  let button=action();assert.equal(button.children[0],'应用并补给');assert.equal(button.props.disabled,false);
  assert.match(button.props['data-tooltip'],/尝试自动补给/);
  h.set('report',{...report,route:{...report.route,verdict:'unreachable',probability:0,chanceRange:[0,0]}});
  button=action();assert.match(button.children[0],/不可达/);assert.equal(button.props['data-warning'],true);
  assert.match(button.props['data-tooltip'],/尝试自动补给/);assert.equal(button.props.disabled,false);
  try{setLocale('ja-JP');button=action();assert.match(button.props['data-tooltip'],/自動補給/);assert(!button.props['data-tooltip'].includes('点击应用'));}finally{setLocale('zh-CN');}
  h.service.getExperimentalSettings=()=>({recognitionMode:'image'});button=action();assert.match(button.children[0],/不可达/);assert(!button.props['data-tooltip'].includes('尝试自动补给'));
  h.set('report',report);button=action();assert.equal(button.children[0],'应用编成');
  h.store.info.ships[1].api_fuel=undefined;h.set('supplyRevision',h.get('supplyRevision')+1);
  button=action();assert.equal(button.children[0],'应用编成');assert.match(button.props['data-tooltip'],/配装后补给需求待确认/);
  h.set('report',{valid:false});button=action();assert(button.props.disabled);assert.match(button.props['data-tooltip'],/配装后补给需求待确认/);
  button=action({busy:true});assert.equal(button.children[0],'停止操作');assert(!button.props['data-tooltip'].includes('补给'));
});

test('normal supply polling detects in-place updates without rerunning fleet inspection and pauses when hidden or busy',async t=>{
  const h=harness(),slots=[W.entry(h.store,1)],settings={kind:'normal',fleet:1,area:'3-5',target:'boss',phase:'',missionId:1,revision:0};
  h.set('slots',slots);h.service.getExperimentalSettings=()=>({recognitionMode:'controls'});
  const initial=W.inspect(h.service,h.store,slots,settings);initial.route={...initial.route,verdict:'possibleRandom',probability:.4,chanceRange:[.4,.4]};h.set('report',initial);
  const timers=new Set();t.mock.method(global,'setInterval',fn=>{timers.add(fn);return fn;});t.mock.method(global,'clearInterval',fn=>timers.delete(fn));
  const watcher=props=>{h.effects.length=0;h.render(props);return h.effects.find(({fn})=>String(fn).includes('previousSupply=kind')).fn();};
  const button=props=>h.find(h.render(props),n=>n.props.className==='paa-primary paa-wb-apply');
  let stop=watcher();const revision=h.get('revision'),report=h.get('report'),before=h.get('supplyRevision');
  h.store.info.ships[1].api_fuel--;for(const tick of timers)tick();
  assert.equal(h.get('supplyRevision'),before+1);assert.equal(h.get('revision'),revision);assert.equal(h.get('report'),report);
  assert.equal(button().children[0],'应用并补给');stop();
  assert.equal(watcher({hidden:true}),undefined);assert.equal(timers.size,0);
  h.store.info.ships[1].api_fuel++;button({hidden:true});
  assert.equal(button().children[0],'应用编成','hidden resume refreshes the frozen supply observation');
  assert.equal(watcher({busy:true}),undefined);assert.equal(timers.size,0);
  h.store.info.ships[1].api_fuel--;button({busy:true});
  h.render();const resume=h.inspectionEffect().fn();await new Promise(resolve=>setTimeout(resolve,110));resume?.();
  const resumed=button();assert.match(resumed.props['data-tooltip'],/尝试自动补给/,'busy resume refreshes after inspection');
  assert.equal(h.get('revision'),revision);assert.equal(h.calls.fleet,0);assert.equal(h.calls.equipment,0);
});

test('equipment popup groups and filters categories without hiding equipment beyond the first eighty rows',()=>{
  const h=harness();h.store.const.$shipTypes[3]={api_equip_type:{6:1,12:1}};
  for(let i=0;i<81;i++){
    h.store.const.$equips[1000+i]={api_id:1000+i,api_name:`测试飞机${i}`,api_type:[0,0,6,6]};
    h.store.info.equips[101+i]={api_id:101+i,api_slotitem_id:1000+i};
  }
  h.store.const.$equips[2000]={api_id:2000,api_name:'测试电探',api_type:[0,0,12,11],api_saku:3};
  h.store.info.equips[999]={api_id:999,api_slotitem_id:2000};
  h.set('slots',[W.entry(h.store,1)]);h.set('popup',{index:0,slot:0});
  let tree=h.render();
  assert.equal(h.find(tree,n=>n.type==='table'&&n.props.className==='paa-equipment-table').props['aria-rowcount'],83);
  const switchGroup=label=>{
    const group=h.find(tree,n=>n.props['aria-label']==='装备大类');
    h.find(group,n=>n.type==='button'&&n.children.includes(label)).props.onClick();tree=h.render();
  };
  switchGroup('航空');assert(h.find(tree,n=>n.props['data-category']==='1'));
  switchGroup('辅助');h.find(tree,n=>n.props['data-category']==='9').props.onClick();
  tree=h.render();assert.equal(h.find(tree,n=>n.type==='table').props['aria-rowcount'],2);
  h.find(tree,n=>n.props['data-equipment-index']===0).props.onClick();
  assert.equal(h.get('slots')[0].slots[0],999);assert(h.get('slots')[0].keep[0]);
  assert.equal(h.get('popup'),null);
  h.store.info.equips[998]={api_id:998,api_slotitem_id:2000}; // same configuration, different instance
  tree=h.render();h.find(tree,n=>n.props.className==='paa-wb-gear kept').props.onClick();
  tree=h.render();assert(h.find(tree,n=>n.props['data-category']==='9').props['aria-pressed']);
  const option=h.find(tree,n=>n.props['data-equipment-index']===0);
  assert.equal(option.props.className,'paa-wb-equipment-option');
  const stats=h.find(tree,n=>n.type==='td'&&n.props['data-column']==='los');
  assert.equal(h.find(stats,n=>n.props.className==='paa-equipment-stat-value').children[0],'+3');
  assert.equal(option.props['aria-current'],'true');assert(h.find(option,n=>n.props.className==='paa-wb-equipment-current'));
  assert.equal(h.find(tree,n=>n.type==='table').props['aria-rowcount'],2);
  assert.equal(h.find(option,n=>n.type==='strong').children[0],'测试电探');
  h.set('popup',null);tree=h.render();h.find(tree,n=>n.props.className==='paa-wb-gear').props.onClick();
  tree=h.render();assert(!h.find(tree,n=>n.props['aria-label']==='装备细类'),'empty slot resets the category');
  assert(!h.find(tree,n=>n.props.className==='paa-wb-equipment-current'),'empty slot must not highlight another slot or a duplicate');
  h.store.info.equips[101].api_level=6;h.store.info.equips[101].api_alv=7;
  tree=h.render();const upgraded=h.find(tree,n=>n.props.className==='paa-equipment-quality');
  assert.equal(upgraded.children[0],'★6');
  assert.equal(h.find(upgraded,n=>n.props.className==='paa-aircraft-proficiency').props.alt,'熟练度 7');
  h.store.info.equips[101].api_level=0;tree=h.render();
  const withoutStars=h.find(tree,n=>n.props.className==='paa-equipment-quality');
  assert.equal(withoutStars.children[0],'');
  assert.equal(h.find(withoutStars,n=>n.props.className==='paa-aircraft-proficiency').props.alt,'熟练度 7');
  h.store.info.equips[101].api_alv=0;tree=h.render();
  assert(!h.find(tree,n=>n.props.className==='paa-equipment-quality'));
});

test('route details render separate combinations and clear current-rule highlights when the draft changes',()=>{
  const h=harness(),slots=[1,2,3,4,5,6].map(id=>W.entry(h.store,id));
  h.set('area','5-2');h.set('mapRoute','guide:5-2-02');h.set('slots',slots);
  h.set('report',W.inspect(h.service,h.store,slots,{kind:'normal',fleet:1,area:'5-2',target:'boss',phase:'',missionId:1,revision:0}));
  let tree=h.render();
  const detail=h.find(tree,n=>n.props.className==='paa-wb-route-requirements');
  const text=n=>typeof n==='string'?n:(n?.children||[]).map(text).join(' ');
  assert(text(detail).includes('≥ 63 且 < 70'));
  const combinations=h.find(detail,n=>n.type==='ul'&&n.children.length===5);
  assert(combinations,'Yubari combinations get five distinct rows');
  const numbers=combinations.children.map(n=>h.find(n,x=>x.props.className==='paa-wb-rule-number').children[0]);
  const parent=numbers[0].slice(0,numbers[0].lastIndexOf('.'));
  assert.deepEqual(numbers,Array.from({length:5},(_,i)=>`${parent}.${i+1}`));
  assert(text(detail).includes('5.1'));assert(text(detail).includes('5.2'));
  assert(h.find(detail,n=>n.props['data-state']==='matched'),'a checked fleet has a matched rule');
  h.set('slots',slots.slice(0,5));tree=h.render();
  const pending=h.find(tree,n=>n.props['data-result-region']==='route');
  assert.equal(pending.props['aria-busy'],true);
  assert.equal(pending.children[0].props['aria-hidden'],true,'stale rules remain mounted under the veil but inaccessible');
});

test('numeric route references keep normal condition highlights without sample-count warnings',()=>{
  const h=harness(),slots=[1,2,3,4,5,6].map(id=>W.entry(h.store,id));
  h.set('area','2-5');h.set('mapRoute','guide:2-5-07');h.set('slots',slots);
  const report=W.inspect(h.service,h.store,slots,{kind:'normal',fleet:1,area:'2-5',target:'boss',phase:'',missionId:1,revision:0});
  report.route.lineOfSight={status:'estimate',rawScoresByCoefficient:{1:100},scoresByCoefficient:{1:100}};
  h.set('report',report);
  const tree=h.render(),text=n=>typeof n==='string'?n:(n?.children||[]).map(text).join(' ');
  const detail=h.find(tree,n=>n.props.className==='paa-wb-route-requirements');
  const gate=h.find(detail,n=>n.props.className==='paa-wb-route-rule'&&text(n).includes('战舰')&&text(n).includes('最多 3 艘'));
  assert(gate);assert.equal(gate.props['data-state'],'estimated');
  assert(text(detail).includes('< 49')&&text(detail).includes('继续判断'));
  assert(text(detail).includes('按配装估算命中'));assert(text(gate).includes('≈'));
  assert(!/样本不足|疑似固定|规则待确认/.test(text(detail)));
  assert.equal(h.calls.fleet+h.calls.equipment,0,'displaying rules never launches a search');
});

test('pending calculations keep result subtrees mounted under an inert loading overlay until rechecked',()=>{
  const h=harness(),slots=[W.entry(h.store,2)],settings={kind:'normal',fleet:1,area:'1-1',target:'boss',phase:'',missionId:1,revision:0};
  h.store.const.$ships[2].api_stype=4;h.set('area','1-1');h.set('slots',slots);h.set('mapRoute',W.mapOverview('1-1').options[0].key);
  h.set('report',W.inspect(h.service,h.store,slots,settings));
  const region=(tree,key)=>h.find(tree,n=>n.props['data-result-region']===key);
  const settled=h.render(),routeContent=region(settled,'route').children[0].children,metricContent=region(settled,'metrics').children[0].children;
  h.set('report',{valid:false});h.set('slots',[{...slots[0],slots:[-1,-1]}]);
  h.set('working',true);h.set('activity','equipment');
  const pending=h.render();
  for(const [key,content] of [['route',routeContent],['metrics',metricContent]]){
    const block=region(pending,key);assert.equal(block.props['aria-busy'],true);
    assert.equal(block.children[0].props['aria-hidden'],true);
    assert.deepEqual(block.children[0].children,content,'the result geometry must not be replaced by empty placeholders');
    assert.equal(block.children[0].props.inert,'','stale content cannot be clicked or focused under the overlay');
    if(key==='route'){
      const overlay=h.find(pending,n=>n.props.className==='paa-wb-calculating paa-wb-shared-calculation');assert.equal(overlay.props.role,'status');
      assert.equal(overlay.children[0].props.className,'paa-wb-calculation-label');
      assert.equal(overlay.children[0].children[1],'计算中…');
    }else assert(!block.children[1],'the right-side metrics do not render a second veil');
  }
  const right=h.find(pending,n=>n.props.className==='paa-wb-right');
  const rightOverlay=h.find(right,n=>n.props.className==='paa-wb-calculating paa-wb-fleet-overlay');
  assert(rightOverlay,'the right-side result area has a single shared veil');
  assert.equal(h.find(pending,n=>n.props.className==='paa-primary paa-wb-apply').props.disabled,true);
  h.set('working',false);h.set('activity','');h.set('report',W.inspect(h.service,h.store,h.get('slots'),settings));
  const finished=h.render();assert.equal(region(finished,'metrics').props['aria-busy'],false);
  assert.equal(region(finished,'metrics').children[0].props['aria-hidden'],undefined);
  assert.equal(region(finished,'metrics').children[0].props.inert,undefined);
  h.set('slots',[]);h.set('report',{valid:false});
  assert.equal(region(h.render(),'route').props['aria-busy'],false,'clearing a fleet must clear stale results rather than wait forever');
});

test('map stays manual, prepared styles switch immediately, and ship replacement only requests equipment',async()=>{
  const h=harness();let tree=h.render();
  assert(!h.control(tree,'目的'),'only the supported clear purpose is shown as text');
  assert(h.find(tree,n=>n.props.className==='paa-wb-left').children.includes(h.find(tree,n=>n.props.className==='paa-wb-context-controls')));
  assert(h.find(tree,n=>n.props.className==='paa-wb-right').children.includes(h.find(tree,n=>n.props.className==='paa-wb-command-area')));
  assert(h.find(tree,n=>n.type==='svg'&&n.props.role==='group'),'map exists before full search');
  await h.control(tree,'攻略流派').props.onChange({target:{value:'guide:3-5-05'}});
  assert.equal(h.calls.fleet,0,'no automatic full search before first completion');
  tree=h.render();await h.find(tree,n=>n.props.className==='paa-wb-complete').props.onClick();
  assert.equal(h.get('slots')[0].id,1);assert.equal(h.calls.fleet,1);
  tree=h.render();await h.control(tree,'攻略流派').props.onChange({target:{value:'guide:3-5-01'}});
  assert.equal(h.get('slots')[0].id,2);assert.equal(h.calls.fleet,1,'prepared route reused');
  tree=h.render();h.find(tree,n=>n.props.className==='paa-wb-replace').props.onClick();
  tree=h.render();await h.find(tree,n=>n.props['data-ship-index']!==undefined&&n.props.key===3).props.onClick();
  assert.equal(h.get('slots')[0].id,3);assert(h.get('slots')[0].pin);
  assert.equal(h.calls.equipment,1);assert.equal(h.calls.fleet,1);
  h.set('excluded',[1]);h.set('error','旧提示');
  const storeBefore=JSON.stringify(h.store);
  tree=h.render();h.find(tree,n=>n.type?.name==='AreaPicker').props.onChange('1-1');
  assert.deepEqual(h.get('slots'),Array(6).fill(null));assert.deepEqual(h.get('report'),{valid:false});
  assert.deepEqual(h.get('choices'),[]);assert.deepEqual(h.get('excluded'),[]);
  for(const name of ['error','notice','mapRoute','search','activity'])assert.equal(h.get(name),'',name);
  assert.equal(h.get('draftContext'),null);assert.equal(h.get('popup'),null);
  assert.equal(h.calls.fleet,1);assert.equal(h.calls.equipment,1);assert.equal(JSON.stringify(h.store),storeBefore);
  tree=h.render();assert(h.find(tree,n=>n.type==='svg'&&n.props.role==='group'),'new map still shows without a draft');
});

test('route selection can be cleared after completion without selecting a fallback or changing the fleet',async()=>{
  for(const area of ['3-5','2-2']){
    const h=harness();h.set('area',area);
    const option=W.mapOverview(area).options[0],label=area==='3-5'?'攻略流派':'参考路线';
    h.service.recommendNormalFleet=()=>{h.calls.fleet++;return {
      recommendations:[{routeKey:option.key,scheme:W.scheme([W.entry(h.store,2)],1)}]};};
    let tree=h.render();await h.find(tree,n=>n.props.className==='paa-wb-complete').props.onClick();
    h.set('nodeId',option.nodes.at(-1));h.set('error','旧路线提示');
    const before=JSON.stringify(h.get('slots'));
    tree=h.render();const select=h.control(tree,label);
    assert(!select.children.find(n=>n.props.value==='').props.disabled);
    await select.props.onChange({target:{value:''}});tree=h.render();
    assert.equal(h.control(tree,label).props.value,'');assert.equal(h.get('nodeId'),null);
    assert.equal(h.get('notice'),'');assert.equal(h.get('error'),'');
    assert.equal(h.calls.fleet,1);assert.equal(h.calls.equipment,0);
    assert.equal(JSON.stringify(h.get('slots')),before);
    assert(!h.find(tree,n=>n.props.className==='paa-real-route'));
    assert(!h.find(tree,n=>n.props.className==='paa-map-selection'));
    assert(!h.find(tree,n=>n.props.className==='paa-wb-route-requirements'));
    assert(h.find(tree,n=>n.props.className==='paa-wb-arrival'&&h.find(n,x=>x.type==='strong'&&x.children.includes('—'))));
    await h.control(tree,label).props.onChange({target:{value:option.key}});
    assert.equal(h.get('mapRoute'),option.key);assert.equal(h.calls.fleet,1,'reselect reuses prepared recommendations');
  }
});

test('failed recommendations keep the draft, but obsolete results cannot refill a changed map',async()=>{
  const h=harness();let tree=h.render();
  await h.find(tree,n=>n.props.className==='paa-wb-complete').props.onClick();
  h.set('slots',h.get('slots').map(s=>s?{...s,pin:true}:null)); // invalidate cached fixed context
  h.service.recommendNormalFleet=()=>({recommendations:[]});
  tree=h.render();await h.control(tree,'攻略流派').props.onChange({target:{value:'guide:3-5-05'}});
  assert.equal(h.get('slots')[0].id,2);assert(h.get('error'));assert.equal(h.get('working'),false);
  let finish;h.service.recommendNormalFleet=()=>new Promise(resolve=>{finish=resolve;});
  tree=h.render();const pending=h.find(tree,n=>n.props.className==='paa-wb-complete').props.onClick();
  await new Promise(resolve=>setTimeout(resolve,30));
  tree=h.render();h.find(tree,n=>n.type?.name==='AreaPicker').props.onChange('1-1');h.render();
  finish({recommendations:[{routeKey:'guide:3-5-05',scheme:W.scheme([W.entry(h.store,1)],1)}]});await pending;
  assert.deepEqual(h.get('slots'),Array(6).fill(null));assert.equal(h.get('working'),false);assert.equal(h.get('error'),'');
});

test('global exclusions invalidate cached and in-flight recommendations while preserving the draft',async()=>{
  const h=harness(),F=require('../../src/config/recommendation_filters');
  let filters={...F.DEFAULTS.normal};const render=()=>h.render({automaticFilters:filters});
  let tree=render();await h.find(tree,n=>n.props.className==='paa-wb-complete').props.onClick();
  const before=JSON.stringify(h.get('slots'));assert.equal(h.calls.fleet,1);
  tree=render();await h.control(tree,'攻略流派').props.onChange({target:{value:'guide:3-5-05'}});
  assert.equal(h.calls.fleet,1,'same settings reuse prepared alternatives');
  filters={...filters,minLevel:60};tree=render();
  await h.find(tree,n=>n.props.className==='paa-wb-complete').props.onClick();
  assert.equal(h.calls.fleet,2,'new filter settings cannot reuse previous results');
  filters={...filters,minLevel:70};
  let finish;h.service.recommendNormalFleet=()=>new Promise(resolve=>{finish=resolve;});
  tree=render();const pending=h.find(tree,n=>n.props.className==='paa-wb-complete').props.onClick();
  await new Promise(resolve=>setTimeout(resolve,30));
  const current=JSON.stringify(h.get('slots'));filters={...filters,minLevel:80};render();
  finish({recommendations:[{routeKey:'guide:3-5-05',scheme:W.scheme([W.entry(h.store,8)],1)}]});await pending;
  assert.equal(JSON.stringify(h.get('slots')),current);assert.equal(h.get('working'),false);assert(before);
});

test('obsolete recommendation errors cannot restore old-map feedback',async()=>{
  const h=harness();let fail;
  h.service.recommendNormalFleet=()=>new Promise((resolve,reject)=>{fail=reject;});
  let tree=h.render();const pending=h.find(tree,n=>n.props.className==='paa-wb-complete').props.onClick();
  await new Promise(resolve=>setTimeout(resolve,30));
  tree=h.render();h.find(tree,n=>n.type?.name==='AreaPicker').props.onChange('1-1');
  fail(Error('旧海域计算失败'));await pending;
  assert.deepEqual(h.get('slots'),Array(6).fill(null));assert.equal(h.get('error'),'');
  assert.equal(h.get('activity'),'');assert.equal(h.get('working'),false);
});

test('fleet air thresholds follow the selected map path while fleet power keeps the current loadout',()=>{
  const h=harness(),slots=[W.entry(h.store,2)];h.set('slots',slots);h.set('mapRoute','guide:3-5-01');
  h.set('report',{valid:true,scheme:W.scheme(slots,1),
    settingsKey:JSON.stringify({kind:'normal',fleet:1,area:'3-5',target:'boss',phase:'',missionId:1,revision:0}),
    profile:W.selectedMapProfile(W.mapOverview('3-5'),'guide:3-5-05'),metrics:{airPower:{status:'range',min:500,max:501,
      slots:[{aircraftType:45,planes:[25,25],effectiveAntiAir:[100,100.2],proficiencyBonus:[0,0]}]}},
    route:{verdict:'guaranteed',airControl:{assessment:{superiority:{required:381}},profiles:[
      {route:'guide:3-5-05',superiority:381,supremacy:762},{route:'guide:3-5-01',superiority:35,supremacy:69}]}}});
  const tree=h.render(),metric=h.find(tree,n=>n.props.className==='paa-wb-metric air');
  assert(h.find(metric,n=>n.type==='small').children[0].includes('空优 35 · 空确 69'));
  assert(h.find(metric,n=>n.type==='strong').children[0].includes('500'));
  assert.equal(metric.props['data-tone'],'green');assert.equal(h.find(metric,n=>n.type==='strong').props['data-label'],'我方');
  assert(h.find(metric,n=>n.props.className==='paa-wb-metric-state').children.includes('全程空确'));
  assert.match(metric.props['data-tooltip'],/保守估算|不是实战保证/);
  h.set('mapRoute','');const cleared=h.find(h.render(),n=>n.props.className==='paa-wb-metric air');
  assert(!h.find(cleared,n=>n.type==='small'));
  assert(h.find(cleared,n=>n.type==='strong').children[0].includes('500'),'clearing the route keeps current fleet air power');
});

test('the 5-5 air header shows possible Boss cover without a percentage or hiding the strongest threshold',()=>{
  const h=harness(),slots=[W.entry(h.store,2)];
  h.store.info.maps={55:{api_gauge_type:1,api_required_defeat_count:5,api_defeat_count:5}};
  h.set('slots',slots);h.set('area','5-5');h.set('mapRoute','guide:5-5-upper-cruisers');
  h.set('report',{valid:true,scheme:W.scheme(slots,1),
    settingsKey:JSON.stringify({kind:'normal',fleet:1,area:'5-5',target:'boss',phase:'',missionId:1,revision:0}),
    route:{verdict:'guaranteed',encounterStage:'after'},metrics:{airPower:{status:'range',min:315,max:315,
      slots:[{aircraftType:45,planes:[1,1],effectiveAntiAir:[315,315],proficiencyBonus:[0,0]}]}}});
  const metric=h.find(h.render(),n=>n.props.className==='paa-wb-metric air');
  assert.equal(metric.props['data-tone'],'gold');
  assert(h.find(metric,n=>n.props.className==='paa-wb-metric-state').children.includes('Boss 可能空优'));
  assert.equal(metric.props['aria-label'],'制空 315，Boss 可能空优');
  assert.match(h.find(metric,n=>n.type==='small').children[0],/空优 356/);
});

test('estimated air superiority and supremacy use the corresponding result colors',t=>{
  const original=W.fleetSummary;let state='预计全程空优',stateCode='superiority';
  t.mock.method(W,'fleetSummary',(...args)=>{const summary=original(...args);return {...summary,air:{...summary.air,state,stateCode,bad:false}};});
  for(const [value,code,tone] of [['预计全程空优','superiority','blue'],['预计全程空确','supremacy','green'],['全程空优','superiority','blue'],['全程空确','supremacy','green'],['损耗待确认','unknown','neutral']]){
    state=value;stateCode=code;const h=harness(),slots=[W.entry(h.store,2)];h.set('slots',slots);h.set('mapRoute','guide:3-5-01');
    h.set('report',{valid:true,scheme:W.scheme(slots,1),
      settingsKey:JSON.stringify({kind:'normal',fleet:1,area:'3-5',target:'boss',phase:'',missionId:1,revision:0}),
      route:{verdict:'guaranteed'},metrics:{airPower:{status:'range',min:500,max:501}}});
    const metric=h.find(h.render(),n=>n.props.className==='paa-wb-metric air');
    assert.equal(metric.props['data-tone'],tone,value);
  }
});

test('unavailable routes cannot be selected until clear, which also clears the route selection',async()=>{
  const h=harness();h.set('area','2-2');const options=W.mapOverview('2-2').options;
  const missing={code:'missingRoutingShips',from:'C',to:'E',compact:true,text:'C → E：神風：未持有',
    choices:[[{prefixes:['神風'],min:1,available:0,missingAll:true,ships:[],missingPrefixes:[],text:'神風：未持有'}]]};
  h.service.recommendNormalFleet=args=>{h.calls.fleet++;return {routeResults:options.map((o,i)=>({...o,status:i===1?'notFound':'available',
    chance:i===1?null:{min:1,max:1,probability:1},recommendationIndex:i===1?null:i===0?0:1,diagnostics:i===1?{briefWarnings:['C → E：带路条件未满足',missing.text],briefWarningDetails:[missing]}:null})),
    recommendations:[0,2].map((i,j)=>({routeKey:options[i].key,scheme:W.scheme([W.entry(h.store,j+2)],1)}))};};
  await h.control(h.render(),'参考路线').props.onChange({target:{value:options[2].key}});
  await h.find(h.render(),n=>n.props.className==='paa-wb-complete').props.onClick();assert.equal(h.get('mapRoute'),options[2].key);
  await h.control(h.render(),'参考路线').props.onChange({target:{value:options[1].key}});
  assert.equal(h.get('mapRoute'),options[2].key);assert.equal(h.calls.fleet,1);
  h.set('excluded',[8]);h.set('nodeId','A');h.set('pathIndex',1);
  h.find(h.render(),n=>n.type==='button'&&n.children.includes('一键清空')).props.onClick();
  assert.equal(h.get('mapRoute'),'');assert(h.get('slots').every(s=>!s));assert.deepEqual(h.get('choices'),[]);
  assert.deepEqual(h.get('excluded'),[]);assert.equal(h.get('nodeId'),null);assert.equal(h.get('pathIndex'),0);
  await h.control(h.render(),'参考路线').props.onChange({target:{value:options[1].key}});
  assert.equal(h.get('mapRoute'),options[1].key);assert.equal(h.calls.fleet,1,'preselection does not calculate');
  await h.find(h.render(),n=>n.props.className==='paa-wb-complete').props.onClick();
  assert.equal(h.get('mapRoute'),options[1].key);assert.equal(h.get('error'),'');
  const warning=h.find(h.render(),n=>n.props['aria-label']==='推荐路线受阻条件');
  assert.deepEqual(warning.children.map(n=>n.children.join('')),['C → E：带路条件未满足',missing.text]);
  const {setLocale}=require('../../src/shared/i18n');
  try{
    setLocale('ja-JP');const translated=h.find(h.render(),n=>n.props['aria-label']==='推奨ルートの阻害条件');
    assert(translated);assert.equal(translated.children[1].children.join(''),'C → E：神風：未所持');
    assert.equal(h.calls.fleet,2,'language changes do not trigger another recommendation');
  }finally{setLocale('zh-CN');}
});

test('same-scheme route switches and pin or keep changes retain inspected probabilities',async()=>{
  const h=harness(),settings={kind:'normal',fleet:1,area:'2-3',target:'boss',phase:'',missionId:1,revision:0};
  h.store.const.$ships[1].api_stype=16;h.store.const.$ships[2].api_stype=3;
  const slots=[1,2,3,4,5,6].map(id=>W.entry(h.store,id)),options=W.mapOverview('2-3').options.slice(0,2);
  h.set('area','2-3');h.set('slots',slots);h.set('mapRoute',options[0].key);
  const report=W.inspect(h.service,h.store,slots,settings);assert(report.valid);h.set('report',report);
  const marker=(tree,edge)=>h.find(tree,n=>n.props.className==='paa-map-probability'&&n.props['data-edge']===edge);
  assert.equal(marker(h.render(),'G>I').props['data-probability'],0.65);

  h.set('popup',{index:0});
  const pin=h.find(h.render(),n=>n.props['data-ship-index']!==undefined&&n.props.key===1);
  assert(pin);const fitting=pin.props.onClick();
  assert.equal(h.get('slots')[0].pin,true);assert.equal(h.get('report'),report,'pin metadata must not invalidate the same hull and loadout');
  assert(marker(h.render(),'G>I'));await fitting;assert.equal(h.get('report'),report);
  h.set('popup',{index:0,slot:0});
  h.find(h.render(),n=>n.type==='button'&&n.children.includes('清空此槽')).props.onClick();
  assert.equal(h.get('slots')[0].keep[0],true);assert.equal(h.get('report'),report,'reserving an already empty slot changes no route inputs');
  h.set('popup',{index:0,slot:0});
  h.find(h.render(),n=>n.type==='button'&&n.children.includes('交给自动配装')).props.onClick();
  assert.equal(h.get('report'),report);assert(marker(h.render(),'G>I'));

  h.set('choices',options);h.set('draftContext',normalDraftContext('2-3'));
  h.service.recommendNormalFleet=()=>({routeResults:options.map((o,i)=>({...o,chance:{min:1,max:1},recommendationIndex:i})),
    recommendations:options.map(o=>({routeKey:o.key,scheme:W.scheme(slots,1)}))});
  const pending=h.control(h.render(),'参考路线').props.onChange({target:{value:options[1].key}});
  assert.equal(h.get('report'),report,'the current draft remains inspected while the alternative is loading');
  assert.equal(marker(h.render(),'G>I').props['data-probability'],.65,'a shared branch keeps the same conditional odds after changing presets');
  await pending;
  assert.equal(h.get('error'),'');assert(h.get('report').valid);
  assert.deepEqual(h.get('report').scheme,W.scheme(h.get('slots'),1));
  assert(h.find(h.render(),n=>n.props.className==='paa-map-probability'),'the first completed render has the new route probabilities');
  const inspectEffect=h.inspectionEffect();
  assert.equal(inspectEffect.fn(),undefined,'an already matching report must not schedule another delayed inspection');
});

test('a route recommendation inspects the final changed hulls before the first completed render',async()=>{
  const h=harness(),settings={kind:'normal',fleet:1,area:'2-3',target:'boss',phase:'',missionId:1,revision:0};
  h.store.const.$ships[1].api_stype=16;h.store.const.$ships[2].api_stype=3;h.store.const.$ships[8].api_stype=11;
  const before=[1,2,3,4,5,6].map(id=>W.entry(h.store,id)),after=[8,2,3,4,5,6].map(id=>W.entry(h.store,id));
  const options=W.mapOverview('2-3').options.slice(0,2),old=W.inspect(h.service,h.store,before,settings);
  h.set('area','2-3');h.set('slots',before);h.set('mapRoute',options[0].key);h.set('report',old);
  h.set('choices',options);h.set('draftContext',normalDraftContext('2-3'));
  h.service.recommendNormalFleet=()=>({routeResults:options.map((o,i)=>({...o,chance:{min:1,max:1},recommendationIndex:i})),
    recommendations:options.map((o,i)=>({routeKey:o.key,scheme:W.scheme(i?after:before,1),route:{obsolete:true}}))});
  await h.control(h.render(),'参考路线').props.onChange({target:{value:options[1].key}});
  assert.equal(h.get('error'),'');assert.deepEqual(h.get('slots').map(s=>s?.id),[8,2,3,4,5,6]);
  const report=h.get('report'),expected=W.inspect(h.service,h.store,h.get('slots'),settings);
  assert(report.valid);assert.notEqual(report,old);assert.equal(report.settingsKey,JSON.stringify(settings));
  assert.deepEqual(report.scheme,expected.scheme);assert.deepEqual(report.route,expected.route,'reinspect the merged draft rather than trusting the cached recommendation report');
  const tree=h.render(),profile=W.selectedMapProfile(W.mapOverview('2-3'),options[1].key,expected.profile,expected.route);
  assert(profile.edgeProbabilities.length);
  for(const edge of profile.edgeProbabilities){
    const marker=h.find(tree,n=>n.props.className==='paa-map-probability'&&
      n.props['data-edge'].replace(/^start#\d+>/,'start>')===`${edge.from}>${edge.to}`);
    assert(marker,`first render must include ${edge.from}>${edge.to}`);assert.equal(marker.props['data-probability'],edge.probability);
  }
  assert.equal(h.find(tree,n=>n.props.className==='paa-map-probability'&&n.props['data-edge']==='G>I').props['data-probability'],.45,'replacing AV changes the shared exit odds immediately');
});

test('merged 1-4 map highlights follow the actual fleet while keeping genuine random alternatives',()=>{
  const store=fixture(),overview=W.mapOverview('1-4');
  const option={key:'test:upper',name:'上路测试',nodes:[...'BCFEHL'],paths:[[...'BCFEHL'],[...'BCFHL']]};overview.options.push(option);
  const {evaluateNormalRoute}=require('../../src/domain/routes/normal_routes');
  const {profileForRoute}=require('../../src/domain/routes/sortie_profile');
  const draw=require('../../src/ui/maps/route_preview');
  const h=(type,props,...children)=>({type,props:props||{},children});
  const collect=(tree,p)=>!tree||typeof tree!=='object'?[]:[...(p(tree)?[tree]:[]),...(tree.children||[]).flatMap(n=>collect(n,p))];
  const inspect=()=>{
    const route=evaluateNormalRoute(store,{area:'1-4',scheme:W.scheme([1,2,3,4].map(id=>W.entry(store,id)),1)});
    return W.selectedMapProfile(overview,option.key,profileForRoute('1-4',route),route);
  };
  store.const.$ships[1].api_stype=16;store.const.$ships[4].api_stype=7; // AV + 2 DD + CVL: F -> E only.
  const fixed=inspect();
  assert.deepEqual(fixed.highlightPaths,[['B','C','F','E','H','L']]);
  for(const fixedNodes of [false,true]){
    const tree=draw(h,{profile:fixed,compact:true,fixedNodes,showDetails:false,showPaths:false,onNode:()=>{}});
    const edges=collect(tree,n=>n.props.className==='paa-real-route').map(n=>n.props.key);
    assert(edges.includes('F>E'));assert(edges.includes('E>H'));
    assert(!edges.includes('F>H'));assert(!edges.includes('E>F'));assert(!edges.includes('H>E'));
    assert(collect(tree,n=>n.props.key==='muted-F>H').length,'the real map keeps the alternate physical connection muted');
  }
  store.const.$ships[1].api_stype=3;store.const.$ships[4].api_stype=2; // CL + 3 DD: F -> E/H is 80/20.
  const random=inspect();assert.deepEqual(random.highlightPaths,option.paths);
  assert(random.edgeProbabilities.some(e=>e.from==='F'&&e.to==='H'&&e.probability===0.2));
  assert.deepEqual(W.selectedMapProfile(overview,option.key).highlightPaths,option.paths,'without a fleet, preview the whole selected style');
});

test('pending or stale fleet inspections do not preview full styles until the fleet is cleared',()=>{
  const h=harness(),option=W.mapOverview('1-4').options.find(o=>o.id==='1-4-05');
  [20,11,11,11,13,14].forEach((type,i)=>{h.store.const.$ships[i+1].api_stype=type;});
  h.set('area','1-4');h.set('mapRoute',option.key);h.set('slots',[1,2,3,4,5,6].map(id=>W.entry(h.store,id)));
  const settings={kind:'normal',fleet:1,area:'1-4',target:'boss',phase:'',missionId:1,revision:0};
  const report=W.inspect(h.service,h.store,h.get('slots'),settings);assert(report.valid);h.set('report',report);
  const highlighted=(tree,key)=>h.find(tree,n=>n.props.className==='paa-real-route'&&n.props.key===key);
  let tree=h.render();assert(highlighted(tree,'D>E'));assert(!highlighted(tree,'D>G'));
  h.set('report',{valid:false});tree=h.render();
  assert(!h.find(tree,n=>n.props.className==='paa-real-route'),'pending inspection cannot restore blocked alternatives');
  h.set('report',report);h.set('area','2-3');h.set('mapRoute',W.mapOverview('2-3').options[0].key);
  assert(!h.find(h.render(),n=>n.props.className==='paa-real-route'),'old map results cannot highlight the new map');
  h.set('area','1-4');h.set('mapRoute',option.key);h.set('report',{valid:false});
  h.find(h.render(),n=>n.type==='button'&&n.children.includes('一键清空')).props.onClick();
  assert.equal(h.get('mapRoute'),'');h.set('mapRoute',option.key);tree=h.render();assert(highlighted(tree,'A>D'));assert(highlighted(tree,'B>D'),'empty fleet previews both starts merging at D');
  assert(!highlighted(tree,'B>C'));assert(!highlighted(tree,'D>G'));
  assert.equal(h.calls.fleet,0);assert.equal(h.calls.equipment,0);
});

test('phase changes clear inspection without automatic recommendation while stale probabilities are discarded',async()=>{
  const h=harness(),slots=[W.entry(h.store,2)],base={kind:'normal',fleet:1,area:'7-3',target:'boss',phase:'gauge1',missionId:1,revision:0};
  const options=require('../../src/domain/routes/route_plans').routeOptions('7-3','boss'),first=options.find(o=>o.phase==='gauge1'),second=options.find(o=>o.phase==='gauge2');
  assert(first&&second);h.set('area','7-3');h.set('slots',slots);h.set('mapRoute',first.key);
  h.set('choices',[{key:first.key}]);
  const original=W.inspect(h.service,h.store,slots,base);assert(original.valid);h.set('report',original);
  h.service.recommendNormalFleet=args=>{h.calls.fleet++;assert.equal(args.phase,'gauge2');return {
    recommendations:[{routeKey:second.key,scheme:W.scheme(slots,1)}]};};
  await h.control(h.render(),'参考路线').props.onChange({target:{value:second.key}});
  const report=h.get('report');assert(!report.valid);assert.notEqual(report,original);assert(h.get('slots').every(s=>s===null));
  assert.equal(h.get('mapRoute'),second.key);
  assert.equal(h.calls.fleet,0,'selecting another phase does not automatically request a new recommendation');
  assert.equal(h.get('combatDeferredPhase'),'gauge2','the new phase battle assessment waits for explicit completion');

  h.set('area','1-1');h.set('slots',slots);h.set('mapRoute',W.mapOverview('1-1').options[0].key);
  const settings={...base,area:'1-1',phase:''},fresh=W.inspect(h.service,h.store,slots,settings);
  h.set('report',fresh);
  const hasProbability=tree=>!!h.find(tree,n=>n.props.className==='paa-map-probability');
  assert(hasProbability(h.render()));
  h.control(h.render(),'参考路线').props.onChange({target:{value:''}});
  assert.equal(h.get('report'),fresh);assert(!hasProbability(h.render()),'clearing only the route removes its markers while keeping fleet inspection');
  h.set('mapRoute',W.mapOverview('1-1').options[0].key);assert(hasProbability(h.render()));
  h.set('revision',1);assert(!hasProbability(h.render()),'new observed game state cannot reuse previous percentages');
  h.set('revision',0);h.find(h.render(),n=>n.type?.name==='FleetTargetPicker').props.onChange(2);
  assert.equal(h.get('report').valid,false);assert(!hasProbability(h.render()));
  h.set('fleet',1);h.set('report',fresh);
  h.find(h.render(),n=>n.type==='button'&&n.children.includes('一键清空')).props.onClick();
  assert.equal(h.get('report').valid,false);assert(!hasProbability(h.render()));assert(h.get('slots').every(s=>s===null));
});

test('route warnings stay on the left and no stale chance or duplicate LoS badge survives',()=>{
  const h=harness(),slots=[W.entry(h.store,2)],settings={kind:'normal',fleet:1,area:'1-1',target:'boss',phase:'',missionId:1,revision:0};
  h.store.const.$ships[2].api_stype=4;h.set('area','1-1');h.set('slots',slots);h.set('mapRoute',W.mapOverview('1-1').options[0].key);
  h.set('report',W.inspect(h.service,h.store,slots,settings));
  const text=n=>typeof n==='string'?n:(n?.children||[]).map(text).join(' ');
  let tree=h.render(),left=h.find(tree,n=>n.props.className==='paa-wb-left'),right=h.find(tree,n=>n.props.className==='paa-wb-right');
  assert.match(text(left),/到达概率 80%/);assert.match(text(left),/随机分歧/);
  assert.equal(h.find(left,n=>n.props.className==='paa-wb-arrival-icon').props['data-kind'],'warning');
  assert(!text(right).includes('随机分岐'));assert(!text(right).includes('请留意路线条件'));
  assert(!h.find(left,n=>n.props.className==='paa-wb-los'));
  h.set('slots',[]);tree=h.render();left=h.find(tree,n=>n.props.className==='paa-wb-left');
  assert.match(text(left),/待核对编成/);assert(!text(left).includes('80%'));
  assert(!h.find(left,n=>n.props.className==='paa-wb-arrival-icon'),'unreviewed drafts keep a neutral status');
});

test('arrival status expands route requirements while notes and complete journey probabilities remain visible',()=>{
  const h=harness(),slots=[W.entry(h.store,2)],settings={kind:'normal',fleet:1,area:'1-1',target:'boss',phase:'',missionId:1,revision:0};
  h.store.const.$ships[2].api_stype=4;h.set('area','1-1');h.set('slots',slots);h.set('mapRoute',W.mapOverview('1-1').options[0].key);
  h.set('report',W.inspect(h.service,h.store,slots,settings));
  const text=n=>typeof n==='string'?n:(n?.children||[]).map(text).join(' ');
  let tree=h.render(),card=h.find(tree,n=>n.props.className==='paa-wb-route-status');
  let control=h.find(card,n=>n.props.className==='paa-wb-arrival');
  let rules=h.find(card,n=>n.props.className==='paa-wb-route-requirements');
  assert.equal(control.type,'button');assert.equal(control.props['aria-expanded'],false);
  assert.equal(control.props['aria-controls'],rules.props.id);assert.equal(rules.props['aria-hidden'],true);assert.equal(rules.props.inert,'');
  assert.match(text(control),/到达概率 80%/);
  assert(!text(card).includes('所选路线的舰种与带路要求'),'the arrival row is the only disclosure heading');
  const warning=h.find(card,n=>n.props['aria-label']==='路线条件');
  assert(!warning,'random-fork prose is redundant with the complete journey probability');
  const probabilities=h.find(card,n=>n.props['aria-label']==='各路线到达概率');
  assert(probabilities);assert(!h.find(rules,n=>n===probabilities),'probabilities remain visible when rules are collapsed');
  const note=h.find(card,n=>n.props.className==='paa-wb-arrival-note');
  if(note)assert(!h.find(rules,n=>n===note),'arrival notes remain outside the disclosure');
  control.props.onClick();tree=h.render();card=h.find(tree,n=>n.props.className==='paa-wb-route-status');
  control=h.find(card,n=>n.props.className==='paa-wb-arrival');rules=h.find(card,n=>n.props.className==='paa-wb-route-requirements');
  assert.equal(control.props['aria-expanded'],true);assert.equal(rules.props['aria-hidden'],false);assert.equal(rules.props.inert,undefined);
  assert(h.find(rules,n=>n.props.className==='paa-wb-route-rule'&&n.props['data-state']==='matched'));
  control.props.onClick();assert.equal(h.get('routeRulesOpen'),false);
  const empty=harness(),unselected=empty.render(),status=empty.find(unselected,n=>n.props.className==='paa-wb-arrival');
  assert.equal(status.type,'div');assert.equal(status.props['aria-expanded'],undefined);
  assert(!empty.find(unselected,n=>n.props.className==='paa-wb-route-requirements'));
  assert.equal(h.calls.fleet+h.calls.equipment,0,'expanding rules does not launch recommendations');
});

test('an unselected route avoids repeated prompts without changing available fleet values',()=>{
  const h=harness(),tree=h.render(),text=n=>typeof n==='string'?n:(n?.children||[]).map(text).join('');
  const arrival=h.find(tree,n=>n.props.className==='paa-wb-arrival'),threat=h.find(tree,n=>n.props.className==='paa-wb-threat');
  const air=h.find(tree,n=>n.props.className==='paa-wb-metric air'),los=h.find(tree,n=>n.props.className==='paa-wb-metric los');
  assert(!text(arrival).includes('请选择路线'));assert(!text(threat).includes('选择路线'));
  assert(!h.find(threat,n=>n.props.className==='paa-threat-cards'));
  assert.match(text(air),/制空/);assert.match(text(los),/索敌/);
  assert(!text(air).includes('请选择路线'));assert(!text(los).includes('请选择路线'));
  assert(h.find(tree,n=>n.type?.name==='RoutePicker'),'the route selector remains available');
});

test('route and forecast follow their contents with and without a recommendation',()=>{
  const h=harness(),route=W.mapOverview('1-1').options[0];
  const verify=()=>{
    const tree=h.render();
    assert(!h.find(tree,n=>n.props.className==='paa-threat-cards'));
    assert(!h.find(tree,n=>['paa-wb-route-placeholder','paa-wb-threat-placeholder'].includes(n.props.className)));
  };
  verify();h.set('mapRoute',route.key);verify();h.set('choices',[{key:route.key,status:'available'}]);verify();
});

test('normal and expedition task focus compress the left panel and retain the draft',()=>{
  for(const kind of ['normal','expedition']){
    const h=harness(kind),draft=[W.entry(h.store,2),null,null,null,null,null];h.set('slots',draft);
    let tree=h.render(),quest=h.find(tree,n=>n.type?.name==='QuestSection');
    assert.equal(quest.props.open,false);quest.props.onOpenChange(true);tree=h.render();
    const left=h.find(tree,n=>n.props.className==='paa-wb-left');assert.equal(left.props['data-quest-focus'],true);
    const compact=h.find(left,n=>n.props.className==='paa-quest-focus-rows');assert(compact);
    assert.equal(compact.children.length,kind==='normal'?4:5);assert.deepEqual(h.get('slots'),draft);
    compact.children[0].props.onClick();tree=h.render();assert.equal(h.get('questFocusOpen'),false);
    assert.deepEqual(h.get('slots'),draft);assert.equal(h.calls.fleet+h.calls.equipment,0);
  }
});

test('task focus reflects route, validated forecast and expedition condition tones',async()=>{
  const value=(h,key)=>h.find(h.render(),n=>n.props['data-quest-focus-key']===key).children[1];
  const normal=harness();
  assert.equal(value(normal,'route').props['data-tone'],undefined);
  assert.equal(value(normal,'arrival').props['data-tone'],undefined);
  assert.equal(value(normal,'combat').props['data-tier'],undefined);
  assert(!normal.find(value(normal,'arrival'),n=>n.type==='svg'));
  assert(!normal.find(value(normal,'combat'),n=>n.type==='svg'));
  const slots=[W.entry(normal.store,1),null,null,null,null,null],settings={kind:'normal',fleet:1,area:'1-1',target:'boss',phase:'',missionId:1,revision:0};
  normal.set('area','1-1');normal.set('mapRoute',W.mapOverview('1-1').options[0].key);normal.set('slots',slots);
  normal.set('report',W.inspect(normal.service,normal.store,slots,settings));
  const {WorkbenchCombatCache,key}=require('../../src/application/workbench_combat_cache'),cache=new WorkbenchCombatCache();let captured;
  normal.service.getCachedWorkbenchCombat=input=>{captured=input;return cache.get(input);};
  normal.render();assert(key(captured));assert.equal(value(normal,'route').props['data-tone'],'text');
  for(const label of ['压倒性优势','明显优势','势均力敌','明显劣势','压倒性劣势']){
    cache.putKey(key(captured),{status:'estimated',balance:{label,blueShare:.5}});
    normal.set('report',W.inspect(normal.service,normal.store,slots,settings));
    const combatValue=value(normal,'combat');assert.equal(combatValue.props['data-tier'],label);
    const icon=normal.find(combatValue,n=>n.type==='svg');assert(icon);
    assert.equal(icon.props['aria-hidden'],true);assert.equal(icon.props.focusable,false);
    const original=normal.find(normal.render(),n=>n.props.className==='paa-balance-tier');
    assert.deepEqual(icon.children,normal.find(original,n=>n.type==='svg').children);
  }
  cache.store(key(captured),{status:'pending',balance:{label:'明显优势',blueShare:.7}});
  normal.set('report',W.inspect(normal.service,normal.store,slots,settings));
  assert.equal(value(normal,'combat').props['data-tier'],undefined);
  const tree=normal.render(),arrival=normal.find(tree,n=>n.props.className==='paa-wb-arrival');
  const arrivalValue=value(normal,'arrival');assert.equal(arrivalValue.props['data-tone'],arrival.props['data-tone']);
  const arrivalIcon=normal.find(arrivalValue,n=>n.type==='svg'),originalArrivalIcon=normal.find(arrival,n=>n.type==='svg'&&n.props.className==='paa-wb-arrival-icon');
  assert.equal(!!arrivalIcon,!!originalArrivalIcon);
  if(arrivalIcon){assert.equal(arrivalIcon.props['aria-hidden'],true);assert.equal(arrivalIcon.props.focusable,false);assert.deepEqual(arrivalIcon.children,originalArrivalIcon.children);}
  const exp=harness('expedition');
  assert.equal(value(exp,'requirements').props['data-tone'],undefined);
  exp.set('slots',[W.entry(exp.store,2)]);
  const report=await exp.inspectDraft();assert(report.valid);
  for(const [eligible,tone] of [[true,'good'],[false,'warning'],[undefined,undefined]]){
    exp.set('report',{...report,expedition:{...report.expedition,eligible}});
    const requirements=value(exp,'requirements');assert.equal(requirements.props['data-tone'],tone);
    const icon=exp.find(requirements,n=>n.type==='svg');assert(icon);
    assert.equal(icon.props['aria-hidden'],true);assert.equal(icon.props.focusable,false);
    const original=exp.find(exp.render(),n=>n.props.className==='paa-exp-ready-icon');
    assert.deepEqual(icon.children,original.children);
  }
});

test('route card toggles on padding and rules but preserves links, selection and disabled controls',()=>{
  const h=harness(),slots=[W.entry(h.store,2)],settings={kind:'normal',fleet:1,area:'1-1',target:'boss',phase:'',missionId:1,revision:0};
  h.store.const.$ships[2].api_stype=4;h.set('area','1-1');h.set('slots',slots);h.set('mapRoute',W.mapOverview('1-1').options[0].key);
  h.set('report',W.inspect(h.service,h.store,slots,settings));
  const card=props=>h.find(h.render(props),node=>node.props.className==='paa-wb-route-status');
  const click=(target={},selection=null,extra={})=>({button:0,target:{closest:()=>null,...target},currentTarget:{
    ownerDocument:{getSelection:()=>selection},contains:()=>true
  },...extra});
  assert.equal(card().props['data-expandable'],true);
  card().props.onClick(click());assert.equal(h.get('routeRulesOpen'),true,'card padding opens the requirements');
  const rules={closest:s=>s.includes('.paa-wb-route-requirements')?{}:null};
  card().props.onClick(click({nodeType:3,parentElement:rules}));assert.equal(h.get('routeRulesOpen'),false,'rule text closes the details');
  card().props.onClick(click());assert.equal(h.get('routeRulesOpen'),true);
  for(const control of ['a','button']){
    card().props.onClick(click({closest:s=>s.split(',').includes(control)?{}:null}));
    assert.equal(h.get('routeRulesOpen'),true,'source link and header do not toggle again');
  }
  card().props.onClick(click({}, {isCollapsed:false,anchorNode:{}}));assert.equal(h.get('routeRulesOpen'),true,'copying text must not close the card');
  card().props.onClick(click({},null,{defaultPrevented:true}));assert.equal(h.get('routeRulesOpen'),true);
  card().props.onClick(click({},null,{button:2}));assert.equal(h.get('routeRulesOpen'),true);
  const warnings={matches:s=>s.includes('.paa-wb-route-warnings'),getBoundingClientRect:()=>({left:10}),clientLeft:2,clientWidth:200};
  const warningText={closest:s=>s.includes('.paa-wb-route-warnings')?warnings:null};
  card().props.onClick(click(warnings,null,{clientX:213}));assert.equal(h.get('routeRulesOpen'),true,'using the warning scrollbar must not toggle the card');
  card().props.onClick(click(warningText,{isCollapsed:false,anchorNode:{}},{clientX:80}));assert.equal(h.get('routeRulesOpen'),true,'selecting branch explanation text keeps the card open');
  card().props.onClick(click(warningText,null,{clientX:80}));assert.equal(h.get('routeRulesOpen'),false,'warning area can also close the card');
  card().props.onClick(click());assert.equal(h.get('routeRulesOpen'),true);
  card().props.onClick(click());assert.equal(h.get('routeRulesOpen'),false,'expanded card whitespace closes the requirements');
  h.find(card(),n=>n.props.className==='paa-wb-arrival').props.onClick();assert.equal(h.get('routeRulesOpen'),true);
  h.find(card(),n=>n.props.className==='paa-wb-arrival').props.onClick();assert.equal(h.get('routeRulesOpen'),false,'the heading still closes the requirements');
  const disabled=card({busy:true});assert.equal(disabled.props['data-expandable'],false);
  disabled.props.onClick(click());assert.equal(h.get('routeRulesOpen'),false);
  const fresh=harness(),empty=fresh.find(fresh.render(),node=>node.props.className==='paa-wb-route-status');assert.equal(empty.props['data-expandable'],false);
  empty.props.onClick(click());assert.equal(h.get('routeRulesOpen'),false);
  assert.equal(h.calls.fleet+h.calls.equipment,0,'card toggles never run a recommendation');
});

test('progress follows only the displayed stage, including completed, pending and unobserved gauges',()=>{
  const h=harness();
  h.set('area','7-3');h.set('phase','gauge1');
  h.store.info.maps={73:{api_gauge_type:1,api_gauge_num:2,api_required_defeat_count:4,api_defeat_count:1}};
  const list=h.find(h.render(),n=>n.props.className==='paa-wb-progress-list');
  const onlyBoss=list=>{
    const rows=list.children.filter(row=>row?.props.className==='paa-wb-progress');
    assert.equal(rows.length,1);return rows[0];
  };
  const first=onlyBoss(list);
  assert.equal(list.props['data-has-current'],false);
  h.set('phase','gauge2');
  const active=h.find(h.render(),n=>n.props.className==='paa-wb-progress-list'),second=onlyBoss(active);
  assert.equal(first.props['data-tooltip'],undefined);assert.equal(second.props['data-tooltip'],undefined);
  assert.equal(active.props['data-has-current'],true);
  assert.equal(first.props['aria-current'],undefined);assert.equal(second.props['aria-current'],'step');
  const heading=h.find(first,n=>n.props.className==='paa-wb-progress-heading');
  assert(heading.children.includes('E 点'));
  assert(h.find(second,n=>n.props.className==='paa-wb-progress-heading').children.includes('P 点'));
  assert.equal(h.find(first,n=>n.type==='progress').props.value,0);
  assert.equal(h.find(second,n=>n.type==='progress').props.value,3);
  const icon=h.find(heading,n=>n.props.className==='paa-map-boss-icon');
  assert.equal(icon.props.width,18);assert.equal(icon.props.height,18);
  assert.equal(h.find(list,n=>n.props.className==='paa-saury-icon'),undefined);
  assert.equal(h.find(icon,n=>n.type==='image').props.href,require('../../src/ui/maps/map_assets').bossDisplaySymbol.image,'Boss progress uses the same adjusted game sprite');
  h.set('area','7-5');
  const unknown=h.find(h.render(),n=>n.props.className==='paa-wb-progress-list');
  assert.equal(unknown.props['data-has-current'],false);
  assert(h.find(onlyBoss(unknown),n=>n.props.className==='paa-wb-progress-unknown'));
  assert(h.find(onlyBoss(unknown),n=>n.props.className==='paa-wb-progress-heading').children.includes('Q 点'));
  h.store.info.maps[75]={api_gauge_type:1,api_gauge_num:1,api_required_defeat_count:3,api_defeat_count:1};
  h.set('progressRevision',1);h.set('phase','gauge3');
  const pending=onlyBoss(h.find(h.render(),n=>n.props.className==='paa-wb-progress-list'));
  assert.equal(pending.props['data-state'],'pending');
  assert(h.find(pending,n=>n.props.className==='paa-wb-progress-heading').children.includes('T 点'));
  h.set('area','1-1');h.set('phase','');h.store.info.maps[11]={api_cleared:1};
  const tree=h.render({sauryUiEnabled:true}),onlyFish=h.find(tree,n=>n.props.className==='paa-wb-progress-list');
  assert.equal(onlyFish.children.length,1);assert(h.find(onlyFish,n=>n.props.className==='paa-saury-icon'));
  const mapSection=h.find(tree,n=>n.props.className==='paa-wb-map-section');
  assert(h.find(mapSection,n=>n.props.className==='paa-route-preview'));
  assert(!h.find(tree,n=>n.props.className==='paa-wb-map-divider'),'map section border replaces the loose divider');
  const controls=h.find(tree,n=>n.props.className==='paa-wb-context-controls');
  assert(h.find(controls,n=>n.type?.name==='RoutePicker'),'map and route selectors share the selection section');
});


test('expedition goal switches reuse the prepared pair and changed manual constraints retire it',async()=>{
  const h=harness('expedition');let calls=0;
  h.service.recommendExpeditionFleet=args=>{
    calls++;const goals=Object.fromEntries(['success','great'].map(goal=>[goal,{goal,recommendations:[{
      scheme:W.scheme([W.entry(h.store,args.fixedShipIds?.[0]||(goal==='success'?7:1))],2)}]}]));
    return {...goals[args.goal],goals};
  };
  await h.find(h.render(),n=>n.props.className==='paa-wb-complete').props.onClick();assert.equal(calls,1);
  for(const goal of ['success','great','success']){
    const pending=h.chooseGoal(h.render(),goal),immediate=h.render();
    assert.equal(h.get('working'),false,'a valid paired result switches synchronously');
    assert(!h.find(immediate,n=>n.props.className==='paa-wb-calculating paa-wb-fleet-overlay'));
    assert.equal(h.get('slots')[0].id,goal==='success'?7:1,'the chosen fleet is already visible');
    await pending;
    assert.equal(calls,1);assert.equal(h.get('slots')[0].id,goal==='success'?7:1);
  }
  h.set('slots',[{...W.entry(h.store,2),pin:true}]);
  let pending=h.chooseGoal(h.render(),'great'),recalculating=h.render();
  assert.equal(h.get('working'),true,'changed manual constraints require a new search');
  assert(h.find(recalculating,n=>n.props.className==='paa-wb-calculating paa-wb-fleet-overlay'),'real searches keep their progress overlay');
  await pending;
  assert.equal(calls,2);assert.equal(h.get('slots')[0].id,2);
  h.set('revision',1);pending=h.chooseGoal(h.render(),'success');h.render();await pending;
  assert.equal(calls,3,'new account revision cannot reuse the pair');
  h.store.info.ships[2].api_cond++;pending=h.chooseGoal(h.render(),'great');h.render();await pending;
  assert.equal(calls,4,'an in-place account mutation cannot reuse the pair');
  h.find(h.render(),n=>n.type?.name==='AreaPicker').props.onChange(2);assert(h.get('slots').every(s=>!s));
  await h.find(h.render(),n=>n.props.className==='paa-wb-complete').props.onClick();assert.equal(calls,5,'another mission requires a new pair');
});

test('calculation covers fleet cards in normal and expedition workbenches without replacing ship slots',()=>{
  for(const kind of ['normal','expedition']){
    const h=harness(kind);h.set('slots',[W.entry(h.store,2),null,null,null,null,null]);
    const grid=tree=>h.find(tree,n=>n.props.className==='paa-wb-ships');
    const overlay=tree=>h.find(tree,n=>n.props.className==='paa-wb-calculating paa-wb-fleet-overlay');
    const cards=tree=>grid(tree).children.filter(n=>n?.props?.['data-fleet-slot']!==undefined).map(n=>[n.props.key,n.props['data-fleet-slot'],n.props['data-ship-id']]);
    const before=cards(h.render());
    h.set('working',true);
    for(const activity of ['complete','route','equipment']){
      h.set('activity',activity);const pending=h.render(),mask=overlay(pending);
      assert.equal(mask.props.role,'status');assert.equal(mask.props['data-activity'],activity);
      const heading=h.find(mask,n=>n.props.className==='paa-wb-calculation-heading');
      assert(heading);assert(heading.children.includes('计算中'));
      assert(h.find(heading,n=>n.props.className==='paa-wb-calculation-spinner'));
      assert(h.find(mask,n=>n.type?.name==='CalculationProgress'));
      const right=h.find(pending,n=>n.props.className==='paa-wb-right');
      const results=h.find(right,n=>n.props.className==='paa-wb-fleet-results');
      const all=(node,predicate)=>!node||typeof node!=='object'?[]:[...(predicate(node)?[node]:[]),...(node.children||[]).flatMap(child=>all(child,predicate))];
      assert(results.children.includes(mask),'the veil is scoped to the common result area');
      assert(h.find(results,n=>n.props.className==='paa-wb-ships'));
      assert(h.find(results,n=>n.props['data-result-region']===(kind==='normal'?'metrics':'expedition-metrics')));
      assert.equal(all(right,n=>String(n.props.className||'').split(' ').includes('paa-wb-calculating')).length,1,'no duplicate right-side veil');
      assert.deepEqual(cards(pending),before,'calculations keep the original cards and empty positions mounted');
    }
    h.set('working',false);h.set('activity','');h.set('slots',[]);assert(!overlay(h.render()));
    h.set('working',true);h.set('activity','');assert(!overlay(h.render()),'unknown activity must not get an incorrect status');
  }
});

test('a pending expedition inspection uses the unified veil without stale completion progress',()=>{
  const h=harness('expedition');h.set('slots',[W.entry(h.store,2),null,null,null,null,null]);
  h.set('report',{valid:false});h.set('working',false);h.set('activity','');
  const tree=h.render(),right=h.find(tree,n=>n.props.className==='paa-wb-right');
  const mask=h.find(right,n=>n.props.className==='paa-wb-calculating paa-wb-fleet-overlay');
  assert(mask);assert(!h.find(mask,n=>n.type?.name==='CalculationProgress'));
  assert(h.find(mask,n=>n.props.className==='paa-wb-calculation-heading').children.includes('计算中'));
  const content=h.find(right,n=>n.props.className==='paa-wb-fleet-results-content');
  assert.equal(content.props['aria-hidden'],true);assert.equal(content.props.inert,'');
});

const progressDelay=ms=>new Promise(resolve=>setTimeout(resolve,ms));
function progressChannel(h){
  const mask=h.find(h.render(),n=>n.props.className==='paa-wb-calculating paa-wb-fleet-overlay');
  assert(mask,'the existing fleet overlay remains mounted during calculation');
  return h.find(mask,n=>n.type?.name==='CalculationProgress').props.channel;
}

test('calculation overlay presents the estimated percentage separately from the current stage',()=>{
  for(const kind of ['normal','expedition']){
    const h=harness(kind);h.set('working',true);h.set('activity','complete');
    const mask=h.find(h.render(),n=>n.props.className==='paa-wb-calculating paa-wb-fleet-overlay');
    const component=h.find(mask,n=>n.type?.name==='CalculationProgress');
    for(const [value,step] of [['0%','准备舰队资料与计算环境'],['42%','评估候选编成'],['100%','计算完成']]){
      const display=component.type({channel:{value:`${step} · 预计总进度 ${value}`,listeners:new Set()}});
      const percent=h.find(display,n=>n.props.className==='paa-wb-calculation-percent');
      const track=h.find(display,n=>n.props.className==='paa-wb-calculation-track');
      const fill=h.find(display,n=>n.props.className==='paa-wb-calculation-fill');
      const stage=h.find(display,n=>n.props.className==='paa-wb-calculation-stage');
      assert.equal(percent.type,'strong');assert.deepEqual(percent.children,[value]);
      assert.equal(track.props['aria-hidden'],true);assert.equal(fill.props.style.transform,`scaleX(${parseInt(value,10)/100})`);
      assert.equal(stage.type,'small');assert.deepEqual(stage.children,[step]);
      assert.deepEqual(display.children.map(node=>node.props.className),[
        'paa-wb-calculation-percent','paa-wb-calculation-track','paa-wb-calculation-stage']);
    }
  }
});

function totalPercentage(value){
  const match=String(value).match(/预计总进度\s+(\d+)%/);
  assert(match,`missing total progress: ${value}`);return Number(match[1]);
}
function recommendationResult(h,kind='normal'){
  return {recommendations:[{...(kind==='normal'?{routeKey:'guide:3-5-01'}:{}),
    scheme:W.scheme([W.entry(h.store,2)],kind==='normal'?1:2)}],routeResults:[]};
}

test('committed recommendations keep the existing fleet geometry through the 100% overlay',async()=>{
  for(const kind of ['normal','expedition']){
    const h=harness(kind);let finish;
    h.set('slots',[W.entry(h.store,3),null,null,null,null,null]);
    const method=kind==='normal'?'recommendNormalFleet':'recommendExpeditionFleet';
    h.service[method]=()=>new Promise(resolve=>{finish=resolve;});
    const pending=h.find(h.render(),n=>n.props.className==='paa-wb-complete').props.onClick();
    await progressDelay(40);assert(finish,'recommendation must be in progress');
    const grid=tree=>h.find(tree,n=>n.props.className==='paa-wb-ships');
    const before=grid(h.render()).children;
    assert(before.some(node=>node.props['data-ship-id']===3));
    finish(recommendationResult(h,kind));await progressDelay(20);
    assert.equal(h.get('slots')[0].id,2,'the completed plan is committed before the veil ends');
    assert.equal(h.get('working'),true);
    const at100=h.render(),mask=h.find(at100,n=>n.props.className==='paa-wb-calculating paa-wb-fleet-overlay');
    assert(mask);assert.match(h.find(mask,n=>n.type?.name==='CalculationProgress').props.channel.value,/100%/);
    assert.deepEqual(grid(at100).children,before,'old card elements stay mounted while the veil is visible');
    await pending;const finished=h.render();
    assert(!h.find(finished,n=>n.props.className==='paa-wb-calculating paa-wb-fleet-overlay'));
    assert(grid(finished).children.some(node=>node.props['data-ship-id']===2),'new card appears with the veil removed');
  }
});

test('fleet freeze starts with the newly selected ship, supports an empty draft and releases during execution',()=>{
  for(const kind of ['normal','expedition']){
    const h=harness(kind),grid=tree=>h.find(tree,n=>n.props.className==='paa-wb-ships');
    const ids=tree=>grid(tree).children.map(node=>node.props['data-ship-id']||null);
    h.set('slots',[W.entry(h.store,3),null,null,null,null,null]);h.render();
    // A manual replacement commits the chosen hull before equipment fitting.
    h.set('slots',[W.entry(h.store,2),null,null,null,null,null]);h.set('working',true);h.set('activity','equipment');
    assert.equal(ids(h.render())[0],2);
    h.set('slots',[W.entry(h.store,1),null,null,null,null,null]);
    assert.equal(ids(h.render())[0],2,'fitting preserves the initially selected ship until ready');
    assert.equal(ids(h.render({busy:true}))[0],1,'an actual execution releases the stale snapshot');

    const empty=harness(kind);empty.render();empty.set('working',true);empty.set('activity','complete');
    assert(idsFor(empty.render()).every(id=>id===null));
    empty.set('slots',[W.entry(empty.store,2),null,null,null,null,null]);
    assert(idsFor(empty.render()).every(id=>id===null),'first completion keeps the empty card layout while pending');
    function idsFor(tree){return empty.find(tree,n=>n.props.className==='paa-wb-ships').children.map(node=>node.props['data-ship-id']||null);}
  }
});

test('slow calculations advance the estimated total without inventing a stage or completing early',async()=>{
  const h=harness(),oldInterval=global.setInterval,oldClear=global.clearInterval,cleared=[];
  let timer,finish,report;
  global.setInterval=(fn,ms)=>{assert.equal(ms,1000);timer={fn};return timer;};
  global.clearInterval=value=>cleared.push(value);
  try{
    h.service.recommendNormalFleet=(_query,onProgress)=>{report=onProgress;return new Promise(resolve=>{finish=resolve;});};
    const pending=h.find(h.render(),n=>n.props.className==='paa-wb-complete').props.onClick();await progressDelay(40);
    const channel=progressChannel(h),initial=totalPercentage(channel.value);
    timer.fn();const advanced=totalPercentage(channel.value);
    assert(advanced>initial);assert.match(channel.value,/准备舰队资料与计算环境/);
    report({stage:'gear',completed:1,total:4});
    const gearProgress=totalPercentage(channel.value);timer.fn();
    assert(totalPercentage(channel.value)>=gearProgress);assert.match(channel.value,/规划装备/);
    for(let i=0;i<200;i++)timer.fn();
    assert.equal(totalPercentage(channel.value),72,'fleet search leaves room for route comparison and air support');
    finish(recommendationResult(h));await pending;
    assert.equal(totalPercentage(channel.value),100);assert(cleared.includes(timer));
    const completed=channel.value;timer.fn();assert.equal(channel.value,completed,'a cleared timer cannot publish stale progress');
  }finally{global.setInterval=oldInterval;global.clearInterval=oldClear;}
});

test('normal completion shows monotonic total progress across repeated stages and reaches 100% only after success',async()=>{
  const h=harness();let report,finish;
  h.service.recommendNormalFleet=(_query,onProgress)=>{report=onProgress;return new Promise(resolve=>{finish=resolve;});};
  const pending=h.find(h.render(),n=>n.props.className==='paa-wb-complete').props.onClick();
  await progressDelay(40);
  const channel=progressChannel(h),received=[];channel.listeners.add(value=>received.push(value));
  const messages=[channel.value];
  for(const event of [{stage:'prepare'},{stage:'hulls'},{stage:'seeds',completed:1,total:2},
    {stage:'gear',completed:2,total:4},{stage:'gear',completed:4,total:4},
    {stage:'path-fit',completed:1,total:2},{stage:'gear',completed:1,total:4},
    {stage:'refinement',completed:1,total:2},{stage:'finalize'}]){
    report(event);messages.push(channel.value);
  }
  assert.match(messages.find(value=>value.includes('规划装备')),/预计总进度/);
  assert.match(messages.at(-1),/核对结果/);
  const percentages=messages.map(totalPercentage);
  assert(percentages.every((value,index)=>value>=0&&value<100&&(!index||value>=percentages[index-1])),messages.join('\n'));
  assert(received.length>0,'progress updates are delivered through the small overlay component');
  finish(recommendationResult(h));await progressDelay(20);
  assert.match(channel.value,/计算完成.*预计总进度\s+100%/);
  assert.equal(h.get('working'),true,'100% remains visible before the overlay is removed');
  await pending;assert.equal(h.get('working'),false);
  const completed=channel.value;report({stage:'gear',completed:1,total:4});assert.equal(channel.value,completed,'late worker messages cannot change finished progress');
});

test('failed or stale completion never reports 100% and the next operation starts fresh',async()=>{
  const h=harness(),requests=[];
  h.service.recommendNormalFleet=(_query,onProgress)=>new Promise((resolve,reject)=>requests.push({onProgress,resolve,reject}));
  const first=h.find(h.render(),n=>n.props.className==='paa-wb-complete').props.onClick();await progressDelay(40);
  const channel=progressChannel(h),old=requests[0];old.onProgress({stage:'gear',completed:4,total:4});
  const firstProgress=totalPercentage(channel.value);assert(firstProgress>0&&firstProgress<100);
  old.reject(Error('测试失败'));await first;assert.match(h.get('error'),/测试失败/);assert.doesNotMatch(channel.value,/100%/);
  const afterFailure=channel.value;old.onProgress({stage:'finalize'});assert.equal(channel.value,afterFailure);
  const second=h.find(h.render(),n=>n.props.className==='paa-wb-complete').props.onClick();await progressDelay(40);
  const next=requests[1],initial=channel.value;assert(totalPercentage(initial)<firstProgress,'a new calculation resets the estimated total');
  old.onProgress({stage:'gear',completed:4,total:4});assert.equal(channel.value,initial,'an old request cannot alter new progress');
  next.onProgress({stage:'seeds',completed:1,total:2});assert(totalPercentage(channel.value)>=totalPercentage(initial));
  next.resolve(recommendationResult(h));await second;assert.match(channel.value,/预计总进度\s+100%/);
});

test('an empty result or unmounted workbench never publishes completed progress',async()=>{
  for(const scenario of ['empty','unmounted']){
    const h=harness();let report,finish;
    const cleanup=h.effects.find(e=>String(e.fn).includes('alive.current=true')).fn();
    h.service.recommendNormalFleet=(_query,onProgress)=>{report=onProgress;return new Promise(resolve=>{finish=resolve;});};
    const pending=h.find(h.render(),n=>n.props.className==='paa-wb-complete').props.onClick();await progressDelay(40);
    const channel=progressChannel(h),received=[];channel.listeners.add(value=>received.push(value));
    report({stage:'gear',completed:2,total:4});
    if(scenario==='unmounted')cleanup();
    finish(scenario==='empty'?{recommendations:[],routeResults:[],reason:'没有方案'}:recommendationResult(h));
    await pending;
    assert(received.every(value=>totalPercentage(value)<100),scenario);
    assert.doesNotMatch(channel.value,/100%/);
    if(scenario==='empty')assert.match(h.get('error'),/没有方案/);
    else{const previous=channel.value;report({stage:'finalize'});assert.equal(channel.value,previous);}
  }
});

test('expedition completion keeps a total percentage while its stage labels change',async()=>{
  const h=harness('expedition');let report,finish;
  h.service.recommendExpeditionFleet=(_query,onProgress)=>{report=onProgress;return new Promise(resolve=>{finish=resolve;});};
  const pending=h.find(h.render(),n=>n.props.className==='paa-wb-complete').props.onClick();await progressDelay(40);
  const channel=progressChannel(h),messages=[channel.value];
  for(const event of [{stage:'expedition'},{stage:'expedition-candidates'},{stage:'expedition-fit'},
    {stage:'expedition-wait'},{stage:'expedition-candidates'},{stage:'finalize'}]){report(event);messages.push(channel.value);}
  assert(messages.some(value=>value.includes('筛选远征编成')));assert(messages.some(value=>value.includes('规划远征装备与收益')));
  const percentages=messages.map(totalPercentage);
  assert(percentages.every((value,index)=>value<100&&(!index||value>=percentages[index-1])),messages.join('\n'));
  finish(recommendationResult(h,'expedition'));await pending;assert.match(channel.value,/预计总进度\s+100%/);
});

test('real expedition worker reports progress into the unified workbench overlay',async()=>{
  const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
  const {RecommendationWorker}=require('../../src/infrastructure/workers/recommendation_worker');
  const directory=fs.mkdtempSync(path.join(os.tmpdir(),'paa-expedition-progress-'));
  const worker=new RecommendationWorker({cacheDir:directory}),h=harness('expedition'),events=[];
  try{
    h.service.recommendExpeditionFleet=(args,onProgress)=>worker.run('recommendExpeditionFleet',h.store,args,event=>{events.push(event.stage);onProgress(event);});
    const pending=h.find(h.render(),node=>node.props.className==='paa-wb-complete').props.onClick();
    await progressDelay(30);
    const channel=progressChannel(h),received=[];channel.listeners.add(value=>received.push(value));
    await pending;
    assert(events.includes('expedition-candidates'));assert(events.includes('expedition-fit'));
    assert(received.some(value=>value.includes('筛选远征编成')));
    assert(received.some(value=>value.includes('规划远征装备与收益')));
    assert.equal(totalPercentage(channel.value),100);
    const percentages=received.map(totalPercentage);
    assert(percentages.every((value,index)=>!index||value>=percentages[index-1]));
  }finally{await worker.dispose();fs.rmSync(directory,{recursive:true,force:true});}
});

test('equipment-only adjustments in both workbenches report total progress and finish at 100%',async()=>{
  for(const kind of ['normal','expedition']){
    const h=harness(kind);h.set('slots',[W.entry(h.store,1),W.entry(h.store,2),null,null,null,null]);
    if(kind==='normal')h.set('mapRoute','guide:3-5-05');
    let report,finish,query;
    h.service[kind==='normal'?'recommendNormalEquipment':'recommendExpeditionEquipment']=(args,onProgress)=>{
      query=args;report=onProgress;return new Promise(resolve=>{finish=resolve;});
    };
    const card=h.find(h.render(),n=>n.props['data-ship-id']===2);
    const pending=h.find(card,n=>n.props.className==='paa-wb-remove').props.onClick();await progressDelay(40);
    const channel=progressChannel(h),initial=totalPercentage(channel.value);
    report({stage:'equipment'});assert.match(channel.value,/计算装备/);
    assert(totalPercentage(channel.value)>=initial&&totalPercentage(channel.value)<100);
    finish({scheme:query.scheme});await pending;assert.match(channel.value,/预计总进度\s+100%/);
  }
});

test('1-4 route selector letters follow the inspected draft and reset to the catalog when cleared',()=>{
  const h=harness(),option=W.mapOverview('1-4').options.find(o=>o.id==='1-4-06');
  [16,3,2,2,2,2].forEach((type,i)=>{h.store.const.$ships[i+1].api_stype=type;});
  h.set('area','1-4');h.set('mapRoute',option.key);h.set('slots',[1,2,3,4,5,6].map(id=>W.entry(h.store,id)));
  const settings={kind:'normal',fleet:1,area:'1-4',target:'boss',phase:'',missionId:1,revision:0};
  const inspect=()=>{const report=W.inspect(h.service,h.store,h.get('slots'),settings);assert(report.valid);h.set('report',report);return report;};
  let report=inspect(),tree=h.render();
  const label=tree=>{const picker=h.find(tree,n=>n.type?.name==='RoutePicker');return '（'+picker.props.options.find(o=>o.key===picker.props.value).pathLabel+'）';};
  assert.equal(label(tree),'（A→D→G→J→L；B→C→F→E→H→L）');
  const actual=require('../../src/domain/routes/route_plans').fleetPathOption(report.route,option);
  h.set('choices',[actual]);
  [20,3,2,2,2,2].forEach((type,i)=>{h.store.const.$ships[i+1].api_stype=type;});
  h.set('slots',[1,2,3,4,5,6].map(id=>W.entry(h.store,id)));inspect();tree=h.render();
  assert.equal(label(tree),'（B→C→F→E→H→L）','manual edits override saved recommendation captions');
  const select=h.control(tree,'参考路线');
  assert(select.children.some(n=>n.type==='option'&&n.props.value===option.key&&n.children.includes(option.name+label(tree))));
  h.find(tree,n=>n.type==='button'&&n.children.includes('一键清空')).props.onClick();
  assert.equal(h.get('mapRoute'),'');h.set('mapRoute',option.key);assert.equal(label(h.render()),`（${option.pathLabel}）`);
  assert.equal(h.calls.fleet,0);assert.equal(h.calls.equipment,0);
});

test('merged 1-4 guidance shows the start, B fork, then D and later forks in travel order',()=>{
  const h=harness(),option=W.mapOverview('1-4').options.find(o=>o.id==='1-4-01');
  [20,7,3,2,2,2].forEach((type,i)=>{h.store.const.$ships[i+1].api_stype=type;});
  h.set('area','1-4');h.set('mapRoute',option.key);h.set('slots',[1,2,3,4,5,6].map(id=>W.entry(h.store,id)));
  h.set('report',W.inspect(h.service,h.store,h.get('slots'),{kind:'normal',fleet:1,area:'1-4',target:'boss',phase:'',missionId:1,revision:0}));
  const rules=h.find(h.render(),n=>n.props.className==='paa-wb-route-requirements');
  const scroll=h.find(rules,n=>n.props.className==='paa-wb-route-rules-scroll');
  const nodes=scroll.children.filter(n=>n&&n.type==='div'&&typeof n.props.key==='string').map(n=>n.props.key);
  assert.deepEqual(nodes,['start','B','D','F','E']);
  h.set('combatDetailsOpen',true);
  h.find(h.render(),n=>n.type==='button'&&n.props.className==='paa-wb-arrival').props.onClick();
  assert.equal(h.get('routeRulesOpen'),true);
  assert.equal(h.get('combatDetailsOpen'),false);
});

test('a speed strategy caption follows its viable branch instead of the static strategy label',()=>{
  const h=harness(),P=require('../../src/domain/routes/route_plans'),option=W.mapOverview('3-2').options.find(o=>P.optionPaths(o).length>1);
  [3,2,2,2,2,2].forEach((type,i)=>{h.store.const.$ships[i+1].api_stype=type;});
  h.set('area','3-2');h.set('mapRoute',option.key);h.set('slots',[1,2,3,4,5,6].map(id=>W.entry(h.store,id)));
  const report=W.inspect(h.service,h.store,h.get('slots'),{kind:'normal',fleet:1,area:'3-2',target:'boss',phase:'',missionId:1,revision:0});
  report.route.ships.forEach(s=>{s.radarEquipped=true;});
  report.route.speed={status:'computed',fleetSpeed:'fastest',ships:report.route.ships.map(s=>({shipId:s.instanceId,status:'computed',speed:'fastest'}))};
  h.set('report',report);h.set('choices',[P.fleetPathOption(report.route,option)]);
  let tree=h.render();const caption=tree=>{const picker=h.find(tree,n=>n.type?.name==='RoutePicker');return '（'+picker.props.options.find(o=>o.key===picker.props.value).pathLabel+'）';};
  assert.equal(caption(tree),'（C→E→F→L）');
  assert(h.find(tree,n=>n.props.className==='paa-real-route'&&n.props.key==='C>E'));
  assert(!h.find(tree,n=>n.props.className==='paa-real-route'&&n.props.key==='C>G'));
  const scroll=h.find(tree,n=>n.props.className==='paa-wb-route-rules-scroll');
  const nodes=scroll.children.filter(n=>n&&n.type==='div'&&typeof n.props.key==='string').map(n=>n.props.key);
  assert(!nodes.includes('G'),'unreachable alternatives cannot supply current-rule highlights');
  h.set('slots',Array(6).fill(null));tree=h.render();
  assert.equal(caption(tree),'（'+option.pathLabel+'）','empty drafts cannot retain a cached restricted caption');
  assert.equal(h.calls.fleet,0);assert.equal(h.calls.equipment,0);
});
