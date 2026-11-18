'use strict';
const {t,registerCatalog}=require('../../shared/i18n');
const {knownTypeOf}=require('../../domain/expeditions/expedition_repair');
registerCatalog('ja',{
  'expedition.engagement.normal':'通常遠征・交戦なし',
  'expedition.engagement.unknown':'遠征の種類は未確認',
  'expedition.engagement.light':'交戦 I 型・損傷は比較的軽い',
  'expedition.engagement.heavy':'交戦 II 型・損傷は比較的大きい',
  'expedition.engagement.repair':'修理資材が必要になる場合あり',
  'expedition.engagement.short1':'交戦 I',
  'expedition.engagement.short2':'交戦 II',
});
registerCatalog('zh-TW',{
  'expedition.engagement.normal':'一般遠征・無交戰',
  'expedition.engagement.unknown':'遠征類型待確認',
  'expedition.engagement.light':'交戰 I 型・損傷較輕',
  'expedition.engagement.heavy':'交戰 II 型・損傷較重',
  'expedition.engagement.repair':'可能需要修理資源',
  'expedition.engagement.short1':'交戰 I',
  'expedition.engagement.short2':'交戰 II',
});
registerCatalog('zh-CN',{
  'expedition.engagement.normal':'普通远征 · 无交战',
  'expedition.engagement.unknown':'远征类型待确认',
  'expedition.engagement.light':'交战 I 型 · 损伤较轻',
  'expedition.engagement.heavy':'交战 II 型 · 损伤较重',
  'expedition.engagement.repair':'可能需要修理资源',
  'expedition.engagement.short1':'交战 I',
  'expedition.engagement.short2':'交战 II',
});
function engagement(missionId){
  const type=knownTypeOf(missionId);
  return {type,label:t(type===1?'expedition.engagement.light':type===2?'expedition.engagement.heavy':type===0?'expedition.engagement.normal':'expedition.engagement.unknown'),
    short:type===1||type===2?t('expedition.engagement.short'+type):null,
    repair:type===1||type===2?t('expedition.engagement.repair'):null};
}
module.exports={engagement};
