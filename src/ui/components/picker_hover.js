'use strict';

const createHoverTiming=require('./hover_timing');
const activeByDocument=new WeakMap();

module.exports=function usePickerHover(React,{enabled,open,anchor,onOpen,onClose,shouldHoldOpen}){
  const ref=React.useRef(null);
  if(!ref.current)ref.current={doc:null,source:null,timing:createHoverTiming()};
  const state=ref.current,{timing}=state;
  Object.assign(state,{enabled,open,anchor,onOpen,onClose,shouldHoldOpen});
  const dismiss=()=>{
    timing.cancel();
    if(state.doc&&activeByDocument.get(state.doc)===state)activeByDocument.delete(state.doc);
    state.doc=null;state.source=null;state.focusBoundary=null;state.open=false;
  };
  state.close=()=>{dismiss();state.onClose();};
  const show=source=>{
    if(!state.enabled||state.open)return;
    const doc=state.anchor.current?.ownerDocument;
    if(doc){const previous=activeByDocument.get(doc);if(previous&&previous!==state)previous.close();
      activeByDocument.set(doc,state);state.doc=doc;}
    state.source=source;state.open=true;timing.opened();state.onOpen();
  };
  const enter=event=>{
    if(event.pointerType==='mouse'&&!event.buttons&&state.enabled&&!state.suppressHover)
      timing.enter(state.open,()=>show('hover'));
  };
  const leave=event=>{
    if(event.pointerType!=='mouse')return;
    state.suppressHover=false;
    timing.leave(state.open,()=>{
      if(state.open&&!state.focusBoundary?.contains(state.doc?.activeElement)&&!state.shouldHoldOpen?.())state.close();
    });
  };
  const engageKeyboard=event=>{if(state.open&&event.key!=='Escape')state.focusBoundary=event.currentTarget;};
  const engagePointer=()=>{state.focusBoundary=null;};
  const click=()=>{if(!state.enabled)return;if(state.open)state.close();else show('click');};
  const suppressHoverUntilLeave=()=>{timing.cancel();state.suppressHover=true;};
  const guardClick=event=>{
    if(state.open)timing.guardClick(event);
  };
  React.useEffect(()=>{if(!enabled)dismiss();return dismiss;},[enabled]);
  React.useEffect(()=>{
    if(!enabled||!open)return;
    // Removing a nested option under the pointer can skip pointerleave entirely.
    // The next pointerover still identifies the new surface, even outside React.
    const doc=anchor.current?.ownerDocument;
    const outside=event=>{
      if(state.open&&state.source==='hover'&&!anchor.current?.contains(event.target))leave(event);
    };
    doc?.addEventListener?.('pointerover',outside,true);
    return()=>doc?.removeEventListener?.('pointerover',outside,true);
  },[enabled,open,anchor]);
  return {enter,leave,click,guardClick,dismiss,engageKeyboard,engagePointer,cancelPendingHover:timing.cancelPendingHover,suppressHoverUntilLeave,isHover:()=>state.source==='hover'};
};
