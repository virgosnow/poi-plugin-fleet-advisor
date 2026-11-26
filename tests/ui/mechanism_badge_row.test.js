'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {fit}=require('../../src/ui/components/mechanism_badge_row');
test('badge fitting preserves order and reserves space for the actual overflow control',()=>{
  const full=[80,80,80,80],compact=[24,24,24,24];
  assert.deepEqual(fit(332,full,compact,4,30),{compact:false,visible:4});
  assert.deepEqual(fit(140,full,compact,4,30),{compact:true,visible:4});
  assert.deepEqual(fit(90,full,compact,4,30),{compact:true,visible:2});
  assert.deepEqual(fit(30,full,compact,4,30),{compact:true,visible:0});
  assert.deepEqual(fit(500,[],[],4,30),{compact:false,visible:0});
});
test('mechanism badges request the fast equipment-style tooltip timing',()=>{
  const React={createElement:(type,props,...children)=>({type,props:props||{},children:children.flat()})};
  const badge=require('../../src/ui/components/mechanism_badges')(React)([{key:'asw',label:'先制对潜',detail:'详细说明'}])[0];
  assert.equal(badge.props['data-tooltip-fast'],true);
  assert.equal(badge.props['data-tooltip'],'详细说明');
});
test('overflow control is localized in supported display languages',()=>{
  const i18n=require('../../src/shared/i18n');require('../../src/ui/shared_catalog');
  try{
    i18n.setLocale('ja-JP');assert.equal(i18n.t('查看全部标签'),'すべての状態を表示');
    i18n.setLocale('zh-TW');assert.equal(i18n.t('查看全部标签'),'查看全部標籤');
  }finally{i18n.setLocale('zh-CN');}
});
