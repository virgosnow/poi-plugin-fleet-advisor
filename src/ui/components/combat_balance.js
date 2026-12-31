'use strict';
const {LABELS}=require('../../domain/combat/combat_balance');
const {forecastSummary}=require('../../domain/combat/sortie_summary');
const {aVictoryTP}=require('../../domain/combat/transport_points');
const {t,registerCatalog}=require('../../shared/i18n');
const catalog=require('../i18n/combat');
registerCatalog('zh-CN',catalog.zhCN);registerCatalog('ja',catalog.ja);registerCatalog('zh-TW',catalog.zhTW);
// Missing evidence is not an even battle. An estimated comparison is a
// model reference, not an empirically measured victory or retreat rate.
const TIER_MARKS={
  '压倒性优势':['M2 2.5 5.5 6 2 9.5','M6 2.5 9.5 6 6 9.5'],
  '明显优势':['M4 2.5 7.5 6 4 9.5'],
  '势均力敌':['M6 2 10 6 6 10 2 6Z'],
  '明显劣势':['M8 2.5 4.5 6 8 9.5'],
  '压倒性劣势':['M10 2.5 6.5 6 10 9.5','M6 2.5 2.5 6 6 9.5']
};
function validBalance(assessment){
  return ['ready','estimated'].includes(assessment?.status)&&assessment?.balance&&
    Number.isFinite(assessment.balance.blueShare)&&assessment.balance.blueShare>=0&&assessment.balance.blueShare<=1&&
    LABELS.includes(assessment.balance.label);
}
function renderTierIcon(h,assessment){
  if(!validBalance(assessment))return null;
  return h('svg',{viewBox:'0 0 12 12','aria-hidden':true,focusable:false},
    ...TIER_MARKS[assessment.balance.label].map((d,i)=>h('path',{key:i,d})));
}
function renderTier(h,assessment){
  if(!validBalance(assessment))return null;
  const {label}=assessment.balance;
  return h('strong',{className:'paa-balance-tier','data-tier':label,
    'aria-label':t('combat.aria',{label:t(label)})},renderTierIcon(h,assessment),t(label));
}
function renderCombatBalance(h,assessment,{compactUnselected=false}={}){
  if(!validBalance(assessment)){
    const text=({partial:'部分待确认',unselected:'选择路线',empty:'选择舰娘',pending:'计算中',awaitingCompletion:'一键补全后计算',unreachable:'当前编成无法沿此路线到达'})[assessment?.status]||'战况预测待确认';
    return h('div',{className:'paa-balance-pending',role:'status','aria-label':t('combat.pendingAria',{status:t(text)})},
      h('div',{className:'paa-balance-labels','aria-hidden':true},h('span',null,t('我方')),
        h('span',{className:'paa-balance-placeholder-text'},compactUnselected&&assessment?.status==='unselected'?'—':t(text)),h('span',null,t('敌方'))),
      h('div',{className:'paa-balance-track','data-pending':true,'aria-hidden':true}));
  }
  const {blueShare,label}=assessment.balance;
  return h('div',{className:'paa-combat-balance','data-tier':label,
    'aria-label':t('combat.aria',{label:t(label)})},
    h('div',{className:'paa-balance-labels'},h('span',null,t('我方')),h('span',null,t('敌方'))),
    h('div',{className:'paa-balance-track','aria-hidden':true},
      h('span',{className:'paa-balance-blue',style:{width:`${blueShare*100}%`}}),
      h('span',{className:'paa-balance-divider',style:{left:`${blueShare*100}%`}})));
}
// A nonzero outcome can round to 0.0% (or 100.0%) in the extended run.
function rate(count,total){
  if(!Number.isSafeInteger(total)||total<=0||!Number.isSafeInteger(count)||count<0||count>total)return null;
  return percentage(count/total);
}
function percentage(ratio){
  if(!Number.isFinite(ratio))return '—';
  const value=(100*ratio).toFixed(1);
  return ratio>0&&value==='0.0'?'<0.1%':ratio<1-1e-12&&value==='100.0'?'>99.9%':value+'%';
}
// Use the same precision as percentage() at the color boundaries.
function rateTone(ratio){
  if(!Number.isFinite(ratio))return;
  const pct=Number((100*ratio).toFixed(1));
  return pct<20?'bad':pct<40?'warning':pct<60?'neutral':pct<80?'accent':'good';
}
function costGrade(cost){
  if(!Number.isFinite(cost))return {label:'—'};
  const total=Math.round(cost);
  if(total<250)return {label:t('combat.costVeryLow'),tone:'good'};
  if(total<500)return {label:t('combat.costLow'),tone:'accent'};
  if(total<900)return {label:t('combat.costBalanced'),tone:'neutral'};
  if(total<1500)return {label:t('combat.costHigh'),tone:'warning'};
  return {label:t('combat.costVeryHigh'),tone:'bad'};
}
function renderDetails(h,assessment,showTaskA=false,{ships=[],routeProbability}={}){
  const rows=Array.isArray(assessment?.diagnostics?.nodes)?assessment.diagnostics.nodes:[];
  const journeys=assessment?.diagnostics?.journeys;
  const sampleCount=journeys?.samples,shipNames=new Map(ships.map(ship=>[ship.id,ship.name]));
  const summary=forecastSummary(assessment?.diagnostics,routeProbability);
  const arrival=assessment?.unsupportedArrival??summary?.arrival;
  const cost=summary&&costGrade(summary.cost);
  const target=assessment?.diagnostics?.target;
  const score=assessment?.sortieScore;
  const transport=score?.mode==='transport',fish=score?.mode==='saury'&&Number.isFinite(score.amount),kill=score?.mode==='kill';
  const baseline=kill?summary?.flagshipSunk:summary?.bossS;
  const outcome=fish?score.amount.toFixed(2):score?.mode==='mixed'?
    percentage(score.outcome):score?.mode!=='arrival'&&summary&&target?
    (summary.reached?percentage(baseline):t('combat.targetNotReached')):null;
  const supported=kill?summary?.supportedFlagshipSunk:score?.mode==='balanced'||!score?summary?.supportedBossS:null;
  const sparkle=kill&&supported!=null?assessment.sparkle:null;
  const taskA=showTaskA&&!assessment?.diagnostics?.branchUncertain&&!assessment?.diagnostics?.branches?.length?
    rate(target?.aOrBetter,sampleCount):null;
  const percent=value=>Number.isFinite(value)&&value>=0?`${(value*100).toFixed(1)}%`:'—';
  const shipRisks=Number.isInteger(sampleCount)&&sampleCount>0&&Array.isArray(assessment?.diagnostics?.enrouteSevere)?
    assessment.diagnostics.enrouteSevere.map((entry,index)=>({...entry,index})).filter(entry=>
      Number.isSafeInteger(entry.shipId)&&entry.shipId>0&&Number.isInteger(entry.count)&&entry.count>0&&entry.count<=sampleCount)
      .sort((a,b)=>b.count-a.count||a.index-b.index):[];
  const branch=assessment?.diagnostics?.representativePath;
  const branchLabel=Array.isArray(branch)&&branch.length&&(assessment.diagnostics.branchUncertain||assessment.diagnostics.branches?.length)?
    t('combat.shipBranch',{path:branch.join('→')}):null;
  const supply=value=>Number.isFinite(value)&&value>=0?(value>=1?t('满'):`${Math.round(value*100)}%`):'—';
  const ratio=(left,right)=>h('span',{className:'paa-balance-ratio','aria-label':`${left} / ${right}`},
    h('span',null,left),h('span',{'aria-hidden':true},'/'),h('span',null,right));
  const summaryRow=(label,value,tone)=>value?h('div',{className:'paa-balance-summary-row'},
    h('span',null,label),h('strong',{'data-tone':tone},value)):null;
  const transportRow=(rank,tp)=>summaryRow(t('combat.tp',{rank}),Number.isFinite(tp)?`${tp} TP`:'—',rateTone(score.outcome));
  const supportRow=(label,value,more=false)=>summaryRow([
    h('span',{key:'branch',className:'paa-balance-branch','aria-hidden':true},more?'├\t':'└\t'),
    sparkle?t(label,{threshold:sparkle.condition-1}):t(label)],value==null?t('combat.targetNotReached'):percentage(value),rateTone(value));
  const showSummary=summary||taskA||shipRisks.length;
  const shownSamples=summary?.samples??sampleCount;
  return h('div',{className:'paa-balance-details'},
    h('div',{className:'paa-balance-summary'},
      showSummary?h('div',{className:'paa-balance-summary-head','data-tooltip':branchLabel},
        h('span',null,t('combat.referenceCases')),Number.isSafeInteger(shownSamples)&&shownSamples>0?
          h('span',{className:'paa-balance-samples'},t('combat.sampleCount',{count:shownSamples})):null):null,
      summaryRow(t('combat.arrival'),summary&&percentage(arrival),rateTone(arrival)),
      ...(summary&&assessment?.unsupportedArrival!=null?[supportRow('combat.supportedArrival',summary.arrival,sparkle)]:[]),
      ...(sparkle?[supportRow('combat.sparkled',sparkle.arrival)]:[]),
      ...(transport?[transportRow('S',score.sVictoryTP),transportRow('A',aVictoryTP(score.sVictoryTP))]:
        [summaryRow(fish?t('combat.fish'):t(kill?'combat.targetKill':'combat.targetS')+
          (summary?.reached&&target?.includeNight?t('（含夜战）'):''),outcome,rateTone(fish||score?.mode==='mixed'?score.outcome:baseline))]),
      ...(supported!=null?[supportRow('combat.supportedS',supported,sparkle)]:[]),
      ...(sparkle?[supportRow('combat.sparkled',sparkle.supportedFlagshipSunk)]:[]),
      summaryRow(t('combat.resourceCost'),cost?.label,cost?.tone),
      summaryRow(t('combat.taskA'),taskA),
      shipRisks.length?h('section',{className:'paa-balance-ship-risks','aria-label':t('combat.shipHeavy')},
        h('div',{className:'paa-balance-summary-head'},h('span',null,t('combat.shipHeavy'))),
        ...shipRisks.map(entry=>h('div',{className:'paa-balance-ship-row',key:entry.shipId},
          h('span',{className:'paa-balance-ship-name'},shipNames.get(entry.shipId)||t('combat.shipPosition',{position:entry.index+1})),
          h('strong',null,rate(entry.count,sampleCount))))):null),
    rows.length?h('div',{className:'paa-balance-summary-head paa-balance-node-head'},h('span',null,t('combat.nodeDetails'))):null,
    rows.length?h('div',{className:'paa-balance-table-scroll'},h('table',{'aria-label':t('逐点敌我战况参考')},
      h('thead',null,h('tr',null,...['节点','战前油弹','我方损失','敌方损失','大破率'].map(label=>h('th',{key:label,scope:'col'},t(label))))),
      h('tbody',null,...rows.map((row,i)=>h('tr',{key:`${row.id}:${i}`},
        h('th',{scope:'row'},t('combat.point',{node:row.id})),
        h('td',null,ratio(supply(row.supplyBefore?.fuel),supply(row.supplyBefore?.ammo))),
        h('td',null,row.visits>0?percent(row.ownHpLoss):'—'),
        h('td',null,row.visits>0?percent(row.enemyHpLoss):'—'),
        h('td',null,rate(row.severe,row.visits)||'—')))))):
      h('p',{className:'paa-muted'},t('暂无逐点参考数据')));
}
module.exports=renderCombatBalance;
module.exports.renderTier=renderTier;
module.exports.renderTierIcon=renderTierIcon;
module.exports.renderDetails=renderDetails;
