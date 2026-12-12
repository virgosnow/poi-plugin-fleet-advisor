'use strict';
// Synthetic fleet and two fully supplied air groups. Enemy aircraft use the
// bundled equipment catalog so this exercises both carrier and land waves.
const plans=require('../../src/domain/routes/route_plans');
const {Controller}=require('../../src/application/controller');
const W=require('../../src/ui/workbench/workbench_model');

module.exports=function airSupportFixture(){
  const store=require('./workbench_fixture')(),area='6-5',option=plans.recommendedOptions(area)[0];
  const slots=[];
  for(let id=1;id<=6;id++){
    const type=[9,9,6,3,2,2][id-1],ship=store.info.ships[id],master=store.const.$ships[id];
    const hp=[97,94,56,51,36,38][id-1],armor=[104,105,80,75,55,55][id-1],fire=[140,137,82,78,70,70][id-1],torpedo=id<=2?0:85;
    Object.assign(ship,{api_lv:110,api_taiku:[92,92],api_maxhp:hp,api_nowhp:hp,api_soukou:[armor,armor],
      api_karyoku:[fire,fire],api_taisen:[id>3?90:0,95],api_raisou:[torpedo,torpedo],api_kyouka:[0,0,0,0],
      api_lucky:[20,20],api_kaihi:[85,85],api_sakuteki:[95,95],api_slot:[id*10+1,id*10+2,id*10+3],api_onslot:[0,0,0]});
    Object.assign(master,{api_ctype:0,api_aftershipid:'0',api_stype:type,api_houg:[fire,fire],api_raig:[torpedo,torpedo],
      api_leng:id<=2?3:2,api_slot_num:3,api_maxeq:[0,0,0]});
    store.const.$shipTypes[type]={api_equip_type:{1:1,12:1}};
    for(const [i,k] of ship.api_slot.entries()){
      const radar=i===2;
      store.const.$equips[k]={api_id:k,api_name:radar?'13号対空電探改':'10cm連装高角砲＋高射装置',
        api_type:radar?[0,0,12,11]:[0,0,1,16],api_tyku:radar?4:10,api_houg:radar?0:3,api_houm:1,api_saku:radar?8:0};
      store.info.equips[k]={api_id:k,api_slotitem_id:k,api_level:0};
    }
    slots.push(W.entry(store,id));
  }
  require('../../data/sortie/enemy_equipment.json').equipment.forEach((eq,i)=>{
    const id=1501+i;
    store.const.$equips[id]={api_id:id,api_name:eq.name,api_type:[0,0,eq.equipmentTypeId,eq.iconType],
      api_baku:eq.stats.bomber||0,api_raig:eq.stats.torpedo||0,api_tyku:eq.stats.antiAir||0};
  });
  store.const.$equips[1999]={api_id:1999,api_name:'深海対空レーダ―',api_type:[0,0,12,11],api_baku:0,api_raig:0,api_tyku:6};
  store.airbaseSync={complete:true};
  store.info.airbase=[1,2].map(rid=>({api_area_id:6,api_rid:rid,api_action_kind:1,api_distance:{api_base:8,api_bonus:0},
    api_plane_info:[0,1,2,3].map(i=>{
      const id=100+rid*10+i,type=i===3?48:47;
      store.info.equips[id]={api_id:id,api_slotitem_id:id,api_level:0,api_alv:7};
      store.const.$equips[id]={api_id:id,api_name:'测试飞机'+id,api_type:[0,0,type,type],api_distance:8,api_tyku:type===47?3:10,
        api_houk:0,api_raig:type===47?12:0,api_baku:10,api_tais:0,api_saku:8};
      return {api_squadron_id:i+1,api_slotid:id,api_count:18,api_max_count:18,api_state:1};
    })}));
  const landBases=require('../../src/recommendation/land_base').sourceBases(store,area);
  landBases.forEach(base=>base.targets=['M','M']);
  const report=W.inspect(new Controller({getStore:()=>store}),store,slots,{kind:'normal',fleet:1,area,target:'boss',phase:'',missionId:1,revision:0});
  return {store,option,report,landBases};
};
