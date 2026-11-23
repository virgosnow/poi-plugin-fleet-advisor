'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {windowsFontLocale}=require('../../src/ui/shell/typography');

test('Windows uses the selected plugin language while other platforms keep their existing font',()=>{
  for(const locale of ['zh-CN','zh-TW','ja-JP']){
    assert.equal(windowsFontLocale(locale,'win32'),locale);
    assert.equal(windowsFontLocale(locale,'linux'),undefined);
    assert.equal(windowsFontLocale(locale,'darwin'),undefined);
  }
  assert.equal(windowsFontLocale('en-US','win32'),undefined);
});

test('panel applies the selected language and matching platform font to its root',()=>{
  const i18n=require('../../src/shared/i18n');
  const React={createElement:(type,props,...children)=>({type,props:props||{},children:children.flat()}),
    useState:initial=>[typeof initial==='function'?initial():initial,()=>{}],useRef:initial=>({current:initial}),useEffect:()=>{}};
  const Panel=require('../../src/ui/shell/panel')(React,{getController:()=>({}),getStore:()=>({}),subscribe:()=>()=>{}});
  try{
    for(const locale of ['zh-CN','zh-TW','ja-JP']){
      i18n.setLocale(locale);const root=Panel();
      assert.equal(root.props.lang,locale);assert.equal(root.props['data-windows-font'],windowsFontLocale(locale,process.platform));
    }
  }finally{i18n.setLocale('zh-CN');}
});
