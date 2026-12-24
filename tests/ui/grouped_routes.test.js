'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const plans=require('../../src/domain/routes/route_plans');
const picker=require('../../src/ui/components/route_picker');
const W=require('../../src/ui/workbench/workbench_model');
const {Controller}=require('../../src/application/controller');
const {fromRatio}=require('../../src/domain/combat/combat_balance');
const {setLocale}=require('../../src/shared/i18n');
const fixture=require('../helpers/workbench_fixture');
const all=(tree,predicate)=>!tree||typeof tree!=='object'?[]:[...(predicate(tree)?[tree]:[]),...tree.children.flatMap(child=>all(child,predicate))];
const text=tree=>typeof tree==='string'?tree:(tree?.children||[]).map(text).join('');
const combat=ratio=>({status:'estimated',balance:fromRatio(ratio)});
const oldQuestNoteFragments=[
  '优先考虑每次出击取得任务所需胜利等级的概率','缺少可比较的任务胜率数据','已按每次出击取得任务所需胜利等级的概率比较编成和路线',
  '已比较每次出击安全抵达任务目标点的概率','比较数据不足，优先选择较容易抵达目标的路线','已采用手选路线。',
  '優先考量每次出擊取得任務所需勝利等級的機率','缺少可比較的任務勝率資料','已依每次出擊取得任務所需勝利等級的機率',
  '已比較每次出擊安全抵達任務目標點的機率','比較資料不足，優先選擇較容易抵達目標的路線','已採用手動選擇的路線。',
  '1回の出撃で任務に必要な勝利ランクを取れる確率を優先しました','任務に必要な勝利を得られる確率は比較できません',
  '1回の出撃で任務に必要な勝利ランクを取れる確率で、編成とルートを比較しました',
  '1回の出撃で任務の目的地に無事に到達できる確率を比較しました','比較に必要なデータが不足しているため、目的地への到達を優先しました',
  '手動で選択したルートです。'
];
function assertNoRouteQuestNote(ui){
  try{
    for(const locale of ['zh-CN','zh-TW','ja-JP']){
      setLocale(locale);
      const tree=ui.render();
      assert.deepEqual(all(tree,n=>n.props.className?.split(/\s+/).includes('paa-route-quest-note')),[],locale);
      const rendered=text(tree);
      for(const fragment of oldQuestNoteFragments)assert(!rendered.includes(fragment),`${locale}: unexpected old route quest note: ${fragment}`);
    }
  }finally{setLocale('zh-CN');}
}
function hooks(create,props){
  const states=[];let i;
  const React={createElement:(type,props,...children)=>({type,props:props||{},children:children.flat()}),useEffect(){},
    useState(initial){const k=i++;if(!(k in states))states[k]=typeof initial==='function'?initial():initial;
      return [states[k],next=>{states[k]=typeof next==='function'?next(states[k]):next;}];},
    useRef(initial){return states[i++]||={current:initial};}};
  const Component=create(React),render=()=>{i=0;return Component(props);};
  const find=predicate=>all(render(),predicate)[0];
  return {render,find,byClass:name=>find(n=>n.props.className===name)};
}
const guides=plans.recommendedOptions('1-5').filter(o=>!o.saury&&!o.fallback);
const [other,first,last,winner]=guides;
test('each route has one direct button for its actual winner, with no nested alternatives in any locale',()=>{
  const selected={...winner,displayPathLabel:'D→G→J',status:'available'},options=[first,selected,last];
  assert.strictEqual(picker.routeGroups(options)[0].options[0],selected);
  for(const [locale,label] of [['zh-CN','右路反潜流'],['zh-TW','右路反潛流'],['ja-JP','右・対潜編成']]){
    setLocale(locale);
    try{
      const calls=[],ui=hooks(picker,{area:'1-5',options,value:last.key,onChange:key=>calls.push(key)});
      ui.find(n=>n.props['aria-haspopup']==='dialog').props.onClick();
      const list=ui.find(n=>n.props.role==='listbox'),buttons=all(list,n=>n.type==='button');
      assert.deepEqual(buttons.map(n=>n.props.key),[winner.key,last.key]);
      assert(buttons.every(n=>n.props.role==='option'&&n.props.tabIndex===0));
      assert.equal(text(buttons[0]),label+'D→G→J');
      assert.deepEqual(calls,[]);buttons[0].props.onClick();assert.deepEqual(calls,[winner.key]);
    }finally{setLocale('zh-CN');}
  }
});
test('3-4 keeps the same four picker titles for all lower fleets and the fixed upper branch',()=>{
  const options=W.mapOverview('3-4').options,lower=options.filter(o=>o.groupKey==='guide:3-4-01');
  const upper=options.find(o=>o.key==='guide:3-4-06');
  const ships=[11,18,7,3,2,2].map((stype,i)=>({instanceId:i+1,stype,name:'测试舰'}));
  const direct=plans.fleetPathOption({area:'3-4',targetNodes:['P'],ships,speed:{status:'computed',fleetSpeed:'fastPlus',
    ships:ships.map(s=>({shipId:s.instanceId,status:'computed',speed:'fastPlus'}))}},upper);
  assert.equal(direct.displayPathLabel,'A→C→F→J→P');assert.notEqual(direct.name,upper.name);
  assert.equal(lower.length,3);
  const menu=(value='',rows=options)=>{
    const ui=hooks(picker,{area:'3-4',options:rows,value});
    ui.byClass('paa-area-trigger paa-route-trigger').props.onClick();
    const buttons=all(ui.render(),n=>n.props.role==='option');
    const title=row=>text(all(row,n=>n.props.className==='paa-route-option-head')[0].children[0]);
    return {titles:buttons.map(title).sort(),value:text(ui.byClass('paa-wb-route-name')),
      selected:buttons.filter(row=>row.props['aria-selected']).map(title),path:text(ui.byClass('paa-wb-route-path'))};
  };
  try{
    for(const [locale,lowerName,upperName] of [['zh-CN','下路两战流','上路洗地·常规'],['zh-TW','下路兩戰流','上路洗地·常規'],['ja-JP','下・2戦ルート','上・通常・開幕重視']]){
      setLocale(locale);
      const initial=menu().titles;
      assert.equal(initial.length,4);assert.equal(new Set(initial).size,4);
      if(locale==='zh-CN')assert.deepEqual(initial,['下路两战流','上路洗地·高速＋','上路洗地·常规','上转中洗地流'].sort());
      for(const member of [...lower,direct]){
        const displayed=menu(member.key,options.map(o=>o.key===member.key?{...member,groupWinner:true,status:'available'}:o));
        assert.deepEqual(displayed.titles,initial);
        assert.equal(displayed.value,member===direct?upperName:lowerName);
        assert.deepEqual(displayed.selected,[displayed.value]);
        assert.equal(displayed.path,member===direct?'A→C→F→J→P':'D→H→L→J→P');
      }
    }
  }finally{setLocale('zh-CN');}
});
test('5-1 keeps two localized choices and shows only the live starts of each heavy winner',()=>{
  const overview=W.mapOverview('5-1'),paths=[[...'BEGJ'],[...'ADEGJ']];
  const heavy=overview.options.filter(o=>o.groupKey==='guide:5-1-heavy-dd');
  assert.equal(heavy.length,4);
  for(const member of heavy){
    const w=require('../fixtures/route_catalog_witnesses.json').find(w=>w.id===member.id);
    const route={area:'5-1',targetNodes:['J'],ships:w.types.map((stype,i)=>({instanceId:i+1,stype})),
      speed:{status:'observed',fleetSpeed:w.speed},probability:w.probability};
    const live=plans.fleetPathOption(route,member),both=member.id==='5-1-heavy-dd';
    assert.deepEqual(live.paths,paths);assert.deepEqual(live.displayPaths,both?paths:[paths[0]]);
    assert.equal(live.displayPathLabel,both?'B→E→G→J；A→D→E→G→J':'B→E→G→J');
    const card=W.routeArrival({route},live,true);
    assert.equal(card.value,member.id==='5-1-heavy-ca'?'到达概率 85%':'固定到达');
    if(both)assert.deepEqual(card.note.split('\n').slice(-2),['B→E→G→J 75%','A→D→E→G→J 25%']);
    else assert.doesNotMatch(card.note,/A→D/);
    const options=overview.options.map(o=>o.key===member.key?{...live,groupWinner:true,status:'available'}:o);
    try{
      for(const [locale,top,bottom] of [['zh-CN','上路最短流','下路重量流'],['zh-TW','上路最短流','下路重量流'],['ja-JP','上・最短ルート','下・重量編成']]){
        setLocale(locale);
        const ui=hooks(picker,{area:'5-1',options,value:member.key});
        ui.byClass('paa-area-trigger paa-route-trigger').props.onClick();
        const buttons=all(ui.render(),n=>n.props.role==='option');
        assert.equal(buttons.length,2);assert.equal(text(ui.byClass('paa-wb-route-name')),bottom);
        const path=text(ui.byClass('paa-wb-route-path'));
        if(both){assert.match(path,/A/);assert.match(path,/B/);assert.match(path,/E→G→J/);}
        else assert.equal(path,'B→E→G→J');
        assert.equal(text(buttons.find(b=>b.props.key===member.key)),bottom+path);
        assert.equal(text(buttons.find(b=>b.props.key!==member.key)),top+'B→C→F→J');
      }
    }finally{setLocale('zh-CN');}
  }
});
test('5-1 double battleship and light cruiser winner retains the upper group in every locale',()=>{
  const overview=W.mapOverview('5-1'),member=overview.options.find(o=>o.id==='5-1-upper-bb-cl');
  assert(member);assert.equal(member.groupKey,'guide:5-1-02');
  const options=overview.options.map(o=>o.key===member.key?{...o,groupWinner:true,status:'available'}:o);
  try{
    for(const [locale,upper,lower] of [['zh-CN','上路最短流','下路重量流'],['zh-TW','上路最短流','下路重量流'],['ja-JP','上・最短ルート','下・重量編成']]){
      setLocale(locale);
      const ui=hooks(picker,{area:'5-1',options,value:member.key});
      ui.byClass('paa-area-trigger paa-route-trigger').props.onClick();
      const buttons=all(ui.render(),n=>n.props.role==='option');
      assert.equal(buttons.length,2);assert.equal(text(ui.byClass('paa-wb-route-name')),upper);
      assert.equal(text(ui.byClass('paa-wb-route-path')),'B→C→F→J');
      assert.equal(text(buttons.find(b=>b.props.key===member.key)),upper+'B→C→F→J');
      assert(text(buttons.find(b=>b.props.key!==member.key)).startsWith(lower));
    }
  }finally{setLocale('zh-CN');}
});
test('5-5 exposes four paths, using the actual fast or drum winner behind a stable title',()=>{
  const options=W.mapOverview('5-5').options.map(o=>['5-5-03','5-5-05'].includes(o.id)?
    {...o,status:'available',groupWinner:true}:o);
  const choices=picker.routeGroups(options.filter(o=>!o.fallback))[0].options;
  assert.equal(choices.length,4);
  assert.deepEqual(choices.map(o=>o.nodes.join('')).sort(),['ACEGIMOS','BFDHNOS','BFJPS','BKPS']);
  assert.deepEqual(choices.filter(o=>o.groupKey).map(o=>o.id),['5-5-03','5-5-05']);
  const calls=[],ui=hooks(picker,{area:'5-5',options,value:'guide:5-5-03',onChange:key=>calls.push(key)});
  ui.byClass('paa-area-trigger paa-route-trigger').props.onClick();
  assert.equal(text(ui.byClass('paa-wb-route-name')),'中路避雷流');
  const buttons=all(ui.render(),n=>n.props.role==='option');
  assert.deepEqual(buttons.map(b=>text(all(b,n=>n.props.className==='paa-route-option-head')[0].children[0])).sort(),
    ['上路重量流','上路双驱流','中路避雷流','下路夜战流'].sort());
  buttons.find(b=>b.props.key==='guide:5-5-05').props.onClick();
  assert.deepEqual(calls,['guide:5-5-05']);
});
test('an adaptive route localizes its pending caption and path without becoming a manual option',()=>{
  const fallback=plans.recommendedOptions('4-5').find(o=>o.fallback);
  const props={area:'4-5',value:fallback.key,options:[fallback]},ui=hooks(picker,props);
  try{
    for(const [locale,name,caption,blocked] of [
      ['zh-CN','自适应路线','按舰队寻找可达路线','无可达分支'],
      ['zh-TW','自適應路線','依艦隊編成尋找可抵達的路線','無可達分支'],
      ['ja-JP','自動調整ルート','艦隊編成に応じて到達可能なルートを検索','到達可能な分岐なし']
    ]){
      setLocale(locale);props.options=[fallback];
      assert.equal(text(ui.byClass('paa-wb-route-name')),name);
      assert.equal(text(ui.byClass('paa-wb-route-path')),caption);
      props.options=[{...fallback,displayPathLabel:'无可达分支'}];
      assert.equal(text(ui.byClass('paa-wb-route-path')),blocked);
      props.options=[{...fallback,displayPathLabel:'A→D→H→T'}];
      assert.equal(text(ui.byClass('paa-wb-route-path')),'A→D→H→T');
      ui.find(n=>n.props['aria-haspopup']==='dialog').props.onClick();
      assert.equal(ui.find(n=>n.props.role==='option'),undefined);
      assert.equal(picker.routeNeighbor(props.options,fallback.key,'',1),null);
    }
  }finally{setLocale('zh-CN');}
});
test('arrows skip other members of the same route, failed groups, special objectives and other stages',()=>{
  const options=[{...first,status:'notFound'},{...winner,status:'available',groupWinner:true},last,
    ...['quest','training','resource','saury'].map(routeCategory=>({key:routeCategory,routeCategory,groupKey:first.key,combat:combat(5)})),
    {key:'later',groupKey:first.key,phase:'gauge2'}];
  const next=key=>picker.routeNeighbor(options,key,'',1);
  assert.equal(next(last.key),winner.key);assert.equal(next(winner.key),last.key);
  assert.equal(picker.routeGroups(options,'',first.key)[0].options[0].key,winner.key,'a blocked selection cannot hide a usable winner');
  assert.equal(next('resource'),null);assert.equal(next('training'),null);
  assert.equal(next('quest'),null);assert.equal(next('saury'),null);
  delete options[1].status;delete options[1].groupWinner;
  assert.equal(next(last.key),null,'an unsearched sibling must not bypass a failed group');
  options[0].status='available';options[1].status='available';options[1].groupWinner=true;
  assert.equal(next(first.key),last.key,'a selected alternative takes the same place as its group');
  assert.equal(next(last.key),winner.key,'the last full search still identifies the group winner');
});
test('matching objective rates outrank missing data and combat tiers, but unrelated outcomes are never substituted',()=>{
  const row=(key,objectiveKey,winRate,ratio)=>({key,questObjectiveKey:'A',row:{questPlan:{objectiveKey,winRate}},combat:ratio?combat(ratio):null});
  const options=[row('wrong','S',1,5),row('missing','A',null,4),row('zero','A',0),row('best','A',.31,.5)];
  assert.deepEqual(picker.routeGroups(options)[0].options.map(o=>o.key),['best','zero','wrong','missing']);
  const higher=row('higher','A',.65,.1),lower=row('lower','A',.1,5);
  assert.deepEqual(picker.routeGroups([...options,higher,lower])[0].options.map(o=>o.key),
    ['higher','best','lower','zero','wrong','missing']);
  assert.deepEqual(picker.routeGroups(options)[0].options.map(o=>o.row.questPlan.winRate),[.31,0,1,null]);
});
function workbench(area='1-5',code='B48'){
  const store=fixture(),task=require('../../data/quests/requirements.json').quests.find(q=>q.code===code);
  store.questState={known:true,tasks:[{api_no:task.ids[0],api_title:task.title,api_state:2}]};
  const controller=new Controller({getStore:()=>store}),queries=[],assessed=[];
  const service={createSnapshot:()=>({snapshotId:'test'}),preview:(...args)=>controller.preview(...args),
    recommendNormalFleet:query=>{queries.push(query);return service.result(query);},
    recommendNormalEquipment:({scheme})=>({scheme}),
    assessWorkbenchCombat:async({option})=>{assessed.push(option);return combat(option.key===winner.key?1:4);}};
  const ui=hooks(React=>require('../../src/ui/workbench/workbench')(React,{getController:()=>service,getStore:()=>store}),{kind:'normal'});
  ui.find(n=>n.type?.name==='AreaPicker').props.onChange(area);
  const current=()=>ui.find(n=>n.type?.name==='RoutePicker').props;
  const complete=()=>ui.byClass('paa-wb-complete').props.onClick();
  const toggle=()=>ui.find(n=>n.type?.name==='QuestSection').props.onToggleQuest(code);
  const fleet=()=>all(ui.render(),n=>!!n.props['data-ship-id']).map(n=>n.props['data-ship-id']);
  const result=(...entries)=>({routeResults:entries.map(([option],i)=>({...option,status:'available',chance:{probability:1},recommendationIndex:i})),
    recommendations:entries.map(([option,ids,extra])=>({routeKey:option.key,scheme:W.scheme(ids.map(id=>W.entry(store,id)),1),...extra}))});
  return {...ui,current,complete,toggle,fleet,result,service,queries,assessed,store};
}
const taskPlan=winRate=>({questPlan:{code:'B48',destination:'J',objectiveKey:JSON.stringify(['1-5','','B48','A']),winRate}});
test('selecting the shared 3-4 lower route accepts the winning concrete fleet and keeps the group selected',async()=>{
  const ui=workbench('3-4'),options=ui.current().options;
  const lower=options.find(o=>o.key==='guide:3-4-01'),second=options.find(o=>o.key==='guide:3-4-02');
  ui.store.const.$ships[2].api_stype=3;
  const ids=[1,2,3,4,5,6],upper=options.find(o=>o.key==='guide:3-4-05');
  ui.service.result=()=>ui.result([upper,[7,8]],[second,ids]);
  await ui.current().onChange(lower.key);assert.equal(ui.queries.length,0);
  await ui.complete();
  assert.equal(ui.queries[0].preferredRouteKey,undefined);assert.equal(ui.queries[0].routeKey,undefined);
  assert.equal(ui.current().value,second.key);assert.deepEqual(ui.fleet(),ids);
  assert.equal(text(hooks(picker,ui.current()).byClass('paa-wb-route-name')),'下路两战流');
  await ui.complete();assert.equal(ui.current().value,second.key);assert.equal(ui.queries.length,1);
});
test('a quest change re-ranks the automatic selection and reconfirmation keeps the route open to a different member',async()=>{
  const ui=workbench();
  ui.service.result=query=>ui.result([other,[1]],query.questCodes?[winner,[2,3,4,5],taskPlan(.4)]:[first,[1,2,3,4]]);
  await ui.complete();assert.equal(ui.current().value,other.key);
  ui.assessed.length=0;
  ui.toggle();await ui.complete();assert.equal(ui.current().value,winner.key);assert.deepEqual(ui.fleet(),[2,3,4,5]);
  assert.deepEqual(ui.queries[1].questCodes,['B48']);assert.equal(ui.queries[1].preferredRouteKey,undefined);
  assertNoRouteQuestNote(ui);
  assert.equal(ui.assessed.some(o=>o.key===first.key),false,'no forecast for an unsearched sibling');
  await ui.complete();assert.equal(ui.queries.length,2,'an automatic winner is not a preferred-stage cache key');
  const menu=hooks(picker,ui.current());menu.find(n=>n.props['aria-haspopup']==='dialog').props.onClick();
  menu.find(n=>n.props.role==='option'&&n.props.key===winner.key).props.onClick();
  assert.equal(ui.queries.length,2,'confirming the same route must not re-run the search');
  assert.equal(ui.current().value,winner.key);assert.deepEqual(ui.fleet(),[2,3,4,5]);
  assertNoRouteQuestNote(ui);
  await ui.complete();assert.equal(ui.queries.length,2);assert.deepEqual(ui.fleet(),[2,3,4,5]);
  assertNoRouteQuestNote(ui);
  ui.toggle();await ui.complete();assert.equal(ui.current().value,first.key);
  assert.deepEqual(ui.fleet(),[1,2,3,4]);
  assert.equal(ui.queries.at(-1).preferredRouteKey,undefined);assert.equal(ui.queries.at(-1).routeKey,undefined);
  assertNoRouteQuestNote(ui);
});
test('choosing a different quest route never renders a quest note',async()=>{
  const ui=workbench();ui.toggle();
  ui.service.result=()=>ui.result([other,[1],taskPlan(.4)],[winner,[2,3,4,5],taskPlan(.2)]);
  await ui.complete();assert.equal(ui.current().value,other.key);assertNoRouteQuestNote(ui);
  await ui.current().onChange(winner.key);assert.equal(ui.current().value,winner.key);
  assert.deepEqual(ui.fleet(),[2,3,4,5]);assertNoRouteQuestNote(ui);
  await ui.complete();assert.equal(ui.current().value,winner.key);assertNoRouteQuestNote(ui);
});
test('switching into a group reuses the stage winner and keeps drafts for other routes',async()=>{
  const ui=workbench();
  ui.service.result=()=>ui.result([other,[1]],[winner,[2,3,4,5]]);
  await ui.complete();assert.equal(ui.current().value,other.key);
  await ui.current().onChange(first.key);assert.equal(ui.current().value,winner.key);assert.deepEqual(ui.fleet(),[2,3,4,5]);
  await ui.complete();assert.equal(ui.current().value,winner.key);
  await ui.current().onChange(other.key);assert.deepEqual(ui.fleet(),[1]);
  await ui.current().onChange(winner.key);assert.deepEqual(ui.fleet(),[2,3,4,5]);
  await ui.current().onChange('');await ui.complete();assert.equal(ui.current().value,other.key);
  assert.equal(ui.queries.length,1,'switching, reconfirming and clearing a group all reuse the same stage');
});
test('preselecting a grouped key remains idle; a failed explicit member may give way to a viable sibling for the quest',async()=>{
  const ui=workbench();ui.toggle();await ui.current().onChange(first.key);assert.equal(ui.queries.length,0);
  ui.service.result=()=>{const found=ui.result([winner,[2,3,4,5],taskPlan(0)]);
    found.routeResults.unshift({...first,status:'notFound',chance:null,recommendationIndex:null});return found;};
  await ui.complete();assert.equal(ui.queries[0].preferredRouteKey,undefined);
  assert.equal(ui.current().value,winner.key);assert.equal(ui.current().options.find(o=>o.key===first.key).status,'notFound');
  assert.deepEqual(ui.fleet(),[2,3,4,5]);assertNoRouteQuestNote(ui);
  await ui.current().onChange(first.key);assert.equal(ui.queries.length,1);assert.equal(ui.current().value,winner.key);
  assert.deepEqual(ui.fleet(),[2,3,4,5]);assertNoRouteQuestNote(ui);
});
test('missing quest rates and adaptive arrival or limited results do not render the old note',async()=>{
  for(const [area,code,extra] of [
    ['1-5','B48',taskPlan(null)],
    ['4-5','B182',{adaptiveNote:'arrival'}],
    ['4-5','B182',{adaptiveNote:'limited'}]
  ]){
    const ui=workbench(area,code),selected=area==='1-5'?winner:plans.recommendedOptions(area).find(o=>o.fallback);
    ui.toggle();ui.service.result=()=>ui.result([selected,[1,2,3,4],extra]);
    await ui.complete();
    assert.equal(ui.current().value,selected.key);assert.deepEqual(ui.fleet(),[1,2,3,4]);
    assertNoRouteQuestNote(ui);
    await ui.complete();assert.equal(ui.queries.length,1);assertNoRouteQuestNote(ui);
  }
});
test('adaptive policy reaches combat, map highlights, route guidance and cache, then expires on a manual edit',async t=>{
  const ui=workbench('4-5','B182'),guide=plans.recommendedOptions('4-5').find(o=>o.fallback);
  const adaptivePlan={playerChoices:[{from:'A',to:'B'},{from:'C',to:'F'}],paths:[[...'ABEMNT'],[...'CFIGHT']],probability:1};
  const selected={...guide,adaptivePlan,nodes:adaptivePlan.paths[0]};
  const profile=t.mock.method(W,'selectedMapProfile');ui.toggle();
  ui.service.result=()=>ui.result([selected,[1,2,3,4,5,6],{adaptiveNote:'compared'}]);
  await ui.complete();assert.equal(ui.current().value,guide.key);
  assert.deepEqual(ui.assessed.at(-1).adaptivePlan,adaptivePlan);
  const option=()=>ui.current().options.find(o=>o.key===guide.key);
  assert.deepEqual(option().paths,guide.paths);assert.deepEqual(option().displayPaths,adaptivePlan.paths);
  assert.deepEqual(profile.mock.calls.at(-1).result.highlightPaths,adaptivePlan.paths);
  assert.match(text(ui.byClass('paa-wb-arrival-note')),/A 点选 B，C 点选 F/);
  assert.deepEqual(ui.fleet(),[1,2,3,4,5,6]);assertNoRouteQuestNote(ui);
  await ui.complete();assert.equal(ui.queries.length,1);assert.deepEqual(option().adaptivePlan,adaptivePlan);
  assert.deepEqual(ui.fleet(),[1,2,3,4,5,6]);assertNoRouteQuestNote(ui);
  await ui.byClass('paa-wb-remove').props.onClick();assert.equal(option().adaptivePlan,undefined);
  assertNoRouteQuestNote(ui);
  assert.equal(profile.mock.calls.at(-1).arguments[0].options.find(o=>o.key===guide.key).adaptivePlan,undefined);
});
