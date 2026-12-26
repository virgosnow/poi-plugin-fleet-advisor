'use strict';

// Only interactive selectors wait. Descriptive tooltips have no hover delay.
const OPEN_DELAY=500,CLOSE_DELAY=500,CLICK_GUARD=300;
module.exports=function createHoverTiming(){
  let openTimer=null,closeTimer=null,openedAt=null;
  const cancelPendingHover=()=>{
    if(openTimer!==null)clearTimeout(openTimer);
    openTimer=null;
  };
  const cancelClose=()=>{
    if(closeTimer!==null)clearTimeout(closeTimer);
    closeTimer=null;
  };
  const cancel=()=>{cancelPendingHover();cancelClose();};
  return {
    cancel,cancelPendingHover,
    enter(open,show){
      cancelClose();
      if(!open&&openTimer===null)openTimer=setTimeout(()=>{openTimer=null;show();},OPEN_DELAY);
    },
    leave(open,hide){
      cancelPendingHover();
      if(open&&closeTimer===null)closeTimer=setTimeout(()=>{closeTimer=null;hide();},CLOSE_DELAY);
    },
    opened(){cancel();openedAt=Date.now();},
    guardClick(event){
      if(openedAt!==null&&event.detail!==0&&Date.now()-openedAt<CLICK_GUARD){
        event.preventDefault();event.stopPropagation();
      }
    }
  };
};
