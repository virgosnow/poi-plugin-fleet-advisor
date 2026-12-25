'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {selectBadges,withSpeedBadges}=require('../../src/ui/components/mechanism_badge_policy');
const E=require('../../src/application/models/expedition_model');
const fixture=require('../helpers/workbench_fixture');
const W=require('../../src/ui/workbench/workbench_model');

test('each page selects relevant mechanics and keeps speed when no other badge applies',()=>{
  const badges=['speed','asw','ground','smoke','balloon','special-shelling','special-night','special-submarine','jet-assault','night','expedition-drums','expedition-income'].map(key=>({key}));
  const keys=kind=>selectBadges(kind,badges).map(b=>b.key);
  assert.deepEqual(keys('current'),badges.map(b=>b.key));
  assert.deepEqual(keys('normal'),['speed','asw','ground','smoke','balloon','special-shelling','special-night','special-submarine','jet-assault','night']);
  assert.deepEqual(keys('expedition'),['speed','balloon','expedition-drums','expedition-income']);
  assert.deepEqual(keys('practice'),['speed','asw','balloon','jet-assault','night']);
  for(const kind of ['current','normal','expedition','practice']){
    assert.deepEqual(selectBadges(kind,[]).map(b=>b.key),['speed']);
    for(const value of [0,19,20,39,50,100])assert(selectBadges(kind,[E.moraleBadge(value)]).some(b=>b.key==='expedition-morale'),`${kind}: ${value}`);
    for(const value of [40,49,null,undefined])assert(!selectBadges(kind,[E.moraleBadge(value)]).some(b=>b.key==='expedition-morale'),`${kind}: ${value}`);
  }
});

test('expedition draft exposes one equipment badge, including its expansion slot',()=>{
  const store=fixture(),slots=[W.entry(store,1)];
  store.info.equips[401]={api_id:401,api_slotitem_id:513};
  slots[0].ex=401;
  const badges=()=>withSpeedBadges(store,slots,E.shipBadges(E.fleetStatus(store,slots))).get(1);
  assert(badges().some(b=>b.key==='balloon'));
  slots[0].ex=-1;assert(!badges().some(b=>b.key==='balloon'));
});

test('expedition speed badges use the draft speed and retain the original expedition badges',()=>{
  const store=fixture(),slots=[W.entry(store,1)],original=E.shipBadges(E.fleetStatus(store,slots));
  let badge=withSpeedBadges(store,slots,original).get(1)[0];
  assert.equal(badge.key,'speed');assert.equal(badge.label,'高速');assert.equal(badge.tier,2);assert.match(badge.detail,/速度群/);
  store.const.$ships[1].api_soku=5;store.info.ships[1].api_soku=5;badge=withSpeedBadges(store,slots,original).get(1)[0];
  assert.equal(badge.label,'低速');assert.equal(badge.tier,1);
  assert.equal(original.get(1)[0].key,'expedition-morale');
});

test('sortie can show ground capability as a reference even when the selected route has no land enemy',()=>{
  const store=fixture();
  store.const.$equips[68]={api_id:68,api_name:'大発動艇',api_type:[0,0,24,20]};
  store.info.equips[101]={api_id:101,api_slotitem_id:68};store.info.ships[1].api_slot=[101,-1];
  const slots=[W.entry(store,1)],profile={examples:[['A']],mapPreview:{nodes:[{id:'A',kind:'battle',enemies:[{name:'駆逐イ級'}]}]}};
  const {fleetMechanisms}=require('../../src/domain/combat/ship_mechanisms');
  assert(!fleetMechanisms(store,slots,undefined,profile).get(1).some(b=>b.key==='ground'));
  const ground=fleetMechanisms(store,slots,undefined,profile,{includeUnmatchedGround:true}).get(1).find(b=>b.key==='ground');
  assert(ground);assert.match(ground.detail,/攻击陆上目标/);assert.match(ground.detail,/当前路线无陆上敌人，以下为能力参考/);
  const i18n=require('../../src/shared/i18n'),display=require('../../src/ui/i18n/mechanism_display');
  try{
    i18n.setLocale('ja-JP');assert.match(display.text(ground.detail),/現在のルートに陸上敵はいません/);
    i18n.setLocale('zh-TW');assert.match(display.text(ground.detail),/目前路線沒有陸上敵人/);
  }finally{i18n.setLocale('zh-CN');}
});
