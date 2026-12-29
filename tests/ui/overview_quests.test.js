'use strict';
require('../fixtures/quests/historical');
const test=require('node:test'),assert=require('node:assert/strict');
const create=require('../../src/ui/fleet/overview_quests');
const catalog=require('../../data/quests/requirements.json').quests;
const task=code=>{const q=catalog.find(row=>row.code===code);return {api_no:q.ids[0],api_title:q.title,api_state:2};};
const React={createElement:(type,props,...children)=>({type,props:props||{},children:children.flat()})};
const walk=(node,p)=>!node||typeof node!=='object'?[]:[...(p(node)?[node]:[]),...(node.children||[]).flatMap(child=>walk(child,p))];
const strings=node=>!node||typeof node!=='object'?String(node??''):(node.children||[]).map(strings).join(' ');
function harness(props,options){
  const states=[];let index=0,tree;
  const react={...React,useState(initial){const i=index++;if(!(i in states))states[i]=typeof initial==='function'?initial():initial;
    return [states[i],value=>{states[i]=typeof value==='function'?value(states[i]):value;}];}};
  const Component=create(react,options),render=()=>{index=0;tree=Component(props);return tree;};
  render();return {render,find:p=>walk(tree,p)[0],all:p=>walk(tree,p)};
}

test('current fleet task overview uses the shared accessible status icon',()=>{
  const state={questState:{known:true,tasks:[task('B131')]}};
  const ui=harness({state}),status=ui.find(node=>node.props.className==='paa-quest-state');
  assert(status);assert.equal(status.props['data-status'],'active');
  assert.equal(status.children[0].type,'svg');assert.equal(status.children[0].props['aria-hidden'],true);
  assert.equal(status.children.at(-1),'进行中');
});

test('activity display does not hide sortie, practice or factory tasks or change their categories',()=>{
  const quests=require('../fixtures/quests/2026-saury.json').quests;
  const rows=[quests.find(q=>q.category==='B'),...['2611C3','2611F1','2611F2'].map(code=>quests.find(q=>q.code===code))];
  const state={questState:{known:true,tasks:rows.map((q,i)=>({api_no:q.ids[0],api_title:q.title,api_detail:'原文<br>条件',api_state:i===3?3:2,api_category:[2,3,11,11][i]}))}};
  for(const sauryUiEnabled of [false,true]){
    const ui=harness({state,sauryUiEnabled});
    const tab=label=>{ui.find(n=>n.type==='button'&&strings(n).startsWith(label)).props.onClick();ui.render();return ui.all(n=>n.type==='article');};
    assert.match(strings(tab('出击')[0]),/秋刀魚/);assert.match(strings(tab('演习')[0]),/秋刀魚/);
    const factory=tab('工厂');assert.deepEqual(factory.map(n=>n.props['data-quest-id']),[1110,1144]);
    for(const card of factory){
      assert(walk(card,n=>n.props['data-tooltip']==='原文\n条件').length);
      assert.match(strings(card),/编成.*目标.*报酬/s);
    }
    assert.equal(tab('其他').length,0);
  }
});

test('year-end cards show individual objectives without extra progress summaries',t=>{
  t.mock.method(Date,'now',()=>Date.parse('2026-12-28T03:00:00Z'));
  const tasks=require('../../data/quests/limited/2026-year-end.json').quests.map(q=>({
    api_no:q.ids[0],api_title:q.title,api_category:({B:10,C:3,F:11})[q.category],api_state:2,api_progress_flag:q.category==='B'?2:1
  }));
  const state={questState:{known:true,tasks},info:{ships:{},equips:{},airbase:[],resources:[2026,2026,2026,0],useitems:{11:{api_count:26}}}};
  const getQuestGoalProgressForTasks=rows=>new Map(rows.flatMap(q=>q.goals.filter(g=>g.key).map(g=>
    [`${q.id}:${g.key}`,g.map==='1-3'?1:g.kind==='factoryDiscard'?2:0])));
  const ui=harness({state},{getController:()=>({getQuestGoalProgressForTasks})});
  const progress=id=>{
    const card=ui.find(n=>n.props['data-quest-id']===id);
    assert(card);
    assert.equal(walk(card,n=>n.props.className==='paa-overview-game-progress').length,0);
    return walk(card,n=>n.props.className==='paa-overview-goal-status').map(strings);
  };
  const tab=label=>{ui.find(n=>n.type==='button'&&strings(n).startsWith(label)).props.onClick();ui.render();};
  assert.deepEqual(progress(1024),['1 / 1','0 / 1','0 / 1','0 / 1']);
  tab('演习');assert.deepEqual(progress(361),['— / 2','0 / 4']);
  tab('工厂');
  assert.deepEqual(progress(1121),['2 / 12','2 / 12','2 / 12','0 / 8','0 / 6','2026 / 2026']);
  assert.deepEqual(progress(1146),['2 / 9','2 / 9','2 / 18','0 / 6','26 / 26','2026 / 2026']);
  assert.deepEqual(progress(1147),['2 / 8','2 / 16','2 / 20','0 / 6','0 / 6','2026 / 2026']);
  state.info.useitems[11].api_count=25;ui.render();
  assert.equal(progress(1146)[4],'25 / 26');
  delete state.info.useitems;ui.render();
  assert.equal(progress(1146)[4],'— / 26');
});

test('uncatalogued tasks show game facts and progress flags without placeholder checks or estimated counts',()=>{
  for(const [api_category,label,api_progress_flag,progress] of [[2,'出击',1,'进度 50% 以上'],[3,'演习',2,'进度 80% 以上'],[4,'远征',0,'进度未满 50%'],[11,'工厂',null,null]]){
    const live={api_no:999991,api_category,api_state:2,api_progress_flag,api_title:'臨時任務',api_detail:'艦隊を編成<br>出撃せよ！',api_get_material:[300,0,0,0]};
    const ui=harness({state:{questState:{known:true,tasks:[live]}}});
    ui.find(n=>n.type==='button'&&strings(n).startsWith(label)).props.onClick();ui.render();
    const card=ui.find(n=>n.type==='article');assert.match(strings(card),/臨時任務.*进行中.*艦隊を編成\n出撃せよ！/);
    assert(walk(card,n=>n.props['aria-label']==='燃料 300').length);
    assert.equal(walk(card,n=>n.props.className==='paa-overview-game-progress')[0]?.children[0]??null,progress);
    assert.doesNotMatch(strings(card),/待确认|\d+ \/ \d+/);assert(!walk(card,n=>n.props.className==='paa-quest-requirements').length);
  }
});

test('current fleet task overview shows actual saury inventory independently of observed battle progress',()=>{
  const q=require('../fixtures/quests/2026-saury.json').quests[0];
  const state={questState:{known:true,tasks:[{api_no:q.ids[0],api_title:q.title,api_state:2,api_category:2}]},
    info:{useitems:{68:{api_count:5}}},const:{$useitems:{68:{api_name:'秋刀魚'}},$equips:{}}};
  const ui=harness({state}),progress=()=>ui.find(n=>n.props.className==='paa-overview-goal-status');
  assert.equal(progress().children[0],'5 / 8');assert.equal(progress().props['data-progress-source'],'inventory');
  assert.equal(progress().props.onPointerDown,undefined);
  state.info.useitems[68].api_count=9;ui.render();assert.equal(progress().children[0],'9 / 8');assert.equal(progress().props['data-complete'],true);
  delete state.info.useitems;ui.render();assert.equal(progress().children[0],'0 / 8');assert.equal(progress().props['data-progress-source'],'unknown');
});

test('overview task context menu opens both reviewed wiki links in the default browser',async()=>{
  const i18n=require('../../src/shared/i18n'),opened=[],navigated=[];
  const state={questState:{known:true,tasks:[task('B131')]}};
  try{for(const [language,menuName] of [['zh-CN','查看任务详情'],['ja-JP','任務の詳細を見る'],['zh-TW','查看任務詳情']]){
    i18n.setLocale(language);const ui=harness({state,onNavigate:d=>navigated.push(d)},{openExternal:url=>opened.push(url)});
    const card=()=>ui.find(n=>n.type==='article');assert.equal(card().props['aria-haspopup'],'menu');assert.equal(card().props.tabIndex,0);
    let prevented=0,stopped=0;const anchor={getBoundingClientRect:()=>({left:10,top:20,width:200,height:100}),ownerDocument:{defaultView:{}}};
    card().props.onContextMenu({currentTarget:anchor,clientX:75,clientY:85,preventDefault(){prevented++;},stopPropagation(){stopped++;}});ui.render();
    assert.equal(prevented,1);assert.equal(stopped,1);assert.equal(ui.find(n=>n.props.role==='menu').props['aria-label'],menuName);
    const links=ui.all(n=>n.props.role==='menuitem');assert.equal(links.length,2);
    assert.match(links[0].props.href,/^https:\/\/wikiwiki\.jp\/kancolle\/.*#id-B131$/);
    assert.equal(new URL(links[1].props.href).hash,'#B131');
    links[1].props.onClick({preventDefault(){prevented++;}});await Promise.resolve();ui.render();
    assert.equal(opened.at(-1),links[1].props.href);assert.equal(ui.find(n=>n.props.role==='menu'),undefined);
    assert.deepEqual(navigated,[],'opening a wiki does not navigate or preselect a task');
    card().props.onKeyDown({key:'F10',shiftKey:true,target:{closest:()=>null},currentTarget:anchor,preventDefault(){prevented++;},stopPropagation(){stopped++;}});ui.render();
    assert(ui.find(n=>n.props.role==='menu'),'keyboard context menu is also available');
  }}finally{i18n.setLocale('zh-CN');}
});

test('overview task goals navigate separately without changing game state',()=>{
  const Component=create(React),calls=[],state={questState:{known:true,tasks:[task('B131'),task('Dw2')]}};
  const before=JSON.stringify(state),ui=harness({state,onNavigate:destination=>calls.push(destination)}),tree=ui.render();
  const buttons=walk(tree,node=>node.type==='button'&&node.props.className==='paa-overview-quest-target');
  buttons.find(node=>strings(node).includes('7-2')).props.onClick();
  ui.find(node=>node.type==='button'&&strings(node).startsWith('远征')).props.onClick();ui.render();
  ui.all(node=>node.type==='button'&&node.props.className==='paa-overview-quest-target').find(node=>strings(node).includes('38号远征')).props.onClick();
  assert.deepEqual(calls.map(({kind,area,phase,missionId,code})=>({kind,area,phase,missionId,code})),[
    {kind:'normal',area:'7-2',phase:'gauge2',missionId:undefined,code:'B131'},
    {kind:'expedition',area:undefined,phase:undefined,missionId:38,code:'Dw2'}]);
  assert.equal(JSON.stringify(state),before);
  const disabled=Component({state,disabled:true,onNavigate:()=>{throw Error('disabled');}});
  assert(walk(disabled,node=>node.type==='button').every(node=>node.props.disabled));
});

test('overview single and multiple destinations keep progress outside native navigation buttons',()=>{
  for(const [code,expectedAreas] of [['B131',['1-4']],['Bd7',['2-1','2-2','2-3','2-4','2-5']]]){
    const calls=[],state={questState:{known:true,tasks:[task(code)]}},before=JSON.stringify(state);
    const ui=harness({state,onNavigate:value=>calls.push(value)},{getController:()=>({getQuestGoalProgress:()=>1})});
    const card=ui.find(n=>n.type==='article'),goal=walk(card,n=>n.props.className==='paa-overview-goal')[0];
    const content=goal.children[0],progress=goal.children[1],buttons=walk(content,n=>n.props.className==='paa-overview-quest-target');
    assert.equal(card.props.role,undefined);assert.equal(card.props['aria-checked'],undefined);assert.equal(card.props.onClick,undefined);
    assert.equal(walk(card,n=>n.type==='input').length,0);
    assert.equal(buttons.length,expectedAreas.length);assert(buttons.every(button=>button.type==='button'&&button.props.type==='button'));
    assert.equal(progress.props.className,'paa-overview-goal-status');assert(!walk(content,n=>n===progress).length);
    assert.equal(progress.children[0],code==='B131'?'1 / 1':'1 / 5');
    assert.equal(progress.props['aria-label'],code==='B131'?'已观察目标进度 1/1':'已观察目标进度至少 1/5');
    for(const [index,button] of buttons.entries()){
      assert.match(button.props['aria-label'],new RegExp(expectedAreas[index]));
      assert(button.props['aria-label'].includes(`预选${task(code).api_title}`));
      if(code==='B131')assert(button.props['aria-label'].includes(progress.props['aria-label']));
      button.props.onClick();
    }
    assert.deepEqual(calls.map(value=>value.area),expectedAreas);assert(calls.every(value=>value.code===code));
    assert.equal(JSON.stringify(state),before);
  }
});

test('real multi-map overview destinations have localized action text and matching accessible names',()=>{
  const i18n=require('../../src/shared/i18n'),state={questState:{known:true,tasks:[task('Bd7')]}};
  assert.equal(catalog.find(row=>row.code==='Bd7').goals[0].rankMin,'B');
  try{for(const [locale,expected] of [['zh-CN','2-2 B胜以上'],['zh-TW','2-2 B勝以上'],['ja-JP','2-2 B勝以上']]){
    i18n.setLocale(locale);const calls=[],ui=harness({state,onNavigate:value=>calls.push(value)});
    const links=ui.all(n=>n.props.className==='paa-overview-quest-target');assert.equal(links.length,5);
    const button=links[1],text=node=>typeof node==='object'?node.children.map(text).join(''):String(node??'');
    assert.equal(text(button),expected);assert.equal(button.type,'button');assert.equal(button.props.type,'button');
    assert(button.props['aria-label'].startsWith(expected+'：'));assert(button.props['aria-label'].includes(task('Bd7').api_title));
    button.props.onClick();assert.equal(calls[0].area,'2-2');assert.equal(calls[0].code,'Bd7');
    const full=harness({state:{questState:{known:true,tasks:[task('B131')]}}});
    const normal=full.find(n=>n.props.className==='paa-overview-quest-target');
    assert(strings(normal).includes('1-4'));assert(!strings(normal).includes(locale==='ja-JP'?'へ移動':'前往'));
  }}finally{i18n.setLocale('zh-CN');}
});

test('overview also expands a single bare-map goal without altering full or static labels',()=>{
  const i18n=require('../../src/shared/i18n'),domainPath=require.resolve('../../src/domain/quests/quest_overview'),viewPath=require.resolve('../../src/ui/fleet/overview_quests');
  const domain=require.cache[domainPath],view=require.cache[viewPath],original=domain.exports;
  const state={questState:{known:true,tasks:[task('Bd7')]}},result=original.listOverviewQuests({state});
  const item=result.tasks[0],source=item.goals[0],destination=source.destinations[1];
  const one={...result,tasks:[{...item,goals:[{...source,kind:undefined,label:'2-2',destinations:[destination]}]}]};
  try{
    domain.exports={...original,listOverviewQuests:()=>one};delete require.cache[viewPath];const renderSingle=require(viewPath);
    for(const [locale,expected] of [['zh-CN','前往 2-2'],['zh-TW','前往 2-2'],['ja-JP','2-2へ移動']]){
      i18n.setLocale(locale);const calls=[],tree=renderSingle(React)({state,onNavigate:value=>calls.push(value)});
      const button=walk(tree,n=>n.props.className==='paa-overview-quest-target')[0];
      const text=node=>typeof node==='object'?node.children.map(text).join(''):String(node??'');
      assert.equal(text(button),expected);assert(button.props['aria-label'].startsWith(expected+'：'));
      button.props.onClick();assert.equal(calls[0].area,'2-2');
      if(locale==='zh-CN'){
        one.tasks[0].goals[0].kind='bossWin';one.tasks[0].goals[0].rankMin='win';
        const win=walk(renderSingle(React)({state,onNavigate:value=>calls.push(value)}),n=>n.props.className==='paa-overview-quest-target')[0];
        assert.equal(text(win),'2-2 胜利');assert.equal(win.type,'button');assert.equal(win.props.type,'button');
        assert(win.props['aria-label'].startsWith('2-2 胜利：'));win.props.onClick();assert.equal(calls.at(-1).area,'2-2');assert.equal(calls.at(-1).code,'Bd7');
        one.tasks[0].goals[0].kind=undefined;one.tasks[0].goals[0].rankMin=undefined;
      }
      one.tasks[0].goals[0].label='2-2 Boss S胜';
      const full=walk(renderSingle(React)({state}),n=>n.props.className==='paa-overview-quest-target')[0];
      assert(text(full).startsWith('2-2'));assert(!text(full).includes(expected));
      one.tasks[0].goals[0].label='2-2';
    }
  }finally{domain.exports=original;require.cache[viewPath]=view;i18n.setLocale('zh-CN');}
});

test('transport task navigation retains its verified encounter and localized node label',()=>{
  const i18n=require('../../src/shared/i18n');
  const state={questState:{known:true,tasks:[task('Bd5')]},info:{maps:{11:{api_id:11},21:{api_id:21}}},
    const:{$maps:{21:{api_id:21},22:{api_id:22},42:{api_id:42}}}};
  const before=JSON.stringify(state);
  try{for(const [locale,label] of [['zh-CN','2-1 A点'],['ja-JP','2-1 Aマス'],['zh-TW','2-1 A點']]){
    i18n.setLocale(locale);const calls=[],ui=harness({state,onNavigate:value=>calls.push(value)});
    const button=ui.find(node=>node.props.className==='paa-overview-quest-target');
    assert(strings(button).includes(label));button.props.onClick();
    assert.equal(calls[0].area,'2-1');assert.equal(calls[0].target,'A');assert.equal(calls[0].code,'Bd5');
    assert.equal(JSON.stringify(state),before);
  }}finally{i18n.setLocale('zh-CN');}
});

test('transport task offers the short 2-2 B encounter in every locale',()=>{
  const i18n=require('../../src/shared/i18n'),state={questState:{known:true,tasks:[task('Bd5')]}};
  try{for(const [locale,label] of [['zh-CN','2-2 B点'],['ja-JP','2-2 Bマス'],['zh-TW','2-2 B點']]){
    i18n.setLocale(locale);const calls=[],ui=harness({state,onNavigate:value=>calls.push(value)});
    const button=ui.find(node=>node.props.className==='paa-overview-quest-target');
    assert(strings(button).includes(label));button.props.onClick();
    assert.equal(calls[0].area,'2-2');assert.equal(calls[0].target,'B');
  }}finally{i18n.setLocale('zh-CN');}
});
test('simultaneous active carrier and transport tasks navigate to 2-1 A without changing game state',()=>{
  const calls=[],state={questState:{known:true,tasks:[task('Bd4'),task('Bd5')]}},before=JSON.stringify(state);
  const ui=harness({state,onNavigate:value=>calls.push(value)});
  const buttons=ui.all(node=>node.props.className==='paa-overview-quest-target');
  assert.equal(buttons.length,2);
  for(const button of buttons){assert(strings(button).includes('2-1 A点'));button.props.onClick();}
  assert.deepEqual(calls.map(({area,target,code})=>({area,target,code})),[
    {area:'2-1',target:'A',code:'Bd4'},{area:'2-1',target:'A',code:'Bd5'}]);
  assert.equal(JSON.stringify(state),before);
});

test('practice tab displays accepted tasks and navigates to the matching practice quest',()=>{
  const state={questState:{known:true,tasks:[{api_no:371,api_category:3,api_state:2,api_title:'春です！「春雨」、演習しますっ！'}]}};
  const calls=[],ui=harness({state,onNavigate:destination=>calls.push(destination)});
  ui.find(node=>node.type==='button'&&strings(node).startsWith('演习')).props.onClick();ui.render();
  assert.match(strings(ui.find(node=>node.type==='article')),/春雨/);
  ui.find(node=>node.props.className==='paa-overview-quest-target').props.onClick();
  assert.deepEqual(calls,[{kind:'practice',label:'演习',code:'P371'}]);
});

test('factory tab displays structured factory instructions and rewards in all locales',()=>{
  const i18n=require('../../src/shared/i18n'),q=require('../../data/quests/factory.json').quests[0];
  const state={questState:{known:true,tasks:[{api_no:q.ids[0],api_category:6,api_state:2,api_title:q.title,api_get_material:[0,0,0,0]}]}};
  state.info={fleets:[{api_ship:[1]}],ships:{1:{api_slot:[11,12,13]}},
    equips:{11:{api_slotitem_id:58,api_locked:0},12:{api_slotitem_id:58,api_locked:1},13:{api_slotitem_id:15,api_level:10,api_locked:0}},
    resources:[0,0,0,0,0,0,80],useitems:{94:{api_count:3},104:{api_count:1}}};
  try{for(const [locale,label,word] of [['zh-CN','工厂','旗舰第1、2槽'],['ja-JP','工廠','旗艦の第1、2スロット'],['zh-TW','工廠','旗艦第1、2格']]){
    i18n.setLocale(locale);const ui=harness({state});ui.find(n=>n.type==='button'&&strings(n).startsWith(label)).props.onClick();ui.render();
    const card=ui.find(n=>n.type==='article');assert(card);assert.match(strings(card),new RegExp(word));
    assert.match(strings(card),/61cm五連装/);assert.match(strings(card),/★10/);assert.deepEqual(ui.all(n=>n.props.className==='paa-overview-goal-status').map(n=>n.children[0]),
      ['1 / 2','1 / 1','0 / 10','80 / 60','3 / 2','1 / 2']);
  }}finally{i18n.setLocale('zh-CN');}
});

test('F143 name-only materials and resource rewards use live inventories without needing master data',()=>{
  const row=require('../../data/quests/other-manual.json').entries.find(q=>q.code==='F143');
  const state={questState:{known:true,tasks:[{api_no:row.id,api_category:11,api_state:2,api_title:row.title}]},
    info:{resources:[0,0,80,90],useitems:{94:{api_count:7}}},const:{$equips:{},$useitems:{}}};
  const ui=harness({state});ui.find(n=>n.type==='button'&&strings(n).startsWith('工厂')).props.onClick();ui.render();
  const owned=require('../../src/ui/models/reward_inventory').rewardOwnedCount;
  const id=n=>JSON.parse(n.props['data-tooltip-content']).rewardItemId;
  const material=ui.find(n=>n.props['data-tooltip']==='新型兵装资材');
  assert.equal(id(material),94);assert(material.props['data-tooltip']);
  const icon=material.children.find(c=>c?.props?.itemId===94);
  assert.match(icon.type(icon.props).children[1].props.src,/items\/94\.png$/);
  assert.equal(owned(state,id(material)),7);
  state.info.useitems={};assert.equal(owned(state,id(material)),0);
  delete state.info.useitems;assert.equal(owned(state,id(material)),null);
  const resources=ui.all(n=>n.props.className==='paa-overview-reward');
  assert.deepEqual(resources.map(n=>owned(state,id(n))),[80,90]);
});

test('F142 from the newer factory category appears with its discard goals and choices',()=>{
  const row=require('../../data/quests/other.json').entries.find(q=>q.id===1164);
  const state={questState:{known:true,tasks:[{api_no:row.id,api_category:11,api_state:2,api_title:row.title,
    api_get_material:[0,200,1200,200]}]},const:{$equips:{},$useitems:{}}};
  const ui=harness({state});ui.find(n=>n.type==='button'&&strings(n).startsWith('工厂')).props.onClick();ui.render();
  const card=ui.find(n=>n.type==='article');assert(card);assert.match(strings(card),/三式爆雷投射/);
  const goals=walk(card,n=>n.props.className==='paa-overview-goal-status');
  assert.deepEqual(goals.map(g=>g.children[0]),['0 / 8','0 / 4','0 / 8','— / 1','— / 4']);
  const groups=walk(card,n=>n.props.className==='paa-overview-reward-choice');assert.equal(groups.length,2);
  assert.deepEqual(groups.map(group=>walk(group,n=>n.props.className==='paa-overview-reward-item').length),[3,3]);
  assert.match(strings(groups[0]),/装备栏位\s+\+8/);
});

test('reviewed factory requirements split actions and live inventory without inventing discard progress',()=>{
  const entries=require('../../data/quests/other.json').entries,row=entries.find(q=>q.id===1103);
  const state={questState:{known:true,tasks:[{api_no:row.id,api_category:6,api_state:2,api_title:row.title}]},
    info:{resources:[0,0,0,0,0,0,42,0],useitems:{}},const:{$equips:{},$useitems:{}}};
  const ui=harness({state});ui.find(n=>n.type==='button'&&strings(n).startsWith('工厂')).props.onClick();ui.render();
  let card=ui.find(n=>n.type==='article');assert.doesNotMatch(strings(card),/条件/);
  assert.match(strings(card),/废弃 61cm三連装\(酸素\)魚雷/);
  assert.match(strings(card),/九三式水中聴音機 未上锁 ×2/);
  assert.match(strings(card),/13号対空電探改 未上锁 ×2/);
  assert.deepEqual(walk(card,n=>n.props.className==='paa-overview-goal-status').map(n=>n.children[0]),['0 / 3','42 / 60','— / 2','— / 2']);
  state.info.resources[6]=61;ui.render();card=ui.find(n=>n.type==='article');
  const inventory=walk(card,n=>n.props['data-progress-source']==='inventory')[0];
  assert.equal(inventory.children[0],'61 / 60');assert.equal(inventory.props['data-complete'],true);
  delete state.info.resources;ui.render();card=ui.find(n=>n.type==='article');
  assert(walk(card,n=>n.props['data-progress-source']==='unknown').some(n=>n.children[0]==='— / 60'));
  const reference=require('../../src/domain/quests/other_catalog').findOtherReference({api_no:row.id,api_category:6,api_title:row.title});
  assert.deepEqual(reference.requirements.objectives[0].constraints.children[0].predicate.selector.masterIds,[125]);
});

test('simple observed actions omit duplicated conditions and unknown requirements retain their description',()=>{
  const entries=require('../../data/quests/other.json').entries,fd6=entries.find(q=>q.id===619),unknown=entries.find(q=>q.id===654);
  const state={questState:{known:true,tasks:[fd6,unknown].map(q=>({api_no:q.id,api_category:6,api_state:2,api_title:q.title}))}};
  const ui=harness({state});ui.find(n=>n.type==='button'&&strings(n).startsWith('工厂')).props.onClick();ui.render();
  const cards=ui.all(n=>n.type==='article'),simple=cards.find(n=>n.props['data-quest-id']===619),other=cards.find(n=>n.props['data-quest-id']===654);
  assert.doesNotMatch(strings(simple),/条件/);assert.match(strings(simple),/改修装备/);
  assert.match(strings(other),/Swordfish ★10/);assert.match(strings(other),/熟練搭乗員/);
});

test('factory equipment readiness excludes locked, equipped and airbase items and checks the actual flagship slot',()=>{
  const {factoryEquipmentProgress:progress}=require('../../src/ui/models/quest_inventory_progress');
  const cost={kind:'equipment',selector:{masterIds:[65]},quantity:2,state:{locked:false}};
  const state={info:{equips:{1:{api_slotitem_id:65,api_locked:0},2:{api_slotitem_id:65,api_locked:1},
    3:{api_slotitem_id:65,api_locked:0},4:{api_slotitem_id:65,api_locked:0}},
    ships:{5:{api_slot:[3]}},fleets:[{api_ship:[5]}],airbase:[{api_plane_info:[{api_slotid:4}]}]}};
  assert.equal(progress(cost,state).count,1);state.info.ships[5].api_slot=[-1];assert.equal(progress(cost,state).count,2);
  delete state.info.airbase;assert.equal(progress(cost,state),null);
  cost.quantity=1;cost.placement={role:'secretary',slotIndex:0};state.info.ships[5].api_slot=[3];
  assert.equal(progress(cost,state).complete,true);state.info.equips[3].api_locked=1;assert.equal(progress(cost,state).complete,false);
  delete state.info.equips[3].api_locked;assert.equal(progress(cost,state),null);
});

test('Fy2 displays a separate flagship slot requirement without repeating the long instruction',()=>{
  const q=require('../../data/quests/other.json').entries.find(row=>row.id===654);
  const state={questState:{known:true,tasks:[{api_no:q.id,api_category:6,api_state:2,api_title:q.title}]},
    info:{fleets:[{api_ship:[1]}],ships:{1:{api_ship_id:515,api_slot:[8]}},equips:{8:{api_slotitem_id:242,api_level:10,api_locked:0}},airbase:[]},
    const:{$ships:{515:{api_id:515,api_name:'Ark Royal'}},$equips:{242:{api_name:'Swordfish'}},$useitems:{}}};
  const ui=harness({state});ui.find(n=>n.type==='button'&&strings(n).startsWith('工厂')).props.onClick();ui.render();
  const card=ui.find(n=>n.type==='article'),lines=walk(card,n=>n.props.className==='paa-overview-goal');
  const equipment=lines.find(line=>strings(line).includes('旗舰第 1 槽装备 Swordfish'));
  assert(equipment);assert.match(strings(equipment),/★10/);assert.match(strings(equipment),/1 \/ 1/);
  assert.doesNotMatch(strings(card),/精锐双翼机飞行队的编队/);
  state.info.equips[8].api_level=9;ui.render();assert.match(strings(ui.find(n=>n.type==='article')),/Swordfish ★10 未上锁（达成时消耗）\s+0 \/ 1/);
});

test('a reused factory ID never revives old event conditions or rewards',()=>{
  const state={questState:{known:true,tasks:[{api_no:1136,api_category:11,api_state:2,api_title:'新任务',api_detail:'当前游戏说明'}]}};
  const ui=harness({state});ui.find(n=>n.type==='button'&&strings(n).startsWith('工厂')).props.onClick();ui.render();
  const card=ui.find(n=>n.type==='article');
  assert.match(strings(card),/当前游戏说明/);assert.doesNotMatch(strings(card),/鳳翔|其余普通槽位留空/);
  assert.equal(walk(card,n=>n.props.className==='paa-overview-goal-status').length,0);
});

test('equipment checks respect single-slot placement, proficiency and empty ordinary slots',()=>{
  const {factoryEquipmentProgress}=require('../../src/ui/models/quest_inventory_progress');
  const state={info:{fleets:[{api_ship:[1]}],ships:{1:{api_slot:[10,11]}},equips:{10:{api_slotitem_id:100,api_alv:7},11:{api_slotitem_id:101}}}};
  const cost={quantity:1,selector:{masterIds:[100]},state:{proficiency:{exact:7}},placement:{role:'secretary',slotIndex:0,only:true}};
  assert.equal(factoryEquipmentProgress(cost,state).count,0);
  state.info.ships[1].api_slot[1]=-1;assert.equal(factoryEquipmentProgress(cost,state).count,1);
  state.info.equips[10].api_alv=6;assert.equal(factoryEquipmentProgress(cost,state).count,0);
});

test('reviewed factory fleet conditions use the first fleet and retain preparation and observed goals',()=>{
  const row=require('../../data/quests/other.json').entries.find(q=>q.id===1164);
  const state={questState:{known:true,tasks:[{api_no:row.id,api_category:11,api_state:2,api_title:row.title}]},
    info:{fleets:[{api_ship:[1,2,3,-1,-1,-1]},{api_ship:[4,5,6,-1,-1,-1]}],ships:{
      1:{api_ship_id:674},2:{api_ship_id:485},3:{api_ship_id:119},4:{api_ship_id:674},5:{api_ship_id:485},6:{api_ship_id:25}}},
    const:{$ships:{674:{api_id:674,api_name:'玉波'},485:{api_id:485,api_name:'藤波'},
      25:{api_id:25,api_name:'北上',api_aftershipid:119},119:{api_id:119,api_name:'北上改二'}},$equips:{},$useitems:{}}};
  const ui=harness({state});ui.find(n=>n.type==='button'&&strings(n).startsWith('工厂')).props.onClick();ui.render();
  let card=ui.find(n=>n.type==='article'),checks=walk(card,n=>n.type==='li'&&n.props['data-status']);
  assert(checks.length>=4);assert(checks.every(c=>c.props['data-status']==='met'));
  assert.match(strings(card),/编成/);assert.doesNotMatch(strings(card),/条件/);
  assert.match(strings(card),/新型兵装資材 ×1/);assert.match(strings(card),/15.2cm連装砲 未上锁 ×4/);
  assert.deepEqual(walk(card,n=>n.props.className==='paa-overview-goal-status').map(n=>n.children[0]),['0 / 8','0 / 4','0 / 8','— / 1','— / 4']);
  state.info.fleets[0].api_ship=[2,1,-1,-1,-1,-1];ui.render();card=ui.find(n=>n.type==='article');
  checks=walk(card,n=>n.type==='li'&&n.props['data-status']);assert(checks.some(c=>c.props['data-status']==='unmet'));
  assert(walk(card,n=>n.props.className==='paa-quest-check-value'&&strings(n)==='0 / 1').length);
  delete state.info.fleets;ui.render();card=ui.find(n=>n.type==='article');
  assert(walk(card,n=>n.type==='li'&&n.props['data-status']==='unknown').length>=4);
});

test('reviewed fleet checks handle alternate flagship forms and remodeled escort families',()=>{
  const {otherFleet}=require('../../src/domain/quests/other_fleet'),entries=require('../../data/quests/other.json').entries;
  const reference=id=>entries.find(row=>row.id===id);
  const masters={196:{api_id:196,api_name:'飛龍改二'},1031:{api_id:1031,api_name:'飛龍改三'},
    674:{api_id:674,api_name:'玉波',api_aftershipid:7001},675:{api_id:675,api_name:'涼波',api_aftershipid:7002},
    485:{api_id:485,api_name:'藤波',api_aftershipid:7003},528:{api_id:528,api_name:'早波'},
    484:{api_id:484,api_name:'浜波'},453:{api_id:453,api_name:'風雲'},
    7001:{api_id:7001,api_name:'玉波改二'},7002:{api_id:7002,api_name:'涼波改二'},7003:{api_id:7003,api_name:'藤波改二'}};
  const state={const:{$ships:masters},info:{fleets:[{api_ship:[1,2,3,4,-1,-1]}],ships:{
    1:{api_ship_id:196},2:{api_ship_id:7001},3:{api_ship_id:7002},4:{api_ship_id:7003}}}};
  assert(otherFleet(reference(1160),state).checks.every(check=>check.status==='met'));
  state.info.ships[4].api_ship_id=485;
  assert(otherFleet(reference(1160),state).checks.some(check=>check.status==='unmet'));
  state.info.ships[1].api_ship_id=1031;
  assert(otherFleet(reference(1161),state).checks.every(check=>check.status==='met'));
  assert.equal(otherFleet(reference(654),state),null,'unreviewed equipment conditions retain their original description');
});

test('other quest fleet rules use the specified fleet and preserve factory equipment and resources',()=>{
  const a=require('../../data/quests/other.json').entries.find(q=>q.id===180);
  const f=require('../../data/quests/other.json').entries.find(q=>q.id===1138);
  const state={questState:{known:true,tasks:[
    {api_no:a.id,api_category:1,api_state:2,api_title:a.title},
    {api_no:f.id,api_category:11,api_state:2,api_title:f.title}]},
    const:{$ships:{541:{api_id:541,api_name:'長門改二',api_ctype:2},276:{api_id:276,api_name:'陸奥改',api_aftershipid:573},
      573:{api_id:573,api_name:'陸奥改二'},100:{api_id:100,api_name:'秋月',api_ctype:54}},$equips:{},$useitems:{}},
    info:{fleets:[{api_ship:[1,2,-1,-1,-1,-1]},{api_ship:[3,-1,-1,-1,-1,-1]}],ships:{
      1:{api_ship_id:541},2:{api_ship_id:573},3:{api_ship_id:100}}}};
  const ui=harness({state});ui.find(n=>n.type==='button'&&strings(n).startsWith('其他')).props.onClick();ui.render();
  let card=ui.find(n=>n.type==='article');assert.match(strings(card),/编成/);assert.doesNotMatch(strings(card),/条件/);
  assert(walk(card,n=>n.type==='li'&&n.props['data-status']==='met').length>=3);
  ui.find(n=>n.type==='button'&&strings(n).startsWith('工厂')).props.onClick();ui.render();card=ui.find(n=>n.type==='article');
  assert.match(strings(card),/秋月型/);assert.match(strings(card),/1300/);assert.match(strings(card),/91式高射装置/);
  assert(walk(card,n=>n.type==='li'&&n.props['data-status']==='unmet').length,'second fleet flagship must not satisfy first-fleet requirement');
});

test('F143 displays first-fleet flagship and retains uncertain resource wording',()=>{
  const q=require('../../data/quests/other-manual.json').entries[0];
  const state={questState:{known:true,tasks:[{api_no:q.id,api_category:11,api_state:2,api_title:q.title}]},
    info:{fleets:[{api_ship:[1,-1,-1,-1,-1,-1]}],ships:{1:{api_ship_id:119}}},
    const:{$ships:{119:{api_id:119,api_name:'北上改二'}},$equips:{},$useitems:{}}};
  const ui=harness({state});ui.find(n=>n.type==='button'&&strings(n).startsWith('工厂')).props.onClick();ui.render();
  const card=ui.find(n=>n.type==='article');assert.match(strings(card),/北上改二/);assert.match(strings(card),/开发资材 ×36/);
  assert(walk(card,n=>n.type==='li'&&n.props['data-status']==='met').length>=2);
  assert.deepEqual(walk(card,n=>n.props.className==='paa-overview-goal-status').map(n=>n.children[0]),['0 / 12','0 / 8','0 / 4','— / 36','— / 750','— / 8']);
});

test('second-fleet composition uses the second fleet and the verified two destroyers',()=>{
  const q=require('../../data/quests/other.json').entries.find(row=>row.id===117);
  const state={questState:{known:true,tasks:[{api_no:q.id,api_category:1,api_state:2,api_title:q.title}]},
    info:{fleets:[{api_ship:[4,-1,-1,-1,-1,-1]},{api_ship:[1,2,3,-1,-1,-1]}],ships:{
      1:{api_ship_id:1},2:{api_ship_id:2},3:{api_ship_id:3},4:{api_ship_id:4}}},
    const:{$ships:{1:{api_id:1,api_name:'空母',api_stype:11},2:{api_id:2,api_name:'驱逐一',api_stype:2},
      3:{api_id:3,api_name:'驱逐二',api_stype:2},4:{api_id:4,api_name:'其他舰',api_stype:3}},$equips:{},$useitems:{}}};
  const ui=harness({state});ui.find(n=>n.type==='button'&&strings(n).startsWith('其他')).props.onClick();ui.render();
  const card=ui.find(n=>n.type==='article');assert.match(strings(card),/第2舰队/);
  assert(walk(card,n=>n.type==='li'&&n.props['data-status']==='met').length>=3);
  assert.match(strings(card),/驱逐 ≥2艘/);
});

test('other tab includes all active non-sortie categories and shows unknown game descriptions',()=>{
  const state={questState:{known:true,tasks:[
    {api_no:999991,api_category:1,api_state:2,api_title:'编成任务',api_detail:'旗艦を指定<br>四隻を編成',api_get_material:[20,0,0,0]},
    {api_no:999992,api_category:5,api_state:2,api_title:'补给任务'},
    {api_no:999993,api_category:6,api_state:3,api_title:'工厂任务',api_detail:'装備を廃棄'},
    {api_no:999994,api_category:7,api_state:2,api_title:'改装任务'},
    {api_no:999995,api_category:42,api_state:2,api_title:'其他类型'},
    {api_no:999996,api_category:5,api_state:1,api_title:'未接任务'}
  ]}};
  const ui=harness({state}),tab=()=>ui.find(n=>n.type==='button'&&strings(n).startsWith('其他'));
  assert.equal(strings(tab()).trim(),'其他 4');
  tab().props.onClick();ui.render();
  assert.equal(ui.all(n=>n.type==='article').length,4);
  const first=ui.all(n=>n.type==='article').find(n=>strings(n).includes('编成任务'));
  assert.match(strings(first),/旗艦を指定\n四隻を編成/);assert(walk(first,n=>n.props['aria-label']==='燃料 20').length);
  assert.equal(walk(first,n=>n.props.className==='paa-quest-requirements').length,0);
  assert.doesNotMatch(strings(first),/目标待确认|编成要求待确认/);
  assert.equal(ui.all(n=>n.type==='article').some(n=>strings(n).includes('工厂任务')),false);
  const factory=ui.find(n=>n.type==='button'&&strings(n).startsWith('工厂'));assert.equal(strings(factory).trim(),'工厂 1');
  factory.props.onClick();ui.render();assert.equal(ui.all(n=>n.type==='article').length,1);
  assert.match(strings(ui.find(n=>n.type==='article')),/工厂任务.*已达成/);
});

test('composition tasks show their instruction under fleet in every locale',()=>{
  const i18n=require('../../src/shared/i18n'),state={questState:{known:true,tasks:[
    {api_no:101,api_category:1,api_state:2,api_title:'はじめての「編成」！',api_detail:'２隻以上の艦で艦隊を編成せよ！'}
  ]}};
  try{for(const [locale,tab,expected,label] of [['zh-CN','其他','舰娘 ≥2艘','编成'],['ja-JP','その他','艦娘 ≥2隻','編成'],['zh-TW','其他','艦娘 ≥2艘','編成']]){
    i18n.setLocale(locale);const ui=harness({state});
    ui.find(n=>n.type==='button'&&strings(n).startsWith(tab)).props.onClick();ui.render();
    const card=ui.find(n=>n.type==='article');assert.match(strings(card),new RegExp(expected));
    assert(walk(card,n=>n.props.className==='paa-quest-row-label'&&strings(n)===label).length);
    assert.doesNotMatch(strings(card),/参考条件|參考條件/);
    assert.equal(walk(card,n=>n.props.className==='paa-quest-requirements').length,1);
    assert(walk(card,n=>n.props.className==='paa-overview-reward-item').length);
  }}finally{i18n.setLocale('zh-CN');}
});

test('composition task A47 includes Miyuki and the four-ship restriction',()=>{
  const q=require('../../data/quests/other.json').entries.find(row=>row.id===149);
  const ui=harness({state:{questState:{known:true,tasks:[{api_no:q.id,api_category:1,api_state:2,api_title:q.title}]}}});
  ui.find(n=>n.type==='button'&&strings(n).startsWith('其他')).props.onClick();ui.render();
  const card=ui.find(n=>n.type==='article');assert.match(strings(card),/深雪/);assert.match(strings(card),/≥4艘/);assert.match(strings(card),/舰数＝4/);
});

test('reviewed composition rules use the selected fleet and enforce corrected sizes and alternatives',()=>{
  const {otherFleet}=require('../../src/domain/quests/other_fleet'),entries=require('../../data/quests/other.json').entries;
  const reference=id=>({...entries.find(row=>row.id===id),category:'A'});
  const masters={9:{api_id:9,api_name:'吹雪'},10:{api_id:10,api_name:'白雪'},11:{api_id:11,api_name:'深雪'},
    32:{api_id:32,api_name:'初雪'},33:{api_id:33,api_name:'叢雲'},543:{api_id:543,api_name:'長波改二'},
    345:{api_id:345,api_name:'高波改'},359:{api_id:359,api_name:'沖波改'},344:{api_id:344,api_name:'朝霜改'},
    240:{api_id:240,api_name:'若葉改'},326:{api_id:326,api_name:'初春改二'},419:{api_id:419,api_name:'初霜改二'},
    8000:{api_id:8000,api_name:'自由艦'}};
  const ships={};for(const [id,master] of [[1,9],[2,10],[3,11],[4,32],[5,33],[6,543],[7,345],[8,240],[9,326],[10,419],[11,8000]])ships[id]={api_ship_id:master,api_lv:80,api_slot:[]};
  const state={const:{$ships:masters},info:{ships,fleets:[{api_ship:[1,2,3,4,-1,-1]},{api_ship:[6,7,-1,-1,-1,-1]}]}};
  const status=(id,deck)=>otherFleet(reference(id),state,null,deck).checks.map(check=>check.status);
  assert(status(149,1).every(x=>x==='met'),'A47 permits Miyuki in four ships');
  state.info.fleets[0].api_ship=[1,2,3,4,5,-1];assert(status(149,1).includes('unmet'),'A47 forbids a fifth ship');
  assert(status(188,2).every(x=>x==='met'),'A83 uses the currently selected second fleet');
  state.info.fleets[1].api_ship=[6,7,11,-1,-1,-1];assert(status(188,2).includes('unmet'),'A83 requires exactly two ships');
  state.info.fleets[1].api_ship=[8,9,10,11,-1,-1];assert(status(190,2).every(x=>x==='met'),'A85 allows an arbitrary fourth ship');
  state.info.fleets[1].api_ship=[8,9,10,11,1,-1];assert(status(190,2).includes('unmet'),'A85 allows at most four ships');
});

test('all catalog composition tasks have structured rules and missing fleet data remains unknown',()=>{
  const {otherFleet}=require('../../src/domain/quests/other_fleet');
  const entries=require('../../data/quests/other.json').entries.filter(row=>row.category===1);
  assert.equal(entries.length,94);
  for(const row of entries){const result=otherFleet({...row,category:'A'},{});
    assert(result&&!result.descriptionOnly,`${row.code} must have structured fleet rules`);
    assert(result.checks.every(check=>check.status==='unknown'),`${row.code} must not guess without fleet data`);}
});

test('switching the viewed fleet recomputes composition tasks without changing fixed fleet requirements',()=>{
  const rows=require('../../data/quests/other.json').entries,free=rows.find(row=>row.id===120),fixed=rows.find(row=>row.id===117);
  const ships={},masters={};for(const id of [34,35,36,37,11,21,22]){
    ships[id]={api_ship_id:id,api_slot:[]};masters[id]={api_id:id,api_name:`舰${id}`,api_stype:id===11?11:2};}
  const state={questState:{known:true,tasks:[free,fixed].map(q=>({api_no:q.id,api_title:q.title,api_category:1,api_state:2}))},
    info:{ships,fleets:[{api_ship:[34,35,36,37,-1,-1]},{api_ship:[11,21,22,-1,-1,-1]}]},const:{$ships:masters,$equips:{},$useitems:{}}};
  const props={state,sourceFleet:1},ui=harness(props);ui.find(n=>n.type==='button'&&strings(n).startsWith('其他')).props.onClick();ui.render();
  let card=ui.all(n=>n.type==='article').find(n=>n.props['data-quest-id']===120);
  assert.match(strings(card),/当前查看：第1舰队/);assert(walk(card,n=>n.props['data-status']==='met').length>=5);
  props.sourceFleet=2;ui.render();card=ui.all(n=>n.type==='article').find(n=>n.props['data-quest-id']===120);
  assert.match(strings(card),/当前查看：第2舰队/);assert(walk(card,n=>n.props['data-status']==='unmet').length);
  const fixedCard=ui.all(n=>n.type==='article').find(n=>n.props['data-quest-id']===117);
  assert.match(strings(fixedCard),/第2舰队/);assert(walk(fixedCard,n=>n.props['data-status']==='met').length>=3);
});

test('A13 does not count aviation battleships as the required battleship',()=>{
  const q=require('../../data/quests/other.json').entries.find(row=>row.id===113),{otherFleet}=require('../../src/domain/quests/other_fleet');
  const state={const:{$ships:{1:{api_id:1,api_name:'航战',api_stype:10},2:{api_id:2,api_name:'重巡一',api_stype:5},
    3:{api_id:3,api_name:'重巡二',api_stype:5},4:{api_id:4,api_name:'战舰',api_stype:9}}},
    info:{ships:{1:{api_ship_id:1},2:{api_ship_id:2},3:{api_ship_id:3},4:{api_ship_id:4}},fleets:[{api_ship:[1,2,3,-1,-1,-1]}]}};
  const evaluate=()=>otherFleet({...q,category:'A'},state).checks;
  assert(evaluate().some(check=>check.status==='unmet'));
  state.info.fleets[0].api_ship=[1,2,3,4,-1,-1];assert(evaluate().every(check=>check.status==='met'));
});

test('marriage preparation checks both ends of the first-fleet flagship level range',()=>{
  const q=require('../../data/quests/other.json').entries.find(row=>row.id===134),{otherFleet}=require('../../src/domain/quests/other_fleet');
  const state={const:{$ships:{1:{api_id:1,api_name:'舰娘'}}},info:{ships:{1:{api_ship_id:1,api_lv:90}},fleets:[{api_ship:[1,-1,-1,-1,-1,-1]}]}};
  const result=()=>otherFleet({...q,category:'A'},state).checks;
  assert(result().every(check=>check.status==='met'));
  state.info.ships[1].api_lv=99;assert(result().every(check=>check.status==='met'));
  state.info.ships[1].api_lv=100;assert(result().some(check=>check.status==='unmet'));
  state.info.ships[1].api_lv=89;assert(result().some(check=>check.status==='unmet'));
});

test('A76 accepts the carrier remodels in the required flagship and second positions',()=>{
  const q=require('../../data/quests/other.json').entries.find(row=>row.id===181),{otherFleet}=require('../../src/domain/quests/other_fleet');
  const masters={504:{api_id:504,api_name:'熊野改二'},509:{api_id:509,api_name:'熊野航改二'},503:{api_id:503,api_name:'鈴谷改二'},
    508:{api_id:508,api_name:'鈴谷航改二'},73:{api_id:73,api_name:'最上改'},121:{api_id:121,api_name:'三隈改'}};
  const state={const:{$ships:masters},info:{ships:{1:{api_ship_id:509},2:{api_ship_id:508},3:{api_ship_id:73},4:{api_ship_id:121}},
    fleets:[{api_ship:[1,2,3,4,-1,-1]}]}};
  const evaluate=()=>otherFleet({...q,category:'A'},state).checks;
  assert(evaluate().every(check=>check.status==='met'));
  state.info.fleets[0].api_ship=[2,1,3,4,-1,-1];assert(evaluate().some(check=>check.status==='unmet'));
});

function compositionMatches(forms){
  const entries=require('../../data/quests/other.json').entries,{otherFleet}=require('../../src/domain/quests/other_fleet');
  const masters={},ships={};
  for(const [id,name,after] of forms){
    masters[id]={api_id:id,api_name:name,api_aftershipid:after};ships[id]={api_ship_id:id};
  }
  const state={const:{$ships:masters},info:{ships,fleets:[{}]}};
  return (code,...ids)=>{
    state.info.fleets[0].api_ship=ids;
    const {checks}=otherFleet({...entries.find(q=>q.code===code),category:'A'},state);
    return checks.length>0&&checks.every(c=>c.status==='met');
  };
}

test('A86 accepts either or both 丁改 while A90 still requires both',()=>{
  const passes=compositionMatches([[168,'浦風',317],[317,'浦風改',556],[556,'浦風丁改'],[169,'谷風',313],[313,'谷風改',559],
    [559,'谷風丁改'],[320,'磯風改',557],[557,'磯風乙改'],[312,'浜風改',558],[558,'浜風乙改']]);
  for(const ura of [317,556])for(const tani of [313,559]){
    assert(passes('A86',ura,tani,557,558));
    assert.equal(passes('A90',ura,tani,557,558),ura===556&&tani===559);
  }
  for(const fleet of [[168,559,557,558],[556,169,557,558],[556,559,320,558],[556,559,557,312],[317,556,557,558]])
    assert(!passes('A86',...fleet));
});

test('A83 accepts 改二補 in the correct positions only',()=>{
  const passes=compositionMatches([[543,'長波改二',743],[743,'長波改二補'],[345,'高波改'],[359,'沖波改'],
    [344,'朝霜改',578],[578,'朝霜改二',744],[744,'朝霜改二補']]);
  for(const flagship of [543,743])for(const escort of [345,359,344,578,744])assert(passes('A83',flagship,escort));
  assert(!passes('A83',744,743));
  assert(!passes('A83',743,744,345));
});

test('overview shows active task status without coarse game progress and retains helpful empty states',()=>{
  const Component=create(React),active={...task('B131'),api_progress_flag:1};
  const tree=Component({state:{questState:{known:true,tasks:[active,{...task('Dw2'),api_state:1}]}}});
  const content=strings(tree);
  assert.match(content,/进行中的任务/);assert(!content.includes('点击目标'));assert.doesNotMatch(content,/进度 50% 以上/);
  assert.equal(walk(tree,node=>node.type==='article').length,1);
  assert.match(strings(Component({state:{questState:{known:true,tasks:[]}}})),/暂无进行中的出击任务/);
  assert.match(strings(Component({state:{}})),/任务资料正在后台同步/);
});

test('overview allows navigation for a known task even when other tasks are still syncing',()=>{
  const state={questState:{known:true,complete:false,tasks:[task('B131')]}};
  const view=create(React)({state,onNavigate:()=>{}});assert(walk(view,node=>node.props['data-tooltip']==='任务编号：B131').length);
  const links=walk(view,node=>node.props.className==='paa-overview-quest-target');assert(links.length);assert(links.every(link=>!link.props.disabled));
});

test('overview keeps an achieved task visible until it is claimed',()=>{
  const state={questState:{known:true,tasks:[{...task('B131'),api_state:3}]}};
  const Component=create(React),tree=Component({state});
  assert.equal(walk(tree,node=>node.type==='article').length,1);assert.match(strings(tree),/已达成/);
  state.questState={known:true,tasks:[]};assert.equal(walk(Component({state}),node=>node.type==='article').length,0);
});

test('goal progress is read-only and rewards use the game data',()=>{
  const state={questState:{known:true,tasks:[{...task('Bd7'),api_get_material:[300,0,0,200],api_select_rewards:[[{api_kind:12,api_mst_id:35,api_count:2}]]}]},const:{$equips:{35:{api_name:'测试装备'}}}};
  const service={getQuestGoalProgress:()=>1};
  const Component=create(React,{getController:()=>service});
  const tree=Component({state});
  assert.equal(walk(tree,node=>node.type==='input').length,0);
  assert(walk(tree,node=>node.children?.includes('1 / 5')).length);
  assert(walk(tree,node=>node.props['aria-label']==='燃料 300').length);
  assert(walk(tree,node=>node.props['aria-label']==='铝土 200').length);
  assert(walk(tree,node=>node.type==='span'&&node.children?.join('').includes('测试装备 ×2')).length);
});

test('overview hides game descriptions while retaining all available rewards',()=>{
  const observed={...task('B88'),api_detail:'指定艦隊を編成！<br>敵艦隊に勝利せよ！',api_get_material:[300,0,0,200],
    api_select_rewards:[[{api_kind:12,api_mst_id:35,api_count:2},{api_kind:13,api_mst_id:3,api_count:1}]]};
  const state={questState:{known:true,tasks:[observed]},const:{$equips:{35:{api_name:'测试装备'}}}},ui=harness({state});
  const card=ui.find(node=>node.type==='article'),description=walk(card,n=>n.props.className==='paa-overview-quest-description')[0];
  assert.equal(description,undefined);assert.doesNotMatch(strings(card),/指定艦隊を編成/);
  assert.equal(walk(card,n=>n.props['data-quest-description'])[0].props['data-tooltip'],'指定艦隊を編成！\n敵艦隊に勝利せよ！');
  assert(walk(card,n=>n.props['aria-label']==='燃料 300').length);assert(walk(card,n=>n.props['aria-label']==='铝土 200').length);
  assert.equal(ui.find(n=>n.props.className==='paa-overview-reward-toggle'),undefined);
  const details=ui.find(n=>n.props.className==='paa-overview-reward-details');assert.match(strings(details),/任选其一/);
  assert.match(strings(details),/测试装备/);assert.match(strings(details),/开发资材/);assert.doesNotMatch(strings(details),/任选其一 · 参考/);
  assert.equal(JSON.stringify(observed.api_detail),'"指定艦隊を編成！<br>敵艦隊に勝利せよ！"');
});

test('game descriptions stay hidden across locales and missing rewards remain unknown',()=>{
  const i18n=require('../../src/shared/i18n');
  const state={questState:{known:true,tasks:[{...task('B131'),api_detail:'艦隊を編成！<br>出撃せよ！'}]}};
  try{for(const locale of ['zh-CN','zh-TW','ja-JP']){
    i18n.setLocale(locale);const ui=harness({state}),description=ui.find(n=>n.props.className==='paa-overview-quest-description');
    assert.equal(description,undefined);assert.doesNotMatch(strings(ui.find(n=>n.type==='article')),/艦隊を編成/);
    assert.equal(ui.find(n=>n.type==='h4').props['data-tooltip'],undefined);
    assert.equal(ui.find(n=>n.props['data-quest-description']).props['data-tooltip'],'艦隊を編成！\n出撃せよ！');
    assert(ui.find(n=>n.props.className==='paa-overview-rewards-unknown'),locale);
  }}finally{i18n.setLocale('zh-CN');}
});

test('overview tooltip preserves already-decoded angle brackets as game text',()=>{
  const state={questState:{known:true,tasks:[{...task('B131'),api_detail:'「&lt;甲&gt;」を選択<br>出撃！'}]}};
  const ui=harness({state});assert.equal(ui.find(n=>n.props['data-quest-description']).props['data-tooltip'],'「<甲>」を選択\n出撃！');
});

test('ship rewards remain marked unknown when only other fixed rewards are known',()=>{
  const state={questState:{known:true,tasks:[{...task('B27'),api_bonus_flag:2,api_get_material:[0,0,0,0]}]}};
  const ui=harness({state}),details=ui.find(n=>n.props.className==='paa-overview-reward-details');
  assert.match(strings(details),/固定报酬/);assert.doesNotMatch(strings(details),/固定报酬 · 参考/);assert.match(strings(details),/舰娘报酬详情以游戏为准/);
});

test('practice task keeps its community number in the type tooltip and localizes its objective',()=>{
  const i18n=require('../../src/shared/i18n'),state={questState:{known:true,tasks:[{
    api_no:302,api_category:3,api_state:2,api_title:'大規模演習',api_detail:'今週中に「演習」で他の提督の艦隊に対して20回「勝利」しよう！',api_get_material:[200,200,200,200]}]}};
  const calls=[];try{
    i18n.setLocale('zh-TW');const ui=harness({state,onNavigate:item=>calls.push(item)});
    ui.find(n=>n.type==='button'&&strings(n).startsWith('演習')).props.onClick();ui.render();
    const card=ui.find(n=>n.type==='article');assert.doesNotMatch(strings(card),/Cw1/);assert.match(strings(card),/大規模演習/);
    assert(walk(card,n=>n.props['data-tooltip']==='任務編號：Cw1').length);
    assert.equal(walk(card,n=>n.props.className==='paa-overview-quest-description').length,0);
    assert.match(strings(card),/本週演習勝利/);assert.doesNotMatch(strings(card),/他の提督の艦隊に対して20回/);
    ui.find(n=>n.props.className==='paa-overview-quest-target').props.onClick();assert.equal(calls[0].code,'P302');
  }finally{i18n.setLocale('zh-CN');}
});

test('overview batches progress reads and is memoized when React supports it',()=>{
  let memo=0,batches=0,individual=0;
  const ReactWithMemo={...React,memo:component=>{memo++;return component;}};
  const state={questState:{known:true,tasks:[task('B131'),task('Dw2')]}};
  const service={getQuestGoalProgressForTasks:tasks=>{batches++;assert.deepEqual(tasks.map(task=>task.code),['B131'],'skip hidden categories');return new Map(tasks.flatMap(task=>task.goals.map(goal=>[`${task.id}:${goal.key}`,1])));},
    getQuestGoalProgress:()=>{individual++;return 0;}};
  const Component=create(ReactWithMemo,{getController:()=>service}),tree=Component({state});
  assert.equal(memo,1);assert.equal(batches,1);assert.equal(individual,0);
  assert(walk(tree,node=>node.props.className==='paa-overview-goal-status'&&node.props['data-complete']&&node.children.includes('1 / 1')).length);
});

test('goal progress distinguishes unknown, observed lower bounds and completed counts',()=>{
  let observed;
  const Component=create(React,{getController:()=>({getQuestGoalProgress:()=>observed})});
  const state={questState:{known:true,tasks:[task('Bd7')]}};
  const status=()=>walk(Component({state}),node=>node.props.className==='paa-overview-goal-status')[0];
  assert.equal(status().children[0],'0 / 5');assert.equal(status().props['data-complete'],false);assert.equal(status().props['data-progress'],'none');
  assert.equal(status().props['aria-label'],'目标进度未确认');
  observed=0;assert.equal(status().children[0],'0 / 5');
  observed=2;assert.equal(status().children[0],'2 / 5');assert.equal(status().props['data-complete'],false);assert.equal(status().props['data-progress'],'partial');
  assert.equal(status().props['aria-label'],'已观察目标进度至少 2/5');
  assert.equal(status().props.title,undefined);assert.equal(status().props['data-tooltip'],undefined);
  observed=5;assert.equal(status().children[0],'5 / 5');assert.equal(status().props['data-complete'],true);assert.equal(status().props['data-progress'],'complete');
  observed=9;assert.equal(status().children[0],'5 / 5');assert.equal(observed,9);
});

test('D39 and other tasks show observed progress instead of guessing from a coarse game flag',()=>{
  let observed=0;
  const state={questState:{known:true,tasks:[{...task('D39'),api_progress_flag:1},
    {...task('D7'),api_progress_flag:1},{...task('Dy7'),api_progress_flag:1}]}};
  const ui=harness({state},{getController:()=>({getQuestGoalProgress:()=>observed})});
  ui.find(node=>node.type==='button'&&strings(node).startsWith('远征')).props.onClick();ui.render();
  const article=id=>ui.find(node=>node.type==='article'&&node.props['data-quest-id']===id);
  const status=node=>walk(node,n=>n.props.className==='paa-overview-goal-status');
  const exact=status(article(443))[0];
  assert.equal(exact.children[0],'0 / 2');assert.equal(exact.props['data-progress-source'],'unknown');assert.equal(exact.props['data-progress'],'none');
  assert.equal(exact.props['aria-label'],'目标进度未确认');
  assert(status(article(408)).every(row=>String(row.children[0]).startsWith('0 / ' )),
    'other tasks cannot infer objective counts from a coarse flag');
  assert(status(article(442)).every(row=>String(row.children[0]).startsWith('0 / ' )),
    'a multi-objective marker cannot identify which expedition was completed');
  observed=2;ui.render();assert.equal(status(article(443))[0].children[0],'2 / 2',
    'a newer observed completion is not overwritten by a stale 50% marker');
  state.questState.tasks[0].api_progress_flag=0;observed=0;ui.render();
  assert.equal(status(article(443))[0].children[0],'0 / 2');
});

test('all rewards remain visible while switching task categories',()=>{
  const sortie={...task('Bd7'),api_get_material:[300,0,0,200],api_select_rewards:[[{api_kind:12,api_mst_id:35,api_count:2}]]};
  const state={questState:{known:true,tasks:[sortie,task('Dw2')]},const:{$equips:{35:{api_name:'测试装备'}}}};
  const ui=harness({state});const tab=label=>ui.find(n=>n.type==='button'&&strings(n).startsWith(label));
  assert.equal(tab('出击').props['aria-pressed'],true);assert.equal(ui.all(n=>n.type==='article').length,1);
  assert.equal(ui.find(n=>n.props.className==='paa-overview-reward-toggle'),undefined);
  const details=ui.find(n=>n.props.className==='paa-overview-reward-details');assert.match(strings(details),/任选其一/);assert.match(strings(details),/测试装备/);
  assert.equal(details.props['aria-hidden'],undefined);assert.equal(details.props.inert,undefined);
  const summary=ui.find(n=>n.props.className==='paa-overview-reward-summary');
  assert.equal(summary.children[0].props.className,'paa-overview-reward-details');
  assert.equal(summary.children[1].props.className,'paa-overview-reward-resources');
  const card=ui.find(n=>n.type==='article'),order=card.children.map(child=>child?.props?.className||child?.type);
  assert(order.indexOf('paa-quest-requirements')<order.indexOf('paa-quest-goals'));
  assert(order.indexOf('paa-quest-goals')<order.indexOf('paa-overview-rewards'));
  tab('远征').props.onClick();ui.render();assert.equal(tab('远征').props['aria-pressed'],true);assert.match(strings(ui.find(n=>n.type==='article')),/远征/);
  tab('出击').props.onClick();ui.render();assert.match(strings(ui.find(n=>n.props.className==='paa-overview-reward-details')),/测试装备/);
});

test('task module remains visible without a disclosure control',()=>{
  const state={questState:{known:true,tasks:[task('B131'),task('Dw2')]}};
  const ui=harness({state}),content=ui.find(n=>n.props.id==='paa-overview-tasks-content');
  assert.equal(ui.find(n=>n.props.className==='paa-overview-quests-toggle'),undefined);
  assert.equal(content.props.inert,undefined);
  assert.equal(content.props['aria-hidden'],undefined);
  assert.equal(ui.all(n=>n.type==='article').length,1);
  ui.find(n=>n.type==='button'&&strings(n).startsWith('远征')).props.onClick();ui.render();
  assert.match(strings(ui.find(n=>n.type==='article')),/远征/);
});

test('other task shows individual targets, unknown counts, observed progress and completed status',()=>{
  const entry=require('../../data/quests/other.json').entries.find(row=>row.id===607);
  const live={api_no:entry.id,api_category:entry.category,api_state:2,api_title:entry.title};
  const state={questState:{known:true,tasks:[live]}},count=new Map();
  const ui=harness({state},{getController:()=>({getQuestGoalProgressForTasks:()=>count,getQuestProgressError:()=>null})});
  ui.find(n=>n.type==='button'&&strings(n).startsWith('工厂')).props.onClick();ui.render();
  let card=ui.find(n=>n.type==='article');assert.match(strings(card),/目标/);assert.match(strings(card),/开发装备/);
  let status=walk(card,n=>n.props.className==='paa-overview-goal-status')[0];assert.equal(status.children[0],'0 / 3');
  const task=require('../../src/domain/quests/quest_overview').listOverviewQuests({state}).tasks[0];
  count.set(`${task.id}:${task.goals[0].key}`,2);ui.render();status=ui.find(n=>n.props.className==='paa-overview-goal-status');
  assert.equal(status.children[0],'2 / 3');assert.equal(status.props['data-progress-source'],'observed');
  live.api_state=3;ui.render();status=ui.find(n=>n.props.className==='paa-overview-goal-status');assert.equal(status.children[0],'3 / 3');
  const manual=require('../../data/quests/other-manual.json').entries[0];
  state.questState.tasks=[{api_no:manual.id,api_category:manual.category,api_state:2,api_title:manual.title}];ui.render();
  card=ui.find(n=>n.type==='article');assert.match(strings(card),/北上改二/);assert.match(strings(card),/开发资材/);
  assert.equal(walk(card,n=>n.props.className==='paa-overview-goal-status').length,6);
  assert.deepEqual(walk(card,n=>n.props.className==='paa-overview-goal-status').map(n=>n.children[0]),
    ['0 / 12','0 / 8','0 / 4','— / 36','— / 750','— / 8']);
});

test('all task categories use the same goal row with progress outside the target control',()=>{
  const other=require('../../data/quests/other.json').entries.find(row=>row.id===607);
  const state={questState:{known:true,tasks:[task('B131'),task('Dw2'),task('P348'),
    {api_no:other.id,api_category:other.category,api_state:2,api_title:other.title},
    {api_no:101,api_category:1,api_state:2,api_title:'はじめての「編成」！'}]}};
  const ui=harness({state});
  for(const category of ['出击','远征','演习','工厂','其他']){
    const tab=ui.find(n=>n.type==='button'&&strings(n).startsWith(category));tab.props.onClick();ui.render();
    const card=ui.find(n=>n.type==='article');assert(card,category);
    for(const goal of walk(card,n=>n.props.className==='paa-overview-goal')){
      assert.equal(goal.children[0].props.className,'paa-overview-goal-content');
      const status=walk(goal,n=>n.props.className==='paa-overview-goal-status')[0];
      if(status)assert.equal(goal.children[1],status,`${category}: progress belongs to the shared row`);
    }
    const sections=walk(card,n=>['paa-quest-requirements','paa-quest-goals','paa-overview-rewards'].includes(n.props.className));
    assert(sections.some(n=>n.props.className===(category==='其他'?'paa-quest-requirements':'paa-quest-goals')));
    assert(sections.every(n=>n.children[0]?.props?.className==='paa-quest-row-label'));
  }
});

test('factory and other tabs separately count active and completed tasks without mixing categories',()=>{
  const f=require('../../data/quests/other-manual.json').entries[0];
  const state={questState:{known:true,tasks:[{api_no:f.id,api_title:f.title,api_category:6,api_state:2},
    {api_no:999993,api_title:'可领取工厂',api_category:6,api_state:3},
    {api_no:999994,api_title:'未接受工厂',api_category:6,api_state:1},
    {api_no:999995,api_title:'编成任务',api_category:1,api_state:2},
    {api_no:999996,api_title:'改装任务',api_category:7,api_state:2}]}};
  const ui=harness({state}),tab=label=>ui.find(n=>n.type==='button'&&strings(n).startsWith(label));
  assert.deepEqual(ui.all(n=>n.props.className==='paa-overview-quest-tabs')[0].children.map(strings),['出击 0','远征 0','演习 0','工厂 2','其他 2']);
  tab('工厂').props.onClick();ui.render();let cards=ui.all(n=>n.type==='article');
  assert.equal(cards.length,2);assert(cards.some(card=>strings(card).includes(f.title)));assert(cards.some(card=>strings(card).includes('可领取工厂')));
  assert.equal(cards.some(card=>strings(card).includes('编成任务')),false);
  tab('其他').props.onClick();ui.render();cards=ui.all(n=>n.type==='article');
  assert.equal(cards.length,2);assert(cards.some(card=>strings(card).includes('编成任务')));assert(cards.some(card=>strings(card).includes('改装任务')));
  assert.equal(cards.some(card=>strings(card).includes(f.title)),false);
});
