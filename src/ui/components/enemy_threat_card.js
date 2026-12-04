'use strict';
const {t,registerCatalog}=require('../../shared/i18n');
const enemyEquipment=require('../models/enemy_equipment');
const {enemyName}=require('../maps/map_localization');
const enemyAirCombat=require('../../domain/combat/enemy_air_combat');
const enemyNight=require('../../domain/combat/enemy_night_combat');
const {openingReferences}=require('../../domain/combat/combat_air_asw');
const createMechanismIcon=require('./mechanism_badges').createIcon;
const catalog=new Map(require('../../../data/sortie/enemy_catalog.json').enemies.map(row=>[Number(row.apiId),row]));
registerCatalog('ja',{'敌舰资料待确认':'敵艦データ未確認','装备资料待确认':'装備データ未確認','机制待确认':'攻撃手段未確認','代表型号':'代表艦型','敌方装备':'敵装備','敌舰属性':'敵艦の能力','敌方攻击机制':'敵艦の攻撃手段','开幕航空':'開幕航空','开幕雷击':'開幕雷撃','雷击':'雷撃','炮击':'砲撃','航空炮击':'航空砲撃','夜战攻击':'夜戦攻撃','夜战连击':'夜戦連撃','对潜攻击':'対潜攻撃','敌空母昼战炮击火力参考（单纵阵、同航战）':'敵空母の昼戦砲撃火力の参考値（単縦陣・同航戦）'});
registerCatalog('zh-TW',{'敌舰资料待确认':'敵艦資料待確認','装备资料待确认':'裝備資料待確認','机制待确认':'攻擊機制待確認','代表型号':'代表艦型','敌方装备':'敵方裝備','敌舰属性':'敵艦屬性','敌方攻击机制':'敵方攻擊機制','开幕航空':'開幕航空','开幕雷击':'開幕雷擊','雷击':'雷擊','炮击':'砲擊','航空炮击':'航空砲擊','夜战攻击':'夜戰攻擊','夜战连击':'夜戰連擊','对潜攻击':'對潛攻擊','敌空母昼战炮击火力参考（单纵阵、同航战）':'敵空母晝戰砲擊火力參考（單縱陣、同航戰）'});
registerCatalog('ja',{'昼战弹着':'昼戦弾着','空母CI':'空母CI','已核对该型号和装备具备此能力；发动还受制空、载机及损伤等条件影响':'この艦型と装備で使用可能。発動には制空・残存機・損傷などの条件があります','按当前节点与我方舰队估算的攻击手段，实际行动受战斗状态影响':'現在のマスと自艦隊に対する攻撃手段の参考値。実際の行動は戦闘状況によります'});
registerCatalog('zh-TW',{'昼战弹着':'晝戰彈著','空母CI':'空母CI','已核对该型号和装备具备此能力；发动还受制空、载机及损伤等条件影响':'已核對該型號與裝備具備此能力；發動仍受制空、載機及損傷等條件影響','按当前节点与我方舰队估算的攻击手段，实际行动受战斗状态影响':'依目前節點與我方艦隊估算的攻擊手段，實際行動受戰鬥狀態影響'});
const nightLabels=new Set(Object.values(enemyNight.labels));
const specialMechanismStyles={'开幕航空':['opening-air','aviation'],'开幕雷击':['torpedo','torpedo'],
  ...Object.fromEntries([...nightLabels].map(label=>[label,['night','night']])),
  '昼战弹着':['spotting','day'],'空母CI':['carrier-ci','day']};
const nightNote='健在时对水面目标的参考攻击力，按夜战特殊攻击发动时计算。';
registerCatalog('ja',{'夜战主鱼 CI':'夜戦主魚CI','夜战主炮 CI':'夜戦主砲CI','夜战主副 CI':'夜戦主副CI','夜战鱼雷 CI':'夜戦魚雷CI',
  [nightNote]:'健在時に水上艦を攻撃し、夜戦特殊攻撃が発動した場合の参考攻撃力。'});
registerCatalog('zh-TW',{'夜战主鱼 CI':'夜戰主魚 CI','夜战主炮 CI':'夜戰主砲 CI','夜战主副 CI':'夜戰主副 CI','夜战鱼雷 CI':'夜戰魚雷 CI',
  [nightNote]:'健在時對水面目標的參考攻擊力，依夜戰特殊攻擊發動時計算。'});
const variantNote='同系共 {count} 种，卡片展示的是{name}。';
registerCatalog('ja',{[variantNote]:'同系統の {count} 種のうち、表示中の艦型は「{name}」です。'});
registerCatalog('zh-TW',{[variantNote]:'同系共 {count} 種，卡片顯示的是{name}。'});
const modeNames={mainMain:'主主 CI',mainAp:'主彻 CI',mainRadar:'主电 CI',mainSecondary:'主副 CI',doubleAttack:'昼战连击'};
registerCatalog('ja',{'满载时各航空槽的攻击力上限参考':'各航空スロットの満載時の参考上限','健在、单纵阵、同航战时的参考值':'健在・単縦陣・同航戦での参考値'});
registerCatalog('zh-TW',{'满载时各航空槽的攻击力上限参考':'滿載時各航空格的攻擊力上限參考','健在、单纵阵、同航战时的参考值':'健在、單縱陣、同航戰時的參考值'});

function badgeTooltip(label,key,powers,special){
  const attacks=powers.filter(row=>row.mechanism===label).map(row=>({
    label:row.name||modeNames[row.id]||row.id||label,hits:row.hits,
    ...(Number.isInteger(row.slot)?{name:row.name,slot:row.slot,planes:row.planes}:{}),
    power:row.min!=null?(row.min===row.max?row.min:`${row.min}–${row.max}`):row.power
  }));
  const note=t(nightLabels.has(label)?nightNote:special?'已核对该型号和装备具备此能力；发动还受制空、载机及损伤等条件影响':
    label==='开幕航空'?'满载时各航空槽的攻击力上限参考':'按当前节点与我方舰队估算的攻击手段，实际行动受战斗状态影响');
  const notes=special?[t('健在、单纵阵、同航战时的参考值'),note]:[note];
  if(!attacks.length){
    const pending=[t(label),t('攻击力')+'：'+t('待确认'),note].join('\n');
    return {'data-tooltip':pending,'data-tooltip-fast':true,'aria-label':pending};
  }
  const detail=[t(label),...attacks.map(row=>`${t(row.label)} · ${t('攻击力')} ${row.power==null?t('待确认'):t('{value} × {hits}击',{value:row.power,hits:row.hits})}`),...notes].join('\n');
  return {'data-tooltip':detail,'data-tooltip-fast':true,'aria-label':detail,
    'data-tooltip-content':JSON.stringify({kind:'mechanism',layout:label==='开幕航空'&&attacks.every(row=>Number.isInteger(row.slot))?'aircraft':'modes',
      mechanism:key,attacks,notes,sections:[]})};
}

function shipName(h,tag,enemy,name){
  const known=enemy?.identityVerified===false?null:catalog.get(Number(enemy?.apiId));
  const count=enemy?.variantCount;
  const variant=count>1&&known?enemyName({apiId:enemy.apiId,name:known.kcwikiNameZh||known.name}):null;
  const tooltip=variant?name+'\n'+t(variantNote,{count,name:variant}):name;
  return h(tag,{className:'paa-threat-name','data-tooltip':tooltip,'data-tooltip-overflow':variant?undefined:true,tabIndex:0},name);
}

function compact(h,{enemy,displayName,portrait}){
  return h('article',null,h('div',{className:'paa-threat-enemy'},portrait,
    h('span',{className:'paa-threat-identity'},shipName(h,'span',enemy,displayName),
      h('small',{className:'paa-threat-meta'},h('span',{className:'paa-threat-node'},t('{nodes} 点',{nodes:(enemy.nodes||[]).join(' / ')}))))));
}

// Catalog values describe a documented enemy variant, never the live enemy
// or an invented loadout. A family aggregate is labelled as a representative.
function render(h,{enemy,store,portrait,EquipmentIcon,displayName,nodeKinds=[]}){
  const known=enemy?.identityVerified===false?null:catalog.get(Number(enemy?.apiId));
  const name=known&&enemy.familyKey?enemyName({apiId:enemy.apiId,name:known.kcwikiNameZh||known.name}):
    displayName||enemy?.name||t('敌舰资料待确认');
  const stats=[['耐久','耐久'],['火力','火力'],['雷装','雷装'],['装甲','装甲'],['对空','対空']];
  const value=raw=>{const final=Array.isArray(raw)?raw.at(-1):raw;
    return typeof final==='number'&&Number.isFinite(final)&&final>=0?String(final):'—';};
  // Wiki's carrier firepower second value is the daytime shelling reference,
  // not merely the equipped hull stat; expose that distinction on hover.
  const carrierFire=/空母/.test(known?.shipType||'')&&Array.isArray(known?.stats?.['火力'])&&known.stats['火力'].length>1;
  const equipments=Array.isArray(known?.equipment)?known.equipment.filter(item=>!item.notEquippable):[];
  const mechanisms=known&&Array.isArray(enemy?.mechanisms)?enemy.mechanisms.filter(label=>!nightLabels.has(label)):[];
  // A verified equipment capability is a possibility, not a claim that the
  // current node has enemy air superiority or that the planes will survive.
  const modes=known&&nodeKinds.includes('battle')?enemyAirCombat.referenceModes(enemy.apiId):[];
  const night=!nodeKinds.length||nodeKinds.some(kind=>['battle','nightBattle','aerialCombat','asw'].includes(kind))?enemyNight.reference(known):null;
  const opening=openingReferences(known,nodeKinds);
  const special=modes.map(mode=>mode.mechanism);
  // A saved report can predate the current night rules. Read the exact model
  // again and fill only missing opening slots from the documented loadout.
  const assessed=(enemy?.attackPowers||[]).filter(row=>!nightLabels.has(row.mechanism));
  const powers=[...modes,...(night?[night]:[]),...assessed,...opening.filter(row=>
    !assessed.some(other=>other.mechanism===row.mechanism&&other.slot===row.slot))];
  const icon=createMechanismIcon({createElement:h});
  const tags=[...new Set([...special,...mechanisms,...opening.map(row=>row.mechanism),night?.mechanism])].filter(label=>Object.hasOwn(specialMechanismStyles,label));
  return h('article',{className:'paa-enemy-detail-card','aria-label':name},
    h('div',{className:'paa-enemy-detail-head'},portrait,
      h('div',{className:'paa-enemy-detail-identity'},shipName(h,'strong',enemy,name),
        h('div',{className:'paa-enemy-detail-nodes'},...[...new Set(enemy?.nodes||[])].map(node=>
          h('span',{key:node,className:'paa-enemy-node-chip'},t('{nodes} 点',{nodes:node})))))),
    h('div',{className:'paa-enemy-detail-stat-box'},known?h('dl',{className:'paa-enemy-detail-stats','aria-label':t('敌舰属性')},...stats.map(([label,key])=>
      h('div',{key},h('dt',null,t(label)),h('dd',key==='火力'&&carrierFire?{'data-tooltip':t('敌空母昼战炮击火力参考（单纵阵、同航战）'),tabIndex:0}:null,value(known.stats?.[key]))))):
      h('p',{className:'paa-enemy-detail-pending'},t('敌舰资料待确认'))),
    h('div',{className:'paa-enemy-detail-footer'},h('div',{className:'paa-enemy-detail-mechanisms','aria-label':t('敌方攻击机制')},
      ...tags.map(label=>{const [key,category]=specialMechanismStyles[label];
        const effect=label===enemyNight.labels.mainTorpedo||label===enemyNight.labels.torpedoDouble?'torpedo':undefined;
        return h('span',{className:'paa-wb-mechanism',key:label,'data-category':category,...badgeTooltip(label,key,powers,special.includes(label)),tabIndex:0},
          icon({key,effect}),t(label));}),
      !known?h('span',{className:'paa-enemy-detail-pending'},t('机制待确认')):null),
    h('div',{className:'paa-enemy-detail-equipment','aria-label':t('敌方装备')},
      ...(equipments.length?equipments.map((item,index)=>h('div',{className:'paa-enemy-detail-gear',key:index},
        h(EquipmentIcon,{item:enemyEquipment.item(item,t('待确认'))}))):
        [h('span',{className:'paa-enemy-detail-pending',key:'unknown'},t('装备资料待确认'))]))));
}
module.exports={render,compact};
