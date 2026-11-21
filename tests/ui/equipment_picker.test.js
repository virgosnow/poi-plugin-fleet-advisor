'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const picker=require('../../src/ui/components/equipment_picker');
const fixture=require('../helpers/workbench_fixture');
const {createEquipmentBlueBonusReader}=require('../../src/ui/models/equipment_blue_bonus');

const rows=[
  {id:1,masterId:101,name:'舰攻',categoryId:2,category:'舰爆／舰攻',count:3,stars:2,proficiency:7,stats:[],tooltip:'舰攻'},
  {id:2,masterId:102,name:'主炮',categoryId:4,category:'主炮',count:1,stats:[],tooltip:'主炮'},
  {id:3,masterId:103,name:'舰战',categoryId:1,category:'舰上战斗机',count:2,stats:[],tooltip:'舰战'},
  {id:4,masterId:104,name:'试制装备',categoryId:4,category:'主炮',count:1,stats:[],tooltip:'试制装备'},
];
const store={const:{$equips:{101:{api_houg:4,api_tais:8,api_type:[0,0,8]},102:{api_houg:15},103:{api_houg:0},104:{api_houg:15}}}};
const walk=n=>n&&typeof n==='object'?[n,...(n.children||[]).flatMap(walk)]:[];
const text=n=>typeof n==='string'||typeof n==='number'?String(n):(n?.children||[]).map(text).join('');
const buttons=tree=>walk(tree).filter(n=>n.props['data-equipment-index']!==undefined);
function harness(){
  const React={createElement:(type,props,...children)=>({type,props:props||{},children:children.flat()})};
  const inline=require('../helpers/ship_picker_react')(React,'EquipmentPickerTable');
  const Picker=picker(React);
  return props=>inline(()=>Picker({index:0,slot:0,rows,store,onPick(){},...props}));
}

test('equipment filters and table ordering preserve ties and ignore interceptor-only values',()=>{
  assert.equal(picker.groupForCategory(2),'air');assert.equal(picker.groupForCategory(4),'gun');
  assert.deepEqual(picker.filterRows(rows,'air','all').map(r=>r.id),[1,3]);
  assert.deepEqual(picker.filterRows(rows,'air','1').map(r=>r.id),[3]);
  assert.deepEqual(picker.sortedRows(rows,'fire:desc',store,()=>null).map(r=>r.id),[2,4,1,3]);
  assert.deepEqual(picker.sortedRows(rows,'fire:asc',store,()=>null).map(r=>r.id),[3,1,2,4]);
  const intercept={...store,const:{$equips:{101:{api_houm:9,api_type:[0,0,48]}}}};
  assert.equal(picker.statValue(rows[0],'accuracy',intercept),0);
});

test('equipment blue totals and sorting follow the candidate and existing draft synergy',()=>{
  const store=fixture();
  store.info.ships[1].api_ship_id=543;
  store.const.$ships[543]={api_id:543,api_name:'長波改二',api_ctype:38,api_stype:2,api_aftershipid:'0',api_slot_num:2};
  store.info.equips={101:{api_slotitem_id:267,api_level:0},102:{api_slotitem_id:28,api_level:0},103:{api_slotitem_id:12,api_level:0}};
  store.const.$equips={
    267:{api_name:'D型改二',api_type:[0,0,1,1],api_houg:3},
    28:{api_name:'水上電探',api_type:[0,0,12,11],api_saku:5},
    12:{api_name:'比較装備',api_type:[0,0,1,1],api_houg:7},
  };
  const candidates=[{id:103,name:'比較装備',masterId:12,categoryId:4},{id:101,name:'D型改二',masterId:267,categoryId:4}];
  const render=harness();
  const renderDraft=slots=>render({rows:candidates,store,shipEntry:{id:1,slots,ex:-1},sort:'fire:desc'});
  const first=tree=>walk(tree).find(node=>node.type==='tr'&&node.props['aria-rowindex']===2&&node.props.onClick);
  let row=first(renderDraft([-1,102]));
  assert.match(text(row),/D型改二/);
  assert.equal(text(walk(row).find(n=>n.props['data-column']==='fire')),'+9（+6）');
  assert.equal(text(walk(row).find(n=>n.props['data-column']==='torpedo')),'+6（+6）','bonus-only numbers remain visible');
  const name=walk(row).find(n=>n.type==='strong');
  assert.deepEqual(JSON.parse(name.props['data-tooltip-content']).blueBonusContext,{shipId:1,slots:[-1,102],ex:-1,slot:0,equipmentId:101});
  row=first(renderDraft([-1,-1]));
  assert.match(text(row),/比較装備/,'without the draft radar, base seven beats six');
  assert.deepEqual(store.info.equips[101],{api_slotitem_id:267,api_level:0});
  const read=createEquipmentBlueBonusReader(store,{id:1,slots:[-1,102],ex:-1},'ex');
  assert.equal(read(101).values.find(value=>value.label==='火力').value,6);
});

test('equipment picker displays a table, available counts, current, and draft actions',()=>{
  const calls=[],render=harness();
  const tree=render({index:1,slot:2,search:'',group:'air',category:'2',sort:'aa:desc',currentEquipment:1,
    setSearch:v=>calls.push(['search',v]),setGroup:v=>calls.push(['group',v]),setCategory:v=>calls.push(['category',v]),setSort:v=>calls.push(['sort',v]),
    onClose:()=>calls.push(['close']),onPick:v=>calls.push(['pick',v.id]),onClear:()=>calls.push(['clear']),onAuto:()=>calls.push(['auto'])});
  const find=p=>walk(tree).find(p);
  assert.equal(find(n=>n.props.role==='dialog').props['aria-label'],'替换装备');
  assert.equal(find(n=>n.type==='table').props['aria-rowcount'],2);
  assert.equal(find(n=>n.type==='th'&&n.props['data-column']==='aa').props['aria-sort'],'descending');
  find(n=>n.props['aria-label']==='按对空排序').props.onClick();
  assert.deepEqual(calls.pop(),['sort','aa:asc']);
  const option=buttons(tree)[0];assert.equal(option.props['aria-current'],'true');
  assert.match(text(option),/舰攻/);assert.match(text(option),/★2/);assert.match(text(option),/熟练 7/);assert.match(text(option),/当前/);
  assert.equal(text(find(n=>n.type==='td'&&n.props['data-column']==='count')),'3');
  const itemRow=find(n=>n.type==='tr'&&n.props['aria-rowindex']===2);
  assert.equal(option.props['data-tooltip-focus-only'],true);
  assert(find(n=>n.props.className==='paa-equipment-row-icon').props['data-tooltip-content']);
  assert(find(n=>n.type==='strong'&&text(n)==='舰攻').props['data-tooltip-content']);
  assert(!walk(itemRow).some(n=>n.type==='td'&&n.props['data-tooltip']));
  option.props.onClick();assert.deepEqual(calls.pop(),['pick',1]);
  find(n=>n.type==='button'&&text(n)==='炮装').props.onClick();assert.deepEqual(calls.splice(0),[['group','gun'],['category','all']]);
  find(n=>n.type==='button'&&text(n)==='清空此槽').props.onClick();find(n=>n.type==='button'&&text(n)==='交给自动配装').props.onClick();
  assert.deepEqual(calls,[['clear'],['auto']]);
});

test('a large equipment list keeps only a bounded window and can select its last item',()=>{
  const candidates=Array.from({length:500},(_,index)=>({...rows[0],id:index+1,name:'装备'+(index+1)}));
  const render=harness(),picked=[],props={rows:candidates,onPick:row=>picked.push(row.id)};
  let tree=render(props);
  assert.equal(buttons(tree).length,20);
  walk(tree).find(n=>n.props.onScroll).props.onScroll({currentTarget:{scrollTop:499*44}});
  tree=render(props);
  assert.equal(buttons(tree).length,20);
  assert.equal(buttons(tree).at(-1).props['data-equipment-index'],499);
  buttons(tree).at(-1).props.onClick();
  assert.deepEqual(picked,[500]);
  assert.deepEqual(picker.shownStats(['fire','aa','asw'],'asw',320),['asw']);
  assert.deepEqual(picker.shownStats(['fire','aa','asw'],'count',740),['fire','aa','asw']);
});
