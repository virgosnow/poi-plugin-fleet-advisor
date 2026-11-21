'use strict';
// Render the independently stateful virtual list without borrowing the
// workbench's hooks. Reset its hooks when the dialog unmounts.
module.exports=function inlinePickerList(React,componentName='ShipPickerList'){
  const create=React.createElement;let states=[],refs=[],effects=[],seen=false;
  React.createElement=(type,props,...children)=>{
    if(typeof type!=='function'||type.name!==componentName)return create(type,props,...children);
    seen=true;let stateIndex=0,refIndex=0,effectIndex=0;
    const oldState=React.useState,oldRef=React.useRef,oldLayout=React.useLayoutEffect,oldEffect=React.useEffect;
    React.useState=initial=>{const i=stateIndex++;if(!(i in states))states[i]=typeof initial==='function'?initial():initial;
      return [states[i],value=>{states[i]=typeof value==='function'?value(states[i]):value;}];};
    React.useRef=initial=>{const i=refIndex++;return refs[i]||(refs[i]={current:initial});};
    React.useLayoutEffect=(fn,deps)=>{const i=effectIndex++,old=effects[i];
      if(!old||deps.some((value,index)=>!Object.is(value,old.deps[index])))effects[i]={fn,deps,pending:true};};
    try{return type(props||{});}finally{React.useState=oldState;React.useRef=oldRef;React.useLayoutEffect=oldLayout;React.useEffect=oldEffect;}
  };
  return render=>{seen=false;const tree=render();if(!seen){states=[];refs=[];effects=[];}
    else for(const effect of effects)if(effect?.pending){effect.pending=false;effect.fn();}
    return tree;};
};
