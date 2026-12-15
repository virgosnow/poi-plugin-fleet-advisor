'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {damageState,shipPortrait}=require('../../src/application/models/portrait');
const render=require('../../src/ui/components/ship_portrait');
const h=(type,props,...children)=>({type,props:props||{},children:children.flat()});
const ship=hp=>({api_ship_id:123,api_nowhp:hp,api_maxhp:40});
test('editable fleet cards reserve overlay clearance without adding to the current fleet gap',()=>{
  const layout=require('../../src/ui/components/panel_layout_styles');
  const fleet=require('../../src/ui/fleet/current_fleet_styles');
  const rules=layout.match(/\.paa \.paa-workbench:is\(\[data-kind=normal\],\[data-kind=expedition\],\[data-kind=practice\]\) \.paa-wb-ships \{([^}]*)\}/)[1];
  assert.match(rules,/padding-block-start:8px/);
  assert.match(rules,/margin-block-start:-8px/);
  assert.match(layout,/\.paa\[data-narrow-pane=fleet\] \.paa-workbench:is\(\[data-kind=normal\],\[data-kind=expedition\],\[data-kind=practice\]\) \.paa-wb-ships \{ margin-block-start:-2px \}/);
  assert.match(fleet,/\.paa-fleet-status-body\{[^}]*gap:6px/);
  assert.match(fleet,/\.paa-fleet-status-body>\.paa-wb-ships\{margin-top:6px\}/);
});
test('damage indicators use observed HP thresholds and reject missing or invalid HP',()=>{
  for(const [hp,expected] of [[40,null],[31,null],[30,'small'],[21,'small'],[20,'medium'],[11,'medium'],[10,'heavy'],[0,'heavy']])
    assert.equal(damageState(ship(hp)),expected,String(hp));
  for(const value of [undefined,null,NaN,-1])assert.equal(damageState({...ship(20),api_nowhp:value}),null);
  assert.equal(damageState({...ship(20),api_maxhp:0}),null);
});
test('only medium and heavy damage use the host damaged banner, keyed to the owned ship',()=>{
  const store={info:{server:{ip:'game'}},const:{$shipgraph:[{api_id:123,api_version:['7']}]}};
  const calls=[],resolver=(...args)=>{calls.push(args);return args[2]?'damaged.png':'normal.png';};
  for(const [hp,want] of [[40,'normal.png'],[30,'normal.png'],[20,'damaged.png'],[10,'damaged.png'],[40,'normal.png']]){
    const result=shipPortrait(store,ship(hp),resolver);assert.equal(result.portrait,want);assert.equal(result.normalPortrait,'normal.png');
  }
  assert(calls.some(args=>args[0]===123&&args[1]==='banner'&&args[2]===true&&args[3]==='game'&&args[4]==='7'));
});
test('damage badge and smoke preserve the portrait action and fall back when damaged art is unavailable',()=>{
  let clicks=0;const row={name:'舰娘',portrait:'damaged.png',normalPortrait:'normal.png',damage:'heavy'};
  const node=render(h,row,{tag:'button',props:{className:'paa-wb-portrait',onClick:()=>clicks++}});
  assert.equal(node.props['data-damage'],'heavy');node.props.onClick();assert.equal(clicks,1);
  const image=node.children.find(child=>child?.type==='img'),smoke=node.children.find(child=>child?.props.className==='paa-portrait-smoke'),badge=node.children.find(child=>child?.props.className==='paa-portrait-damage');
  assert(smoke);assert.equal(smoke.props['aria-hidden'],true);assert.equal(badge.children[0],'大破');
  const element={src:'damaged.png',dataset:{},style:{}};image.props.onError({currentTarget:element});assert.equal(element.src,'normal.png');
  image.props.onError({currentTarget:element});assert.equal(element.style.display,'none');
  const mild=render(h,{...row,damage:'small',portrait:'normal.png'});
  assert(!mild.children.some(child=>child?.props.className==='paa-portrait-smoke'));
  assert.equal(mild.children.find(child=>child?.props.className==='paa-portrait-damage').children[0],'小破');
  const undamaged=render(h,{...row,damage:null});assert(!undamaged.children.some(child=>child?.props.className==='paa-portrait-damage'));
});
test('sparkle follows a known morale threshold and coexists with damage and portrait actions',()=>{
  for(const [value,expected] of [[0,false],[39,false],[49,false],[50,true],[100,true],[null,false],[undefined,false],[NaN,false],['50',false]])
    assert.equal(render.isSparkled(value),expected,String(value));
  assert.equal(render.hasSparkle([{key:'expedition-morale',category:'morale'}]),true);
  assert.equal(render.hasSparkle([{key:'expedition-morale',category:'morale-tired'}]),false);
  let clicks=0;const node=render(h,{name:'舰娘',damage:'heavy',sparkled:true},{tag:'button',props:{onClick:()=>clicks++}});
  assert.equal(node.props['data-sparkled'],true);assert(node.children.some(child=>child?.props.className==='paa-portrait-damage'));
  const effect=node.children.find(child=>child?.props.className==='paa-portrait-sparkles');
  assert.equal(effect.props['aria-hidden'],true);assert.equal(effect.children.length,5);
  node.props.onClick();assert.equal(clicks,1);
  const ordinary=render(h,{name:'舰娘',sparkled:false});assert.equal(ordinary.props['data-sparkled'],undefined);
  assert(!ordinary.children.some(child=>child?.props.className==='paa-portrait-sparkles'));
});
test('morale stars stay visible and animate only on the hovered portrait when motion is allowed',()=>{
  const {base}=require('../../src/ui/components/ship_card_styles');
  const stars=base.match(/\.paa-portrait-sparkles i\{([^}]*)\}/)[1];
  assert.match(stars,/opacity:\.85/);
  assert.doesNotMatch(stars,/animation/);
  assert.match(base,/\.paa-portrait-sparkles\{[^}]*box-shadow:inset/);
  const hover=base.match(/@media\(hover:hover\) and \(prefers-reduced-motion:no-preference\)\{([^}]*)\}/)[1];
  assert.match(hover,/\[data-sparkled=true\]:hover\)>\.paa-portrait-sparkles i\{animation:paa-portrait-sparkle 2\.8s steps\(14,end\)/);
  assert.equal(base.match(/animation:paa-portrait-sparkle\b/g).length,1);
});
test('current fleet and editable cards observe damage per instance and clear it after repair',()=>{
  const store=require('../helpers/workbench_fixture')();
  store.info.ships[1].api_nowhp=20;store.info.ships[1].api_maxhp=40;
  store.info.ships[2].api_ship_id=store.info.ships[1].api_ship_id;
  store.info.ships[2].api_nowhp=10;store.info.ships[2].api_maxhp=40;
  store.info.fleets[0].api_ship=[1,2];
  const V=require('../../src/ui/models/presentation_model'),F=require('../../src/application/models/current_fleet_model');
  const scheme={fleet:1,ships:[{id:1,slots:[-1,-1],ex:-1},{id:2,slots:[-1,-1],ex:-1}]};
  assert.deepEqual(V.fleetRows(store,scheme).map(row=>row.damage),['medium','heavy']);
  assert.deepEqual(F.inspect(store,1).ships.map(row=>row.damage),['medium','heavy']);
  store.info.ships[1].api_nowhp=40;store.info.ships[2].api_nowhp=30;
  assert.deepEqual(V.fleetRows(store,scheme).map(row=>row.damage),[null,'small']);
  assert.deepEqual(F.inspect(store,1).ships.map(row=>row.damage),[null,'small']);
});
