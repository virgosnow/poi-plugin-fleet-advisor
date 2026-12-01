'use strict';
const {t,registerCatalog}=require('../../shared/i18n');
const {equipmentIconUrl}=require('../models/presentation_model');
const catalog=new Map(require('../../../data/sortie/enemy_catalog.json').enemies.map(row=>[Number(row.apiId),row]));
registerCatalog('ja',{'敌舰资料待确认':'敵艦データ未確認','装备资料待确认':'装備データ未確認','机制待确认':'攻撃手段未確認','代表型号':'代表艦型','敌方装备':'敵装備','敌舰属性':'敵艦の能力','敌方攻击机制':'敵艦の攻撃手段','开幕航空':'開幕航空','开幕雷击':'開幕雷撃','雷击':'雷撃','炮击':'砲撃','航空炮击':'航空砲撃','夜战攻击':'夜戦攻撃','夜战连击':'夜戦連撃','对潜攻击':'対潜攻撃'});
registerCatalog('zh-TW',{'敌舰资料待确认':'敵艦資料待確認','装备资料待确认':'裝備資料待確認','机制待确认':'攻擊機制待確認','代表型号':'代表艦型','敌方装备':'敵方裝備','敌舰属性':'敵艦屬性','敌方攻击机制':'敵方攻擊機制','开幕航空':'開幕航空','开幕雷击':'開幕雷擊','雷击':'雷擊','炮击':'砲擊','航空炮击':'航空砲擊','夜战攻击':'夜戰攻擊','夜战连击':'夜戰連擊','对潜攻击':'對潛攻擊'});

// Catalog values describe a documented enemy variant, never the live enemy
// or an invented loadout. A family aggregate is labelled as a representative.
function render(h,{enemy,store,portrait,EquipmentIcon,displayName}){
  const known=enemy?.identityVerified===false?null:catalog.get(Number(enemy?.apiId));
  const representative=Number(enemy?.variantCount)>1;
  const name=displayName||enemy?.name||t('敌舰资料待确认');
  const stats=[['耐久','耐久'],['火力','火力'],['雷装','雷装'],['装甲','装甲'],['对空','対空']];
  const value=raw=>{
    const values=Array.isArray(raw)?raw:[raw];
    return values.length&&values.every(n=>typeof n==='number'&&Number.isFinite(n)&&n>=0)?values.join(' / '):'—';
  };
  const equipments=Array.isArray(known?.equipment)?known.equipment.filter(item=>!item.notEquippable):[];
  const masters=Object.values(store?.const?.$equips||{}),byName=new Map(masters.filter(row=>row?.api_name).map(row=>[row.api_name,row]));
  const mechanisms=known&&Array.isArray(enemy?.mechanisms)?[...new Set(enemy.mechanisms.filter(item=>typeof item==='string'&&item))]:[];
  return h('article',{className:'paa-enemy-detail-card','aria-label':name},
    h('div',{className:'paa-enemy-detail-head'},portrait,
      h('div',{className:'paa-enemy-detail-identity'},h('strong',null,name),
        h('small',null,t('{nodes} 点',{nodes:(enemy?.nodes||[]).join(' / ')}),representative?` · ${t('代表型号')}`:''))),
    known?h('dl',{className:'paa-enemy-detail-stats','aria-label':t('敌舰属性')},...stats.map(([label,key])=>
      h('div',{key},h('dt',null,t(label)),h('dd',null,value(known.stats?.[key]))))):
      h('p',{className:'paa-enemy-detail-pending'},t('敌舰资料待确认')),
    h('div',{className:'paa-enemy-detail-equipment','aria-label':t('敌方装备')},
      ...(equipments.length?equipments.map((item,index)=>{
        const itemName=item.name||t('待确认'),master=byName.get(item.name),icon=equipmentIconUrl(master?.api_type?.[3]);
        return h('div',{className:'paa-enemy-detail-gear',key:index},
          h(EquipmentIcon,{item:{name:itemName,icon}}),h('span',null,itemName));
      }):[h('span',{className:'paa-enemy-detail-pending',key:'unknown'},t('装备资料待确认'))])),
    h('div',{className:'paa-enemy-detail-mechanisms','aria-label':t('敌方攻击机制')},
      ...(mechanisms.length?mechanisms.map(label=>h('span',{className:'paa-wb-mechanism',key:label},t(label))):
        [h('span',{className:'paa-enemy-detail-pending',key:'unknown'},t('机制待确认'))])));
}
module.exports={render};
