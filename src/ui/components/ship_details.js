'use strict';
const {stats,draftStats}=require('../../application/models/ship_stats');
function toggle(setDetails,id,event){
  const card=event?.currentTarget?.closest?.('.paa-wb-ship'),grid=card?.parentElement;
  const top=card?.getBoundingClientRect().top;
  const peers=grid&&Number.isFinite(top)?Array.from(grid.children).filter(node=>
    node.classList.contains('paa-wb-ship')&&node.querySelector('.paa-fleet-portrait-toggle')&&Math.abs(node.getBoundingClientRect().top-top)<1)
    .map(node=>node.dataset.shipId).filter(Boolean):[];
  setDetails(previous=>{
    const next={...previous},open=!previous[id];
    for(const peer of peers)next[peer]=open;
    next[id]=open;return next;
  });
}
function swapPositions(previous,firstId,secondId){
  if(firstId==null||secondId==null||firstId===secondId)return previous;
  const first=!!previous[firstId],second=!!previous[secondId];
  return first===second?previous:{...previous,[firstId]:second,[secondId]:first};
}
// Keep the last visible draft during the closing transition without recalculating
// hidden cards. An expanded card always refreshes from its current draft.
function displayStats(cache,store,entry,open){
  if(open){const values=draftStats(store,entry);cache.set(entry.id,values);return values;}
  return cache.get(entry.id)||stats(store?.info?.ships?.[entry.id]);
}
function retainStats(cache,slots){
  const active=new Set(slots.filter(Boolean).map(slot=>slot.id));
  for(const id of cache.keys())if(!active.has(id))cache.delete(id);
}
module.exports={stats,draftStats,toggle,swapPositions,displayStats,retainStats};
