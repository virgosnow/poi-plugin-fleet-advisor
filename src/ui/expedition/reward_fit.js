'use strict';
const {sizeExpeditionContent}=require('../components/section_motion');

// Prefer preserving text and icon sizes; use the compact form only when the
// expanded conditions still need more room after spacing has been reduced.
function choose(current,available,natural,spaceHeight,tightHeight,spare=0){
  if(![available,natural,spaceHeight,tightHeight,spare].every(Number.isFinite))return current;
  const shortage=natural-available;
  if(current!=='tight')return shortage>1?'tight':'space';
  const extra=Math.max(0,spaceHeight-tightHeight);
  return shortage-Math.max(0,spare) < -extra-2?'space':'tight';
}

function naturalHeight(content,win){
  const bounds=content.getBoundingClientRect(),style=win.getComputedStyle(content);
  let bottom=bounds.top+(content.clientTop||0),found=false;
  for(const child of content.children){
    if(!child.getClientRects().length)continue;
    const rect=child.getBoundingClientRect(),margin=parseFloat(win.getComputedStyle(child).marginBottom)||0;
    bottom=Math.max(bottom,rect.bottom+margin);found=true;
  }
  if(!found)return 0;
  return Math.max(0,bottom-bounds.top-(content.clientTop||0)+(content.scrollTop||0)+(parseFloat(style.paddingBottom)||0));
}

const scaleProperty='--paa-exp-reward-scale';
// Measure to the bottom of the scrollport even if the user has scrolled it.
function remainingHeight(region,income){
  return region.getBoundingClientRect().bottom-income.getBoundingClientRect().top-(region.scrollTop||0);
}
function rewardRoom(region,income){
  if(!income.hasAttribute('data-exp-reward-priority'))return remainingHeight(region,income);
  // Measure the uncompressed siblings so that the room gained by compressing
  // them cannot switch the layout straight back after a ResizeObserver event.
  const parent=income.parentElement;
  parent.setAttribute('data-exp-room-probe','');
  try{return remainingHeight(region,income);}finally{parent.removeAttribute('data-exp-room-probe');}
}
function resetReward(income){
  if(!income)return;
  income.removeAttribute('data-exp-reward-compact');
  income.removeAttribute('data-exp-reward-priority');
  income.style.removeProperty(scaleProperty);
}
function largestScale(copy,fits){
  let low=.75,high=1;
  copy.style.setProperty(scaleProperty,String(low));
  if(!fits())return low;
  while(high-low>.01){
    const mid=(low+high)/2;
    copy.style.setProperty(scaleProperty,String(mid));
    if(fits())low=mid;else high=mid;
  }
  copy.style.setProperty(scaleProperty,String(low));
  return low;
}
function measureReward(income,includeNormal=false,room=Infinity){
  const parent=income.parentElement,doc=income.ownerDocument;
  if(!parent||!doc)return null;
  const copy=income.cloneNode(true),width=income.getBoundingClientRect().width;
  copy.setAttribute('data-exp-reward-probe','');copy.setAttribute('aria-hidden','true');copy.setAttribute('inert','');
  Object.assign(copy.style,{position:'fixed',left:'-10000px',top:'0',width:`${width}px`,height:'auto',minHeight:'0',maxHeight:'none',flex:'none',visibility:'hidden',pointerEvents:'none',boxSizing:'border-box'});
  parent.appendChild(copy);
  try{
    copy.style.removeProperty?.(scaleProperty);
    copy.removeAttribute?.('data-exp-reward-compact');
    const normal=includeNormal?copy.getBoundingClientRect().height:null;
    copy.setAttribute('data-exp-reward-compact','space');const space=copy.getBoundingClientRect().height;
    copy.setAttribute('data-exp-reward-compact','tight');const tight=copy.getBoundingClientRect().height;
    const sizes=includeNormal?{normal,space,tight}:{space,tight};
    if(tight>room+0.5){
      // Zoom in layout space so wrapped item names and the time-unit selector
      // are measured at their final width. Keep small-window text readable.
      sizes.scale=largestScale(copy,()=>copy.getBoundingClientRect().height<=room);
      sizes.scaledHeight=copy.getBoundingClientRect().height;
    }
    return sizes;
  }finally{copy.remove();}
}

// Measure the final open layout independently of the animated height, the
// previous zoom and the space freed by collapsing the prerequisite chain.
function expandedFit(region,income){
  const source=income.parentElement,copy=source.cloneNode(true);
  const detail=copy.querySelector('.paa-exp-requirements'),content=copy.querySelector('.paa-exp-requirements-content');
  const reward=copy.querySelector('.paa-exp-income');
  // A second open member of the same named details group can close the real one.
  detail.removeAttribute('name');
  detail.style.removeProperty('--paa-exp-target-height');
  content.removeAttribute('data-exp-condition-compact');
  resetReward(reward);
  copy.setAttribute('data-exp-reward-probe','');copy.setAttribute('aria-hidden','true');copy.setAttribute('inert','');
  Object.assign(copy.style,{position:'fixed',left:'-10000px',top:'0',width:source.clientWidth+'px',
    height:region.clientHeight+'px',visibility:'hidden',pointerEvents:'none',boxSizing:'border-box'});
  reward.setAttribute('data-exp-reward-compact','space');
  region.appendChild(copy);
  try{
    const fits=()=>copy.scrollHeight<=copy.clientHeight+1&&content.scrollHeight<=content.clientHeight+1;
    const result={mode:'space'};
    if(!fits()){
      result.mode='tight';reward.setAttribute('data-exp-reward-compact','tight');
      if(!fits()){
        result.compact=true;content.setAttribute('data-exp-condition-compact','');
        if(!fits())result.scale=largestScale(reward,fits);
        result.priority=copy.scrollHeight>copy.clientHeight+1;
        if(result.priority)reward.setAttribute('data-exp-reward-priority','');
      }
    }
    // Measuring the live details on every resize restarts its transition
    // and triggers another resize in short windows.
    const win=income.ownerDocument.defaultView;
    if(win?.CSS?.supports?.('interpolate-size','allow-keywords')){
      const height=parseFloat(win.getComputedStyle(detail,'::details-content').blockSize);
      if(Number.isFinite(height)&&height>=0)result.height=height;
    }
    return result;
  }finally{copy.remove();}
}

function measureConditions(node,content,win){
  const canMeasure=win.CSS?.supports?.('interpolate-size','allow-keywords');
  if(canMeasure)node.setAttribute('data-exp-measure','true');
  try{return {available:content.clientHeight,natural:naturalHeight(content,win)};}
  finally{if(canMeasure)node.removeAttribute('data-exp-measure');}
}

// Measure the normal-sized list offscreen while the visible list is compact.
// Otherwise its smaller height would make the two states alternate forever.
function normalConditionHeight(content,win){
  if(!content.hasAttribute('data-exp-condition-compact'))return naturalHeight(content,win);
  const copy=content.cloneNode(true),parent=content.parentElement;
  if(!parent)return naturalHeight(content,win);
  copy.removeAttribute('data-exp-condition-compact');
  copy.setAttribute('data-exp-condition-probe','');copy.setAttribute('aria-hidden','true');copy.setAttribute('inert','');
  Object.assign(copy.style,{position:'fixed',left:'-10000px',top:'0',width:`${content.getBoundingClientRect().width}px`,height:'auto',minHeight:'0',maxHeight:'none',overflow:'visible',visibility:'hidden',pointerEvents:'none',boxSizing:'border-box'});
  parent.appendChild(copy);
  try{return naturalHeight(copy,win);}finally{copy.remove();}
}

function listen(node){
  const win=node?.ownerDocument?.defaultView;
  if(!node||!win?.ResizeObserver||!win.MutationObserver)return ()=>{};
  let timer=null,disposed=false,notBefore=0,observed=[];
  const select=()=>({detail:node.querySelector('.paa-exp-requirements'),income:node.querySelector('.paa-exp-income'),content:node.querySelector('.paa-exp-requirements-content'),region:node.querySelector('.paa-wb-calculation-region')});
  const observer=new win.ResizeObserver(()=>schedule());
  function observe(items){
    const next=items.filter(Boolean);if(next.length===observed.length&&next.every((x,i)=>x===observed[i]))return;
    observer.disconnect();observed=next;for(const item of next)observer.observe(item);
  }
  function schedule(delay=70){
    if(disposed)return;if(timer!==null)win.clearTimeout(timer);
    timer=win.setTimeout(update,Math.max(delay,notBefore-Date.now()));
  }
  function update(){
    timer=null;if(disposed)return;
    const {detail,income,content,region}=select();observe([node,region,income,content,...Array.from(income?.parentElement?.children||[]).filter(e=>e!==income)]);
    const table=income?.querySelector('.paa-exp-income-table');
    const support=income?.classList?.contains('paa-exp-support');
    if(!table||!content||!income?.getClientRects().length||node.hasAttribute('data-quest-focus')){
      resetReward(income);content?.removeAttribute('data-exp-condition-compact');return;
    }
    const current=income.getAttribute('data-exp-reward-compact');
    const fitScale=(sizes,room)=>{
      let scale=sizes.scale;
      const needsRoom=sizes.scaledHeight>room+1;
      income.toggleAttribute('data-exp-reward-priority',needsRoom);
      if(needsRoom){
        income.style.setProperty(scaleProperty,String(scale));
        const available=remainingHeight(region,income);
        if(available>=sizes.tight)scale=null;
        else if(available>sizes.scaledHeight+2)scale=measureReward(income,false,available).scale;
      }
      if(scale)income.style.setProperty(scaleProperty,String(scale));else income.style.removeProperty(scaleProperty);
    };
    if(!detail?.open){
      content.removeAttribute('data-exp-condition-compact');
      const available=rewardRoom(region,income),room=support?Math.min(income.clientHeight+2,available):available;
      const sizes=measureReward(income,true,support?Infinity:room);
      if(!sizes)return;
      const next=sizes.normal<=room+1?null:sizes.space<=room+1?'space':'tight';
      if(next!==current){
        if(next)income.setAttribute('data-exp-reward-compact',next);
        else income.removeAttribute('data-exp-reward-compact');
      }
      if(!support)fitScale(sizes,room);
      return;
    }
    if(!support){
      const result=expandedFit(region,income);
      if(current!==result.mode)income.setAttribute('data-exp-reward-compact',result.mode);
      content.toggleAttribute('data-exp-condition-compact',!!result.compact);
      income.toggleAttribute('data-exp-reward-priority',!!result.priority);
      if(result.scale)income.style.setProperty(scaleProperty,String(result.scale));else income.style.removeProperty(scaleProperty);
      if(result.height!==undefined)detail.style.setProperty('--paa-exp-target-height',result.height+'px');
      return;
    }
    if(current!=='space'&&current!=='tight'){
      income.setAttribute('data-exp-reward-compact','space');schedule(300);return;
    }
    sizeExpeditionContent(node,win);
    const sizes=measureReward(income);if(!sizes)return;
    const condition=measureConditions(node,content,win);
    const normal=normalConditionHeight(content,win);
    // The outcome stops growing once every condition fits; remaining space
    // belongs to the reward card and must also count when restoring spacing.
    const spare=Math.max(0,income.getBoundingClientRect().height-(current==='tight'?sizes.tight:sizes.space));
    const next=income.getBoundingClientRect().height+1<sizes.space?'tight':choose(current,condition.available,normal,sizes.space,sizes.tight,spare);
    if(next!==current){income.setAttribute('data-exp-reward-compact',next);sizeExpeditionContent(node,win);schedule(300);}
    const compact=next==='tight'&&normal-condition.available-Math.max(0,spare)>1;
    if(compact!==content.hasAttribute('data-exp-condition-compact')){
      if(compact)content.setAttribute('data-exp-condition-compact','');
      else content.removeAttribute('data-exp-condition-compact');
      sizeExpeditionContent(node,win);schedule(300);
    }
  }
  const mutations=new win.MutationObserver(records=>{
    const relevant=records.some(record=>record.type!=='childList'||[...record.addedNodes,...record.removedNodes].some(item=>!item.hasAttribute?.('data-exp-reward-probe')&&!item.hasAttribute?.('data-exp-condition-probe')));
    if(!relevant)return;
    const toggled=records.find(record=>record.type==='attributes'&&record.attributeName==='open'&&record.target?.matches?.('.paa-exp-requirements'));
    if(toggled){
      if(timer!==null){win.clearTimeout(timer);timer=null;}
      const income=select().income;
      if(!toggled.target.open){
        resetReward(income);select().content?.removeAttribute('data-exp-condition-compact');
        toggled.target.style?.removeProperty('--paa-exp-target-height');
      }
      // Resolve the closed reward layout before motion too. Waiting for
      // the resize debounce would change font sizes after the cards settle.
      if(income?.querySelector('.paa-exp-income-table')&&!node.hasAttribute('data-quest-focus'))update();
      notBefore=Date.now()+430;
    }
    schedule();
  });
  mutations.observe(node,{subtree:true,childList:true,characterData:true,attributes:true,attributeFilter:['open','data-preview','data-quest-focus']});
  schedule(0);
  return ()=>{disposed=true;if(timer!==null)win.clearTimeout(timer);observer.disconnect();mutations.disconnect();resetReward(node.querySelector('.paa-exp-income'));node.querySelector('.paa-exp-requirements-content')?.removeAttribute('data-exp-condition-compact');};
}
function createRewardFit(React){
  return function useRewardFit(ref,{kind,hidden}){
    React.useEffect(()=>kind==='expedition'&&!hidden?listen(ref.current):undefined,[ref,kind,hidden]);
  };
}
module.exports={choose,naturalHeight,measureReward,measureConditions,normalConditionHeight,listen,createRewardFit};
