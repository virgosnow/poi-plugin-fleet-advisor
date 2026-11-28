'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {position}=require('../../src/ui/components/execution_feedback_position');

test('progress uses toolbar space and falls below compact controls without hiding the stop button',()=>{
  const common={bar:{left:400,right:1500,top:80,bottom:116,width:1100},edit:{right:650,top:80,bottom:116},apply:{left:1250,top:80,bottom:116},viewportWidth:1538,viewportHeight:900};
  const wide=position(common);assert.deepEqual(wide,{left:950,top:98,width:420,centered:true});
  const narrow=position({...common,apply:{left:750,top:80,bottom:116}});
  assert.equal(narrow.top,120);assert.equal(narrow.left,950);assert.equal(narrow.centered,false);
  const failure=position({...common,error:true});assert.equal(failure.top,120,'diagnostics have room below the toolbar');
});

test('an offscreen toolbar falls back to the visible top after narrow pane changes',()=>{
  const result=position({bar:{left:20,right:680,top:790,bottom:830,width:660},nav:{bottom:64},viewportWidth:700,viewportHeight:600});
  assert.deepEqual(result,{left:350,top:72,width:420,centered:false});
});
