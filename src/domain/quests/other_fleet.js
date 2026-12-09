'use strict';
const {describeFleetRequirements,evaluateFleetRequirements}=require('./fleet_requirements');

// These first-fleet factory instructions were reviewed against the full task
// text, including the items prepared at claim time. Do not infer an arbitrary
// imported composition or secretary/equipment rule from an incomplete AST.
const reviewed=new Set([1158,1159,1160,1161,1164]);
const names={9:'吹雪',10:'白雪',11:'深雪',32:'初雪',33:'叢雲',25:'北上',119:'北上改二',1071:'北上改三',453:'風雲',484:'浜波',485:'藤波',528:'早波',674:'玉波',675:'涼波'};
const forms={196:'飛龍改二',1031:'飛龍改三',894:'鳳翔改二',899:'鳳翔改二戦'};
function fleetFor(reference){
  if(!reviewed.has(reference?.id))return null;
  const req=reference.requirements,node=req?.conditions,p=node?.predicate;
  if(node?.confidence!=='verified'||node.op!=='predicate'||p?.kind!=='fleet'||
    p.forbidden?.length||Object.keys(p.size||{}).length||req.unresolved?.length)return null;
  const selector=value=>{
    const ids=value?.familyIds;
    if(value?.masterIds?.length&&Object.keys(value).every(key=>key==='masterIds')&&value.masterIds.every(id=>forms[id]))
      return {anyOf:value.masterIds.map(id=>({kind:'ship',masterIds:[id],name:forms[id],exactMasterIds:true}))};
    if(!Array.isArray(ids)||!ids.length||ids.some(id=>!names[id])||Object.keys(value).some(key=>!['familyIds','remodel'].includes(key)))return null;
    const family={kind:'shipFamily',masterIds:ids,name:ids.map(id=>names[id]).join('／')};
    if(!value.remodel)return family;
    if(value.remodel.minimumStage!==2||Object.keys(value.remodel).some(key=>key!=='minimumStage'))return null;
    return {allOf:[family,{anyOf:['改二','改三','改四'].map(contains=>({kind:'remodelName',contains}))}]};
  };
  const rules=[];
  for(const position of p.positions||[]){
    const target=selector(position.selector);if(position.role!=='flagship'||!target)return null;
    rules.push({kind:'count',selector:target,min:1,positions:[1]});
  }
  for(const group of p.groups||[]){
    const target=selector(group.selector);if(!target||!Number.isSafeInteger(group.min)||group.max!=null||
      group.distinctBy&&group.distinctBy!=='family')return null;
    rules.push({kind:'count',selector:target,min:group.min,positions:[2,3,4,5,6]});
  }
  if(!rules.length)return null;
  return {fleetIndex:1,distinctCompositionGroups:true,uniqueShipFamilies:true,allOf:rules};
}
// Individual composition tasks A1–A94 were checked against the Wiki's
// composition table; targeted corrections are applied below.
const compositionReviewed=new Set([...Array.from({length:35},(_,i)=>101+i),...Array.from({length:23},(_,i)=>136+i),...Array.from({length:38},(_,i)=>161+i)]);
// Factory secretary requirements have been checked against the instruction;
// the complete instruction remains visible because it also specifies gear.
const secretaryReviewed=new Set([614,615,616,620,621,622,623,626,627,628,629,630,631,632,633,637,639,654,656,666,683,684,685,686,687,695,696,698,
  1106,1108,1109,1117,1118,1123,1127,1128,1129,1132,1133,1134,1137,1138,1139,1140,1141,1142,1143,1145,1148,1152,1153,1154,1155,1163]);
const classNames={2:'伊勢型',19:'長門型',26:'扶桑型',30:'陽炎型',37:'大和型',38:'夕雲型',54:'秋月型',85:'日振型',117:'鵜来型'};
function limitedFleet(reference,state){
  const masters=state?.const?.$ships||{};
  const exact=name=>({kind:'ship',name,exactMasterIds:true,masterIds:Object.entries(masters)
    .filter(([,master])=>master?.api_name===name).map(([id])=>Number(id)).filter(Number.isSafeInteger)});
  const family=name=>({kind:'ship',name});
  const one=selector=>({kind:'count',selector,min:1,positions:[1]});
  let rules;
  if(reference.id===697)rules=[one(family('Gotland'))];
  else if(reference.id===1110)rules=[one({anyOf:[family('野埼'),family('南海'),{allOf:[family('長波'),{kind:'level',min:100}]}]})];
  else if(reference.id===1124)rules=[one({anyOf:['龍鳳改二','龍鳳改二戊','鳳翔改','鳳翔改二'].map(exact)})];
  else if(reference.id===1125)rules=[one({anyOf:['最上改二','最上改二特'].map(exact)})];
  else if(reference.id===1136)rules=[one({anyOf:['鳳翔改二','鳳翔改二戦','飛龍改三'].map(exact)})];
  else if(reference.id===1144)rules=[one({kind:'shipClass',ctypeIds:[54],name:'秋月型'})];
  else if(reference.id===1165)rules=[one(family('大和')),{kind:'count',selector:family('矢矧'),min:1,positions:[2]},
    {kind:'count',selector:{anyOf:['磯風','浜風','雪風','冬月','涼月','霞','初霜','朝霜'].map(family)},min:4,positions:[3,4,5,6]}];
  else return null;
  return {fleetIndex:1,distinctCompositionGroups:true,uniqueShipFamilies:true,allOf:rules};
}
function importedSelector(input,state,{minimumForm=false}={}){
  if(!input)return null;
  const allowed=['masterIds','familyIds','typeIds','classIds','level','remodel','speed'];
  if(Object.keys(input).some(key=>!allowed.includes(key)))return null;
  const masters=state?.const?.$ships||{},parts=[];
  const identifiers=[...(input.masterIds||[]),...(input.familyIds||[])];
  if(identifiers.length){
    const options=[...(input.masterIds||[]).map(id=>({kind:'ship',name:masters[id]?.api_name||names[id]||`#${id}`,masterIds:[id],...minimumForm?{}:{exactMasterIds:true}})),
      ...(input.familyIds||[]).map(id=>({kind:'shipFamily',name:masters[id]?.api_name||names[id]||`#${id}`,masterIds:[id]}))];
    parts.push(options.length===1?options[0]:{anyOf:options});
  }
  if(input.typeIds?.length)parts.push({kind:'shipType',stypeIds:input.typeIds});
  if(input.classIds?.length)parts.push({kind:'shipClass',ctypeIds:input.classIds,name:input.classIds.map(id=>classNames[id]||`#${id}`).join('／')});
  if(input.level?.min!=null&&Object.keys(input.level).every(key=>['min','max'].includes(key)))parts.push({kind:'level',min:input.level.min,...input.level.max!=null?{max:input.level.max}:{}});
  else if(input.level)return null;
  if(input.remodel){const stage=input.remodel.minimumStage;if(![1,2].includes(stage)||Object.keys(input.remodel).some(key=>key!=='minimumStage'))return null;
    const forms=stage===1?['改']:['改二','改三','改四'];parts.push(forms.length===1?{kind:'remodelName',contains:forms[0]}:{anyOf:forms.map(contains=>({kind:'remodelName',contains}))});}
  if(input.speed){if(input.speed.min!==10||Object.keys(input.speed).some(key=>key!=='min'))return null;parts.push({kind:'speed',min:10});}
  return parts.length===1?parts[0]:parts.length?{allOf:parts}:{kind:'anyShip'};
}
function importedFleet(reference,state,selectedFleet=1){
  const req=reference.requirements||{};
  const predicates=node=>node?.op==='predicate'&&node.predicate?.kind==='fleet'?[node]:node?.op==='all'?(node.children||[]).flatMap(predicates):[];
  const fleetNodes=predicates(req.conditions),node=fleetNodes.length===1?fleetNodes[0]:null;
  let p=node?.predicate,deck;
  if(reference.category==='A'&&compositionReviewed.has(reference.id)){
    if(!p)return null;
    deck=p.fleetId||(/第一舰队|第一艦隊/.test(reference.description||'')?1:null);
    if(!deck&&reference.id===158)deck=1;
    const explicitDeck=deck;deck=deck||selectedFleet;
    if(!Number.isInteger(deck)||deck<1||deck>4)return null;
    p={...p,positions:[...(p.positions||[])],groups:[...(p.groups||[])],size:{...(p.size||{})},forbidden:[...(p.forbidden||[])]};
    // A13 excludes aviation battleships from the battleship count; it does
    // not prohibit them from the other free positions.
    if(reference.id===113){p.forbidden=[];p.groups[0]={...p.groups[0],selector:{typeIds:[8,9]}};}
    // A47 now permits any four of five named destroyers, including Miyuki.
    if(reference.id===149){p.groups=[{selector:{familyIds:[9,10,11,32,33]},min:4}];p.size={min:4,max:4};}
    if(reference.id===181){p.positions[0]={...p.positions[0],selector:{masterIds:[504,509]}};
      p.positions[1]={...p.positions[1],selector:{masterIds:[503,508]}};}
    if(reference.id===190){p.groups=p.groups.slice(0,3);p.size={min:3,max:4};}
    if(reference.id===174)p.positions[0]={...p.positions[0],selector:{typeIds:[3,4,21]}};
    const exact={114:4,119:6,120:4,131:4,132:4,133:4,135:6,136:4,150:4,151:4,155:4,172:4,173:5,188:2,196:2,197:4,198:4};
    if(exact[reference.id])p.size={min:exact[reference.id],max:exact[reference.id]};
    if(reference.id===105)p.groups.push({selector:{speed:{min:10}},min:2,allShipsFast:true});
    if(reference.id===119){p.groups=p.groups.filter(group=>!group.selector?.speed);p.groups.push({selector:{speed:{min:10}},min:6,allShipsFast:true});}
    p.currentDeck=!explicitDeck;
  }else if(reference.category==='A'&&[159,160].includes(reference.id)){
    // 2015 summer tasks: SN06 also needs Murata's plane, and SN10 needs a
    // carrier task-force combined fleet. Leave the latter unknown here.
    deck=1;p=reference.id===159?{positions:[{role:'flagship',selector:{familyIds:[110]}}],groups:[],size:{},forbidden:[]}:
      {positions:[],groups:[110,111,116].map(id=>({selector:{familyIds:[id]},min:1})),size:{},forbidden:[],combined:true};
  }else if(reference.category==='F'&&secretaryReviewed.has(reference.id)){
    deck=1;
    if(!p){
      let selector=(req.costs||[]).find(cost=>cost.placement?.role==='secretary'&&cost.placement.shipSelector)?.placement.shipSelector;
      if(reference.id===621)selector={typeIds:[3,4,21]};
      if([614,615,616,627,628].includes(reference.id))selector={typeIds:[7,11,18]};
      if(reference.id===623)selector={familyIds:[83,110]};
      if(reference.id===666)selector={masterIds:[88,554]};
      if(reference.id===1138)selector={classIds:[54]};
      if(!selector)return null;
      p={positions:[{role:'flagship',selector}],groups:[],size:{},forbidden:[]};
    }
  }else if(reference.id===513&&reference.code==='Su09'){
    deck=1;p={positions:[{role:'flagship',selector:{typeIds:[2]}}],groups:[],size:{},forbidden:[]};
  }else if(reference.id===1170&&req.fleet?.fleetIndex===1){
    deck=1;p={positions:[{role:'flagship',selector:{masterIds:[119,1071]}}],groups:[],size:{},forbidden:[]};
  }else return null;
  if(!p||p.forbidden?.length||!Array.isArray(p.positions)||!Array.isArray(p.groups))return null;
  const rules=[];
  for(const pos of p.positions){const selector=importedSelector(pos.selector,state,{minimumForm:reference.category==='A'});
    const index=({flagship:1,second:2})[pos.role];if(!selector||!index)return null;
    rules.push({kind:'count',selector,min:1,positions:[index]});}
  const reserved=new Set(p.positions.map(pos=>({flagship:1,second:2})[pos.role]));
  for(const group of p.groups){const selector=importedSelector(group.selector,state,{minimumForm:reference.category==='A'});
    if(!selector||!Number.isSafeInteger(group.min)||group.max!=null)return null;
    rules.push(group.allShipsFast?{kind:'allSpeed',min:10}:{kind:'count',selector,min:group.min,...p.positions.length?{positions:[1,2,3,4,5,6].filter(i=>!reserved.has(i))}:{}});}
  if(p.combined)rules.push({kind:'combinedCarrier'});
  if(!rules.length)return null;
  const size=p.size||{},min=size.min,max=size.max;
  if(Object.keys(size).some(key=>!['min','max'].includes(key))||min!=null&&!Number.isSafeInteger(min)||max!=null&&!Number.isSafeInteger(max))return null;
  const sizeRules=min!=null&&min===max?{sizeExact:min}:{...min!=null?{sizeMin:min}:{},...max!=null?{sizeMax:max}:{}};
  return {...sizeRules,...p.currentDeck?{displayDeck:deck}:{fleetIndex:deck},distinctCompositionGroups:true,uniqueShipFamilies:true,allOf:rules};
}
function otherFleet(reference,state,evaluate,selectedFleet=1){
  const fleet=fleetFor(reference)||limitedFleet(reference,state)||importedFleet(reference,state,selectedFleet);
  if(!fleet)return reference?.category==='A'?{checks:[],preparation:[],descriptionOnly:true,
    ...reference.id===149?{descriptionKey:'quest.composition.eleventh'}:{},
    ...[114,120,131,132,133,136,150,151,155,172,197,198].includes(reference.id)?{noteKey:'quest.composition.fourOnly'}:{}}:null;
  const deck=fleet.fleetIndex||fleet.displayDeck,slots=state?.info?.fleets?.[deck-1]?.api_ship;
  const rules=describeFleetRequirements(fleet);
  const checks=Array.isArray(slots)?(evaluate?evaluate(fleet,slots,deck):evaluateFleetRequirements(fleet,state,slots,deck)).checks.filter(check=>check.code!=='selectShip'):
    rules.map(rule=>({rule,status:'unknown'}));
  const costs=(reference.requirements?.costs||[]).filter(cost=>cost.operation==='consume'&&cost.timing==='quest-completion');
  return {checks,...fleet.displayDeck?{displayDeck:deck}:{},preparation:costs.map(cost=>({name:cost.label,quantity:cost.quantity})),
    preserveDescription:reference.category==='F'&&!reviewed.has(reference.id)||[159,160].includes(reference.id)};
}
module.exports={otherFleet};
