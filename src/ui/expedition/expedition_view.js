'use strict';
require('../i18n/readability');
const {t,registerCatalog}=require('../../shared/i18n');
const localeCatalog=require('../i18n/expedition_practice');
registerCatalog('ja',localeCatalog.ja);registerCatalog('zh-TW',localeCatalog.zhTW);registerCatalog('zh-CN',localeCatalog.zhCN);
const E=require('./expedition_model');
const {engagement}=require('./engagement_display');
const {runningTime,clockIcon,createExpeditionClock}=require('./expedition_clock');
const statusText=require('./status_text');
const disclosureCue=require('../components/disclosure_cue');
module.exports=React=>{
  const h=React.createElement,ResourceIcon=require('../components/resource_icon')(React);
  const ExpeditionClock=createExpeditionClock(React);
  const fleetFlag=number=>h('svg',{key:number,className:'paa-exp-fleet-flag',viewBox:'0 0 24 24','aria-hidden':true},
    h('path',{d:'M4 21V3m1 1h15l-3 4 3 4H5',fill:'none',stroke:'currentColor',strokeWidth:1.8,strokeLinecap:'round',strokeLinejoin:'round'}),
    h('text',{x:10.5,y:10,textAnchor:'middle',fontSize:7,fontWeight:700,fill:'currentColor'},String(number)));
  const resource=(name,itemId)=>h('span',{className:'paa-exp-resource','data-resource':name},
    h(ResourceIcon,{name}),(itemId==null?['燃料','弹药','钢材','铝土'].includes(name):[1,2,3,4,10,11,12,59].includes(itemId))?t(name):name);
  const unitBadge=unit=>h('small',{className:'paa-exp-value-unit'},t(unit==='hour'?'/小时':'/次'));
  const outcomeLabel=(label,percent)=>h(React.Fragment,null,`${t(label)} `,h('span',{className:'paa-exp-outcome-probability','data-known':percent!==null},percent===null?'—':percent+'%'));
  const incomeValue=(value,unit,minutes)=>{
    return [E.incomeText(value,unit,minutes)];
  };
  const itemResult=(item,available,guaranteed=false,great=false)=>{
    const value=!available?'—':!item.count?t('待确认'):guaranteed&&item.count===1?'1':`${guaranteed?1:0} ~ ${item.count}`;
    return h('span',{role:'cell',className:'paa-exp-item-condition','data-guaranteed':guaranteed,'data-great':great,'data-available':available&&item.count>0},h('strong',null,value,...(available&&item.count>0?[unitBadge('trip')]:[])));
  };
  const incomeTooltip=(row,missionId,outcome,unit,minutes,basePreview,repairReference)=>{
    const parts=basePreview?{
      base:row.success,bonus:null,
      great:outcome==='great'&&Number.isFinite(row.great)&&Number.isFinite(row.success)?row.great-row.success:outcome==='success'?0:null,
      cost:null,
    }:Object.fromEntries(E.incomeBreakdown(row,missionId).map(part=>[part.key,part[outcome]]));
    if(repairReference)parts.repair=Number.isFinite(row.repairCost)?-row.repairCost||0:null;
    return [['基础收益','base'],['收益加成','bonus'],['大成功加成','great'],['补给消耗','cost'],...(repairReference?[['修理消耗','repair']]:[])]
      .map(([label,key])=>[label,E.incomeText(parts[key],unit,minutes)])
      .filter(([,value])=>value!=='0'&&value!=='-0')
      .map(([label,value])=>`${t(label)}：${value}`).join('\n');
  };
  // Render fleet composition from type identifiers and numeric checks;
  // never parse translated display strings for a business decision.
  const conditionValue=(c,checks,mission)=>{
    if(c.type!=='fleetCompo')return t(c.value);
    const check=checks?.find(row=>row.type==='fleetCompo');
    const groups=check?.detail||mission?.fleetCompos?.map(rule=>({parts:Object.entries(rule).map(([estype,need])=>({estype,need,actual:'—'}))}));
    if(!groups)return t(c.value);
    return h('span',{className:'paa-exp-condition-groups'},...groups.map((group,index)=>
      h('span',{className:'paa-exp-condition-group',key:index},index?h('span',{className:'paa-exp-condition-or'},t('或')):null,
        ...(group.parts||[]).flatMap((part,i)=>[
          ...(i?[h('span',{className:'paa-exp-condition-or',key:`and:${i}`},t('readability.and'))]:[]),
          h('span',{className:'paa-exp-condition-part',key:`${part.estype}:${i}`},`${t(E.TYPES[part.estype]||part.estype)} ${part.actual} / ${part.need}`)
        ]))));
  };
  const conditionDetail=(c,checks)=>{
    const flagship=checks?.find(check=>check.type==='flagshipType');
    return flagship?.left?t('当前旗舰：{name}',{name:flagship.left}):t('尚未选择旗舰');
  };
  const repairTooltip=repair=>{
    if(!repair)return undefined;
    if(repair.status!=='reference')return t(repair.reason||'修理待确认');
    if(repair.protectedLine)return t(repair.note||'交战 II 型各项属性达到要求的 220%，已有无伤报告；实际损伤仍以游戏为准');
    if(![1,2].includes(repair.type)||typeof repair.protectedLine!=='boolean')return t(repair.note||repair.reason||'修理待确认');
    const scenario=t(repair.type===1?'参考情景：全队各损失最大耐久的 10%；非实际损伤概率或平均值':
      '参考情景：全队各损失最大耐久的 75%；非实际损伤概率或平均值');
    if(repair.time?.status!=='reference'||!Number.isFinite(repair.time.totalSeconds))return scenario;
    const minutes=Math.ceil(repair.time.totalSeconds/60),time=t('{hours}小时{minutes}分',{hours:Math.floor(minutes/60),minutes:minutes%60});
    return scenario+'\n'+t('新增入渠时间合计：{time}（可并行；未使用高速修复）',{time});
  };
  const conditionList=(conditions,checks,mission)=>h(React.Fragment,null,
    h('div',{className:'paa-exp-condition-caption paa-exp-condition-heading'},
      conditions.some(c=>c.type.startsWith('total'))?h('span',{className:'paa-exp-aircraft-note'},t('远征属性不计航空装备')):null,
      h('span',null,t('当前 / 要求'))),
    h('div',{className:'paa-exp-conditions'},...conditions.map((c,i)=>h('div',{className:'paa-exp-condition','data-satisfied':c.sat,'data-type':c.type,key:i},
      h('span',{className:'paa-exp-condition-label'},h('span',{'aria-hidden':true},c.sat===undefined?'·':c.sat?'✓':'!'),t(c.label)),h('strong',null,conditionValue(c,checks,mission),c.deficit>0?t('（差 {n}）',{n:c.deficit}):null),
      c.type==='flagshipType'&&c.detail?h('small',{className:'paa-exp-condition-detail'},conditionDetail(c,checks)):null))));
  const readyIcon=ready=>h('svg',{className:'paa-exp-ready-icon',viewBox:'0 0 16 16',width:14,height:14,fill:'none',stroke:'currentColor',strokeWidth:1.7,strokeLinecap:'round',strokeLinejoin:'round','aria-hidden':true},
    ready===false?[h('path',{key:'outline',d:'M8 2 15 14H1Z'}),h('path',{key:'mark',d:'M8 6v4m0 2v.1'})]:
      [h('circle',{key:'outline',cx:8,cy:8,r:6}),h('path',{key:'mark',d:ready?'m5 8 2 2 4-4':'M5 8h6'})]);
  const toggleOutcomeSpace=(event,disabled)=>{
    if(disabled||event.defaultPrevented||event.button!==undefined&&event.button!==0)return;
    const card=event.currentTarget,target=event.target?.nodeType===3?event.target.parentElement:event.target;
    if(card.querySelector('.paa-exp-requirements[open]'))return;
    if(!target||target.closest?.('summary, .paa-exp-requirements-content, .paa-exp-shortfalls'))return;
    // A scrollbar belongs to the reading area, not the card's toggle target.
    if(Number.isFinite(event.clientX)&&card.scrollHeight>card.clientHeight&&card.getBoundingClientRect){
      const rect=card.getBoundingClientRect(),gutter=card.offsetWidth-card.clientWidth;
      if(gutter>0){const rtl=card.ownerDocument?.defaultView?.getComputedStyle(card).direction==='rtl';
        if(rtl?event.clientX<=rect.left+gutter:event.clientX>=rect.right-gutter)return;}
    }
    if(card.ownerDocument?.getSelection?.()?.isCollapsed===false)return;
    card.querySelector('.paa-exp-requirements > summary')?.click();
  };
  function overview({mission,master,missionMasters={},missionProgress={},fleets=[],useItems={},expedition,rate,income,hasShips,incomeUnit='trip',onIncomeUnitChange,onMissionChange,disabled=false}){
    const conditions=E.requirements(expedition,mission),missing=conditions.filter(c=>c.sat===false);
    const ready=!expedition?t('待核对'):expedition.eligible?t('全部满足'):t('{n} 项待调整',{n:missing.length});
    const minutes=master?.api_time,hours=Math.floor(minutes/60),rest=minutes%60;
    const duration=Number.isFinite(minutes)&&minutes>0?`${hours?t('{n}小时',{n:hours}):''}${rest?t('{n}分',{n:rest}):''}`:null;
    const summary=mission?E.missionSummary(mission,master,useItems,missionProgress,fleets):null;
    const running=runningTime(summary,fleets);
    const combat=mission?engagement(mission.missionId):null;
    const items=E.rewardItems(master,useItems),chain=mission?E.missionChain(mission.missionId,missionMasters,missionProgress):null;
    const rateState=!Number.isFinite(rate)?'unknown':rate===0?'zero':rate>=100?'full':'partial';
    const showGreat=rate>0||!Number.isFinite(rate)&&items.length>0,showSuccess=!(Number.isFinite(rate)&&rate>=100);
    const greatPercent=Number.isFinite(rate)?Math.round(Math.min(100,Math.max(0,rate))):null;
    const successPercent=greatPercent===null?null:100-greatPercent;
    const basePreview=!hasShips&&!income,baseRows=basePreview?E.baseRewardRows(mission?.missionId):null;
    const incomeLabel=t(basePreview?'基础奖励':expedition?.eligible===false?'达标后净收益':income?.repair?.status==='reference'?'参考净收益':'净收益');
    const rewardRows=income?.rows||baseRows||['燃料','弹药','钢材','铝土'].map(name=>({name,net:null,greatNet:null}));
    const nextSummary=item=>{const master=missionMasters[item.missionId]||{};
      return E.missionSummary({missionId:item.missionId},{...master,api_reset_type:master.api_reset_type??(item.monthly?1:0)},useItems,missionProgress,fleets);};
    const chainText=(item,prerequisite=true)=>item.missionId?prerequisite?`${item.completed?'✓':'○'} ${item.number}${item.name?' '+item.name:''}（${item.monthly?t('本期'):''}${t(item.status)}）`:
      `${item.number}${item.name?' '+item.name:''}（${statusText.availability(nextSummary(item))}）`:
      item.kind==='map'?t('通关海域 {area}',{area:item.area}):item.kind==='quest'?t('完成任务 {quest}',{quest:item.quest}):t(item.text);
    const chainItem=(item,index,prerequisite)=>{
      if(!item.missionId)return h('span',{key:index,className:'paa-exp-chain-condition'},chainText(item));
      const next=prerequisite?null:nextSummary(item),available=next?.unlocked&&!next.runningFleets.length&&!(next.monthly&&next.completion==='completed');
      return h('button',{key:index,type:'button',className:'paa-exp-chain-item',
        'data-mission-id':item.missionId,'data-completed':prerequisite?item.completed:undefined,'data-available':available||undefined,'data-tooltip':item.name||undefined,'aria-label':chainText(item,prerequisite),disabled:disabled||!onMissionChange,
        onClick:()=>{if(!disabled)onMissionChange?.(item.missionId);}},h('strong',null,item.number),h('span',null,prerequisite?t(item.status):statusText.availability(next,{shortRunning:true})));
    };
    const chainRow=(label,items,all=false)=>items.length?h('div',{className:'paa-exp-chain-row',role:'group','aria-label':all?t('前置条件，全部需要'):t(label)+' '+t('远征')},h('span',{className:'paa-exp-chain-label'},t(label)),
      h('div',{className:'paa-exp-chain-items'},...items.flatMap((item,i)=>[all&&i?h('span',{key:`plus-${i}`,className:'paa-exp-chain-plus','aria-hidden':true},'＋'):null,chainItem(item,i,all)]))):null;
    const hasChain=chain&&(chain.before.length||chain.after.length);
    const statusHeading=tag=>h(tag,{className:'paa-exp-section-head'},h('h4',null,t(summary.monthly?'月度远征':'远征状态')),
      h('span',{className:'paa-exp-status-value','data-state':summary.status},running?fleetFlag(running.number):null,
        statusText.availability(running?{...summary,runningFleets:[running.number]}:summary)));
    return h(React.Fragment,null,
      summary?h('section',{className:'paa-exp-unlock','aria-label':t('远征状态与前置')},
        statusHeading('div'),hasChain?h('div',{className:'paa-exp-chain-collapse'},h('div',{className:'paa-exp-chain-clip'},
          h('div',{className:'paa-exp-chain','aria-label':t('远征链')},chainRow('前置',chain.before,true),chainRow('后续',chain.after)))):null):null,
      h('section',{className:'paa-exp-time','aria-label':t('远征时间')},
        h('div',{className:'paa-exp-section-head'},h('h4',null,t('远征时间')),running?h(ExpeditionClock,{running}):
          h('span',{className:'paa-exp-duration'},clockIcon(h),duration||'—')),
        combat&&combat.type!==0?h('div',{className:'paa-exp-engagement','data-type':combat.type??'unknown'},
          h('span',{className:'paa-exp-engagement-label'},combat.label),combat.repair?h('span',{className:'paa-exp-engagement-repair'},combat.repair):null):null),
      h('section',{className:'paa-exp-outcome','aria-label':t('出航条件'),'data-ready':expedition?.eligible,tabIndex:0,
        onClick:event=>toggleOutcomeSpace(event,disabled)},
        h('details',{key:mission?.missionId,name:'paa-expedition-detail',className:'paa-exp-requirements','aria-label':t('出航条件')},
          h('summary',null,t('出航条件'),h('span',{className:'paa-exp-ready','data-ready':expedition?.eligible},readyIcon(expedition?.eligible),h('span',null,ready)),disclosureCue(h)),
          h('div',{className:'paa-exp-requirements-content'},conditionList(conditions,expedition?.checks,mission))),
        missing.length?h('div',{className:'paa-exp-shortfalls','aria-label':t('未满足的出航条件')},h('div',{className:'paa-exp-condition-caption'},t('参考编成 · 尚未满足出航条件')),conditionList(missing,expedition?.checks,mission)):null),
      h('section',{className:'paa-exp-income','data-rate':rateState,'aria-label':(incomeUnit==='hour'?t('每小时'):t('expedition.incomePerTrip'))+incomeLabel},
        h('div',{className:'paa-exp-section-head'},h('div',{className:'paa-exp-income-title'},h('h4',null,incomeLabel),basePreview||!income?h('span',null,t(basePreview?'未扣补给 · 未计加成':'待核算补给')):
          income.repair?h('span',{tabIndex:0,'data-tooltip':repairTooltip(income.repair)},t(income.repair.status==='reference'?'含修理参考':'修理待确认')):null),
          h('div',{className:'paa-exp-income-unit',role:'group','aria-label':t('收益时间单位')},...['trip','hour'].map(unit=>h('button',{key:unit,type:'button','aria-pressed':incomeUnit===unit,onClick:()=>onIncomeUnitChange?.(unit)},unit==='hour'?t('每小时'):t('expedition.incomePerTrip'))))),
        h('div',{className:'paa-exp-income-table','data-columns':showGreat&&showSuccess?3:2,'data-has-items':items.length>0,'data-great-available':Number.isFinite(rate)?rate>0:'unknown','data-unit':incomeUnit,'data-preview':basePreview,role:'table','aria-label':t(basePreview?'远征基础奖励':income?.repair?.status==='reference'?'扣补给和参考修理后的远征收益':'扣补给后的远征收益')},
          h('div',{className:'paa-exp-income-row paa-exp-income-heading',role:'row'},h('span',{role:'columnheader'},t('奖励')),showSuccess?h('span',{role:'columnheader'},outcomeLabel('成功',successPercent)):null,showGreat?h('span',{role:'columnheader',className:'paa-exp-great-heading'},outcomeLabel('大成功',greatPercent)):null),
          ...rewardRows.map(r=>{const cell=outcome=>{const great=outcome==='great',value=basePreview?(great?r.great:r.success):(great?r.greatNet:r.net);
            const tooltip=(basePreview&&baseRows||income?.rows)?incomeTooltip(r,mission?.missionId,outcome,incomeUnit,master?.api_time,basePreview,income?.repair?.status==='reference'):null;
            return h('strong',{role:'cell',className:great?'paa-exp-resource-great':undefined,'data-negative':value<0,'data-zero':value===0,'data-missing':!Number.isFinite(value)},
              h('span',{className:'paa-exp-income-value',tabIndex:tooltip?0:undefined,'data-tooltip':tooltip||undefined,'data-tooltip-size':tooltip?'large':undefined,'data-tooltip-fast':tooltip?'true':undefined},...incomeValue(value,incomeUnit,master?.api_time)));};
            return h('div',{className:'paa-exp-income-row',role:'row',key:r.name},h('span',{role:'rowheader'},resource(r.name)),showSuccess?cell('success'):null,showGreat?cell('great'):null);}),
          ...items.map((item,index)=>h('div',{className:'paa-exp-income-row paa-exp-item-row',role:'row',key:`item-${index}`,'data-great-only':item.greatOnly},
            h('span',{role:'rowheader'},resource(item.name,item.id)),
            showSuccess?itemResult(item,!item.greatOnly):null,showGreat?itemResult(item,true,item.greatOnly,true):null))),
        income||basePreview&&baseRows?null:h('span',{className:'paa-exp-income-empty paa-muted'},t(hasShips?'收益或补给资料不足':'基础奖励资料不足'))));
  }
  function metrics({status,mission,income}){
    const hasShips=status.count>0,drumNeed=Math.max(0,Number(mission?.drums)||0),carrierNeed=Math.max(0,Number(mission?.drumCarriers)||0);
    const hasDrumGate=drumNeed>0||carrierNeed>0,drumsKnown=Number.isFinite(status.drums)&&Number.isFinite(status.carriers);
    const drumsReady=drumsKnown&&status.drums>=drumNeed&&status.carriers>=carrierNeed;
    const moraleKnown=hasShips&&!status.unknownMorale&&Number.isFinite(status.sparkled),allSparkled=moraleKnown&&status.sparkled===status.count;
    const drumReviewed=Boolean(mission)&&(!hasDrumGate||hasShips&&drumsKnown),drumSatisfied=drumReviewed&&(!hasDrumGate||drumsReady);
    const flash= !hasShips?'有闪待核对':!moraleKnown?'士气待确认':status.sparkled===status.count?'全队有闪':status.sparkled>0?'部分有闪':'全队无闪';
    const drums=!mission?'桶数待核对':!hasDrumGate?'无需运输桶':!hasShips||!drumsKnown?'桶数待核对':drumsReady?'运输桶达标':'运输桶不足';
    const bonusKnown=hasShips&&Number.isFinite(income?.bonus),bonus=bonusKnown?income.bonus:null;
    const reward=!bonusKnown?'收益待核算':bonus>0?'收益提升':bonus<0?'收益减少':'无收益加成';
    const metric=(cls,label,value,hint,tone,icon)=>h('div',{className:'paa-wb-metric '+cls,'data-tone':tone},
      h('span',{className:'paa-wb-metric-state'},h('svg',{viewBox:'0 0 16 16','aria-hidden':true},icon==='warning'?
        h('path',{d:'M8 2 15 14H1ZM8 6v4m0 2v.1'}):
        [h('circle',{key:'outline',cx:8,cy:8,r:6}),h('path',{key:'mark',d:icon==='check'?'m5 8 2 2 4-4':icon==='info'?'M8 7v4m0-6v.1':'M5 8h6'})]),label),
      h('strong',null,value),h('small',null,hint));
    const drumHint=!mission?t('选择远征后核对'):!hasDrumGate?hasShips&&drumsKnown?t('{n} 艘载桶 · 无出航门槛',{n:status.carriers}):t('本远征无运输桶门槛'):hasShips&&!drumsKnown?t('运输桶资料待同步'):
      `${hasShips?`${t('载桶 {n}',{n:status.carriers})}${carrierNeed?` / ${carrierNeed}`:''} ${t('艘')}`:carrierNeed?t('需要 {n} 艘载桶',{n:carrierNeed}):''}${drumNeed?`${hasShips||carrierNeed?' · ':''}${t('需要 {n} 个',{n:drumNeed})}`:''}`;
    return h('div',{className:'paa-wb-metrics paa-exp-metrics','data-columns':3,'aria-label':t('舰队远征状态')},
      metric('air',t(flash),hasShips&&Number.isFinite(status.sparkled)?`${status.sparkled} / ${status.count}`:'—',t(!hasShips?'选择舰娘后核对':status.unknownMorale?'部分士气待同步':'士气 ≥ 50 计入有闪'),
        allSparkled?'green':moraleKnown&&status.sparkled>0?'blue':'neutral',allSparkled?'check':moraleKnown&&status.sparkled>0?'info':'neutral'),
      metric('los',t(drums),hasShips&&drumsKnown?t('{n} 个',{n:status.drums}):'—',drumHint,
        drumReviewed?drumSatisfied?'green':'warning':'neutral',drumReviewed?drumSatisfied?'check':'warning':'neutral'),
      metric('income',t(reward),bonusKnown?`${bonus>=0?'+':''}${Number((bonus*100).toFixed(2))}%`:'—',t(hasShips?bonusKnown?'远征收益 · 含改修与特大发':'收益资料待同步':'选择舰娘后核对'),
        bonusKnown&&bonus>0?'income':bonusKnown&&bonus<0?'warning':'neutral',bonusKnown&&bonus>0?'check':bonusKnown&&bonus<0?'warning':'neutral'));
  }
  function goal({value,onChange,disabled=false}){
    return h('div',{className:'paa-exp-goal-field'},
      h('div',{className:'paa-exp-goal',role:'group','aria-label':t('远征目标')},
        h('span',{className:'paa-picker-title'},t('目标')),
        h('div',{className:'paa-exp-goal-options','data-goal':value},
        ...[['success','成功即可'],['great','优先大成功']].map(([id,label])=>h('button',{
          key:id,type:'button','data-goal':id,'aria-pressed':value===id,disabled,onClick:()=>{if(!disabled&&value!==id)return onChange(id);}},t(label))))));
  }
  return {overview,metrics,goal};
};
