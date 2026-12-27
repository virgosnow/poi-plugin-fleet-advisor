'use strict';
require('../fixtures/quests/historical');
const test=require('node:test'),assert=require('node:assert/strict');
const create=require('../../src/ui/components/quest_section');

test('opening expedition tasks closes departure conditions and does not reopen them on return',()=>{
  const {createQuestFocus}=require('../../src/ui/components/quest_focus');
  for(const kind of ['expedition','normal','practice']){
    const ref={current:null},React={useRef:()=>ref,useEffect:()=>{}},useFocus=createQuestFocus(React);
    const detail={open:true},changes=[];
    ref.current={ownerDocument:{defaultView:{CSS:{supports:()=>false}}},closest:()=>({dataset:{kind}}),
      querySelector:selector=>selector==='.paa-exp-requirements'?detail:null};
    useFocus(false,false,value=>changes.push(value)).change(true);
    assert.deepEqual(changes,[true]);assert.equal(detail.open,kind!=='expedition');
    useFocus(true,false,value=>changes.push(value)).change(false);
    assert.deepEqual(changes,[true,false]);assert.equal(detail.open,kind!=='expedition');
    if(kind==='expedition'){
      detail.open=true;useFocus(false,false,value=>changes.push(value)).change(true);
      assert.equal(detail.open,false,'reopened conditions also close on the next task expansion');
    }
  }
});

function harness(props,result,options={}){
  const hooks=[],calls=[],countCalls=[];let cursor=0,tree;
  const React={createElement:(type,props,...children)=>({type,props:props||{},children:children.flat()}),
    useRef(initial){const index=cursor++;return hooks[index]||(hooks[index]={current:initial});},
    useState(initial){const index=cursor++;if(!(index in hooks))hooks[index]=initial;return [hooks[index],value=>{hooks[index]=typeof value==='function'?value(hooks[index]):value;}];},
    useMemo(compute,deps){const index=cursor++,cached=hooks[index];if(!cached||deps.some((value,i)=>!Object.is(value,cached.deps[i])))hooks[index]={value:compute(),deps};return hooks[index].value;}};
  const Component=create(React,{listRelatedQuests:input=>{calls.push(input);return typeof result==='function'?result(input):result;},
    countRelatedQuests:input=>{countCalls.push(input);return typeof result==='function'||result.status!=='ready'?{status:'unknown',count:null}:
      {status:'ready',count:result.tasks.filter(task=>[1,2,3].includes(Number(task.state))).length};},...options});
  const walk=(node,match)=>!node||typeof node!=='object'?[]:[...(match(node)?[node]:[]),...node.children.flatMap(child=>walk(child,match))];
  const render=()=>{cursor=0;tree=Component(props);return tree;};
  const find=match=>walk(tree,match)[0];
  const content=node=>node===null||node===undefined||node===false?'':typeof node==='object'?node.children.map(content).join(''):String(node);
  render();
  return {calls,countCalls,render,find,all:match=>walk(tree,match),text:()=>content(tree),
    toggle(open){find(node=>node.type==='details').props.onToggle({currentTarget:{open}});render();}};
}
function task(overrides={}){
  return {id:1001,code:'B141',title:'「夕張改二」試してみてもいいかしら？',state:2,period:'季常',status:'met',
    checks:[{label:'夕张改二系旗舰',status:'met'},{label:'六水战驱逐舰',status:'met',actual:3,required:3}],
    goals:[{label:'1-5 Boss S胜 1 回'}],...overrides};
}

test('a practice exchange shows the draft, actual unlocked slots and wins separately',()=>{
  const {listPracticeQuests}=require('../../src/domain/quests/practice_quests');
  const state={info:{fleets:[{api_ship:[1]}],ships:{1:{api_ship_id:1,api_slot:[10,11]}},
    equips:{10:{api_slotitem_id:42,api_locked:0},11:{api_slotitem_id:42,api_locked:1},12:{api_slotitem_id:42,api_locked:0}}},
    const:{$ships:{1:{api_id:1,api_name:'対馬',api_stype:1}}},
    questState:{known:true,tasks:[{api_no:361,api_category:3,api_state:2,api_title:'【年末年始】海上護衛部隊 特別演習！'}]}};
  const props={state,kind:'practice',slots:[{id:1,slots:[10,12]}],deckId:1,defaultOpen:true};
  const ui=harness(props,input=>listPracticeQuests({...input,now:Date.parse('2026-12-27T12:00:00Z')}));
  assert.match(ui.text(),/第1、2槽各装备一件未上锁的 応急修理要員（领取时替换为応急修理女神）/);
  assert.match(ui.text(),/方案 2\/2 · 实装 1\/2/);
  assert.match(ui.text(),/本日演习A胜以上0 \/ 4/);
  props.slots=[{id:1,slots:[10,10]}];ui.render();
  assert.match(ui.text(),/方案 1\/2 · 实装 1\/2/);
});

test('calculation disables task controls without losing the open state',()=>{
  const props={defaultOpen:true,calculating:true},ui=harness(props,{status:'ready',tasks:[task()]});
  const panel=ui.find(n=>n.props.className==='paa-quest-section');
  assert.equal(panel.props['aria-busy'],true);
  assert.equal(ui.find(n=>n.type==='details').props.inert,'');
  assert.equal(ui.find(n=>n.props.className==='paa-quest-content paa-quest-main-content').props.inert,'');
  props.calculating=false;ui.render();
  assert.equal(ui.find(n=>n.type==='details').props.open,true);
  assert.equal(ui.find(n=>n.type==='details').props.inert,undefined);
  assert.equal(ui.find(n=>n.props.className==='paa-wb-calculating'),undefined);
});

test('known objectives are localized while game task title and unknown objective stay verbatim',()=>{
  const {setLocale}=require('../../src/shared/i18n');
  try{
    setLocale('ja-JP');
    const ui=harness({defaultOpen:true},{status:'ready',tasks:[task({title:'任意远征',
      goals:[{kind:'bossWin',map:'1-5',rankMin:'S',label:'1-5 Boss S胜 1次'}, {label:'本周演习A胜以上 4次'}],
      checks:[{label:'旗舰：雪風 ≥1艘',status:'met'}]})]});
    assert.match(ui.text(),/任意远征/);
    assert.match(ui.text(),/1-5 ボス S勝利 1回/);
    assert.match(ui.text(),/本周演习A胜以上 4次/);
    assert.match(ui.text(),/旗艦：雪風 ≥1隻/);
  }finally{setLocale('zh-CN');}
});

test('quest cards toggle selection by click and keyboard without a separate button',()=>{
  const selected=[];
  const props={selectedQuests:selected,onToggleQuest:code=>{const at=selected.indexOf(code);if(at<0)selected.push(code);else selected.splice(at,1);}};
  const ui=harness(props,{status:'ready',tasks:[task(),task({id:1002,code:'B142',title:'第二任务'})]});ui.toggle(true);
  const article=()=>ui.find(n=>n.props['data-quest-id']===1001);
  article().props.onClick({button:0,target:{closest:()=>null},currentTarget:{ownerDocument:{getSelection:()=>({isCollapsed:true})}}});ui.render();
  assert.deepEqual(selected,['B141']);assert.equal(article().props['data-selected'],true);
  assert.equal(article().props.role,'checkbox');assert.equal(article().props['aria-checked'],true);
  assert(!ui.find(n=>n.type==='button'&&n.props.className==='paa-quest-select'));
  let prevented=false;article().props.onKeyDown({key:' ',repeat:false,preventDefault(){prevented=true;}});ui.render();
  assert(prevented);assert.deepEqual(selected,[]);assert.equal(ui.find(n=>n.type==='details').props.open,true);
  props.disabled=true;ui.render();assert.equal(article().props['aria-disabled'],true);assert.equal(article().props.tabIndex,-1);
  article().props.onKeyDown({key:'Enter',repeat:false,preventDefault(){}});assert.deepEqual(selected,[]);
});

test('all workbenches keep related limited and unrecognized tasks in the list',()=>{
  for(const kind of ['normal','practice','expedition']){
    const ui=harness({kind,defaultOpen:true,sauryUiEnabled:false},{status:'ready',tasks:[
      task({title:'秋刀魚祭り',code:'2611C3'}),task({id:999992,title:'新任務',code:null,description:'原文'})]});
    assert.equal(ui.all(n=>n.type==='article').length,2);assert.match(ui.text(),/秋刀魚祭り/);assert.match(ui.text(),/新任務/);
    assert(ui.find(n=>n.props['data-tooltip']==='原文'));
  }
});

test('quest magnifier exposes the original game description in all workbenches and locales',()=>{
  const {setLocale}=require('../../src/shared/i18n');
  const description='【編成】<b>艦隊</b>を編成！<br>出撃 &amp; 勝利 &#x2605;';
  try{for(const locale of ['zh-CN','zh-TW','ja-JP'])for(const kind of ['normal','expedition','practice']){
    setLocale(locale);const selected=[],ui=harness({kind,defaultOpen:true,selectedQuests:selected,onToggleQuest:code=>selected.push(code)},
      {status:'ready',tasks:[task({description})]});
    const title=ui.find(n=>n.type==='h4'),card=ui.find(n=>n.type==='article');
    assert.equal(title.props['data-tooltip'],undefined);
    const icon=ui.find(n=>n.props['data-quest-description']);assert.equal(icon.children[0].type,'svg');
    assert.equal(icon.props['aria-label'],locale==='ja-JP'?'任務の原文':locale==='zh-TW'?'任務原文':'任务原文');
    assert.equal(icon.props['data-tooltip'],'【編成】艦隊を編成！\n出撃 & 勝利 ★');
    assert.equal(icon.props.tabIndex,0);assert(!ui.text().includes('艦隊を編成！'),'description stays inside the hover panel');
    const target={closest:selector=>selector==='[data-tooltip]'||selector==='[data-quest-description]'?{}:null};
    card.props.onClick({target:{closest:()=>null},currentTarget:{}});assert.deepEqual(selected,['B141']);selected.pop();
    card.props.onClick({target,currentTarget:{}});
    for(const key of ['Enter',' '])card.props.onKeyDown({key,target,preventDefault(){},repeat:false});
    assert.deepEqual(selected,[],'reading the original must not select the task');
    assert.equal(ui.find(n=>n.props.className==='paa-quest-period').props['data-tooltip'].includes('B141'),true);
  }}finally{setLocale('zh-CN');}
});

test('title hover keeps a no-period task number and uses only available game descriptions',()=>{
  const ui=harness({defaultOpen:true},{status:'ready',tasks:[task({period:'limited',description:'任務内容<br>敵艦隊を撃破！'})]});
  assert.equal(ui.find(n=>n.type==='h4').props['data-tooltip'],'任务编号：B141');
  assert.equal(ui.find(n=>n.props['data-quest-description']).props['data-tooltip'],'任務内容\n敵艦隊を撃破！');
  const missing=harness({defaultOpen:true},{status:'ready',tasks:[task({period:'weekly',description:''})]});
  assert.equal(missing.find(n=>n.type==='h4').props['data-tooltip'],undefined);
  const compact=harness({kind:'normal',selectedQuests:['B141']},{status:'ready',tasks:[task({description:'原文<br>続き'})]});
  assert(!missing.find(n=>n.props['data-quest-description']));
  assert(!compact.find(n=>n.type==='li'&&n.props['data-tooltip']));
  const name=compact.find(n=>n.props['data-quest-description']);assert.equal(name.props['data-tooltip'],'原文\n続き');
  assert.equal(name.props.tabIndex,0);
});

test('right click opens the selected task wiki menu without changing its preselection',()=>{
  for(const kind of ['normal','expedition','practice']){
    const selected=[],props={kind,defaultOpen:true,selectedQuests:selected,onToggleQuest:code=>selected.push(code)};
    const ui=harness(props,{status:'ready',tasks:[task({title:require('../../data/quests/wiki_targets.json').quests.B141.title,source:{url:'https://wikiwiki.jp/kancolle/任務/出撃任務#id-B141',crossCheckUrl:'https://zh.kcwiki.cn/wiki/任务'}})]},{openExternal:()=>{}});
    const card=ui.find(n=>n.type==='article'),anchor={getBoundingClientRect:()=>({left:10,top:20,width:200,height:100}),ownerDocument:{defaultView:{}}};
    let prevented=0,stopped=0;
    card.props.onContextMenu({currentTarget:anchor,clientX:75,clientY:85,preventDefault(){prevented++;},stopPropagation(){stopped++;}});ui.render();
    assert.equal(prevented,1);assert.equal(stopped,1);assert.deepEqual(selected,[]);
    const menu=ui.find(n=>n.props.role==='menu'),links=ui.all(n=>n.props.role==='menuitem');
    assert(menu,kind);assert.equal(links.length,2);assert.match(links[0].props.href,/^https:\/\/wikiwiki\.jp\/kancolle\/.*#id-B141$/);
    assert.equal(new URL(links[1].props.href).hash,'#B141');
    assert.equal(links[0].props.target,'_blank');assert.equal(links[1].props.rel,'noopener noreferrer');
    links[0].props.onClick({preventDefault(){}});ui.render();assert.equal(ui.find(n=>n.props.role==='menu'),undefined);assert.deepEqual(selected,[]);
  }
});

test('wiki menu uses the system browser for both links without navigating the poi window',async()=>{
  for(const kind of ['normal','expedition','practice'])for(const index of [0,1]){
    const opened=[],props={kind,defaultOpen:true,selectedQuests:[],onToggleQuest:()=>{throw Error('must not select task');}};
    const ui=harness(props,{status:'ready',tasks:[task()]},{openExternal:url=>opened.push(url)});
    const card=ui.find(n=>n.type==='article'),anchor={getBoundingClientRect:()=>({left:10,top:20,width:200,height:100}),ownerDocument:{defaultView:{}}};
    card.props.onContextMenu({currentTarget:anchor,clientX:75,clientY:85,preventDefault(){},stopPropagation(){}});ui.render();
    const link=ui.all(n=>n.props.role==='menuitem')[index];let prevented=false;
    link.props.onClick({preventDefault(){prevented=true;}});await Promise.resolve();ui.render();
    assert(prevented);assert.deepEqual(opened,[link.props.href]);assert.equal(ui.find(n=>n.props.role==='menu'),undefined);
  }
  const {openExternal}=require('../../src/ui/components/quest_wiki_links');
  assert.throws(()=>openExternal('https://wikiwiki.jp.evil.test/kancolle/',()=>{}),/Untrusted/);
  assert.throws(()=>openExternal('file:///etc/passwd',()=>{}),/Untrusted/);
});

test('task list keeps its constrained focus layout when the wiki menu is inserted',()=>{
  const ui=harness({kind:'normal',defaultOpen:true},{status:'ready',tasks:[task()]});
  const card=ui.find(n=>n.type==='article'),anchor={getBoundingClientRect:()=>({left:10,top:20,width:200,height:100}),ownerDocument:{defaultView:{}}};
  card.props.onContextMenu({currentTarget:anchor,clientX:75,clientY:85,preventDefault(){},stopPropagation(){}});ui.render();
  const section=ui.find(n=>n.type==='section'&&n.props.className==='paa-quest-section');
  const content=section.children.find(n=>n?.props?.className==='paa-quest-content paa-quest-main-content');
  assert(content);assert.equal(section.children.at(-1).props.role,'menu');
  const styles=require('../../src/ui/components/quest_section_styles');
  assert.match(styles,/>\.paa-quest-main-content:not\(\[hidden\]\)\{display:flex;flex:1;/);
});

test('reward equipment attributes resolve by master id or original name without pretending consumables are equipment',()=>{
  const equipment={api_name:'试制飞机',api_type:[0,0,7,8],api_houg:2,api_tyku:5,api_saku:3};
  const state={const:{$equips:{35:equipment,36:{api_name:'尚未同步属性'}}}},rewards={resources:[],fixed:[{kind:12,id:35,name:'试制飞机',level:3,count:1},
    {name:'试制飞机',count:1},{kind:13,id:35,name:'试制飞机',count:1},{kind:12,id:999,name:'装备 #999',count:1},
    {kind:12,id:36,name:'尚未同步属性',count:1}],choices:[],reference:true,shipBonus:false};
  for(const kind of ['normal','expedition','practice']){
    const ui=harness({kind,state,defaultOpen:true},{status:'ready',tasks:[task({rewards})]});
    const items=ui.all(n=>n.props.className==='paa-overview-reward-item');assert.equal(items.length,5,kind);
    for(const row of items.slice(0,2)){const content=JSON.parse(row.props['data-tooltip-content']);assert.equal(content.kind,'equipment');assert.equal(content.equipmentTypeId,7);
      assert.equal(content.equipmentMasterId,35);
      assert(content.sections[0].rows.flat().includes('火力'));assert(content.sections[0].rows.flat().includes('+5'));assert.equal(row.props.tabIndex,0);}
    assert.match(items[0].props['data-tooltip'],/★3/);assert.equal(JSON.parse(items[2].props['data-tooltip-content']).kind,'reward-item');
    assert.match(items[3].props['data-tooltip'],/装备类型：待确认/);
    assert.deepEqual(JSON.parse(items[3].props['data-tooltip-content']).notes,['装备属性资料待同步']);
    assert.deepEqual(JSON.parse(items[4].props['data-tooltip-content']).notes,['装备属性资料待同步']);
  }
});

test('task reward items have inventory tooltips alongside equipment on all workbenches',()=>{
  const state={info:{resources:[0,0,0,0,0,25,40,0],useitems:{59:{api_count:3}}},const:{$equips:{},$useitems:{59:{api_name:'給糧艦「伊良湖」'}}}};
  const rewards={resources:[],fixed:[{kind:13,id:1,name:'高速修复材',count:1},{name:'伊良湖',count:1},{name:'间宫',count:1}],choices:[[{name:'开发资材',count:2},{name:'南瓜',count:2}]],reference:true,shipBonus:false};
  for(const kind of ['normal','expedition','practice']){
    const ui=harness({kind,state,defaultOpen:true},{status:'ready',tasks:[task({rewards})]});
    const items=ui.all(n=>n.props.className==='paa-overview-reward-item');
    assert.deepEqual(items.map(row=>JSON.parse(row.props['data-tooltip-content']).rewardItemId),[1,59,54,3,96]);
    assert(items.every(row=>row.props.tabIndex===0));
    assert(items.every(row=>row.children.some(child=>typeof child?.type==='function'&&child.props.itemId)),'every known item uses its mapped icon');
  }
});

test('saury rewards show item icons, inventory tooltips and ship portraits in every locale',()=>{
  const {setLocale}=require('../../src/shared/i18n'),catalog=require('../fixtures/quests/2026-saury-rewards.json').quests;
  const {rewards}=require('../../src/domain/quests/quest_overview');
  const state={info:{useitems:{64:{api_count:2},104:{api_count:10}}},const:{$equips:{},$useitems:{}}};
  const data=rewards({api_no:866},state,{code:'2611B1'});
  const expected={'zh-CN':['补强增设','工厂资源'],'zh-TW':['補強增設','工廠資源'],'ja-JP':['補強増設','工廠資源']};
  try{for(const [locale,labels] of Object.entries(expected)){setLocale(locale);
    for(const kind of ['normal','expedition','practice']){
      const ui=harness({kind,state,defaultOpen:true},{status:'ready',tasks:[task({rewards:data})]});
      const rows=ui.all(n=>n.props.className==='paa-overview-reward-item');
      for(const [index,id] of [[0,64],[5,104]]){
        assert.equal(JSON.parse(rows[index].props['data-tooltip-content']).rewardItemId,id);
        assert(rows[index].children.some(child=>typeof child?.type==='function'&&child.props.itemId===id));
      }
      for(const index of [1,4])assert(rows[index].children.some(child=>child?.props?.className==='paa-reward-ship-icon'));
      for(const label of labels)assert(ui.text().includes(label),`${locale} ${label}`);
    }
  }}finally{setLocale('zh-CN');}
  const React={createElement:(type,props,...children)=>({type,props:props||{},children:children.flat()})};
  const render=require('../../src/ui/components/quest_rewards')(React,{resolveShipPortrait:(_state,id)=>`test:${id}`});
  const tree=render({rewards:data},state,()=>null),walk=node=>!node||typeof node!=='object'?[]:[node,...(node.children||[]).flatMap(walk)];
  assert.deepEqual(walk(tree).filter(node=>node.type==='img'&&String(node.props.src).startsWith('test:')).map(node=>node.props.src),['test:895','test:182']);
  assert(catalog['2611B2'].choices.flat().some(item=>item.id===1053&&item.kind===11));
});

test('2611B3 displays the catapult as a use item with icon and inventory tooltip',()=>{
  const {rewards}=require('../../src/domain/quests/quest_overview');
  const state={info:{useitems:{65:{api_count:3}}},const:{$equips:{},$useitems:{65:{api_name:'試製甲板カタパルト'}}}};
  const data=rewards({api_no:868},state,{code:'2611B3'});
  for(const kind of ['normal','expedition','practice']){
    const ui=harness({kind,state,defaultOpen:true},{status:'ready',tasks:[task({rewards:data})]});
    const item=ui.all(node=>node.props.className==='paa-overview-reward-item').find(row=>row.props['data-tooltip']==='试制甲板弹射器');
    assert(item);assert.equal(JSON.parse(item.props['data-tooltip-content']).rewardItemId,65);
    const icon=item.children.find(child=>typeof child?.type==='function'&&child.props.itemId===65);
    assert(icon);assert.match(require('../../src/ui/components/resource_icon').resourceSource(icon.props.name,65),/items\/65\.png$/);
    assert.equal(require('../../src/ui/models/reward_inventory').rewardOwnedCount(state,65),3);
  }
});

test('every catalog use-item reward resolves to a packaged icon or a non-inventory reward',()=>{
  const {rewards}=require('../../src/domain/quests/quest_overview'),fs=require('node:fs'),{fileURLToPath}=require('node:url');
  const {resourceSource}=require('../../src/ui/components/resource_icon');
  const base='../../data/quests/',files=['rewards.json','factory-rewards.json','other.json','other-manual.json',
    ...fs.readdirSync(require('node:path').join(__dirname,base,'limited')).filter(name=>name.endsWith('-rewards.json')).map(name=>'limited/'+name)];
  const seen=new Set();
  for(const file of files){
    const db=require(base+file);
    for(const row of Object.values(db.entries||db.quests)){
      const source=row.rewards||row;
      for(const raw of [...source.fixed||[],...(source.choices||[]).flat()]){
        const item=rewards({api_select_rewards:[[raw]]},{}).choices[0][0];
        if(item.rewardType){assert(['ranking','capacity'].includes(item.rewardType));continue;}
        if(item.kind!==13||item.equipmentMasterId)continue;
        if(seen.has(item.id))continue;
        seen.add(item.id);
        const icon=resourceSource(item.name,item.id);
        assert(icon&&fs.existsSync(fileURLToPath(icon)),file+' '+item.id);
      }
    }
  }
  for(const id of [75,77,94,104,105])assert(seen.has(id));
});

test('name-only and API armament rewards agree across locales, without confusing gun, air and general materials',()=>{
  const {setLocale}=require('../../src/shared/i18n'),{rewards}=require('../../src/domain/quests/quest_overview');
  const state={const:{$equips:{},$useitems:{}},info:{useitems:{94:{api_count:7}}}};
  const data=rewards({api_select_rewards:[[{api_kind:13,api_mst_id:94,api_count:2},
    {name:'新型兵装资材',count:3},{name:'新型火炮兵装资材',count:1},{name:'新型航空兵裝資材',count:1}]]},state);
  try{for(const [locale,label] of [['zh-CN','新型兵装资材'],['zh-TW','新型兵裝資材'],['ja-JP','新型兵装資材']]){
    setLocale(locale);
    for(const kind of ['normal','expedition','practice']){
      const ui=harness({kind,state,defaultOpen:true},{status:'ready',tasks:[task({rewards:data})]});
      const rows=ui.all(n=>n.props.className==='paa-overview-reward-item');
      assert.deepEqual(rows.map(n=>JSON.parse(n.props['data-tooltip-content']).rewardItemId),[94,94,75,77]);
      assert.deepEqual(rows.slice(0,2).map(n=>n.props['data-tooltip']),[label,label]);
    }
  }}finally{setLocale('zh-CN');}
});

test('quest consumables stored as equipment use the correct inventory and icon, even with no equipment masters',()=>{
  const {rewards}=require('../../src/domain/quests/quest_overview');
  const {rewardOwnedCount}=require('../../src/ui/models/reward_inventory');
  const state={const:{$equips:{}},info:{useitems:{},equips:{}}};
  const pairs=[[50,42],[51,43],[66,145],[67,146],[69,150],[76,241]];
  const data=rewards({api_select_rewards:[pairs.map(([id])=>({api_kind:13,api_mst_id:id,api_count:1}))]},state);
  const ui=harness({kind:'normal',state,defaultOpen:true},{status:'ready',tasks:[task({rewards:data})]});
  const rows=ui.all(n=>n.props.className==='paa-overview-reward-item');
  for(const [index,[id,master]] of pairs.entries()){
    const row=rows[index];assert.equal(JSON.parse(row.props['data-tooltip-content']).equipmentMasterId,master);
    assert(row.children.some(n=>n?.type==='img'&&n.props.src));
    state.info.useitems[id]={api_count:99};state.info.equips[index]={api_slotitem_id:master};
    assert.equal(rewardOwnedCount(state,id),1);
    assert.equal(rewardOwnedCount({info:{useitems:{}}},id),null);
  }
});

test('saury goal displays the live inventory rather than quest progress on related task cards',()=>{
  const {setLocale}=require('../../src/shared/i18n'),goal={kind:'sauryInventory',quantity:8,label:'持有秋刀鱼 8 条（领取不消耗）'};
  const state={info:{useitems:{68:{api_count:5}}},const:{$equips:{},$useitems:{68:{api_name:'秋刀魚'}}}};
  try{for(const locale of ['zh-CN','zh-TW','ja-JP']){setLocale(locale);
    for(const kind of ['normal','expedition','practice']){
      const ui=harness({kind,state,defaultOpen:true},{status:'ready',tasks:[task({goals:[goal]})]});
      const progress=()=>ui.find(n=>n.props.className==='paa-quest-goal-progress');
      assert.equal(progress().children[0],'5 / 8');assert.equal(progress().props['data-progress'],'partial');
      state.info.useitems[68].api_count=12;ui.render();assert.equal(progress().children[0],'12 / 8');assert.equal(progress().props['data-complete'],true);
      state.info.useitems[68].api_count=0;ui.render();assert.equal(progress().children[0],'0 / 8');
      delete state.info.useitems;ui.render();assert.equal(progress().children[0],'— / 8');
      state.info.useitems={68:{api_count:5}};
    }
  }}finally{setLocale('zh-CN');}
});

test('special rewards use localized amounts and the correct inventory on every workbench',()=>{
  const {setLocale}=require('../../src/shared/i18n');
  const {equipmentOwnedCount}=require('../../src/ui/components/tooltip');
  const {rewardOwnedCount}=require('../../src/ui/models/reward_inventory');
  const state={info:{resources:[0,0,0,0,8],equips:{1:{api_slotitem_id:42},2:{api_slotitem_id:42},3:{api_slotitem_id:10}}},
    const:{$equips:{42:{api_id:42,api_name:'応急修理要員',api_type:[0,0,14,14],api_houg:0}}}};
  const fixed=[{name:'高速建造材',count:3,kind:13,id:2},{name:'应急修理人员',count:1,kind:13,id:50,equipmentMasterId:42,iconType:14},
    {name:'战果',count:800,rewardType:'ranking'},{name:'装备栏位',count:12,rewardType:'capacity'}];
  const labels={'zh-CN':['高速建造材','应急修理人员','战果 +800','装备栏位 +12'],
    'zh-TW':['高速建造材','應急修理人員','戰果 +800','裝備欄位 +12'],
    'ja-JP':['高速建造材','応急修理要員','戦果 +800','装備枠 +12']};
  try{for(const [locale,expected] of Object.entries(labels)){setLocale(locale);
    for(const kind of ['normal','expedition','practice']){
      const ui=harness({kind,state,defaultOpen:true},{status:'ready',tasks:[task({rewards:{resources:[],fixed,choices:[],reference:true}})]});
      const rows=ui.all(n=>n.props.className==='paa-overview-reward-item');
      for(const label of expected)assert(ui.text().includes(label),`${locale} ${kind} ${label}`);
      assert.equal(JSON.parse(rows[0].props['data-tooltip-content']).rewardItemId,2);
      assert.equal(JSON.parse(rows[1].props['data-tooltip-content']).equipmentMasterId,42);
      assert(rows[1].children.some(child=>child?.type==='img'&&child.props.src));
      for(const row of rows.slice(2)){assert.equal(row.props['data-tooltip-content'],undefined);assert(row.children.some(child=>child?.type==='svg'));}
    }
  }}finally{setLocale('zh-CN');}
  assert.equal(rewardOwnedCount(state,2),8);assert.equal(equipmentOwnedCount(state,42),2);
  assert.equal(equipmentOwnedCount({info:{}},42),null);
});

test('wiki links reject untrusted metadata and search with the original task title',()=>{
  const {links}=require('../../src/ui/components/quest_wiki_links');
  const result=links({title:'fallback',gameTitle:'特務「艦隊」&任務',source:{url:'https://wikiwiki.jp.evil.test/kancolle/x',crossCheckUrl:'javascript:alert(1)'}});
  assert.equal(new URL(result.japanese).hostname,'wikiwiki.jp');assert.equal(new URL(result.chinese).hostname,'zh.kcwiki.cn');
  assert.equal(new URL(result.japanese).searchParams.get('word'),'特務「艦隊」&任務');
  assert.equal(new URL(result.chinese).searchParams.get('search'),'特務「艦隊」&任務');
  assert.match(links({title:'任务',source:{url:'https://wikiwiki.jp/kancolle/任務/演習任務'}}).japanese,/#:~:text=/);
});

test('Chinese wiki task links use verified IDs, including practice and differently numbered event quests',()=>{
  const {links}=require('../../src/ui/components/quest_wiki_links');
  const targets=require('../../data/quests/wiki_targets.json').quests;
  const normal=new URL(links({code:'B141',title:targets.B141.title}).chinese);
  assert.equal(decodeURIComponent(normal.pathname),'/wiki/任务');assert.equal(normal.hash,'#B141');
  const practice=new URL(links({code:'P301',title:targets.P301.title,source:{url:'https://wikiwiki.jp/kancolle/任務/演習任務#id-C1'}}).chinese);
  assert.equal(practice.hash,'#C1');
  const event=new URL(links({code:'2610B2',title:targets['2610B2'].title}).chinese);
  assert.equal(decodeURIComponent(event.pathname),'/wiki/任务/期间限定任务');assert.equal(event.hash,'#2610Bw1');
  assert.equal(new URL(links({code:'2610B3',title:targets['2610B3'].title}).chinese).hash,'#2610B2');
  for(const [code,target] of Object.entries(targets)){
    const url=new URL(links({code,title:target.title}).chinese);assert.equal(url.hash,`#${target.anchor}`,code);
    assert.equal(new URL(links({code,title:'完全不同的任务'}).chinese).searchParams.get('search'),'完全不同的任务',code);
  }
  const unknown=new URL(links({code:'P-unknown-123',id:123,title:'未知任务'}).chinese);
  assert.equal(unknown.searchParams.get('search'),'未知任务');
  const newEvent=new URL(links({code:'2710B2',title:'新任务'}).chinese);
  assert.equal(newEvent.searchParams.get('search'),'新任务');
});

test('keyboard context menu opens without toggling the task and localizes the choices',()=>{
  const i18n=require('../../src/shared/i18n'),selected=[];
  try{
    for(const [locale,expected] of [['zh-CN','日文 Wiki'],['ja-JP','日本語 Wiki'],['zh-TW','日文 Wiki']]){
      i18n.setLocale(locale);
      const ui=harness({defaultOpen:true,onToggleQuest:code=>selected.push(code)},{status:'ready',tasks:[task()]});
      const anchor={getBoundingClientRect:()=>({left:10,top:20,width:100,height:50}),ownerDocument:{defaultView:{}}};
      let prevented=false;ui.find(n=>n.type==='article').props.onKeyDown({key:'F10',shiftKey:true,target:{closest:()=>null},currentTarget:anchor,
        preventDefault(){prevented=true;},stopPropagation(){}});ui.render();
      assert(prevented);assert.match(ui.text(),new RegExp(expected));assert.equal(ui.all(n=>n.props.role==='menuitem').length,2);
    }
    assert.deepEqual(selected,[]);
  }finally{i18n.setLocale('zh-CN');}
});

test('read-only related tasks use the same cards without selection or invented fleet checks',()=>{
  let selected=0;
  const props={kind:'practice',readOnly:true,onToggleQuest:()=>selected++};
  const ui=harness(props,{status:'ready',tasks:[task({checks:[{label:'不应显示的要求',status:'met'}],goals:[{label:'演習で勝利'}]})]});
  ui.toggle(true);
  const card=ui.find(n=>n.type==='article');
  assert(card);assert.equal(card.props.role,undefined);assert.equal(card.props.onClick,undefined);assert.equal(card.props.onKeyDown,undefined);
  assert.equal(card.props.style.cursor,'default');
  assert.match(ui.text(),/演習で勝利/);assert.match(ui.text(),/进行中/);
  assert.doesNotMatch(ui.text(),/编成条件|不应显示的要求|补全时/);assert.equal(selected,0);
});

test('all related-task pages display observed resources and fixed/selectable rewards',()=>{
  const definition=require('../../data/quests/requirements.json').quests.find(q=>q.code==='B27');
  const id=definition.ids[0],live={api_no:id,api_category:2,api_title:definition.title,api_state:2,
    api_get_material:[300,0,100,0],api_select_rewards:[[{api_kind:12,api_mst_id:35,api_count:2}]]};
  const state={questState:{known:true,tasks:[live]},const:{$equips:{35:{api_name:'测试选项'},103:{api_name:'测试固定装备'}}}};
  for(const kind of ['normal','expedition','practice']){
    const ui=harness({kind,state,defaultOpen:true},{status:'ready',tasks:[task({id,code:'B27',title:definition.title})]});
    assert(ui.find(n=>n.props['aria-label']==='燃料 300'),kind);assert(ui.find(n=>n.props['aria-label']==='钢材 100'),kind);
    assert.match(ui.text(),/测试固定装备/);assert.match(ui.text(),/固定报酬/);assert.doesNotMatch(ui.text(),/固定报酬 · 参考/);
    assert.match(ui.text(),/测试选项/);assert.match(ui.text(),/任选其一/);
    assert.doesNotMatch(ui.text(),/任选其一 · 参考/,kind+' uses game-provided choices');
    const card=ui.find(n=>n.type==='article'),order=card.children.map(child=>child?.props?.className);
    assert(order.indexOf('paa-quest-requirements')<order.indexOf('paa-quest-goals'),kind+' presents fleet conditions first');
    assert(order.indexOf('paa-quest-goals')<order.indexOf('paa-overview-rewards'),kind+' presents rewards last');
  }
});

test('task rewards stay visible without a disclosure before and after task selection',()=>{
  const selected=[],definition=require('../../data/quests/requirements.json').quests.find(q=>q.code==='B27'),id=definition.ids[0];
  const live={api_no:id,api_category:2,api_title:definition.title,api_state:2,api_get_material:[0,0,0,0],
    api_select_rewards:[[{api_kind:13,api_mst_id:3,api_count:2}]]};
  const state={questState:{known:true,tasks:[live]}};
  const ui=harness({kind:'normal',state,defaultOpen:true,onToggleQuest:code=>selected.push(code)},
    {status:'ready',tasks:[task({id,code:'B27',title:definition.title})]});
  const card=()=>ui.find(n=>n.type==='article');
  assert.equal(ui.find(n=>n.props.className==='paa-overview-reward-toggle'),undefined);
  assert.match(ui.text(),/开发资材/);
  card().props.onKeyDown({key:'Enter',repeat:false,preventDefault(){}});ui.render();
  assert.deepEqual(selected,['B27']);assert.match(ui.text(),/开发资材/);
});

test('each map objective shows its own observed progress and navigates independently',()=>{
  const visits=[],selected=[];
  const goal={kind:'bossWin',map:'1-5',rankMin:'S',key:'goal-one',count:3,label:'1-5 Boss S胜 3次',relatedToCurrent:true};
  const ui=harness({kind:'normal',defaultOpen:true,onNavigateQuest:x=>visits.push(x),onToggleQuest:x=>selected.push(x)},
    {status:'ready',tasks:[task({fleetRequirements:['旗舰：夕張改二 ≥1艘'],goals:[goal]})]},
    {getController:()=>({getQuestGoalProgressForTasks:()=>new Map([['1001:goal-one',1]])})});
  const card=ui.find(n=>n.type==='article'),order=card.children.map(n=>n?.props?.className);
  assert(order.indexOf('paa-quest-requirements')<order.indexOf('paa-quest-goals'));
  assert(order.indexOf('paa-quest-goals')<order.indexOf('paa-overview-rewards'));
  assert.equal(ui.find(n=>n.props.className==='paa-quest-goal-progress').children[0],'1 / 3');
  ui.find(n=>n.props.className==='paa-quest-goal-link').props.onClick();
  assert.equal(visits[0].area,'1-5');assert.equal(visits[0].code,'B141');assert.deepEqual(selected,[]);
});
test('goal controls navigate independently while progress and row whitespace toggle preselection',()=>{
  for(const goal of [
    {kind:'bossWin',map:'1-5',label:'1-5 Boss S胜 3次',rankMin:'S',key:'one',count:3,relatedToCurrent:true},
    {kind:'sortie',anyTargets:[{map:'2-1'},{map:'2-2'}],label:'2-1／2-2 出击 3次',rankMin:'B',key:'one',count:3,relatedToCurrent:true}
  ]){
    const selected=[],visits=[],props={kind:'normal',defaultOpen:true,selectedQuests:selected,
      onNavigateQuest:value=>visits.push(value),onToggleQuest:code=>{const i=selected.indexOf(code);if(i<0)selected.push(code);else selected.splice(i,1);}};
    const ui=harness(props,{status:'ready',tasks:[task({goals:[goal]})]},
      {getController:()=>({getQuestGoalProgressForTasks:()=>new Map([['1001:one',1]])})});
    const row=()=>ui.find(n=>n.type==='ul'&&n.props['aria-label']==='任务行动目标').children[0];
    const links=()=>ui.all(n=>n.props.className==='paa-quest-goal-link');
    const clickCard=target=>ui.find(n=>n.type==='article').props.onClick({button:0,
      target:{node:target,closest:selector=>target.type==='button'&&selector==='button,a'?target:null},
      currentTarget:{ownerDocument:{getSelection:()=>({isCollapsed:true})}}});
    assert.equal(links().length,goal.anyTargets?2:1);
    assert(links().every(link=>link.type==='button'&&link.props.type==='button'));
    const progress=ui.find(n=>n.props.className==='paa-quest-goal-progress');
    assert.equal(row().children[1],progress);assert.equal(progress.children[0],'1 / 3');
    assert.equal(progress.props['aria-label'],'已观察目标进度至少 1/3');
    for(const link of links()){
      link.props.onClick();clickCard(link);ui.render();
      assert.deepEqual(selected,[],'a button click bubbling to the card must not select it');
      for(const key of ['Enter',' '])ui.find(n=>n.type==='article').props.onKeyDown({key,target:{closest:selector=>selector==='button,a,input,select,textarea,summary'?{}:null},preventDefault(){assert.fail('button keyboard input belongs to the button');}});
      assert.deepEqual(selected,[]);
    }
    assert.deepEqual(visits.map(value=>value.area),goal.anyTargets?['2-1','2-2']:['1-5']);
    assert(visits.every(value=>value.code==='B141'));
    clickCard(progress);ui.render();assert.deepEqual(selected,['B141'],'clicking progress bubbles to select');
    assert.equal(ui.find(n=>n.type==='article').props['aria-checked'],true);
    clickCard(row());ui.render();assert.deepEqual(selected,[],'clicking row whitespace bubbles to deselect');
    for(const key of ['Enter',' ']){
      let prevented=false;ui.find(n=>n.type==='article').props.onKeyDown({key,repeat:false,target:{closest:()=>null},preventDefault(){prevented=true;}});ui.render();
      assert(prevented);assert.deepEqual(selected,key==='Enter'?['B141']:[]);
    }
    assert.deepEqual(selected,[],'navigating and toggling preserve the expected selection');
  }
});

test('real multi-map task destinations use localized action text without changing full goals',()=>{
  const i18n=require('../../src/shared/i18n'),definition=require('../../data/quests/requirements.json').quests.find(q=>q.code==='Bd7');
  const state={questState:{known:true,tasks:[{api_no:definition.ids[0],api_title:definition.title,api_state:2}]}};
  const related=require('../../src/domain/quests/quest_requirements').listRelatedQuests({state,mapId:'2-2'});
  const realTask=related.tasks.find(q=>q.code==='Bd7');assert(realTask);
  assert.equal(definition.goals[0].rankMin,'B');assert.equal(realTask.goals[0].rankMin,'B');
  try{for(const [locale,expected,fallback] of [['zh-CN','2-2 B胜以上','前往 2-2'],['zh-TW','2-2 B勝以上','前往 2-2'],['ja-JP','2-2 B勝以上','2-2へ移動']]){
    i18n.setLocale(locale);const visits=[],ui=harness({kind:'normal',state,defaultOpen:true,onNavigateQuest:value=>visits.push(value)},related);
    const links=ui.all(n=>n.props.className==='paa-quest-goal-link'),text=node=>node&&typeof node==='object'?node.children.map(text).join(''):String(node??'');
    assert.equal(links.length,5);assert.equal(text(links[1]),expected);assert.equal(links[1].type,'button');assert.equal(links[1].props.type,'button');
    assert.equal(links[1].props['aria-label']??text(links[1]),expected);
    links[1].props.onClick();assert.equal(visits[0].area,'2-2');assert.equal(visits[0].code,'Bd7');
    const single=harness({kind:'normal',defaultOpen:true,onNavigateQuest:()=>{}},{status:'ready',tasks:[task({goals:[{map:'2-2',label:'2-2',count:1,relatedToCurrent:true}]})]});
    assert.equal(text(single.find(n=>n.props.className==='paa-quest-goal-link')),fallback);
    if(locale==='zh-CN'){
      const singleVisits=[],singleWin=harness({kind:'normal',defaultOpen:true,onNavigateQuest:value=>singleVisits.push(value)},
        {status:'ready',tasks:[task({goals:[{kind:'bossWin',map:'2-2',rankMin:'win',label:'2-2',count:1,relatedToCurrent:true}]})]});
      const button=singleWin.find(n=>n.props.className==='paa-quest-goal-link');
      assert.equal(text(button),'2-2 胜利');assert.equal(button.type,'button');assert.equal(button.props.type,'button');
      assert.equal(button.props['aria-label']??text(button),'2-2 胜利');button.props.onClick();
      assert.equal(singleVisits[0].area,'2-2');assert.equal(singleVisits[0].code,'B141');
    }
    const staticGoal=harness({kind:'normal',defaultOpen:true},{status:'ready',tasks:[task({goals:[{map:'2-2',label:'2-2',count:1,relatedToCurrent:true}]})]});
    assert.equal(text(staticGoal.find(n=>n.props.className==='paa-quest-goal-text')),'2-2');
    const full=harness({kind:'normal',defaultOpen:true,onNavigateQuest:()=>{}},{status:'ready',tasks:[task({goals:[{kind:'bossWin',map:'2-2',rankMin:'S',label:'2-2 Boss S胜 1次',count:1,relatedToCurrent:true}]})]});
    const label=text(full.find(n=>n.props.className==='paa-quest-goal-link'));assert(label.includes('2-2'));assert(!label.includes(expected));
  }}finally{i18n.setLocale('zh-CN');}
});

test('unavailable or disabled quest goals and cards cannot be preselected',()=>{
  for(const overrides of [{disabled:true},{questState:{known:false,complete:false}},{codeMissing:true}]){
    const selected=[],visits=[],props={kind:'normal',defaultOpen:true,onToggleQuest:code=>selected.push(code),onNavigateQuest:value=>visits.push(value),...overrides};
    const ui=harness(props,{status:'ready',tasks:[task({code:overrides.codeMissing?'': 'B141',goals:[{kind:'bossWin',map:'1-5',label:'1-5 Boss S胜 1次',count:1,relatedToCurrent:true}]})]});
    const card=ui.find(n=>n.type==='article'),link=ui.find(n=>n.props.className==='paa-quest-goal-link');
    assert.equal(card.props['aria-disabled'],true);assert.equal(card.props.tabIndex,-1);assert.equal(link.props.disabled,true);
    card.props.onClick({target:{closest:()=>null},currentTarget:{ownerDocument:{getSelection:()=>({isCollapsed:true})}}});
    for(const key of ['Enter',' '])card.props.onKeyDown({key,repeat:false,target:{closest:()=>null},preventDefault(){}});
    assert.deepEqual(selected,[]);assert.deepEqual(visits,[]);
  }
});

test('related objectives use none, partial and complete progress states in every page and language',()=>{
  const {setLocale}=require('../../src/shared/i18n');
  try{for(const locale of ['zh-CN','zh-TW','ja-JP'])for(const kind of ['normal','expedition','practice']){
    setLocale(locale);let observed=0;
    const goal={key:'goal-one',count:3,label:'任务目标',relatedToCurrent:true};
    const ui=harness({kind,defaultOpen:true},{status:'ready',tasks:[task({goals:[goal]})]},
      {getController:()=>({getQuestGoalProgressForTasks:()=>new Map([['1001:goal-one',observed]])})});
    for(const [value,expected] of [[0,'none'],[1,'partial'],[3,'complete']]){
      observed=value;ui.render();const progress=ui.find(n=>n.props.className==='paa-quest-goal-progress');
      assert.equal(progress.props['data-progress'],expected,`${locale} ${kind} ${value}`);
      assert.equal(progress.props.title,undefined);assert.equal(progress.props['data-tooltip'],undefined);
      assert.equal(progress.children[0],`${value} / 3`);
    }
  }}finally{setLocale('zh-CN');}
});

test('choice labels stay concise even for locally sourced reward groups',()=>{
  const rewards={resources:[],fixed:[],choices:[[{name:'装备甲',count:1}],[{name:'装备乙',count:1}]],reference:true,choicesFromGame:false};
  const ui=harness({kind:'normal',defaultOpen:true},{status:'ready',tasks:[task({rewards})]});
  const labels=ui.all(n=>n.props.className==='paa-overview-reward-choice').map(n=>n.children[0].children[0]);
  assert.deepEqual(labels,['任选其一 1','任选其一 2']);
});

test('missing and zero resource data stay distinct in related task rewards',()=>{
  for(const [data,expected] of [[undefined,'资源报酬待同步'],[[0,0,0,0],'无资源报酬']]){
    const live={api_no:1001,api_state:2,...(data?{api_get_material:data}:{})};
    const ui=harness({kind:'normal',state:{questState:{known:true,tasks:[live]}},defaultOpen:true},{status:'ready',tasks:[task()]});
    assert.match(ui.text(),new RegExp(expected));
  }
});

test('confirmed resource-only rewards omit the unknown-other-rewards message',()=>{
  for(const kind of ['normal','expedition','practice']){
    const known={resources:[{name:'燃料',amount:100}],fixed:[],choices:[],reference:true,shipBonus:false};
    const ui=harness({kind,defaultOpen:true},{status:'ready',tasks:[task({rewards:known})]});
    assert(ui.find(n=>n.props['aria-label']==='燃料 100'));
    assert.doesNotMatch(ui.text(),/其他报酬以游戏为准/,kind);
    assert.equal(ui.find(n=>n.props.className==='paa-overview-reward-details'),undefined);
    const unknown=harness({kind,defaultOpen:true},{status:'ready',tasks:[task({rewards:{...known,reference:false}})]});
    assert.match(unknown.text(),/其他报酬以游戏为准/,kind);
  }
});

test('controlled disclosure restores its externally saved open state',()=>{
  const props={kind:'practice',readOnly:true,open:false,onOpenChange:value=>{props.open=value;}};
  const ui=harness(props,{status:'ready',tasks:[task()]});
  assert.equal(ui.find(n=>n.type==='details').props.open,false);
  props.open=true;ui.render();assert.equal(ui.find(n=>n.type==='details').props.open,true);
  ui.toggle(false);assert.equal(props.open,false);assert.equal(ui.find(n=>n.type==='details').props.open,false);
});

test('an injected task list and disclosure state are used by read-only pages',()=>{
  const opened=[],inputs=[];
  const ui=harness({kind:'practice',readOnly:true,onOpenChange:value=>opened.push(value),listTasks:input=>{
    inputs.push(input);return {status:'ready',tasks:[task({goals:[{label:'演習で勝利'}]})]};
  }},{status:'unknown',tasks:[]});
  assert.equal(inputs.length,0);ui.toggle(true);assert.equal(inputs.length,1);assert.deepEqual(opened,[true]);
  assert.match(ui.text(),/演習で勝利/);assert.equal(ui.calls.length,0);
});
function cardClicks(ui){
  let forwarded=0,selection={isCollapsed:true};
  const root={ownerDocument:{getSelection:()=>selection},closest:()=>null,
    querySelector:selector=>{if(selector===':scope > details[open]')return ui.find(n=>n.type==='details').props.open?{}:null;
      assert.equal(selector,':scope > details > summary');return summary;}};
  const dispatch=(target=root,options={})=>ui.find(n=>n.props.className==='paa-quest-section').props.onClick({
    target,currentTarget:root,button:0,defaultPrevented:false,
    preventDefault(){assert.fail('Native summary behavior must not be prevented');},...options});
  const summary={closest:()=>summary,click(){
    forwarded++;ui.toggle(!ui.find(n=>n.type==='details').props.open);
    dispatch(summary); // Native click bubbles once through the parent card.
  }};
  const content={closest:()=>content};
  return {dispatch,summary,content,get forwarded(){return forwarded;},
    select(){selection={isCollapsed:false};},clearSelection(){selection={isCollapsed:true};}};
}

test('folded card whitespace opens while expanded whitespace leaves the task list open',()=>{
  const ui=harness({}, {status:'ready',tasks:[task()]}),clicks=cardClicks(ui);
  const summary=ui.find(n=>n.type==='summary');
  assert.equal(summary.props.onClick,undefined);assert.equal(summary.props.onKeyDown,undefined);
  clicks.dispatch();assert.equal(clicks.forwarded,1);assert.equal(ui.find(n=>n.type==='details').props.open,true);
  clicks.dispatch();assert.equal(clicks.forwarded,1);assert.equal(ui.find(n=>n.type==='details').props.open,true);
  clicks.summary.click();assert.equal(ui.find(n=>n.type==='details').props.open,false);
  clicks.dispatch(clicks.summary);assert.equal(clicks.forwarded,2,'A summary click must not be forwarded a second time');
  assert.equal(ui.calls.length,1);
});

test('expanded task heading reserves the clear button height with or without preselection',()=>{
  const styles=require('../../src/ui/components/quest_section_styles');
  assert.match(styles,/\.paa-quest-disclosure>summary\{[^}]*min-height:28px/);
  assert.match(styles,/\.paa-quest-clear-space\{[^}]*\bheight:28px/);
  assert.match(styles,/\.paa-quest-disclosure\[open\]>summary\{box-sizing:content-box;margin:-14px -16px -10px;padding:14px 16px 10px\}/);
  assert.match(styles,/\.paa-quest-content\{margin-top:12px/,'the list keeps its existing layout');
});

test('reading, scrolling and selecting content never collapses populated or empty task sections',()=>{
  for(const result of [{status:'ready',tasks:[task()]},{status:'ready',tasks:[]},{status:'unknown',tasks:[]}]){
    const ui=harness({},result),clicks=cardClicks(ui);ui.toggle(true);
    clicks.dispatch(clicks.content);
    clicks.dispatch({nodeType:3,parentElement:clicks.content});
    clicks.select();clicks.dispatch();
    assert.equal(clicks.forwarded,0);assert.equal(ui.find(n=>n.type==='details').props.open,true);
    clicks.clearSelection();clicks.dispatch();
    assert.equal(clicks.forwarded,0);assert.equal(ui.find(n=>n.type==='details').props.open,true);
  }
});

test('clicking folded preselected names or missing-task text opens the entire related task panel',()=>{
  for(const kind of ['normal','expedition','practice'])for(const selected of [['B141'],['missing']]){
    const ui=harness({kind,selectedQuests:selected},{status:'ready',tasks:[task()]}),clicks=cardClicks(ui);
    assert(ui.find(n=>n.props.className==='paa-quest-content paa-quest-selected-compact'));
    const compactChild={closest:()=>null};
    clicks.select();clicks.dispatch(compactChild);assert.equal(clicks.forwarded,0,'selecting text must not open the panel');
    clicks.clearSelection();clicks.dispatch({nodeType:3,parentElement:compactChild});
    assert.equal(clicks.forwarded,1,kind);assert.equal(ui.find(n=>n.type==='details').props.open,true);
    assert(!ui.find(n=>n.props.className==='paa-quest-content paa-quest-selected-compact'));
    assert.deepEqual(selected,selected[0]==='B141'?['B141']:['missing'],'opening must preserve preselection');
    clicks.dispatch(clicks.content);assert.equal(clicks.forwarded,1,'expanded content must remain independent');
  }
});

test('cancelled or secondary pointer clicks on card whitespace do not toggle it',()=>{
  const ui=harness({}, {status:'ready',tasks:[]}),clicks=cardClicks(ui);
  clicks.dispatch(undefined,{defaultPrevented:true});clicks.dispatch(undefined,{button:1});clicks.dispatch(undefined,{button:2});
  assert.equal(clicks.forwarded,0);assert.equal(ui.find(n=>n.type==='details').props.open,false);
  assert.equal(ui.calls.length,0);
});

test('related tasks show their lightweight count while folded and perform no fleet evaluation until opened',()=>{
  const props={state:{ships:{}},slots:[],deckId:1,kind:'normal',mapId:'1-5',questState:{status:'ready'}};
  const ui=harness(props,{status:'ready',tasks:[task()]});
  assert.equal(ui.find(n=>n.type==='details').props.open,false);
  assert.match(ui.text(),/^相关任务1 件/);assert(ui.find(n=>n.props.className==='paa-disclosure-cue'));assert.equal(ui.calls.length,0);assert.equal(ui.countCalls.length,1);
  props.mapId='2-5';ui.render();assert.equal(ui.calls.length,0);assert.equal(ui.countCalls.length,2);
  ui.toggle(true);assert.equal(ui.calls.length,1);
  assert.equal(ui.calls[0].mapId,'2-5');assert.equal(ui.calls[0].slots,props.slots);
  assert.equal(ui.find(n=>n.props.className==='paa-quest-count').children.join(''),'1 件');
  ui.render();assert.equal(ui.calls.length,1,'unrelated rerenders reuse the current evaluation');
  ui.toggle(false);props.slots=[{id:5,slots:[18],ex:-1}];ui.render();assert.equal(ui.calls.length,1);assert.equal(ui.countCalls.length,2,'equipment changes do not recompute the task count');
  const folded=ui.find(n=>n.props.className==='paa-quest-content paa-quest-main-content');
  assert.equal(folded.props['aria-hidden'],true);assert.equal(folded.props.inert,'');
  assert.equal(folded.children.length,0,'a closed disclosure keeps its target ID, not the hidden cards');
  ui.toggle(true);assert.equal(ui.calls.length,2);assert.equal(ui.calls[1].slots,props.slots);
});

test('folded workbenches keep selected names without hidden cards or progress reads',()=>{
  for(const kind of ['normal','expedition','practice']){
    let reads=0,progress=1;
    const tasks=[task({goals:[{key:'goal',label:'目标',count:3}]}),task({id:1002,code:'B142',title:'其他任务'})];
    const props={kind,selectedQuests:['B141'],countTasks:()=>({status:'ready',count:tasks.length})};
    const ui=harness(props,{status:'ready',tasks},{getController:()=>({getQuestGoalProgressForTasks(){reads++;return new Map([['1001:goal',progress]]);}})});
    const compact=()=>{
      assert.match(ui.text(),/2 件 · 预选 1/);assert(ui.text().includes(tasks[0].title));
      assert.equal(ui.all(n=>n.type==='article').length,0);assert(!ui.text().includes('其他任务'));
    };
    compact();assert.equal(reads,0);ui.toggle(true);assert.equal(reads,1);assert.match(ui.text(),/1 \/ 3/);
    ui.toggle(false);progress=2;props.slots=[];ui.render();ui.render();compact();assert.equal(reads,1);
    ui.toggle(true);assert.equal(reads,2);assert.match(ui.text(),/2 \/ 3/);
  }
});

test('normal selected tasks show compact names when folded and retain their order when expanded',()=>{
  const selected=['B142'],props={kind:'normal',selectedQuests:selected,slots:[],onToggleQuest:code=>{
    const at=selected.indexOf(code);if(at<0)selected.push(code);else selected.splice(at,1);},onClearQuests:()=>selected.splice(0)};
  const ui=harness(props,{status:'ready',tasks:[task(),task({id:1002,code:'B142',title:'第二任务'}),task({id:1003,code:'B143',title:'第三任务'})]});
  const compact=()=>ui.find(n=>n.props.className==='paa-quest-content paa-quest-selected-compact');
  assert.equal(ui.find(n=>n.type==='details').props.open,false);assert.equal(ui.calls.length,1);
  assert.match(ui.text(),/3 件 · 预选 1/);
  assert.deepEqual(compact().children[0].children.map(n=>n.children.at(-1)),['第二任务']);
  assert.doesNotMatch(ui.text(),/B142/,'the folded name does not show its number');
  assert.equal(ui.find(n=>n.props.id===ui.find(n=>n.type==='summary').props['aria-controls']).props.hidden,true);
  ui.toggle(true);assert(!compact());
  assert.doesNotMatch(ui.text(),/预选 1 项，补全时同时满足编成要求/,'the heading clear control replaces the extra selection row');
  assert.deepEqual(ui.all(n=>n.type==='article').map(n=>n.props['data-quest-id']),[1001,1002,1003]);
  assert.equal(ui.find(n=>n.props['data-quest-id']===1002).props['aria-checked'],true);
  assert.equal(ui.all(n=>n.props['data-quest-id']===1002).length,1);
  ui.find(n=>n.props['data-quest-id']===1001).props.onKeyDown({key:'Enter',repeat:false,preventDefault(){}});ui.render();
  ui.toggle(false);assert.deepEqual(compact().children[0].children.map(n=>n.children.at(-1)),['「夕張改二」試してみてもいいかしら？','第二任务']);
  ui.toggle(true);ui.find(n=>n.type==='button'&&n.children.includes('清除选择')).props.onClick({currentTarget:{ownerDocument:{activeElement:null}}});ui.render();
  assert.deepEqual(selected,[]);assert(!compact());
});

test('expedition selected tasks use the same compact folded summary and selectable cards',()=>{
  const selected=['B141'],props={kind:'expedition',selectedQuests:selected,slots:[],onToggleQuest:code=>selected.splice(selected.indexOf(code),1),onClearQuests:()=>selected.splice(0)};
  const ui=harness(props,{status:'ready',tasks:[task(),task({id:1002,code:'B142',title:'其他任务'})]});
  const card=()=>ui.find(n=>n.props['data-quest-id']===1001);
  assert.equal(ui.find(n=>n.type==='details').props.open,false);assert.equal(ui.calls.length,1);
  assert(ui.find(n=>n.props.className==='paa-quest-content paa-quest-selected-compact'));
  assert.equal(ui.find(n=>n.props.id===ui.find(n=>n.type==='summary').props['aria-controls']).props.hidden,true);
  assert.match(ui.text(),/2 件 · 预选 1/);
  ui.toggle(true);assert.equal(ui.all(n=>n.props['data-quest-id']===1001).length,1);assert(ui.find(n=>n.props['data-quest-id']===1002));
  assert.equal(card().props['aria-checked'],true);card().props.onKeyDown({key:'Enter',repeat:false,preventDefault(){}});ui.render();
  ui.toggle(false);assert.deepEqual(selected,[]);assert(!ui.find(n=>n.props.className==='paa-quest-content paa-quest-selected-compact'));
});

test('folded expedition count follows the selected mission without evaluating the fleet',()=>{
  const props={state:{},slots:[],deckId:2,kind:'expedition',missionId:30,questState:{status:'ready'}};
  const ui=harness(props,{status:'ready',tasks:[task()]});
  assert.equal(ui.calls.length,0);assert.equal(ui.countCalls.length,1);assert.equal(ui.countCalls[0].missionId,30);
  assert.match(ui.text(),/相关任务1 件/);
  props.slots=[{id:1,slots:[]}];ui.render();assert.equal(ui.countCalls.length,1);
  props.missionId=37;ui.render();assert.equal(ui.countCalls.length,2);assert.equal(ui.countCalls[1].missionId,37);
  ui.toggle(true);assert.equal(ui.calls[0].missionId,37);
});

test('all related task lists put ongoing tasks first without moving selected available tasks ahead',()=>{
  for(const kind of ['normal','expedition','practice']){
    const rows=[task({id:101,code:'A',state:1}),task({id:102,code:'B',state:'2'}),
      task({id:103,code:'C',state:1}),task({id:104,code:'D',state:2})];
    const ui=harness({kind,selectedQuests:['A'],onToggleQuest(){}},{status:'ready',tasks:rows});
    ui.toggle(true);
    assert.deepEqual(ui.all(n=>n.type==='article').map(n=>n.props['data-quest-id']),[102,104,101,103],kind);
    assert.deepEqual(rows.map(row=>row.id),[101,102,103,104],'do not mutate source order');
    assert.equal(ui.find(n=>n.props['data-quest-id']===101).props['aria-checked'],true);
    assert.equal(ui.all(n=>n.props.className==='paa-quest-state'&&n.props['data-status']==='active').length,2);
    ui.toggle(false);assert(ui.text().includes('预选')||ui.find(n=>n.props['data-quest-id']===101));
  }
});

test('toggling task preselection leaves card ordering unchanged',()=>{
  for(const kind of ['normal','expedition','practice']){
    const selected=['A','D','F'],rows=[task({id:101,code:'A',state:1}),task({id:102,code:'B',state:2}),
      task({id:103,code:'C',state:3}),task({id:104,code:'D',state:'2'}),task({id:105,code:'E',state:2}),
      task({id:106,code:'F',state:2}),task({id:107,code:'G',state:1})];
    const props={kind,selectedQuests:selected,onToggleQuest(code){const i=selected.indexOf(code);if(i<0)selected.push(code);else selected.splice(i,1);}};
    const ui=harness(props,{status:'ready',tasks:rows});ui.toggle(true);
    const order=()=>ui.all(n=>n.type==='article').map(n=>n.props['data-quest-id']);
    assert.deepEqual(order(),[103,102,104,105,106,101,107],kind);
    ui.find(n=>n.props['data-quest-id']===104).props.onKeyDown({key:'Enter',repeat:false,preventDefault(){}});ui.render();
    assert.deepEqual(order(),[103,102,104,105,106,101,107],'deselection does not move any card');
    ui.find(n=>n.props['data-quest-id']===102).props.onKeyDown({key:'Enter',repeat:false,preventDefault(){}});ui.render();
    assert.deepEqual(order(),[103,102,104,105,106,101,107],'selection does not move any card');
    assert.deepEqual(rows.map(row=>row.id),[101,102,103,104,105,106,107],'source order remains unchanged');
  }
});

test('all observed task states remain visible and stably sorted in every workbench and locale',()=>{
  const {setLocale}=require('../../src/shared/i18n');
  try{for(const [locale,oldLabel] of [['zh-CN','仅显示进行中'],['ja-JP','進行中のみ表示'],['zh-TW','僅顯示進行中']]){
    setLocale(locale);
    for(const kind of ['normal','expedition','practice']){
      const selected=['A','C'],rows=[task({id:101,code:'A',state:1}),task({id:102,code:'B',state:'2'}),
        task({id:103,code:'C',state:3}),task({id:104,code:'D',state:'3'}),task({id:105,code:'E',state:1}),
        task({id:106,code:'F',state:2}),task({id:107,code:'G',state:0})];
      const ui=harness({kind,defaultOpen:true,selectedQuests:selected,onToggleQuest(){}},{status:'ready',tasks:rows});
      const order=()=>ui.all(n=>n.type==='article').map(n=>n.props['data-quest-id']);
      assert.deepEqual(order(),[103,104,102,106,101,105],`${locale} ${kind}`);
      assert.deepEqual(rows.map(row=>row.id),[101,102,103,104,105,106,107]);
      assert(!ui.text().includes(oldLabel));
      assert.equal(ui.find(n=>n.props.className==='paa-quest-active-filter'),undefined);
      assert.equal(ui.find(n=>n.type==='input'&&n.props.type==='checkbox'),undefined);
      assert.equal(ui.find(n=>n.props['data-quest-id']===101).props['aria-checked'],true);
      assert.equal(ui.find(n=>n.props['data-quest-id']===103).props['aria-checked'],true);
      ui.toggle(false);ui.toggle(true);
      assert.deepEqual(order(),[103,104,102,106,101,105]);assert.deepEqual(selected,['A','C']);
    }
  }}finally{setLocale('zh-CN');}
});

test('independent clear control keeps disclosure state and all task statuses in every locale and workbench',()=>{
  const {setLocale}=require('../../src/shared/i18n');
  try{for(const [locale,label] of [['zh-CN','清除选择'],['zh-TW','清除選擇'],['ja-JP','選択をクリア']]){
    setLocale(locale);
    for(const kind of ['normal','expedition','practice'])for(const initiallyOpen of [false,true]){
      const selected=['A','C'],changes=[],rows=[task({id:101,code:'A',state:1}),task({id:102,code:'B',state:2}),task({id:103,code:'C',state:3})];
      const props={kind,defaultOpen:initiallyOpen,selectedQuests:selected,onOpenChange:value=>changes.push(value),onToggleQuest(){},onClearQuests(){selected.splice(0);}};
      const ui=harness(props,{status:'ready',tasks:rows});
      const clear=()=>ui.find(n=>n.type==='button'&&n.props.className==='paa-quest-clear');
      const button=clear(),summary=ui.find(n=>n.type==='summary');
      assert(button,`${locale} ${kind}`);assert.equal(button.props.type,'button');assert.equal(button.children.join(''),label);
      const descend=(node,target)=>node===target||!!node?.children?.some(child=>descend(child,target));
      assert(!descend(summary,button),'the clear button is not nested inside the native summary');
      assert.equal(button.props.disabled,false);
      const document={activeElement:null},target={ownerDocument:document,closest:selector=>selector.includes('button')?target:null};
      const clicks=cardClicks(ui);
      button.props.onClick({currentTarget:target,stopPropagation(){},preventDefault(){}});
      clicks.dispatch(target);ui.render();
      assert.equal(clicks.forwarded,0,'the clear click bubbling to the card never opens the disclosure');
      assert.deepEqual(selected,[]);assert.deepEqual(changes,[]);assert.equal(ui.find(n=>n.type==='details').props.open,initiallyOpen);
      if(initiallyOpen)assert.deepEqual(ui.all(n=>n.type==='article').map(n=>n.props['data-quest-id']),[103,102,101]);
    }
  }}finally{setLocale('zh-CN');}
});

test('heading reserves clear space only for a preselection and restores right-aligned count after clearing',()=>{
  const {setLocale}=require('../../src/shared/i18n'),styles=require('../../src/ui/components/quest_section_styles');
  // The expanding title pushes the count and disclosure cue to the right when there is no spacer.
  assert.match(styles,/\.paa-quest-disclosure>summary>span:first-child\{flex:1 0 auto;/);
  assert.match(styles,/\.paa-quest-clear-slot\[hidden\]\{display:none\}/);
  assert.match(styles,/\.paa \.paa-quest-clear\[hidden\]\{display:none\}/);
  try{for(const [locale,plain,preselected,label] of [
    ['zh-CN','1 件','1 件 · 预选 1','清除选择'],
    ['zh-TW','1 件','1 件 · 預選 1','清除選擇'],
    ['ja-JP','1件','1件 · 事前選択 1','選択をクリア']]){
    setLocale(locale);
    for(const kind of ['normal','expedition','practice'])for(const defaultOpen of [false,true]){
      const selected=[],changes=[];let clears=0;
      const props={kind,defaultOpen,selectedQuests:selected,countTasks:()=>({status:'ready',count:1}),onOpenChange:value=>changes.push(value),onClearQuests(){clears++;selected.splice(0);}};
      const ui=harness(props,{status:'ready',tasks:[task()]});
      const summary=()=>ui.find(n=>n.type==='summary'),space=()=>ui.find(n=>n.props.className==='paa-quest-clear-space');
      const slot=()=>ui.find(n=>n.props.className==='paa-quest-clear-slot'),button=()=>ui.find(n=>n.type==='button'&&n.props.className==='paa-quest-clear');
      const checkEmpty=()=>{
        assert.equal(space(),undefined,`${locale} ${kind}: no horizontal placeholder without preselection`);
        assert(slot()&&slot().props.hidden);assert(button()&&button().props.hidden&&button().props.disabled);
        const children=summary().children.filter(Boolean),count=ui.find(n=>n.props.className==='paa-quest-count');
        assert.equal(count.children.join(''),plain);assert.equal(children.at(-2),count);
        assert.equal(children.at(-1).props.className,'paa-disclosure-cue');
        button().props.onClick({currentTarget:{ownerDocument:{activeElement:null}}});
      };
      checkEmpty();assert.equal(clears,0);
      selected.push('B141');ui.render();
      assert(space(),`${locale} ${kind}: selected heading reserves button width`);assert.equal(space().props['aria-hidden'],true);
      assert.equal(slot().props.hidden,false);assert.equal(button().props.hidden,false);assert.equal(button().props.disabled,false);
      assert.equal(button().children.join(''),label);assert.equal(ui.find(n=>n.props.className==='paa-quest-count').children.join(''),preselected);
      const children=summary().children.filter(Boolean);assert.equal(children.at(-2),space());assert.equal(children.at(-1).props.className,'paa-disclosure-cue');
      button().props.onClick({currentTarget:{ownerDocument:{activeElement:null}}});ui.render();
      assert.equal(clears,1);assert.deepEqual(selected,[]);checkEmpty();assert.equal(clears,1);
      assert.deepEqual(changes,[]);assert.equal(ui.find(n=>n.type==='details').props.open,defaultOpen);
    }
  }}finally{setLocale('zh-CN');}
});

test('clearing focused selection moves focus to summary but other focus is undisturbed',()=>{
  for(const kind of ['normal','expedition','practice'])for(const focused of [true,false])for(const key of ['pointer','Enter',' ']){
    const selected=['A'],changes=[],props={kind,defaultOpen:true,selectedQuests:selected,onOpenChange:value=>changes.push(value),
      onClearQuests(){selected.splice(0);}};
    const ui=harness(props,{status:'ready',tasks:[task({code:'A'})]});
    const button=ui.find(n=>n.type==='button'&&n.props.className==='paa-quest-clear'),summary=ui.find(n=>n.type==='summary');
    assert(button);assert(summary.props.ref,'summary can receive focus before the clear control disappears');
    let focusedSummary=0;summary.props.ref.current={focus(){focusedSummary++;}};
    const document={activeElement:null},target={ownerDocument:document};document.activeElement=focused?target:{};
    // Native buttons synthesize a click for Enter and Space; exercise that click path.
    button.props.onClick({currentTarget:target,detail:key==='pointer'?1:0,stopPropagation(){},preventDefault(){}});ui.render();
    assert.deepEqual(selected,[]);assert.equal(focusedSummary,focused?1:0,`${kind} ${key}`);
    assert.deepEqual(changes,[]);assert.equal(ui.find(n=>n.type==='details').props.open,true);
  }
});

test('disabled, read-only, calculating and missing-callback clear controls cannot change selections',()=>{
  for(const kind of ['normal','expedition','practice'])for(const overrides of [{disabled:true},{readOnly:true},{calculating:true},{onClearQuests:undefined}]){
    const selected=['A'];let clears=0;
    const props={kind,defaultOpen:true,selectedQuests:selected,onClearQuests(){clears++;selected.splice(0);},...overrides};
    const ui=harness(props,{status:'ready',tasks:[task({code:'A'})]});
    const button=ui.find(n=>n.type==='button'&&n.props.className==='paa-quest-clear');
    if(button){
      assert(button.props.disabled||button.props.hidden||button.props['aria-disabled'],`${kind} ${JSON.stringify(overrides)}`);
      button.props.onClick?.({currentTarget:{ownerDocument:{activeElement:null}},stopPropagation(){},preventDefault(){}});
    }
    assert.equal(clears,0);assert.deepEqual(selected,['A']);assert.equal(ui.find(n=>n.type==='details').props.open,true);
  }
});

test('task cards display the game state instead of coarse progress and keep achieved tasks preselected',()=>{
  for(const kind of ['normal','expedition','practice']){
    const rows=[task({id:101,code:'A',state:2,progressFlag:0}),task({id:102,code:'B',state:2,progressFlag:1}),
      task({id:103,code:'C',state:2,progressFlag:2}),task({id:104,code:'D',state:3}),task({id:105,code:'E',state:2})];
    const ui=harness({kind,selectedQuests:['D'],onToggleQuest(){}},{status:'ready',tasks:rows});ui.toggle(true);
    const card=id=>ui.find(n=>n.props['data-quest-id']===id);
    const value=id=>card(id).children.find(n=>n?.props?.className==='paa-quest-header')?.children
      .find(n=>n?.props?.className==='paa-quest-meta')?.children.find(n=>n?.props?.className==='paa-quest-state');
    for(const id of [101,102,103,105]){assert.equal(value(id).children.at(-1),'进行中');assert.equal(value(id).props['data-status'],'active');}
    assert.equal(value(104).children.at(-1),'已达成');assert.equal(value(104).props['data-status'],'complete');
    assert(!ui.find(n=>n.props.className==='paa-quest-progress'));
    assert.equal(card(104).props['aria-checked'],true);assert.equal(ui.all(n=>n.type==='article')[0].props['data-quest-id'],104);
  }
});

test('task status icons remain distinct, decorative and localized on every workbench',()=>{
  const {setLocale}=require('../../src/shared/i18n');
  try{for(const [locale,labels] of [['zh-CN',['可受领','进行中','已达成']],
    ['ja-JP',['受注可能','進行中','達成済み']],['zh-TW',['可承接','進行中','已達成']]]){
    setLocale(locale);
    for(const kind of ['normal','expedition','practice']){
      const rows=[1,2,3].map((state,index)=>task({id:101+index,code:'A'+index,state}));
      const ui=harness({kind,defaultOpen:true},{status:'ready',tasks:rows});
      const icons=[];
      for(let index=0;index<3;index++){
        const card=ui.find(node=>node.props['data-quest-id']===101+index);
        const state=card.children.find(node=>node?.props?.className==='paa-quest-header').children[1].children[0];
        assert.equal(state.children.at(-1),labels[index]);
        const icon=state.children[0];assert.equal(icon.type,'svg');assert.equal(icon.props['aria-hidden'],true);
        assert.equal(icon.props.focusable,'false');assert.equal(icon.children[0].type,'circle');
        icons.push(icon.children[1].props.d);
      }
      assert.equal(new Set(icons).size,3);
    }
  }}finally{setLocale('zh-CN');}
});

test('period badges distinguish task types and expose numbers only on hover in all three workbenches',()=>{
  const periods=[['单次','once'],['日常','daily'],['周常','weekly'],['月常','monthly'],['季常','quarterly'],['年常','yearly'],['限时单次','once'],['限时周常','weekly'],['限时月常','monthly']];
  for(const kind of ['normal','expedition','practice']){
    const rows=periods.map(([period],index)=>task({id:1000+index,code:`B${800+index}`,title:`任务${index}`,period,state:index%3+1}));
    const ui=harness({kind,defaultOpen:true},{status:'ready',tasks:rows});
    for(const [index,[,key]] of periods.entries()){
      const card=ui.find(n=>n.props['data-quest-id']===1000+index),heading=card.children.find(n=>n?.props?.className==='paa-quest-header').children[0];
      assert.equal(heading.children[0].props['data-period'],key);assert.equal(heading.children[0].props['data-tooltip'],`任务编号：B${800+index}`);
      assert.equal(heading.children[0].props.tabIndex,0);assert(!ui.text().includes(`B${800+index}`));
      const meta=card.children.find(n=>n?.props?.className==='paa-quest-header').children[1];
      assert.equal(meta.children[0].props['data-status'],['available','active','complete'][index%3]);
    }
  }
});

test('limited tasks show only their localized recurrence and keep unknown periods unlabeled',()=>{
  const i18n=require('../../src/shared/i18n'),period=require('../../src/ui/components/quest_badges')({createElement:(type,props,...children)=>({type,props,children})}).period;
  try{for(const [locale,expected] of [['zh-CN','周常'],['ja-JP','週次'],['zh-TW','每週']]){
    i18n.setLocale(locale);const badge=period('限时周常','2611C1');assert.equal(badge.props['data-period'],'weekly');assert.equal(badge.children[0],expected);
  }
    i18n.setLocale('ja-JP');for(const value of ['限时单次','限时日常','限时周常','限时月常','限时季常','限时年常']){
      const label=period(value).children[0];assert.equal(label.length,2,value);
    }
    assert.equal(period('limited','P313'),null);assert.equal(period('限时','P313'),null);
  }finally{i18n.setLocale('zh-CN');}
  const ui=harness({defaultOpen:true},{status:'ready',tasks:[task({code:'B141',period:'limited'})]});
  assert(ui.find(n=>n.type==='h4'&&n.props['data-tooltip']==='任务编号：B141'));
});

test('opened tasks re-evaluate the current ships, equipment, destination and quest state',()=>{
  const props={state:{ships:{}},slots:[{id:1,slots:[10],ex:-1}],deckId:1,mapId:'1-5',questState:{status:'ready'}};
  const ui=harness(props,input=>({status:'ready',tasks:[task({status:input.slots[0].slots[0]===11?'met':'unmet'})]}));
  ui.toggle(true);assert.equal(ui.find(n=>n.type==='article').props['data-condition-status'],'unmet');
  props.slots=[{id:1,slots:[11],ex:-1}];ui.render();assert.equal(ui.find(n=>n.type==='article').props['data-condition-status'],'met');
  props.state={ships:{1:{api_lv:90}}};ui.render();
  props.deckId=2;ui.render();props.mapId='2-5';ui.render();
  props.questState={status:'ready',revision:2};ui.render();
  assert.equal(ui.calls.length,6);
  assert.equal(ui.calls.at(-1).questState,props.questState);
});

test('expedition quests receive the mission and target fleet without a separate UI model',()=>{
  const props={state:{},slots:[],deckId:3,kind:'expedition',missionId:30,questState:{status:'ready'}};
  const ui=harness(props,{status:'ready',tasks:[task({id:700,code:'D7',title:'潜水艦派遣作戦',state:1,period:'once',
    status:'unknown',checks:[{label:'潜水舰 4 艘',status:'unknown'}],goals:[{label:'远征 30 成功 2 回'}]})]});
  ui.toggle(true);
  assert.equal(ui.calls[0].missionId,30);assert.equal(ui.calls[0].deckId,3);assert.equal(ui.calls[0].kind,'expedition');
  assert.match(ui.text(),/单次.*可受领/);assert.match(ui.text(),/远征 30 成功 2 回/);
  assert(ui.find(n=>n.type==='li'&&n.props['data-status']==='unknown'));
});

test('accepted, completed and available tasks render, and fleet checks remain visible',()=>{
  const ui=harness({slots:[]},{status:'ready',tasks:[task(),task({id:1002,state:1,title:'可受领任务'}),
    task({id:1003,state:3,title:'完成待领奖'}),task({id:1004,state:0,title:'未解锁任务'})]});
  ui.toggle(true);
  assert.equal(ui.all(n=>n.type==='article').length,3);
  assert.match(ui.text(),/「夕張改二」試してみてもいいかしら？/);
  assert.match(ui.text(),/目标1-5 Boss S胜 1 回/);
  assert.match(ui.text(),/完成待领奖/);assert.doesNotMatch(ui.text(),/任务可完成|未解锁任务/);
  assert.equal(ui.all(n=>n.type==='li'&&n.props['data-status']==='met').length,6);
});

test('known empty results and unsynchronized quest lists have different neutral messages',()=>{
  const unknown=harness({}, {status:'unknown',tasks:[]});unknown.toggle(true);
  assert.match(unknown.text(),/任务资料正在后台同步/);
  assert.doesNotMatch(unknown.text(),/暂无/);
  const empty=harness({}, {status:'ready',tasks:[task({state:0})]});empty.toggle(true);
  assert.match(empty.text(),/暂无可受领或进行中的相关任务/);
  assert.doesNotMatch(empty.text(),/请在游戏中/);
});

test('partial task observations are not presented as a confirmed empty list',()=>{
  const ui=harness({questState:{known:true,complete:false,tasks:[]}},{status:'ready',tasks:[]});
  ui.toggle(true);assert.match(ui.text(),/任务资料正在后台同步/);assert.doesNotMatch(ui.text(),/暂无可受领/);
});
test('observed tasks can be selected even while the full list is incomplete',()=>{
  let picked=null;const ui=harness({questState:{known:true,complete:false},onToggleQuest:value=>{picked=value;}},{status:'ready',tasks:[task()]});
  ui.toggle(true);assert.match(ui.text(),/后台核实完整列表/);
  const card=ui.find(node=>node.type==='article');assert.equal(card.props['aria-disabled'],undefined);
  card.props.onClick({target:{closest:()=>null},currentTarget:{}});assert.equal(picked,task().code);
});

test('zero counts, unmet checks and genuinely unknown checks remain distinct',()=>{
  const ui=harness({}, {status:'ready',tasks:[task({status:'unmet',checks:[
    {label:'驱逐舰',status:'unmet',actual:0,required:3},
    {label:'第二舰资料',status:'unknown'},
    {label:'潜水舰',status:'met',actual:0,required:0}],goals:[{label:'1-6 抵达终点 1 回'}]})]});
  ui.toggle(true);
  assert.match(ui.text(),/0 \/ 3/);assert.match(ui.text(),/0 \/ 0/);
  assert(ui.find(n=>n.props['aria-label']==='当前 0\n要求 3'));
  const zero=ui.find(n=>n.props['aria-label']==='当前 0\n要求 0');assert(zero);assert.equal(zero.props['data-tooltip'],undefined);
  assert.equal(ui.all(n=>n.type==='li'&&n.props['data-status']==='unknown').length,1);
  assert.equal(ui.all(n=>n.type==='li'&&n.props['data-status']==='unmet').length,1);
  assert.equal(ui.find(n=>n.type==='article').props['data-condition-status'],'unmet');assert.match(ui.text(),/1-6 抵达终点 1 回/);
});

test('missing objective information is not hidden behind a satisfied fleet result',()=>{
  const ui=harness({}, {status:'ready',tasks:[task({checks:[],goals:[],summary:'无额外舰种限制'})]});ui.toggle(true);
  assert.match(ui.text(),/目标条件待确认/);assert.match(ui.text(),/无额外舰种限制/);assert.equal(ui.find(n=>n.type==='article').props['data-condition-status'],'met');
});

test('unrestricted task goals are not repeated as a second description',()=>{
  const goal='任意远征成功 3 次';
  const ui=harness({}, {status:'ready',tasks:[task({checks:[],goals:[{label:goal}],summary:goal})]});
  ui.toggle(true);assert.equal(ui.text().split(goal).length-1,1);
});

test('other map goals remain visible and are visually muted',()=>{
  const ui=harness({}, {status:'ready',tasks:[task({checks:[],goals:[
    {map:'1-2',label:'1-2 Boss S胜 1次',relatedToCurrent:true},{map:'1-5',label:'1-5 Boss S胜 1次',relatedToCurrent:false},
    {map:'2-2',label:'2-2 Boss S胜 1次',relatedToCurrent:false}],summary:'1-2 Boss S胜 1次；1-5 Boss S胜 1次；2-2 Boss S胜 1次'})]});
  ui.toggle(true);const goals=ui.find(n=>n.props['aria-label']==='任务行动目标');
  assert.deepEqual(goals.children.map(row=>row.props['data-related']),['true','false']);
  assert.match(ui.text(),/1-2 Boss S胜 1次/);assert.match(ui.text(),/其他：1-5、2-2 Boss S胜 1次/);
  assert(!ui.find(n=>n.props.className==='paa-quest-requirement-summary'));
});

test('compact other goals retain different requirements and mapless labels',()=>{
  const ui=harness({}, {status:'ready',tasks:[task({checks:[],goals:[
    {map:'1-5',label:'1-5 Boss S胜 1次',relatedToCurrent:false},
    {map:'2-2',label:'2-2 Boss A胜以上 2次',relatedToCurrent:false},
    {label:'完成额外条件',relatedToCurrent:false},
    {map:'1-2',label:'1-2 Boss S胜 1次',relatedToCurrent:true},
    {map:'2-3',label:'2-3 Boss S胜 1次',relatedToCurrent:false}]})]});
  ui.toggle(true);const goals=ui.find(n=>n.props['aria-label']==='任务行动目标');
  assert.deepEqual(goals.children.map(row=>row.props['data-related']),['true','false','false','false']);
  assert.match(ui.text(),/其他：1-5、2-3 Boss S胜 1次/);
  assert.match(ui.text(),/2-2 Boss A胜以上 2次/);assert.match(ui.text(),/完成额外条件/);
});

test('goals remain separate and condition results stay inside the fleet section',()=>{
  for(const kind of ['normal','expedition']){
    const ui=harness({kind},{status:'ready',tasks:[task({goals:[{label:'Boss S胜 1 回'},{label:'Boss S胜 1 回'},{label:'到达时保持指定编成'}]})]});
    ui.toggle(true);
    const goals=ui.find(n=>n.props['aria-label']==='任务行动目标');assert.equal(goals.type,'ul');assert.equal(goals.children.length,2);
    const meta=ui.find(n=>n.props.className==='paa-quest-meta');assert(meta.children.some(n=>n?.props?.className==='paa-quest-state'));
    assert.equal(ui.all(n=>n.props.className==='paa-quest-condition-status').length,0,'do not duplicate fleet status in the header');
    assert.equal(ui.find(n=>n.props.className==='paa-quest-requirements').children[0].children[0],'编成');
    const row=ui.find(n=>n.type==='li'&&n.props['data-status']==='met'&&n.children.some(c=>c?.props?.className==='paa-quest-check-value'));
    assert.equal(row.children[2].children[0],'3 / 3');assert.equal(row.children[2].props['aria-label'],'当前 3\n要求 3');
  }
});

test('practice uses the same compact preselection and card hierarchy as normal maps',()=>{
 const selected=['P368'],items=[task({id:368,code:'P368',title:'十六驱演习',goals:[{label:'本日演习 S胜 3次'}]})];
 const props={kind:'practice',selectedQuests:selected,slots:[],listTasks:()=>({status:'ready',tasks:items}),countTasks:()=>({status:'ready',count:1}),onToggleQuest:()=>selected.splice(0),onClearQuests:()=>selected.splice(0)};
 const ui=harness(props,{status:'ready',tasks:[]});assert.match(ui.text(),/1 件 · 预选 1/);
 assert(ui.find(n=>n.props.className==='paa-quest-content paa-quest-selected-compact'));
 ui.toggle(true);const card=ui.find(n=>n.props['data-quest-id']===368);assert.equal(card.props['aria-checked'],true);
 const heading=ui.find(n=>n.props.className==='paa-quest-meta'),title=ui.find(n=>n.props.className==='paa-quest-heading');assert(heading&&title);
 card.props.onKeyDown({key:'Enter',repeat:false,preventDefault(){}});ui.render();assert.deepEqual(selected,[]);
});
