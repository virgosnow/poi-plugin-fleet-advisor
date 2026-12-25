'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {fit}=require('../../src/ui/components/mechanism_badge_row');
test('badge fitting preserves order and reserves space for the actual overflow control',()=>{
  const full=[80,80,80,80],compact=[24,24,24,24];
  assert.deepEqual(fit(332,full,compact,4,30),{compact:false,visible:4});
  assert.deepEqual(fit(140,full,compact,4,30),{compact:true,visible:4});
  assert.deepEqual(fit(164,full,compact,4,30),{compact:false,visible:4});
  assert.deepEqual(fit(163.75,full,compact,4,30),{compact:true,visible:4});
  assert.deepEqual(fit(90,full,compact,4,30),{compact:true,visible:4});
  assert.deepEqual(fit(50,full,compact,4,30),{compact:true,visible:1});
  assert.deepEqual(fit(30,full,compact,4,30),{compact:true,visible:1});
  assert.deepEqual(fit(500,[],[],4,30),{compact:false,visible:0});
});
test('two rows use full labels, then all icons, then a count in the last track',()=>{
  assert.deepEqual(fit(358,[55,60,72,70,71,69,50],Array(7).fill(26),4,30),{compact:false,visible:7});
  assert.deepEqual(fit(238,Array(10).fill(60),Array(10).fill(26),4,30),{compact:true,visible:10});
  assert.deepEqual(fit(193,Array(22).fill(55),Array(22).fill(26),4,30),{compact:true,visible:11});
  assert.deepEqual(fit(100,[60,60,60],Array(3).fill(24),4,30),{compact:true,visible:3});
  assert.deepEqual(fit(190,[191],[28],4,30),{compact:true,visible:1});
});
test('overflow is a count only, without an expandable panel',()=>{
  const React={createElement:(type,props,...children)=>({type,props:{...props,children:children.flat()},children:children.flat()}),
    Children:{toArray:value=>Array.isArray(value)?value:value==null?[]:[value]},
    cloneElement:(node,props,...children)=>React.createElement(node.type,{...node.props,...props},...children),
    useRef:initial=>({current:initial}),useState:()=>[{compact:true,visible:1},()=>{}],useLayoutEffect:()=>{}};
  const Row=require('../../src/ui/components/mechanism_badge_row')(React);
  const badges=['a','b','c'].map(label=>React.createElement('span',{key:label,'aria-label':label},label));
  const tree=Row({label:'机制',children:badges}),visible=tree.children[1],indicator=visible.children[1];
  assert.equal(indicator.type,'span');assert.equal(indicator.props.role,'status');
  assert.equal(indicator.props['aria-label'],'另有 2 个机制未显示');assert.deepEqual(indicator.children,['+2']);
  assert.equal(indicator.props.onClick,undefined);assert.equal(tree.children.length,2);
});
test('mechanism badges request the fast equipment-style tooltip timing',()=>{
  const React={createElement:(type,props,...children)=>({type,props:props||{},children:children.flat()})};
  const badge=require('../../src/ui/components/mechanism_badges')(React)([{key:'asw',label:'先制对潜',detail:'详细说明'}])[0];
  assert.equal(badge.props['data-tooltip-fast'],true);
  assert.equal(badge.props['data-tooltip'],'详细说明');
});
test('balloon badge displays the equipment silhouette and localized label and description',()=>{
  const React={createElement:(type,props,...children)=>({type,props:props||{},children:children.flat()})};
  const i18n=require('../../src/shared/i18n'),badge=require('../../src/domain/combat/balloon').badge([513]);
  const render=require('../../src/ui/components/mechanism_badges')(React);
  try{
    const cn=render([badge])[0];assert(cn.children.some(n=>n?.props?.['data-equipment-icon']===55));
    i18n.setLocale('ja-JP');let node=render([badge])[0];
    assert(node.children.includes('気球'));assert.match(node.props['aria-label'],/特定のマス/);
    i18n.setLocale('zh-TW');node=render([badge])[0];assert(node.children.includes('氣球'));
    assert.match(node.props['aria-label'],/特定節點/);
  }finally{i18n.setLocale('zh-CN');}
});
test('overflow control is localized in supported display languages',()=>{
  const i18n=require('../../src/shared/i18n');require('../../src/ui/shared_catalog');
  try{
    i18n.setLocale('ja-JP');assert.equal(i18n.t('另有 {count} 个机制未显示',{count:3}),'ほか 3 件の状態は非表示');
    i18n.setLocale('zh-TW');assert.equal(i18n.t('另有 {count} 个机制未显示',{count:3}),'另有 3 個機制未顯示');
  }finally{i18n.setLocale('zh-CN');}
});
