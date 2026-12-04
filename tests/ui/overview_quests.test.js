'use strict';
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

test('activity display setting hides the fishing task without removing ordinary tasks',()=>{
  const q=require('../../data/quests/limited/2026-saury.json').quests[0];
  const practice=require('../../data/quests/limited/2026-saury.json').quests.find(row=>row.code==='2611C3');
  const state={questState:{known:true,tasks:[task('B131'),{api_no:q.ids[0],api_title:q.title,api_state:2,api_category:2},
    {api_no:practice.ids[0],api_title:practice.title,api_state:2,api_category:3}]}};
  const visible=harness({state,sauryUiEnabled:true}).render(),hidden=harness({state,sauryUiEnabled:false}).render();
  assert.match(strings(visible),/秋刀魚/);assert.doesNotMatch(strings(hidden),/秋刀魚/);
  assert.equal(require('../../src/ui/components/saury_visibility').isSauryTask({code:'2611C3'}),true);
  assert.match(strings(hidden),/7-2/);
});

test('current fleet task overview shows actual saury inventory independently of observed battle progress',()=>{
  const q=require('../../data/quests/limited/2026-saury.json').quests[0];
  const state={questState:{known:true,tasks:[{api_no:q.ids[0],api_title:q.title,api_state:2,api_category:2}]},
    info:{useitems:{68:{api_count:5}}},const:{$useitems:{68:{api_name:'秋刀魚'}},$equips:{}}};
  const ui=harness({state}),progress=()=>ui.find(n=>n.props.className==='paa-overview-goal-status');
  assert.equal(progress().children[0],'5 / 8');assert.equal(progress().props['data-progress-source'],'inventory');
  state.info.useitems[68].api_count=9;ui.render();assert.equal(progress().children[0],'9 / 8');assert.equal(progress().props['data-complete'],true);
  delete state.info.useitems;ui.render();assert.equal(progress().children[0],'— / 8');assert.equal(progress().props['data-progress-source'],'unknown');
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

test('factory task tab displays structured instructions and rewards in all locales',()=>{
  const i18n=require('../../src/shared/i18n'),q=require('../../data/quests/factory.json').quests[0];
  const state={questState:{known:true,tasks:[{api_no:q.ids[0],api_category:6,api_state:2,api_title:q.title,api_get_material:[0,0,0,0]}]}};
  try{for(const [locale,label,word] of [['zh-CN','工厂','旗舰第1、2槽'],['ja-JP','工廠','旗艦の第1、2スロット'],['zh-TW','工廠','旗艦第1、2格']]){
    i18n.setLocale(locale);const ui=harness({state});ui.find(n=>n.type==='button'&&strings(n).startsWith(label)).props.onClick();ui.render();
    const card=ui.find(n=>n.type==='article');assert(card);assert.match(strings(card),new RegExp(word));
    assert.match(strings(card),/61cm五連装/);assert.match(strings(card),/★10/);assert.equal(ui.all(n=>n.props.className==='paa-overview-goal-status').length,0);
  }}finally{i18n.setLocale('zh-CN');}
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
  assert.equal(walk(card,n=>n.type==='h4')[0].props['data-tooltip'],'指定艦隊を編成！\n敵艦隊に勝利せよ！');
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
    assert.equal(ui.find(n=>n.type==='h4').props['data-tooltip'],'艦隊を編成！\n出撃せよ！');
    assert(ui.find(n=>n.props.className==='paa-overview-rewards-unknown'),locale);
  }}finally{i18n.setLocale('zh-CN');}
});

test('overview tooltip preserves already-decoded angle brackets as game text',()=>{
  const state={questState:{known:true,tasks:[{...task('B131'),api_detail:'「&lt;甲&gt;」を選択<br>出撃！'}]}};
  const ui=harness({state});assert.equal(ui.find(n=>n.type==='h4').props['data-tooltip'],'「<甲>」を選択\n出撃！');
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
  const service={getQuestGoalProgressForTasks:tasks=>{batches++;return new Map(tasks.flatMap(task=>task.goals.map(goal=>[`${task.id}:${goal.key}`,1])));},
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
  observed=5;assert.equal(status().children[0],'5 / 5');assert.equal(status().props['data-complete'],true);assert.equal(status().props['data-progress'],'complete');
  observed=9;assert.equal(status().children[0],'5 / 5');assert.equal(observed,9);
});

test('D39 game progress verifies its sole 30 expedition goal without inventing counts for other tasks',()=>{
  let observed=0;
  const state={questState:{known:true,tasks:[{...task('D39'),api_progress_flag:1},
    {...task('D7'),api_progress_flag:1},{...task('Dy7'),api_progress_flag:1}]}};
  const ui=harness({state},{getController:()=>({getQuestGoalProgress:()=>observed})});
  ui.find(node=>node.type==='button'&&strings(node).startsWith('远征')).props.onClick();ui.render();
  const article=id=>ui.find(node=>node.type==='article'&&node.props['data-quest-id']===id);
  const status=node=>walk(node,n=>n.props.className==='paa-overview-goal-status');
  const exact=status(article(443))[0];
  assert.equal(exact.children[0],'1 / 2');assert.equal(exact.props['data-progress-source'],'game');assert.equal(exact.props['data-progress'],'partial');
  assert.equal(exact.props['aria-label'],'目标进度 1/2，依据游戏任务进度');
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

test('task module defaults by container width and remembers manual choices independently',()=>{
  let index=0,tree,onResize,cleanup;const states=[];
  const container={clientWidth:812,ownerDocument:{defaultView:{getComputedStyle:()=>({paddingLeft:'16px',paddingRight:'16px'}),
    ResizeObserver:class{constructor(cb){onResize=cb;}observe(){}disconnect(){}}}}};
  const react={...React,useState(initial){const i=index++;if(!(i in states))states[i]=typeof initial==='function'?initial():initial;
    return [states[i],value=>{states[i]=typeof value==='function'?value(states[i]):value;}];},
    useRef(initial){const i=index++;return states[i]||(states[i]={current:initial});},
    useLayoutEffect(fn){if(!cleanup)cleanup=fn;},useEffect(){}};
  const state={questState:{known:true,tasks:[task('B131'),task('Dw2')]}};
  const Component=create(react),render=()=>{index=0;tree=Component({state});tree.props.ref.current={closest:()=>container};return tree;};
  const button=()=>walk(tree,n=>n.props.className==='paa-overview-quests-toggle')[0];
  const content=()=>walk(tree,n=>n.props.id==='paa-overview-tasks-content')[0];
  render();const dispose=cleanup();render();assert.equal(button().props['aria-expanded'],false);assert.equal(content().props.inert,'');
  button().props.onClick();render();assert.equal(button().props['aria-expanded'],true);assert.equal(content().props.inert,undefined);
  container.clientWidth=1000;onResize();render();assert.equal(button().props['aria-expanded'],true,'wide defaults open');
  button().props.onClick();render();assert.equal(button().props['aria-expanded'],false);
  container.clientWidth=812;onResize();render();assert.equal(button().props['aria-expanded'],true,'narrow manual choice remains');
  container.clientWidth=1000;onResize();render();assert.equal(button().props['aria-expanded'],false,'wide manual choice remains');
  dispose();
});
