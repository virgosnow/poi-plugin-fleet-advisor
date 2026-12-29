'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {inkOffset,equipmentTextRef,realignEquipmentText}=require('../../src/ui/components/equipment_text_alignment');

test('equipment text follows rounded edges in either direction without shifting half-pixel ties',()=>{
  const metrics={actualBoundingBoxAscent:17,actualBoundingBoxDescent:3};
  assert.equal(inkOffset(9,24,29,metrics),-1);
  assert.equal(inkOffset(9,24,28,metrics),0);
  assert.equal(inkOffset(9,24,27,metrics),1);
  assert.equal(inkOffset(9,25,29,metrics),0);
  assert.equal(inkOffset(9,24,29,{}),0);
});

test('a zoom step realigns an unchanged label box and repeated observation does not accumulate offsets',()=>{
  const active=new Set(),metrics={actualBoundingBoxAscent:17,actualBoundingBoxDescent:3};
  let resize,top=0,baseline=20;
  const win={devicePixelRatio:1.5,getComputedStyle:()=>({fontSize:'14px',fontFamily:'sans-serif',fontWeight:'400',top:top+'px'}),
    ResizeObserver:class{
      constructor(callback){resize=callback;}
      observe(node){active.add(node);}
      unobserve(node){active.delete(node);}
    }};
  const doc={defaultView:win,createElement:()=>({getContext:()=>({measureText:()=>metrics})})};
  const root={ownerDocument:doc,querySelectorAll:()=>active};
  const target={ownerDocument:doc,closest:()=>root,textContent:'紫雲',
    style:{getPropertyValue:()=>top+'px',setProperty:(_,v)=>{top=parseFloat(v);}},
    getBoundingClientRect:()=>({top:6+top,height:16,width:28}),
    lastElementChild:{getBoundingClientRect:()=>({top:6+top+baseline/win.devicePixelRatio})},
    nextElementSibling:{classList:{contains:()=>true},getAttribute:()=>16,getBoundingClientRect:()=>({top:6,height:16})}};
  const ref=equipmentTextRef();
  ref(target);resize([{target}]);assert.equal(top,-1/1.5);
  resize([{target}]);assert.equal(top,-1/1.5);
  win.devicePixelRatio=1.51;baseline=19;
  realignEquipmentText(root);assert.equal(top,0);
  target.nextElementSibling=null;baseline=20;
  realignEquipmentText(root);realignEquipmentText(root);assert.equal(top,-1/1.51);
  ref(null);assert.equal(active.size,0);
});
