'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {copyText}=require('../../src/ui/components/copy_text');
test('copies text through clipboard and falls back when permission is denied',async()=>{
  let written='';const doc={defaultView:{navigator:{clipboard:{writeText:async value=>{written=value;}}}}};
  assert.equal(await copyText(doc,'错误详情'),true);assert.equal(written,'错误详情');
  let removed=false,selected=false,field;
  doc.defaultView.navigator.clipboard.writeText=async()=>{throw Error('denied');};
  doc.createElement=()=>field={style:{},select:()=>{selected=true;},remove:()=>{removed=true;}};
  doc.body={appendChild:()=>{}};doc.execCommand=()=>true;
  assert.equal(await copyText(doc,'详细诊断'),true);assert.equal(field.value,'详细诊断');assert(selected&&removed);
  doc.execCommand=()=>false;assert.equal(await copyText(doc,'错误'),false);
});
