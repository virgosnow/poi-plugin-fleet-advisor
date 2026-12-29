'use strict';

const DATA=require('../../../data/quests/requirements.json');
const FACTORY=require('../../../data/quests/factory.json');
const LIMITED_EVENTS=require('../../../data/quests/limited');
const MISSIONS=require('../../../data/expedition_rewards.json').missions;
const {normalizeName}=require('../../shared/name_matching');
const {error}=require('../../shared/errors');
const {evaluateFleetRequirements,createFleetRequirementEvaluator,describeFleetRequirements}=require('./fleet_requirements');
const {questAtDay}=require('./quest_versions');
const crypto=require('node:crypto');
const INDEX=new Map(),pendingTitles=new Map();
const titleKey=value=>normalizeName(String(value||'').replace(/&amp;/g,'&')).replace(/\s/g,'');
for(const [quests,event] of [[DATA.quests,null],[FACTORY.quests,null],...LIMITED_EVENTS.map(event=>[event.quests.filter(q=>['B','C','D','F'].includes(q.category)),event])])
  for(const quest of quests)for(const id of quest.ids){
    if(!INDEX.has(id))INDEX.set(id,[]);INDEX.get(id).push({quest,event});
  }
// New limited quests may be documented before their numeric game IDs are known.
// Only those entries can match by full title, live category and event window.
for(const event of LIMITED_EVENTS)for(const quest of event.quests){
  if(!quest.requireTitleMatch||quest.ids.length||!quest.title)continue;
  const key=titleKey(quest.title);
  if(!pendingTitles.has(key))pendingTitles.set(key,[]);
  pendingTitles.get(key).push({quest,event});
}
const enemyLabel={carrier:'空母',submarine:'潜水舰',transport:'运输舰'};
const statusOf=checks=>checks.some(c=>c.status==='unmet')?'unmet':checks.some(c=>c.status==='unknown')?'unknown':'met';

function taskSnapshot(state,provided){
  const snapshot=provided??state?.questState;
  if(snapshot)return snapshot.known===true&&Array.isArray(snapshot.tasks)?snapshot:{known:false,tasks:[]};
  const legacy=state?.info?.quests;
  if(Array.isArray(legacy))return {known:true,tasks:legacy};
  if(legacy&&typeof legacy==='object'&&!legacy.activeQuests&&!legacy.records){
    const tasks=Object.values(legacy);
    if(tasks.every(q=>q&&Number(q.api_no)>0))return {known:true,tasks};
  }
  return {known:false,tasks:[]};
}
function findDefinition(task,now){
  const id=Number(task.api_no);
  if(!Number.isSafeInteger(id)||id<=0)return null;
  const title=titleKey(task.api_title);
  const category=({2:'B',3:'C',4:'D',6:'F',8:'B',9:'B',10:'B',11:'F'})[Number(task.api_category)];
  const day=new Date(now+9*60*60*1000).toISOString().slice(0,10);
  const candidates=INDEX.get(id)||(category&&pendingTitles.get(title))||[];
  const allowed=candidates.filter(({quest,event})=>
    (category?quest.category===category:!event?.requireCategoryMatch)&&(!event||day>=event.startDate&&(!event.endDate||day<=event.endDate))&&
    (!(quest.requireTitleMatch||candidates.length>1)||titleKey(quest.title)===title));
  return allowed.length===1?questAtDay(allowed[0].quest,day):null;
}
function resolveQuestCodes(codes){
  if(!Array.isArray(codes)||codes.some(code=>typeof code!=='string')||new Set(codes).size!==codes.length)
    throw error('INVALID_QUERY','任务选择无效，请重新选择');
  const definitions=[...DATA.quests,...LIMITED_EVENTS.flatMap(event=>event.quests)];
  return codes.map(code=>{
    const matches=definitions.filter(q=>q.code===code&&['B','D'].includes(q.category));
    if(matches.length!==1)throw error('INVALID_QUERY',`所选任务 ${code} 的编成资料不可用，请重新选择`);
    return matches[0];
  });
}
function missionNumber(id){
  const raw=String(id??'').toUpperCase();return String(MISSIONS[raw]?.wikiId||raw);
}
function relation(goal,{mapId,missionId}){
  if(missionId!==undefined&&missionId!==null){
    if(!['expeditionDepart','expeditionReturn'].includes(goal.kind))return false;
    const id=missionNumber(missionId);
    return goal.missionId==='any'||missionNumber(goal.missionId)===id||goal.anyMissionIds?.some(value=>missionNumber(value)===id)||false;
  }
  if(!mapId||['expeditionDepart','expeditionReturn'].includes(goal.kind))return false;
  if(goal.kind==='sauryInventory')return !!require('../routes/saury').nodes[mapId];
  if(goal.kind==='sinkEnemy'){
    const targets=DATA.enemyTargets[mapId];
    if(!targets)return 'unknown';
    if(!Object.hasOwn(targets,goal.enemyGroup))return 'unknown';
    return targets[goal.enemyGroup].some(name=>!(goal.excludedNames||[]).some(excluded=>name.startsWith(excluded)));
  }
  if(goal.anyTargets)return goal.anyTargets.some(target=>target.map===String(mapId));
  return goal.map==='any'||goal.map===String(mapId)||!goal.map&&goal.kind==='departSortie';
}
// Display the uniquely identified second 7-2 Boss without changing the
// underlying objective: persisted progress keys hash its original fields.
function displayGoalNode(goal){
  if(goal.node)return goal.node;
  if(goal.kind!=='bossWin'||goal.map!=='7-2'||Number(goal.phase)!==2)return null;
  try{
    const nodes=require('../../shared/route_data').getRoute('7-2')?.bossPhases?.gauge2;
    return Array.isArray(nodes)&&nodes.length===1?nodes[0]:null;
  }catch(_){return null;}
}
function goalLabel(goal,{mapId,missionId,period}={}){
  const count=Number(goal.count||1),map=goal.map==='any'?'任意海域':goal.map||String(mapId||'');
  const node=displayGoalNode(goal),place=node?`${map} ${node}点`:goal.phase?`${map} 第${goal.phase}阶段`:map;
  const rank=goal.rankMin==='win'?'胜利':goal.rankMin==='B'?'B胜以上':goal.rankMin==='A'?'A胜以上':goal.rankMin==='S'?'S胜':goal.rankMin?`${goal.rankMin}胜以上`:'';
  switch(goal.kind){
    case 'sauryInventory':return `持有秋刀鱼 ${goal.quantity} 条（领取不消耗）`;
    case 'factoryEquip':if(goal.replaceWith)return `${goal.requiredDuringPractice?'演习时':''}第一舰队旗舰第${goal.slots.join('、')}槽各装备一件未上锁的 ${goal.name}（领取时替换为${goal.replaceWith}）`;
      return `旗舰第${goal.slots.join('、')}槽装备 ${goal.name}${goal.levelMin?` ★${goal.levelMin}以上`:goal.level?` ★${goal.level}`:''}${goal.replaceMax?'（达成时替换为★10）':goal.consume||goal.level?'（达成时消耗）':''}`;
    case 'factoryDiscard':return `废弃 ${goal.name} ×${goal.quantity}`;
    case 'factoryPrepare':return `准备 ${goal.items.map(item=>`${item.name||({dev:'开发资材',build:'高速建造材',saury:'秋刀鱼',airArmament:'新型航空兵装资材',newArmament:'新型兵装资材',arsenal:'工厂资源'})[item.key]||item.key}${item.levelMin?` ★${item.levelMin}以上`:''} ×${item.quantity}`).join('、')}（达成时消耗）`;
    case 'practice':case 'practiceWin':{
      const when=goal.withinDay||goal.within==='sameDay'?'本日':period==='weekly'?'本周':'';
      return `${when}演习${goal.rankMin==='any'?'':rank} ${count}次`;
    }
    case 'equippedItems':return `装备战斗粮食 ${count}件（领取时消耗）`;
    case 'bossWin':return `${place} Boss ${rank} ${count}次`;
    case 'battleWin':return `${place} ${rank} ${count}次`;
    case 'battle':return `${place}${goal.bossOnly?' Boss':''}交战 ${count}次${goal.defeatAllowed?'（败北也可）':''}`;
    case 'departSortie':return `${map||'任意海域'}出击 ${count}次`;
    case 'bossReach':return `${place}抵达Boss ${count}次`;
    case 'reachGoal':return `${place}抵达终点 ${count}次`;
    case 'reachNode':return `${place}抵达 ${count}次`;
    case 'mapGaugeClear':return `${place}击破血条 ${count}次`;
    case 'sinkEnemy':return `击沉${enemyLabel[goal.enemyGroup]||goal.enemyGroup} ${count}艘${goal.excludedNames?.length?`（不含${goal.excludedNames.join('／')}）`:''}`;
    case 'sortie':return `${goal.anyTargets.map(target=>target.map).join('／')} Boss合计${rank} ${count}次`;
    case 'expeditionDepart':return `${goal.missionId==='any'?'任意远征':missionNumber(goal.missionId||missionId)+'号远征'}出发 ${count}次`;
    case 'expeditionReturn':{
      const missions=goal.anyMissionIds?`${goal.anyMissionIds.join('／')}号远征合计`:goal.missionId==='any'?'任意远征':missionNumber(goal.missionId)+'号远征';
      return `${missions}${goal.resultMin==='greatSuccess'?'大成功':'成功'} ${count}次`;
    }
    default:return '任务目标待确认';
  }
}
function resourcesChecks(quest,state){
  const requested=quest.recommendationActionResources||quest.claimResources;
  if(!requested)return [];
  const source=state?.info?.resources;
  const names={fuel:['燃料',0,1],ammo:['弹药',1,2],steel:['钢材',2,3],bauxite:['铝土',3,4]};
  return Object.entries(requested).map(([key,required])=>{
    const [name,index,apiId]=names[key]||[key,-1,-1];
    let value;
    if(Array.isArray(source)){
      const record=source.find(item=>item&&typeof item==='object'&&Number(item.api_id)===apiId);
      value=record?record.api_value:typeof source[index]==='number'?source[index]:undefined;
    }else value=source?.[key];
    const known=value!==undefined&&Number.isFinite(Number(value));
    return {label:`${name}≥${required}（领取消耗）`,required,...known?{actual:Number(value)}:{},status:known?Number(value)>=required?'met':'unmet':'unknown'};
  });
}

// Match destination and observed task state without inspecting the player's fleet.
function relatedQuestEntries({state,mapId,missionId,questState,now=Date.now()}={}){
  const snapshot=taskSnapshot(state,questState);
  if(!snapshot.known)return {status:'unknown',tasks:[]};
  const tasks=[],seen=new Set();
  for(const live of snapshot.tasks){
    if(!live||![1,2,3].includes(Number(live.api_state))||seen.has(Number(live.api_no)))continue;
    const definition=findDefinition(live,now);
    if(!definition||!['B','D'].includes(definition.category))continue;
    const entries=definition.goals.map(goal=>({goal,relation:relation(goal,{mapId,missionId})}));
    const related=entries.filter(entry=>entry.relation!==false);
    if(!related.length)continue;
    seen.add(Number(live.api_no));
    tasks.push({live,definition,entries,related});
  }
  return {status:'ready',tasks};
}
function countRelatedQuests(input){
  const result=relatedQuestEntries(input);
  return {status:result.status,count:result.status==='ready'?result.tasks.length:null};
}

// This function checks a draft against requirements. It neither tracks quest
// completion nor promises that the next sortie/expedition will succeed.
function listRelatedQuests({state,mapId,missionId,slots=[],deckId,questState,now=Date.now()}={}){
  const matched=relatedQuestEntries({state,mapId,missionId,questState,now});
  if(matched.status!=='ready')return {status:'unknown',tasks:[]};
  const tasks=[];let evaluate;
  for(const {live,definition,entries,related} of matched.tasks){
    if(!evaluate)evaluate=createFleetRequirementEvaluator(state);
    const evaluation=evaluate(definition.fleet,slots,deckId);
    const checks=evaluation.checks.concat(resourcesChecks(definition,state));
    if(related.some(entry=>entry.relation==='unknown'))checks.push({label:'本海域目标敌舰资料待确认',status:'unknown'});
    const goals=entries.map(({goal,relation})=>({...goal,...goal.kind==='sauryInventory'?{}:{key:crypto.createHash('sha256').update(JSON.stringify(goal)).digest('hex'),count:Math.max(1,Number(goal.count)||1)},label:goalLabel(goal,{mapId,missionId}),relatedToCurrent:relation!==false}));
    const completion=definition.completionChecks||[];
    if(completion.some(check=>check.kind==='noRetreatedShips'))goals.push({kind:'noRetreatedShips',label:'到达目标时所需舰娘均未退避'});
    if(completion.some(check=>check.kind==='recheckFleetAtGoal'))goals.push({kind:'recheckFleetAtGoal',label:'到达目标时仍须保持指定编成'});
    tasks.push({id:Number(live.api_no),code:definition.code,title:live.api_title||definition.title,gameTitle:typeof live.api_title==='string'?live.api_title:'',description:live.api_detail||'',
      state:Number(live.api_state),progressFlag:live.api_progress_flag==null?null:Number(live.api_progress_flag),period:definition.period,source:definition.source,
      summary:goals.map(goal=>goal.label).join('；'),fleetRequirements:describeFleetRequirements(definition.fleet),checks,status:statusOf(checks),goals});
  }
  tasks.sort((a,b)=>b.state-a.state||a.id-b.id);
  return {status:'ready',tasks};
}

module.exports={listRelatedQuests,countRelatedQuests,evaluateFleetRequirements,resolveQuestCodes,taskSnapshot,findDefinition,goalLabel,displayGoalNode,missionNumber,relation};
