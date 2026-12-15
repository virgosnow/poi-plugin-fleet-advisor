'use strict';
// Minimal pointer surface for exercising the real drag handler through a page.
module.exports=function shipDragGrid(ids){
  const listeners=new Map();
  const classes=()=>{const values=new Set();return {add:x=>values.add(x),remove:x=>values.delete(x),contains:x=>values.has(x)};};
  const cards=ids.map((id,index)=>({dataset:{fleetSlot:String(index),shipId:String(id)},classList:classes(),
    closest:selector=>selector==='[data-fleet-slot]'?cards[index]:null,
    getBoundingClientRect:()=>({left:index*200,top:0,x:index*200,y:0,width:180,height:100}),
    cloneNode:()=>({classList:classes(),style:{setProperty(){}},setAttribute(){},querySelectorAll:()=>[],appendChild(){},remove(){}})}));
  const root={classList:classes(),contains:card=>cards.includes(card),closest:()=>root,getBoundingClientRect:()=>({x:0,y:0}),
    querySelectorAll:selector=>selector==='[data-ship-id]'?cards:cards.filter(card=>card.classList.contains('is-drop-target')),
    addEventListener:(name,fn)=>listeners.set('root:'+name,fn),removeEventListener:name=>listeners.delete('root:'+name)};
  // This gesture releases before paint; the handler still has to recheck the drop.
  const window={addEventListener:(name,fn)=>listeners.set(name,fn),removeEventListener:name=>listeners.delete(name),
    requestAnimationFrame:fn=>{listeners.set('frame',fn);return 1;},cancelAnimationFrame:()=>listeners.delete('frame')};
  root.ownerDocument={defaultView:window,body:{appendChild(){}},createElement:()=>({}),elementFromPoint:x=>cards[Math.floor(x/200)]};
  const pointer=(name,index,x)=>listeners.get(name==='pointerdown'?'root:'+name:name)?.({target:cards[index],button:0,pointerId:1,clientX:x,clientY:20,preventDefault(){}});
  return {root,swap(from,to){pointer('pointerdown',from,from*200+20);pointer('pointermove',from,to*200+20);pointer('pointerup',from,to*200+20);}};
};
