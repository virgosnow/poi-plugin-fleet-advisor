'use strict';
const fixture=require('./workbench_fixture');
const land=require('../../src/recommendation/land_base');
module.exports=function setup(){
  const store=fixture();store.airbaseSync={complete:true,relocationsComplete:true};
  const plane=(id,masterId)=>{
    store.info.equips[id]={api_id:id,api_slotitem_id:masterId,api_level:0,api_alv:0};
    store.const.$equips[masterId]={api_id:masterId,api_name:'陆攻',api_type:[0,0,47,47],
      api_distance:8,api_tyku:3,api_houk:0,api_raig:10,api_baku:12,api_tais:0};
  };
  for(const [id,master] of [[1,169],[2,180],[3,186],[4,187],[5,269],[6,269],[7,269],[8,169],
    [11,169],[12,180],[13,180],[14,186]])plane(id,master);
  const slots=(ids,counts)=>ids.map((id,i)=>({api_squadron_id:i+1,api_slotid:id,api_count:counts[i],api_max_count:18,api_state:1}));
  store.info.airbase=[
    {api_area_id:6,api_rid:1,api_action_kind:1,api_distance:{api_base:8,api_bonus:0},api_plane_info:slots([1,2,3,4],[11,11,10,12])},
    {api_area_id:6,api_rid:2,api_action_kind:0,api_distance:{api_base:8,api_bonus:0},api_plane_info:slots([5,6,7,8],[18,18,18,18])}
  ];
  const bases=land.sourceBases(store,'6-4');
  bases[0].mode=0;bases[0].modePlanned=true;
  bases[1].mode=1;bases[1].modePlanned=true;bases[1].targets=['N','N'];
  bases[1].slots=bases[1].slots.map((slot,i)=>({...slot,itemId:11+i,count:18,planned:true}));
  return {store,bases};
};
