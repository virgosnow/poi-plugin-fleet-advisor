'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const i18n=require('../../src/shared/i18n');
const view=require('../../src/ui/workbench/airbase_view');
const fixture=require('../helpers/workbench_fixture');
const h=(type,props,...children)=>({type,props:props||{},children:children.flat()});
const find=(node,predicate)=>node&&typeof node==='object'&&(predicate(node)?node:(node.children||[]).map(child=>find(child,predicate)).find(Boolean));
const text=node=>typeof node==='string'||typeof node==='number'?String(node):(node?.children||[]).map(text).join('');

test('base display changes language without changing game names, source mode or slot state',()=>{
  const store=fixture();store.info.equips[1001]={api_slotitem_id:501,api_level:0,api_alv:0};
  store.const.$equips[501]={api_name:'出击',api_type:[0,0,47,47],api_tyku:3,api_raig:10,api_distance:8};
  const planes=Array.from({length:4},(_,i)=>({api_squadron_id:i+1,api_slotid:i?0:1001,api_count:i?0:18,api_max_count:18,api_state:i?0:1}));
  store.info.airbase=[{api_area_id:6,api_rid:1,api_name:'出击',api_action_kind:1,api_distance:8,api_plane_info:planes},
    {api_area_id:6,api_rid:2,api_action_kind:0,api_distance:5,api_plane_info:[]}];
  const source=JSON.stringify(store),model=JSON.stringify(view.model(store,'6-5'));
  try{
    for(const [locale,fullName,targets] of [['zh-CN','基地航空队','轰炸：未指定'],['zh-TW','基地航空隊','轟炸：未指定'],['ja-JP','基地航空隊','攻撃先：未指定']]){
      i18n.setLocale(locale);
      const row=view.strips(h,()=>null,view.model(store,'6-5'),{});
      assert.equal(text(row.children[0]),'基地');
      assert.equal(row.children[0].props['data-tooltip'],undefined);
      assert.equal(row.props['aria-label'],fullName);
      assert.equal(row.children[1].children[0].props['data-tooltip'].split('\n')[0],'中部海域基地 · 出击');
      assert.equal(row.children[1].children[0].props['data-tooltip'].split('\n')[1],targets);
    }
    i18n.setLocale('ja-JP');let tree=view.render({createElement:h},()=>null,store,'6-5');
    assert.match(text(tree),/基地航空隊/);assert.match(text(tree),/出撃/);
    assert.equal(find(tree,node=>node.props.className==='paa-airbase-unit-heading').children[0].children[0],'出击','game-provided base name is not translated');
    assert.equal(find(tree,node=>node.props.className==='paa-airbase-slot-name').children[0],'出击','game-provided equipment name is not translated');
    assert.match(text(tree),/第2航空隊/,'locally generated base names are translated');
    const badge=find(tree,node=>node.props.className==='paa-airbase-mode');assert.equal(badge.props['data-mode'],'出击');
    i18n.setLocale('zh-TW');tree=view.render({createElement:h},()=>null,store,'6-5');
    assert.match(text(tree),/基地航空隊/);assert.match(text(tree),/出擊/);
    assert.equal(JSON.stringify(view.model(store,'6-5')),model);assert.equal(JSON.stringify(store),source);
  }finally{i18n.setLocale('zh-CN');}
});

test('base execution distinguishes preparation, drag, response and confirmation in each locale',()=>{
  const {progress}=require('../../src/ui/i18n/execution'),{progressText}=require('../../src/ui/shell/model');
  const base={phase:'land-base',base:2},move={...base,operation:'swap',sourceSlot:1,slot:4};
  try{
    for(const [locale,legacy,location,stages] of [
      ['zh-CN','正在配置基地航空队第 2 队','陆航2队 1槽→4槽',['准备拖动','正在拖动','等待游戏响应','等待游戏确认']],
      ['zh-TW','正在配置基地航空隊第 2 隊','陸航2隊 1格→4格',['準備拖曳','正在拖曳','等待遊戲回應','等待遊戲確認']],
      ['ja-JP','基地航空隊 第2部隊を編成中','第2航空隊 1枠→4枠',['ドラッグの準備中','ドラッグ中','ゲームの応答待ち','ゲームの反映待ち']]
    ]){
      i18n.setLocale(locale);assert.equal(progress(base),legacy);assert.equal(progress({...base,operation:'unknown'}),legacy);
      assert.equal(progressText(base),'正在配置基地航空队第 2 队');
      for(const [i,stage] of ['prepare','submit','waiting','confirm'].entries()){
        const event=Object.freeze({...move,stage});
        assert.equal(progress(event),`${location} · ${stages[i]}`);
        assert.equal(progressText(event),'陆航2队 1槽→4槽 · '+['准备拖动','正在拖动','等待游戏响应','等待游戏确认'][i]);
      }
    }
  }finally{i18n.setLocale('zh-CN');}
});

test('base progress identifies refits, exchanges and whole-team operations without inventing slot numbers',()=>{
  const {progress}=require('../../src/ui/i18n/execution'),base={phase:'land-base',base:2};
  try{
    for(const [locale,refit,exchange,supply,mode,open] of [
      ['zh-CN','陆航2队 3槽 · 正在换装','陆航1队4槽↔2队3槽 · 正在交换','正在补给','正在调整行动','正在打开面板'],
      ['zh-TW','陸航2隊 3格 · 正在換裝','陸航1隊4格↔2隊3格 · 正在交換','正在補給','正在調整行動','正在開啟面板'],
      ['ja-JP','第2航空隊 3枠 · 機体変更中','基地1隊4枠↔2隊3枠 · 交換中','補給中','行動変更中','画面表示中']
    ]){
      i18n.setLocale(locale);
      assert.equal(progress({...base,operation:'set',slot:3,stage:'submit'}),refit);
      assert.equal(progress({...base,operation:'crossSwap',sourceBase:1,sourceSlot:4,slot:3,stage:'submit'}),exchange);
      for(const [operation,label] of Object.entries({supply,mode,open}))assert(progress({...base,operation}).endsWith(label));
    }
    i18n.setLocale('zh-CN');
    assert.equal(progress({...base,operation:'set',slot:3,stage:'confirm'}),'陆航2队 3槽 换装 · 等待游戏确认');
    assert.equal(progress({...base,operation:'swap',slot:0,sourceSlot:5}),'陆航2队 · 正在拖动');
    assert.equal(progress({...base,operation:'crossSwap',slot:3}),'陆航2队 3槽 · 正在交换');
  }finally{i18n.setLocale('zh-CN');}
});

test('base aircraft category search accepts translated and original labels without changing inventory',()=>{
  const editor=require('../../src/ui/workbench/airbase_editor'),store=fixture();
  store.info.ships={};store.info.equips={1:{api_id:1,api_slotitem_id:1001,api_level:0,api_alv:7}};
  store.const.$equips={1001:{api_id:1001,api_name:'試験機',api_type:[0,0,47],api_distance:8,api_tyku:2,api_raig:10}};
  const slots=[1,0,0,0].map((id,i)=>({api_squadron_id:i+1,api_slotid:id,api_count:18,api_max_count:18,api_state:1}));
  store.info.airbase=[{api_area_id:6,api_rid:1,api_action_kind:1,api_distance:8,api_plane_info:slots}];
  const draft=editor.observedDraft(store,'6-5'),before=JSON.stringify({store,draft});
  try{
    i18n.setLocale('ja-JP');
    const original=editor.equipmentOptions(store,'6-5',draft,{ships:[]},1,1,'陆上机');
    const translated=editor.equipmentOptions(store,'6-5',draft,{ships:[]},1,1,'陸上機');
    assert(original.some(row=>row.id===1));assert.deepEqual(translated.map(row=>row.id),original.map(row=>row.id));
    for(const query of ['shikenki','shiyanji','syj','lsj','rikujouki']){
      assert.deepEqual(editor.equipmentOptions(store,'6-5',draft,{ships:[]},1,1,query),original,query);
    }
    assert.equal(JSON.stringify({store,draft}),before);
  }finally{i18n.setLocale('zh-CN');}
});
