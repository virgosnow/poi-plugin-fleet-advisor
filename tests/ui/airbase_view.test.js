'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const view=require('../../src/ui/workbench/airbase_view');
const fixture=require('../helpers/workbench_fixture');
const h=(type,props,...children)=>({type,props:props||{},children:children.flat()});
const find=(node,predicate)=>node&&typeof node==='object'&&(predicate(node)?node:(node.children||[]).map(child=>find(child,predicate)).find(Boolean));
const strips=(store,area,editor={})=>view.strips(h,()=>null,view.model(store,area,editor.bases),editor);
const text=node=>typeof node==='string'||typeof node==='number'?String(node):(node?.children||[]).map(text).join('');

test('only supported maps show their own area bases with aircraft and observed state',()=>{
  const store=fixture();
  store.info.equips[1001]={api_slotitem_id:501,api_level:3,api_alv:7};
  store.const.$equips[501]={api_name:'测试陆攻',api_type:[0,0,47,47]};
  store.info.airbase=[
    {api_area_id:7,api_rid:1,api_name:'南西航空队',api_action_kind:2,api_distance:{api_base:4,api_bonus:2},api_plane_info:[{api_squadron_id:1,api_slotid:1001,api_count:14,api_max_count:18,api_state:1},{api_squadron_id:2,api_slotid:0,api_state:0}]},
    {api_area_id:6,api_rid:2,api_action_kind:1,api_distance:{api_base:5,api_bonus:0},api_plane_info:[]},
    {api_area_id:6,api_rid:1,api_action_kind:0,api_distance:8,api_plane_info:[]}
  ];
  const before=JSON.stringify(store);
  assert.equal(view.model(store,'7-5'),null);
  assert.equal(view.model(store,'5-6'),null);
  const central=view.model(store,'6-5');
  assert.equal(central.map.maxSortieSquadrons,2);
  assert.deepEqual(central.bases.map(base=>base.id),[1,2]);
  assert(central.bases.every(base=>base.nameIsFallback),'locally generated names are distinguished from game names');
  assert.equal(central.bases[0].distance,8);
  assert.equal(central.bases[1].mode,'出击');
  const southwest=view.model(store,'7-4');
  assert.equal(southwest.bases[0].nameIsFallback,false);assert.equal(southwest.bases[0].name,'南西航空队');
  assert.equal(southwest.map.maxSortieSquadrons,1);
  assert.equal(southwest.bases[0].distance,6);
  assert.equal(southwest.bases[0].mode,'防空');
  assert.match(southwest.bases[0].slots[0].name,/测试陆攻.*★3.*熟练度 7/);
  assert.equal(southwest.bases[0].slots[0].count,'14/18');
  assert.equal(southwest.bases[0].slots[1].name,'空槽');
  assert.equal(southwest.bases[0].slots[2].name,'资料待同步');
  const tree=view.render({createElement:h},()=>null,store,'7-4');
  assert.match(text(tree),/测试陆攻 ★3/);
  assert.doesNotMatch(text(tree),/熟练度 7/);
  assert.equal(find(tree,n=>n.props.className==='paa-aircraft-proficiency').props.alt,'熟练度 7');
  assert.match(text(tree),/基地航空队.*出击上限 1 队.*南西航空队.*防空/);
  assert(find(tree,node=>node.props['aria-label']==='航程 6'));
  const row=find(strips(store,'7-4'),node=>node.props.className==='paa-airbase-strip');
  assert.equal(row.type,'div');assert.equal(row.props.onClick,undefined);
  assert.match(row.props['aria-label'],/南西航空队.*防空.*航程 6/);
  const icons=row.children.filter(n=>n.props.className==='paa-airbase-mini-slot');
  assert.equal(icons.length,4);assert(icons[0].children[0].props.item.tooltip.includes('测试陆攻'));
  const EquipmentIcon=require('../../src/ui/components/equipment_icon')({createElement:h});
  const aircraft=EquipmentIcon(icons[0].children[0].props);
  const name=find(aircraft,node=>node.props.className==='paa-equipment-icon-name');
  assert.equal(text(name),'测试陆攻');
  assert.equal(name.props['aria-hidden'],true);
  assert.match(aircraft.props['data-tooltip'],/测试陆攻[\s\S]*14\/18/);
  assert.equal(name.props['data-tooltip'],undefined);
  assert(!find(EquipmentIcon({item:icons[0].children[0].props.item}),node=>node.props.className==='paa-equipment-icon-name'));
  assert.deepEqual(icons.slice(1).map(text),['–','?','?']);
  assert.equal(JSON.stringify(store),before);
});

test('missing base, partial range and unknown aircraft do not become known values',()=>{
  const store=fixture();
  const syncing=strips(store,'6-4');
  assert.equal(syncing.children[0].children[0].type,'svg');
  assert.match(text(syncing),/基地.*同步中/);
  assert(find(syncing,node=>node.props['data-state']==='pending'&&node.props.role==='status'));
  assert(!find(syncing,node=>node.props.className==='paa-airbase-placeholder'));
  assert(!find(syncing,node=>node.props.className==='paa-airbase-sortie-limit'));
  store.info.airbase=[{api_area_id:6,api_rid:1,api_action_kind:99,api_distance:{api_base:5},api_plane_info:[
    {api_squadron_id:1,api_slotid:1001,api_count:0,api_state:2},
    {api_squadron_id:2,api_slotid:0,api_state:0}]}];
  const base=view.model(store,'6-4').bases[0];
  assert.equal(base.distance,null);assert.equal(base.mode,'状态待确认');
  assert.equal(base.slots[0].name,'飞机资料待同步');assert.equal(base.slots[0].count,'0/?');
  assert.equal(base.slots[0].state,'转场中');assert.equal(base.slots[1].name,'空槽');
  assert.match(text(view.render({createElement:h},()=>null,store,'6-4')),/转场中/);
  assert.equal(base.slots[2].name,'资料待同步');
  const southwest=view.model(store,'7-4');
  assert.deepEqual(southwest.bases,[],'central bases must never be displayed for the southwest');
  assert.match(text(strips(store,'7-4')),/基地.*同步中/);
  store.airbaseSync={complete:true};
  const locked=strips(store,'7-4');
  assert.match(text(locked),/待解锁/);
  assert(find(locked,node=>node.props['data-state']==='locked'));
  assert.equal(find(locked,node=>node.type==='button'),undefined);
});
test('a removal countdown shows the maintenance range and never treats timeout as a server release',()=>{
  assert.equal(view.relocationLabel(10000,10000),'转场 6:00–12:00');
  assert.equal(view.relocationLabel(10000,70000),'转场 5:00–11:00');
  assert.equal(view.relocationLabel(10000,730000),'转场中');
  assert.equal(view.relocationLabel(null,70000),'转场中');
});

test('change signature detects in-place base and assigned equipment updates',()=>{
  const store=fixture();store.info.equips[1001]={api_slotitem_id:501,api_level:0};
  store.const.$equips[501]={api_name:'测试陆攻',api_type:[0,0,47,47]};
  store.info.airbase=[{api_area_id:6,api_rid:1,api_plane_info:[{api_squadron_id:1,api_slotid:1001,api_count:18}]}];
  let before=view.signature(store,'6-4');store.info.airbase[0].api_plane_info[0].api_count=17;
  assert.notEqual(view.signature(store,'6-4'),before);
  before=view.signature(store,'6-4');store.info.equips[1001].api_level=1;
  assert.notEqual(view.signature(store,'6-4'),before);
  assert.equal(view.signature(store,'7-5'),'');
});

test('defence and sortie proposals are distinguished from the actual game mode',()=>{
  const store=fixture();store.info.airbase=[{api_area_id:6,api_rid:1,api_action_kind:0,api_distance:5,api_plane_info:[]}];
  const draft={rid:1,mode:2,modePlanned:true,targets:[],slots:[]};
  assert.equal(view.model(store,'6-5',[draft]).bases[0].mode,'防空方案');
  assert.equal(view.model(store,'6-5',[{...draft,modePlanned:false}]).bases[0].mode,'待机');
  assert.equal(view.model(store,'6-5',[{...draft,mode:1,targets:['M','M']}]).bases[0].mode,'出击方案');
  assert.equal(store.info.airbase[0].api_action_kind,0);
});

test('base squadron air values follow sortie or defense plans and update with aircraft',()=>{
  const store=fixture();store.info.equips[1001]={api_slotitem_id:501,api_level:0,api_alv:7};
  store.const.$equips[501]={api_name:'测试局战',api_type:[0,0,48],api_tyku:6,api_houk:2,api_houm:5,api_distance:2};
  const planes=Array.from({length:4},(_,i)=>({api_squadron_id:i+1,api_slotid:i?0:1001,api_count:i?0:18,api_max_count:18,api_state:i?0:1}));
  store.info.airbase=[{api_area_id:6,api_rid:1,api_action_kind:1,api_distance:2,api_plane_info:planes}];
  const before=JSON.stringify(store);let squad=view.model(store,'6-5').bases[0];
  assert.deepEqual([squad.air.label,squad.air.value],['出击制空','63']);
  const targetOnly=strips(store,'6-5',{bases:[{rid:1,targets:['','M']}]});
  assert.equal(find(targetOnly,n=>n.props.className==='paa-airbase-strip').props['data-tooltip'],'中部海域基地 · 第 1 航空队\n轰炸：M 点\n出击制空：63');
  const draft={rid:1,areaId:6,mode:2,modePlanned:true,targets:[],slots:planes.map(row=>({slotId:row.api_squadron_id,
    itemId:row.api_slotid,count:row.api_count,maxCount:row.api_max_count,state:row.api_state}))};
  squad=view.model(store,'6-5',[draft]).bases[0];assert.deepEqual([squad.air.label,squad.air.value],['防空制空','101']);
  const tree=view.render({createElement:h},()=>null,store,'6-5',{bases:[draft],targets:[]});
  const metric=find(tree,node=>node.props.className==='paa-airbase-air'&&node.props['aria-label']==='防空制空 101');
  assert(metric);assert.equal(text(metric),'制空101');assert.equal(find(metric,node=>node.type==='svg'),undefined);
  const range=find(tree,node=>node.props.className==='paa-airbase-range'&&node.props['aria-label']==='航程 2');
  assert(range);assert.equal(text(range),'航程2');assert.equal(find(range,node=>node.type==='svg'),undefined);
  draft.slots[0]={...draft.slots[0],planned:true,count:9};squad=view.model(store,'6-5',[draft]).bases[0];
  assert.notEqual(squad.air.value,'101');assert.doesNotMatch(squad.air.tooltip,/转场|补给/);
  assert.equal(JSON.stringify(store),before);
});

test('squadron strips preview on hover or keyboard focus and stop on exit',()=>{
  const store=fixture();
  store.const.$equips[501]={api_name:'测试陆攻',api_type:[0,0,47],api_tyku:3,api_raig:10,api_distance:8};
  store.info.equips[1001]={api_slotitem_id:501,api_level:0,api_alv:7};
  const planes=Array.from({length:4},(_,i)=>({api_squadron_id:i+1,api_slotid:i?0:1001,api_count:i?0:18,api_max_count:18,api_state:i?0:1}));
  store.info.airbase=[1,2,3].map(id=>({api_area_id:6,api_rid:id,api_action_kind:id===3?2:1,api_distance:8,api_plane_info:planes}));
  const slots=planes.map(row=>({slotId:row.api_squadron_id,itemId:row.api_slotid,count:row.api_count,maxCount:row.api_max_count,state:row.api_state}));
  const bases=[{rid:1,areaId:6,slots,targets:['M','M']},{rid:2,areaId:6,slots,targets:['C','']},{rid:3,areaId:6,slots,targets:[]}];
  const model=view.model(store,'6-5',bases),tree=view.render({createElement:h},()=>null,store,'6-5',{bases,targets:[]});
  const played=[],options={bases,onPreview:id=>played.push(id),onPreviewEnd:id=>played.push(-id)};
  const strip=strips(store,'6-5',options),[heading,units]=strip.children;
  assert.equal(heading.children[0].type,'svg');assert.equal(heading.children[0].props['aria-hidden'],true);
  assert.deepEqual(heading.children[0].children.map(child=>child.type),['path']);
  assert.equal(text(heading.children[1]),'基地');
  assert.equal(heading.props['data-tooltip'],undefined);
  const rows=units.children.filter(n=>n.props.className==='paa-airbase-strip');
  assert.equal(rows.length,3);
  assert.deepEqual(rows.map(row=>text(row.children[0])),['1出击','2出击','3防空']);
  assert.deepEqual(rows.map(row=>row.children.filter(child=>child.props.className==='paa-airbase-mini-slot').length),[4,4,4]);
  assert.deepEqual(rows.map(row=>row.props['data-tooltip']),[
    `中部海域基地 · 第 1 航空队\n轰炸：M 点 ×2\n出击制空：${model.bases[0].air.value}`,
    `中部海域基地 · 第 2 航空队\n轰炸：C 点\n出击制空：${model.bases[1].air.value}`,
    `中部海域基地 · 第 3 航空队\n防空制空：${model.bases[2].air.value}`
  ]);
  rows[0].props.onPointerEnter();rows[0].props.onPointerLeave();rows[1].props.onPointerEnter();
  rows[1].props.onFocus({currentTarget:{matches:()=>true}});rows[1].props.onBlur({currentTarget:{matches:()=>false}});
  rows[2].props.onPointerEnter();rows[2].props.onPointerLeave();
  rows[2].props.onFocus({currentTarget:{matches:()=>true}});rows[2].props.onBlur({currentTarget:{matches:()=>false}});
  assert.deepEqual(played,[1,-1,2,2,-2,3,-3,3,-3]);
  assert.equal(rows[2].props.tabIndex,0);
  const standby=strips(store,'6-4',{...options,bases:[bases[0],{...bases[1],mode:0,modePlanned:true,targets:[]},bases[2]]});
  const idleRow=find(standby,n=>n.props['data-mode']==='待机');
  assert.equal(text(idleRow.children[0]),'2待机');assert.equal(idleRow.props.onPointerEnter,undefined);
  assert.equal(strip.props.onClick,undefined);
  assert.equal(find(strip,n=>n.props['aria-haspopup']==='dialog'),undefined);
  const disabled=strips(store,'6-5',{...options,disabled:true});
  assert.equal(find(disabled,n=>n.props.className==='paa-airbase-strip').props.onPointerEnter,undefined);
  assert.equal(find(disabled,n=>n.props['data-mode']==='防空').props.onFocus,undefined);
  assert.match(text(tree),new RegExp(model.bases[0].air.value));
});

test('compact controls keep their labels and omit repeated transfer and resupply explanations',()=>{
  const store=fixture();store.info.equips[1001]={api_slotitem_id:501,api_level:0,api_alv:7};
  store.const.$equips[501]={api_name:'测试陆攻',api_type:[0,0,47],api_tyku:3,api_raig:10,api_distance:8};
  const planes=Array.from({length:4},(_,i)=>({api_squadron_id:i+1,api_slotid:i?0:1001,api_count:i?0:18,api_max_count:18,api_state:i?0:1}));
  store.info.airbase=[{api_area_id:6,api_rid:1,api_name:'第一航空队',api_action_kind:0,api_distance:8,api_plane_info:planes}];
  const draft={rid:1,areaId:6,mode:1,modePlanned:true,targets:['C','N'],slots:planes.map(row=>({slotId:row.api_squadron_id,
    itemId:row.api_slotid,count:row.api_count,maxCount:row.api_max_count,state:row.api_state,planned:!!row.api_slotid}))};
  let changed;const warnings=['第 1 航空队换装后需完成转场和补给','C 点资料待确认'];
  const tree=view.render({createElement:h},()=>null,store,'6-4',{bases:[draft],targets:[{id:'C',label:'C 点'},{id:'N',label:'N 点 · Boss'}],warnings:view.planWarnings(store,[draft],warnings),
    onTarget:(...args)=>{changed=args;},onEditSlot(){}});
  assert.doesNotMatch(text(tree),/转场|补给后|需在游戏中配置/);
  assert.match(text(tree),/C 点资料待确认/,'real unknowns remain visible');
  assert(find(tree,node=>node.props['aria-label']?.startsWith('出击制空 ')));
  const wave=find(tree,node=>node.type?.name==='Dropdown'&&node.props['aria-label']==='第一航空队第 1 波攻击点');
  assert(wave);wave.props.onChange('N');assert.deepEqual(changed,[1,0,'N']);
  assert.deepEqual(warnings,['第 1 航空队换装后需完成转场和补给','C 点资料待确认']);
});
