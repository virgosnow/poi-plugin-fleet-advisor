'use strict';
const nodeFormations=require('./node_formations');
const V=require('../models/presentation_model');
const {t}=require('../../shared/i18n');
const localized=require('./map_localization');
const {rewardLines}=require('./node_rewards');
const {actualMapLayout,bossSymbol,startSymbol,bossDisplaySymbol}=require('./map_assets');
const {stagePreview}=require('./phase_visibility');
const {airbasePosition,airbaseSymbol}=require('./airbase_markers');
const {mapPan}=require('./map_pan');
const airstrike=require('./airstrike_overlay');
const {probabilityMarkers,layoutProbabilityLabels,reprojectProbabilityLabels}=require('./route_probabilities');
const {glyph:sauryGlyph}=require('../components/saury_icon');
const {maps:landBaseMaps}=require('../../../data/sortie/land_base/maps.json');
const {nodeRadius:landBaseNodeRadius}=require('../../domain/combat/land_base');
// Color and shape communicate encounter types independently of route selection.
// Unknown nodes keep their own marker; lack of enemies is not a no-battle proof.
const TYPES={
  battle:{label:'水上战',color:'#ff9a89',background:'#512c32',icon:'battle'},
  nightBattle:{label:'夜战',color:'#d2adff',background:'#3b2d56',icon:'night'},
  asw:{label:'对潜战',color:'#83c9ff',background:'#1d405c',icon:'asw'},
  aerialCombat:{label:'航空战',color:'#ffc879',background:'#523a20',icon:'air'},
  aerialRaid:{label:'空袭',color:'#ffa9d2',background:'#542d46',icon:'raid'},
  airRecon:{label:'航空侦察',color:'#b8d16b',background:'#354329',icon:'air'},
  resources:{label:'资源',color:'#95e0ab',background:'#254a37',icon:'resource'},
  transport:{label:'运输卸载',color:'#95e0ab',background:'#254a37',icon:'resource'},
  whirlpool:{label:'涡潮',color:'#ffe08c',background:'#514424',icon:'whirlpool'},
  noBattle:{label:'无战斗',color:'#c1cbd7',background:'#293a4b',icon:'quiet'},
  activeBranch:{label:'能动分岐',color:'#91e5dc',background:'#234848',icon:'branch'},
  start:{label:'出发',color:'#c1cbd7',background:'#293a4b',icon:'start'},
  unknown:{label:'资料不足',color:'#aebacb',background:'#303b4b',icon:'unknown'}
};
const typeOf=kind=>TYPES[kind]||TYPES[kind==='item'?'resources':'unknown'];
const canonicalKind=kind=>['item','transport'].includes(kind)?'resources':kind;
// Game vocabulary, adapted around a clear central letter: night double rings,
// red incoming / blue outgoing air arrows. All cues fit the same circular bounds.
const compactMarker=(h,{x,y,radius,kind,letter=false})=>{
  const air=['aerialCombat','aerialRaid'].includes(kind);
  const filled=!letter&&!air&&!['nightBattle','asw','activeBranch','whirlpool','airRecon'].includes(kind);
  const arrow=(color,rotation)=>h('g',{className:`paa-map-air-arrow ${color}`,
    transform:`translate(${x} ${y}) scale(${radius}) rotate(${rotation})`},
    // A true 150-degree circular arc; the arrowhead follows its end tangent.
    h('path',{d:'M 0 -.88 A .88 .88 0 0 0 -.44 .762',className:'paa-map-air-arc'}),
    h('path',{d:'M -.17 .918 L -.54 .821 L -.40 .579 Z',className:'paa-map-air-head'}));
  return [
    h('circle',{cx:x,cy:y,r:radius,className:'paa-map-node-halo'}),
    h('circle',{cx:x,cy:y,r:radius,className:`paa-map-node-body${air?' paa-map-air-body':''}${kind==='whirlpool'?' paa-map-whirlpool-body':''}`,
      style:{fill:filled?'var(--paa-node-color)':'var(--paa-node-background)'}}),
    kind==='nightBattle'?h('circle',{cx:x,cy:y,r:radius*.75,className:'paa-map-node-inner'}):null,
    kind==='whirlpool'?h('path',{
      // The labelled version curls along the lower rim, below the text baseline.
      d:letter?'M .78 .40 C 1.10 -.26 .44 -1.08 -.30 -.86 C -1.07 -.65 -1.12 .39 -.52 .78 C -.08 1.08 .63 .86 .51 .57 C .44 .39 .13 .40 .10 .62':
        'M .78 .40 C 1.10 -.26 .44 -1.08 -.30 -.86 C -1.07 -.65 -1.12 .39 -.52 .78 C -.04 1.10 .66 .72 .49 .17 C .37 -.27 -.20 -.37 -.36 -.03 C -.48 .22 -.18 .40 .04 .23',
      transform:`translate(${x} ${y}) scale(${radius})`,className:'paa-map-whirlpool-spiral'}):null,
    kind==='asw'?h('path',{d:`M ${x-radius*.42} ${y+radius*.56} q ${radius*.14} ${-radius*.15} ${radius*.28} 0 t ${radius*.28} 0 t ${radius*.28} 0`,className:'paa-map-asw-wave'}):null,
    kind==='activeBranch'?h('path',{d:'M -.65 0 H .65 M -.37 -.28 L -.65 0 L -.37 .28 M .37 -.28 L .65 0 L .37 .28',
      transform:letter?`translate(${x} ${y+radius*.64}) scale(${radius*.56} ${radius*.36})`:
        `translate(${x} ${y}) scale(${radius})`,className:'paa-map-branch-fork'}):null,
    kind==='airRecon'?h('path',{
      d:'M 0 -.88 Q .13 -.88 .13 -.65 V -.25 L .80 .16 V .38 L .13 .12 V .60 L .35 .76 V .90 L 0 .80 L -.35 .90 V .76 L -.13 .60 V .12 L -.80 .38 V .16 L -.13 -.25 V -.65 Q -.13 -.88 0 -.88 Z',
      transform:letter?`translate(${x} ${y+radius*.64}) scale(${radius*.35}) rotate(90)`:
        `translate(${x} ${y}) scale(${radius*.83})`,className:'paa-map-recon-plane'}):null,
    ...(air?[arrow('incoming',0),...(kind==='aerialCombat'?[arrow('outgoing',180)]:[])]:[])
  ];
};
const compactRadius=(onRoute,real,largeSymbol=false)=>onRoute?(real?44:16):largeSymbol?(real?30.5:11):(real?14:6);
// A billowing plume with a curled tail and low drifting wisps, drawn in badge units.
const smokeGlyph=(h,tip)=>h('g',{className:'paa-map-smoke-marker',role:'img','aria-label':tip,'data-tooltip':tip,
  transform:'scale(.1)'},
  h('rect',{x:-12,y:-11,width:24,height:22,rx:9,fill:'#263849',stroke:'#c0d9ed',strokeWidth:1.4}),
  h('path',{fill:'#f6fbff',d:'M-6 6 C-8 1 1 2 -3 -1 C-9 0 -10 -6 -5 -6 C-4 -10 2 -10 3 -7 C10 -9 11 -1 6 -1 C5 4 -4 2 -6 6 Z'}),
  h('path',{fill:'none',stroke:'#b9d5ea',strokeWidth:2,strokeLinecap:'round',d:'M-2 5 Q1 3 4 4 T9 3 M-7 8 Q-4 6 0 7 T5 7'}));
function nodeBadges(h,{node,radius,onRoute,strikes,sauryTip,smoke,selected}){
  if(!strikes.length&&!sauryTip&&!smoke)return null;
  const marks=strikes.map(({base})=>({key:base.id,icon:airstrike.badge(h,{id:base.id,selected:base.id===selected})}));
  if(sauryTip)marks.splice(1,0,{key:'fish',icon:h('g',{className:'paa-map-saury-marker',role:'img','aria-label':sauryTip,'data-tooltip':sauryTip},
    h('circle',{className:'paa-saury-badge',r:1}),...sauryGlyph(h),
    h('circle',{className:'paa-saury-hit',r:1.2,style:{fill:'transparent',stroke:'none',pointerEvents:'all'}}))});
  if(smoke)marks.push({key:'smoke',icon:smokeGlyph(h,smoke)});
  // Coordinates are badge radii. A fifth badge gets its own space above the
  // letter, with the upper two (including the wide plane) spread to the sides.
  const unit=radius*(onRoute?.48:.85),corner=.90*radius/unit;
  const x=strikes.length?Math.max(corner,1.52):corner,y=strikes.length?Math.max(corner,1.2):corner;
  const anchors=marks.length===5?[[-2.8,-y],[2.8,-y],[-x,y],[x,y],[0,-radius/unit-.85]]:
    marks.length===1?[[x,-y]]:[[-x,-y],[x,-y],
    ...(marks.length===3?[[0,radius/unit+.85]]:[[-x,y],[x,y]])];
  return h('g',{className:'paa-map-node-badges',transform:`translate(${node.x} ${node.y}) scale(${unit})`},
    h('g',{'data-strike-size':strikes.length||smoke?true:undefined},...marks.map(({key,icon},i)=>
      h('g',{key,'data-badge-radius':key==='fish'?1.2:key==='smoke'?1.4:1.5,
        transform:`translate(${anchors[i][0]} ${anchors[i][1]})`},icon))));
}
function nodeLayers(nodes,active,tracks,renderNode){
  if(!tracks)return nodes.map(renderNode);
  const ordinary=[],highlighted=[];
  for(const node of nodes){
    const layer=active.has(node.id)?highlighted:ordinary;
    layer.push(renderNode(node));
  }
  return [...ordinary,tracks,...highlighted];
}
const selectionMarker=(h,node,radius,real)=>{
  const r=radius+(real?12:5),length=r*.42,x=node.x,y=node.y;
  // Corner brackets describe selection, independently of circular encounter cues.
  const d=[[-1,-1],[1,-1],[-1,1],[1,1]].map(([dx,dy])=>
    `M ${x+dx*r} ${y+dy*(r-length)} V ${y+dy*r} H ${x+dx*(r-length)}`).join(' ');
  return h('g',{className:'paa-map-selection','data-node-id':node.id,'aria-hidden':true},
    h('path',{d,className:'paa-map-selection-shadow'}),h('path',{d,className:'paa-map-selection-frame'}));
};
// Enlarged maps use screen-sized markers, while positions and route sprites
// still follow the map's viewBox. Never scale a node around the map origin.
const mapGeometryRef=(layout,compact,fixedNodes)=>{
  let observer,scaledMarkers=[],scaledBadges=[],settleTimer=null;
  return svg=>{
    observer?.disconnect();
    if(settleTimer!==null){clearTimeout(settleTimer);settleTimer=null;}
    // React does not own these transforms. Clear them when this ref is
    // replaced, so a reused circle cannot retain the enlarged-map scale.
    for(const marker of scaledMarkers)marker.removeAttribute('transform');
    for(const badge of scaledBadges)badge.removeAttribute('transform');
    scaledMarkers=[];scaledBadges=[];if(!svg)return;
    const resize=()=>{
      const matrix=svg.getScreenCTM(),scale=matrix&&Math.hypot(matrix.a,matrix.b);
      if(!scale)return;
      scaledMarkers=compact&&fixedNodes?[...svg.querySelectorAll('[data-marker-radius]')]:[];
      for(const marker of scaledMarkers){
        const {markerX:x,markerY:y,markerRadius:radius,markerPixels:pixels}=marker.dataset;
        marker.setAttribute('transform',`translate(${x} ${y}) scale(${pixels/(radius*scale)}) translate(${-x} ${-y})`);
      }
      for(const badge of scaledBadges)badge.removeAttribute('transform');
      scaledBadges=[...svg.querySelectorAll('[data-strike-size]')];
      for(const mark of scaledBadges){
        const matrix=mark.parentNode.getScreenCTM(),unit=matrix&&Math.hypot(matrix.a,matrix.b);
        if(unit>0)mark.setAttribute('transform',`scale(${Math.max(1,6.5/unit)})`);
      }
      const transitioning=()=>!!svg.closest?.('.paa-wb-left:is([data-map-transition],[data-result-transition])');
      if(transitioning()){
        if(!reprojectProbabilityLabels(svg))layoutProbabilityLabels(svg,layout,compact,fixedNodes);
        if(settleTimer!==null)clearTimeout(settleTimer);
        const settle=()=>{settleTimer=null;if(!svg.isConnected)return;
          if(transitioning()){settleTimer=setTimeout(settle,100);return;}
          // A transformed chart layer finishes without another SVG resize.
          // Recheck screen-sized badges as well as probability labels.
          resize();};
        settleTimer=setTimeout(settle,100);
      }else layoutProbabilityLabels(svg,layout,compact,fixedNodes);
    };
    const ResizeObserver=svg.ownerDocument.defaultView.ResizeObserver;
    if(ResizeObserver){observer=new ResizeObserver(resize);observer.observe(svg);}
    resize();
  };
};
const ICONS={
  battle:'M3 3L15 15M11 15L15 11M2 6L6 2M15 3L3 15M3 11L7 15M12 2L16 6',
  night:'M12 2A7 7 0 1 0 16 12A7 7 0 0 1 12 2',
  asw:'M3 7H12A3 3 0 0 1 12 13H3A3 3 0 0 1 3 7ZM7 7V4H10V7M15 9L17 7M15 11L17 13M2 16H16',
  air:'M9 2V16M2 9L9 6L16 9M5 15L9 13L13 15',
  raid:'M9 1V10M2 7L9 4L16 7M6 14L9 17L12 14M9 12V17',
  resource:'M3 5H15V16H3ZM3 8H15M9 5V16M6 5L4 2M12 5L14 2',
  whirlpool:'M16 10A7 7 0 1 1 9 2A5 5 0 0 1 14 7A4 4 0 0 1 10 12A2 2 0 0 1 8 8H10',
  quiet:'M4 9H14',branch:'M9 16V9M9 9L3 3M9 9L15 3M3 7V3H7M11 3H15V7',
  start:'M9 16V2M3 8L9 2L15 8',unknown:'M5 5A4 4 0 1 1 9 9V11M9 15V16'
};
const icon=(h,type,props={})=>h('svg',{viewBox:'0 0 18 18',...props,'aria-hidden':true},
  h('path',{d:ICONS[type.icon],fill:'none',stroke:'currentColor',strokeWidth:1.7,
    strokeLinecap:'round',strokeLinejoin:'round'}));
const gameIcon=(h,symbol,className,{clipId,...props}={})=>h('svg',{viewBox:`${symbol.frame.x} ${symbol.frame.y} ${symbol.frame.w} ${symbol.frame.h}`,
  ...props,className,overflow:'hidden','aria-hidden':true},
  clipId?h('defs',null,h('clipPath',{id:clipId,clipPathUnits:'userSpaceOnUse'},
    h('rect',{x:symbol.frame.x,y:symbol.frame.y,width:symbol.frame.w,height:symbol.frame.h}))):null,
  h('image',{href:symbol.image,width:symbol.width,height:symbol.height,clipPath:clipId?`url(#${clipId})`:undefined}));
// The original game sprite with its transparent edge tightened and padded.
const bossIcon=(h,props)=>gameIcon(h,bossDisplaySymbol,'paa-map-boss-icon',props);
const startIcon=(h,props)=>gameIcon(h,startSymbol,'paa-map-start-icon',props);

// Use the SVG transform rather than click coordinates, so keyboard selection,
// resized dialogs and letterboxed maps keep the detail next to the same node.
const nodePopoverRef=focus=>{
  let observer,scroll;
  const place=element=>{
    const frame=element.parentElement,svg=frame.querySelector('svg[role="group"]'),matrix=svg?.getScreenCTM();
    if(!matrix)return;
    const point=svg.createSVGPoint();point.x=focus.x;point.y=focus.y;
    const anchor=point.matrixTransform(matrix),bounds=frame.getBoundingClientRect();
    if(!bounds.width||!bounds.height)return;
    const x=(anchor.x-bounds.left)*frame.clientWidth/bounds.width,y=(anchor.y-bounds.top)*frame.clientHeight/bounds.height;
    const gap=20,pad=8,w=element.offsetWidth,h=element.offsetHeight;
    const left=x+gap+w<=frame.clientWidth-pad?x+gap:x-gap-w;
    element.style.left=`${Math.max(pad,Math.min(frame.clientWidth-w-pad,left))}px`;
    element.style.top=`${Math.max(pad,Math.min(frame.clientHeight-h-pad,y-h/2))}px`;
    element.style.visibility='visible';
  };
  let onScroll;
  return element=>{
    observer?.disconnect();scroll?.removeEventListener('scroll',onScroll);
    if(!element)return;
    onScroll=()=>place(element);scroll=element.parentElement.querySelector('.paa-map-scroll');
    scroll?.addEventListener('scroll',onScroll,{passive:true});
    const ResizeObserver=element.ownerDocument.defaultView.ResizeObserver;
    if(ResizeObserver){observer=new ResizeObserver(onScroll);observer.observe(element.parentElement);observer.observe(element);}
    place(element);
  };
};

module.exports=function routePreview(h,{Dropdown,profile,pathIndex,nodeId,onPath,onNode,disabled,
  mapMode='actual',zoomed=false,onMode,onZoom,onExpand,onPreviousRoute,onNextRoute,idSuffix='',onAssetError,assetError,mapAsset,compact=false,fixedNodes=false,showDetails=true,nodePopup=false,enemyPortrait,showPaths=true,onBackground,textOnly=false,
  airbases=[],airstrikePreview,FlightLayer,sauryPoints,threatNodes,ownFormations,smokeHints,equipmentIcon,enemyEquipmentIndex,hqLevel,formationIndex=0,onFormationIndex}){
  const compactColors={battle:'#ff767b',nightBattle:'#b180ed',asw:'#ff767b',aerialCombat:'#ff767b',aerialRaid:'#ff767b',airRecon:'#b8d16b',resources:'#9bd65c',whirlpool:'#d2baff',noBattle:'#53c9ee',activeBranch:'#53c9ee',start:'#53c9ee',unknown:'#d9e1ea'};
  const compactBackgrounds={battle:'#482d38',asw:'#482d38',nightBattle:'#3e2d5c',whirlpool:'#443c5b',aerialCombat:'#253646',aerialRaid:'#3f2d38',resources:'#30472e',airRecon:'#354329',noBattle:'#203e50',activeBranch:'#203e50',start:'#203e50'};
  const nodeColor=(kind,type)=>compact?(compactColors[canonicalKind(kind)]||type.color):type.color;
  const paths=profile?.routePaths||[],path=paths[pathIndex]?.nodes||profile?.examples?.[0]||[];
  const actual=mapMode==='actual'?actualMapLayout(profile?.area,profile?.mapPreview,path,mapAsset,profile?.phase,profile?.highlightPaths):null;
  const layout=actual||V.mapLayout(stagePreview(profile?.area,profile?.mapPreview,profile?.phase,[path,...(profile?.highlightPaths||[])]));
  if(!layout)return h('div',{className:'paa-map-empty'},t('路线地图待确认'));
  const travels=(profile.highlightPaths||[path]).filter(nodes=>nodes.length).map(nodes=>{
    const start=actual?.edges.find(edge=>edge.to===nodes[0]&&edge.from.startsWith('start#'))?.from;
    return [start||layout.startId||'start',...nodes];
  }).filter(travel=>!profile.phase||travel.slice(1).every((to,i)=>layout.edges.some(edge=>edge.from===travel[i]&&edge.to===to)));
  const active=new Set(travels.flat()),activeEdges=new Set(travels.flatMap(travel=>travel.slice(1).map((to,i)=>`${travel[i]}>${to}`)));
  const positions=new Map(layout.nodes.map(n=>[n.id,n]));
  const airTargets=new Map();
  for(const base of airbases||[])for(const [wave,node] of (base.targets||[]).slice(0,2).entries()){
    if(!node||!positions.has(node))continue;
    const groups=airTargets.get(node)||[];
    let group=groups.find(entry=>entry.base.id===base.id);
    if(!group){group={base,waves:[]};groups.push(group);}
    group.waves.push(wave+1);airTargets.set(node,groups);
  }
  const airbase=airbasePosition(profile?.area,layout);
  const hasLandBase=landBaseMaps.some(map=>map.id===profile?.area&&map.available);
  const targetRadius=id=>airTargets.get(id)?.[0]?.base.radii?.[id]??landBaseNodeRadius(profile.area,id);
  const threat=profile.highlightPaths?.length>1?profile.threat:paths[pathIndex]?.threat||profile.threat;
  // The small workbench map is hover-only, even when the enlarged map still
  // has a selected node. Keep that selection confined to the enlarged map.
  const focus=textOnly?null:positions.get(nodeId)||(showDetails?(positions.get(threat?.node)||positions.get(path.at(-1))):null);
  const ownFormation=node=>ownFormations&&active.has(node.id)&&['battle','nightBattle','asw','aerialCombat','aerialRaid'].includes(node.kind)?ownFormations.get(node.id):null;
  const focusFormation=focus&&ownFormation(focus),focusSmoke=focusFormation&&smokeHints?.get(focus.id);
  const focusEnemies=focus?.enemyFamilies||focus?.enemies||[];
  const rewards=rewardLines(profile.area,focus);
  const tint=`paa-route-tint-${profile.area||'schematic'}${idSuffix}`;
  const mutedTint=`${tint}-muted`;
  const nodeMask=`${tint}-node-mask`;
  const nodeRadius=node=>compact?compactRadius(active.has(node.id),layout.real,node.boss||node.id.startsWith('start')):layout.real?19:14;
  const nodePixels=node=>node.id.startsWith('start')&&!active.has(node.id)?22.5:
    node.boss||node.id.startsWith('start')?(active.has(node.id)?24:18):active.has(node.id)?16:8;
  const fixedSize=compact&&fixedNodes;
  const flight=airstrikePreview&&airstrike.flightLayers(h,{layout,airbase,positions,base:airbases.find(base=>base.id===airstrikePreview.id),
    fixedSize,FlightLayer,impactRadius:fixedSize?nodePixels:nodeRadius});
  const markerSize=node=>fixedSize?{'data-marker-x':node.x,'data-marker-y':node.y,
    'data-marker-radius':nodeRadius(node),'data-marker-pixels':nodePixels(node)}:{};
  let spriteIndex=0;
  const sprite=(frame,x=0,y=0,highlight=false)=>{
    const part=layout.images?.find(image=>frame.frame.y>=image.offsetY&&frame.frame.y+frame.frame.h<=image.offsetY+image.height);
    const clip=`${tint}-clip-${spriteIndex++}`;
    return h('g',{transform:`translate(${x} ${y})`},
      h('defs',null,h('clipPath',{id:clip,clipPathUnits:'userSpaceOnUse'},
        h('rect',{x:0,y:0,width:frame.sourceSize.w,height:frame.sourceSize.h}))),
      h('g',{clipPath:`url(#${clip})`},h('image',{href:part?.image||layout.image,
      x:frame.spriteSourceSize.x-frame.frame.x,y:frame.spriteSourceSize.y-frame.frame.y+(part?.offsetY||0),
      width:part?.width||layout.spriteWidth,height:part?.height||layout.spriteHeight,
      filter:highlight?`url(#${highlight==='muted'?mutedTint:tint})`:undefined,onError:onAssetError})));
  };
  const approximate=layout.real&&layout.edges.some(e=>activeEdges.has(`${e.from}>${e.to}`)&&!e.sprite);
  const formations=showDetails&&nodePopup&&!textOnly&&focus&&nodeId?nodeFormations.nodeFormations(profile.area,focus.id,profile.encounterStage,profile.phase,enemyEquipmentIndex):[];
  const selectedFormation=formations[formationIndex]||formations[0];
  const sample=nodeFormations.formationSample(profile,focus,formations,selectedFormation,hqLevel);
  const availability=selectedFormation?.availability;
  const mixedStages=(!profile.encounterStage||profile.encounterStage==='unknown')&&
    formations.some(row=>row.availability||row.finalForm===true);
  const showBaseAir=hasLandBase&&selectedFormation&&!selectedFormation.noAirBattle;
  const focusedAirbases=focus?airTargets.get(focus.id)||[]:[];
  const focusOffRoute=focusedAirbases.length&&profile.highlightPaths?.length&&!active.has(focus.id);
  const focusRadius=hasLandBase&&focus&&!focus.id.startsWith('start')?targetRadius(focus.id):null;
  const enemyGrid=(ships,label)=>h('div',{className:'paa-map-enemy-group',key:label},
    label?h('small',{className:'paa-map-enemy-group-label'},t(label)):null,
    h('div',{className:'paa-map-enemy-grid'},...ships.map((enemy,k)=>
      h('div',{key:k,className:'paa-map-enemy-card'},enemyPortrait?.(enemy),
        h('div',{className:'paa-map-enemy-info'},
          h('span',{'data-tooltip':localized.enemyName(enemy),'data-tooltip-overflow':true,tabIndex:0},localized.enemyName(enemy)),
          h('small',null,`HP ${enemy.hp??t('待确认')}`))))));
  const detail=showDetails&&focus?[
    h('div',{key:'heading',className:'paa-map-node-heading'},
      h('strong',null,focus.id.startsWith('start')?t('出发'):`${t('map.node',{node:focus.id})} · ${focus.boss?t('map.bossBattle'):''}${t(V.nodeKind[focus.kind]||'资料不足')}${focus.target&&!focus.boss?t('map.targetSuffix'):''}`),
      hasLandBase&&!focus.id.startsWith('start')?h('span',{className:'paa-map-node-radius'},t('map.radius',{radius:focusRadius===null?t('待确认'):focusRadius})):null),
    focusFormation?h('strong',{key:'own-formation',className:'paa-map-own-formation'},focusFormation):null,
    focusSmoke?h('div',{key:'smoke',className:'paa-map-smoke-details'},focusSmoke):null,
    rewards.length?h('div',{key:'rewards',className:'paa-map-node-rewards'},
      ...rewards.map((line,i)=>h('div',{key:i},line))):null,
    !textOnly&&focusOffRoute?h('span',{key:'off-route',className:'paa-result-warning'},t('此点不在当前路线，基地攻击不会生效')):null,
    !textOnly&&focusedAirbases.length?h('div',{key:'airbases',className:'paa-map-airstrike-details','aria-label':t('攻击此点的基地航空队')},
      h('strong',null,t('基地航空队')),...focusedAirbases.map(({base,waves})=>h('div',{key:base.id,className:'paa-map-airstrike-unit'},
        h('div',{className:'paa-map-airstrike-heading'},h('strong',null,localized.airbaseName(base)),
          h('span',null,t('map.wave',{waves:waves.join('、')})),h('span',null,`${t(base.air.label)} ${t(base.air.value)}`),
          h('span',{className:'paa-map-airstrike-state','data-tooltip':t('按当前飞机数量与所选敌方编成例估算首波制空状态')},
            localized.airState(nodeFormations.landBaseAirState(base.air,selectedFormation)))),
        h('div',{className:'paa-map-airstrike-slots'},...base.slots.map(slot=>h('div',{key:slot.number,className:'paa-map-airstrike-slot'},
          h('span',{className:'paa-map-airstrike-slot-number'},slot.number),
          slot.item&&equipmentIcon?h(equipmentIcon,{item:slot.item}):h('span',{className:'paa-map-airstrike-empty'},'—'),
          h('span',{className:'paa-map-airstrike-slot-name','data-tooltip':slot.name,'data-tooltip-overflow':true,tabIndex:0},slot.name),
          slot.count?h('span',{className:'paa-map-airstrike-count'},slot.count):null)))))):null,
    textOnly||rewards.length?null:selectedFormation?h('div',{key:'formations',className:'paa-map-formations','aria-label':t('敌方编成例')},
      h('div',{className:'paa-map-formation-heading'},h('strong',null,t('敌方编成')),
        h('div',{className:'paa-map-formation-tabs',role:'tablist','aria-label':t('敌方编成例')},
          ...formations.map((formation,i)=>h('button',{type:'button',role:'tab',key:`${formation.phase}-${formation.pattern}-${i}`,
            'aria-selected':formation===selectedFormation,tabIndex:formation===selectedFormation?0:-1,onClick:()=>onFormationIndex?.(i),
            onKeyDown:event=>{let next;
              if(event.key==='ArrowRight')next=(i+1)%formations.length;
              else if(event.key==='ArrowLeft')next=(i+formations.length-1)%formations.length;
              else if(event.key==='Home')next=0;else if(event.key==='End')next=formations.length-1;
              if(next===undefined)return;event.preventDefault();onFormationIndex?.(next);
              event.currentTarget.parentElement?.querySelectorAll('[role=tab]')[next]?.focus();
            }},localized.patternLabel(formation,formations))))),
      h('div',{className:'paa-map-formation-meta'},
        h('span',{className:'paa-map-enemy-formation'},localized.enemyFormation(selectedFormation,sample)),
        h('span',{className:'paa-map-formation-air'},t('map.air',{value:selectedFormation.enemyAirPower??t('待确认')})),
        showBaseAir?h('span',{className:'paa-map-formation-base-air'},t('map.baseAir',{value:selectedFormation.landBaseAirPower??t('待确认')})):null,
        availability&&!sample?h('span',null,t(`map.stage.${availability}`)):null,
        selectedFormation.hqLevelRange?.raw,
        mixedStages?h('span',{className:'paa-map-stage-unknown'},t('map.stage.unknown')):null,
        sample?h('span',{className:'paa-map-formation-sample','data-tooltip':t('map.observedShareNote'),tabIndex:0},localized.observedShare(sample)):null,
        selectedFormation.slotCapacityEstimated?h('span',{className:'paa-result-warning'},t('map.estimatedSlots')):null,
        selectedFormation.stageUncertain?h('span',{className:'paa-result-warning'},t('map.stageUncertain')):null),
      h('div',{className:'paa-map-enemy-fleets','data-combined':selectedFormation.escort.length>0},
        selectedFormation.ships.length?enemyGrid(selectedFormation.ships,selectedFormation.escort.length?'主力舰队':''):h('span',{className:'paa-muted'},t('敌舰编成待确认')),
        selectedFormation.escort.length?enemyGrid(selectedFormation.escort,'护卫舰队'):null)):
    nodePopup&&enemyPortrait&&focusEnemies.length?h('div',{key:'enemies',className:'paa-map-enemies','aria-label':t('可能遇到的敌舰')},
      ...focusEnemies.map((enemy,i)=>h('div',{key:`${enemy.apiId||enemy.name}-${i}`},enemyPortrait(enemy),h('span',null,localized.enemyName(enemy))))):
    h('span',{key:'enemies',className:'paa-muted'},focusEnemies.length?
      t('map.encounter',{names:focusEnemies.slice(0,4).map(localized.enemyName).join('、'),more:focusEnemies.length>4?t('等'):''}):
      t(focus.threatStatus==='unknown'?'该点敌情资料不足':focus.threatStatus==='none'?'无战斗':'无敌舰记录')),
    !textOnly&&focus.dataWarnings?.length?h('span',{key:'warnings',className:'paa-result-warning'},focus.dataWarnings.map(t).join('；')):null]:null;
  return h('div',{className:'paa-route-preview'},
    (showPaths&&paths.length>1||onMode||layout.real&&onZoom)?h('div',{className:'paa-route-toolbar'},
      showPaths&&paths.length>1?h(Dropdown,{'aria-label':t('预览路线'),value:pathIndex,disabled,onChange:onPath,
        options:paths.map((p,i)=>[i,t('map.path',{number:i+1,path:p.nodes.join(' → ')})])}):null,
      onMode?h('button',{type:'button',disabled,onClick:()=>onMode(mapMode==='actual'?'schematic':'actual')},
        t(mapMode==='actual'?'示意图':'实际地图')):null,
      layout.real&&onZoom?h('button',{type:'button',disabled,'aria-pressed':zoomed,onClick:()=>onZoom(!zoomed)},
        t(zoomed?'适应宽度':'放大')):null):null,
    h('div',{className:'paa-map-viewport','aria-busy':layout.real&&mapAsset?.status==='loading'||undefined},
    h('div',{className:`paa-map-scroll${layout.real?' paa-map-real-scroll':''}${layout.real&&zoomed?' paa-map-pannable':''}`,
      ...mapPan(layout.real&&zoomed)},h('svg',{viewBox:`0 0 ${layout.width} ${layout.height}`,
      width:layout.width,height:layout.height,className:layout.real?`paa-map-real${zoomed?' zoomed':''}`:undefined,
      ref:compact&&fixedNodes||airTargets.size||smokeHints?.size||profile.edgeProbabilities?.length?mapGeometryRef(layout,compact,fixedNodes):undefined,
      role:'group','aria-label':t(layout.real?'实际地图上的推荐路线':'编成路线示意图'),onClick:()=>!disabled&&onBackground?.()},
      layout.real?h('defs',null,h('filter',{id:mutedTint,x:'-10%',y:'-10%',width:'120%',height:'120%',colorInterpolationFilters:'sRGB'},
        h('feColorMatrix',{type:'matrix',values:'0 0 0 0 0.20 0 0 0 0 0.27 0 0 0 0 0.36 0 0 0 1 0'})),
        h('filter',{id:tint,x:'-10%',y:'-10%',width:'120%',height:'120%'},
        h('feColorMatrix',{type:'matrix',values:'0 0 0 0 0.1 0 0 0 0 0.9 0 0 0 0 1 0 0 0 1 0'}),
        h('feDropShadow',{dx:0,dy:0,stdDeviation:2,floodColor:'#00384a',floodOpacity:1}))):null,
      layout.real&&(compact||layout.phaseFiltered)?h('defs',null,h('mask',{id:nodeMask,maskUnits:'userSpaceOnUse',x:0,y:0,width:layout.width,height:layout.height},
        h('rect',{width:layout.width,height:layout.height,fill:'white'}),
        ...(compact?(layout.allNodes||layout.nodes):(layout.allNodes||[]).filter(node=>!positions.has(node.id)))
          .map(node=>h('circle',{key:node.id,cx:node.x,cy:node.y,r:node.id.startsWith('start')?50:34,fill:'black'})))):null,
      // The transparent chart layer contains native circles and labels, except
      // at some aerial nodes. Remove those marks before drawing uniform nodes.
      // Keep the base terrain intact; route sprites are drawn after this mask.
      ...(layout.backgrounds||[]).map((frame,i)=>h('g',{key:`bg-${i}`,mask:layout.real&&(compact||layout.phaseFiltered)&&i>0?`url(#${nodeMask})`:undefined},sprite(frame))),
      ...(layout.mutedRoutesImage?[h('image',{key:'muted-layer',className:'paa-real-route-muted-layer',
        href:layout.mutedRoutesImage,x:0,y:0,width:layout.width,height:layout.height,style:{pointerEvents:'none'}})]:
        (layout.backgroundRoutes||[]).map(route=>h('g',{key:`muted-${route.key}`,className:'paa-real-route-muted'},
          sprite(route.sprite,route.x,route.y,'muted')))),
      ...layout.edges.filter(e=>!layout.real||activeEdges.has(`${e.from}>${e.to}`)).map(edge=>{
        const a=positions.get(edge.from),b=positions.get(edge.to),selected=activeEdges.has(`${edge.from}>${edge.to}`);
        if(layout.real&&edge.sprite)return h('g',{key:`${edge.from}>${edge.to}`,className:'paa-real-route'},
          sprite(edge.sprite.sprite,edge.sprite.x,edge.sprite.y,true));
        const dx=b.x-a.x,dy=b.y-a.y,length=Math.hypot(dx,dy)||1;
        const end={x:b.x-dx/length*16,y:b.y-dy/length*16};
        const curve=Math.abs(dx)<5?30:0;
        return h('g',{key:`${edge.from}>${edge.to}`,className:`paa-map-edge${selected?' active':''}${layout.real?' approximate':''}`},
          h('path',{d:`M ${a.x} ${a.y} Q ${(a.x+end.x)/2+curve} ${(a.y+end.y)/2} ${end.x} ${end.y}`}),
          h('path',{d:`M ${end.x-dx/length*6-dy/length*3} ${end.y-dy/length*6+dx/length*3} L ${end.x} ${end.y} L ${end.x-dx/length*6+dy/length*3} ${end.y-dy/length*6-dx/length*3}`,
            className:'paa-map-arrow'}));
      }),
      ...probabilityMarkers(h,{layout,travels,probabilities:profile.edgeProbabilities,compact,fixedNodes}),
      // The base is a map annotation. Keep node controls above it.
      airbase?h('g',{className:'paa-map-airbase',role:'img','aria-label':t('基地航空队'),style:{pointerEvents:'none'},
        ...(compact&&fixedNodes?{'data-marker-x':airbase.x+20,'data-marker-y':airbase.y+20,
          'data-marker-radius':20,'data-marker-pixels':9}: {})},
        gameIcon(h,airbaseSymbol,'paa-map-airbase-icon',{x:airbase.x,y:airbase.y,width:40,height:40,
          style:{width:40,height:40,overflow:'hidden'}})):null,
      ...nodeLayers(layout.nodes,active,flight?.tracks,node=>{const type=typeOf(node.kind),onRoute=active.has(node.id),boss=!!node.boss,
        start=node.id.startsWith('start'),smallStart=compact&&start&&!onRoute,smallBoss=compact&&boss&&!onRoute,
        radius=nodeRadius(node),
        symbol=smallStart?startSymbol:bossSymbol,symbolWidth=radius*2*symbol.frame.w/symbol.frame.h,
        baseRadius=hasLandBase&&!start?targetRadius(node.id):null,
        radiusHint=hasLandBase&&!start?` · ${t('map.radius',{radius:baseRadius===null?t('待确认'):baseRadius})}`:'',
        strikes=airTargets.get(node.id)||[],strikeHint=strikes.length?` · ${strikes.map(({base,waves})=>t('map.baseWave',{base:localized.airbaseName(base),waves:waves.join('、')})).join('、')}${profile.highlightPaths?.length&&!onRoute?t('（不在当前路线）'):''}`:'',
        heading=`${node.id.startsWith('start')?t('出发点'):t('map.node',{node:node.id})} · ${boss?t('map.bossBattle'):''}${t(V.nodeKind[node.kind]||'资料不足')}`,
        rewardHint=rewardLines(profile.area,node).join('\n'),
        sauryTip=sauryPoints?.get(node.id),threat=threatNodes?.has(node.id),threatHint=threat?' · '+t('最大威胁'):'',
        formation=ownFormation(node),smoke=formation&&smokeHints?.get(node.id),
        formationHint=formation?`\n${formation}${smoke?'\n'+smoke:''}`:'';
        return h('g',{key:node.id,role:textOnly?'img':'button',tabIndex:disabled?-1:0,
        ...markerSize(node),
        'data-kind':node.kind||'unknown','data-boss':boss||undefined,
        style:{cursor:textOnly?'pointer':undefined,'--paa-node-color':compact?nodeColor(node.kind,type):!onRoute?'#8593a5':boss?'#ff7f90':type.color,
          '--paa-node-background':compact?(compactBackgrounds[canonicalKind(node.kind)]||'#303b4b'):!onRoute?'#253345':boss?'#293a4b':type.background},
        'aria-label':`${node.id.startsWith('start')?t('出发'):t('map.node',{node:node.id})} · ${t(V.nodeKind[node.kind]||'资料不足')}${boss?' · Boss':''}${node.target?t('map.targetSuffix'):''}${strikeHint}${sauryTip?' · '+t('秋刀鱼打捞点'):''}${threatHint}${formationHint}${rewardHint?'\n'+rewardHint:''}`,
        'aria-pressed':textOnly?undefined:focus?.id===node.id,
        'data-tooltip':nodePopup&&showDetails&&!textOnly&&nodeId===node.id?sauryTip:rewardHint?`${heading}\n${rewardHint}`:
          `${heading}${radiusHint}${strikeHint}${sauryTip?'\n'+sauryTip:''}${threatHint}${formationHint}`,
        className:`paa-map-node${onRoute?' active':' inactive'}${node.target?' target':''}${focus?.id===node.id?' focused':''}`,
        onClick:e=>{e.stopPropagation();if(!disabled&&!textOnly)onNode(node.id);},onKeyDown:e=>{if(!disabled&&!textOnly&&(e.key==='Enter'||e.key===' ')){e.preventDefault();onNode(node.id);}}},
        node.target&&!compact?h('circle',{cx:node.x,cy:node.y,r:radius+3,className:'paa-map-target-ring'}):null,
        active.has(node.id)&&!compact?h('circle',{cx:node.x,cy:node.y,r:radius+7,className:'paa-map-route-ring'}):null,
        strikes.some(({base})=>base.id===airstrikePreview?.id)?h('circle',{cx:node.x,cy:node.y,
          r:radius*1.3,className:'paa-map-airstrike-ring','aria-hidden':true}):null,
        ...(smallBoss||smallStart?[
          h('circle',{cx:node.x,cy:node.y,r:radius,style:{fill:'transparent',stroke:'none'},className:smallStart?'paa-map-start-hit':'paa-map-boss-hit'}),
          (smallStart?startIcon:bossIcon)(h,{x:node.x-symbolWidth/2,y:node.y-radius,width:symbolWidth,height:radius*2,
            clipId:`${tint}-${smallStart?'start':'boss'}-${node.id.replace(/[^a-zA-Z0-9_-]/g,'-')}`,style:{width:symbolWidth,height:radius*2,overflow:'hidden'}})
        ]:compact?compactMarker(h,{x:node.x,y:node.y,radius,kind:node.kind,letter:onRoute}):
          [h('circle',{cx:node.x,cy:node.y,r:radius,className:'paa-map-node-body'})]),
        (!compact||onRoute)?h('text',{x:node.x,y:node.y+(layout.real?(compact?13:7):4),textAnchor:'middle',className:'paa-map-node-label',style:compact?{fontSize:layout.real?38:14}:undefined},
          start&&/^起/.test(node.label||'')?t('map.startMarker',{id:node.label.slice(1)}):(node.label||(node.id==='start'?t('起'):node.id))):null,
        onRoute&&!compact?h('g',{className:'paa-map-type-badge',transform:`translate(${node.x+radius-3} ${node.y+radius-3})`},
          h('circle',{r:layout.real?11:8}),
          (boss?bossIcon(h,{x:layout.real?-8:-6,y:layout.real?-8:-6,width:layout.real?16:12,height:layout.real?16:12}):
            icon(h,type,{x:layout.real?-8:-6,y:layout.real?-8:-6,width:layout.real?16:12,height:layout.real?16:12}))):null,
        compact&&focus===node&&smoke?selectionMarker(h,node,radius,layout.real):null,
        nodeBadges(h,{node,radius,onRoute,strikes,sauryTip,smoke,selected:airstrikePreview?.id}),
        onRoute&&!compact?h('text',{x:node.x,y:node.y+(layout.real?42:30),textAnchor:'middle',className:'paa-map-kind'},
          node.target?`${boss?'Boss':t('目标')} · ${t(type.label)}`:t(type.label)):null);}),
      compact&&focus&&!focusSmoke?h('g',{...markerSize(focus)},selectionMarker(h,focus,nodeRadius(focus),layout.real)):null)),
      layout.real&&mapAsset&&mapAsset.status!=='ready'?h('div',{className:'paa-map-loading',role:'status'},
        h('span',null,mapAsset.status==='error'?t(mapAsset.message):t('海图加载中…')),
        mapAsset.status==='error'?h('button',{type:'button',disabled,onClick:mapAsset.retry},t('重试')):null):null,
      layout.real&&mapAsset?.warning?h('span',{className:'paa-map-cache-warning','data-tooltip':t(mapAsset.warning)},t('缓存未保存')):null,
      onExpand?h('button',{type:'button',className:'paa-map-expand',disabled,onClick:onExpand,
        'data-tooltip':t('放大海域地图'),'aria-label':t('放大海域地图'),'aria-haspopup':'dialog'},
        h('svg',{viewBox:'0 0 24 24',width:18,height:18,'aria-hidden':true,fill:'none',stroke:'currentColor',strokeWidth:1.8,strokeLinecap:'round'},
          h('circle',{cx:10,cy:10,r:6.5}),h('path',{d:'m15 15 5 5 M7 10h6 M10 7v6'}))):null,
      onExpand||onPreviousRoute||onNextRoute?h('div',{className:'paa-map-route-controls','aria-label':t('切换路线')},
        ...[[onPreviousRoute,'上一条路线','m5 13 7-7 7 7'],[onNextRoute,'下一条路线','m5 11 7 7 7-7']].map(([action,label,path])=>
          h('button',{key:label,type:'button',disabled:disabled||!action,onClick:action||undefined,'aria-label':t(label),'data-tooltip':t(label)},
            h('svg',{viewBox:'0 0 24 24',width:18,height:18,fill:'none',stroke:'currentColor',strokeWidth:2,strokeLinecap:'round',strokeLinejoin:'round','aria-hidden':true},h('path',{d:path}))))):null,
      nodePopup&&detail?h('div',{className:'paa-map-node-popover','data-combined':!!selectedFormation?.escort.length,ref:nodePopoverRef(focus),role:'region','aria-label':t('节点详情'),'aria-live':'polite'},
        h('button',{type:'button',className:'paa-map-popover-close','aria-label':t('关闭节点详情'),onClick:()=>onBackground?.()},'×'),...detail):null,
      flight?.overlay),
    h('div',{className:'paa-map-legend','aria-label':t('地图节点图例')},
      ...Object.entries(TYPES).filter(([kind])=>!['start','unknown'].includes(kind)&&
        layout.nodes.some(node=>(!travels.length||active.has(node.id))&&typeOf(node.kind)===TYPES[kind])).map(([kind,type])=>
        h('span',{key:kind,'data-kind':kind,style:{'--paa-node-color':nodeColor(kind,type),
          '--paa-node-background':compactBackgrounds[kind]||'#303b4b'}},compact?
          h('svg',{viewBox:'-20 -20 40 40',className:'paa-map-legend-marker','aria-hidden':true},
            ...compactMarker(h,{x:0,y:0,radius:14,kind})):icon(h,type),t(type.label))),
      layout.nodes.some(node=>active.has(node.id)&&typeOf(node.kind)===TYPES.unknown)?h('span',
        {style:{'--paa-node-color':TYPES.unknown.color}},icon(h,TYPES.unknown),t('资料不足')):null,
      !compact&&layout.nodes.some(node=>active.has(node.id)&&node.boss)?h('span',null,bossIcon(h),'Boss'):null),
    h('div',{className:'paa-map-caption'},h('span',null,t('青色路线与亮色节点：当前路线 · 灰色节点：其他点')),
      layout.real&&zoomed?h('span',null,t('按住鼠标左键拖动地图')):null,
      h('span',null,assetError?t(assetError):t(layout.real?approximate?'部分连线按节点位置标示':'底图与点位：游戏地图资源':
        mapMode==='actual'?'实际地图暂不可用，显示路线示意':'路线示意，非游戏地图坐标'))),
    !nodePopup&&detail?h('div',{className:'paa-node-detail'},...detail):null);
};
module.exports.bossIcon=bossIcon;
module.exports.mapGeometryRef=mapGeometryRef;
