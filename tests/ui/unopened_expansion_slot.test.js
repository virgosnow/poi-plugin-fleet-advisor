'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const i18n=require('../../src/shared/i18n');
const render=require('../../src/ui/components/unopened_expansion_slot');
const h=(type,props,...children)=>({type,props:props||{},children});

test('unopened expansion slot keeps the equipment columns and a visible lock in every locale',()=>{
  try{
    for(const [locale,label,status] of [['zh-CN','增','未开启'],['zh-TW','增','未開啟'],['ja-JP','増','未開放']]){
      i18n.setLocale(locale);
      const row=render(h,i18n.t),[slot,icon,name]=row.children;
      assert.match(row.props.className,/\bpaa-wb-gear\b/);
      assert.equal(slot.children[0],label);
      assert.equal(name.children[0],status);
      assert.match(icon.props.className,/\bpaa-wb-lock-icon\b/);
      assert.equal(icon.props['aria-hidden'],true);
      assert.equal(icon.children[0].type,'svg');
      assert.equal(row.props.onClick,undefined);
    }
  }finally{i18n.setLocale('zh-CN');}
});
