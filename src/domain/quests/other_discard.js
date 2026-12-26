'use strict';
const {normalizeName}=require('../../shared/name_matching');
const {rewardItemId}=require('./reward_items');
const {limitedIds}=require('./other_limited');
// Explicitly reviewed mappings: operation-count quests count one API call;
// item-count quests count each discarded instance. Other catalog records can
// omit secretary/consumption requirements and must not be inferred from them.
const rules=new Map([
  ...[604,610,611,612,613,617].map(id=>[id,{mode:'operation'}]),
  ...[624,625,634,635,640].map(id=>[id,{mode:'items'}]),
  [636,{selectors:[{masterIds:[37]},{masterIds:[38]}]}],
  [638,{selectors:[{typeIds:[21]}]}],
  // F64 checks the equipped radar at claim time, not during scrapping.
  [672,{selectors:[{typeIds:[12,13]}]}],
  [673,{selectors:[{typeIds:[1]}]}],
  [655,{selectors:[{typeIds:[1]},{typeIds:[2]},{typeIds:[3]},{typeIds:[10]},{typeIds:[8]}],resources:{0:1500,2:1500,3:1500}}],
  [1103,{selectors:[{masterIds:[125]}]}], [1104,{selectors:[{masterIds:[106]}]}],
  [1105,{selectors:[{typeIds:[47]}]}], [1107,{selectors:[{typeIds:[6]},{typeIds:[8]}]}],
  [1170,{names:['12.7cm連装高角砲','8cm高角砲','25mm三連装機銃'],flagship:['北上改二','北上改三'],resources:{1:750,6:36,7:8}}]
]);
// These missions have only the listed discard selectors and prepared materials;
// their objective selector and cost quantities come from the matched catalog.
const structured=new Set([641,643,645,646,647,648,649,650,651,652,653,658,691,692,693,694,1101,1102,1112,1114,1115,1116,1120,1130,1131,1151,657,661,662,663,664,665,667,674,675,676,677,679,680,681,682,688,689,690,1162]);
// Reviewed secretary/slot quests. Only mapped quests are enabled: the imported
// descriptions sometimes contain extra requirements missing from their AST.
const conditional=new Set([614,615,616,620,621,622,623,626,627,628,629,630,631,632,633,
  654,659,660,666,669,670,671,678,683,684,685,686,687,695,696,698,
  1106,1108,1109,1123,1137,1138,1139,1140,1141,1142,1143,1145,1148,
  1152,1153,1154,1155,1158,1159,1160,1161,1164]);
const extraFlagship={1138:{classIds:[54]},614:{typeIds:[7,11,18]},615:{typeIds:[7,11,18]},616:{typeIds:[7,11,18]},
  623:{familyIds:[83,110]},627:{typeIds:[7,11,18]},628:{typeIds:[7,11,18]}};
// These equipped items are retained by the task and may remain locked.
const retainedEquipment=new Set([621,678,1139,1148]);
const resourceIndex={fuel:0,ammo:1,steel:2,bauxite:3};
const materialIndex={1:5,2:4,3:6,4:7};
function selectorOf(expression){
  if(expression?.op==='predicate'&&expression.predicate?.kind==='equipment')return expression.predicate.selector;
  if(expression?.op==='all'&&expression.children?.length===1)return selectorOf(expression.children[0]);
  return null;
}
function shipMatches(ship,selector={}){
  if(!ship)return false;
  const master=selector.masterIds||[],family=selector.familyIds||[];
  if((master.length||family.length)&&!master.includes(ship.masterId)&&!family.some(id=>ship.family?.includes(id)))return false;
  if(selector.typeIds?.length&&!selector.typeIds.includes(ship.type))return false;
  if(selector.classIds?.length&&!selector.classIds.includes(ship.classId))return false;
  if(selector.level?.min!=null&&(!Number.isSafeInteger(ship.level)||ship.level<selector.level.min))return false;
  if(selector.remodel?.minimumStage!=null){
    if(selector.remodel.minimumStage!==2||!/改(?:二|三|四)/.test(ship.name||''))return false;
  }
  return !Object.keys(selector).some(key=>!['masterIds','familyIds','typeIds','classIds','level','remodel'].includes(key));
}
function fleetCondition(node,snapshot){
  if(!node||node.confidence==='unresolved')return false;
  if(node.op==='all')return Array.isArray(node.children)&&node.children.every(child=>fleetCondition(child,snapshot));
  if(node.op!=='predicate')return false;
  const predicate=node.predicate;if(predicate?.kind==='equipment'){
    // These are initial ownership totals combining items to equip and discard.
    // Their individual operations and remaining prepared inventory are checked
    // separately; rechecking the initial total would reject later discards.
    return predicate.operation==='own';
  }
  if(predicate?.kind!=='fleet'||!Array.isArray(snapshot.fleet))return false;
  const fleet=snapshot.fleet;
  for(const position of predicate.positions||[]){
    if(position.role!=='flagship'||!shipMatches(fleet[0],position.selector))return false;
  }
  if((predicate.forbidden||[]).some(selector=>fleet.some(ship=>ship&&shipMatches(ship,selector))))return false;
  for(const group of predicate.groups||[]){
    const matches=fleet.slice(1).filter(ship=>ship&&shipMatches(ship,group.selector));
    const count=group.distinctBy==='family'?new Set(matches.map(ship=>ship.family?.[0]??ship.masterId)).size:matches.length;
    if(count<Number(group.min||0)||(group.max!=null&&count>group.max))return false;
  }
  return true;
}
function itemStateMatches(item,state={}){
  if(!item)return false;
  if(state.locked===false&&item.locked!==0)return false;
  for(const [key,actual] of [['improvement',item.improvement],['proficiency',item.proficiency]]){
    const required=state[key];if(!required)continue;
    if(!Number.isSafeInteger(actual)||required.exact!=null&&actual!==required.exact||required.min!=null&&actual<required.min||required.max!=null&&actual>required.max)return false;
  }
  return !Object.keys(state).some(key=>!['locked','improvement','proficiency'].includes(key));
}
function placedEquipment(cost,snapshot,used,taskId){
  const placement=cost.placement,flagship=snapshot.fleet?.[0];
  let selector=placement?.shipSelector;
  // F58 accepts 日向改二 as well as 日向改; F89's 軽巡級 includes CLT/CT.
  if(taskId===666)selector={...selector,masterIds:[88,554]};
  if(taskId===621)selector={...selector,typeIds:[3,4,21]};
  if(placement?.role!=='secretary'||!flagship||!Array.isArray(flagship.slots)||
    selector&&!shipMatches(flagship,selector))return false;
  if(placement.only&&flagship.slots.some((item,i)=>i!==placement.slotIndex&&item))return false;
  const indices=placement.slotIndex==null?flagship.slots.map((_,index)=>index):[placement.slotIndex];
  const index=indices.find(i=>Number.isSafeInteger(i)&&i>=0&&!used.has(i)&&matches(flagship.slots[i]||{},
    {masterIds:cost.selector?.masterIds,typeIds:cost.selector?.type2Ids,names:cost.selector?.names})&&itemStateMatches(flagship.slots[i],
      retainedEquipment.has(taskId)?{...cost.state,locked:undefined}:cost.state));
  if(index===undefined)return false;used.add(index);return true;
}
function prepared(costs,snapshot,taskId){
  const reserved=new Set(),usedSlots=new Set();
  for(const cost of costs||[]){
    if(cost.operation==='discard')continue;
    const quantity=Number(cost.quantity);if(!Number.isSafeInteger(quantity)||quantity<=0)return false;
    let actual;
    if(cost.kind==='equipment'){
      if(cost.placement){if(quantity!==1||!placedEquipment(cost,snapshot,usedSlots,taskId))return false;continue;}
      if(!Array.isArray(snapshot.inventory)||!cost.selector?.masterIds?.length&&!cost.selector?.names?.length||cost.selector.type2Ids?.length)return false;
      const candidates=snapshot.inventory.filter(item=>!reserved.has(item.id)&&matches(item,{masterIds:cost.selector.masterIds,names:cost.selector.names})&&itemStateMatches(item,cost.state));
      if(candidates.length<quantity)return false;
      for(const item of candidates.slice(0,quantity))reserved.add(item.id);
      continue;
    }
    if(cost.kind==='resource')actual=snapshot.resources?.[resourceIndex[cost.resource]];
    else if(cost.kind==='use-item'){
      const itemId=cost.useItemId||rewardItemId({name:cost.label})||snapshot.useitemNames?.[cost.label];
      actual=Object.hasOwn(materialIndex,itemId)?snapshot.resources?.[materialIndex[itemId]]:itemId===44?snapshot.fcoin:snapshot.useitems?.[itemId]?.api_count;
    }
    else return false;
    if(!Number.isSafeInteger(actual)||actual<quantity)return false;
  }
  return true;
}
function ids(value){
  const text=String(value??'');if(!/^\d+(?:,\d+)*$/.test(text))return [];
  const list=text.split(',').map(Number);return list.every(n=>Number.isSafeInteger(n)&&n>0)&&new Set(list).size===list.length?list:[];
}
function matches(item,selector){
  if(selector.masterIds?.length&&!selector.masterIds.includes(item.masterId))return false;
  if(selector.typeIds?.length&&!selector.typeIds.includes(item.type))return false;
  if(selector.names?.length&&!selector.names.some(name=>normalizeName(name)===normalizeName(item.name||'')))return false;
  return !!(selector.masterIds?.length||selector.typeIds?.length||selector.names?.length);
}
function limitedFleetMatches(id,snapshot){
  if(![697,1110,1122,1124,1125,1136,1144,1165].includes(id))return true;
  const fleet=snapshot.fleet,flag=fleet?.[0];if(!flag)return false;
  const name=normalizeName(flag.name||''),starts=(ship,wanted)=>normalizeName(ship?.name||'').startsWith(normalizeName(wanted));
  if(id===697)return name.startsWith(normalizeName('Gotland'));
  if(id===1110)return starts(flag,'野埼')||starts(flag,'南海')||starts(flag,'長波')&&flag.level>=100;
  if(id===1122)return true;
  if(id===1124)return ['龍鳳改二','龍鳳改二戊','鳳翔改','鳳翔改二'].some(n=>name===normalizeName(n));
  if(id===1125)return ['最上改二','最上改二特'].some(n=>name===normalizeName(n));
  if(id===1136)return ['鳳翔改二','鳳翔改二戦','飛龍改三'].some(n=>name===normalizeName(n));
  if(id===1144)return flag.classId===54;
  if(!starts(flag,'大和')||!starts(fleet?.[1],'矢矧'))return false;
  const names=['磯風','浜風','雪風','冬月','涼月','霞','初霜','朝霜'];
  return new Set((fleet||[]).slice(2).map(ship=>names.find(n=>starts(ship,n))).filter(Boolean)).size>=4;
}
function countDiscard(task,goal,snapshot){
  if(!snapshot?.items?.length)return 0;
  if(goal.kind==='factoryDiscard'){
    const selector=goal.masterId?{masterIds:[goal.masterId]}:goal.typeId?{typeIds:[goal.typeId]}:{};
    return snapshot.items.filter(item=>matches(item,selector)).length;
  }
  if(limitedIds.has(task.id)&&task.id!==640){
    const req=task.otherReference?.requirements,objective=req?.objectives?.[goal.otherIndex],selector=selectorOf(objective?.constraints);
    if(!selector||!limitedFleetMatches(task.id,snapshot)||!prepared(req.costs,snapshot,task.id))return 0;
    return snapshot.items.filter(item=>matches(item,{masterIds:selector.masterIds,typeIds:selector.type2Ids,names:selector.names})&&
      itemStateMatches(item,objective.constraints?.predicate?.state)).length;
  }
  if(structured.has(task.id)||conditional.has(task.id)){
    const req=task.otherReference?.requirements,objective=req?.objectives?.[goal.otherIndex],selector=selectorOf(objective?.constraints);
    // Claim-time items and resources can be prepared after a qualifying discard.
    // Equipment placed on the secretary must already be present at the action.
    const costs=conditional.has(task.id)?req.costs.filter(cost=>cost.placement||cost.timing==='operation'):req.costs;
    if(!selector||!prepared(costs,snapshot,task.id))return 0;
    if(conditional.has(task.id)&&(!fleetCondition(req.conditions,snapshot)||extraFlagship[task.id]&&!shipMatches(snapshot.fleet?.[0],extraFlagship[task.id])))return 0;
    return snapshot.items.filter(item=>matches(item,{masterIds:selector.masterIds,typeIds:selector.type2Ids})&&
      itemStateMatches(item,goal.discardState)).length;
  }
  const rule=rules.get(task.id);if(!rule)return 0;
  if(rule.flagship&&!rule.flagship.some(name=>normalizeName(name)===normalizeName(snapshot.flagship||'')))return 0;
  if(rule.resources&&Object.entries(rule.resources).some(([i,n])=>!Number.isSafeInteger(snapshot.resources?.[i])||snapshot.resources[i]<n))return 0;
  if(rule.mode==='operation')return 1;
  if(rule.mode==='items')return snapshot.items.length;
  if(rule.names){const name=rule.names[goal.otherIndex];return name?snapshot.items.filter(item=>item.name&&normalizeName(item.name)===normalizeName(name)).length:0;}
  const selector=rule.selectors?.[goal.otherIndex];return selector?snapshot.items.filter(item=>matches(item,selector)).length:0;
}
function discardMode(id){return rules.get(id)?.mode;}
module.exports={ids,countDiscard,discardMode};
