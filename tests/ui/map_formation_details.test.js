'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {nodeFormations,landBaseAirState}=require('../../src/ui/maps/node_formations');
const preview=require('../../src/ui/maps/route_preview');
const {previewForMap}=require('../../src/domain/routes/sortie_profile');
const h=(type,props,...children)=>({type,props:props||{},children:children.flat()});
const all=(node,p)=>!node||typeof node!=='object'?[]:[...(p(node)?[node]:[]),...(node.children||[]).flatMap(c=>all(c,p))];
const impactAnimations=tree=>all(tree,n=>n.props.className==='paa-airstrike-impact')
  .map(circle=>circle.children.find(n=>n.props.attributeName==='opacity'));
test('strike preview flies from the base icon and preserves both waves',()=>{
  for(const [area,target] of [['6-5','M'],['7-4','P'],['6-4','N']]){
    const profile=previewForMap(area);
    const teams=[1,2].map(id=>({id,modeLabel:'出击',targets:[target,target]}));
    const draw=id=>preview(h,{profile,compact:true,airbases:teams,airstrikePreview:{id,sequence:2},showDetails:false});
    const map=draw(2),flight=all(map,n=>n.props.className==='paa-airstrike-flight')[0];
    assert(flight);assert.equal(all(map,n=>n.props.className==='paa-airstrike-track').length,1);
    assert.equal(all(flight,n=>n.props.className==='paa-airstrike-track').length,0);
    const waves=all(flight,n=>n.type==='animateMotion');assert.equal(waves.length,1);
    const motion=waves[0].props;
    const animations=all(flight,n=>['animate','animateMotion','animateTransform'].includes(n.type));
    assert.equal(animations.length,8);
    assert(animations.every(n=>n.props.repeatCount===1),'one preview, including both waves, then only the static route remains');
    assert.deepEqual(motion.keyPoints.split(';').map(Number),[0,.5,.5,1,1]);
    const [first,second]=impactAnimations(flight).map(n=>n.props.keyTimes.split(';').map(Number));
    const [,arrival,departure]=motion.keyTimes.split(';').map(Number);
    assert.equal(first[2],arrival);
    assert(first[3]<second[2],'the first impact fades before the second peaks');
    assert((second[2]-first[2])*parseFloat(motion.dur)<.5,'the second impact follows within half a second');
    assert.equal(second[3],departure,'the plane holds at the target through the second impact');
    const viewport=all(map,n=>n.props.className==='paa-map-viewport')[0];
    assert.equal(viewport.children.at(-1).props.popover,'manual');
    assert.equal(all(flight,n=>n.props.className==='paa-airstrike-origin').length,0);
    const marker=all(map,n=>n.props.className==='paa-map-airbase')[0];
    const icon=all(marker,n=>n.props.className==='paa-map-airbase-icon')[0];
    assert(motion.path.startsWith(`M ${icon.props.x+20} ${icon.props.y+20} `));
    const badges=all(map,n=>n.props.className==='paa-map-airstrike-marker');
    assert.deepEqual(badges.map(n=>all(n,part=>part.type==='text')[0].children[0]),[1,2]);
    assert.deepEqual(badges.map(n=>!!n.props['data-selected']),[false,true]);
    teams[1].targets=['',target];
    const single=draw(2);
    assert.deepEqual(all(single,n=>n.type==='animateMotion')[0].props.keyPoints.split(';').map(Number),[0,.5,.5,1,1]);
    assert.equal(all(single,n=>n.props.className==='paa-airstrike-impact').length,1);
    teams[1].modeLabel='待机';teams[1].targets=[];
    assert.equal(all(draw(2),n=>n.props.className==='paa-airstrike-flight').length,0);
    assert.equal(all(draw(2),n=>n.props.className==='paa-airstrike-tracks').length,0);
  }
});
test('retained pages unmount the flight popover and its observers instead of hiding a running SVG',()=>{
  const {createFlightLayer}=require('../../src/ui/maps/airstrike_overlay');
  let active=true,paused=false,open=false,resize,frame,placements=0;
  const ref={current:null},FlightLayer=createFlightLayer({createElement:h,useRef:()=>ref,createContext:()=>({}),useContext:()=>active});
  const listeners=new Map(),observed=new Set();
  const events={addEventListener:(name,fn)=>listeners.set(name,fn),removeEventListener:(name,fn)=>{assert.equal(listeners.get(name),fn);listeners.delete(name);}};
  const reduced={...events,matches:false};
  const win={...events,innerWidth:800,innerHeight:600,matchMedia:()=>reduced,getComputedStyle:()=>({overflowX:'visible',overflowY:'visible'}),
    requestAnimationFrame:fn=>{assert.equal(frame,undefined);frame=fn;return 12;},cancelAnimationFrame:id=>{assert.equal(id,12);frame=undefined;},
    ResizeObserver:class{constructor(fn){resize=fn;}observe(el){observed.add(el);}disconnect(){observed.clear();}}};
  const doc={...events,defaultView:win,hidden:false};
  const svg={getScreenCTM:()=>({a:1,d:1,e:0,f:0})},scroll={querySelector:()=>svg,getBoundingClientRect:()=>({left:0,right:400,top:0,bottom:250})};
  const layer={ownerDocument:doc,isConnected:true,parentElement:{closest:()=>null,querySelector:()=>scroll},style:{setProperty(){}},
    showPopover(){open=true;},hidePopover(){open=false;},matches:()=>open,firstElementChild:{setAttribute(){placements++;},
      pauseAnimations(){paused=true;},unpauseAnimations(){paused=false;},animationsPaused:()=>paused}};
  const mounted=FlightLayer({popover:'manual'});mounted.props.ref(layer);
  assert.equal(FlightLayer({}).props.ref,mounted.props.ref,'unrelated renders retain the same flight and observers');
  assert(open&&!paused);assert.equal(observed.size,2);assert.equal(placements,1);
  listeners.get('scroll')();listeners.get('resize')();resize();assert.equal(placements,1);
  const place=frame;frame=undefined;place();assert.equal(placements,2);
  reduced.matches=true;listeners.get('change')();assert(paused);
  reduced.matches=false;listeners.get('change')();assert(!paused);
  doc.hidden=true;listeners.get('visibilitychange')();assert(paused&&!open);
  doc.hidden=false;listeners.get('visibilitychange')();assert(open&&!paused);
  resize();active=false;assert.equal(FlightLayer({}),null);mounted.props.ref(null);
  assert(paused&&!open);assert.equal(frame,undefined);assert.equal(observed.size,0);assert.equal(listeners.size,0);
});
test('defense patrol circles the chart base or the marked schematic origin on both map sizes',()=>{
  assert.doesNotMatch(require('../../src/ui/workbench/airbase_strip_styles'),/animation:paa-airbase-patrol[^}]*infinite/);
  const {positions}=require('../../src/ui/maps/airbase_markers');
  for(const area of ['6-4','6-5','7-4'])for(const compact of [false,true]){
    const profile=previewForMap(area),airbases=[{id:3,modeLabel:'防空',targets:[]}];
    const map=preview(h,{profile,compact,airbases,airstrikePreview:{id:3},showDetails:false});
    const find=cls=>all(map,n=>n.props.className===cls);
    const ring=find('paa-airbase-patrol-ring')[0].props,svg=find('paa-airstrike-flight')[0].props;
    const [, ,width,height]=svg.viewBox.split(' ').map(Number),base=positions[area];
    const x=base?base.x+20:width*.085,y=base?base.y+20:height*.89;
    const center=all(map,n=>n.children?.some(child=>child?.props===ring))[0];
    assert.equal(center.props.transform,`translate(${x} ${y})`);
    assert.equal(find('paa-airstrike-origin').length,base?0:1);
    assert(x-ring.r>0&&y+ring.r<height);
    assert.equal(find('paa-airbase-patrol-orbit')[0].children[0].props.transform,`translate(${ring.r} 0)`);
    assert.equal(find('paa-airstrike-impact').length,0);assert.equal(find('paa-map-airstrike-marker').length,0);
    assert.equal(all(preview(h,{profile,compact,airbases}),n=>n.props.className==='paa-airbase-patrol-orbit').length,0);
  }
});
test('bombing tracks paint over ordinary nodes and under each highlighted node and its badges',()=>{
  const area=previewForMap('7-4');
  const origin=require('../../src/ui/maps/airbase_markers').positions['7-4'];
  const start={x:origin.x+20,y:origin.y+20};
  const {nodes}=require('../../src/ui/maps/map_assets').actualMapLayout('7-4',area.mapPreview);
  for(const targets of [['J','P'],['P','J']])for(const fixedNodes of [false,true])for(const highlightPaths of [[['E','P']],[]]){
    const base={id:1,modeLabel:'出击',targets};
    const options={profile:{...area,highlightPaths},compact:true,fixedNodes,airbases:[base],sauryPoints:new Map([['P','秋刀鱼打捞点']]),showDetails:false};
    const map=preview(h,{...options,airstrikePreview:{id:1}});
    const motion=all(map,n=>n.type==='animateMotion')[0].props;
    const points=motion.keyPoints.split(';').map(Number),times=motion.keyTimes.split(';').map(Number);
    assert.equal(points.length,7);
    assert(points[1]>0&&points[1]<points[3]&&points[3]<1);
    assert.deepEqual(points,[0,points[1],points[1],points[3],points[3],1,1]);
    const hits=impactAnimations(map).map(n=>n.props.keyTimes.split(';').map(Number)[2]);
    assert.deepEqual(hits,[times[1],times[3]]);
    const chart=all(map,n=>n.type==='svg'&&n.props.role==='group')[0];
    const layer=chart.children.find(n=>n?.props?.className==='paa-airstrike-tracks');
    assert.equal(layer.props.pointerEvents,'none');
    const route=[start,...targets.map(id=>nodes.find(node=>node.id===id)),start];
    assert.equal(layer.children.length,3);
    const curves=layer.children.map(({props:{d}},i)=>{
      const from=`M ${route[i].x} ${route[i].y} `;
      assert(d.startsWith(from));assert(d.endsWith(` ${route[i+1].x} ${route[i+1].y}`));
      return d.slice(from.length);
    });
    assert.equal(motion.path,[`M ${route[0].x} ${route[0].y}`,...curves].join(' '));
    const markerNodes=chart.children.filter(n=>n?.props?.className?.startsWith('paa-map-node '));
    assert(markerNodes.some(n=>n.props.key==='J'));
    for(const marker of markerNodes){
      const above=chart.children.indexOf(marker)>chart.children.indexOf(layer);
      assert.equal(above,marker.props.className.split(' ').includes('active'),marker.props.key);
    }
    const target=markerNodes.find(n=>n.props.key==='P');
    assert.equal(all(target,n=>n.props.className==='paa-map-saury-marker').length,1);
    assert.equal(all(preview(h,options),n=>n.props.className==='paa-airstrike-tracks').length,0);
  }
});
test('strike previews use one cruise speed on short, long, connecting and return legs',()=>{
  const {flightLayers}=require('../../src/ui/maps/airstrike_overlay');
  const start={x:20,y:20},near={id:'A',x:140,y:20},far={id:'B',x:140,y:380};
  const positions=new Map([[near.id,near],[far.id,far]]);
  const speeds=[];
  for(const targets of [['A'],['B'],['A','B'],['B','A'],['B','B']]){
    const {overlay}=flightLayers(h,{layout:{width:1200,height:720},airbase:{x:0,y:0},positions,
      base:{id:1,modeLabel:'出击',targets},impactRadius:()=>12});
    const motion=all(overlay,n=>n.type==='animateMotion')[0].props;
    const times=motion.keyTimes.split(';').map(t=>Number(t)*parseFloat(motion.dur));
    const route=[start,...[...new Set(targets)].map(id=>positions.get(id)),start];
    for(let i=1;i<route.length;i++){
      const from=route[i-1],to=route[i];
      const flightTime=times[2*i-1]-times[2*i-2];
      speeds.push(Math.hypot(to.x-from.x,to.y-from.y)/flightTime);
    }
    assert(Math.abs(times.at(-1)-times.at(-2)-.3)<1e-8,'the landing pause is independent of distance');
  }
  assert(speeds[0]>0&&speeds.every(speed=>Math.abs(speed-speeds[0])<1e-6));
});
test('the bomber climbs and lands only at the base, even on a very short hop',()=>{
  const {flightLayers}=require('../../src/ui/maps/airstrike_overlay');
  const positions=new Map([['A',{x:21,y:20}],['B',{x:600,y:400}]]);
  for(const targets of [['A'],['B','B'],['A','B'],['B','A']]){
    const {overlay}=flightLayers(h,{layout:{width:1200,height:720},airbase:{x:0,y:0},positions,
      base:{id:1,modeLabel:'出击',targets},impactRadius:()=>12});
    const motion=all(overlay,n=>n.type==='animateMotion')[0].props;
    const travel=motion.keyTimes.split(';').map(Number);
    const plane=all(overlay,n=>n.props.className==='paa-airstrike-plane')[0];
    const scale=all(plane,n=>n.props.type==='scale')[0].props;
    const shadow=all(plane,n=>n.props.type==='translate')[0].props;
    const opacity=all(plane,n=>n.props.attributeName==='opacity')[0].props;
    const [start,cruise,approach,land,end]=scale.keyTimes.split(';').map(Number);
    assert.equal(start,0);assert(cruise>0&&cruise<travel[1]);
    assert(approach>travel.at(-3)&&approach<land);
    assert.equal(land,travel.at(-2));assert.equal(end,1);
    assert.equal(scale.dur,motion.dur);
    assert.equal(shadow.keyTimes,scale.keyTimes);assert.equal(opacity.keyTimes,scale.keyTimes);
    assert.deepEqual(opacity.values.split(';').map(Number),[0,1,1,0,0]);
    const sizes=scale.values.split(';').map(Number);
    assert(sizes[0]>0&&sizes[0]<1);assert.deepEqual(sizes,[sizes[0],1,1,sizes[0],sizes[0]]);
  }
});
test('bombing pulses follow the target radius for highlighted and inactive nodes in each map size',()=>{
  const area=previewForMap('7-4'),base={id:1,modeLabel:'出击',targets:['J','P']};
  for(const fixedNodes of [true,false])for(const highlightPaths of [[['J','P']],[]]){
    const tree=preview(h,{profile:{...area,highlightPaths},compact:true,fixedNodes,airbases:[base],airstrikePreview:{id:1},showDetails:false});
    const impacts=all(tree,n=>n.props.className==='paa-airstrike-impact');
    assert.equal(impacts.length,2);
    for(const [i,target] of base.targets.entries()){
      const node=all(tree,n=>n.props.key===target&&n.props.className?.startsWith('paa-map-node '))[0];
      const body=all(node,n=>n.type==='circle'&&/paa-map-(node-body|boss-hit)/.test(n.props.className))[0];
      const radius=fixedNodes?node.props['data-marker-pixels']:body.props.r;
      const sizes=all(impacts[i],n=>n.props.attributeName==='r')[0].props.values.split(';').map(Number);
      assert.equal(sizes[2],radius*1.1);assert.equal(sizes[3],radius*1.6);
      assert.equal(!!impacts[i].props.style?.transform,fixedNodes);
    }
  }
});
test('node formations preserve each alternative, inherited rows, ship order and non-battle nodes',()=>{
  const data=require('../../data/sortie/encounters/1-4.json').nodes.H.phases.base.patterns;
  const rows=nodeFormations('1-4','H');assert.equal(rows.length,data.length);
  assert.equal(rows[0].ships.length,data[0].enemyShips.length);
  assert.deepEqual(rows[2].ships,rows[1].ships,'same-as pattern remains a separate formation');
  assert.deepEqual(nodeFormations('1-6','N'),[]);
  assert.deepEqual(nodeFormations('../outside','H'),[]);
});
test('small map uses hover-only node hints; large map contains selectable formations',()=>{
  const profile=previewForMap('1-4'),shared={profile,nodeId:'H',onNode(){},onBackground(){},compact:true,nodePopup:true,showDetails:true};
  let selected=null;const small=preview(h,{...shared,textOnly:true,onNode:id=>{selected=id;},enemyPortrait:e=>h('img',{alt:e.name})});
  assert.equal(all(small,n=>n.props['aria-label']==='节点详情').length,0);
  assert.equal(all(small,n=>n.props.className==='paa-map-selection').length,0);
  const node=all(small,n=>n.props.role==='img'&&n.props['aria-label']?.startsWith('H 点'))[0];assert(node);
  assert.equal(node.props.style.cursor,'pointer','hover hints use the hand cursor');
  assert.match(node.props['data-tooltip'],/^H 点 ·/);assert.equal(node.props['aria-pressed'],undefined);
  const boss=all(small,n=>n.props.role==='img'&&n.props['data-boss'])[0];assert(boss);
  assert.match(boss.props['data-tooltip'],/Boss 战/);
  assert.doesNotMatch(node.props['data-tooltip'],/Boss 战/);
  node.props.onClick({stopPropagation(){}});node.props.onKeyDown({key:'Enter',preventDefault(){}});assert.equal(selected,null);
  const large=preview(h,{...shared,enemyPortrait:e=>h('img',{alt:e.name})});
  const modal=all(large,n=>n.props['aria-label']==='节点详情')[0];
  assert.equal(all(modal,n=>n.props.role==='tab').length,nodeFormations('1-4','H').length);
  assert.equal(all(modal,n=>n.props.className==='paa-map-enemy-card').length,nodeFormations('1-4','H')[0].ships.length);
  assert(all(modal,n=>n.type==='img').length>0);
  assert(all(large,n=>n.props.role==='button'&&n.props['aria-pressed']===true).length>0);
});

test('both map sizes append own formation to hover and keyboard labels without replacing other node data',()=>{
  const profile={...previewForMap('6-5'),highlightPaths:[['B','F','I','J','M']]};
  const hint='我方推荐阵形：单纵阵',fish='I 点 · 秋刀鱼打捞点\n近期出鱼率约 25%（5/20）';
  const shared={profile,compact:true,nodePopup:true,showDetails:false,ownFormations:new Map([['I',hint],['C',hint]]),
    sauryPoints:new Map([['I',fish]]),threatNodes:new Set(['I']),enemyPortrait:()=>null,
    airbases:[{id:1,name:'第一航空队',targets:['I','I'],slots:[],air:{label:'出击制空',value:'123'}}]};
  const marker=(tree,id)=>all(tree,n=>n.props.key===id&&n.props.className?.startsWith('paa-map-node '))[0].props;
  for(const textOnly of [true,false]){
    const tree=preview(h,{...shared,textOnly,fixedNodes:!textOnly}),node=marker(tree,'I');
    assert.equal(node.tabIndex,0);assert(node['aria-label'].includes(hint));
    for(const part of ['基地航程 3','第一航空队第 1、2 波',fish,'最大威胁',hint])assert(node['data-tooltip'].includes(part),part);
    for(const id of ['C','M'])assert.doesNotMatch(marker(tree,id)['data-tooltip'],/推荐阵形/);
  }
  const selected=preview(h,{...shared,nodeId:'I',fixedNodes:true,showDetails:true});
  assert.equal(marker(selected,'I')['data-tooltip'],fish,'the selected fish hint remains independent of the popup');
  const details=all(selected,n=>n.props['aria-label']==='节点详情')[0];
  assert.equal(label(details,'paa-map-own-formation'),hint);assert.equal(label(details,'paa-map-node-radius'),'基地航程 3');
  assert(all(details,n=>n.props.role==='tab').length);assert(all(details,n=>n.props.className==='paa-map-airstrike-unit').length);
});

test('smoke remains identifiable beside fishing and three numbered bases on both maps',()=>{
  const profile={...previewForMap('6-5'),highlightPaths:[['B','F','I','J','M']]};
  const tip='建议施放烟幕 · 发动率 80%\n一层 50% · 二层 20% · 三层 10%',hint='我方推荐阵形：单纵阵';
  profile.highlightPaths[0].push('K');
  const orders=value=>new Map(['I','C','K'].map(id=>[id,value]));
  const options={profile,compact:true,nodePopup:true,ownFormations:orders(hint),smokeHints:orders(tip),
    sauryPoints:new Map([['I','秋刀鱼打捞点']]),threatNodes:new Set(['I']),enemyPortrait:()=>null};
  const airbases=[1,2,3].map(id=>({id,name:`基地${id}`,targets:['I','I'],slots:[],air:{label:'出击制空',value:'123'}}));
  const byClass=(tree,cls)=>all(tree,n=>n.props.className===cls);
  for(const fixedNodes of [false,true])for(let count=0;count<=3;count++){
    const tree=preview(h,{...options,airbases:airbases.slice(0,count),fixedNodes,textOnly:!fixedNodes,showDetails:false});
    const node=all(tree,n=>n.props.key==='I'&&n.props.className?.startsWith('paa-map-node '))[0];
    assert(node.props['aria-label'].includes(tip));assert(node.props['data-tooltip'].includes(hint+'\n'+tip));
    assert.match(node.props['data-tooltip'],/秋刀鱼打捞点.*最大威胁/);
    const icons=byClass(tree,'paa-map-smoke-marker');assert.equal(icons.length,1,'only on-route combat nodes');
    const icon=icons[0];assert.equal(icon.props['data-tooltip'],tip);assert.equal(icon.props['aria-label'],tip);
    assert(all(icon,n=>n.type==='path').length>=2);assert.equal(byClass(node,'paa-map-airstrike-marker').length,count);
    const marks=byClass(node,'paa-map-node-badges')[0].children[0].children;
    assert.equal(marks.length,count+2);
    const points=marks.map(mark=>mark.props.transform.slice(10,-1).split(' ').map(Number));
    for(const [i,[x,y]] of points.entries()){
      assert(Math.hypot(x,y)>2.5,'leave the node letter clear');
      for(const [a,b] of points.slice(0,i))assert(Math.abs(x-a)>=2.7||Math.abs(y-b)>=2.3);
    }
  }
  const selected=preview(h,{...options,nodeId:'I',airbases,fixedNodes:true,showDetails:true});
  assert.equal(label(selected,'paa-map-smoke-details'),tip);assert.equal(label(selected,'paa-map-own-formation'),hint);
  assert.equal(byClass(selected,'paa-map-selection').length,1);
  assert.equal(byClass(selected,'paa-map-airstrike-unit').length,3);
  assert.equal(byClass(selected,'paa-map-saury-marker')[0].props['data-tooltip'],'秋刀鱼打捞点');
});

test('formation tabs switch the entire visible fleet and expose verified HP',()=>{
  const profile=previewForMap('6-4'),rows=nodeFormations('6-4','C');let selected=0;
  const render=()=>preview(h,{profile,nodeId:'C',onNode(){},onBackground(){},compact:true,nodePopup:true,showDetails:true,
    formationIndex:selected,onFormationIndex:i=>{selected=i;},enemyPortrait:e=>h('img',{alt:e.name})});
  let tree=render(),tabs=all(tree,n=>n.props.role==='tab');assert.equal(tabs.length,rows.length);
  assert.equal(tabs[0].props['aria-selected'],true);assert(rows[0].ships.some(ship=>ship.hp>0));
  assert(all(tree,n=>n.props.className==='paa-map-enemy-card').some(card=>card.children.some(child=>
    child?.children?.some(part=>part?.children?.some(text=>typeof text==='string'&&text.startsWith('HP '))))));
  tabs[1].props.onClick();tree=render();tabs=all(tree,n=>n.props.role==='tab');assert.equal(tabs[1].props['aria-selected'],true);
  assert.equal(tabs[1].props.tabIndex,0);assert.equal(tabs[0].props.tabIndex,-1);
  const cards=all(tree,n=>n.props.className==='paa-map-enemy-card');
  assert.equal(cards.length,rows[1].ships.length+rows[1].escort.length);
  assert.deepEqual(cards.map(card=>all(card,n=>n.type==='img')[0].props.alt),[...rows[1].ships,...rows[1].escort].map(ship=>ship.name));
  let prevented=false,focused=false;
  tabs[1].props.onKeyDown({key:'ArrowRight',preventDefault(){prevented=true;},currentTarget:{parentElement:{querySelectorAll(){return rows.map(()=>({focus(){focused=true;}}));}}}});
  assert.equal(selected,2);assert(prevented&&focused,'keyboard navigation switches and focuses the next formation');
});

test('formation air and base air state follow the selected example, including land-base reconnaissance AA',()=>{
  const rows=nodeFormations('6-5','M');
  assert.deepEqual(rows.slice(0,2).map(row=>[row.enemyAirPower,row.landBaseAirPower]),[[209,215],[312,318]]);
  assert.equal(nodeFormations('1-4','H')[2].enemyAirPower,16,'same-as formation retains its air value');
  assert.equal(nodeFormations('6-5','B')[0].enemyAirPower,0,'verified zero aircraft remains zero');
  let selected=0;
  const base={id:1,name:'测试航空队',targets:['M','M'],air:{label:'出击制空',value:'330',power:{min:330,max:330}},slots:[]};
  const render=()=>preview(h,{profile:previewForMap('6-5'),nodeId:'M',onNode(){},onBackground(){},compact:true,
    nodePopup:true,showDetails:true,airbases:[base],formationIndex:selected,onFormationIndex:i=>{selected=i;},enemyPortrait:e=>h('img',{alt:e.name})});
  const text=n=>typeof n==='string'?n:(n?.children||[]).map(text).join(' ');
  let tree=render();
  assert.equal(text(all(tree,n=>n.props.className==='paa-map-formation-air')[0]),'制空 209');
  assert.equal(text(all(tree,n=>n.props.className==='paa-map-airstrike-state')[0]),'预计空优');
  all(tree,n=>n.props.role==='tab')[1].props.onClick();tree=render();
  assert.equal(text(all(tree,n=>n.props.className==='paa-map-formation-air')[0]),'制空 312');
  assert.equal(text(all(tree,n=>n.props.className==='paa-map-airstrike-state')[0]),'预计空均');
  base.air={...base.air,value:'320',power:{min:320,max:320}};selected=0;tree=render();
  assert.equal(text(all(tree,n=>n.props.className==='paa-map-airstrike-state')[0]),'预计空均','uses 215 land-base AA, not fleet AA 209');
});

test('base air state respects exact borders, ranges and missing data',()=>{
  const compare=(min,max,enemy=100)=>landBaseAirState({power:{min,max}},{landBaseAirPower:enemy});
  assert.equal(compare(300,300),'预计空确');assert.equal(compare(150,150),'预计空优');
  assert.equal(compare(67,67),'预计空均');assert.equal(compare(34,34),'预计空劣');
  assert.equal(compare(33,33),'预计丧失');assert.equal(compare(149,150),'预计空均～空优');
  assert.equal(compare(0,0,0),'无航空战');assert.equal(compare(1,1,0),'预计空确');
  assert.equal(compare(0,1,0),'预计无航空战～空确');assert.equal(compare(0,0,2),'预计丧失');
  assert.equal(compare(null,100),'制空待确认');assert.equal(compare(150,100),'制空待确认');
  assert.equal(landBaseAirState({power:{min:100,max:100}},null),'制空待确认');
});

const formationPreview=(area,nodeId,formationIndex,own,options={})=>preview(h,{
  profile:previewForMap(area),nodeId,formationIndex,compact:true,nodePopup:true,showDetails:true,enemyPortrait:()=>null,
  airbases:[{id:1,targets:[nodeId,nodeId],slots:[],air:{label:'出击制空',value:String(own),power:{min:own,max:own}}}],...options
});
const label=(tree,cls)=>all(tree,n=>n.props.className===cls)[0]?.children[0];

test('selected formation, not the node maximum, controls ordinary and first-wave air',()=>{
  for(const [area,id,index,own,normal,base,state] of [
    ['6-4','C',4,39,24,29,'预计空均'],['6-4','H',0,39,24,29,'预计空均'],
    ['7-4','J',0,2,0,2,'预计空均'],['7-4','P',4,236,136,137,'预计空优'],['7-4','P',5,236,157,158,'预计空均'],
    ['6-5','M',0,320,209,215,'预计空均'],['6-5','M',1,212,312,318,'预计空劣']]){
    const tree=formationPreview(area,id,index,own);
    assert.equal(label(tree,'paa-map-formation-air'),`制空 ${normal}`);
    assert.equal(label(tree,'paa-map-formation-base-air'),`对陆航首波制空 ${base}`);
    assert.equal(label(tree,'paa-map-airstrike-state'),state,`${area} ${id} #${index+1}`);
  }
  for(const id of ['B','J']){
    const tree=formationPreview('6-5',id,0,300);
    assert.equal(label(tree,'paa-map-airstrike-state'),'无航空战');
    assert.equal(label(tree,'paa-map-formation-base-air'),undefined);
  }
});

test('a missing or conflicting live master never turns ordinary power into a base-air estimate',()=>{
  const enemy=require('../../src/domain/combat/enemy_land_air'),{store}=require('../helpers/air_support_fixture')();
  const draw=()=>formationPreview('6-4','C',4,39,{enemyEquipmentIndex:enemy.equipmentIndex(store)});
  const scout=Object.values(store.const.$equips).find(e=>e.api_name==='深海棲艦偵察機');
  assert.equal(label(draw(),'paa-map-airstrike-state'),'预计空均');
  scout.api_tyku=0;
  assert.equal(label(draw(),'paa-map-airstrike-state'),'预计空优','in-place AA changes are re-read');
  scout.api_tyku=null;
  let tree=draw();
  assert.equal(label(tree,'paa-map-formation-air'),'制空 24');
  assert.equal(label(tree,'paa-map-formation-base-air'),'对陆航首波制空 待确认');
  assert.equal(label(tree,'paa-map-airstrike-state'),'制空待确认');
  const options={enemyEquipmentIndex:enemy.equipmentIndex(store)};
  tree=formationPreview('6-5','M',0,320,options);
  assert.equal(label(tree,'paa-map-airstrike-state'),'预计空均','the independent verified 215 note remains usable');
  scout.api_tyku=1;
  const fighter=Object.values(store.const.$equips).find(e=>e.api_name==='深海棲艦戦 Mark.II');
  fighter.api_tyku++;
  assert.equal(label(draw(),'paa-map-airstrike-state'),'制空待确认');
});

test('slot and stage caveats belong only to the selected formation in each locale',()=>{
  const i18n=require('../../src/shared/i18n'),previous=i18n.getLocale();
  const note=(area,id,i)=>label(formationPreview(area,id,i,100),'paa-result-warning');
  try{
    for(const [locale,slots,stage,none] of [
      ['zh-CN',/各槽搭载数为估算值/,/已观测.*未按血条阶段细分/,'无航空战'],
      ['zh-TW',/各槽搭載數為估算值/,/已觀測.*未按血條階段細分/,'無航空戰'],
      ['ja-JP',/スロット別搭載数は推定値/,/出現記録.*ゲージ段階別.*不明/,'航空戦なし']]){
      i18n.setLocale(locale);
      assert.match(note('7-4','P',4),slots);assert.match(note('6-4','N',1),slots);
      assert.equal(note('7-4','P',5),undefined);
      for(const [i,row] of nodeFormations('6-4','K').entries()){
        if(row.stageUncertain)assert.match(note('6-4','K',i),stage);
        else assert.equal(note('6-4','K',i),undefined);
      }
      assert.equal(label(formationPreview('6-5','B',0,0),'paa-map-airstrike-state'),none);
    }
    assert(nodeFormations('6-4','K').some(row=>row.stageUncertain&&row.enemyAirPower===132));
  }finally{i18n.setLocale(previous);}
});

test('enlarged battle formations use one ordered fleet column or separate main and escort columns',()=>{
  for(const [area,id,combined] of [['1-4','H',false],['6-5','M',true]]){
    const formation=nodeFormations(area,id)[0],tree=preview(h,{profile:previewForMap(area),nodeId:id,
      onNode(){},onBackground(){},compact:true,nodePopup:true,showDetails:true,enemyPortrait:e=>h('img',{alt:e.name})});
    const fleets=all(tree,n=>n.props.className==='paa-map-enemy-fleets')[0];assert(fleets);
    assert.equal(fleets.props['data-combined'],combined);
    assert.equal(all(tree,n=>n.props['aria-label']==='节点详情')[0].props['data-combined'],combined);
    const groups=all(fleets,n=>n.props.className==='paa-map-enemy-group');assert.equal(groups.length,combined?2:1);
    assert.deepEqual(all(groups[0],n=>n.type==='img').map(n=>n.props.alt),formation.ships.map(s=>s.name));
    if(combined)assert.deepEqual(all(groups[1],n=>n.type==='img').map(n=>n.props.alt),formation.escort.map(s=>s.name));
  }
});

test('both map sizes mark selected airbase targets and the enlarged node details show each team and wave',()=>{
  const profile=previewForMap('6-5'),teams=[{id:1,name:'第一航空队',targets:['I','M'],air:{label:'出击制空',value:'123'},
    slots:[{number:1,name:'一式陸攻 ★2',item:{name:'一式陸攻'},count:'18/18'},{number:2,name:'空槽',item:null}]},
    {id:2,name:'第二航空队',targets:['I','I'],air:{label:'出击制空',value:'95'},slots:[]}];
  const shared={profile,nodeId:'I',onNode(){},onBackground(){},compact:true,nodePopup:true,showDetails:true,airbases:teams};
  for(const fixedNodes of [false,true]){
    const tree=preview(h,{...shared,fixedNodes,textOnly:!fixedNodes,enemyPortrait:e=>h('img',{alt:e.name}),equipmentIcon:()=>null});
    const markers=all(tree,n=>n.props.className==='paa-map-airstrike-marker');assert.equal(markers.length,3);
    const rings=all(tree,n=>n.props.className==='paa-map-airstrike-ring');assert.equal(rings.length,0);
    const selected=preview(h,{...shared,fixedNodes,textOnly:!fixedNodes,airstrikePreview:{id:2}});
    const selectedNodes=all(selected,n=>n.props.className?.startsWith('paa-map-node ')&&
      all(n,child=>child.props.className==='paa-map-airstrike-ring').length);
    assert.deepEqual(selectedNodes.map(n=>n.props.key),['I']);
    const first=preview(h,{...shared,fixedNodes,textOnly:!fixedNodes,airstrikePreview:{id:1}});
    assert.deepEqual(all(first,n=>n.props.className?.startsWith('paa-map-node ')&&
      all(n,child=>child.props.className==='paa-map-airstrike-ring').length).map(n=>n.props.key).sort(),['I','M']);
    const missing=preview(h,{...shared,fixedNodes,textOnly:!fixedNodes,airstrikePreview:{id:3}});
    assert.equal(all(missing,n=>n.props.className==='paa-map-airstrike-ring').length,0);
    const target=all(tree,n=>['img','button'].includes(n.props.role)&&n.props['aria-label']?.startsWith('I 点'))[0];
    const details=all(tree,n=>n.props['aria-label']==='攻击此点的基地航空队');
    if(!fixedNodes){assert.equal(details.length,0);assert.match(target.props['data-tooltip'],/第一航空队第 1 波/);
      assert.match(target.props['data-tooltip'],/第二航空队第 1、2 波/);continue;}
    assert.equal(target.props['data-tooltip'],undefined,'the selected node does not compete with its open details');
    const otherNode=all(tree,n=>n.props.role==='button'&&n.props['aria-label']?.startsWith('M 点'))[0];
    assert.match(otherNode.props['data-tooltip'],/基地航程 5/,'other nodes keep their hover hints');
    const popover=all(tree,n=>n.props['aria-label']==='节点详情')[0];
    const content=n=>typeof n==='string'?n:(n?.children||[]).map(content).join(' ');
    assert.match(content(popover),/I 点.*基地航程 3/);
    assert.equal(details.length,1);assert.equal(all(details[0],n=>n.props.className==='paa-map-airstrike-unit').length,2);
    const text=n=>typeof n==='string'?n:(n?.children||[]).map(text).join(' ');
    assert.match(text(details[0]),/第一航空队.*第 1 波.*出击制空 123/);
    assert.match(text(details[0]),/一式陸攻 ★2.*18\/18/);
    assert.match(text(details[0]),/第二航空队.*第 1、2 波/);
    assert.equal(all(tree,n=>n.props['aria-label']==='敌方编成例').length,2,'tab list and formation section remain available');
  }
  const other=preview(h,{...shared,nodeId:'F',enemyPortrait:e=>h('img',{alt:e.name})});
  assert.equal(all(other,n=>n.props['aria-label']==='攻击此点的基地航空队').length,0);
  const offRoute=preview(h,{...shared,profile:{...profile,highlightPaths:[['B','F','I','J','M']]},nodeId:'C',
    airbases:[{...teams[0],targets:['C','C']}],enemyPortrait:e=>h('img',{alt:e.name})});
  const text=n=>typeof n==='string'?n:(n?.children||[]).map(text).join(' ');
  assert.match(text(all(offRoute,n=>n.props['aria-label']==='节点详情')[0]),/不在当前路线.*不会生效/);
});

test('closing the enlarged node details restores its tooltip, and unknown range stays explicit',()=>{
  const profile=previewForMap('6-5'),shared={profile,onNode(){},onBackground(){},compact:true,fixedNodes:true,nodePopup:true,enemyPortrait:e=>h('img',{alt:e.name})};
  const find=(tree,id)=>all(tree,n=>n.props.role==='button'&&n.props['aria-label']?.startsWith(`${id} 点`))[0];
  let tree=preview(h,{...shared,nodeId:'M',showDetails:true});assert.equal(find(tree,'M').props['data-tooltip'],undefined);
  const text=n=>typeof n==='string'?n:(n?.children||[]).map(text).join(' ');
  assert.match(text(all(tree,n=>n.props['aria-label']==='节点详情')[0]),/M 点.*Boss 战.*基地航程 5/);
  tree=preview(h,{...shared,nodeId:null,showDetails:false});assert.match(find(tree,'M').props['data-tooltip'],/基地航程 5/);
  tree=preview(h,{...shared,nodeId:'K',showDetails:true});assert.match(text(all(tree,n=>n.props['aria-label']==='节点详情')[0]),/基地航程 待确认/);
  const normal=preview(h,{...shared,profile:previewForMap('1-4'),nodeId:'H',showDetails:true});
  assert.doesNotMatch(text(all(normal,n=>n.props['aria-label']==='节点详情')[0]),/基地航程/);
});
