'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const W=require('../../src/ui/workbench/workbench_model');
const {createEquipmentPickerCache}=require('../../src/ui/workbench/equipment_picker_cache');
const fixture=require('../helpers/workbench_fixture');

function stock(){
  const store=fixture();
  store.info.basic.api_member_id=1;
  store.const.$shipTypes[3]={api_equip_type:{6:1,12:1}};
  store.const.$equips[201]={api_id:201,api_name:'試製飛機',api_type:[0,0,6,6],api_tyku:6};
  store.const.$equips[202]={api_id:202,api_name:'電探',api_type:[0,0,12,11],api_saku:5};
  for(const id of [501,502,503,504,505,506,9502])store.info.equips[id]={api_id:id,api_slotitem_id:id===506?202:201};
  store.info.ships[1].api_slot[0]=9502;store.info.ships[2].api_slot[0]=502;
  store.info.ships[3].api_slot_ex=503;
  store.practiceState={known:true,opponents:[],revision:1};store.questState={known:true,tasks:[]};
  return store;
}

test('search chooses a matching legal instance, not the representative, with the whole available count',()=>{
  const store=stock(),slots=[W.entry(store,1),{...W.entry(store,4),slots:[504,-1]}],reserved=[505];
  const before=JSON.stringify({store,slots,reserved});
  const prepared=W.prepareEquipmentOptions(store,slots,0,0,reserved);
  const search=term=>W.searchEquipmentOptions(prepared,term);
  assert.equal(prepared.currentCategory,1);
  assert.deepEqual(search('').map(row=>[row.id,row.source,row.count]),[[9502,1,4],[506,null,1]]);
  assert.deepEqual(search('５０２').map(row=>[row.id,row.source,row.count]),[[502,2,4]],'exact instance beats the current substring');
  assert.deepEqual(search('03').map(row=>[row.id,row.source,row.count]),[[503,3,4]]);
  assert.deepEqual(search('504'),[]);assert.deepEqual(search('505'),[]);
  assert.deepEqual(search('试制飞机'),search('舰上战斗机'));
  assert.equal(search('试制飞机')[0].id,9502,'search does not overwrite the preferred copy');
  for(const query of ['DT','diantan','dentan'])assert.deepEqual(search(query).map(row=>row.id),[506],query);
  for(const query of ['szfj','shizhifeiji','shisei','jszdj'])assert.deepEqual(search(query),search('试制飞机'),query);
  for(const query of ['', '试制飞机','电探','502','03'])assert.deepEqual(search(query),W.equipmentOptions(store,slots,0,0,query,reserved));
  const mcp=require('../../src/application/page_queries').equipmentOptions(store,{shipId:1,slot:0,search:'502'});
  assert.deepEqual(mcp.items.map(item=>[item.instanceId,item.source,item.count,item.current]),[[502,2,6,false]]);
  assert(!('copies' in mcp.items[0]||'searchText' in mcp.items[0]));
  assert.equal(JSON.stringify({store,slots,reserved}),before);
});

test('equipment cache sees in-place inventory, draft, ownership, eligibility, relocation and account changes',t=>{
  const store=stock(),slots=[W.entry(store,1),W.entry(store,4)],popup={index:0,slot:0},cache=createEquipmentPickerCache(popup);
  const options={kind:'normal',fleet:1,filters:{borrowIdleShips:true},reserved:[]};
  const prepare=t.mock.method(W,'prepareEquipmentOptions');
  const canEquip=t.mock.method(require('../../src/domain/fleet/equipment_rules'),'canEquip');
  const view=()=>cache.get({...store},slots,'',options);
  const original=view();assert.equal(view().rows,original.rows);
  const revision=cache.observe(store,slots);
  store.info.ships[2].api_cond--;
  assert.equal(cache.observe(store,slots),revision);
  assert.equal(view().prepared,original.prepared);
  for(const term of ['试','试制','试制飞机','５０２',''])cache.get({...store},slots,term,options);
  assert.equal(canEquip.mock.callCount(),7,'one legality pass for seven instances despite observations and typing');
  store.info.ships[2].api_slot[0]=-1;
  assert.notEqual(cache.observe(store,slots),revision);
  assert.equal(prepare.mock.callCount(),1,'observation invalidates without rebuilding candidates');
  assert.equal(cache.get(store,slots,'502',options).rows[0].source,null);
  store.info.ships[2].api_slot[0]=502;view();
  const change=(mutate,expected)=>{
    const before=prepare.mock.callCount();mutate();
    const updated=view();assert.equal(prepare.mock.callCount(),before+1);
    assert.equal(view().prepared,updated.prepared);assert.equal(prepare.mock.callCount(),before+1);
    assert.deepEqual(updated.rows,W.equipmentOptions(store,slots,popup.index,popup.slot,'',options.reserved));
    if(expected!==undefined)assert.equal(updated.rows.reduce((total,row)=>total+row.count,0),expected);
    return updated;
  };
  change(()=>{store.info.equips[501].api_level=5;});
  change(()=>{store.info.equips[501].api_alv=7;});
  change(()=>{store.info.equips[501].api_slotitem_id=202;});
  change(()=>{store.const.$equips[202].api_saku=8;});
  change(()=>{store.info.equips[507]={api_slotitem_id:201};},8);
  change(()=>{delete store.info.equips[507];},7);
  change(()=>{slots[1].slots[0]=504;},6);
  change(()=>{slots[1].ex=505;},5);
  change(()=>{options.reserved.push(506);},4);
  change(()=>{store.info.ships[2].api_slot[0]=-1;store.info.ships[4].api_slot_ex=502;});
  change(()=>{store.info.fleets[3].api_ship[0]=4;});
  change(()=>{store.info.fleets[3].api_mission[0]=1;},3);
  change(()=>{store.info.repairs.push({api_ship_id:3});},2);
  change(()=>{store.info.repairs.length=0;store.info.ships[3].api_situation=2;},2);
  change(()=>{store.info.airbase.push({api_plane_info:[{api_slotid:501}]});},1);
  change(()=>{store.info.airbase[0].api_plane_info[0].api_slotid=-1;},2);
  change(()=>{store.info.airbaseRelocations=[{itemId:501}];},1);
  change(()=>{store.info.airbaseRelocations.length=0;store.info.equips[501].api_slotitem_id=201;},2);
  change(()=>{store.airbaseSync={relocationsComplete:false};},1);
  change(()=>{store.airbaseSync.relocationsComplete=true;},2);
  change(()=>{options.filters.borrowIdleShips=false;},2);
  change(()=>{options.filters.borrowFleetShips=true;},2);
  change(()=>{store.info.basic.api_member_id++;});
  change(()=>{store.info.ships[1].api_lv++;});
  change(()=>{store.const.$shipTypes[3].api_equip_type[6]=0;},0);
  change(()=>{store.const.$equipShip[1]={api_equip_type:{6:null}};},2);
  change(()=>{store.selectorTables=structuredClone(require('../../data/equipment_rules.json'));},2);
  change(()=>{store.selectorTables.slotExclusions.push({shipMstIds:[1],slot:0,exclude:[6]});},0);
  change(()=>{popup.slot=1;},1);
  change(()=>{popup.slot='ex';},0);
  change(()=>{store.info.ships[1].api_slot_ex=-1;store.const.$exslotEquips.push(6);},1);
  change(()=>{store.const.$exslotEquipLimits[1]=[6];},0);
  change(()=>{slots[0].id=2;},0);
});

const walk=node=>node&&typeof node==='object'?[node,...node.children.flatMap(walk)]:[];
const text=node=>typeof node==='string'||typeof node==='number'?String(node):(node?.children||[]).map(text).join('');
function harness(kind,store){
  const states=[[W.entry(store,1),null,null,null,null,null]],refs=[];let stateIndex,refIndex;
  const React={createElement:(type,props,...children)=>({type,props:props||{},children:children.flat()}),useEffect(){},
    useRef(initial){return refs[refIndex++]??={current:initial};},
    useState(initial){const i=stateIndex++;if(!(i in states))states[i]=typeof initial==='function'?initial():initial;
      return [states[i],value=>{states[i]=typeof value==='function'?value(states[i]):value;}];}};
  const inline=require('../helpers/ship_picker_react')(React,'EquipmentPickerTable');
  const Page=(kind==='practice'?require('../../src/ui/practice/practice_page'):require('../../src/ui/workbench/workbench'))(React,
    {getStore:()=>({...store}),getController:()=>({preview:()=>({valid:true})})});
  const render=()=>{stateIndex=refIndex=0;return inline(()=>Page({kind,busy:false}));};
  return {render,states,refs};
}
test('virtual scrolling reads blue bonuses lazily and an in-place stock change retires the reader',t=>{
  const store=stock();
  for(let i=0;i<80;i++){
    store.const.$equips[1000+i]={api_name:'飞机'+i,api_type:[0,0,6,6],api_tyku:i};
    store.info.equips[1000+i]={api_slotitem_id:1000+i};
  }
  const h=harness('normal',store),blue=require('../../src/ui/models/equipment_blue_bonus'),reads=[];
  const reader=t.mock.method(blue,'createEquipmentBlueBonusReader',()=>id=>{reads.push(id);return null;});
  let tree=h.render();
  const find=predicate=>walk(tree).find(predicate);
  find(n=>n.props.className==='paa-wb-gear').props.onClick();tree=h.render();
  assert.equal(reader.mock.callCount(),1);assert.equal(reads.length,20,'no eager bonus scan on open');
  const scroll=scrollTop=>{find(n=>n.props.className==='paa-wb-popup-list paa-equipment-table-scroll').props.onScroll({currentTarget:{scrollTop}});tree=h.render();};
  scroll(80*44);assert.equal(reads.length,40);scroll(0);assert.equal(reads.length,40);
  find(n=>n.props['aria-label']==='按对空排序').props.onClick();tree=h.render();
  assert.equal(reads.length,81,'attribute sort visits only the remaining visible configurations');
  find(n=>n.props['aria-label']==='搜索候选').props.onChange({target:{value:'飞机'}});tree=h.render();
  assert.equal(reader.mock.callCount(),1);assert.equal(reads.length,81);
  store.const.$equips[1000].api_tyku=90;tree=h.render();
  assert.equal(reader.mock.callCount(),2);
  assert.match(text(find(n=>n.props['data-equipment-index']===0)),/飞机0/);
});

for(const kind of ['normal','expedition','practice'])test(`${kind} prepares equipment once per open across category, search, sort and scroll`,t=>{
  const store=stock(),h=harness(kind,store),prepare=t.mock.method(W,'prepareEquipmentOptions'),search=t.mock.method(W,'searchEquipmentOptions');
  const before=JSON.stringify(store);
  let tree=h.render();
  const find=predicate=>walk(tree).find(predicate),control=label=>find(n=>n.props['aria-label']===label);
  const click=button=>{button.props.onClick();tree=h.render();};
  const input=value=>{control('搜索候选').props.onChange({target:{value}});tree=h.render();};
  const open=()=>click(find(n=>n.props.className==='paa-wb-gear'));
  assert.equal(prepare.mock.callCount(),0);open();
  const category=key=>find(n=>n.props['data-category']===key);
  assert(category('1').props['aria-pressed']);assert(find(n=>n.props['aria-current']==='true'));
  const ref=h.refs.find(r=>r.current?.popup?.slot===0);assert(ref);
  click(find(n=>n.type==='button'&&text(n)==='全部'&&n.props['aria-pressed']===false));
  click(find(n=>n.type==='button'&&text(n)==='辅助'&&n.props['aria-pressed']===false));
  click(category('9'));
  assert.equal(control('可选装备').props['aria-rowcount'],2);
  input('电');input('电探');assert(category('9').props['aria-pressed']);
  input('');click(find(n=>n.type==='button'&&text(n)==='全部'&&n.props['aria-pressed']===false));
  click(control('按对空排序'));click(control('按对空排序'));
  find(n=>n.props.className==='paa-wb-popup-list paa-equipment-table-scroll').props.onScroll({currentTarget:{scrollTop:30}});tree=h.render();
  assert.equal(control('可选装备').props['aria-rowcount'],3);
  assert.equal(search.mock.callCount(),4,'only the initial query and three text changes regroup results');
  assert.equal(prepare.mock.callCount(),1);
  click(walk(control('替换装备')).find(n=>n.props['aria-label']==='关闭'));
  assert.equal(ref.current,null);open();assert.equal(prepare.mock.callCount(),2);
  input('502');assert.equal(text(find(n=>n.type==='td'&&n.props['data-column']==='count')),'6');
  click(find(n=>n.props['data-equipment-index']===0));assert.equal(ref.current,null);
  assert.equal(h.states[0][0].slots[0],502);assert.equal(prepare.mock.callCount(),2);
  assert.equal(JSON.stringify(store),before);
});
