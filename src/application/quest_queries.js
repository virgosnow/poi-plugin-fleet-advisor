'use strict';
const {findDefinition,resolveQuestCodes,goalLabel}=require('../domain/quests/quest_requirements');
const {listOverviewQuests}=require('../domain/quests/quest_overview');
const {resolvePracticeCodes}=require('../domain/quests/practice_quests');
const {createFleetRequirementEvaluator,describeFleetRequirements}=require('../domain/quests/fleet_requirements');
const {factoryPlacement}=require('../domain/quests/factory_equipment');
const {error}=require('../shared/errors');
const periods={'日常':'daily','周常':'weekly','月常':'monthly','季常':'quarterly','年常':'yearly','单次':'once',
  '限时单次':'limited','限时周常':'limited','限时日常':'limited',daily:'daily',weekly:'weekly',monthly:'monthly',quarterly:'quarterly',yearly:'yearly',once:'once',limited:'limited'};
const categories={2:'sortie',3:'practice',4:'expedition',8:'sortie',9:'sortie',10:'sortie'};
const states={1:'available',2:'active',3:'complete'};
const labelPeriods={1:'once',2:'daily',3:'weekly',6:'monthly',7:'quarterly'};

function queryQuests(result,args={},now=Date.now(),{state={},progress}={}){
  if(result?.status!=='ready'||!Array.isArray(result.tasks))return {
    status:result?.status||'unavailable',complete:false,items:[],total:null,
    note:'Task list was not collected completely. Wait for the game home screen to be idle and retry; do not infer missing quests.'};
  const overview=listOverviewQuests({state,now,includeAvailable:true,questState:{known:true,tasks:result.tasks}}).tasks;
  const byId=new Map(overview.map(task=>[task.id,task]));
  const corrected=new Set(),counts=progress?.getMany(state,overview,corrected);
  const rows=result.tasks.map(task=>{
    const item=byId.get(Number(task.api_no));
    const definition=item&&!item.code?null:findDefinition(task,now);
    const label=Number(task.api_label_type);
    const period=periods[definition?.period]||(label>=101&&label<=112?'yearly':labelPeriods[label])||periods[item?.period]||null;
    const category=definition?.category==='D'?'expedition':definition?.category==='B'?'sortie':categories[task.api_category]||'other';
    return {id:task.api_no,title:task.api_title??null,description:task.api_detail??null,
      category,gameCategory:task.api_category??null,state:states[task.api_state]||'unknown',
      progressFlag:task.api_progress_flag??null,period,code:definition?.code??item?.progressCode??null,
      goals:definition?.goals??(item?.otherReference?item.goals:null),source:item?.source?.url??definition?.source?.url??null,
      fleetRequirements:item?.fleetRequirements??null,otherRequirements:item?.otherReference?.requirements??null,
      goalDetails:item?.goals.map(goal=>{
        const key=`${item.id}:${goal.key}`;
        return {...goal,localCount:item.state===2&&goal.key?counts?.get(key)??null:null,corrected:corrected.has(key)};
      })??null,rewardDetails:item?.rewards??null,
      rewards:task.api_get_material??null,selectRewards:task.api_select_rewards??null};
  });
  const unknownPeriodCount=rows.filter(row=>!row.period).length;
  const search=String(args.search||'').toLocaleLowerCase();
  const filtered=rows.filter(row=>(!args.category||row.category===args.category)&&(!args.period||row.period===args.period)&&
    (!args.state||row.state===args.state)&&(!search||`${row.code||''} ${row.title||''} ${row.description||''}`.toLocaleLowerCase().includes(search)));
  const offset=args.offset??0,limit=args.limit??50;
  return {status:'ready',complete:true,capturedAt:new Date(now).toISOString(),pages:result.pages,
    total:filtered.length,offset,limit,nextOffset:offset+limit<filtered.length?offset+limit:null,unknownPeriodCount,
    items:filtered.slice(offset,offset+limit),note:'Only currently available game tasks are listed. Catalog period and goals may be unknown; progressFlag is the game’s coarse progress indicator.'};
}
function evaluateQuestFleet(store,scheme,codes,kind){
  const evaluate=createFleetRequirementEvaluator(store);
  const items=codes.map(code=>{
    let quest;
    if(kind==='practice') [quest]=resolvePracticeCodes([code]);
    else{
      try{[quest]=resolveQuestCodes([code]);}
      catch(e){if(e.code!=='INVALID_QUERY')throw e;[quest]=resolvePracticeCodes([code]);}
    }
    if(!quest.fleet)throw error('INVALID_QUERY',`任务 ${code} 暂无可核对的编成条件`);
    const result=evaluate(quest.fleet,scheme.ships,scheme.fleet);
    if(quest.category==='C')for(const goal of quest.goals.filter(g=>g.kind==='factoryEquip')){
      const placement=factoryPlacement(goal,store,scheme);
      const status=!placement?'unknown':placement.complete?'met':'unmet';
      result.checks.push({label:goalLabel(goal),status,actual:placement?.count,required:goal.slots.length});
      if(status==='unmet'||result.status==='met')result.status=status;
    }
    return {code,category:quest.category,title:quest.title,fleetRequirements:describeFleetRequirements(quest.fleet),...result};
  });
  return {items,met:items.every(row=>row.status==='met')};
}
module.exports={queryQuests,evaluateQuestFleet};
