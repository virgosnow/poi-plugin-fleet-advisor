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

test('aircraft proficiency shares seven self-contained SVGs and omits zero or unknown levels',()=>{
  const ranks=require('../../src/ui/components/aircraft_proficiency');
  const h=(type,props)=>({type,props}),doc={createElement:tag=>({tag})};
  const sources=new Set();
  for(const level of [undefined,null,-1,0,1.5,8]){
    assert.equal(ranks.icon(h,level),null);
    assert.equal(ranks.dom(doc,level),null);
  }
  for(let level=1;level<=7;level++){
    const {props}=ranks.icon(h,level),tip=ranks.dom(doc,level);
    assert.match(props.src,/^data:image\/svg\+xml,/);
    const svg=decodeURIComponent(props.src.split(',')[1]);
    assert.match(svg,/<path /);assert.doesNotMatch(svg,/href=|<image|\.png|\.asar/);
    assert.deepEqual([props.width,props.height],[13,16]);
    assert(svg.includes(`viewBox="0 0 ${props.width} ${props.height}"`));
    assert.doesNotMatch(svg,/transform=/);
    assert.doesNotMatch(svg,/gradient|stroke=/i);
    const bars=svg.match(/<path d="([^"]+)"/)[1];
    assert.equal(bars.split('M').length-1,level===7?2:level>3?level-3:level);
    sources.add(props.src);
    assert.equal(tip.src,props.src);assert.equal(tip.alt,'熟练度 '+level);
  }
  assert.equal(sources.size,7);
});

test('aircraft rank follows the local font size and keeps its SVG aspect ratio',()=>{
  const styles=require('../../src/ui/shell/styles');
  const rule=styles.match(/^\.paa-aircraft-proficiency\{([^}]+)\}/m)[1];
  assert.match(rule,/width:auto;/);
  assert.match(rule,/height:1\.125em;/);
  assert.doesNotMatch(styles,/\.paa-aircraft-name\+\.paa-aircraft-proficiency\{height:1lh/);
});

test('slot font adjustment targets Han lettering alone with or without an aircraft rank',()=>{
  const {slotName}=require('../../src/ui/components/aircraft_proficiency');
  const h=(type,props,...children)=>({type,props,children});
  const slot=(name,proficiency)=>slotName(h,name?{name,displayTitle:{proficiency}}:null,'空槽',{className:'paa-wb-gear-name'});
  for(const name of ['紫雲','Ro.44水上戦闘機','F6F-5N']){
    const expected=name==='F6F-5N'?undefined:true;
    const ranked=slot(name,7),plain=slot(name,0);
    assert.equal(plain.props['data-gear-han'],expected);
    assert.equal(plain.children[0],name);
    assert.equal(ranked.props['data-gear-han'],undefined);
    assert.equal(ranked.children[0].props['data-gear-han'],expected);
    assert.equal(ranked.children[1].props['data-gear-han'],undefined);
  }
  assert.equal(slot(null,0).props['data-gear-han'],undefined);
});

test('equipment filters and table ordering preserve ties and ignore interceptor-only values',()=>{
  assert.equal(picker.groupForCategory(2),'air');assert.equal(picker.groupForCategory(4),'gun');
  assert.deepEqual(picker.filterRows(rows,'air','all').map(r=>r.id),[1,3]);
  assert.deepEqual(picker.filterRows(rows,'air','1').map(r=>r.id),[3]);
  assert.deepEqual(picker.sortedRows(rows,'fire:desc',store,()=>null).map(r=>r.id),[2,4,1,3]);
  assert.deepEqual(picker.sortedRows(rows,'fire:asc',store,()=>null).map(r=>r.id),[3,1,2,4]);
  const intercept={...store,const:{$equips:{101:{api_houm:9,api_type:[0,0,48]}}}};
  assert.equal(picker.statValue(rows[0],'accuracy',intercept),0);
});

test('aircraft columns follow filters and sort by displayed torpedo including ship bonuses',t=>{
  const state=fixture(),render=harness(),shipEntry={id:1,slots:[-1,-1],ex:-1};
  state.const.$equips={101:{api_raig:8,api_baku:1},102:{api_raig:10},103:{api_baku:12}};
  const candidates=['舰攻甲','舰攻乙','舰爆'].map((name,i)=>({id:i+1,masterId:i+101,name,categoryId:2,category:'舰爆／舰攻'}));
  t.mock.method(require('../../src/ui/models/equipment_blue_bonus'),'createEquipmentBlueBonusReader',
    ()=>id=>({known:true,values:id===1?[{label:'雷装',value:3}]:[]}));
  let sort='default',tree;
  const show=(group,category='all')=>{tree=render({group,category,store:state,shipEntry,rows:candidates,sort,setSort:value=>{sort=value;}});};
  const control=label=>walk(tree).find(n=>n.props['aria-label']===label);
  const columns=()=>walk(tree).filter(n=>n.type==='th').map(n=>n.props['data-column']);
  const values=()=>walk(tree).filter(n=>n.type==='td'&&n.props['data-column']==='torpedo').map(text);
  show('all');assert(!control('显示属性列'));assert(!control('排序方式'));
  control('属性与排序').props.onClick();show('all');
  assert.equal(control('显示属性列').props.value,'general');
  show('air');assert.deepEqual(columns(),['name','aa','torpedo','bomb','asw','los','range','count']);
  control('按雷装排序').props.onClick();show('air');
  assert.equal(sort,'torpedo:desc');assert.deepEqual(values(),['+11（+3）','+10','—']);
  control('按雷装排序').props.onClick();show('all','2');
  assert.equal(sort,'torpedo:asc');assert.deepEqual(values(),['—','+10','+11（+3）']);
  assert.equal(control('显示属性列').props.value,'air');
  show('support');assert.equal(sort,'default');assert.equal(control('显示属性列').props.value,'support');
  control('显示属性列').props.onChange('air');show('support');assert(columns().includes('torpedo'));
});

test('narrow equipment picker prioritizes the category and always exposes the sorted stat',()=>{
  const render=harness(),listRef={current:{clientWidth:390}},shipEntry={id:1,slots:[-1,-1]};
  const show=(category,sort='default')=>render({group:'all',category,sort,listRef,shipEntry});
  const columns=tree=>walk(tree).filter(n=>n.type==='th').map(n=>n.props['data-column']);
  walk(show('2')).find(n=>n.props['aria-label']==='属性与排序').props.onClick();
  const tree=show('2');
  assert.deepEqual(columns(tree),['name','torpedo','bomb','count']);
  const options=walk(tree).find(n=>n.props['aria-label']==='排序方式').props.options;
  assert.deepEqual(options.filter(([key])=>key.startsWith('torpedo:')).map(([key])=>key),['torpedo:desc','torpedo:asc']);
  assert.deepEqual(columns(show('2','range:desc')),['name','torpedo','range','count']);
  for(const [category,key] of [['1','aa'],['3','los'],['7','torpedo'],['8','asw'],['9','los'],['12','range'],['13','armor']])
    assert(columns(show(category)).includes(key),category);
});

test('equipment picker keeps search in the shared toolbar and joins both filter levels',()=>{
  const listRef={current:{clientWidth:860}};
  for(const width of [860,390,600]){
    listRef.current.clientWidth=width;
    // Re-mount to measure the requested panel width.
    const render=harness();render({group:'air',listRef});
    const tree=render({group:'air',listRef});
    const nodes=walk(tree),toolbar=nodes.find(n=>n.props.className==='paa-picker-toolbar');
    assert(nodes.some(n=>n.props.className==='paa-picker-head'));
    assert.equal(toolbar.props['data-compact'],width<535);
    assert.deepEqual(toolbar.children.map(n=>n.props.className),['paa-picker-group-row','paa-picker-search']);
    const owner=nodes.find(n=>n.children.includes(toolbar));
    assert.equal(owner.children[owner.children.indexOf(toolbar)+1].props.className,'paa-picker-subcategories');
  }
});

test('category tabs follow the active family, stay available during search and clear on family change',()=>{
  const render=harness(),prepared={groups:rows.map(row=>({row}))};
  let group='all',category='all';
  const show=(matches=rows)=>render({group,category,rows:matches,prepared,shipEntry:{id:1,slots:[-1]},
    setGroup:key=>{group=key;},setCategory:key=>{category=key;}});
  const filters=tree=>walk(tree).filter(n=>n.props['data-category']);
  const press=label=>walk(show()).find(n=>n.type==='button'&&text(n)===label).props.onClick();
  assert.equal(filters(show()).length,0);
  press('航空');
  assert.deepEqual(filters(show()).map(text),['不限','舰战','舰爆／舰攻']);
  press('舰爆／舰攻');assert.equal(buttons(show()).length,1);
  assert.equal(filters(show([])).find(n=>n.props['aria-pressed']).props['data-category'],'2');
  press('不限');assert.equal(buttons(show()).length,2);
  press('舰战');press('炮装');assert.equal(category,'all');assert.equal(buttons(show()).length,2);
  assert.deepEqual(filters(show()).map(text),['不限','主炮']);
  press('全部');assert.equal(buttons(show()).length,4);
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
  row=first(renderDraft([-1,-1]));
  assert.match(text(row),/比較装備/,'without the draft radar, base seven beats six');
  assert.deepEqual(store.info.equips[101],{api_slotitem_id:267,api_level:0});
  const read=createEquipmentBlueBonusReader(store,{id:1,slots:[-1,102],ex:-1},'ex');
  assert.equal(read(101).values.find(value=>value.label==='火力').value,6);
});

test('equipment table combines fit and blue bonuses while preserving their colors',()=>{
  const state=fixture();
  state.info.ships[1].api_ship_id=963;
  state.const.$ships[963]={api_id:963,api_name:'test',api_ctype:1,api_stype:2,api_aftershipid:'0',api_slot_num:2};
  state.info.equips[101]={api_slotitem_id:3,api_level:0};
  state.const.$equips[3]={api_name:'gun',api_type:[0,0,1,1],api_houg:1,api_houm:0,api_houk:0};
  const render=harness(),entry={id:1,slots:[-1,-1],ex:-1};
  for(const [fit,fitText,tone] of [[5,'（+5','is-fit-positive'],[-5,'（-5','is-fit-negative']]){
    const row={id:101,masterId:3,name:'gun',categoryId:4,gunFit:{known:true,delta:fit}};
    const tree=render({rows:[row],store:state,shipEntry:entry,sort:'accuracy:desc'});
    const cell=walk(tree).find(n=>n.type==='td'&&n.props['data-column']==='accuracy');
    assert(walk(cell).some(n=>n.props.className===tone&&text(n)===fitText));
    assert(walk(cell).some(n=>n.props.className==='is-blue'&&text(n)==='+1）'));
  }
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
  assert.match(text(option),/舰攻/);assert.match(text(option),/★2/);assert.doesNotMatch(text(option),/熟练/);assert.match(text(option),/当前/);
  assert.equal(walk(option).find(n=>n.props.className==='paa-aircraft-proficiency').props.alt,'熟练度 7');
  assert.equal(text(find(n=>n.type==='td'&&n.props['data-column']==='count')),'3');
  const itemRow=find(n=>n.type==='tr'&&n.props['aria-rowindex']===2);
  assert(!walk(itemRow).some(n=>n.props['data-tooltip']||n.props['data-tooltip-content']||n.props.title));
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
