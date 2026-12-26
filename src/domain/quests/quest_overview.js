'use strict';
const routeData=require('../../shared/route_data');
const {taskSnapshot,findDefinition,goalLabel,relation}=require('./quest_requirements');
const {listPracticeQuests}=require('./practice_quests');
const {describeFleetRequirements}=require('./fleet_requirements');
const {findOtherReference}=require('./other_catalog');
const {rewardItemId,equipmentRewards}=require('./reward_items');
const {otherGoals}=require('./other_goals');
const crypto=require('node:crypto');
const data=require('../../../data/quests/requirements.json');
const {normalizeName}=require('../../shared/name_matching');
const missions=require('../../../data/expedition_rewards.json').missions;
const guides=require('../../../data/normal_route_guides.json').maps;
const rewardCatalog=require('../../../data/quests/rewards.json').quests;
const eventRewards={...require('../../../data/quests/limited/2022-seaplanes-rewards.json').quests,
  ...require('../../../data/quests/limited/2026-halloween-rewards.json').quests,
  ...require('../../../data/quests/limited/2026-saury-preparation-rewards.json').quests,
  ...require('../../../data/quests/limited/2026-saury-rewards.json').quests,
  ...require('../../../data/quests/limited/2026-christmas-rewards.json').quests,
  ...require('../../../data/quests/factory-rewards.json').quests};
const itemNames={1:'高速修复材',2:'高速建造材',3:'开发资材',4:'改修资材',10:'家具箱（小）',11:'家具箱（中）',12:'家具箱（大）',59:'伊良湖',77:'新型航空兵装资材',94:'新型兵装资材'};
// Game text is displayed as text, never inserted as HTML. Preserve its line
// breaks while removing formatting and decoding common HTML entities.
function gameDescription(value){
  if(typeof value!=='string')return '';
  const entities={amp:'&',lt:'<',gt:'>',quot:'"',apos:"'",nbsp:' '};
  return value.replace(/<br\s*\/?>/gi,'\n').replace(/<[^>]*>/g,'')
    .replace(/&(#x[\da-f]+|#\d+|amp|lt|gt|quot|apos|nbsp);/gi,(all,key)=>{
      if(key[0]!=='#')return entities[key.toLowerCase()]??all;
      const n=key[1]?.toLowerCase()==='x'?parseInt(key.slice(2),16):parseInt(key.slice(1),10);
      return Number.isInteger(n)&&n>0&&n<=0x10ffff&&!(n>=0xd800&&n<=0xdfff)?String.fromCodePoint(n):all;
    }).replace(/\r\n?/g,'\n').split('\n').map(line=>line.replace(/[\t ]+/g,' ').trim()).join('\n').trim();
}
const maps=new Set(Object.keys(guides).map(key=>key.split(':')[0]));
const missionNumbers=new Map();
for(const [id,row] of Object.entries(missions)){
  const number=String(id).toUpperCase(),wiki=String(row.wikiId||'').toUpperCase();
  if(!missionNumbers.has(number))missionNumbers.set(number,Number(id));
  if(wiki&&!missionNumbers.has(wiki))missionNumbers.set(wiki,Number(id));
}
const missionId=value=>{
  const key=String(value??'').toUpperCase();
  return missionNumbers.get(key)??null;
};
function mapDestination(area,goal){
  if(!maps.has(area))return null;
  const map=routeData.getRoute(area);
  const phase=Number.isInteger(Number(goal.phase))&&map.bossPhases?.[`gauge${goal.phase}`]?`gauge${goal.phase}`:undefined;
  const target=goal.kind==='reachNode'&&goal.node?String(goal.node):map.bossNodes?.length?'boss':map.terminalNodes?.[0]||'boss';
  return {kind:'normal',area,target,...(phase?{phase}:{}),label:area};
}
// Recommend a specific encounter, not merely a map which contains this enemy
// somewhere. The 1-6 transport encounter, for example, is on a different
// branch from its usual terminal route. Each candidate is checked against all
// recorded enemy formations at the selected node before it is offered.
// Encounter references: https://wikiwiki.jp/kancolle/西方海域/4-2 (L),
// https://wikiwiki.jp/kancolle/南西諸島海域/2-2 (B), /2-1 (A),
// https://wikiwiki.jp/kancolle/鎮守府海域/1-4 (L), /1-5 (J).
const sinkCandidates={
  carrier:[['1-4','L','boss'],['2-1','A','A'],['4-2','L','boss']],
  transport:[['2-2','B','B'],['2-1','A','A'],['4-2','L','boss']],
  submarine:[['1-5','J','boss']]
};
function knownLocked(state,area){
  const id=Number(area.replace('-','')),rows=state?.info?.maps;
  return !rows?.[id]&&rows?.[11]?.api_id===11&&state?.const?.$maps?.[id]?.api_id===id;
}
function sinkEncounterMatches(goal,area,node){
  if(relation(goal,{mapId:area})!==true)return false;
  const validNames=new Set((data.enemyTargets?.[area]?.[goal.enemyGroup]||[])
    .filter(name=>!(goal.excludedNames||[]).some(excluded=>normalizeName(name).startsWith(normalizeName(excluded))))
    .map(normalizeName));
  const encounter=routeData.getEncounter(area).nodes?.[node];
  const patterns=Object.values(encounter?.phases||{}).flatMap(phase=>phase.patterns||[]);
  return patterns.length>0&&patterns.every(pattern=>[...(pattern.enemyShips||[]),...(pattern.escortFleet?.enemyShips||[])]
    .some(ship=>typeof ship.name==='string'&&validNames.has(normalizeName(ship.name))));
}
function sinkDestination(goal,state,companions=[]){
  const other=goal.enemyGroup==='carrier'?'transport':goal.enemyGroup==='transport'?'carrier':null;
  const together=other&&companions.some(item=>item.enemyGroup===other&&sinkEncounterMatches(item,'2-1','A'));
  const candidates=together?[['2-1','A','A'],...(sinkCandidates[goal.enemyGroup]||[])]:sinkCandidates[goal.enemyGroup]||[];
  for(const [area,node,target] of candidates){
    if(!maps.has(area)||knownLocked(state,area)||!sinkEncounterMatches(goal,area,node))continue;
    return {...mapDestination(area,goal),target,...target!=='boss'?{node,label:`${area} ${node}点`}:{},suggested:true};
  }
  return null;
}
function destinations(goal,category,state,companions=[]){
  if(goal.kind==='sauryInventory'){
    return Object.entries(require('../routes/saury').farmingGuides).filter(([area])=>!knownLocked(state,area))
      .map(([area,key])=>({kind:'normal',area,target:'boss',routeKey:key+'-saury',label:area,suggested:true}));
  }
  if(category==='D'){
    const ids=goal.anyMissionIds||[goal.missionId];
    if(ids.includes('any'))return [{kind:'expedition',missionId:null,label:'任意远征'}];
    return ids.map(id=>({id,missionId:missionId(id)})).filter(row=>Number.isInteger(row.missionId))
      .map(row=>({kind:'expedition',missionId:row.missionId,label:`${row.id}号远征`}));
  }
  if(goal.anyTargets)return goal.anyTargets.map(target=>mapDestination(String(target.map),{...goal,...target})).filter(Boolean);
  if(goal.map&&goal.map!=='any')return [mapDestination(String(goal.map),goal)].filter(Boolean);
  if(goal.kind==='sinkEnemy'){
    const destination=sinkDestination(goal,state,companions);
    return destination?[destination]:[];
  }
  return [{kind:'normal',area:null,target:null,label:'任意海域'}];
}
function rewardItem(item,state,lookup){
  const inferred=item?.api_kind==null&&item?.kind==null?rewardItemId(item):null;
  const kind=inferred?13:Number(item?.api_kind??item?.kind),id=inferred??Number(item?.api_mst_id??item?.id);
  const count=Number(item?.api_count??item?.count),level=Number(item?.api_slotitem_level??item?.level??0);
  if(!Number.isSafeInteger(count)||count<=0||!Number.isSafeInteger(level)||level<0||level>10)return null;
  if(item?.rewardType==='capacity'&&item.name==='装备栏位')return {name:item.name,count,rewardType:'capacity'};
  // These quest reward IDs are presentation tokens, not use-item inventory.
  // B170: https://wikiwiki.jp/kancolle/任務/出撃任務 (戦果+800).
  // Equipment capacity cards in the factory and past limited quest catalogs.
  // https://wikiwiki.jp/kancolle/任務/工廠任務 and /任務/過去の期間限定任務
  if(kind===13&&id===898)return {name:'战果',count:800*count,rewardType:'ranking'};
  if(kind===13&&[901,902,903,904,905,906,908,910,912,918,948].includes(id))return {name:'装备栏位',count:(id-900)*count,rewardType:'capacity'};
  // Quest reward 5 aliases the material stored in poi under ID 2.
  if(kind===13&&id===5)return {name:'高速建造材',count,kind,id:2};
  if(kind===13&&equipmentRewards[id])return {...equipmentRewards[id],count,kind,id};
  if(item?.name){
    const typed=Number.isSafeInteger(kind)&&Number.isSafeInteger(id)&&id>0;
    if(kind===14)return {name:item.name,count,kind,...typed?{id}:{}};
    const master=typed&&kind!==12?null:lookup?lookup(item.name):Object.values(state?.const?.$equips||{}).find(row=>row?.api_name===item.name);
    return {name:item.name,count,...typed?{kind,id}:{},...level?{level}:{},...master&&Number.isFinite(Number(master.api_type?.[3]))?{iconType:Number(master.api_type[3])}:{}};
  }
  if(kind===18)return {name:'战果',count,rewardType:'ranking'};
  if(!Number.isSafeInteger(kind)||!Number.isSafeInteger(id)||id<=0)return null;
  const master=kind===12?state?.const?.$equips?.[id]:kind===13?state?.const?.$useitems?.[id]:kind===11?state?.const?.$ships?.[id]:null;
  const fallback={11:'舰娘',12:'装备',13:'道具',14:'家具'}[kind]||'奖励';
  return {name:kind===13&&itemNames[id]||master?.api_name||`${fallback} #${id}`,count,kind,id,...level?{level}:{},
    ...kind===12&&Number.isFinite(Number(master?.api_type?.[3]))?{iconType:Number(master.api_type[3])}:{}};
}
function rewards(live,state,definition,lookup,otherReference){
  const entry=definition&&(eventRewards[definition.code]||rewardCatalog[definition.code])||
    otherReference?.rewards&&{id:otherReference.id,...otherReference.rewards};
  const reference=entry&&(!entry.id||entry.id===Number(live.api_no))?entry:null;
  const names=['燃料','弹药','钢材','铝土'];
  const valid=values=>Array.isArray(values)&&values.length===4&&values.every(n=>Number.isSafeInteger(n)&&n>=0);
  const values=valid(live.api_get_material)?live.api_get_material:reference?.resources||otherReference?.resources;
  const resources=valid(values)?values.map((amount,index)=>({name:names[index],amount})).filter(row=>row.amount>0):null;
  const fixed=(reference?.fixed||[]).map(item=>rewardItem(item,state,lookup)).filter(Boolean);
  const actual=Array.isArray(live.api_select_rewards)&&live.api_select_rewards.length?live.api_select_rewards:null;
  const source=actual||reference?.choices||[];
  const choices=source.filter(Array.isArray).map(group=>group.map(item=>rewardItem(item,state,lookup)).filter(Boolean)).filter(group=>group.length);
  return {resources,fixed,choices,reference:!!reference,choicesFromGame:!!actual,shipBonus:Number(live.api_bonus_flag)===2};
}
function listOverviewQuests({state,questState,now=Date.now(),includeAvailable=false}={}){
  const snapshot=taskSnapshot(state,questState);
  if(!snapshot.known)return {status:'unknown',tasks:[]};
  const seen=new Set(),tasks=[];let equipmentByName;
  const practice=new Map(listPracticeQuests({state,questState:snapshot,now}).tasks.map(task=>[task.id,task]));
  // A completed quest no longer accumulates kills. Only active, structured
  // objectives can justify suggesting the shared carrier/transport encounter.
  const definitionFor=live=>{
    const category=Number(live?.api_category);
    // Other game categories may reuse an ID from a sortie/practice/expedition
    // definition. Only look up categories represented in our catalog.
    if(category>0&&![2,3,4,6,8,9,10,11].includes(category))return null;
    return findDefinition(live,now);
  };
  const activeSinks=snapshot.tasks.filter(live=>Number(live?.api_state)===2)
    .flatMap(live=>{const definition=definitionFor(live);return definition?.category==='B'?definition.goals||[]:[];})
    .filter(goal=>goal.kind==='sinkEnemy');
  // Build once per current store, only when a reward has a literal name. Do
  // not cache across snapshots: poi may update the master table in place.
  const lookup=name=>{
    if(!equipmentByName){equipmentByName=new Map();for(const row of Object.values(state?.const?.$equips||{}))
      if(row?.api_name&&!equipmentByName.has(row.api_name))equipmentByName.set(row.api_name,row);}
    return equipmentByName.get(name);
  };
  for(const live of snapshot.tasks){
    const id=Number(live?.api_no),status=Number(live?.api_state);
    if(!Number.isInteger(id)||id<=0||!([2,3].includes(status)||includeAvailable&&status===1)||seen.has(id))continue;
    const definition=definitionFor(live);
    const category=definition?.category||({1:'A',2:'B',3:'C',4:'D',5:'E',6:'F',7:'G',8:'B',9:'B',10:'B',11:'F'})[Number(live.api_category)]||'O';
    const otherReference=!definition?findOtherReference(live):null;
    seen.add(id);
    const practiceTask=category==='C'?practice.get(id):null;
    let goals;
    if(practiceTask){
      goals=practiceTask.goals.map(goal=>({...goal,known:!!goal.kind,
        destinations:practiceTask.supported&&['practice','practiceWin'].includes(goal.kind)?[{kind:'practice',label:'演习'}]:
          goal.map||goal.anyTargets?destinations(goal,'B',state):[]}));
    }else if(definition){
      goals=(definition.goals||[]).map(goal=>{
        const display={...goal,label:goalLabel(goal,{}),destinations:category==='F'?[]:destinations(goal,category,state,status===2?activeSinks:[])};
        if(category==='F'&&goal.kind==='factoryDiscard'){
          const key=crypto.createHash('sha256').update(JSON.stringify([definition.code,goal])).digest('hex');
          return {...display,known:true,otherEvent:'destory_item',count:goal.quantity,key};
        }
        if(category==='F'||goal.kind==='sauryInventory')return {...display,known:true};
        return {...display,key:crypto.createHash('sha256').update(JSON.stringify(goal)).digest('hex'),count:Math.max(1,Number(goal.count)||1)};
      });
    }else{
      goals=otherGoals(otherReference);
      if(!goals.length)goals=[{label:'目标条件待确认',destinations:[]}];
    }
    const label=Number(live.api_label_type),observedPeriod=label>=101&&label<=112?'yearly':({1:'once',2:'daily',3:'weekly',6:'monthly',7:'quarterly'})[label];
    tasks.push({id,code:practiceTask?.supported?practiceTask.code:definition?.code||null,title:live.api_title||definition?.title||`任务 ${id}`,gameTitle:typeof live.api_title==='string'?live.api_title:'',description:gameDescription(live.api_detail),source:definition?.source||otherReference?.source,
      ...otherReference?{progressCode:otherReference.code}:{},
      category,state:status,progressFlag:live.api_progress_flag==null?null:Number(live.api_progress_flag),period:practiceTask?.period||definition?.period||observedPeriod||otherReference?.period||null,
      fleetRequirements:definition?describeFleetRequirements(definition.fleet):null,goals,
      ...otherReference?{otherReference:{code:otherReference.code,description:otherReference.description,requirements:otherReference.requirements,
        requirementsSource:otherReference.requirementsSource,confidence:otherReference.confidence}}:{},
      rewards:rewards(live,state,definition,lookup,otherReference)});
  }
  tasks.sort((a,b)=>a.id-b.id);
  return {status:'ready',tasks};
}
// Only cumulative actions have a local count. Inventory, equipment and fleet
// checks must always follow the current game state, even if they have a key.
const actions=new Set(['battle','bossWin','departSortie','sinkEnemy','reachGoal','reachNode','mapGaugeClear','battleWin',
  'sortie','bossReach','practice','practiceWin','expeditionDepart','expeditionReturn']);
const otherActions=new Set(['supply','repair','create_ship','create_item','destroy_ship','destory_item','remodel_item','remodel_ship']);
function canEditQuestGoal(task,goal){
  return task?.state===2&&!!(task.code||task.progressCode)&&!!goal?.key&&Number.isSafeInteger(goal.count)&&goal.count>0&&
    (actions.has(goal.kind)||otherActions.has(goal.otherEvent));
}
module.exports={listOverviewQuests,destinations,missionId,rewards,gameDescription,canEditQuestGoal};
