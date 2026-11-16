'use strict';
const {stats}=require('../../application/models/ship_stats');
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
module.exports={stats,toggle};
