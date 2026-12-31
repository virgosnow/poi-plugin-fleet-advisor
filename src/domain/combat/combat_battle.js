'use strict';
const pt=require('./pt_boats');
const surfaceRules=require('./surface_rules');
const nightSurface=require('./night_surface');
const {pursuitCost}=require('./route_morale');
const {sortieMultiplier,aswMapBonus,applyMapBonus}=require('./sortie_bonus');
// Bounded, reproducible battle scenarios for relative pre-sortie comparison.
// Scenario frequencies are NOT observed hit, victory, or retreat probabilities.
// Unknown equipment, engagement, targeting and losses are kept in `reasons`.
// https://wikiwiki.jp/kancolle/戦闘について
const {cap}=require('./attack_power');
const {fromRatio}=require('./combat_balance');
const {enemyOpeningTorpedo,enemyAswPower,enemyPlanePower}=require('./combat_air_asw');
const fleetDefense=require('./fleet_air_defense');
const {airHit}=require('./air_hit');
const critModel=require('./critical_reference');
const {projectShip}=require('../fleet/fleet_metrics');
const {nightAircraftKind,nightAviation,carrierNightCutIn}=require('./ship_mechanisms');
const nightCombat=require('./night_cutin');
const practiceNightContact=require('./practice_night_contact');
const landBase=require('./land_base');
const balloons=require('./balloon');
const enemyDay=require('./enemy_air_combat');
const enemyNight=require('./enemy_night_combat');
const enemyPlanes=require('./enemy_land_air');
const {fleetSpecialAttacks,specialAmmoCost,salvoPower}=require('./special_attacks');
const {groundAttackPower}=require('./combat_ground');
const {sortedRanges,shuffleRanges}=require('./range_order');
const {referenceHit,enemyTorpedoBonus,enemyAswHit,friendlyAswHit,friendlySurfaceHit,resolveHit,evadeTerm,hitRate,shellingFormation,counters,recordSource,SUB_EVASION}=require('./combat_hit');
// Any radar, as in day spotting. Surface-only mitigation is unconfirmed.
const radarType=type=>type===12||type===13||type===93;
const catalog=new Map(require('../../../data/sortie/enemy_catalog.json').enemies.map(e=>[e.apiId,e]));
const enemyAccuracy=require('../../../data/sortie/enemy_accuracy.json').enemies;
const enemyEvasion=require('../../../data/sortie/enemy_evasion.json').enemies;
// Keep the class proxy local to combat. The catalogue and observed stats
// must never claim a missing value was measured.
const subLuck=Object.keys(SUB_EVASION).map(id=>enemyEvasion[id].luck).filter(Number.isFinite).sort((a,b)=>a-b);
function classMedians(field){
  const values=new Map();
  for(const [id,master] of catalog){
    const value=enemyEvasion[id]?.[field];
    if(!master.shipType||!Number.isFinite(value))continue;
    if(!values.has(master.shipType))values.set(master.shipType,[]);
    values.get(master.shipType).push(value);
  }
  for(const [type,list] of values){
    list.sort((a,b)=>a-b);
    const n=list.length;
    if(n<3)values.delete(type);
    else values.set(type,(list[Math.floor((n-1)/2)]+list[Math.floor(n/2)])/2);
  }
  return values;
}
const classEvasion=classMedians('evasion'),classLuck=classMedians('luck');
const CARRIERS=new Set([7,11,18]),BATTLESHIPS=new Set([8,9,10,12]);
const FINITE=n=>Number.isFinite(n)&&n>=0;
const upper=value=>typeof value==='number'?value:FINITE(value?.max)?value.max:null;
const clamp=(v,a,b)=>Math.min(b,Math.max(a,v));
const FORMATION={lineAhead:1,doubleLine:.8,diamond:.7,echelon:.75,lineAbreast:.6,
  combinedFirst:.8,combinedSecond:1,combinedThird:.7,combinedFourth:1.1};
const TORPEDO_FORMATION={...FORMATION,echelon:.6,combinedFirst:.7,combinedSecond:.9,combinedThird:.6,combinedFourth:1};
const ASW_FORMATION={lineAhead:.6,doubleLine:.8,diamond:1.2,echelon:1.1,lineAbreast:1.3,
  combinedFirst:1.3,combinedSecond:1.1,combinedThird:1,combinedFourth:.7};
const RANGE={'超長+':5,'超長':4,'長':3,'中':2,'短':1,'超短':0,'なし':0};
const LABEL={単縦:'lineAhead',複縦:'doubleLine',輪形:'diamond',梯形:'echelon',単横:'lineAbreast',
  第一警戒航行序列:'combinedFirst',第二警戒航行序列:'combinedSecond',
  第三警戒航行序列:'combinedThird',第四警戒航行序列:'combinedFourth'};
function random(seed=1){
  let s=(Number(seed)>>>0)||0x9e3779b9;
  return ()=>{s^=s<<13;s^=s>>>17;s^=s<<5;return (s>>>0)/4294967296;};
}
function engagementMultiplier(roll,saiun){
  if(roll<.45)return 1;
  if(roll<.75)return .8;
  if(roll<.9)return 1.2;
  return saiun?.8:.6;
}
function shipType(source){
  const text=source?.shipType||'';
  return {submarine:/潜水/.test(text),carrier:/空母/.test(text),battleship:/戦艦/.test(text),
    installation:/陸上/.test(text),asw:/駆逐|軽巡|雷装巡|海防/.test(text)};
}
function enemyActor(record,index,nodeKind,airReading,combined=false){
  const master=catalog.get(record.apiId),type=shipType(master);
  const hp=upper(record.hp),armor=upper(record.armor),fire=upper(record.fire),torpedo=upper(record.torpedo);
  const airOnly=record.airOnly===true;
  if(record.status!=='known'||!FINITE(hp)||hp===0||airOnly&&nodeKind!=='aerialRaid'||
    !airOnly&&![armor,fire,torpedo].every(FINITE))return null;
  const name=master?.name||record.name||'';
  const opening=enemyOpeningTorpedo(record,{nodeKind});
  const slotRemaining={};
  for(const attack of airReading?.attacks||[])if(Number.isInteger(attack.slot)&&Number.isInteger(attack.planesMin)&&Number.isInteger(attack.planesMax))
    slotRemaining[attack.slot]=[attack.planesMin,attack.planesMax];
  const asw=enemyAswPower(record,{phase:'shelling',slotRemaining}),nightAsw=enemyAswPower(record,{phase:'night',slotRemaining,nightStart:nodeKind==='nightBattle'||combined});
  const possibleAsw=asw.eligible===true||asw.eligible===null&&(type.asw||type.carrier||type.installation&&!airOnly||/レ級/.test(name));
  // Enemy RE is an intrinsic-ASW exception that attacks submarines at night
  // even if its aircraft are empty. Ordinary plane-only carriers/BBVs do not.
  // The exact nighttime power remains a reference where the source reports a range.
  const reNight=/^戦艦レ級(?:elite)?$/.test(name);
  const nightAswCapable=reNight||type.asw&&nightAsw.eligible!==false;
  const nativeFire=Array.isArray(master?.stats?.火力)?master.stats.火力[0]:master?.stats?.火力;
  const nightCarrier=type.carrier&&(/^(空母ヲ級|軽母ヌ級)(?:改)?flagship/.test(name)||/鬼|姫/.test(name));
  const recipe=enemyNight.reference(master);
  // Keep the simulator's reference rates separate from conditional card power.
  const stats=enemyAccuracy[record.apiId];
  let nightMode=null;
  if(recipe){
    const fixed=stats&&recipe.coefficient?nightCombat.fixedTerm({ship:{api_lv:stats.level,api_lucky:[stats.luck]},items:[],master:{}},index===0).term:null;
    const rate=recipe.id==='doubleAttack'?nightCombat.doubleRate(stats?.level):fixed==null?.4:fixed/recipe.coefficient;
    nightMode={id:recipe.id,multiplier:recipe.multiplier,hits:recipe.hits,coefficient:recipe.coefficient,rate};
  }
  return {side:'enemy',index,id:record.apiId,name:record.name||name,hp,armor,fire,torpedo,
    radar:enemyDay.loadout(record.apiId)?.types?.some(radarType)??master?.equipment?.some(e=>/レーダ|電探/.test(e.name)),
    evasion:enemyEvasion[record.apiId]?.evasion??null,luck:enemyEvasion[record.apiId]?.luck??enemyAccuracy[record.apiId]?.luck??null,
    torpedoAccuracyBonus:enemyTorpedoBonus(name,master?.variantLabel),torpedoReferenceStats:enemyAccuracy[record.apiId]||null,
    range:RANGE[master?.stats?.射程]??null,submarine:type.submarine,carrier:type.carrier,
    battleship:type.battleship,installation:record.kind==='installation'||type.installation,aswCapable:possibleAsw,
    armoredCarrier:master?.shipType==='装甲空母',
    enemyAsw:asw,nightAsw,nightAswCapable,nightCarrier,nightBase:nightCarrier&&FINITE(nativeFire)?nativeFire+torpedo:
      record.kind==='installation'?recipe?.base??null:null,
    openingTorpedo:opening.eligible===true,openingUncertain:opening.status!=='known'&&torpedo>0,
    nightMode,aircraft:upper(record.aircraft),master};
}
function friendlyActor(ship,index){
  if(ship?.status!=='known'||!FINITE(ship.hp)||ship.hp===0||!FINITE(ship.armor))return null;
  const hp=ship.hp,initialHp=FINITE(ship.initialHp)?clamp(ship.initialHp,0,hp):hp;
  return {...ship,side:'own',index,hp,initialHp,carrier:CARRIERS.has(ship.stype),
    battleship:BATTLESHIPS.has(ship.stype),installation:false,
    aswCapable:ship.asw?.status==='known'&&!!ship.asw.normal};
}
// Build night-carrier references from exactly the candidate's ships and gear.
// slotRemaining, when supplied, maps slot indexes to [min,max] or a count.
// Missing losses are ranges, not a claim that all aircraft survived.
function deriveOwnNight(store,entry,{flagship=false,slotRemaining}={}){
  const ship=store?.info?.ships?.[entry?.id],master=store?.const?.$ships?.[ship?.api_ship_id];
  if(!ship||!master||!Array.isArray(entry?.slots))return {status:'unknown',available:null,reasons:['舰娘或配装缺失']};
  if(!CARRIERS.has(Number(master.api_stype)))return {status:'known',available:false,reasons:[]};
  const target=projectShip(store,entry.id,{slots:entry.slots,ex:entry.ex});
  if(target.items.some(item=>!item.master))return {status:'unknown',available:null,reasons:['夜战装备资料缺失']};
  const normalized=String(master.api_name||'').replace(/[\s　]/g,''),names=target.items.map(item=>String(item.master.api_name||''));
  const surfaceNight=/^(GrafZeppelin(?:改)?|Saratoga|加賀改二護|(大鷹|雲鷹|神鷹)改二)$/.test(normalized)||
    /^ArkRoyal(?:改)?$/.test(normalized)&&names.some(name=>/^Swordfish/.test(name));
  const capacities=target.master.api_maxeq;
  if(!Array.isArray(capacities))return {status:'unknown',available:null,reasons:['夜间航空槽容量缺失']};
  const sizes=entry.slots.map((id,slot)=>{
    const item=target.items.find(row=>row.id===id),capacity=Number(capacities[slot]);
    if(!item||!nightAircraftKind(item))return null;
    if(!Number.isInteger(capacity)||capacity<0)return false;
    const reading=slotRemaining?.[slot];
    if(reading===undefined)return [0,capacity];
    const range=Number.isInteger(reading)?[reading,reading]:reading;
    if(!Array.isArray(range)||range.length!==2||!range.every(Number.isInteger)||range[0]<0||range[1]<range[0]||range[1]>capacity)return false;
    return range;
  });
  if(sizes.includes(false))return {status:'unknown',available:null,reasons:['夜间航空槽容量或损耗资料缺失']};
  const view=upper=>({...target,ship:{...ship,api_nowhp:ship.api_maxhp},master:{...master,
    api_maxeq:capacities.map((n,i)=>sizes[i]?sizes[i][upper?1:0]:n)}});
  const hi=view(true),lo=view(false),aviation=nightAviation(hi,store);
  if(!aviation||sizes.filter(Array.isArray).every(range=>range[1]===0)){
    if(!surfaceNight)return {status:'known',available:false,reasons:[]};
    const power=nightCombat.surfacePower(hi,store);
    if(!FINITE(power?.basePower))return {status:'unknown',available:null,reasons:['普通空母夜战攻击力资料缺失']};
    return {status:'known',available:true,power:cap(power.basePower,360),basePowerRaw:power.basePower,mode:'surface',modes:[],reasons:[]};
  }
  const upperPower=aviation.attacks?.[0]?.power;
  if(!FINITE(upperPower))return {status:'unknown',available:null,reasons:['夜间航空攻击力资料不足']};
  const lowAviation=nightAviation(lo,store),lowPower=lowAviation?.attacks?.[0]?.power;
  const minimum=FINITE(lowPower)?lowPower:0;
  const ci=carrierNightCutIn(hi,aviation,!!flagship,store);
  const modes=(ci?.ci?.rows||[]).map(row=>({power:row.power,rate:row.rate,hits:row.hits,multiplier:row.multiplier,basePower:ci.ci.basePower,fit:ci.ci.fit}));
  const unresolved=modes.some(mode=>!FINITE(mode.power)||!FINITE(mode.rate));
  const ranges=sizes.some(range=>Array.isArray(range)&&range[0]!==range[1]);
  const reasons=[...(ranges?['夜间飞机沿途损耗按范围参考']:[]),...(unresolved?['空母夜袭发动资料待确认']:[])];
  return {status:reasons.length?'partial':'known',available:minimum>0?true:upperPower>0?null:false,
    power:upperPower,powerMin:minimum,powerMax:upperPower,basePowerRaw:aviation.basePower,
    basePowerRawMin:lowAviation?.basePower??null,mode:'aviation',modes:unresolved?[]:modes,reasons};
}
// This is a candidate tactic, not a claim about the formation the player will
// choose. The caller must explicitly opt into the exact required formation.
function deriveFleetSpecial(store,entries){
  if(!Array.isArray(entries)||!entries.length||entries.length>6||entries.some(e=>!e?.id))
    return {status:'unknown',available:null,reasons:['舰队编成资料不足']};
  if(entries.some(e=>!store?.info?.ships?.[e.id]||!Array.isArray(e.slots)||
    !store?.const?.$ships?.[store.info.ships[e.id].api_ship_id]))
    return {status:'unknown',available:null,reasons:['舰娘或装备槽资料不足']};
  const targets=entries.map(e=>projectShip(store,e.id,{slots:e.slots,ex:e.ex}));
  if(targets.some(t=>t.items.some(item=>!item.master)))return {status:'unknown',available:null,reasons:['特殊炮击装备资料不足']};
  const badge=fleetSpecialAttacks(targets,entries,{store}).get(entries[0].id);
  if(!badge||badge.state==='blocked')return {status:'known',available:false,reasons:[]};
  if(badge.state!=='conditional'||badge.key!=='special-shelling')
    return {status:'unknown',available:null,reasons:['该特殊攻击的条件或类型尚未接入']};
  const formation={'复纵阵':'doubleLine','梯形阵':'echelon'}[badge.formation];
  const rate=badge.activation?.percent;
  const attacks=(badge.attacks||[]).map(row=>({index:row.position-1,power:row.day,nightPower:row.night,hits:row.hits,
    dayBase:row.dayBase,dayFit:row.dayFit,multiplier:row.multiplier}));
  if(!formation||!FINITE(rate)||rate>100||!attacks.length||attacks.some(row=>!Number.isInteger(row.index)||row.index<0||row.index>=entries.length||!Number.isInteger(row.hits)||row.hits<1||!FINITE(row.power)))
    return {status:'unknown',available:null,reasons:['特殊炮击阵形、发动率或攻击力待确认']};
  const hpLimits=badge.attackKind==='nelsonTouch'?[[0,.5]]:
    badge.attackKind==='yamatoTriple'?[[0,.5],[1,.5],[2,.5]]:
    badge.attackKind?.startsWith('yamato')?[[0,.5],[1,.5]]:
    badge.attackKind==='colorado'?[[0,.5],[1,.25],[2,.25]]:[[0,.5],[1,.25]];
  const reasons=['按特殊炮击阵形参考，实际须选阵形'];
  if(badge.activation?.reference||badge.activation?.tentative)reasons.push('特殊炮击发动率为参考');
  return {status:badge.activation?.reference||badge.activation?.tentative?'partial':'known',available:true,
    attackKind:badge.attackKind,label:badge.label,formation,rate:rate/100,phase:badge.activation.phase,attacks,hpLimits,reasons};
}
function airByShip(readings,index){
  const value=readings?.[index];return value?.attacks||[];
}
function prepareBattle(friendly,enemies,{kind='battle',ownFormation,enemyFormation,ownAir,ownAirSecond,enemyAir,ownNight,ownSpotting,hitModel,includeNight=false,escort=[],special,ground,area,nodeId,projected}={}){
  if(!Array.isArray(friendly)||!Array.isArray(enemies)||!Array.isArray(escort)||!friendly.length||!enemies.length||friendly.length>6||enemies.length>6||escort.length>6)
    return {status:'unknown',reasons:['舰队或敌编成资料不完整']};
  if(!['battle','asw','nightBattle','aerialRaid','aerialCombat'].includes(kind))
    return {status:'unknown',reasons:['战斗类型暂不支持']};
  if(escort.length&&kind!=='battle')return {status:'unknown',reasons:['此敌联合战斗类型尚未建模']};
  const combined=escort.length>0,mainCount=enemies.length;
  const allies=friendly.map(friendlyActor),foes=[...enemies,...escort].map((e,i)=>enemyActor(e,i,kind,enemyAir?.[i],combined)),reasons=new Set(),blockingReasons=new Set();
  if(area==='5-6')allies.forEach((ally,i)=>{
    if(ally)ally.sortieBonus=sortieMultiplier(area,nodeId,projected?.[i]?.master);
  });
  if(hitModel==='route')for(const foe of foes){
    if(!foe)continue;
    foe.apTarget=surfaceRules.apTarget(foe);
    if(pt.isPT(foe.id)){
      foe.pt=true;
      if(foe.evasion==null)foe.referenceEvasion=pt.estimates[foe.id].evasion;
      foe.luck??=pt.assumedLuck;
    }
    if(foe.submarine&&foe.luck==null&&subLuck.length>=3)foe.referenceLuck=subLuck[Math.floor(subLuck.length/2)];
    if(foe.evasion==null&&foe.referenceEvasion==null&&FINITE(foe.luck??foe.referenceLuck))
      foe.referenceEvasion=classEvasion.get(foe.installation?'陸上施設':foe.master?.shipType);
  }
  if(hitModel==='route'&&(kind==='nightBattle'||includeNight)){
    for(const foe of foes)if(foe?.master?.equipment?.length){
      const gear=foe.master.equipment;
      foe.nightGear={light:gear.some(e=>/探照灯/.test(e.name)),largeLight:gear.some(e=>/150cm探照灯/.test(e.name)),flare:gear.some(e=>/照明弾/.test(e.name))};
    }
  }
  const balloon=balloons.reading(area,nodeId,kind,projected);
  if(balloon.ships&&balloon.status==='active'){
    reasons.add(`阻塞气球：${Math.min(3,balloon.ships)} 艘装备舰，昼炮及航空战上限后 ×${balloon.multiplier.toFixed(2)}`);
    reasons.add('阻塞气球对敌方航空命中的影响及喷式强袭效果未确认，未计入');
  }else if(balloon.ships&&balloon.status==='unknown')reasons.add('阻塞气球在本节点是否生效待确认，未计入倍率');
  if(foes.some(foe=>foe?.master?.equipment?.some(item=>/阻塞気球/.test(item.name||''))))
    reasons.add('敌方阻塞气球倍率与航空命中影响未量化，未计入');
  const block=(code,message)=>{blockingReasons.add(code);reasons.add(message);};
  if(allies.some(s=>!s)||foes.some(s=>!s))return {status:'unknown',reasons:['舰娘或敌舰耐久、装甲、攻击资料不足']};
  if(foes.some(s=>s.pt))for(const ally of allies)ally.antiPT=pt.outfit(ally.stype,projected,ally.index);
  // Range affects the first shelling round, not air-only or opening-night
  // nodes. Keep conflicting source evidence visible on the assessment.
  if(kind==='battle'||kind==='asw')for(const foe of foes)if(foe.master?.rangeSourceNote)reasons.add(foe.master.rangeSourceNote);
  for(let i=0;i<allies.length;i++){
    if(projected?.[i]?.items)allies[i].radar=projected[i].items.some(item=>radarType(item.type));
    // Only a complete post-interception wipeout grounds a carrier. A missing
    // aircraft reading is not a zero; night capability has its own model.
    if(hitModel==='route'&&!combined&&allies[i].carrier&&(kind==='battle'||kind==='asw')){
      const attacks=ownAir?.[i]?.attacks;
      if(attacks?.length&&attacks.every(row=>row.referencePlanes===0)){
        allies[i].armedCarrier=false;
        allies[i].grounded=true;
      }
    }
    // Night ASW is based on intrinsic ASW; plane-only BBV/CAV/AV/CVL do not
    // inherit their ordinary daytime ASW targeting. Other unusual exceptions
    // remain disclosed as incomplete.
    allies[i].nightAswCapable=[1,2,3,4,21,22].includes(allies[i].stype)&&
      allies[i].asw?.status==='known'&&allies[i].asw.normal&&allies[i].asw.hull>0;
    allies[i].nightAswScratchOnly=kind!=='nightBattle'&&!combined;
    // Wiki 夜戦#nightcutin1: high-level surface doubles generally activate
    // at least 95% (provisional). Activation is separate from per-shot hits.
    if(hitModel==='route'&&!combined&&allies[i].nightModes?.[0]?.id==='doubleAttack')
      allies[i].doubleAttackRate=nightCombat.doubleRate(allies[i].level);
    const night=ownNight?.[i];if(!allies[i].carrier||!night)continue;
    if(!['known','partial'].includes(night.status)||![true,false,null].includes(night.available)||night.available!==false&&!FINITE(night.power)){
      block('carrierNightUnknown','己方空母夜战资格或攻击力待确认');continue;
    }
    if(night.status==='partial'){
      const detail=(night.reasons||[]).join('；');
      if(detail)reasons.add(detail);else block('carrierNightUnknown','己方空母夜战资料部分待确认');
    }
    allies[i].nightCarrier=night.available!==false;allies[i].nightBase=night.power;
    allies[i].nightRawBase=night.basePowerRaw;allies[i].nightRawRange=[night.basePowerRawMin,night.basePowerRaw];
    allies[i].nightPowerRange=FINITE(night.powerMin)&&FINITE(night.powerMax)&&night.powerMin!==night.powerMax?[night.powerMin,night.powerMax]:null;
    allies[i].nightCarrierMode=night.mode;
    allies[i].nightOptions=night.modes||[];
  }
  // When night-ASW targeting for a particular aircraft-capable hull is not
  // established, use a conservative reference: a surviving submarine diverts
  // that night action and deals at most scratch damage. This is deliberately
  // not a claim that the game always selects this target. A light carrier
  // without night participation has no night action to divert.
  if((kind==='nightBattle'||includeNight)&&foes.some(s=>s.submarine)){
    const candidates=allies.filter(s=>s.asw?.status==='known'&&s.asw.normal&&
      (s.stype===10&&s.asw.hull>0||s.stype===7&&s.nightCarrier));
    if(candidates.length){
      for(const s of candidates){s.nightAswCapable=true;s.nightAswScratchOnly=true;}
      reasons.add('假设轻母或航战夜间被潜艇牵制，对潜仅按擦伤下限参考，可能低估火力');
    }
  }
  const groundIndexes=foes.flatMap((foe,i)=>foe.installation?[i]:[]);
  if(groundIndexes.length&&kind!=='aerialRaid'){
    let incomplete=false;
    for(let i=0;i<allies.length;i++){
      allies[i].ground=Array.isArray(ground?.[i])?ground[i]:[];
      for(const j of groundIndexes){
        const reading=allies[i].ground[j];
        for(const assumption of reading?.assumptions||[])if(assumption.startsWith('假设'))reasons.add(assumption);
        const phases=kind==='nightBattle'?[true]:includeNight?[false,true]:[false];
        if(!reading||phases.some(night=>groundAttackPower(reading,{night}).status==='unknown'||
          night&&!reading.night?.singleOnly&&allies[i].nightModes?.length&&groundAttackPower(reading,{night:true,special:true}).status==='unknown'))incomplete=true;
      }
    }
    if(incomplete)block('groundAttackUnknown','陆上目标的装备特效或攻击资格待确认');
    if(kind!=='nightBattle'&&allies.some(s=>s.hasAircraft))reasons.add('假设航空开幕对陆上目标伤害为零，可能低估火力');
    if(kind!=='nightBattle')reasons.add('敌方陆基攻击方式按参考估算');
    if(combined)reasons.add('敌联合对地炮击补正待确认');
    if((kind==='nightBattle'||includeNight)&&allies.some(ship=>ship.nightModes?.length))
      reasons.add('对地夜战特殊攻击发动按参考估算');
  }
  if(combined){
    reasons.add(includeNight?'敌联合舰队夜战去向为参考规则':'敌联合舰队夜战未启用');
    if(allies.some(s=>s.hasAircraft))reasons.add('敌联合舰队航空修正按参考值估算');
  }
  // Neither air-only kind reaches the shelling or night ASW turns.
  if(kind!=='aerialRaid'&&kind!=='aerialCombat'&&allies.some(s=>s.submarine)){
    const readings=foes.flatMap(s=>[
      ...(kind!=='nightBattle'&&s.aswCapable?[s.enemyAsw]:[]),
      ...((kind==='nightBattle'||includeNight)&&s.nightAswCapable?[s.nightAsw]:[])]);
    if(readings.some(r=>r.status==='unknown'||!FINITE(r.powerMin)||!FINITE(r.powerMax)))
      block('enemyAswUnknown','敌方对潜攻击力资料不完整');
    if(readings.some(r=>r.status==='partial'))
      reasons.add('敌方对潜按已知攻击范围参考，夜战擦伤及飞机损耗可能影响结果');
  }
  if(allies.some(s=>s.asw?.status==='unknown')&&foes.some(s=>s.submarine))block('friendlyAswUnknown','部分舰娘对潜能力待确认');
  if(allies.some(s=>!FINITE(s.range))||foes.some(s=>!FINITE(s.range)))reasons.add('部分射程未知，按编队顺序估计');
  if(kind!=='nightBattle'&&kind!=='aerialRaid'&&kind!=='aerialCombat'&&foes.some(s=>s.openingUncertain))reasons.add('部分敌舰先制雷击条件待确认');
  if(allies.some(s=>!FINITE(s.fire)||!FINITE(s.torpedo)))reasons.add('部分舰娘火力或雷装待确认');
  if(allies.some(s=>s.hpEstimated))reasons.add('部分舰娘当前耐久未知，暂按满耐久参考');
  if(allies.some(s=>s.condition==null))reasons.add('部分舰娘士气未知，轰沉保护按普通状态参考');
  if(hitModel==='route'&&kind==='battle'&&allies.some(ship=>ship.submarine)&&foes.some(foe=>foe.aswCapable&&
    (combined||!FINITE(foe.enemyAsw?.smallSonar)||!foe.torpedoReferenceStats)))
    reasons.add('敌方特殊反潜或资料不足的对潜攻击按参考命中估算');
  if(!enemyFormation)reasons.add('敌方阵形未知，按单纵阵参考');
  if(kind!=='nightBattle'&&allies.some(s=>s.carrier&&s.armedCarrier&&!FINITE(s.carrierRaw)))reasons.add('舰娘空母炮击威力待确认');
  if(kind==='nightBattle'&&allies.some(s=>!s.carrier&&!FINITE(s.nightBase)))reasons.add('部分舰娘夜战攻击力按面板参考');
  if((kind==='nightBattle'||includeNight)&&allies.some(s=>s.carrier&&!ownNight?.[s.index]))block('carrierNightUnknown','己方空母夜战和夜间航空攻击尚未完整计入');
  if(includeNight&&!combined&&(allies.some(s=>s.submarine)||foes.some(s=>s.submarine)))reasons.add('昼转夜对潜按擦伤参考');
  if(kind!=='nightBattle'){
    if(foes.some(s=>s.carrier))reasons.add('敌方空母满载炮击及损伤按参考估算');
    for(let i=0;i<allies.length;i++)if(allies[i].hasAircraft&&(!ownAir?.[i]||ownAir[i].status!=='known'))reasons.add('己方航空攻击或沿途载机损耗待确认');
    for(const reading of [...(ownAir||[]),...(ownAirSecond||[])])for(const reason of reading?.reasons||[])
      if(reason.startsWith('假设'))reasons.add(reason);
    if(kind==='aerialCombat'&&!ownAirSecond)reasons.add('假设第二轮航空损耗按第一轮参考');
    const participating=combined?mainCount:foes.length;
    for(let i=0;i<participating;i++)if(foes[i].aircraft>0&&(!enemyAir?.[i]||enemyAir[i].status!=='known'))reasons.add('敌方航空攻击或载机损耗待确认');
  }
  // A normal fleet of at most three ships never gets a formation selection.
  const own=allies.length<4?'lineAhead':ownFormation||((kind==='asw'||foes.every(s=>s.submarine))?'lineAbreast':'lineAhead');
  const enemy=LABEL[enemyFormation]||enemyFormation||'lineAhead';
  if(!FORMATION[own]||!FORMATION[enemy])return {status:'unknown',reasons:['阵形资料未支持']};
  const specialValid=special?.available===true&&['known','partial'].includes(special.status)&&
    FINITE(special.rate)&&special.rate<=1&&Array.isArray(special.attacks)&&special.attacks.length>0&&special.attacks.length<=3&&
    special.attacks.every(row=>Number.isInteger(row.index)&&row.index>=0&&row.index<allies.length&&FINITE(row.power)&&Number.isInteger(row.hits)&&row.hits>=1&&row.hits<=3)&&
    Array.isArray(special.hpLimits)&&special.hpLimits.every(row=>Array.isArray(row)&&row.length===2&&Number.isInteger(row[0])&&row[0]>=0&&row[0]<allies.length&&FINITE(row[1])&&row[1]<=1);
  const specialEnabled=!!ownFormation&&specialValid&&own===special.formation&&!groundIndexes.length;
  if(special?.available===true&&!specialEnabled)reasons.add('特殊炮击未计入：未明确选择其发动阵形或资料不足');
  if(specialEnabled){
    for(const reason of special.reasons||[])reasons.add(reason);
    reasons.add('特殊炮击参与舰受损和发动顺序按参考估算');
    if((kind==='nightBattle'||includeNight)&&special.phase==='day-night'&&special.attacks.some(row=>!FINITE(row.nightPower)))
      reasons.add('特殊炮击夜战攻击力待确认');
  }
  return {status:reasons.size?'partial':'estimated',kind,allies,foes,combined,mainCount,includeNight:!!includeNight,
    enemyMain:foes.slice(0,mainCount),enemyEscort:foes.slice(mainCount),ownFormation:own,enemyFormation:enemy,special:specialEnabled?special:null,area,nodeId,balloon,
    enemyObservation:hitModel==='route'&&kind==='battle'&&foes.some(s=>enemyDay.enemyCapability(s.id))?enemyDay.observation(foes):null,
    ownAir,ownAirSecond,enemyAir,ownSpotting,hitModel,reasons:[...reasons],blockingReasonCodes:[...blockingReasons],assumptions:[allies.every(s=>s.hp===s.initialHp)?'按满补给及满耐久出发':'按出击前补给及当前耐久',
      ...(!ownFormation?[`己方阵形尚未选择，按${own==='lineAbreast'?'单横':'单纵'}阵参考`]:[]),
      `未计支援、基地航空队${specialEnabled?'':'、特殊炮击'}；弹着观测仅在提供对应昼战条件时判定`,
      '命中与交战条件取参考值。模拟结果不是实际胜率或撤退率。','航空损耗区间取中间架数参考，不代表实际损耗概率',
      '同射程攻击顺序按等概率随机参考，实际可能存在偏差',
      '敌舰夜战发动与未确认机制为参考假设']};
}
function pick(list,rng){return list[Math.min(list.length-1,Math.floor(rng()*list.length))];}
function isSevere(actor,hp){return hp<=actor.hp*.25;}
function medium(actor,hp){return hp<=actor.hp*.5;}
function canAct(actor,hp,phase){
  if(hp<=0)return false;
  if(actor.grounded&&(phase==='shelling'||phase==='openingAsw'||phase==='asw'))return false;
  if((phase==='night'||phase==='nightAsw')&&isSevere(actor,hp))return false;
  if(phase==='night'&&actor.side==='own'&&actor.carrier&&actor.nightCarrierMode!=='surface'&&actor.stype!==18&&medium(actor,hp))return false;
  if(phase==='torpedo'&&medium(actor,hp))return false;
  if(phase==='shelling'&&actor.carrier&&((actor.stype===18||actor.armoredCarrier)?isSevere(actor,hp):medium(actor,hp)))return false;
  return true;
}
function attackPhase(actor,other,hp,phase){
  const night=phase==='night';
  if(night?actor.nightAswCapable:actor.aswCapable)
    for(let i=0;i<other.length;i++)if(other[i].submarine&&hp[i]>0)return night?'nightAsw':'asw';
  return phase;
}
// Keep defender order and the exact RNG draw, without allocating a ship
// wrapper for every possible target on every turn.
function pickTarget(actor,other,hp,phase,rng,indices,formation,flagIndex,lights){
  const surface=phase==='shelling'||phase==='night';
  const asw=phase==='openingAsw'||phase==='asw'||phase==='nightAsw'||
    surface&&attackPhase(actor,other,hp,phase)!==phase;
  let count=0;
  for(let i=0;i<other.length;i++){
    const ship=other[i];
    if(!(hp[i]>0)||!!ship.submarine!==asw)continue;
    if(ship.installation&&!asw){
      if(actor.side!=='own'||!surface&&phase!=='air')continue;
      if(surface&&actor.ground?.[i]?.[phase==='night'?'night':'day']?.eligible===false)continue;
    }
    indices[count++]=i;
  }
  if(!count)return null;
  if(surface&&!asw&&actor.antiPT?.aim){
    let boats=0;
    for(let j=0;j<count;j++)if(other[indices[j]].pt)indices[boats++]=indices[j];
    if(boats)count=boats;
  }
  const chosen=lights?.light?nightSurface.selectTarget(indices,count,rng,lights):indices[Math.min(count-1,Math.floor(rng()*count))];
  const i=formation&&chosen===flagIndex?surfaceRules.protect(chosen,other,hp,indices,count,formation,rng):chosen;
  return {s:other[i],i,covered:i!==chosen};
}
// Roll a discrete current-HP index before flooring the combined damage.
// Not a simulation of damage control or a promise against sinking.
function applyDamage(actor,hp,damage,rng,condition=actor.condition){
  if(damage<=0||hp<=0)return hp;
  if(actor.side==='own'&&damage>=hp){
    if(actor.index>0&&condition!=null&&condition<=19)return 1;
    const protectedDamage=Math.floor((5*hp+3*Math.floor(rng()*hp))/10);
    return Math.max(1,hp-protectedDamage);
  }
  return Math.max(0,hp-damage);
}
function scenarioPower(actor,hp,phase,formation,rng,adjust=0,nightBonus=0,engagement=1,ciBonus=null){
  if(phase==='openingAsw'||phase==='asw'||phase==='nightAsw'){
    const night=phase==='nightAsw';
    const damageMultiplier=!night&&isSevere(actor,hp)?.4:medium(actor,hp)?.7:1;
    const modifier=(ASW_FORMATION[formation]||.6)*damageMultiplier*(night?1:engagement);
    if(actor.side==='enemy'){
      const reading=phase==='nightAsw'?actor.nightAsw:actor.enemyAsw;
      if(reading?.status==='unknown'||!FINITE(reading?.powerMin)||!FINITE(reading?.powerMax))return null;
      if(reading.eligible===false)return 0;
      const base=FINITE(reading.referencePower)?reading.referencePower:rng()<.5?reading.powerMin:reading.powerMax;
      if(phase==='nightAsw'&&base===0)return {power:0,hits:1}; // day-to-night: scratch damage
      return cap(base*modifier,170);
    }
    if(actor.asw?.status!=='known')return null;
    if(phase==='openingAsw'?!actor.asw.opening:!actor.asw.normal)return 0;
    if(phase==='nightAsw'&&actor.nightAswScratchOnly)return {power:0,hits:1};
    return cap(actor.asw.power*modifier,170);
  }
  if(phase==='openingTorpedo'&&!actor.openingTorpedo)return 0;
  if(phase==='torpedo'||phase==='openingTorpedo'){
    if(actor.carrier||!FINITE(actor.torpedo))return actor.carrier?0:null;
    if(phase==='torpedo'&&actor.side==='enemy'&&actor.torpedo===0)return 0;
    if(phase==='torpedo'&&actor.side==='own'&&(!FINITE(actor.intrinsicTorpedo)||actor.intrinsicTorpedo===0))return FINITE(actor.intrinsicTorpedo)?0:null;
    // A severely damaged ship may still launch an opening torpedo, but its
    // torpedo power is zero and a hit can only inflict percentage scratch.
    if(phase==='openingTorpedo'&&isSevere(actor,hp))return {power:0,hits:1};
    const base=FINITE(actor.torpedoRaw)?actor.torpedoRaw:actor.torpedo+5;
    return cap(Math.max(0,base+adjust)*(TORPEDO_FORMATION[formation]||1)*(medium(actor,hp)?.8:1)*engagement,180);
  }
  if(phase==='night'){
    if(actor.carrier&&!actor.nightCarrier)return 0;
    const base=FINITE(actor.nightBase)?actor.nightBase:FINITE(actor.fire)&&FINITE(actor.torpedo)?actor.fire+actor.torpedo:null;
    if(base===null)return null;
    const damageMultiplier=medium(actor,hp)?.7:1;
    if(actor.side==='own'&&actor.carrier){
      if(actor.nightPowerRange&&rng()<.5){
        if(actor.nightPowerRange[0]===0)return 0;
        const raw=actor.nightRawRange?.[0];
        return {power:FINITE(raw)?cap((raw+nightBonus)*damageMultiplier,360):Math.floor(actor.nightPowerRange[0]*damageMultiplier),hits:1};
      }
      for(const option of actor.nightOptions||[]){
        if(!FINITE(option.power)||!FINITE(option.rate))return null;
        if(rng()<option.rate)return {power:FINITE(option.basePower)&&FINITE(option.multiplier)?cap(((option.basePower+nightBonus)*option.multiplier+(option.fit||0))*damageMultiplier,360):Math.floor(option.power*damageMultiplier),hits:option.hits||1,...(ciBonus!==null?{nightMode:'carrier'}:{})};
      }
      return {power:FINITE(actor.nightRawBase)?cap((actor.nightRawBase+nightBonus)*damageMultiplier,360):Math.floor(base*damageMultiplier),hits:1};
    }
    let mode=actor.nightMode;
    if(actor.side==='own'&&actor.nightModes?.length){
      const selected=nightSurface.chooseMode(actor,hp,rng,ciBonus);
      const result={power:cap((base+nightBonus)*damageMultiplier*(selected?.multiplier??1)+(actor.nightFit||0),360),hits:1};
      if(selected){
        if(ciBonus!==null)result.nightMode=selected.id;
        result.hits=typeof selected.hits==='number'?selected.hits:1+Number(rng()<(ciBonus===null?.5:2/3));
      }
      return result;
    }
    const activated=mode&&rng()<mode.rate+(actor.side==='enemy'&&mode.coefficient&&ciBonus!=null?
      (ciBonus+(hp<=actor.hp*.5?18:0))/mode.coefficient:0);
    return {power:cap((base+nightBonus)*damageMultiplier*(activated?mode.multiplier:1),360),...(activated&&ciBonus!==null?{nightMode:mode.id||'enemy'}:{}),hits:activated?(typeof mode.hits==='number'?mode.hits:1+(rng()<.5?1:0)):1};
  }
  if(phase==='shelling'){
    if(actor.submarine)return 0;
    if(actor.carrier&&actor.side==='own'&&!actor.armedCarrier)return 0;
    // The enemy catalogue's equipped carrier fire value is already the
    // shelling basic power (e.g. Nu-class 65), including the +55 constant.
    const base=actor.carrier?(actor.side==='own'?actor.carrierRaw:actor.fire):FINITE(actor.fire)?actor.fire+5:null;
    if(!FINITE(base))return null;
    const damageMultiplier=isSevere(actor,hp)?.4:medium(actor,hp)?.7:1;
    // Carrier combined correction is inside the 1.5 carrier multiplier.
    // The imported enemy/base number is already floored, so a +5 friendly
    // correction can differ by one from a fully reconstructed expression.
    const adjusted=actor.carrier?Math.floor(base+adjust*1.5):base+adjust;
    const fit=actor.carrier?0:actor.dayFit||0;
    return cap(Math.max(0,adjusted)*(FORMATION[formation]||1)*damageMultiplier*engagement+fit,220);
  }
  return 0;
}
function hitDamage(power,defender,rng,ammo=1,asw=false,penetration=0,currentHp=defender.hp){
  if(!FINITE(power))return null;
  const armor=Math.max(asw?1:0,defender.armor-penetration),defense=armor*.7+Math.floor(armor*rng())*.6;
  const raw=Math.floor((power-defense)*clamp(ammo,0,1));
  if(raw>0)return raw;
  // Wiki 戦闘について: when armor blocks a hit, percentage scratch damage
  // is based on remaining HP, ignores ammo penalty and cannot sink a ship.
  if(!FINITE(currentHp)||currentHp<=0)return 0;
  return Math.min(Math.max(0,currentHp-1),Math.floor(currentHp*.06+Math.floor(currentHp*rng())*.08));
}
// The reported main/escort night-selection rule has documented exceptions;
// it is a reference, never a proven guarantee of reaching the flagship.
function combinedNightTarget(main,escort,mainHp,escortHp){
  if(!mainHp.some(hp=>hp>0))return 'escort';
  if(!escortHp.some(hp=>hp>0))return 'main';
  const score=(escortHp[0]>0?1:0)+escort.reduce((sum,ship,i)=>
    sum+(escortHp[i]>ship.hp*.5?1:escortHp[i]>ship.hp*.25?.7:0),0);
  return score>=3?'escort':'main';
}
// A route runs many independent samples of a fixed formation. Only prepare
// immutable inputs here. HP, losses, shuffles and all RNG draws stay per sample.
function scenarioPlan(prepared){
  if(!prepared||prepared.status==='unknown')return null;
  const {allies,foes,combined,mainCount}=prepared;
  function launches(ownAir,enemyAir){
    const list=[];
    if(prepared.kind!=='aerialRaid')for(let i=0;i<allies.length;i++)for(const p of airByShip(ownAir,i)){
      const bonus=critModel.plane(p.proficiencyRank,p.slot===0?1:.5);
      bonus.rateBonus=critModel.plane(p.proficiencyRank,p.slot===0?.8:.6).rateBonus;
      list.push({side:'own',i,p,bonus});
    }
    const ownCount=list.length;
    for(let i=0;i<(combined?mainCount:foes.length);i++)for(const p of airByShip(enemyAir,i))list.push({side:'enemy',i,p});
    return {list,hasEnemy:list.length>ownCount};
  }
  return {
    waves:prepared.landBase?.waves?.length&&prepared.landBase.waves.every(w=>Array.isArray(w.slots))?
      enemyPlanes.indexedWaves(prepared.landBase.waves):null,
    noEnemySubs:!foes.some(foe=>foe.submarine),
    air:launches(prepared.ownAir,prepared.enemyAir),
    air2:prepared.kind==='aerialCombat'?launches(prepared.ownAirSecond||prepared.ownAir,prepared.enemyAir):null,
    jet:prepared.ownJet?launches(prepared.ownJet,[]):null,
    own:sortedRanges(allies),main:sortedRanges(combined?prepared.enemyMain:foes),
    escort:combined?sortedRanges(prepared.enemyEscort,mainCount):null,
    secondRound:allies.some(s=>s.battleship)||foes.some(s=>s.battleship),
    // Only confirmed max-rank carrier rate bonuses are used. Lower ranks
    // contribute damage using the midpoint of the visible range.
    proficiency:allies.map((ship,i)=>{
      if(!ship.carrier)return null;
      const total={rateBonus:0,damageBonus:0};
      for(const plane of airByShip(prepared.ownAir,i))if(plane.referencePlanes>0){
        total.damageBonus+=critModel.plane(plane.proficiencyRank,plane.slot===0?1:.5).damageBonus;
        if(plane.proficiencyRank===7)total.rateBonus+=plane.slot===0?8:6;
      }
      return total;
    }),
    carrierSlots:foes.map(ship=>{
      if(!ship.carrier)return null;
      const row=enemyDay.loadout(ship.id);
      return row?.types?.flatMap((type,i)=>[7,8,57,58].includes(type)?[{i,count:row.equipment[i][1]}]:[]);
    })
  };
}
// Run a single scenario. `initialHp` allows the caller to propagate damage
// between route nodes. Enemies always start at full HP on every new node.
// ammoByShip overrides the entry damage multiplier, not the remaining ammo
// fraction. specialAmmoCost reports only this node's new cost as hull fractions.
// All six shots select from the same post-air snapshot. A second hit on a
// sunken target is wasted. Support consumes neither main-fleet draws nor ammo.
function supportShelling(prepared,hp,engagement,rng,trace,enroute){
  const {standardBossSupport,standardRouteSupport,shellingCap}=require('../expeditions/support_damage');
  const support=enroute?standardRouteSupport:standardBossSupport;
  const {foes,ownFormation,enemyFormation,combined}=prepared;
  const targets=[];
  for(let i=0;i<foes.length;i++)if(hp[i]>0&&!foes[i].submarine)targets.push(i);
  if(!targets.length||support.arrivalPercent<100&&rng()*100>=support.arrivalPercent)return;
  const formation=combined?1:FORMATION[ownFormation];
  const accuracy=combined?1:shellingFormation(ownFormation,enemyFormation);
  for(const [index,shot] of support.shots.entries()){
    const i=pick(targets,rng),foe=foes[i],before=hp[i];
    const power=cap(shot.power*formation*engagement,shellingCap);
    const type=foe.installation?'陸上施設':foe.master?.shipType;
    const avoid=evadeTerm(foe.evasion??foe.referenceEvasion??classEvasion.get(type),
      foe.luck??foe.referenceLuck??classLuck.get(type),enemyFormation);
    const hit=resolveHit(hitRate(Math.floor(shot.term*accuracy),avoid));
    const roll=rng(),critical=roll<critModel.chance('shelling',hit);
    if(roll<hit)hp[i]=Math.max(0,before-hitDamage(critical?Math.floor(1.5*power):power,foe,rng,1,false,0,before));
    if(Array.isArray(trace))trace.push({stage:enroute?'routeSupport':'bossSupport',phase:'shelling',side:'support',attacker:index,target:i,power,hit,critical,damage:before-hp[i]});
  }
}
function runScenario(prepared,rng=random(1),{plan,supportRng,routeSupportRng,initialHp,ammo=1,ammoByShip,fuel=1,fuelByShip,conditions,trace,specialUsed=false,landBaseState,smokeLevel=0,engagement=1,collectHitSources=true}={}){
  if(!prepared||prepared.status==='unknown')return {status:'unknown'};
  const hitSources=collectHitSources?counters():undefined;
  // A night-start battle has a hidden course for support only.
  const supportCourse=engagement;
  if(prepared.hitModel!=='route'||!['battle','asw'].includes(prepared.kind))engagement=1;
  if(!Number.isInteger(smokeLevel)||smokeLevel<1||smokeLevel>3)smokeLevel=0;
  const own=prepared.allies,enemy=prepared.foes;
  if(initialHp&&(!Array.isArray(initialHp)||initialHp.length!==own.length||initialHp.some((v,i)=>!FINITE(v)||v>own[i].hp)))return {status:'unknown'};
  const ohp=own.map((s,i)=>initialHp?initialHp[i]:s.initialHp),ehp=enemy.map(s=>s.hp),damageByEnemy=enemy.map(()=>0),damageByOwn=own.map(()=>0);
  // Morale and fuel belong to this journey, never to a shared preparation.
  const mvpDamage=conditions?own.map(()=>0):null;
  // Normal sortie policy does not progress from an already-severely damaged
  // fleet. Preserve its HP and leave this node unvisited for route callers.
  if(own.some((s,i)=>isSevere(s,ohp[i])))return {status:'estimated',ownHp:ohp,enemyHp:ehp,
    ...(prepared.combined?{enemyMainHp:ehp.slice(0,prepared.mainCount),enemyEscortHp:ehp.slice(prepared.mainCount)}:{}),severe:true,stopped:true,
    specialUsed:!!specialUsed,specialAmmoCost:null,damageByEnemy,damageByOwn,enemyLost:0,ownLost:own.reduce((n,s,i)=>n+(s.hp-ohp[i])/s.hp,0)/own.length};
  plan??=scenarioPlan(prepared);
  let partial=false,stage='',nightTarget=null,nightBonuses={own:0,enemy:0},enemyAircraftRatio=1;
  const enemyPlaneSlots=new Map();
  let enemyDayState=null;
  let lights=null,opposingLights=null;
  let nightStartHp;
  const startNightContact=()=>{
    nightStartHp=ehp[0];
    if(prepared.hitModel==='route'){
      lights=nightSurface.illuminate(own,ohp,rng);
      opposingLights=nightSurface.illuminate(enemy,ehp,rng);
    }
    const contact=prepared.practiceNightContact;
    if(!contact||!contact.states?.length&&!contact.useBattleState)return;
    const state=contact.useBattleState?enemyDayState:contact.states.length===1?contact.states[0]:contact.states[Math.floor(rng()*contact.states.length)];
    const surviving=(reading,hp)=>reading&&({...reading,candidates:(reading.candidates||[]).filter(row=>
      !Number.isInteger(row.shipIndex)||hp[row.shipIndex]>0)});
    nightBonuses={own:practiceNightContact.activate(surviving(contact.own,ohp),state,'own',rng),
      enemy:practiceNightContact.activate(surviving(contact.enemy,ehp),state,'enemy',rng)};
  };
  let barrageMask=0;
  // Shift the hit and evasion inputs only. advanceMorale charges the actual
  // cost once at settlement. Opening night, practice and combined use their
  // existing rules.
  const hitCondition=actor=>{
    const value=conditions?.[actor.index]??actor.condition;
    return followupNight&&!prepared.combined&&!prepared.practice&&FINITE(value)?Math.max(0,value-pursuitCost):value;
  };
  // The selected index is copied before the next attack. Reuse only
  // scratch storage, not validity or live HP from the previous shot.
  const targetIndices=[];
  const fire=(attacker,attackerHp,defenders,defenderHp,phase,formation,power,record,selectionHp=defenderHp,spotting)=>{
    if(!canAct(attacker,attackerHp,phase))return;
    // No submarine means no target or RNG draw for opening ASW.
    if(phase==='openingAsw'&&plan.noEnemySubs&&attacker.side==='own')return;
    const ourShot=attacker.side==='own',route=prepared.hitModel==='route';
    const flagIndex=ourShot&&prepared.combined&&nightTarget==='escort'?prepared.mainCount:0;
    const defendingLights=phase==='night'?(ourShot?opposingLights:lights):null;
    const target=pickTarget(attacker,defenders,selectionHp,phase,rng,targetIndices,
      route&&(ourShot?prepared.enemyFormation:prepared.ownFormation),flagIndex,defendingLights);
    if(!target)return;
    // Aircraft-to-installation damage is not yet modelled. Count this as a
    // wasted launch rather than retargeting a surface ship or fabricating
    // installation damage, making the reference explicitly conservative.
    const hitPhase=phase==='air'&&stage==='jet'?'jet':phase;
    if(phase==='air'&&attacker.side==='own'&&target.s.installation){recordSource(hitSources,hitPhase,'skipped');return;}
    let adjust=0;
    if(prepared.combined){
      if(phase==='shelling')adjust=attacker.side==='own'?5:attacker.index<prepared.mainCount?10:-5;
      else if(phase==='torpedo'||phase==='openingTorpedo')adjust=10;
    }
    let p,dayMode=null;
    if(target.s.installation&&attacker.side==='own'&&(phase==='shelling'||phase==='night')){
      const reading=attacker.ground?.[target.i],night=phase==='night';
      // Only the ground-compatible recipe may activate. A failed radar
      // cut-in cannot fall through to a surface-only torpedo attack.
      const mode=night&&!reading?.night?.singleOnly&&attacker.nightModes?.length&&reading?.night?.mode;
      const special=mode?.multiplier>1&&rng()<nightSurface.activationRate(attacker,mode,attackerHp,
        route?nightSurface.ciBonus(lights,opposingLights):null);
      const damage=isSevere(attacker,attackerHp)?.4:medium(attacker,attackerHp)?.7:1;
      const result=groundAttackPower(reading,{night,formation:night?1:FORMATION[formation]*engagement,damage,special,
        nightContact:night?nightBonuses[attacker.side]||0:0});
      if(result.status==='blocked')return;
      if(result.status!=='known'){partial=true;return;}
      // Wiki 夜戦: Lv80+ DD-specific CI single/double ratio is estimated at 1:2.
      p={power:result.power,hits:result.variableHits?1+Number(rng()<2/3):result.hits};
      if(special&&route)p.nightMode=mode.id;
    }else{
      if(phase==='shelling'&&!target.s.submarine&&spotting?.length){
        for(const mode of spotting)if(FINITE(mode.chance)&&rng()<mode.chance){
          const base=scenarioPower(attacker,attackerHp,phase,formation,rng,adjust,0,engagement);
          if(FINITE(base)){power={power:Math.floor(base*mode.multiplier),hits:mode.hits};dayMode=mode.id;}
          break;
        }
      }
      p=power??scenarioPower(attacker,attackerHp,phase,formation,rng,adjust,phase==='night'?nightBonuses[attacker.side]||0:0,engagement,
        phase!=='night'||prepared.hitModel!=='route'?null:attacker.side==='own'?nightSurface.ciBonus(lights,opposingLights):nightSurface.ciBonus(opposingLights,lights));
    }
    // Combined-fleet aviation has different power terms against main/escort.
    // The per-slot input is already capped, so the correction is approximate.
    if(attacker.side==='own'&&['openingAsw','asw','nightAsw'].includes(phase)&&FINITE(p))
      p=applyMapBonus(p,aswMapBonus(prepared.area,prepared.nodeId,attacker.stype));
    if(prepared.combined&&phase==='air'&&attacker.side==='own'&&FINITE(p))p=Math.max(0,p-(target.i<prepared.mainCount?10:20));
    if(p===null||p===undefined){partial=true;return;}
    if(p===0)return;
    if(Array.isArray(trace))trace.push({stage,phase,side:attacker.side,attacker:attacker.index,
      target:target.i,...(target.covered?{covered:flagIndex}:{}),...(dayMode?{dayMode}:{}),targetGroup:attacker.side==='own'&&prepared.combined?
        (target.i<prepared.mainCount?'main':'escort'):null});
    // Only the actual target is protected. Interception and target selection
    // have already run; no retargeting, and carrier shelling is not an air hit.
    if(phase==='air'&&attacker.side==='enemy'&&(barrageMask&(1<<target.i))){recordSource(hitSources,hitPhase,'skipped');return;}
    const spec=typeof p==='object'?p:{power:p,hits:1};
    if(!FINITE(spec.power)){partial=true;return;}
    const isAsw=phase==='asw'||phase==='openingAsw'||phase==='nightAsw';
    const torpedo=phase==='torpedo'||phase==='openingTorpedo';
    // Salvos already include the attacker's special multiplier. Apply the
    // separate large-target bonus only after interception, before criticals.
    const ap=route&&ourShot?surfaceRules.shellBonus(attacker,target.s,phase):null;
    const ordinary=phase==='shelling'&&power===undefined&&!target.s.installation;
    let reference=null;
    if(prepared.hitModel==='route'){
      if(attacker.side==='enemy'){
        const opts={phase,defenderFormation:prepared.ownFormation,attackerFormation:formation,lit:defendingLights?.bearer===target.i,
          condition:hitCondition(target.s),fuel:fuelByShip?.[target.i]??fuel,combined:prepared.combined,
          attackPower:spec.power,smokeLevel,special:!ordinary,escort:attacker.index>=prepared.mainCount,
          modifier:surfaceRules.spotting[dayMode]||1};
        const stats=attacker.torpedoReferenceStats;
        if(phase==='night'&&stats)opts.nightTerm=nightSurface.nightTerm(stats.level,stats.luck,stats.equipmentAccuracy,
          formation,49,nightBonuses.enemy,opposingLights,spec.nightMode,attacker.carrier);
        reference=isAsw?enemyAswHit(attacker,target.s,opts):referenceHit(attacker,target.s,opts);
        if(torpedo&&reference===null&&!prepared.practice){partial=true;return;}
      }else if(phase==='air'){
        reference=airHit(target.s,prepared.combined,target.i>=prepared.mainCount);
      }else if(phase==='night'){
        reference=nightSurface.hit(attacker,target.s,formation,prepared.enemyFormation,
          hitCondition(attacker),nightBonuses.own,lights,spec.nightMode,defendingLights?.bearer===target.i);
      }else if(isAsw){
        reference=friendlyAswHit(attacker,target.s,{attackerFormation:formation,defenderFormation:prepared.enemyFormation,
          condition:hitCondition(attacker),practice:prepared.practice,smokeLevel:phase==='nightAsw'?0:smokeLevel});
      }else if(phase==='shelling'||torpedo){
        const modifier=(surfaceRules.spotting[dayMode]||1)*(ap?.hit||1);
        reference=friendlySurfaceHit(attacker,target.s,{phase,attackerFormation:formation,defenderFormation:prepared.enemyFormation,
          condition:conditions?.[attacker.index],attackPower:spec.power,smokeLevel,modifier,combined:prepared.combined});
      }
    }
    const proxy=prepared.practice||phase==='night'&&attacker.carrier||(ourShot?
      target.s.referenceLuck!=null||target.s.referenceEvasion!=null||target.s.id===1576:
      phase!=='air'&&(attacker.torpedoReferenceStats==null||torpedo&&attacker.torpedoAccuracyBonus==null));
    const adjustedPower=ap?Math.floor(spec.power*ap.power/100):spec.power;
    for(let strike=0;strike<(spec.hits||1)&&defenderHp[target.i]>0;strike++){
      const hit=resolveHit(reference,hitSources,proxy,attacker,hitPhase,smokeLevel);
      const roll=rng();
      if(roll>=hit){
        // A missed night double or cut-in still scratches remaining HP.
        if(phase==='night'&&prepared.hitModel==='route'&&(spec.nightMode||spec.hits>1)){
          const before=defenderHp[target.i];
          const value=hitDamage(0,target.s,rng,1,false,0,before);
          defenderHp[target.i]=before-value;
          if(record!==undefined)damageByEnemy[record]+=value;
          if(attacker.side==='own'){
            damageByOwn[attacker.index]+=value;
            if(mvpDamage)mvpDamage[attacker.index]+=value;
          }
        }
        continue;
      }
      // Hit and critical share one roll. Torpedo critical rate is based on
      // the capped hit term and is an unconditional fraction of attacks.
      let proficiency={rateBonus:0,damageBonus:0};
      if(prepared.hitModel==='route'&&attacker.side==='own'){
        if(phase==='air'&&spec.proficiency)proficiency=spec.proficiency;
        else if(phase==='shelling'&&attacker.carrier)proficiency=plan.proficiency[attacker.index];
        else if(phase==='asw'&&!prepared.combined&&attacker.asw?.mode==='air')
          proficiency.damageBonus=prepared.ownAir?.[attacker.index]?.aswCriticalDamage||0;
      }
      const critical=prepared.hitModel==='route'&&roll<critModel.chance(phase,hit,proficiency.rateBonus,
        isAsw&&!prepared.combined?(attacker.side==='own'?attacker.asw?.mode:attacker.enemyAsw?.mode):undefined);
      const modifier=attacker.side==='own'?(ammoByShip?.[attacker.index]??ammo):1;
      const balloonPower=attacker.side==='own'&&prepared.balloon?.status==='active'&&
        (phase==='shelling'||phase==='air'&&stage==='air')?balloons.postCap(adjustedPower,prepared.balloon.multiplier):adjustedPower;
      // Surface attacks only, after the cap and before criticals and armor.
      const areaPower=attacker.sortieBonus>1&&attacker.side==='own'&&!isAsw&&
        (torpedo||phase==='shelling'||phase==='night')?applyMapBonus(balloonPower,attacker.sortieBonus):balloonPower;
      const powerAtTarget=ourShot&&target.s.pt?pt.postCap(areaPower,attacker.antiPT,phase,rng):areaPower;
      const before=defenderHp[target.i],value=hitDamage(critical?Math.floor(powerAtTarget*1.5*(1+proficiency.damageBonus)):powerAtTarget,target.s,rng,modifier,isAsw,isAsw?(attacker.asw?.penetration||0):0,before);
      defenderHp[target.i]=applyDamage(target.s,before,value,rng,target.s.side==='own'?conditions?.[target.i]:undefined);
      if(record!==undefined)damageByEnemy[record]+=before-defenderHp[target.i];
      if(attacker.side==='own'){
        damageByOwn[attacker.index]+=before-defenderHp[target.i];
        if(mvpDamage)mvpDamage[attacker.index]+=value;
      }
    }
  };
  const ownAttack=(i,phase,power)=>fire(own[i],ohp[i],enemy,ehp,phase,prepared.ownFormation,power);
  const enemyAttack=(i,phase,power)=>{
    if(enemy[i].carrier&&['shelling','asw'].includes(phase)){
      const attacks=plan.carrierSlots[i];
      // Suppress the carrier's ordinary shot as well if every known attack
      // slot was exhausted. Unknown slot sizes cannot establish a wipeout.
      if(attacks?.length&&attacks.every(slot=>(enemyPlaneSlots.get(`${i}:${slot.i}`)??slot.count)===0))return;
    }
    const spotting=phase==='shelling'&&!isSevere(enemy[i],ehp[i])&&enemyDayState?
      enemyDay.modes(enemy[i].id,i,enemyPlaneSlots,enemyDayState,prepared.enemyObservation):null;
    fire(enemy[i],ehp[i],own,ohp,phase,prepared.enemyFormation,power,i,ohp,spotting);
  };
  let firedSpecial=!!specialUsed,followupNight=false;
  const ownTurn=(i,phase,selection=()=>ehp)=>{
    const spec=prepared.special,night=phase==='night';
    const phaseAllowed=night?spec?.phase==='day-night':phase==='shelling'&&spec?.phase!=='night';
    if(i===0&&!firedSpecial&&spec&&phaseAllowed&&canAct(own[0],ohp[0],phase)&&
      spec.hpLimits.every(([idx,fraction])=>ohp[idx]>own[idx].hp*fraction)&&
      spec.attacks.every(row=>ohp[row.index]>0)&&rng()<spec.rate&&selection().some((hp,j)=>hp>0&&!enemy[j].submarine)){
      const eligible=night?spec.attacks.every(row=>FINITE(row.nightPower)):true;
      if(eligible){
        firedSpecial=true;
        for(const attack of spec.attacks)for(let hit=0;hit<attack.hits;hit++){
          const power=night?attack.nightPower:engagement!==1&&FINITE(attack.dayBase)?
            salvoPower(attack.dayBase,attack.dayFit,attack.multiplier,engagement):attack.power;
          fire(own[attack.index],ohp[attack.index],enemy,ehp,phase,prepared.ownFormation,power,undefined,selection());
        }
        return;
      }
      partial=true;
    }
    const spotting=phase==='shelling'&&!isSevere(own[i],ohp[i])?
      (prepared.ownDay?prepared.ownDay[i]?.[enemyDayState]:prepared.ownSpotting?.[i]):null;
    fire(own[i],ohp[i],enemy,ehp,phase,prepared.ownFormation,undefined,undefined,selection(),spotting);
  };
  const air=({list,hasEnemy})=>{
    if(!list.length)return;
    // Eligibility uses the pre-volley HP. Accumulate damage directly in
    // the live arrays, so later hits still see damage from earlier hits.
    const ownBefore=ohp.slice(),enemyBefore=ehp.slice();
    const priorStrikes=prepared.hitModel==='route'&&!prepared.combined&&(prepared.ownJet||prepared.landBase);
    if(priorStrikes&&hasEnemy)hasEnemy=list.some(launch=>launch.side==='enemy'&&enemyBefore[launch.i]>0);
    const defense=prepared.fleetAirDefense,defenders=[];
    if(defense&&hasEnemy)for(let i=0;i<ownBefore.length;i++)if(ownBefore[i]>0)defenders.push(i);
    const cutin=defenders.length?fleetDefense.selectCutin(defense.cutins,ownBefore,rng):null;
    // Wiki 12cm30連装噴進砲改二: one roll per ship, not per incoming slot.
    // For two waves use the per-airPhase estimate in KC3Kai/kancolle-replay
    // js/kcsim.js (AADefenceBombersAndAirstrike resets it after each wave).
    barrageMask=0;
    if(hasEnemy&&defense?.barrages?.length)for(const {position,rate} of defense.barrages){
      if(ownBefore[position]<=0)continue;
      const active=rng()<rate;
      if(active)barrageMask|=1<<position;
      if(Array.isArray(trace))trace.push({stage,phase:'rocketBarrage',side:'own',attacker:position,active});
    }
    for(const launch of list){
      if(priorStrikes&&launch.side==='enemy'&&enemyBefore[launch.i]<=0)continue;
      const p=launch.p,lo=p.powerMin,hi=p.powerMax;if(!FINITE(lo)||!FINITE(hi)){partial=true;continue;}
      // Aircraft loss intervals are bounds, not a two-point distribution.
      // Friendly and enemy aircraft both use the midpoint-count reference;
      // a carrier torpedo may still have its two distinct attack-power modes.
      const ref=p.referencePowers;
      let attack;
      if(launch.side==='enemy'&&defense&&defenders.length&&Number.isInteger(p.slot)&&
        Number.isInteger(p.planesMax)&&FINITE(p.aircraftStat)&&Number.isInteger(p.aircraftType)){
        const key=`${launch.i}:${p.slot}`;
        const before=enemyPlaneSlots.has(key)?enemyPlaneSlots.get(key):Math.floor(p.planesMax*enemyAircraftRatio);
        const defender=pick(defenders,rng),state=enemyDayState||defense.states[stage==='air2'?1:0]||defense.states[0];
        const remaining=fleetDefense.intercept(before,state,defense.weights[defender],defense.defense,cutin,rng,prepared.combined?.8:1,smokeLevel);
        enemyPlaneSlots.set(key,remaining);
        const powers=enemyPlanePower(p.aircraftType,{torpedo:p.aircraftStat,bomb:p.aircraftStat},remaining);
        if(!powers){partial=true;continue;}
        attack=pick(powers,rng);
        if(Array.isArray(trace))trace.push({stage,phase:'airDefense',side:'own',attacker:defender,enemy:launch.i,slot:p.slot,before,remaining,cutin:cutin?.id??null});
      }else{
        attack=Array.isArray(ref)&&ref.length&&ref.every(FINITE)?pick(ref,rng):rng()<.5?lo:hi;
      // Land-base attrition is an explicitly labelled scalar reference until
      // per-slot enemy fighter/recon data can be resolved without guessing.
        if(launch.side==='enemy'&&enemyAircraftRatio<1)attack=Math.floor(attack*Math.sqrt(enemyAircraftRatio));
      }
      if(launch.side==='own'){
        if(attack===0)continue;
        fire(own[launch.i],ownBefore[launch.i],enemy,ehp,'air',prepared.ownFormation,
          {power:attack,hits:1,proficiency:launch.bonus},undefined,enemyBefore);
      }
      else fire(enemy[launch.i],enemyBefore[launch.i],own,ohp,'air',prepared.enemyFormation,attack,launch.i,ownBefore);
    }
  };
  if(prepared.kind==='nightBattle'){
    if(routeSupportRng)supportShelling(prepared,ehp,supportCourse,routeSupportRng,trace,true);
    stage='night';
    startNightContact();
    const rounds=Math.max(own.length,enemy.length);
    for(let i=0;i<rounds;i++){
      if(i<own.length){const phase=attackPhase(own[i],enemy,ehp,'night');ownTurn(i,phase);}
      if(i<enemy.length){const phase=attackPhase(enemy[i],own,ohp,'night');enemyAttack(i,phase);}
    }
  }else{
    // Base jets, fleet jets, conventional base waves, then fleet air.
    const fleetJet=prepared.ownJet?()=>{stage='jet';air(plan.jet);}:null;
    const baseFirst=prepared.landBase?.jetSteel>0&&prepared.landBase.waves?.length;
    if(!baseFirst)fleetJet?.();
    if(prepared.landBase?.waves?.length){
      const enemySlots=fleetJet&&!baseFirst?prepared.landBase.enemySlots?.filter(slot=>ehp[slot.shipIndex]>0):prepared.landBase.enemySlots;
      const result=landBase.simulateWaves(plan.waves??prepared.landBase.waves,prepared.landBase.enemyAirPower,enemy,ehp,rng,
        {hitDamage,applyDamage,trace,hitSources,state:landBaseState,enemySlots,antiAir:prepared.landBase.antiAir,fleetJet:baseFirst?fleetJet:null,
          referenceCritical:prepared.hitModel==='route',combined:prepared.combined,mainCount:prepared.mainCount,
          balloonMultiplier:prepared.balloon?.status==='active'?prepared.balloon.multiplier:1});
      enemyAircraftRatio=result.remainingRatio;
      for(const slot of result.enemySlots||[])if(Number.isInteger(slot.shipIndex)&&Number.isInteger(slot.slotIndex))
        enemyPlaneSlots.set(`${slot.shipIndex}:${slot.slotIndex}`,slot.count);
    }
    // The fleet air phase follows land-base strikes. Resolve this specific
    // formation's surviving slots, not the highest-air-power node variant.
    // Own air power is the same midpoint reference used elsewhere for route
    // attrition; missing per-slot data leaves the state unknown, never zero.
    if(prepared.kind==='battle'&&prepared.enemyDay?.slots&&Number.isFinite(prepared.enemyDay.ownAir)){
      const slots=[];
      for(const slot of prepared.enemyDay.slots){
        if(!(ehp[slot.shipIndex]>0))continue;
        const count=enemyPlaneSlots.size?enemyPlaneSlots.get(`${slot.shipIndex}:${slot.slotIndex}`):undefined;
        slots.push(count==null||count===slot.count?slot:{...slot,count});
      }
      const theirAir=enemyPlanes.power(slots,false),ours=prepared.enemyDay.ownAir;
      if(theirAir>0)enemyDayState=ours>=theirAir*3?'supremacy':ours>=theirAir*1.5?'superiority':
        ours>theirAir*2/3?'parity':ours>theirAir/3?'disadvantage':'loss';
      else if(ours>0)enemyDayState='supremacy';
      // Fighters take stage-one losses too; attacking slots are handled by
      // fleetDefense.intercept in air() and must not be sampled twice.
      if(['disadvantage','loss'].includes(enemyDayState)){const z={disadvantage:7,loss:10}[enemyDayState];
        for(const slot of slots)if([6,56].includes(slot.type)&&slot.count>0&&
          enemyDay.loadout(enemy[slot.shipIndex].id)?.carrierCiConfirmed===true){
          const max=11-z,roll=()=>Math.floor(rng()*(max+1));
          enemyPlaneSlots.set(`${slot.shipIndex}:${slot.slotIndex}`,slot.count-Math.floor(slot.count*(.035*roll()+.065*roll())+1e-10));
        }
      }
      if(Array.isArray(trace))trace.push({stage:'airControl',phase:'airControl',side:'own',state:enemyDayState,ownAir:ours,enemyAir:theirAir});
    }
    stage='air';air(plan.air);if(prepared.kind==='aerialCombat'){stage='air2';air(plan.air2);}
    if(prepared.kind!=='aerialRaid'&&prepared.kind!=='aerialCombat'){
      if(prepared.kind==='battle'&&(routeSupportRng||supportRng))
        supportShelling(prepared,ehp,engagement,routeSupportRng||supportRng,trace,!!routeSupportRng);
      stage='openingAsw';
      // Target masks are consumed synchronously by fire(). Refresh the active
      // half after each hit, including successive special attacks. Simultaneous
      // torpedoes still take their own snapshots of the unmasked fleet.
      const mask=prepared.combined?new Array(enemy.length).fill(0):null;
      const escortOnly=hp=>{
        for(let i=prepared.mainCount;i<hp.length;i++)mask[i]=hp[i];
        return mask;
      };
      const mainOnly=hp=>{
        for(let i=0;i<prepared.mainCount;i++)mask[i]=hp[i];
        return mask;
      };
      // Opening ASW attacks occur in range order, not fleet slot order.
      const openingOrder=shuffleRanges(plan.own,rng);
      for(const {i} of openingOrder){
        if(prepared.combined)fire(own[i],ohp[i],enemy,ehp,'openingAsw',prepared.ownFormation,undefined,undefined,escortOnly(ehp));
        else ownAttack(i,'openingAsw');
      }
      // The actual opening torpedoes are simultaneous. A snapshot of both
      // sides' HP determines eligibility for both volleys.
      stage='openingTorpedo';
      const ownBefore=ohp.slice(),enemyBefore=ehp.slice();
      for(let i=0;i<own.length;i++)fire(own[i],ownBefore[i],enemy,ehp,'openingTorpedo',prepared.ownFormation,undefined,undefined,enemyBefore);
      for(let i=0;i<enemy.length;i++)fire(enemy[i],enemyBefore[i],own,ohp,'openingTorpedo',prepared.enemyFormation,undefined,i,ownBefore);
      const a=shuffleRanges(plan.own,rng);
      if(prepared.combined){
        const escortOrder=shuffleRanges(plan.escort,rng),mainOrder=shuffleRanges(plan.main,rng);
        const shell=(order,select,label)=>{
          stage=label;const n=Math.max(a.length,order.length);
          for(let j=0;j<n;j++){
            if(!select(ehp).some(hp=>hp>0))break;
            if(j<a.length){const i=a[j].i,eligible=select(ehp),phase=attackPhase(own[i],enemy,eligible,'shelling');
              ownTurn(i,phase,()=>select(ehp));}
            if(j<order.length){const i=order[j].i,phase=attackPhase(enemy[i],own,ohp,'shelling');enemyAttack(i,phase);}
          }
        };
        // Against an enemy combined fleet the escort shelling precedes the
        // simultaneous torpedo phase, followed by main shelling. The second
        // main round may target either surviving enemy component.
        shell(escortOrder,escortOnly,'escortShell');
        stage='torpedo';
        const beforeOwn=ohp.slice(),beforeEnemy=ehp.slice();
        for(let i=0;i<own.length;i++)fire(own[i],beforeOwn[i],enemy,ehp,'torpedo',prepared.ownFormation,undefined,undefined,beforeEnemy);
        for(let i=prepared.mainCount;i<enemy.length;i++)fire(enemy[i],beforeEnemy[i],own,ohp,'torpedo',prepared.enemyFormation,undefined,i,beforeOwn);
        mask.fill(0);
        shell(mainOrder,mainOnly,'mainShell');
        if(plan.secondRound){
          stage='secondShell';
          for(let i=0;i<Math.max(own.length,prepared.mainCount);i++){
            if(i<own.length){const phase=attackPhase(own[i],enemy,ehp,'shelling');ownTurn(i,phase);}
            if(i<prepared.mainCount){const phase=attackPhase(enemy[i],own,ohp,'shelling');enemyAttack(i,phase);}
          }
        }
        if(prepared.includeNight){
          followupNight=ehp.some(hp=>hp>0);
          nightTarget=combinedNightTarget(prepared.enemyMain,prepared.enemyEscort,
            ehp.slice(0,prepared.mainCount),ehp.slice(prepared.mainCount));
          mask.fill(0);
          const select=nightTarget==='main'?mainOnly:escortOnly;
          const start=nightTarget==='main'?0:prepared.mainCount;
          const size=nightTarget==='main'?prepared.mainCount:enemy.length-prepared.mainCount;
          stage='night';
          startNightContact();
          for(let i=0;i<Math.max(own.length,size);i++){
            if(i<own.length){const phase=attackPhase(own[i],enemy,select(ehp),'night');ownTurn(i,phase,()=>select(ehp));}
            if(i<size){const id=start+i,phase=attackPhase(enemy[id],own,ohp,'night');enemyAttack(id,phase);}
          }
        }
      }else{
      const b=shuffleRanges(plan.main,rng),n=Math.max(a.length,b.length);
      stage='shelling';
      for(let j=0;j<n;j++){
        if(j<a.length){const i=a[j].i,phase=attackPhase(own[i],enemy,ehp,'shelling');ownTurn(i,phase);}
        if(j<b.length){const i=b[j].i,phase=attackPhase(enemy[i],own,ohp,'shelling');enemyAttack(i,phase);}
      }
      if(plan.secondRound)for(let i=0;i<Math.max(own.length,enemy.length);i++){
        stage='secondShell';
        if(i<own.length){const phase=attackPhase(own[i],enemy,ehp,'shelling');ownTurn(i,phase);}
        if(i<enemy.length){const phase=attackPhase(enemy[i],own,ohp,'shelling');enemyAttack(i,phase);}
      }
      stage='torpedo';
      const beforeOwn=ohp.slice(),beforeEnemy=ehp.slice();
      for(let i=0;i<own.length;i++)fire(own[i],beforeOwn[i],enemy,ehp,'torpedo',prepared.ownFormation,undefined,undefined,beforeEnemy);
      for(let i=0;i<enemy.length;i++)fire(enemy[i],beforeEnemy[i],own,ohp,'torpedo',prepared.enemyFormation,undefined,i,beforeOwn);
      if(prepared.includeNight){
        followupNight=ehp.some(hp=>hp>0);
        stage='night';
        startNightContact();
        for(let i=0;i<Math.max(own.length,enemy.length);i++){
          if(i<own.length){const phase=attackPhase(own[i],enemy,ehp,'night');ownTurn(i,phase);}
          if(i<enemy.length){const phase=attackPhase(enemy[i],own,ohp,'night');enemyAttack(i,phase);}
        }
      }
      }
    }
  }
  const severe=own.some((s,i)=>isSevere(s,ohp[i]));
  return {status:partial?'partial':'estimated',hitSources,ownHp:ohp,enemyHp:ehp,
    ...(nightStartHp!==undefined?{nightFlagshipDamage:(nightStartHp-ehp[0])/enemy[0].hp}:{}),
    ...(prepared.combined?{enemyMainHp:ehp.slice(0,prepared.mainCount),enemyEscortHp:ehp.slice(prepared.mainCount),nightTarget}:{}),severe,specialUsed:firedSpecial,
    specialAmmoCost:firedSpecial&&!specialUsed?specialAmmoCost(prepared.special,own.length,prepared.kind,followupNight):null,
    ...(conditions?{followupNight,mvpDamage}:{}),
    damageByEnemy,damageByOwn,enemyLost:enemy.reduce((n,s,i)=>n+(s.hp-ehp[i])/s.hp,0)/enemy.length,
    ownLost:own.reduce((n,s,i)=>n+(s.hp-ohp[i])/s.hp,0)/own.length};
}
function evaluateBattle(friendly,enemies,{samples=16,seed=1,...options}={}){
  const prepared=prepareBattle(friendly,enemies,options);
  if(prepared.status==='unknown')return prepared;
  if(!Number.isInteger(samples)||samples<1||samples>32)return {status:'unknown',reasons:['战斗采样数量超过预算']};
  const rng=random(seed),outcomes=[],plan=scenarioPlan(prepared);
  for(let i=0;i<samples;i++)outcomes.push(runScenario(prepared,rng,{plan}));
  if(outcomes.some(x=>x.status==='unknown'))return {status:'unknown',reasons:['战斗计算资料不足']};
  const avg=key=>outcomes.reduce((n,x)=>n+x[key],0)/samples;
  const ownImpact=avg('enemyLost'),ownLost=avg('ownLost'),severeRisk=outcomes.filter(x=>x.severe).length/samples;
  // The severe-event component makes the reference responsive to one fragile
  // ship rather than averaging her danger away across the entire fleet.
  const enemyImpact=clamp(.45*ownLost+.55*severeRisk,0,1);
  const balance=fromRatio((ownImpact+.05)/(enemyImpact+.05));
  const hp=prepared.allies.map((_,i)=>outcomes.reduce((n,x)=>n+x.ownHp[i],0)/samples);
  const threatByEnemy=prepared.foes.map((s,i)=>({index:i,apiId:s.id,name:s.name,
    impact:outcomes.reduce((n,x)=>n+x.damageByEnemy[i],0)/samples}));
  const reasons=[...prepared.reasons];if(outcomes.some(x=>x.status==='partial'))reasons.push('部分敌我攻击能力缺少数据');
  return {status:reasons.length?'partial':'estimated',ownImpact,enemyImpact,severeRisk,balance,ownHp:hp,
    threatByEnemy,samples,reasons:[...new Set(reasons)],assumptions:prepared.assumptions};
}
module.exports={random,engagementMultiplier,prepareBattle,scenarioPlan,runScenario,evaluateBattle,scenarioPower,hitDamage,applyDamage,combinedNightTarget,deriveOwnNight,deriveFleetSpecial};
