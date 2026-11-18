'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
require('../../src/ui/i18n/workbench_catalog');
const {setLocale}=require('../../src/shared/i18n');
const render=require('../../src/ui/components/transport_recovery_summary');
const h=(type,props,...children)=>({type,props:props||{},children:children.flat()});
const text=node=>node==null?'':typeof node==='object'?node.children.map(text).join(' '):String(node);

test('A-point recovery is conditional and localized, with the actual equipped cargo bonus',()=>{
  const store=require('../helpers/workbench_fixture')();
  store.const.$equips[501]={api_id:501,api_name:'大発動艇',api_type:[0,0,24]};
  store.info.equips[301]={api_id:301,api_slotitem_id:501};
  const scheme={fleet:1,ships:[{id:1,slots:[301,-1],ex:-1}]},option={id:'2-2-transport-carriers'};
  try{for(const [locale,line,bonus] of [['zh-CN','继续抵达 A 点：铝土 12～22','含运输装备加成 +2'],
    ['ja-JP','Aマスへ進撃：ボーキ 12～22','輸送装備の加算 +2 を含む'],
    ['zh-TW','繼續抵達 A 點：鋁土 12～22','含運輸裝備加成 +2']]){
    setLocale(locale);const output=text(render(h,{store,scheme,option}));assert(output.includes(line));assert(output.includes(bonus));
  }}finally{setLocale('zh-CN');}
  assert.equal(render(h,{store,scheme,option:{id:'unrelated'}}),null);
  assert.equal(render(h,{store,scheme:{ships:[]},option}),null);
});
