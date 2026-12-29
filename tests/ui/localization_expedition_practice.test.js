'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const i18n=require('../../src/shared/i18n');
const React={createElement:(type,props,...children)=>({type,props:props||{},children:children.flat()}),Fragment:'fragment'};
const nodes=node=>node&&typeof node==='object'?[node,...(node.children||[]).flatMap(nodes)]:[];
const text=node=>typeof node==='string'||typeof node==='number'?String(node):(node?.children||[]).map(text).join(' ');
const view=require('../../src/ui/expedition/expedition_view')(React);

test('all morale states are localized with their values',()=>{
  const E=require('../../src/application/models/expedition_model'),display=require('../../src/ui/i18n/mechanism_display');
  require('../../src/ui/components/mechanism_badges')(React);
  try{
    i18n.setLocale('ja-JP');assert.deepEqual([19,39,49,50].map(n=>display.label(E.moraleBadge(n))),['赤疲労 19','疲労 39','士気 49','✦ キラ 50']);
    i18n.setLocale('zh-TW');assert.deepEqual([19,39,49,50].map(n=>display.label(E.moraleBadge(n))),['紅臉 19','疲勞 39','士氣 49','✦ 有閃 50']);
  }finally{i18n.setLocale('zh-CN');}
});

test('running expeditions distinguish active fleets from historical monthly completion',()=>{
  const status=require('../../src/ui/expedition/status_text');
  const regular={runningFleets:[3],monthly:false,completion:'completed'};
  try{
    i18n.setLocale('zh-CN');assert.equal(status(regular),'第 3 舰队远征中');
    assert.equal(status({...regular,monthly:true}),'第 3 舰队远征中 · 本期曾完成');
    assert.equal(status({...regular,monthly:true,completion:'incomplete'}),'第 3 舰队远征中 · 本期尚未完成');
    assert.equal(status({...regular,monthly:true,completion:'unknown'}),'第 3 舰队远征中 · 本期完成状态待同步');
    assert.equal(status({...regular,runningFleets:[]}), '已完成');
    assert.equal(status.availability({...regular,runningFleets:[],unlocked:true}),'可进行');
    assert.equal(status.availability({...regular,runningFleets:[],unlocked:false,completion:'locked'}),'待解锁');
    assert.equal(status.availability({...regular,runningFleets:[],unlocked:false,completion:'unknown'}),'待同步');
    assert.equal(status.availability({...regular,runningFleets:[],unlocked:true,monthly:true}),'本期已完成');
    i18n.setLocale('ja-JP');assert.equal(status({...regular,monthly:true}),'第3艦隊が遠征中 · 今期達成歴あり');
    assert.equal(status.availability({...regular,runningFleets:[],unlocked:true}),'実施可能');
    assert.equal(status.availability({...regular,runningFleets:[],unlocked:false,completion:'locked'}),'解放待ち');
    i18n.setLocale('zh-TW');assert.equal(status({...regular,monthly:true}),'第 3 艦隊遠征中 · 本期曾完成');
    assert.equal(status.availability({...regular,runningFleets:[],unlocked:true}),'可進行');
    assert.equal(status.availability({...regular,runningFleets:[],unlocked:false,completion:'locked'}),'待解鎖');
  }finally{i18n.setLocale('zh-CN');}
});

test('resource value tooltips localize the per-trip and hourly breakdown',()=>{
  const args={mission:{missionId:43},master:{api_time:120},hasShips:true,rate:80,incomeUnit:'hour',
    income:{repair:{status:'reference',type:1,protectedLine:false},rows:[{name:'燃料',base:80,success:100,great:150,cost:30,net:65,greatNet:115,repairCost:5}]}};
  try{
    i18n.setLocale('ja-JP');const ja=nodes(view.overview(args)).find(n=>n.props.className==='paa-exp-income-value').props['data-tooltip'];
    assert.equal(ja,'基本報酬：+40\n報酬加算：+10\n補給消費：-15\n修理消費：-2.5');
    const jaNote=nodes(view.overview(args)).find(n=>n.props['data-tooltip']?.includes('参考条件'));
    assert.match(jaNote.props['data-tooltip'],/最大3隻.*中破/);
    i18n.setLocale('zh-TW');const tw=nodes(view.overview(args)).find(n=>n.props.className==='paa-exp-income-value').props['data-tooltip'];
    assert.equal(tw,'基礎收益：+40\n收益加成：+10\n補給消耗：-15\n修理消耗：-2.5');
    const twNote=nodes(view.overview({...args,income:{...args.income,repair:{status:'reference',type:2,protectedLine:false}}}))
      .find(n=>n.props['data-tooltip']?.includes('參考情境'));
    assert.match(twNote.props['data-tooltip'],/剩餘 1 點耐久.*上限/);
  }finally{i18n.setLocale('zh-CN');}
});

test('expedition attributes label aircraft exclusion in every supported language',()=>{
  const check={type:'totalLos',left:58,right:60,sat:false};
  const args={mission:null,master:{},expedition:{eligible:false,checks:[check]},income:null,hasShips:true};
  try{
    i18n.setLocale('zh-CN');const zh=text(view.overview(args));
    assert.match(zh,/58 \/ 60/);assert.match(zh,/远征属性不计航空装备/);
    assert.match(zh,/差 2/);assert.doesNotMatch(zh,/待确认/);
    i18n.setLocale('ja-JP');assert.match(text(view.overview(args)),/遠征の能力値に航空装備を含めない/);
    i18n.setLocale('zh-TW');assert.match(text(view.overview(args)),/遠征屬性不計航空裝備/);
    assert.equal(check.sat,false);
  }finally{i18n.setLocale('zh-CN');}
});

test('expedition locale changes preserve conditions, probabilities, duration and game names',()=>{
  try{
    const args={mission:null,master:{api_time:95,api_win_item1:[999,1]},useItems:{999:{api_name:'特製「試験」装備'}},
      expedition:{eligible:false,checks:[{type:'shipCount',left:3,right:6,sat:false}]},rate:35,income:null,hasShips:true};
    const render=locale=>{i18n.setLocale(locale);return view.overview(args);};
    const zh=render('zh-CN'),ja=render('ja-JP'),tw=render('zh-TW');
    assert.match(text(zh),/出航条件/);assert.match(text(ja),/出発条件/);assert.match(text(tw),/出航條件/);
    assert.match(text(ja),/1時間35分/);assert.match(text(tw),/1小時35分/);
    for(const tree of [zh,ja,tw]){
      assert.match(text(tree),/3 \/ 6/);assert.match(text(tree),/35%/);assert.match(text(tree),/65%/);
      assert.match(text(tree),/特製「試験」装備/);
      assert.equal(nodes(tree).find(n=>n.props['data-type']==='shipCount').props['data-satisfied'],false);
    }
  }finally{i18n.setLocale('zh-CN');}
});

test('practice labels change locale without changing opponent selection and rank',()=>{
  const store=require('../helpers/workbench_fixture')();
  store.practiceState={known:true,opponents:[{id:10,index:1,name:'Admiral X',ships:[{masterId:1,level:55}],rank:'S'}],revision:1};
  const states=[],refs=[];let i=0,j=0;
  const R={...React,useEffect:()=>{},useState(initial){const k=i++;if(!(k in states))states[k]=typeof initial==='function'?initial():initial;return [states[k],v=>{states[k]=typeof v==='function'?v(states[k]):v;}];},
    useRef(initial){const k=j++;return refs[k]||(refs[k]={current:initial});}};
  const Page=require('../../src/ui/practice/practice_page')(R,{getStore:()=>store,getController:()=>({preview:()=>({})})});
  const render=()=>{i=0;j=0;return Page({kind:'practice',automaticOperations:false});};
  try{
    i18n.setLocale('zh-CN');let tree=render();nodes(tree).find(n=>n.props.className==='paa-practice-opponent-select').props.onClick();tree=render();
    assert.equal(nodes(tree).find(n=>n.props.className==='paa-practice-opponent-select').props['aria-pressed'],true);
    i18n.setLocale('ja-JP');tree=render();assert.match(text(tree),/演習相手/);assert.match(text(tree),/Admiral X/);
    assert.equal(nodes(tree).find(n=>n.props.className==='paa-practice-opponent-select').props['aria-pressed'],true);
    i18n.setLocale('zh-TW');tree=render();assert.match(text(tree),/演習對手/);assert.match(text(tree),/Admiral X/);
    assert.equal(nodes(tree).find(n=>n.props.className==='paa-practice-opponent-select').props['aria-pressed'],true);
  }finally{i18n.setLocale('zh-CN');}
});

test('fleet-type departure conditions translate from stable type ids without altering evaluation',()=>{
  const checks=[{type:'fleetCompo',sat:false,detail:[{parts:[{estype:'CL',actual:1,need:2},{estype:'DD',actual:2,need:3}]}]}];
  const args={mission:null,master:{api_time:60},expedition:{eligible:false,checks},income:null,hasShips:true};
  try{
    i18n.setLocale('zh-CN');const zh=text(view.overview(args));
    i18n.setLocale('ja-JP');const ja=text(view.overview(args));
    i18n.setLocale('zh-TW');const tw=text(view.overview(args));
    assert.match(zh,/轻巡 1 \/ 2/);assert.match(ja,/軽巡 1 \/ 2/);assert.match(tw,/輕巡 1 \/ 2/);
    assert.match(ja,/駆逐艦 2 \/ 3/);assert.equal(checks[0].sat,false);assert.equal(checks[0].detail[0].parts[0].estype,'CL');
  }finally{i18n.setLocale('zh-CN');}
});

test('expedition prerequisites render translated labels while preserving original quest name',()=>{
  const args={mission:{missionId:1},master:{api_time:15},missionMasters:{},missionProgress:{},fleets:[],useItems:{},rate:null,income:null,hasShips:false};
  try{
    i18n.setLocale('ja-JP');const ja=text(view.overview(args));assert.match(ja,/前提/);assert.match(ja,/任務 A4/);assert.match(ja,/6隻編成の艦隊を編成せよ/);
    i18n.setLocale('zh-TW');const tw=text(view.overview(args));assert.match(tw,/完成任務 A4/);assert.match(tw,/6隻編成の艦隊を編成せよ/);
  }finally{i18n.setLocale('zh-CN');}
});

test('game-provided reward names are preserved even when identical to resource labels',()=>{
  const args={mission:null,master:{api_time:30,api_win_item1:[999,1]},useItems:{999:{api_name:'弹药'}},rate:0,income:null,hasShips:false};
  try{
    i18n.setLocale('ja-JP');const tree=view.overview(args),item=nodes(tree).find(n=>n.props.className==='paa-exp-income-row paa-exp-item-row');
    assert(item);assert.match(text(item),/弹药/);assert.doesNotMatch(text(item),/弾薬/);
  }finally{i18n.setLocale('zh-CN');}
});

test('unknown game ship type and game name are not translated even if they match plugin vocabulary',()=>{
  const store=require('../helpers/workbench_fixture')();
  store.const.$ships[1].api_name='舰娘';store.const.$ships[1].api_stype=99;store.const.$shipTypes[99]={api_name:'驱逐'};
  store.practiceState={known:true,opponents:[{id:10,index:1,name:'Player',ships:[{masterId:1,level:55}]}],revision:1};
  const states=[],refs=[];let i=0,j=0;
  const R={...React,useEffect:()=>{},useState(initial){const k=i++;if(!(k in states))states[k]=typeof initial==='function'?initial():initial;return [states[k],v=>{states[k]=typeof v==='function'?v(states[k]):v;}];},
    useRef(initial){const k=j++;return refs[k]||(refs[k]={current:initial});}};
  const Page=require('../../src/ui/practice/practice_page')(R,{getStore:()=>store,getController:()=>({preview:()=>({})})});
  const render=()=>{i=0;j=0;return Page({kind:'practice',automaticOperations:false});};
  try{
    i18n.setLocale('ja-JP');let tree=render();nodes(tree).find(n=>n.props.className==='paa-practice-opponent-select').props.onClick();tree=render();
    const enemy=nodes(tree).find(n=>n.props.className==='paa-practice-enemy-ship');assert(enemy);
    assert.match(text(enemy),/舰娘/);assert.match(text(enemy),/驱逐/);assert.doesNotMatch(text(enemy),/駆逐艦/);
  }finally{i18n.setLocale('zh-CN');}
});
