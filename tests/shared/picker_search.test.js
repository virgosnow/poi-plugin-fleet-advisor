'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {pickerQuery}=require('../../src/shared/picker_search');
const {normalizeName,matchingNames}=require('../../src/shared/name_matching');
const {pinyin}=require('../../src/shared/search_readings');
const W=require('../../src/ui/workbench/workbench_model');
const fixture=require('../helpers/workbench_fixture');

test('ship queries use master kana, retain remodel suffixes, and never resolve execution names',()=>{
  const store=fixture();
  Object.assign(store.const.$ships[1],{api_name:'翔鶴改二甲',api_yomi:'しょうかく',api_stype:18});
  Object.assign(store.const.$ships[2],{api_name:'雪風改',api_yomi:'ゆきかぜ'});
  Object.assign(store.const.$ships[3],{api_name:'祥鳳',api_yomi:'しょうほう'});
  Object.assign(store.const.$ships[4],{api_name:'夕立改二',api_yomi:'ゆうだち'});
  Object.assign(store.const.$ships[5],{api_name:'長門改二',api_yomi:'ながと'});
  const slots=[W.entry(store,2)],before=JSON.stringify(store);
  const prepared=W.prepareReplacementCandidates(store);
  const results=q=>W.replacementCandidates(store,slots,0,q,'similar',null,prepared);
  for(const q of ['翔鹤','ＳＨＯＵＫＡＫＵ','Shōkaku','syoukaku','shokaku kai ni','shoukakukainikou','xiang he','xiánghè','XH','xhgej']){
    assert.deepEqual(results(q).map(r=>r.id),[1],q);
    assert.deepEqual(W.roster(store,slots,0,q).map(r=>r.id),[1],q);
  }
  assert.deepEqual(results('xf').map(r=>r.id),[2,3],'shared initials keep both candidates');
  assert.deepEqual(results('yudachi').map(r=>r.id),[4]);
  assert.deepEqual(results('yuudati').map(r=>r.id),[4]);
  assert.deepEqual(results('changmen').map(r=>r.id),[5]);
  assert.deepEqual(results('zjkm').map(r=>r.id),[1]);
  assert.deepEqual(results('missing'),[]);
  assert.deepEqual(matchingNames(prepared,'xh'),[]);
  assert.deepEqual(matchingNames(prepared,'shoukaku'),[]);
  assert.equal(JSON.stringify(store),before);
});

test('equipment compounds, kana, numeric model designations and resource spellings',()=>{
  for(const [name,...queries] of [
    ['流星改','ryuuseikai','ryusei','liuxinggai','LXG'],
    ['12.7cm連装砲','12.7cmLZP','rensouhou','rensoho','lianzhuangpao'],
    ['零式艦戦52型','lsjz52','lingshijianzhan','reishikikansen','zeroshiki'],
    ['甲標的 甲型','jiabiaodi','jbd','kouhyouteki'],
    ['試製烈風 後期型','reppuu','reppu','liefeng','szlf'],
    ['ドラム缶(輸送用)','doramukan','yusouyou'],
    ['東京急行(弐)','tokyokyuko','toukyoukyuukou','dongjing','djjx'],
    ['铝土','lvtu','lütu','lutu','lt']
  ]){
    const text=normalizeName(name).toLowerCase();
    for(const query of queries)assert(pickerQuery(query).matches(text,name),name+' / '+query);
  }
  for(const query of ['4','!','-','..'])assert(!pickerQuery(query).matches('流星','流星'),query);
});

test('pinyin table covers normalized ship and equipment master kanji without conflicting groups',()=>{
  const covered=new Set();
  for(const c of pinyin.match(/\p{Script=Han}/gu)){
    assert(!covered.has(c),c);covered.add(c);
  }
  for(const corpus of ['ship','equipment']){
    for(const [name] of require('../fixtures/'+corpus+'_names_master.json')){
      for(const c of normalizeName(name).match(/\p{Script=Han}/gu)||[])assert(covered.has(c),name+' / '+c);
    }
  }
});
