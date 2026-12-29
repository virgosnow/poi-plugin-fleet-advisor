'use strict';
require('../i18n/readability');
const {t,registerCatalog}=require('../../shared/i18n');
const localeCatalog=require('../i18n/expedition_practice');
registerCatalog('ja',localeCatalog.ja);registerCatalog('zh-TW',localeCatalog.zhTW);registerCatalog('zh-CN',localeCatalog.zhCN);
const E=require('./expedition_model');
const {supportLabels}=require('../../domain/expeditions/support');
const supportTypes={
  shelling:{short:'炮击',effect:'各舰分别炮击敌方水面舰，适合在主力交战前削减敌舰数量。'},
  aviation:{short:'航空',effect:'按攻击机搭载格对水面舰发动空袭，威力取决于机种和搭载数。'},
  asw:{short:'对潜',effect:'敌方含潜艇时，对潜机在先制雷击前攻击潜艇。'},
  torpedo:{short:'雷击',effect:'对水面舰发动长距离雷击，通常只能造成少量伤害。'}
};
const supportOptions=Object.entries(supportTypes).map(([id,type])=>[id,type.short]);
const ordinaryGoals=[['success','成功即可'],['great','优先大成功']];
const supportGoal=value=>Object.hasOwn(supportTypes,value)?value:'shelling';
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
  const itemResult=(item,unit,minutes,great)=>{
    const available=great||!item.greatOnly,guaranteed=great&&item.greatOnly;
    const range=E.itemRange(item,unit,minutes),amount=n=>String(Math.round(n*100)/100);
    const value=!available?'—':!range?t('待确认'):range.min===range.max?amount(range.max):
      `${amount(range.min)} ~ ${amount(range.max)}`;
    return h('span',{role:'cell',className:'paa-exp-item-condition','data-guaranteed':guaranteed,'data-great':great,'data-available':available&&!!range},
      h('strong',null,value,...(available&&range?[unitBadge(unit)]:[])));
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
  const compositionGroup=(group,index,showGap=false)=>h('span',{className:'paa-exp-condition-group',key:index},
    index?h('span',{className:'paa-exp-condition-or'},t('或')):null,
    ...group.parts.flatMap(({estype,need,actual,sat},i)=>[
      ...(i?[h('span',{className:'paa-exp-condition-or',key:`and:${i}`},t('readability.and'))]:[]),
      h('span',{className:'paa-exp-condition-part',key:estype},showGap
        ?[t(E.TYPES[estype]||estype)+' ',h('span',{key:'count',className:'paa-exp-condition-count'},`${actual??'—'} / ${need}`)]
        :`${t(E.TYPES[estype]||estype)} ${actual??'—'} / ${need}`,
        showGap&&sat===false?h('span',{className:'paa-exp-condition-gap'},t(need===0?'（多 {n} 艘）':'（差 {n} 艘）',{n:Math.abs(need-actual)})):null)
    ]));
  const conditionValue=(c,checks,mission)=>{
    if(c.type!=='fleetCompo')return t(c.value);
    const check=checks?.find(row=>row.type==='fleetCompo');
    const groups=check?.detail||mission?.fleetCompos?.map(rule=>({parts:Object.entries(rule).map(([estype,need])=>({estype,need,actual:'—'}))}));
    if(!groups)return t(c.value);
    return h('span',{className:'paa-exp-condition-groups'},...groups.map((group,index)=>compositionGroup(group,index)));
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
    const scenario=t(repair.type===1?'交战Ⅰ型按最多三艘降至中破估算，取维修资源最高的组合。可能无伤。':'交战Ⅱ型按各舰剩余 1 点耐久估算维修上限。可能无伤。')+
      (repair.reportedThreshold?'\n'+t('交战 II 型各项属性达到要求的 220%，已有无伤报告；实际损伤仍以游戏为准'):'');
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
      c.type==='flagshipType'&&c.detail?h('small',{className:'paa-exp-condition-detail'},conditionDetail(c,checks)):null,
      c.type==='resupply'&&c.sat===false&&typeof c.detail==='string'&&c.detail?h('small',{className:'paa-exp-condition-detail'},t('需补给舰娘：{names}',{names:c.detail})):null,
      ...(c.goal&&Array.isArray(c.detail)?c.detail:[]).filter(group=>group.parts.length).map((group,index)=>
        h('small',{className:'paa-exp-condition-detail',key:index},compositionGroup(group,index,true))),
      c.excluded?.length?h('small',{className:'paa-exp-condition-detail'},t('编成须避开{types}。',{types:c.excluded.map(key=>t(key)).join('、')})):null,
      c.description?h('small',{className:'paa-exp-condition-detail'},t(c.description)):null))));
  const readyIcon=ready=>h('svg',{className:'paa-exp-ready-icon',viewBox:'0 0 16 16',width:14,height:14,fill:'none',stroke:'currentColor',strokeWidth:1.7,strokeLinecap:'round',strokeLinejoin:'round','aria-hidden':true,focusable:false},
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
  function supportCard(target,goal,actual,hasShips,forecast){
    const selected=supportGoal(goal),type=supportTypes[selected],air=selected==='aviation'||selected==='asw';
    const capabilities=actual?.type==='aviation'?[actual.strikeSlots>0?'aviation':null,actual.aswReady?'asw':null].filter(Boolean):[actual?.type].filter(Boolean);
    const mismatch=hasShips&&capabilities.length&&!capabilities.includes(selected);
    const arrival=Number.isFinite(actual?.arrivalPercent)?actual.arrivalPercent+'%':'—';
    const hitLabel=t(selected==='asw'?'实测命中率':'参考命中率');
    const reference=t(selected==='asw'?'命中率取自对潜水ヨ级旗舰的实测样本。':'命中率按双方单纵阵、目标为驱逐イ级后期型估算。');
    const powerNote=t(air?'每个有搭载的攻击机位各攻击一次。范围取各机位的单次火力，按击坠前计算。':'火力按当前配装、单纵阵同航战计算，未扣敌甲。');
    const note=forecast?.torpedo?'雷击支援通常只能擦伤，攻击力与命中率尚无可靠估算。':
      forecast?.unavailable?'待核对':'满足所选支援条件后显示火力与命中率。';
    return h('section',{className:'paa-exp-income paa-exp-support','aria-label':t('支援效果')},
      h('div',{className:'paa-exp-section-head'},
        h('h4',{tabIndex:0,'data-tooltip':t(supportLabels[selected])+' · '+t(type.effect)},t('支援效果'),actual?.draftOnly?' · '+t('草稿估算'):null),
        h('span',{className:'paa-exp-support-arrival',tabIndex:0,'data-tooltip':t(target==='route'?'道中各战分别判定，建议全队有闪。':'在 Boss 战判定，优先让旗舰有闪。')},
          t('基础到达率'),' ',h('b',null,arrival))),
      mismatch?h('p',{className:'paa-muted'},t('当前编成'),' · ',capabilities.map(key=>t(supportLabels[key])).join(' / ')):null,
      forecast?.rows.length?h('div',{className:'paa-exp-income-table paa-exp-support-list',role:'table','aria-label':t('支援火力与命中率')},
        h('div',{className:'paa-exp-income-row paa-exp-income-heading',role:'row'},
          h('span',{role:'columnheader'},t('舰娘')),h('span',{role:'columnheader'},t(air?'单次火力 × 次数':'支援火力')),h('span',{role:'columnheader'},hitLabel)),
        ...forecast.rows.map(({name,powers,attacks,hitPercent},i)=>{
          const value=!powers.length?'—':powers[0]===powers.at(-1)?String(powers[0]):powers[0]+'–'+powers.at(-1);
          const count=attacks?.length&&powers.length?h('span',{className:'paa-exp-attack-count'},' × '+attacks.length):null;
          const slots=(attacks||[]).map(a=>t('第 {slot} 格 · {name} ×{n}',{slot:a.slot,name:a.name||'—',n:a.count})+'　'+(a.powers.length?a.powers.join(' / '):t('待核对')));
          const range=forecast.ranges?.[i],display=range?.median??hitPercent;
          const hit=Number.isFinite(display)?h('span',{className:'paa-exp-hit-value'},display+'%',
            h('span',{className:'paa-exp-hit-meter','aria-hidden':true},
              h('span',{style:{width:display+'%'}}))):'—';
          const detail=[name,powerNote,...slots,range?
            t('南方海域已知目标 {n} 种，单纵阵命中范围 {min}%–{max}%，显示中位数。',{n:range.count,min:range.min,max:range.max}):
            Number.isFinite(hitPercent)?reference:null,forecast.partialBonuses?t('部分装备加成资料不足，按已知面板和装备属性估算。'):null].filter(Boolean).join('\n');
          return h('div',{key:i,className:'paa-exp-income-row paa-exp-support-ship',role:'row',tabIndex:0,'data-tooltip':detail},
            h('span',{role:'rowheader'},name),h('strong',{role:'cell'},attacks?.length===0?t('0 次'):value,count),h('strong',{className:'paa-exp-support-hit',role:'cell'},hit));
        })):h('p',{className:'paa-muted'},t(note)));
  }
  function overview({mission,master,missionMasters={},missionProgress={},fleets=[],useItems={},expedition,rate,income,hasShips,goal,forecast,incomeUnit='trip',onIncomeUnitChange,onMissionChange,disabled=false}){
    const conditions=E.requirements(expedition,mission,goal),missing=conditions.filter(c=>c.sat===false),supplyOnly=E.supplyOnly(expedition);
    const visibleMissing=missing.filter(c=>c.type!=='resupply');
    const displayReady=supplyOnly?true:expedition?.eligible;
    const ready=!expedition?t('待核对'):expedition.eligible?t('全部满足'):supplyOnly?t('补给后 · 全部满足'):
      visibleMissing.length?t('{n} 项待调整',{n:visibleMissing.length}):t('待核对');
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
          h('summary',null,t('出航条件'),expedition?.draftOnly?' · '+t('草稿估算'):null,h('span',{className:'paa-exp-ready','data-ready':displayReady},readyIcon(displayReady),h('span',null,ready)),disclosureCue(h)),
          h('div',{className:'paa-exp-requirements-content'},conditionList(conditions,expedition?.checks,mission))),
        visibleMissing.length?h('div',{className:'paa-exp-shortfalls','aria-label':t('未满足的出航条件')},h('div',{className:'paa-exp-condition-caption'},t('参考编成 · 尚未满足出航条件')),conditionList(visibleMissing,expedition?.checks,mission)):null),
      mission?.support?supportCard(mission.support.target,goal,expedition?.support,hasShips,forecast):h('section',{className:'paa-exp-income','data-rate':rateState,'aria-label':(incomeUnit==='hour'?t('每小时'):t('expedition.incomePerTrip'))+incomeLabel},
        h('div',{className:'paa-exp-section-head'},h('div',{className:'paa-exp-income-title'},h('h4',null,incomeLabel),basePreview||!income?h('span',null,t(basePreview?'未扣补给 · 未计加成':'待核算补给')):
          income.repair?h('span',{tabIndex:0,'data-tooltip':repairTooltip(income.repair)},t(income.repair.status==='reference'?'含修理参考':'修理待确认')):null),
          h('div',{className:'paa-exp-income-unit',role:'group','aria-label':t('收益时间单位')},...['trip','hour'].map(unit=>h('button',{key:unit,type:'button','aria-pressed':incomeUnit===unit,onClick:()=>onIncomeUnitChange?.(unit)},unit==='hour'?t('每小时'):t('expedition.incomePerTrip'))))),
        h('div',{className:'paa-exp-income-table','data-columns':showGreat&&showSuccess?3:2,'data-has-items':items.length>0,'data-great-available':Number.isFinite(rate)?rate>0:'unknown','data-unit':incomeUnit,'data-preview':basePreview,role:'table','aria-label':t(basePreview?'远征基础奖励':income?.repair?.status==='reference'?'扣补给和参考修理后的远征收益':'扣补给后的远征收益')},
          h('div',{className:'paa-exp-income-row paa-exp-income-heading',role:'row'},h('span',{role:'columnheader'},t('奖励')),showSuccess?h('span',{role:'columnheader'},outcomeLabel('成功',successPercent)):null,showGreat?h('span',{role:'columnheader',className:'paa-exp-great-heading'},outcomeLabel('大成功',greatPercent)):null),
          ...rewardRows.map(r=>{const cell=outcome=>{const great=outcome==='great',value=basePreview?(great?r.great:r.success):(great?r.greatNet:r.net);
            const tooltip=(basePreview&&baseRows||income?.rows)?incomeTooltip(r,mission?.missionId,outcome,incomeUnit,master?.api_time,basePreview,income?.repair?.status==='reference'):null;
            return h('strong',{role:'cell',className:great?'paa-exp-resource-great':undefined,'data-negative':value<0,'data-zero':value===0,'data-missing':!Number.isFinite(value)},
              h('span',{className:'paa-exp-income-value',tabIndex:tooltip?0:undefined,'data-tooltip':tooltip||undefined,'data-tooltip-size':tooltip?'large':undefined},...incomeValue(value,incomeUnit,master?.api_time)));};
            return h('div',{className:'paa-exp-income-row',role:'row',key:r.name},h('span',{role:'rowheader'},resource(r.name)),showSuccess?cell('success'):null,showGreat?cell('great'):null);}),
          ...items.map((item,index)=>h('div',{className:'paa-exp-income-row paa-exp-item-row',role:'row',key:`item-${index}`,'data-great-only':item.greatOnly},
            h('span',{role:'rowheader'},resource(item.name,item.id)),
            showSuccess?itemResult(item,incomeUnit,minutes,false):null,showGreat?itemResult(item,incomeUnit,minutes,true):null))),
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
    const bonusKnown=!mission?.support&&hasShips&&Number.isFinite(income?.bonus),bonus=bonusKnown?income.bonus:null;
    const reward=mission?.support?'无收益加成':!bonusKnown?'收益待核算':bonus>0?'收益提升':bonus<0?'收益减少':'无收益加成';
    const rewardHint=mission?.support?'支援远征无资源奖励':!hasShips?'选择舰娘后核对':bonusKnown?'远征收益 · 含改修与特大发':'收益资料待同步';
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
      metric('income',t(reward),bonusKnown?`${bonus>=0?'+':''}${Number((bonus*100).toFixed(2))}%`:'—',t(rewardHint),
        bonusKnown&&bonus>0?'income':bonusKnown&&bonus<0?'warning':'neutral',bonusKnown&&bonus>0?'check':bonusKnown&&bonus<0?'warning':'neutral'));
  }
  function goal({value,onChange,support=false,disabled=false}){
    const options=support?supportOptions:ordinaryGoals,selected=support?supportGoal(value):value;
    const activeIndex=options.findIndex(([id])=>id===selected);
    return h('div',{className:'paa-exp-goal-field'},
      h('div',{className:'paa-exp-goal',role:'group','aria-label':t(support?'支援类型':'远征目标')},
        h('span',{className:'paa-picker-title'},t('目标')),
        h('div',{className:'paa-exp-goal-options','data-goal':selected,
          style:{'--paa-goal-count':options.length,'--paa-goal-index':activeIndex,'--paa-goal-visible':Number(activeIndex>=0)}},
          ...options.map(([id,label])=>h('button',{
            key:id,type:'button','data-goal':id,'aria-label':support?t(supportLabels[id]):undefined,
            'aria-pressed':selected===id,disabled,onClick:()=>{if(!disabled&&selected!==id)return onChange(id);}},t(label))))));
  }
  return {overview,metrics,goal,readyIcon};
};
