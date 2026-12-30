'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const create=require('../../src/ui/components/route_picker');
test('ordinary and quest routes prioritize measured success per departure within the same objective',()=>{
  const {fromRatio}=require('../../src/domain/combat/combat_balance');
  const route=(key,ratio,winRate)=>({key,row:{questPlan:{objectiveKey:'boss-S',winRate}},
    combat:{status:'estimated',samples:1024,balance:fromRatio(ratio)}});
  const first=route('stronger',3,.5),next=route('more-wins',2,.55),middle=route('no-rate',2.5);
  const best=()=>create.routeNeighbor([first,middle,next],'','',1);
  assert.deepEqual(create.routeGroups([first,middle,next],'')[0].options.map(o=>o.key),['more-wins','stronger','no-rate']);
  middle.combat.balance=fromRatio(4);assert.equal(best(),'more-wins');
  middle.combat=null;next.combat=first.combat;assert.equal(best(),'more-wins');
  next.combat=null;assert.equal(best(),'more-wins','a measured win rate survives a missing display estimate');
  first.combat=null;assert.equal(best(),'more-wins','fall back to a shared objective if forecasts are absent');
  first.combat=route('a',3).combat;next.combat=route('b',1).combat;
  first.questObjectiveKey=next.questObjectiveKey='boss-S';assert.equal(best(),'more-wins');
  next.row.questPlan.winRate=.5;first.row.questPlan.arrivalRate=.6;next.row.questPlan.arrivalRate=.9;
  assert.equal(best(),'more-wins','equal quest rates prefer more safe arrivals');
  next.row.questPlan.arrivalRate=.6;assert.equal(best(),'stronger');
  next.row.questPlan.winRate=.55;next.questObjectiveKey=next.row.questPlan.objectiveKey='boss-A';
  assert.equal(best(),'stronger','never compare different quest objectives');
});
test('B182 selects the route with more Boss S victories per departure ahead of its balance grade',()=>{
  const {fromRatio}=require('../../src/domain/combat/combat_balance');
  const option=(key,ratio,wins)=>({key,row:{questPlan:{code:'B182',samples:100,wins}},
    combat:{status:'estimated',balance:fromRatio(ratio)}});
  assert.equal(create.routeNeighbor([option('strong-balance',3,10),option('more-s',1,12)],'','',1),'more-s');
});
test('map route shortcuts follow picker order, skip blocked and adaptive routes, and stay in the same gauge',()=>{
  const {routeNeighbor}=create,{fromRatio}=require('../../src/domain/combat/combat_balance');
  const combat=ratio=>({status:'estimated',balance:fromRatio(ratio)});
  const options=[{key:'a',phase:'gauge1',combat:combat(1)},{key:'b',phase:'gauge1',combat:combat(3)},
    {key:'blocked',phase:'gauge1',status:'notFound',combat:combat(2)},
    {key:'adaptive',phase:'gauge1',fallback:true},{key:'other',phase:'gauge2'}];
  assert.equal(routeNeighbor(options,'','gauge1',1),'b');
  assert.equal(routeNeighbor(options,'','gauge1',-1),'a');
  assert.equal(routeNeighbor(options,'b','gauge1',1),'a');
  assert.equal(routeNeighbor(options,'a','gauge1',-1),'b');
  assert.equal(routeNeighbor(options,'a','gauge1',1),'b');
  assert.equal(routeNeighbor(options,'other','gauge2',1),null);
  assert.equal(routeNeighbor(options,'adaptive','gauge1',1),'b');
});
test('map route shortcuts stay within the selected saury or non-saury routes',()=>{
  const {routeNeighbor}=create;
  const options=[{key:'normal1'},{key:'fish1',saury:true},{key:'normal2'},
    {key:'fish-blocked',saury:true,status:'notFound'}, {key:'fish2',routeCategory:'saury'},
    {key:'fish-fallback',saury:true,fallback:true}, {key:'fish-other',saury:true,phase:'gauge2'}];
  assert.equal(routeNeighbor(options,'normal1','',1),'normal2');
  assert.equal(routeNeighbor(options,'normal1','',-1),'normal2');
  assert.equal(routeNeighbor(options,'normal2','',1),'normal1');
  assert.equal(routeNeighbor(options,'fish1','',1),'fish2');
  assert.equal(routeNeighbor(options,'fish1','',-1),'fish2');
  assert.equal(routeNeighbor(options,'fish2','',1),'fish1');
  assert.equal(routeNeighbor(options.filter(row=>row.key!=='fish2'),'fish1','',1),null);
  assert.equal(routeNeighbor(options.filter(row=>row.key!=='normal2'),'normal1','',-1),null);
});
function harness(props){
  let i=0,tree;const states=[];
  const React={createElement:(type,props,...children)=>({type,props:props||{},children:children.flat()}),
    useState(initial){const k=i++;if(!(k in states))states[k]=initial;return [states[k],v=>states[k]=v];},
    useRef(initial){const k=i++;return states[k]||(states[k]={current:initial});},useEffect:()=>{}};
  const Picker=create(React),render=()=>{i=0;tree=Picker(props);};
  const all=(node,p)=>!node||typeof node!=='object'?[]:[...(p(node)?[node]:[]),...node.children.flatMap(c=>all(c,p))];
  render();return {render,all:p=>all(tree,p),find:p=>all(tree,p)[0],open(){all(tree,n=>n.props['aria-haspopup']==='dialog')[0].props.onClick();render();}};
}
test('7-5 offers all three S unlock routes as a separate localized phase',()=>{
  const plans=require('../../src/domain/routes/route_plans'),{setLocale}=require('../../src/shared/i18n');
  const options=create.pickerOptions('7-5','boss',plans.recommendedOptions('7-5','boss'));
  const calls=[],ui=harness({area:'7-5',options,currentPhase:'gauge3',onChange:key=>calls.push(key)});
  const rows=options.filter(o=>o.routeTarget==='M');
  assert.equal(rows.length,3);assert(rows.every(o=>o.phase==='gimmick'&&o.nodes.at(-1)==='M'));
  try{for(const [locale,label] of [['zh-CN','解谜 · M 点 S 胜'],['ja-JP','ギミック · MマスS勝利'],['zh-TW','解謎 · M 點 S 勝']]){
    setLocale(locale);ui.open();
    const group=ui.find(n=>n.props.role==='group'&&n.props['aria-label']===label);
    const toggle=group.children[0];assert.equal(toggle.props['aria-expanded'],false);
    toggle.props.onClick();ui.render();
    ui.find(n=>n.props.key===rows[0].key).props.onClick();ui.render();
    assert.equal(calls.at(-1),rows[0].key);
  }}finally{setLocale('zh-CN');}
});
test('5-6 shows both arrival presets without a victory requirement in every locale',()=>{
  const plans=require('../../src/domain/routes/route_plans'),{setLocale}=require('../../src/shared/i18n');
  const options=create.pickerOptions('5-6','boss',plans.recommendedOptions('5-6'));
  const entries=options.filter(o=>o.phase==='gimmick');
  assert.deepEqual(entries.map(o=>o.key),['guide:5-6-06','guide:5-6-07']);
  assert(entries.every(o=>o.routeTarget==='R'&&o.unlockRank==='arrival'));
  try{for(const [locale,label] of [['zh-CN','解谜 · 抵达 R 点'],['ja-JP','ギミック · Rマス到達'],['zh-TW','解謎 · 抵達 R 點']]){
    setLocale(locale);
    const ui=harness({area:'5-6',options,currentPhase:'gimmick'});ui.open();
    const group=ui.all(n=>n.props.role==='group')[0];
    assert.equal(group.props['aria-label'],label);assert.equal(group.children[0].props['aria-expanded'],true);
    for(const row of entries)assert.equal(ui.find(n=>n.props.key===row.key).props.tabIndex,0);
  }}finally{setLocale('zh-CN');}
});
test('task routes are collapsed by default and expand independently of normal routes in every locale',()=>{
  const plans=require('../../src/domain/routes/route_plans'),{setLocale}=require('../../src/shared/i18n');
  const options=create.pickerOptions('2-2','boss',plans.recommendedOptions('2-2','boss'));
  const calls=[],ui=harness({area:'2-2',options,value:'',onChange:key=>calls.push(key)});
  try{for(const [locale,label] of [['zh-CN','输送舰任务'],['ja-JP','補給艦任務'],['zh-TW','運輸艦任務']]){
    setLocale(locale);ui.open();const toggle=()=>ui.find(n=>n.props.className==='paa-route-phase-toggle paa-route-task-toggle');
    assert(toggle().children.some(n=>n?.children?.includes(label)));assert.equal(toggle().props['aria-expanded'],false);
    assert.equal(ui.all(n=>n.props.className==='paa-route-task-heading').length,0);
    const task=()=>ui.find(n=>n.props.key==='guide:2-2-transport-carriers');assert(task());assert.equal(task().props.tabIndex,-1);
    const previous=calls.length;task().props.onClick();assert.equal(calls.length,previous);
    toggle().props.onClick();ui.render();assert.equal(toggle().props['aria-expanded'],true);assert.equal(task().props.tabIndex,0);
    task().props.onClick();ui.render();assert.equal(calls.at(-1),'guide:2-2-transport-carriers');
  }}finally{setLocale('zh-CN');}
  const fromTask=create.pickerOptions('2-2','B',plans.recommendedOptions('2-2','B'));
  assert(fromTask.some(row=>row.routeTarget==='boss'&&!row.routeCategory));
  assert(fromTask.some(row=>row.routeTarget==='B'&&row.routeCategory==='quest'));
  assert.equal(create.pickerOptions('1-4','boss',plans.recommendedOptions('1-4')).some(row=>row.routeCategory==='quest'),false);
});
test('a selected task route stays visible in the trigger while its group opens collapsed',()=>{
  const plans=require('../../src/domain/routes/route_plans'),options=create.pickerOptions('2-2','B',plans.recommendedOptions('2-2','B'));
  const key='guide:2-2-transport-carriers',ui=harness({area:'2-2',options,value:key,onChange(){}});
  assert.match(ui.find(n=>n.props.className==='paa-wb-route-name').children.join(''),/输送舰空母流/);
  ui.open();const toggle=ui.find(n=>n.props.className==='paa-route-phase-toggle paa-route-task-toggle');
  assert.equal(toggle.props['aria-expanded'],false);
  const selected=ui.find(n=>n.props.key===key);assert.equal(selected.props['aria-selected'],true);assert.equal(selected.props.tabIndex,-1);
});
test('2-1 combined quest routes have a localized collapsed section',()=>{
  const plans=require('../../src/domain/routes/route_plans'),{setLocale}=require('../../src/shared/i18n');
  const options=create.pickerOptions('2-1','boss',plans.recommendedOptions('2-1','boss'));
  const ui=harness({area:'2-1',options,value:'',onChange(){}});
  try{for(const [locale,label] of [['zh-CN','空母与输送舰任务'],['ja-JP','空母・補給艦任務'],['zh-TW','空母與運輸艦任務']]){
    setLocale(locale);ui.open();const toggle=ui.find(n=>n.props.className==='paa-route-phase-toggle paa-route-task-toggle');
    assert(toggle.children.some(n=>n?.children?.includes(label)));assert.equal(toggle.props['aria-expanded'],false);
    ui.open();
  }}finally{setLocale('zh-CN');}
});
test('5-2 training routes are grouped and initially folded in all locales',()=>{
  const plans=require('../../src/domain/routes/route_plans'),{setLocale}=require('../../src/shared/i18n');
  const options=create.pickerOptions('5-2','boss',plans.recommendedOptions('5-2','boss'));
  const ui=harness({area:'5-2',options,value:'',onChange(){}});
  try{for(const [locale,label] of [['zh-CN','练级路线'],['ja-JP','レベリングルート'],['zh-TW','練級路線']]){
    setLocale(locale);ui.open();const toggle=ui.find(n=>n.props.className==='paa-route-phase-toggle paa-route-task-toggle');
    assert(toggle.children.some(n=>n?.children?.includes(label)));assert.equal(toggle.props['aria-expanded'],false);
    assert.deepEqual(ui.all(n=>n.props.key?.startsWith?.('guide:5-2-')&&n.props.tabIndex===0).map(n=>n.props.key),
      ['guide:5-2-02','guide:5-2-heavyt']);
    assert.equal(ui.find(n=>n.props.key==='guide:5-2-training-submarine').props.tabIndex,-1);
    ui.open();
  }}finally{setLocale('zh-CN');}
});
test('resource routes have their own collapsed group beside quest routes in all locales',()=>{
  const plans=require('../../src/domain/routes/route_plans'),{setLocale}=require('../../src/shared/i18n');
  const options=create.pickerOptions('2-1','boss',plans.recommendedOptions('2-1','boss'));
  const calls=[],ui=harness({area:'2-1',options,value:'',onChange:key=>calls.push(key)});
  try{for(const [locale,label] of [['zh-CN','资源路线'],['ja-JP','資源回収ルート'],['zh-TW','資源路線']]){
    setLocale(locale);ui.open();const toggles=ui.all(n=>n.props.className==='paa-route-phase-toggle paa-route-task-toggle');
    assert.equal(toggles.length,2);const toggle=toggles.find(row=>row.children.some(n=>n?.children?.includes(label)));
    assert(toggle);assert.equal(toggle.props['aria-expanded'],false);
    toggle.props.onClick();ui.render();assert.equal(ui.find(n=>n.props.key==='guide:2-1-resource-torpedo').props.tabIndex,0);
    ui.find(n=>n.props.key==='guide:2-1-resource-torpedo').props.onClick();ui.render();
    assert.equal(calls.at(-1),'guide:2-1-resource-torpedo');
    ui.open();const reopened=ui.all(n=>n.props.className==='paa-route-phase-toggle paa-route-task-toggle').find(row=>row.children.some(n=>n?.children?.includes(label)));
    reopened.props.onClick();ui.render();ui.open();
  }}finally{setLocale('zh-CN');}
});
test('2-4 and 6-3 expose development-material routes in collapsed resource groups',()=>{
  const plans=require('../../src/domain/routes/route_plans');
  for(const [area,key] of [['2-4','guide:2-4-resource-nails'],['6-3','guide:6-3-resource-recon']]){
    const options=create.pickerOptions(area,'boss',plans.recommendedOptions(area,'boss'));
    const item=options.find(row=>row.key===key);assert(item,area);assert.equal(item.routeCategory,'resource');
    const ui=harness({area,options,value:'',onChange:()=>{}});ui.open();
    const toggle=ui.all(n=>n.props.className==='paa-route-phase-toggle paa-route-task-toggle')
      .find(row=>row.children.some(n=>n?.children?.includes('资源路线')));
    assert(toggle,area);assert.equal(toggle.props['aria-expanded'],false);
    assert.equal(ui.find(n=>n.props.key===key).props.tabIndex,-1);
    toggle.props.onClick();ui.render();assert.equal(ui.find(n=>n.props.key===key).props.tabIndex,0);
  }
});
test('route popup groups stages, highlights selection and has no separate clear button',()=>{
  const options=require('../../src/domain/routes/route_plans').recommendedOptions('7-3'),calls=[];
  const props={options,value:options[0].key,currentPhase:'gauge2',onChange:v=>calls.push(v)},ui=harness(props);
  ui.open();assert(ui.find(n=>n.props.role==='dialog'));assert.equal(ui.all(n=>n.props.role==='group')[0].props['aria-label'],'第 2 阶段');
  assert.equal(ui.all(n=>n.props['aria-selected']===true).length,1);
  assert(!ui.find(n=>n.props.className==='paa-area-panel-head'));
  assert(!ui.find(n=>n.props.className==='paa-route-reset'));
  assert(!ui.find(n=>n.props.className==='paa-route-clear'));
  ui.find(n=>n.props.className==='paa-route-option'&&n.props['aria-selected']===false).props.onClick();ui.render();
  assert.equal(calls.length,1);assert(calls[0]);assert(!ui.find(n=>n.props.role==='dialog'));
  props.disabled=true;ui.open();assert(!ui.find(n=>n.props.role==='dialog'));
});
test('route popup stays anchored and Escape never changes the fleet or selected route',()=>{
  const options=require('../../src/domain/routes/route_plans').recommendedOptions('1-4'),calls=[];
  const ui=harness({options,value:options[0].key,onChange:v=>calls.push(v)});ui.open();
  const anchor=ui.find(n=>n.props.className==='paa-area-anchor'),panel=ui.find(n=>n.props.role==='dialog');assert(anchor.children.includes(panel));
  assert.equal(ui.all(n=>n.props.role==='group').length,1);assert.equal(ui.all(n=>n.type==='h4').length,0);
  anchor.props.onKeyDown({key:'Escape',preventDefault(){},stopPropagation(){}});ui.render();assert.deepEqual(calls,[]);assert(!ui.find(n=>n.props.role==='dialog'));
});

test('route heading is part of the clickable selector',()=>{
  const ui=harness({options:[],value:'',onChange(){}}),trigger=ui.find(n=>n.props.className==='paa-area-trigger paa-route-trigger');
  assert(trigger.children.some(n=>n?.props?.className==='paa-picker-title'&&n.children.includes('路线')));
  assert.equal(ui.all(n=>n.props.className==='paa-area-label').length,0);
});

test('route picker clicks toggle the panel',()=>{
  const options=require('../../src/domain/routes/route_plans').recommendedOptions('1-4'),calls=[];
  const props={options,value:options[0].key,onChange:key=>calls.push(key)},ui=harness(props);
  const anchor=()=>ui.find(n=>n.props.className==='paa-area-anchor'),panel=()=>ui.find(n=>n.props.role==='dialog');
  assert.equal(typeof anchor().props.onPointerEnter,'function');assert.equal(typeof anchor().props.onPointerLeave,'function');assert.equal(typeof anchor().props.onClickCapture,'function');
  ui.find(n=>n.props['aria-label']==='路线').props.onClick();ui.render();assert(panel());
  ui.find(n=>n.props['aria-label']==='路线').props.onClick();ui.render();assert(!panel());
  ui.find(n=>n.props['aria-label']==='路线').props.onClick();ui.render();assert(panel());
  ui.find(n=>n.props['aria-label']==='路线').props.onClick();ui.render();assert(!panel());
  props.disabled=true;ui.render();assert(!panel());
  assert.deepEqual(calls,[]);
});

test('keyboard route browsing stays open when the pointer leaves',t=>{
  t.mock.timers.enable({apis:['setTimeout']});
  const calls=[],ui=harness({options:[{key:'a',name:'路线',nodes:['A']}],value:'',onChange:key=>calls.push(key)});
  const focused={},doc={activeElement:focused},anchor=()=>ui.find(n=>n.props.className==='paa-area-anchor');
  anchor().props.ref.current={ownerDocument:doc};ui.open();
  const panel=ui.find(n=>n.props.role==='dialog'),boundary={contains:node=>node===focused};
  panel.props.onKeyDownCapture({key:'ArrowDown',currentTarget:boundary});
  anchor().props.onPointerLeave({pointerType:'mouse'});t.mock.timers.tick(500);ui.render();
  assert(ui.find(n=>n.props.role==='dialog'));assert.deepEqual(calls,[]);
  doc.activeElement={};anchor().props.onPointerLeave({pointerType:'mouse'});t.mock.timers.tick(500);ui.render();
  assert(!ui.find(n=>n.props.role==='dialog'));assert.deepEqual(calls,[]);
});

test('selected route uses the same icon and color as its card for all five combat tiers',()=>{
  const {fromRatio}=require('../../src/domain/combat/combat_balance');
  const options=[.2,.5,1,2,4].map((ratio,i)=>({key:String(i),name:'路线',nodes:['A'],
    combat:{status:'estimated',samples:1024,balance:fromRatio(ratio)}}));
  const props={options,value:'0',onChange:()=>assert.fail('opening the picker must not clear a route')};
  const ui=harness(props);
  for(const option of options){
    props.value=option.key;ui.render();
    const trigger=ui.find(n=>n.props['aria-haspopup']==='dialog'),badge=trigger.children.at(-2);
    assert.equal(trigger.children.at(-1).props.className,'paa-area-chevron');
    assert.equal(badge.props.className,'paa-balance-tier');
    assert.equal(badge.props['data-tooltip'],option.combat.balance.label);
    assert(trigger.props['aria-description'].includes(option.combat.balance.label));
    assert.equal(badge.children.length,1);assert.equal(badge.children[0].type,'svg');
    assert.equal(ui.all(n=>n.type==='button').length,1);
    ui.open();
    const card=ui.find(n=>n.props['aria-selected']===true).children[0].children[1];
    assert.equal(badge.props['data-tier'],card.props['data-tier']);
    assert.deepEqual(badge.children[0],card.children[0]);
    ui.open();
  }
});

test('the combat icon shares the route trigger hover and click behavior',t=>{
  t.mock.timers.enable({apis:['setTimeout']});
  const combat={status:'estimated',samples:4096,balance:require('../../src/domain/combat/combat_balance').fromRatio(1)};
  const ui=harness({options:[{key:'a',name:'路线',nodes:['A'],combat}],value:'a',onChange:()=>assert.fail()});
  const icon=ui.find(n=>n.props['data-tier']==='势均力敌');
  assert(icon);assert.equal(icon.props.onClick,undefined);
  ui.find(n=>n.props.className==='paa-area-anchor').props.onPointerEnter({pointerType:'mouse',target:icon});
  t.mock.timers.tick(600);ui.render();assert(ui.find(n=>n.props.role==='dialog'));
  ui.open();assert(!ui.find(n=>n.props.role==='dialog'));
});

test('route trigger localizes its icon without changing the tier',()=>{
  const {setLocale}=require('../../src/shared/i18n');
  const combat={status:'estimated',samples:1024,balance:require('../../src/domain/combat/combat_balance').fromRatio(2)};
  const ui=harness({options:[{key:'a',name:'路线',nodes:['A'],combat}],value:'a'});
  try{
    for(const [locale,label] of [['ja-JP','優勢'],['zh-TW','明顯優勢']]){
      setLocale(locale);ui.render();
      assert.equal(ui.find(n=>n.props['data-tier']==='明显优势').props['data-tooltip'],label);
      assert(ui.find(n=>n.props['aria-haspopup']==='dialog').props['aria-description'].includes(label));
    }
  }finally{setLocale('zh-CN');}
});

test('opening the picker checks freshness and never advertises a dispatch screen as a final tier',()=>{
  const {fromRatio}=require('../../src/domain/combat/combat_balance');let checks=0;
  const combat={status:'estimated',samples:256,balance:fromRatio(2.99)};
  const ui=harness({value:'preview',options:[{key:'preview',nodes:['A'],name:'预览',combat}],onOpen:()=>checks++});
  ui.open();assert.equal(checks,1);assert(!ui.find(n=>n.props['data-tier']));
  assert(ui.find(n=>n.type==='small'&&n.children.includes('待计算')));
  combat.samples=1024;combat.balance=fromRatio(3.1);ui.render();
  assert(ui.find(n=>n.props['data-tier']==='压倒性优势'));ui.open();assert.equal(checks,1);
});

test('battle predictions replace priority labels and rank routes within each phase without changing selections',()=>{
  const {fromRatio}=require('../../src/domain/combat/combat_balance');
  const combat=ratio=>({status:'estimated',balance:fromRatio(ratio)});
  const options=[
    {key:'low',name:'较弱',phase:'gauge2',priority:'优先',combat:combat(.5)},
    {key:'high',name:'较强',phase:'gauge2',combat:combat(4)},
    {key:'tie1',name:'同档一',phase:'gauge2',combat:combat(2)},
    {key:'tie2',name:'同档二',phase:'gauge2',combat:combat(2)},
    {key:'mid',name:'同档更强',phase:'gauge2',combat:combat(2.5)},
    {key:'pending',name:'计算中',phase:'gauge2',combat:{status:'pending'}},
    {key:'unknown',name:'未能评估',phase:'gauge2',combat:{status:'unknown'}},
    {key:'blocked',name:'缺船',phase:'gauge2',status:'notFound',combat:combat(10)},
    {key:'other',name:'其他阶段',phase:'gauge1',combat:combat(20)}
  ];
  const before=options.map(option=>option.key),calls=[];
  const ui=harness({options,value:'low',currentPhase:'gauge2',onChange:key=>calls.push(key)});ui.open();
  const groups=ui.all(n=>n.props.role==='group');
  assert.deepEqual(groups.map(n=>n.props['aria-label']),['第 2 阶段','第 1 阶段']);
  const rows=ui.all(n=>n.props.className==='paa-route-option');
  assert.deepEqual(rows.map(n=>n.props.key),['high','mid','tie1','tie2','low','pending','unknown','blocked','other']);
  assert.deepEqual(options.map(option=>option.key),before,'input order must not be mutated');
  const texts=node=>typeof node==='string'?node:node&&typeof node==='object'?node.children.map(texts).join(''):'';
  const row=key=>rows.find(n=>n.props.key===key);
  assert.match(texts(row('high')),/压倒性优势/);assert.match(texts(row('low')),/明显劣势/);
  assert(!texts(row('low')).includes('优先'));assert.match(texts(row('pending')),/计算中/);
  assert.match(texts(row('unknown')),/暂不可评估/);assert.match(texts(row('blocked')),/上次未找到方案/);
  assert.equal(row('low').props['aria-selected'],true);assert.deepEqual(calls,[]);
});

test('other gauges stay folded and cannot be selected until explicitly expanded; expansion does not search',()=>{
  const options=require('../../src/domain/routes/route_plans').recommendedOptions('5-6'),calls=[];
  const props={area:'5-6',options,value:'',currentPhase:'gauge3',onChange:key=>calls.push(key)},ui=harness(props);
  const toggles=()=>ui.all(n=>n.props.className==='paa-route-phase-toggle');
  const bodies=()=>ui.all(n=>n.props.className==='paa-collapse');
  ui.open();assert.equal(toggles().length,3);
  assert.deepEqual(toggles().map(n=>n.props['aria-expanded']),[true,false,false]);
  assert.deepEqual(bodies().map(n=>n.props['aria-hidden']),[false,true,true]);
  const first=options.find(o=>o.phase==='gauge1');
  const option=()=>ui.find(n=>n.props.key===first.key);
  assert.equal(option().props.tabIndex,-1);option().props.onClick();assert.deepEqual(calls,[]);
  toggles()[1].props.onClick();ui.render();assert.deepEqual(calls,[]);
  assert.equal(option().props.tabIndex,0);option().props.onClick();ui.render();assert.deepEqual(calls,[first.key]);
  props.value=first.key;ui.open();assert.equal(bodies()[1].props['aria-hidden'],false,'selected phase stays visible when reopening');
  props.area='7-3';props.options=require('../../src/domain/routes/route_plans').recommendedOptions('7-3');props.value='';props.currentPhase='gauge2';ui.render();
  assert.deepEqual(toggles().map(n=>n.props['aria-expanded']),[true,false],'expansion from another map cannot leak');
});

test('route trigger removes stale icons for unselected, pending, unknown and blocked routes',()=>{
  const combat={status:'estimated',samples:1024,balance:require('../../src/domain/combat/combat_balance').fromRatio(1)};
  const option={key:'a',name:'路线',nodes:['A'],combat},props={options:[option],value:'a'};
  const ui=harness(props);assert(ui.find(n=>n.props['data-tier']));
  props.value='';ui.render();assert(!ui.find(n=>n.props['data-tier']));
  props.value='a';
  for(const status of ['pending','unknown','unreachable']){
    option.combat={...combat,status};ui.render();assert(!ui.find(n=>n.props['data-tier']));
  }
  option.combat=combat;option.status='notFound';ui.render();assert(!ui.find(n=>n.props['data-tier']));
});

test('adaptive result remains display-only and the user can choose a curated route',()=>{
  const options=require('../../src/domain/routes/route_plans').recommendedOptions('1-2'),fallback=options.find(o=>o.fallback);
  const curated=options.filter(o=>!o.fallback),calls=[];
  const props={area:'1-2',options,value:fallback.key,onChange:key=>calls.push(key)},ui=harness(props);
  assert.match(ui.find(n=>n.props.className==='paa-wb-route-name').children.join(''),/自适应路线/);
  ui.open();assert(!ui.find(n=>n.props.role==='option'&&n.props.key===fallback.key));
  assert(ui.find(n=>n.props.role==='option'&&n.props.key===curated[0].key));
  ui.find(n=>n.props.role==='option'&&n.props.key===curated[0].key).props.onClick();
  assert.deepEqual(calls,[curated[0].key]);
});

test('failed or unconfirmed route choices are disabled until their status is cleared',()=>{
  const calls=[],options=[{key:'ok',name:'可用',nodes:['A']},{key:'bad',name:'缺船',nodes:['B'],status:'notFound'},
    {key:'unknown',name:'待确认',nodes:['C'],status:'unconfirmed'}],props={options,value:'ok',onChange:key=>calls.push(key)};
  const ui=harness(props);ui.open();
  const row=key=>ui.find(n=>n.props.key===key&&n.props.role==='option');
  assert(row('bad').props.disabled);assert.equal(row('bad').props.tabIndex,-1);assert(row('unknown').props.disabled);
  row('bad').props.onClick();row('unknown').props.onClick();assert.deepEqual(calls,[]);
  props.options=options.map(({status,...option})=>option);ui.render();assert(!row('bad').props.disabled);
  row('bad').props.onClick();assert.deepEqual(calls,['bad']);
});

test('popup grid navigation follows its columns and skips folded stages',()=>{
  const options=require('../../src/domain/routes/route_plans').recommendedOptions('5-6');
  const ui=harness({options,value:'',currentPhase:'gauge3',onChange:()=>{}});ui.open();
  const anchor=ui.find(n=>n.props.className==='paa-area-anchor'),focused=[];
  const rows=Array.from({length:6},(_,i)=>({focus:()=>focused.push(i),closest:()=>grid}));
  const grid={querySelectorAll:()=>rows,ownerDocument:{defaultView:{getComputedStyle:()=>({gridTemplateColumns:'200px 200px'})}}};
  const ref=anchor.props.ref;ref.current={};
  const folded={focus:()=>assert.fail('folded phase received focus'),closest:selector=>selector==='[aria-hidden=true]'?{}:null};
  const section=ui.find(n=>n.props.role==='dialog');section.props.ref.current={querySelectorAll:()=>[...rows,folded]};
  rows.forEach(row=>{row.closest=selector=>selector==='.paa-route-options'?grid:null;});
  const press=(key,target)=>anchor.props.onKeyDown({key,target,preventDefault(){}});
  press('ArrowDown',rows[0]);press('ArrowUp',rows[4]);press('ArrowRight',rows[1]);press('ArrowLeft',rows[2]);press('End',rows[2]);
  assert.deepEqual(focused,[2,2,2,1,5]);
});

test('route popup follows its trigger rather than extending over the reset button',()=>{
  const {pickerPlacement}=require('../../src/ui/components/picker_placement');
  const region={getBoundingClientRect:()=>({left:30,right:500,width:470})};
  const anchor={getBoundingClientRect:()=>({left:70,right:454,width:384,bottom:100}),closest:selector=>selector==='.paa-area-picker'?region:null};
  const placement=pickerPlacement(anchor,1200);
  assert.equal(placement.width,384);assert.equal(placement.left,0);
  assert.equal(placement.rect.left+placement.left,70,'panel begins at the trigger left edge');
  assert.equal(placement.rect.left+placement.left+placement.width,454,'panel ends at the trigger right edge');
  const narrow=pickerPlacement(anchor,400);assert.equal(narrow.width,376);
  assert(narrow.rect.left+narrow.left>=12);assert(narrow.rect.left+narrow.left+narrow.width<=388);
});

test('reviewed farming preference wins only within the same available quest target',()=>{
  const {fromRatio}=require('../../src/domain/combat/combat_balance');
  const route=(key,ratio,preferred)=>({key,routeCategory:'quest',questKind:'carrierTransport',routeTarget:'A',
    row:{farmingPreferred:preferred},combat:{status:'estimated',balance:fromRatio(ratio)}});
  const heavy=route('heavy',5,false),cheap=route('light',3,true);
  const other={...route('other',6,false),routeTarget:'B',questKind:'transport'};
  const ordered=()=>create.routeGroups([heavy,cheap,other],'')[0].options.map(o=>o.key);
  assert.deepEqual(ordered(),['other','light','heavy']);
  heavy.row.questPlan={objectiveKey:'quest-S',code:'test',winRate:.8};
  assert.deepEqual(ordered(),['heavy','other','light']);
  delete heavy.row.questPlan;
  cheap.status='notFound';
  assert.deepEqual(ordered(),['other','heavy','light']);
});
