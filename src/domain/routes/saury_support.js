'use strict';

// Effect descriptions from the operators' fishing lessons and 2026 announcement.
// https://x.com/C2_STAFF/status/1720745644451852772
// https://x.com/C2_STAFF/status/1721456678204498248
// https://x.com/KanColle_STAFF/status/1854840374478750109
// https://x.com/KanColle_STAFF/status/2125187242729873650
// Equipment examples: https://zekamashi.net/kancolle-kouryaku/2026sannma-kihon/
// The effects below are qualitative. Recommendation scores are not drop-rate bonuses.
const effects=new Map();
function register(ids,effect){for(const id of ids)effects.set(id,effect);}
register([47,438,260,261,262],'鱼群探知');
register([74,258,259],'灯光诱鱼');
register([129,412],'瞭望鱼群');
register([25,59,102,238,239,304,370,371,469,471,510,515,522,523,538,540],'空中搜索');
register([26,62,79,80,81,194,207,208,237,322,323,367,368,369,490],'空中搜索');
register([69,70,138,178,242,243,244,324,325,326,327,451,489,491,549],'空中搜索');
register([145,150,241],'小幅支援');
register([44,45,226,227,287,288,377,378,439,472,488,569],'捕鱼支援，渔场易疲弊');
const namedShips=new Set(['長門','長門改','長門改二','朝日','朝日改','宗谷','山汐丸','山汐丸改','熊野丸','熊野丸改','しまね丸','しまね丸改']);
function hullEffect(master){
  if(namedShips.has(master.api_name))return '舰娘自带渔场支援';
  switch(Number(master.api_stype)){
    case 1:return '海防舰捕鱼支援';
    case 20:return '潜水母舰捕鱼支援';
    case 16:return '水母海上搜索适性';
    default:return null;
  }
}
function fishingBadge(target){
  const rows=[],hull=hullEffect(target.master);
  if(hull)rows.push([target.master.api_name,hull]);
  for(const {instance,master} of target.items){
    if(!master||!instance)continue;
    const id=Number(instance.api_slotitem_id),stars=Number(instance.api_level)||0;
    const effect=id===140?(stars>=8?'强光诱鱼，★8 改修加成生效':'强光诱鱼，★8 起进一步增强'):effects.get(id);
    if(effect)rows.push([master.api_name+(stars>0?' ★'+stars:''),effect]);
  }
  return rows.length?{key:'saury',label:'捕鱼加成',state:'ready',sources:rows}:null;
}
module.exports={fishingBadge};
