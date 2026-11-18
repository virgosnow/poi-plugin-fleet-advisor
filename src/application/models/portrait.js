'use strict';
function portraitUrl(store,masterId,resolver,graphIndex,damaged=false){
  if(!masterId)return null;
  try{
    const getPath=resolver||require('views/utils/ship-img').getShipImgPath;
    const graphs=store.const?.$shipgraph;
    const graph=graphIndex?graphIndex.get(Number(masterId)):Array.isArray(graphs)?graphs.find(g=>g.api_id===masterId):graphs?.[masterId];
    return getPath(masterId,'banner',!!damaged,store.info?.server?.ip,graph?.api_version?.[0])||null;
  }catch(_){return null;}
}
function damageState(ship){
  const hp=ship?.api_nowhp,max=ship?.api_maxhp;
  if(typeof hp!=='number'||!Number.isFinite(hp)||typeof max!=='number'||!Number.isFinite(max)||hp<0||max<=0)return null;
  const ratio=hp/max;
  return ratio<=.25?'heavy':ratio<=.5?'medium':ratio<=.75?'small':null;
}
function shipPortrait(store,ship,resolver,graphIndex,resolveUrl=portraitUrl){
  const damage=damageState(ship),damaged=damage==='medium'||damage==='heavy',id=ship?.api_ship_id;
  const normalPortrait=resolveUrl(store,id,resolver,graphIndex);
  return {damage,normalPortrait,portrait:damaged?resolveUrl(store,id,resolver,graphIndex,true)||normalPortrait:normalPortrait};
}
module.exports={portraitUrl,damageState,shipPortrait};
