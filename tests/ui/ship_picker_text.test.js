'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const picker=require('../../src/ui/components/ship_picker');
test('ship picker presents status or next remodel in a dedicated column',()=>{
 const React={createElement:(type,props,...children)=>({type,props:props||{},children:children.flat()})};
 const render=require('../helpers/ship_picker_react')(React),ShipPicker=picker(React),store={info:{ships:{1:{api_ship_id:9,api_lv:42,api_cond:49,api_nowhp:8,api_maxhp:20}}},const:{$ships:{9:{api_aftershipid:'10',api_afterlv:50}}}};
 const row={id:1,name:'测试舰',type:'驱逐',level:42,fleet:1,cond:49,preferenceReasons:['测试筛选']};
 const walk=node=>node&&typeof node==='object'?[node,...(node.children||[]).flatMap(walk)]:[];
 assert(!walk(render(()=>ShipPicker({index:0,rows:[row],store,kind:'normal',hint:'换入后自动推荐装备'}))).some(n=>n.props.className==='paa-muted paa-ship-picker-hint'));
 for(const [kind,expected] of [['normal','中破'],['expedition','中破'],['practice','下一改造 Lv.50']]){
   const tree=render(()=>ShipPicker({index:0,rows:[row],store,kind}));const button=walk(tree).find(n=>n.type==='button'&&n.props.key===1);
   const column=name=>walk(button).find(n=>n.props.className===name)?.children[0];
   assert.equal(walk(button).find(n=>n.type==='small').children[0],'驱逐');
   assert.equal(column('paa-ship-level'),'Lv.42');
   assert.equal(column('paa-ship-cond'),kind==='practice'?undefined:'49');
   assert.equal(column('paa-ship-detail'),expected);
   assert(walk(button).every(n=>!n.props['data-tooltip']&&!n.props.title));
   const unavailable=render(()=>ShipPicker({index:0,rows:[{...row,unavailable:'远征中'}],store,kind}));
   const disabled=walk(unavailable).find(n=>n.type==='button'&&n.props.key===1);
   assert.equal(disabled.props.disabled,true);assert.match(walk(disabled).find(n=>n.props.className==='paa-ship-detail').children[0],/远征中/);
   assert(walk(disabled).every(n=>!n.props['data-tooltip']&&!n.props.title));
 }
 assert.equal(picker.currentStatus(store.info.ships[1],{unavailable:'远征中'}),'远征中');
 assert.equal(picker.nextRemodel({api_aftershipid:'0'},store.info.ships[1]),'无后续改造');
 assert.equal(picker.nextRemodel({},store.info.ships[1]),'改造等级待确认');
 assert.equal(picker.matchesLock(store,1,'all'),true);
 const byRemodel=render(()=>ShipPicker({index:0,rows:[{...row,remodelExperience:{status:'remaining',remaining:1200}}],store,kind:'practice',shipSort:'remodel-exp'}));
 assert(walk(byRemodel).some(n=>n.props['data-sort']==='remodel-exp'&&n.props['aria-pressed']));
 assert(!walk(byRemodel).some(n=>n.props['data-sort']==='morale-desc'));
 assert(walk(byRemodel).some(n=>n.children.includes('还需 1,200 经验')));
 const normal=render(()=>ShipPicker({index:0,rows:[row],store,kind:'normal'}));
 assert(walk(normal).some(n=>n.props['data-sort']==='morale-desc'));
 assert.equal(picker.matchesLock(store,1,'locked'),false);
 assert.equal(picker.matchesLock(store,1,'unlocked'),false,'unknown lock state is not treated as unlocked');
 store.info.ships[1].api_locked=0;assert.equal(picker.matchesLock(store,1,'unlocked'),true);
 store.info.ships[1].api_locked=1;assert.equal(picker.matchesLock(store,1,'locked'),true);
});

test('ship picker keeps a bounded scroll window and preserves selection and availability',()=>{
 const React={createElement:(type,props,...children)=>({type,props:props||{},children:children.flat()})},renderChild=require('../helpers/ship_picker_react')(React),ShipPicker=picker(React);
 const rows=Array.from({length:100},(_,i)=>({id:i+1,name:`舰娘 ${i+1}`,type:'驱逐',level:i+1,unavailable:i===77?'远征中':null}));
 const store={info:{ships:{}},const:{$ships:{}}};let selected=null;
 const element={scrollTop:0},listRef={current:element};
 const render=()=>renderChild(()=>ShipPicker({index:0,rows,store,kind:'normal',listRef,onPick:row=>{selected=row.id;}}));
 const walk=node=>node&&typeof node==='object'?[node,...(node.children||[]).flatMap(walk)]:[];
 let tree=render(),buttons=walk(tree).filter(n=>n.props['data-ship-index']!==undefined);
 assert.equal(buttons.length,20);assert.equal(buttons[0].props['data-ship-index'],0);
 element.scrollTop=57*79;walk(tree).find(n=>n.props.className==='paa-wb-popup-list').props.onScroll({currentTarget:element});tree=render();buttons=walk(tree).filter(n=>n.props['data-ship-index']!==undefined);
 assert.equal(buttons.find(n=>n.props['data-ship-index']===77).props.disabled,true);
 element.scrollTop=57*99;walk(tree).find(n=>n.props.className==='paa-wb-popup-list').props.onScroll({currentTarget:element});tree=render();buttons=walk(tree).filter(n=>n.props['data-ship-index']!==undefined);
 assert.equal(buttons.length,20);assert.equal(buttons.at(-1).props['data-ship-index'],99);
 buttons.at(-1).props.onClick();assert.equal(selected,100);
 assert.match(walk(tree).find(n=>n.props.className==='paa-ship-picker-count').children[0],/100 艘/);
});

test('keyboard navigation reaches ships beyond the previous limit and skips unavailable rows',()=>{
 const React={createElement:(type,props,...children)=>({type,props:props||{},children:children.flat()})},renderChild=require('../helpers/ship_picker_react')(React),ShipPicker=picker(React);
 const rows=Array.from({length:500},(_,i)=>({id:i+1,name:`舰娘 ${i+1}`,type:'驱逐',level:1,unavailable:i===81?'远征中':null}));
 const store={info:{ships:{}},const:{$ships:{}}},walk=node=>node&&typeof node==='object'?[node,...(node.children||[]).flatMap(walk)]:[];let focus='',prevented=false;
 const element={scrollTop:0,ownerDocument:{defaultView:{requestAnimationFrame:fn=>fn()}},querySelector:selector=>({focus:()=>{focus=selector;}})};
 const render=()=>renderChild(()=>ShipPicker({index:0,rows,store,kind:'normal',listRef:{current:element}}));
 let tree=render(),list=walk(tree).find(n=>n.props['aria-label']==='舰娘列表');
 element.scrollTop=57*65;list.props.onScroll({currentTarget:element});tree=render();list=walk(tree).find(n=>n.props['aria-label']==='舰娘列表');
 list.props.onKeyDown({key:'Tab',target:{closest:()=>({dataset:{shipIndex:'80'}})},currentTarget:element,preventDefault:()=>{prevented=true;}});
 assert(prevented);assert.equal(element.scrollTop,57*78);render();assert.match(focus,/82/);
});

test('scrolling updates the list independently and reuses resolved portraits',()=>{
 const React={createElement:(type,props,...children)=>({type,props:props||{},children:children.flat()})},ShipPicker=picker(React);
 const rows=Array.from({length:100},(_,i)=>({id:i+1,name:`舰娘 ${i+1}`,type:'驱逐',level:1}));
 const store={info:{ships:Object.fromEntries(rows.map(row=>[row.id,{api_ship_id:row.id,api_nowhp:40,api_maxhp:40}]))},const:{$ships:{}}};
 const V=require('../../src/ui/models/presentation_model'),previous=V.portraitUrl;let resolutions=0,parentRenders=0;
 const walk=node=>node&&typeof node==='object'?[node,...(node.children||[]).flatMap(walk)]:[];
 try{V.portraitUrl=()=>{resolutions++;return 'portrait';};
  parentRenders++;const parent=ShipPicker({index:0,rows,store,kind:'normal'});
  const listComponent=walk(parent).find(node=>node.type?.name==='ShipPickerList');assert(listComponent);
  const renderChild=require('../helpers/ship_picker_react')(React),render=()=>renderChild(()=>React.createElement(listComponent.type,listComponent.props));
  let child=render(),list=walk(child).find(node=>node.props.className==='paa-wb-popup-list');
  assert.equal(resolutions,20);list.props.onScroll({currentTarget:{scrollTop:57*5}});child=render();
  assert.equal(parentRenders,1,'scroll state does not render the owning workbench');
  assert.equal(resolutions,21,'only the newly visible portrait is resolved');
  list=walk(child).find(node=>node.props.className==='paa-wb-popup-list');
  for(let i=0;i<40;i++)list.props.onScroll({currentTarget:{scrollTop:57*5+i%20}});
  render();assert.equal(resolutions,21,'same-row scrolls reuse the portrait cache');
  store.info.ships[2].api_nowhp=10;child=render();
  assert(walk(child).some(node=>node.props['data-damage']==='heavy'),'live HP changes update the affected avatar');
 }finally{V.portraitUrl=previous;}
});

test('changing filters resets the virtual window and closing the dialog discards its scroll state',()=>{
 const React={createElement:(type,props,...children)=>({type,props:props||{},children:children.flat()})},renderChild=require('../helpers/ship_picker_react')(React),ShipPicker=picker(React);
 const rows=Array.from({length:100},(_,i)=>({id:i+1,name:`舰娘 ${i+1}`,type:'驱逐',level:1}));
 const store={info:{ships:{}},const:{$ships:{}}},element={scrollTop:0},listRef={current:element};let search='';
 const walk=node=>node&&typeof node==='object'?[node,...(node.children||[]).flatMap(walk)]:[];
 const render=()=>renderChild(()=>ShipPicker({index:0,rows,store,kind:'normal',search,listRef}));
 let tree=render(),list=walk(tree).find(node=>node.props.className==='paa-wb-popup-list');
 element.scrollTop=57*70;list.props.onScroll({currentTarget:element});tree=render();
 assert(walk(tree).find(node=>node.props['data-ship-index']!==undefined).props['data-ship-index']>0);
 search='测试';render();tree=render();assert.equal(element.scrollTop,0);
 assert.equal(walk(tree).find(node=>node.props['data-ship-index']!==undefined).props['data-ship-index'],0);
 renderChild(()=>null);element.scrollTop=0;tree=render();
 assert.equal(walk(tree).find(node=>node.props['data-ship-index']!==undefined).props['data-ship-index'],0);
});

test('ship picker uses one fixed row height and hides the entire stats group below four columns',()=>{
  const css=require('../../src/ui/components/ship_picker_styles');
  assert.doesNotMatch(css,/grid-row:2|grid-template-rows:/);
  assert.deepEqual(css.match(/--ship-step:[0-9]+px/g),['--ship-step:57px']);
  assert.match(css,/@container ship-picker \(width < 512px\)\{\s*\.paa-ship-attributes\{display:none\}/);
  for(let rank=5;rank<=9;rank++){
    const rules=css.split('@container ship-picker (width < '+(512+50*(rank-4))+'px)')[1].split('@container')[0];
    assert.match(rules,new RegExp('data-rank="'+rank+'".*display:none'));
    assert.match(rules,new RegExp('paa-ship-options button.*data-rank="'+rank+'".*display:block'));
  }
});

test('all ship sort buttons have leading shared icons and accessible labels without hover tooltips',()=>{
  const React={createElement:(type,props,...children)=>({type,props:props||{},children:children.flat()})};
  const ShipPicker=picker(React);
  const walk=node=>node&&typeof node==='object'?[node,...(node.children||[]).flatMap(walk)]:[];
  for(const kind of ['normal','expedition','practice']){
    const headers=walk(ShipPicker({index:0,store:{},kind})).filter(n=>n.props['data-sort']);
    assert.equal(headers.length,12);
    for(const button of headers){
      const [icon,label]=button.children;
      assert.equal(icon.props.className,'paa-stat-icon');
      assert.equal(icon.props['data-stat'],label);
      assert.equal(icon.props['aria-hidden'],true);
      assert(button.props['aria-label']);
      assert(walk(button).every(n=>!n.props['data-tooltip']&&!n.props.title));
    }
  }
});

test('narrow ship attribute headers and rows share ship-type priorities and retain the sorted value',()=>{
  const React={createElement:(type,props,...children)=>({type,props:props||{},children:children.flat()})};
  const render=require('../helpers/ship_picker_react')(React),ShipPicker=picker(React);
  const walk=node=>node&&typeof node==='object'?[node,...(node.children||[]).flatMap(walk)]:[];
  function columns(shipType,shipSort,kind){
    const tree=render(()=>ShipPicker({index:0,kind,shipType,shipSort,store:{},rows:[{id:1,name:'测试舰',level:60,type:'驱逐'}]}));
    const [headers,cells]=walk(tree).filter(n=>n.props.className==='paa-ship-attributes').map(group=>group.children.map(n=>n.props));
    assert.deepEqual(headers.map(p=>p['data-rank']),cells.map(p=>p['data-rank']));
    assert.deepEqual(cells.map(p=>p['data-rank']).sort(),[1,2,3,4,5,6,7,8,9]);
    return limit=>cells.filter(p=>p['data-rank']<=limit).map(p=>p['data-stat']);
  }
  for(const [type,expected] of [
    ['type:2:23',['firePower','torpedo','antiAir','asw']],
    ['type:1:overseas',['hp','armor','asw','evasion']],
    ['cruiser',['firePower','torpedo','antiAir','scout']],
    ['type:8',['hp','firePower','antiAir','armor']],
    ['carrier',['hp','firePower','antiAir','scout']],
    ['submarine',['hp','torpedo','evasion','luck']],
    ['other',['antiAir','armor','asw','scout']]
  ])assert.deepEqual(columns(type,'level-desc','normal')(4),expected,type);
  for(const kind of ['normal','expedition','practice']){
    const visible=columns('type:2:23','luck-asc',kind);
    assert.deepEqual(visible(4),['firePower','torpedo','asw','luck']);
    for(let n=4;n<=9;n++){
      assert.equal(visible(n).length,n);assert(visible(n).includes('luck'));
      assert.deepEqual(visible(n),visible(9).filter(key=>visible(n).includes(key)));
    }
  }
});

test('choosing a hidden stat brings it into the row and closes the menu without changing the column count',()=>{
  const React={createElement:(type,props,...children)=>({type,props:props||{},children:children.flat()})};
  const render=require('../helpers/ship_picker_react')(React,'PanelToggle'),ShipPicker=picker(React);
  let shipSort='level-desc',stopped=false;
  const walk=node=>node&&typeof node==='object'?[node,...(node.children||[]).flatMap(walk)]:[];
  const nodes=()=>walk(render(()=>ShipPicker({index:0,shipType:'destroyer',shipSort,setShipSort:sort=>{shipSort=sort;}})));
  const find=name=>nodes().find(n=>n.props.className===name);
  const shown=()=>find('paa-ship-attributes').children.filter(n=>n.props['data-rank']<=4).map(n=>n.props['data-sort']);
  assert(!shown().includes('luck-desc'));
  find('paa-ship-expand').props.onClick();
  find('paa-ship-more').props.onKeyDown({key:'Escape',stopPropagation:()=>{stopped=true;}});
  assert(stopped);assert(!find('paa-ship-options'));
  find('paa-ship-expand').props.onClick();
  find('paa-ship-options').children.find(n=>n.children[0]==='运').props.onClick();
  assert.equal(shipSort,'luck-desc');assert(!find('paa-ship-options'));
  assert.equal(shown().length,4);assert(shown().includes('luck-desc'));
});
