'use strict';
function portraitUrl(store,masterId,resolver,graphIndex){
  if(!masterId)return null;
  try{
    const getPath=resolver||require('views/utils/ship-img').getShipImgPath;
    const graphs=store.const?.$shipgraph;
    const graph=graphIndex?graphIndex.get(Number(masterId)):Array.isArray(graphs)?graphs.find(g=>g.api_id===masterId):graphs?.[masterId];
    return getPath(masterId,'banner',false,store.info?.server?.ip,graph?.api_version?.[0])||null;
  }catch(_){return null;}
}
module.exports={portraitUrl};
