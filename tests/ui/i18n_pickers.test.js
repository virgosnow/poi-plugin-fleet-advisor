'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const i18n=require('../../src/shared/i18n');
const createShipPicker=require('../../src/ui/components/ship_picker');
const createEquipmentPicker=require('../../src/ui/components/equipment_picker');
const React={createElement:(type,props,...children)=>({type,props:props||{},children:children.flat()})};
const walk=node=>node&&typeof node==='object'?[node,...(node.children||[]).flatMap(walk)]:[];
const text=node=>walk(node).flatMap(n=>n.children.filter(c=>typeof c==='string'));
test('picker locale changes only displayed strings, not identities or selection constraints',()=>{
 const pickerReact={...React},renderShipPicker=require('../helpers/ship_picker_react')(pickerReact),shipPicker=createShipPicker(pickerReact),equipmentPicker=createEquipmentPicker(React);
 const store={info:{ships:{1:{api_ship_id:9,api_lv:42,api_cond:49,api_nowhp:8,api_maxhp:20}},equips:{}},const:{$ships:{9:{api_aftershipid:'10',api_afterlv:50}},$equips:{}}};
 const row={id:1,name:'日向改二',type:'驱逐',level:42,fleet:1};
 try{
  i18n.setLocale('ja-JP');
  const a=renderShipPicker(()=>shipPicker({index:0,rows:[row],store,kind:'normal'})),nodes=walk(a);
  assert(nodes.some(n=>n.props['aria-label']==='艦娘を変更'));assert(text(a).includes('日向改二'));
  assert(nodes.some(n=>n.props['data-ship-index']===0&&n.props.key===1));
  assert(text(a).some(s=>s.includes('中破')));
  const b=equipmentPicker({index:0,slot:0,rows:[],store});assert(walk(b).some(n=>n.props['aria-label']==='装備を変更'));
  i18n.setLocale('zh-TW');const c=renderShipPicker(()=>shipPicker({index:0,rows:[row],store,kind:'normal'}));
  assert(walk(c).some(n=>n.props['aria-label']==='更換艦娘'));assert(text(c).includes('日向改二'));
  assert.deepEqual(createShipPicker.matchesLock(store,1,'all'),true);
 }finally{i18n.setLocale('zh-CN');}
});
test('practice remodel experience sorting is localized',()=>{
 const pickerReact={...React},render=require('../helpers/ship_picker_react')(pickerReact),Picker=createShipPicker(pickerReact);
 const store={info:{ships:{1:{api_ship_id:9,api_lv:42}}},const:{$ships:{9:{api_aftershipid:'10',api_afterlv:50}}}};
 const row={id:1,name:'日向',type:'驱逐',level:42,remodelExperience:{status:'remaining',remaining:1200}};
 try{for(const [locale,option,descending,detail] of [['zh-CN','距改造经验由少到多','距改造经验由多到少','还需 1,200 经验'],['zh-TW','距改造經驗由少到多','距改造經驗由多到少','還需 1,200 經驗'],['ja-JP','改装までの経験値が少ない順','改装までの経験値が多い順','改装まであと 1,200 EXP']]){
  i18n.setLocale(locale);const tree=render(()=>Picker({index:0,rows:[row],store,kind:'practice',shipSort:'remodel-exp'}));
  const hint=panel=>walk(panel).find(n=>n.props['data-sort']==='remodel-exp').props['aria-label'];
  assert.equal(hint(tree),descending);
  assert.equal(hint(render(()=>Picker({index:0,rows:[row],store,kind:'practice',shipSort:'remodel-exp-desc'}))),option);
  assert(text(tree).some(value=>value.includes(detail)));
 }}finally{i18n.setLocale('zh-CN');}
});
test('destroyer and coastal defense filters have separate localized choices',()=>{
 const pickerReact={...React},render=require('../helpers/ship_picker_react')(pickerReact),Picker=createShipPicker(pickerReact);
 const store={info:{ships:{}},const:{$ships:{}}};
 try{for(const [locale,destroyer,coastal] of [['zh-CN','驱逐','海防'],['zh-TW','驅逐艦','海防艦'],['ja-JP','駆逐艦','海防艦']]){
  i18n.setLocale(locale);const tree=render(()=>Picker({index:0,rows:[],store,kind:'practice'}));
  assert(text(tree).includes(destroyer));assert(text(tree).includes(coastal));
  assert.equal(createShipPicker.shipGroup(2),'destroyer');assert.equal(createShipPicker.shipGroup(1),'coastal');
 }}finally{i18n.setLocale('zh-CN');}
});
test('ship class labels use localized suffixes while selection keys stay stable',()=>{
 const {shipClassOptions:choices}=require('../../src/ui/components/ship_class_options');
 const store={info:{ships:{}},const:{$ships:{}}};
 for(const [id,type] of [[23,2],[5,2],[91,2],[48,2],[77,1],[104,1],[133,1],[137,1]]){
   store.info.ships[id]={api_ship_id:id};store.const.$ships[id]={api_stype:type,api_ctype:id};
 }
 assert.deepEqual(choices(store,2,'ja-JP'),[['type:2:5','暁型'],['type:2:23','白露型'],['type:2:overseas','海外艦']]);
 assert.deepEqual(choices(store,2,'zh-TW'),[['type:2:5','曉級'],['type:2:23','白露級'],['type:2:overseas','海外艦']]);
 assert.deepEqual(choices(store,1,'ja-JP'),[['type:1:77','択捉型'],['type:1:104','第二号型'],['type:1:overseas','海外艦']]);
 assert.deepEqual(choices(store,1,'zh-TW'),[['type:1:77','擇捉級'],['type:1:104','第二號級'],['type:1:overseas','海外艦']]);
});

test('map picker preserves game map names and mission resource search across locales',()=>{
 const picker=require('../../src/ui/components/area_picker');
 const Stub={...React,useState:initial=>[typeof initial==='function'?initial():initial,()=>{}],useRef:initial=>({current:initial}),useEffect:()=>{}};
 const maps=[{area:'1-1',name:'鎮守府正面海域'}],missions=[{missionId:1,world:1}];
 try{
  i18n.setLocale('ja-JP');const component=picker(Stub),tree=component({maps,value:'1-1',onChange(){}});
  assert(walk(tree).some(n=>n.props['aria-label']==='海域'));assert(text(tree).includes('鎮守府正面海域'));
  const summary=()=>({number:'01',name:'練習航海',time:'15分',rewards:[{name:'弹药'}]});
  assert.deepEqual(picker.filterMissions(missions,summary,{query:'弾薬'}),missions);
  i18n.setLocale('zh-TW');assert.deepEqual(picker.filterMissions(missions,summary,{query:'彈藥'}),missions);
 }finally{i18n.setLocale('zh-CN');}
});
test('execution progress localizes stable phase while preserving original identity and details',()=>{
 const display=require('../../src/ui/i18n/execution');const state={info:{ships:{8:{api_ship_id:9,api_lv:42}}},const:{$ships:{9:{api_name:'大和改二'}}}};
 try{
  i18n.setLocale('ja-JP');assert.equal(display.progress({phase:'organized',slot:1,ship:8},state),'1番艦 · 大和改二 · Lv.42を編成済み');
  assert.equal(display.progress({phase:'recognition-retry',returningHome:true},state),'操作部品を認識できないため、母港に戻ってから再試行します');
  assert.equal(display.progress({phase:'equipment',detail:'original game detail'},state),'original game detail');
  i18n.setLocale('zh-TW');assert.equal(display.progress({phase:'organized',slot:1,ship:8},state),'第 1 位 · 已編入 大和改二 · Lv.42');
  assert.equal(display.progress({phase:'recognition-retry',returningHome:true},state),'操作元件辨識失敗，返回母港後重試');
 }finally{i18n.setLocale('zh-CN');}
});
test('unknown game reward names remain original even if they equal a resource label',()=>{
 const create=require('../../src/ui/components/area_picker');let index=0,tree;const states=[];
 const Fake={...React,useState(initial){const n=index++;if(!(n in states))states[n]=typeof initial==='function'?initial():initial;return [states[n],v=>{states[n]=v}];},useRef(initial){const n=index++;return states[n]||(states[n]={current:initial})},useEffect(){}};
 const Picker=create(Fake),props={kind:'expedition',missions:[{missionId:999,name:'ゲーム名'}],missionMasters:{999:{api_time:15,api_win_mat_level:[0,0,0,0],api_win_item1:[999,1]}},useItems:{999:{api_name:'弹药'}},value:999,onChange(){}};
 try{i18n.setLocale('ja-JP');index=0;tree=Picker(props);walk(tree).find(n=>n.props['aria-label']==='遠征').props.onClick();index=0;tree=Picker(props);
  const reward=walk(tree).find(n=>n.props.className==='paa-mission-reward-icon');assert.equal(reward.props['data-tooltip'],'弹药');
 }finally{i18n.setLocale('zh-CN');}
});
test('ship picker does not translate unknown game-defined ship types even on a catalog collision',()=>{
 const pickerReact={...React},renderShipPicker=require('../helpers/ship_picker_react')(pickerReact),Picker=createShipPicker(pickerReact),state={info:{ships:{1:{api_ship_id:9,api_lv:10,api_cond:49,api_nowhp:8,api_maxhp:20}}},const:{$ships:{9:{api_stype:99}},$shipTypes:{99:{api_name:'驱逐'}}}};
 try{i18n.setLocale('ja-JP');const tree=renderShipPicker(()=>Picker({index:0,rows:[{id:1,name:'原名',type:'驱逐',level:10}],store:state,kind:'normal'}));
  const candidate=walk(tree).find(n=>n.props.className==='paa-ship-candidate');assert.equal(walk(candidate).find(n=>n.type==='small').children[0],'驱逐');
 }finally{i18n.setLocale('zh-CN');}
});
test('conditionally rendered picker functions do not add hooks to the parent workbench',()=>{
 const NoHooks={...React,useState(){throw Error('unexpected parent hook')},useEffect(){throw Error('unexpected parent effect')}};
 const state={info:{ships:{},equips:{}},const:{$ships:{},$equips:{}}};
 assert.doesNotThrow(()=>createShipPicker(NoHooks)({index:0,rows:[],store:state,kind:'normal'}));
 assert.doesNotThrow(()=>createEquipmentPicker(NoHooks)({index:0,slot:0,rows:[],store:state}));
});
test('equipment table translates controls and stat headers without changing values or item names',()=>{
 const equipmentReact={...React},render=require('../helpers/ship_picker_react')(equipmentReact,'EquipmentPickerTable');
 const Picker=createEquipmentPicker(equipmentReact),state={info:{equips:{}},const:{$equips:{7:{api_raig:5,api_tais:6}}}};
 const row={id:7,masterId:7,name:'試製装備',categoryId:1,statsSummary:'雷装+5 对潜+6',stats:[['雷装','+5'],['对潜','+6']],count:1};
 try{for(const [locale,label,settings,columns] of [['ja-JP','装備を検索','表示項目と並び順','表示する能力値'],['zh-TW','搜尋裝備','屬性與排序','顯示屬性欄']]){
  i18n.setLocale(locale);
  const show=()=>render(()=>Picker({index:0,slot:0,group:'air',rows:[row],store:state,shipEntry:{id:1,slots:[-1]}}));
  let tree=show();
  assert(walk(tree).some(n=>n.props.placeholder===label));
  assert(!walk(tree).some(n=>n.props['aria-label']===columns));
  assert(text(tree).includes(locale==='ja-JP'?'艦戦':'艦戰'));
  const toggle=walk(tree).find(n=>n.props['aria-label']===settings);
  toggle.props.onClick();tree=show();
  assert(walk(tree).some(n=>n.props['aria-label']===columns));
  assert(text(tree).includes('試製装備'));assert(text(tree).includes('+5'));assert(text(tree).includes('+6'));
  toggle.props.onClick();
 }
 }finally{i18n.setLocale('zh-CN');}
});
