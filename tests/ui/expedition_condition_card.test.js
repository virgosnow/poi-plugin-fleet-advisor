'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const create=require('../../src/ui/expedition/expedition_view');
const React={Fragment:Symbol('Fragment'),createElement:(type,props,...children)=>({type,props:props||{},children:children.flat()})};
const find=(node,predicate)=>node&&typeof node==='object'&&(predicate(node)?node:node.children.map(child=>find(child,predicate)).find(Boolean));
test('supply-only status is conditional while real failures and details remain in all locales',()=>{
  const i18n=require('../../src/shared/i18n'),view=create(React);
  const {withSupportGoal}=require('../../src/domain/expeditions/support');
  const text=n=>typeof n==='string'?n:(n?.children||[]).map(text).join('');
  const cases=[['zh-CN','补给后 · 全部满足','全部满足','待核对','1 项待调整','需补给舰娘：雪風, 時雨','点击应用将尝试自动补给','补给尚未完成，请核对出航条件'],
    ['ja-JP','補給後 · すべて達成','すべて達成','要確認','1件の調整が必要','補給が必要な艦娘：雪風, 時雨','適用すると自動補給を試みます','補給は未完了です。出航条件を確認'],
    ['zh-TW','補給後 · 全部滿足','全部滿足','待核對','1 項待調整','需補給艦娘：雪風, 時雨','點擊應用將嘗試自動補給','補給尚未完成，請核對出航條件']];
  const checks=[{type:'shipCount',sat:true,left:2,right:2},{type:'resupply',sat:false,detail:'雪風, 時雨'}];
  const expedition={eligible:false,checks};
  const support={type:'shelling',hullTypes:[2,2,8,5,5],patrolCrew:[]};
  const status=tree=>find(tree,n=>n.props.className==='paa-exp-ready');
  const mark=node=>find(node,n=>n.type==='path'&&n.props.d==='m5 8 2 2 4-4');
  try{for(const [locale,conditional,allReady,unknown,oneFailure,names,attempt,manual] of cases){
    i18n.setLocale(locale);
    for(const isSupport of [false,true]){
      const mission=isSupport?{missionId:33,support:{target:'route'}}:undefined;
      const current=isSupport?withSupportGoal({...expedition,support},'shelling'):expedition;
      const before=JSON.stringify(current);
      const render=(value,canAutoSupply=true)=>view.overview({mission,goal:'shelling',expedition:value,hasShips:true,canAutoSupply});
      for(const canAutoSupply of [true,false]){
        const tree=render(current,canAutoSupply),card=find(tree,n=>n.props.className==='paa-exp-outcome'),ready=status(tree);
        assert.equal(card.props['data-ready'],false);assert.equal(ready.props['data-ready'],true);
        assert.equal(text(ready),conditional);assert(mark(ready));
        assert.equal(find(card,n=>n.props.className==='paa-exp-shortfalls'),undefined);
        assert(!text(card).includes(attempt));assert(!text(card).includes(manual));
        const details=find(card,n=>n.props.className==='paa-exp-requirements-content');
        assert(text(details).includes(names));
        assert(find(details,n=>n.props['data-type']==='resupply'&&n.props['data-satisfied']===false));
      }
      assert.equal(JSON.stringify(current),before);assert.equal(current.eligible,false);
      for(const sat of [false,undefined,null]){
        const mixed={...current,checks:[...current.checks,{type:'shipCount',sat,left:1,right:2}]};
        const tree=render(mixed),ready=status(tree);
        assert.equal(ready.props['data-ready'],false);assert(!mark(ready));
        assert.equal(text(ready),sat===false?oneFailure:unknown);assert(!text(tree).includes(attempt));assert(text(tree).includes(names));
        const shortfalls=find(tree,n=>n.props.className==='paa-exp-shortfalls');
        assert.equal(Boolean(shortfalls),sat===false);
        if(shortfalls){assert(find(shortfalls,n=>n.props['data-type']==='shipCount'));assert(!find(shortfalls,n=>n.props['data-type']==='resupply'));}
      }
      const noFailure={...current,eligible:true,checks:current.checks.map(c=>c.type==='resupply'?{...c,sat:true}:c)};
      const ready=status(render(noFailure));assert.equal(ready.props['data-ready'],true);assert.equal(text(ready),allReady);assert(mark(ready));
      const pending=status(render(undefined));assert.equal(pending.props['data-ready'],undefined);assert.equal(text(pending),unknown);assert(!mark(pending));
    }
  }}finally{i18n.setLocale('zh-CN');}
});
test('expedition prerequisites stay inside an animatable clipping wrapper',()=>{
  const tree=create(React).overview({mission:{missionId:3},master:{api_time:20},hasShips:false});
  const wrap=find(tree,node=>node.props.className==='paa-exp-chain-collapse');
  assert(wrap);const clip=find(wrap,node=>node.props.className==='paa-exp-chain-clip');assert(clip);
  assert(find(clip,node=>node.props.className==='paa-exp-chain'));
});
test('expedition type and repair warning appear before fleet selection in all locales',()=>{
  const i18n=require('../../src/shared/i18n'),view=create(React);
  const text=n=>typeof n==='string'?n:(n?.children||[]).map(text).join('');
  const cases=[['zh-CN',['普通远征 · 无交战','交战 I 型 · 损伤较轻','交战 II 型 · 损伤较重','远征类型待确认','可能需要修理资源']],
    ['ja-JP',['通常遠征・交戦なし','交戦 I 型・損傷は比較的軽い','交戦 II 型・損傷は比較的大きい','遠征の種類は未確認','修理資材が必要になる場合あり']],
    ['zh-TW',['一般遠征・無交戰','交戰 I 型・損傷較輕','交戰 II 型・損傷較重','遠征類型待確認','可能需要修理資源']]];
  try{for(const [locale,labels] of cases){i18n.setLocale(locale);
    [1,104,105,999].forEach((id,index)=>{
      const row=find(view.overview({mission:{missionId:id},hasShips:false}),n=>n.props.className==='paa-exp-engagement');
      if(index===0){assert.equal(row,undefined,'ordinary expeditions do not repeat the no-combat label');return;}
      assert.equal(text(row.children[0]),labels[index]);assert.equal(row.props['data-type'],index===3?'unknown':index);
      assert.equal(Boolean(row.children[1]),index===1||index===2);
      if(row.children[1])assert.equal(text(row.children[1]),labels[4]);
    });
  }}finally{i18n.setLocale('zh-CN');}
});
test('running expedition status carries the executing fleet flag',()=>{
  const view=create(React),mission={missionId:1},fleets=[{api_mission:[0,0,0]},{api_mission:[1,1,5000]},{api_mission:[1,1,8000]}];
  const tree=view.overview({mission,fleets,hasShips:false}),status=find(tree,n=>n.props.className==='paa-exp-status-value');
  assert.equal(status.props['data-state'],'running');
  assert.deepEqual(status.children.filter(n=>n?.props?.className==='paa-exp-fleet-flag').map(n=>n.children[1].children[0]),['2']);
  assert(status.children.includes('第 2 舰队远征中'));
  const clock=find(tree,n=>typeof n.type==='function'&&n.type.name==='ExpeditionClock');
  assert.deepEqual(clock.props.running,{number:2,end:5000});
  const idle=view.overview({mission,fleets:[],hasShips:false});
  assert.equal(find(idle,n=>n.props.className==='paa-exp-fleet-flag'),undefined);
});
test('expedition goal heading sits within the segmented control',()=>{
  const changes=[],tree=create(React).goal({value:'great',onChange:value=>changes.push(value)});
  const group=find(tree,node=>node.props.className==='paa-exp-goal');
  assert(group.children.some(node=>node?.props?.className==='paa-picker-title'&&node.children.includes('目标')));
  const options=find(group,node=>node.props.className==='paa-exp-goal-options');
  assert.deepEqual(options.children.map(node=>node.props['data-goal']),['success','great']);
  assert.equal(options.props['data-goal'],'great');
  assert.equal(options.children.find(node=>node.props['data-goal']==='great').props['aria-pressed'],true);
  const success=options.children.find(node=>node.children.includes('成功即可'));success.props.onClick();
  assert.deepEqual(changes,['success']);
});
test('a saved ordinary goal defaults to shelling and a locked support selector cannot change it',()=>{
  const view=create(React),tree=view.goal({support:true,value:'great',disabled:true,onChange:()=>assert.fail('locked goal changed')});
  const options=find(tree,n=>n.props.className==='paa-exp-goal-options');
  assert.equal(options.props['data-goal'],'shelling');
  assert.equal(options.children.find(n=>n.props['aria-pressed']).props['aria-label'],'炮击支援');
  for(const button of options.children){assert.equal(button.props.disabled,true);button.props.onClick();}
  const card=view.overview({mission:{missionId:34,support:{target:'boss'}},goal:'great',hasShips:true,
    expedition:{eligible:true,support:{type:'aviation',strikeSlots:1,aswReady:true,arrivalPercent:96}}});
  assert(find(card,n=>n.props['data-tooltip']?.includes('炮击支援')));
  assert(find(card,n=>n.type==='p'&&n.children.includes('航空支援 / 对潜支援哨戒')));
  assert(find(card,n=>n.type==='b'&&n.children.includes('96%')));
});
test('support conditions show hull shortfalls and attack power beside conditional hit chance',()=>{
  const {withSupportGoal}=require('../../src/domain/expeditions/support'),view=create(React);
  const mission={missionId:33,support:{target:'route'}},support={type:'shelling',hullTypes:[2,2,8,5,5],patrolCrew:[]};
  const overview=(goal,forecast)=>view.overview({mission,goal,forecast,hasShips:true,
    expedition:withSupportGoal({checks:[],support},goal)});
  const text=node=>typeof node==='string'?node:(node?.children||[]).map(text).join('');
  const condition=tree=>find(tree,n=>n.props['data-type']==='supportFormation');
  const shelling=overview('shelling',{rows:[{name:'参考舰',powers:[120],hitPercent:61}]});
  assert.match(text(condition(shelling)),/战舰系（含航战） 1 \/ 2（差 1 艘）/);
  assert.match(text(condition(shelling)),/重巡系（含航巡） 2 \/ 3（差 1 艘）/);
  assert.match(text(condition(overview('aviation'))),/战舰／高速战舰／重巡 3 \/ 0（多 3 艘）/);
  const unknown=text(condition(view.overview({mission,goal:'asw',hasShips:false})));
  assert.match(unknown,/— \/ 2/);assert.doesNotMatch(unknown,/（差|（多/);
  const table=find(shelling,n=>n.props.role==='table'&&n.props['aria-label']==='支援火力与命中率');
  assert.equal(text(table),'舰娘支援火力参考命中率参考舰12061%');
  const meter=tree=>find(tree,n=>n.props.className==='paa-exp-hit-meter');
  assert.equal(meter(table).children[0].props.style.width,'61%');
  assert(find(table,n=>n.props['data-tooltip']?.includes('驱逐イ级后期型')));
  const attacks=[{slot:1,name:'哨戒机',count:18,powers:[58,73,98]},{slot:3,name:'哨戒机',count:12,powers:[48,59,79]}];
  const air=overview('asw',{rows:[{name:'参考舰',powers:[48,98],attacks,hitPercent:25.5},{name:'护卫舰',powers:[0],attacks:[],hitPercent:null}]});
  assert.match(text(air),/单次火力 × 次数实测命中率参考舰48–98 × 225.5%护卫舰0 次/);
  assert(find(air,n=>n.props['data-tooltip']?.includes('第 3 格 · 哨戒机 ×12　48 / 59 / 79')));
  assert.equal(meter(air).children[0].props.style.width,'25.5%');
  assert.equal(meter(overview('shelling',{rows:[{name:'参考舰',powers:[0],hitPercent:null}]})),undefined);
  assert(find(air,n=>n.props['data-tooltip']?.includes('潜水ヨ级旗舰')));
  assert.match(text(overview('torpedo',{rows:[],torpedo:true})),/尚无可靠估算/);
});
function fixture({disabled=false,unmet=false}={}){
  const tree=create(React).overview({disabled,hasShips:true,rate:0,expedition:{eligible:!unmet,
    checks:[{type:'shipCount',left:unmet?3:4,right:4,sat:!unmet}]}});
  const card=find(tree,node=>node.props.className==='paa-exp-outcome');
  let forwards=0,selection={isCollapsed:true};
  const details={open:false};
  const root={ownerDocument:{getSelection:()=>selection},closest:()=>null,
    querySelector:selector=>{if(selector==='.paa-exp-requirements[open]')return details.open?details:null;
      assert.equal(selector,'.paa-exp-requirements > summary');return summary;}};
  const dispatch=(target=root,options={})=>card.props.onClick({target,currentTarget:root,
    button:0,defaultPrevented:false,preventDefault(){assert.fail('Native summary activation must remain intact');},...options});
  const summary={closest:()=>summary,click(){forwards++;details.open=!details.open;dispatch(summary);}};
  const content={closest:()=>null},shortfalls={closest:()=>null};
  return {tree,card,summary,content,shortfalls,dispatch,details,get forwards(){return forwards;},
    select(){selection={isCollapsed:false};},clearSelection(){selection={isCollapsed:true};}};
}

test('departure condition card whitespace toggles the native summary once in either direction',()=>{
  const f=fixture(),summary=find(f.card,node=>node.type==='summary');
  assert.equal(summary.props.onClick,undefined);assert.equal(summary.props.onKeyDown,undefined);
  f.dispatch();assert.equal(f.forwards,1);assert.equal(f.details.open,true);
  f.dispatch();assert.equal(f.forwards,2);assert.equal(f.details.open,false);
  f.dispatch(f.summary);assert.equal(f.forwards,2);
  assert.equal(find(f.card,node=>node.type==='details').props.open,undefined,'Native details keeps its own open state');
});

test('condition bodies and visible shortfalls forward clicks while selected text stays readable',()=>{
  for(const unmet of [false,true]){
    const f=fixture({unmet});
    assert(find(f.card,node=>node.props.className==='paa-exp-requirements-content'));
    assert.equal(!!find(f.card,node=>node.props.className==='paa-exp-shortfalls'),unmet);
    f.details.open=true;
    f.select();f.dispatch(f.content);assert.equal(f.forwards,0);
    f.clearSelection();f.dispatch({nodeType:3,parentElement:f.content});
    assert.equal(f.details.open,false);assert.equal(f.forwards,1);
    if(unmet){f.dispatch(f.shortfalls);assert.equal(f.details.open,true);assert.equal(f.forwards,2);}
  }
});

test('disabled, selected-text, cancelled and non-primary clicks do not activate the outer card',()=>{
  const disabled=fixture({disabled:true});disabled.dispatch();assert.equal(disabled.forwards,0);
  const f=fixture();f.select();f.dispatch();assert.equal(f.forwards,0);
  f.clearSelection();f.dispatch(undefined,{defaultPrevented:true});
  f.dispatch(undefined,{button:1});f.dispatch(undefined,{button:2});assert.equal(f.forwards,0);
  f.dispatch();assert.equal(f.forwards,1);
});

test('the condition card can be focused for scrolling and scrollbar clicks do not collapse it',()=>{
  const f=fixture();assert.equal(f.card.props.tabIndex,0);
  const root={ownerDocument:{getSelection:()=>({isCollapsed:true}),defaultView:{getComputedStyle:()=>({direction:'ltr'})}},
    closest:()=>null,matches:s=>s.includes('.paa-exp-outcome'),clientLeft:1,clientWidth:284,clientTop:1,clientHeight:150,getBoundingClientRect:()=>({left:10,right:310,top:0}),
    querySelector:selector=>selector==='.paa-exp-requirements[open]'?(f.details.open?f.details:null):f.summary};
  f.details.open=true;f.card.props.onClick({target:root,currentTarget:root,button:0,clientX:305});
  assert.equal(f.details.open,true);assert.equal(f.forwards,0);
  f.card.props.onClick({target:root,currentTarget:root,button:0,clientX:200});
  assert.equal(f.details.open,false);assert.equal(f.forwards,1);
});

test('income column headers show complementary integer probabilities without a separate probability row',()=>{
  const view=create(React),all=(n,p)=>!n||typeof n!=='object'?[]:[...(p(n)?[n]:[]),...n.children.flatMap(c=>all(c,p))];
  const text=n=>typeof n==='string'?n:(n?.children||[]).map(text).join('');
  const render=rate=>view.overview({rate,hasShips:true,master:{api_win_item1:[3,1]}});
  for(const rate of [0,.4,.5,33.33,50,66.67,99.999,100]){
    const tree=render(rate),columns=all(tree,n=>n.props.role==='columnheader').slice(1).map(text);
    assert(columns.every(c=>/^(成功|大成功) \d+%$/.test(c)));
    assert.equal(columns.reduce((sum,c)=>sum+Number(c.match(/\d+/)[0]),0),100);
    if(rate===0)assert.deepEqual(columns,['成功 100%']);
    if(rate===100)assert.deepEqual(columns,['大成功 100%']);
    assert.equal(all(tree,n=>n.props.className==='paa-exp-rate').length,0);
  }
  for(const rate of [null,undefined,NaN]){
    const columns=all(render(rate),n=>n.props.role==='columnheader').slice(1).map(text);
    assert.deepEqual(columns,['成功 —','大成功 —'],'unknown probabilities must not be presented as zero or certain success');
  }
});

test('resource breakdown follows available outcomes and adds exactly to net income without negative zero',()=>{
  const view=create(React),all=(n,p)=>!n||typeof n!=='object'?[]:[...(p(n)?[n]:[]),...n.children.flatMap(c=>all(c,p))];
  const income={rows:[{name:'燃料',base:0,success:0,great:0,cost:5,net:-5,greatNet:-5},
    {name:'弹药',base:30,success:31,great:47,cost:0,net:31,greatNet:47}]},before=JSON.stringify(income);
  for(const rate of [0,50,100,null]){
    const tree=view.overview({rate,income,hasShips:true,master:{api_win_item1:[3,1]}});
    const values=all(tree,n=>n.props.className==='paa-exp-income-value'),outcomes=rate===0?['success']:rate===100?['great']:['success','great'];
    assert.equal(values.length,2*outcomes.length);
    income.rows.forEach((resource,index)=>outcomes.forEach((outcome,offset)=>{
      const tip=values[index*outcomes.length+offset].props['data-tooltip'],lines=tip.split('\n');
      assert(lines.every(line=>!line.endsWith('：0')),'zero components are omitted');
      const sum=lines.reduce((total,line)=>total+Number(line.split('：')[1]),0);
      const expected=resource[outcome==='success'?'net':'greatNet'];
      assert.equal(sum,expected);
      assert(!tip.includes('-0'));
    }));
  }
  assert.equal(JSON.stringify(income),before);
});

test('combat expedition income labels repair as a reference and separates it from resupply',()=>{
  const income={repair:{status:'reference',note:'假设受损四分之一，非实际概率'},rows:[
    {name:'燃料',base:100,success:100,great:150,cost:20,repairCost:12,net:68,greatNet:118},
    {name:'钢材',base:0,success:0,great:0,cost:0,repairCost:18,net:-18,greatNet:-18}]};
  const tree=create(React).overview({rate:50,income,hasShips:true,expedition:{eligible:true},mission:{missionId:104}});
  const text=n=>typeof n==='string'?n:(n?.children||[]).map(text).join('');
  assert(find(tree,node=>node.type==='h4'&&text(node)==='参考净收益'));
  assert(find(tree,node=>node.props['data-tooltip']===income.repair.note&&text(node)==='含修理参考'));
  const fuel=find(tree,node=>node.props.className==='paa-exp-income-value'&&node.props['data-tooltip']?.startsWith('基础收益：+100'));
  assert.equal(fuel.props['data-tooltip'],'基础收益：+100\n补给消耗：-20\n修理消耗：-12');
  assert(fuel.props['data-tooltip']);
  const great=find(tree,node=>node.props.className==='paa-exp-income-value'&&node.props['data-tooltip']?.includes('大成功加成：+50'));
  assert.equal(great.props['data-tooltip'].split('\n').reduce((sum,line)=>sum+Number(line.split('：')[1]),0),118);
  const steel=find(tree,node=>node.props.className==='paa-exp-income-value'&&node.props['data-tooltip']?.includes('修理消耗：-18'));
  assert.equal(steel.props['data-tooltip'].split('\n').reduce((sum,line)=>sum+Number(line.split('：')[1]),0),-18);
  const unknown=create(React).overview({rate:0,income:{...income,repair:{status:'unknown',reason:'耐久待确认'}},hasShips:true,mission:{missionId:104}});
  assert(find(unknown,node=>node.props['data-tooltip']==='耐久待确认'&&text(node)==='修理待确认'));
});
test('repair hover explains additional total dock time in all supported languages',()=>{
  const i18n=require('../../src/shared/i18n');
  const income={repair:{status:'reference',type:1,protectedLine:false,time:{status:'reference',totalSeconds:3690}},rows:[]};
  const examples=[['zh-CN','新增入渠时间合计：1小时2分（可并行；未使用高速修复）'],
    ['zh-TW','新增入渠時間合計：1小時2分（可並行；未使用高速修復）'],
    ['ja-JP','追加の入渠時間合計：1時間2分（並行可能・高速修復なし）']];
  try{for(const [locale,expected] of examples){
    i18n.setLocale(locale);const tree=create(React).overview({rate:50,income,hasShips:true,mission:{missionId:104}});
    assert(find(tree,node=>node.props['data-tooltip']?.includes(expected)),locale);
  }}finally{i18n.setLocale('zh-CN');}
});
