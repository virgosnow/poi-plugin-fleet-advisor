'use strict';
const makeStore=require('../../tests/helpers/workbench_fixture');
const {evaluateNormalRoute}=require('../../src/domain/routes/normal_routes');
const plans=require('../../src/domain/routes/route_plans');
const {profileForRoute}=require('../../src/domain/routes/sortie_profile');

function equipment(store){
  const masters=store.const.$equips;
  for(const [id,name,type,icon,stats] of [
    [2,'12.7cm連装砲',1,1,{api_houg:2,api_leng:1}],
    [47,'三式水中探信儀',14,18,{api_tais:10,api_houm:2}],
    [45,'三式爆雷投射機',15,17,{api_tais:8}],
    [22,'試製烈風 後期型',6,6,{api_tyku:10}],
    [57,'彗星一二型甲',7,7,{api_baku:10,api_tais:3,api_saku:1}],
    [52,'流星改',8,8,{api_raig:13,api_tais:5,api_saku:3}]
  ])masters[id]={api_id:id,api_name:name,api_type:[0,0,type,icon],api_houg:0,api_souk:0,api_houk:0,
    api_houm:0,api_tyku:0,api_saku:0,api_baku:0,api_raig:0,api_tais:0,api_leng:0,...stats};
  // Resolve the real 3-1 scout, carrier and radar slots before route preflight.
  for(const [i,item] of require('../../data/sortie/enemy_equipment.json').equipment.entries()){
    if(!['abyss_rplane','abyss_fighter_m2','abyss_dbomber_m2','abyss_tbomber_m2','sradar_m1'].includes(item.anchor))continue;
    const id=1501+i,{name,equipmentTypeId,iconType,stats}=item;
    masters[id]={api_id:id,api_name:name.replace('ダー','ダ―'),api_type:[0,0,equipmentTypeId,iconType],
      api_baku:stats.bomber||0,api_raig:stats.torpedo||0,api_tyku:stats.antiAir||0};
  }
}

const pair=n=>[n,n];
function scenario(name,area,path,fits,guide){
  const store=makeStore();
  equipment(store);
  const ships=fits.map(({type,hp,armor,fire,torpedo,asw,level,evasion,gear,planes=gear.map(()=>0)},i)=>{
    const id=i+1,ship=store.info.ships[id],master=store.const.$ships[id];
    const slots=gear.map((item,j)=>{
      if(!item)return -1;
      const slot=id*100+j;
      store.info.equips[slot]={api_id:slot,api_slotitem_id:item,api_level:0,...(planes[j]?{api_alv:7}:{})};
      return slot;
    });
    const allowed={1:[14,15],2:[1],3:[1],7:[6,7,8]}[type];
    store.const.$shipTypes[type]={api_equip_type:Object.fromEntries(allowed.map(t=>[t,1]))};
    const speed=type===1?5:10,fuel=({1:10,2:15,3:25,7:45})[type],ammo=({1:10,2:20,3:30,7:40})[type];
    Object.assign(master,{api_stype:type,api_ctype:0,api_aftershipid:'0',api_soku:speed,api_leng:type<=2?1:2,
      api_slot_num:slots.length,api_maxeq:planes.slice(),api_fuel_max:fuel,api_bull_max:ammo,
      api_houg:pair(fire),api_raig:pair(torpedo),api_souk:pair(armor),api_tyku:pair(40)});
    const panel=(base,key)=>pair(gear.reduce((n,item)=>n+(item?store.const.$equips[item][key]:0),base));
    Object.assign(ship,{api_lv:level,api_soku:speed,api_maxhp:hp,api_nowhp:hp,api_fuel:fuel,api_bull:ammo,
      api_slot:slots.slice(),api_onslot:planes.slice(),api_kyouka:[0,0,0,0,0],api_soukou:pair(armor),
      api_karyoku:panel(fire,'api_houg'),api_raisou:pair(torpedo),api_taisen:panel(asw,'api_tais'),
      api_taiku:panel(40,'api_tyku'),api_kaihi:pair(evasion),api_lucky:[18,50]});
    return {id,slots,ex:-1};
  });
  const scheme={fleet:1,ships},route=evaluateNormalRoute(store,{area,scheme});
  const option=guide?plans.recommendedOptions(area).find(row=>row.id===guide):{nodes:[...path]};
  if(!option||guide&&!plans.fleetRequirementAssessment(route,option).eligible)throw Error(`${name}: fleet does not match ${guide}`);
  const paths=plans.fleetPaths(route,option),profile=profileForRoute(area,route,paths);
  if(paths.length!==1||profile.routePaths?.length!==1||profile.routePaths[0].nodes.join('')!==path)
    throw Error(`${name}: expected one reachable ${path} path`);
  return {name,store,scheme,profile:{...profile,selectedPathsVerified:true},options:{route}};
}

const dd={type:2,hp:16,armor:7,fire:12,torpedo:38,asw:32,level:20,evasion:40,gear:[2,2]};
const escort={...dd,hp:32,armor:48,fire:61,torpedo:84,level:92,evasion:82};
const cl={...escort,type:3,hp:48,armor:68,fire:73};
const cvl={...escort,type:7,hp:58,armor:65,fire:53,torpedo:0,gear:[52,57,22,22],planes:[24,18,12,6]};
function carrierEscort(name,last){
  return scenario(name,'3-1','CFG',[cvl,cl,escort,escort,escort,last],'3-1-06');
}

function routeCandidates(n=64){
  if(!Number.isInteger(n)||n<1||n>64)throw RangeError('Expected 1–64 route candidates');
  const panels=new Set();
  return Array.from({length:n},(_,i)=>{
    const last={...escort,fire:54+(i%8),torpedo:77+Math.floor(i/8)};
    const row=carrierEscort(`3-1-cvl-escort-${i+1}`,last);
    const ship=row.store.info.ships[row.scheme.ships[5].id];
    panels.add(`${ship.api_karyoku[0]}/${ship.api_raisou[0]}`);
    if(panels.size!==i+1)throw Error(`${row.name}: duplicate escort stats`);
    return row;
  });
}

function routeCases(){
  const de={type:1,hp:18,armor:18,fire:25,torpedo:0,asw:56,level:48,evasion:54,gear:[47,45]};
  const patrol={...de,asw:36,level:24,gear:[47,0]};
  const sonar={...de,gear:[47,0]};
  return [
    // Conditional on A -> C; both fleets can divert to B. A solo DD cannot
    // clear the four-ship reference at C (at most three separate targets).
    scenario('1-1-solo-dd','1-1','AC',[dd]),
    scenario('1-1-pair-dd','1-1','AC',[dd,dd],'1-1-05'),
    // Four DDs would go via F/G instead of E. Vary opening ASW on the DE route.
    scenario('1-5-mixed-de','1-5','ADEJ',[de,de,patrol,patrol],'1-5-01'),
    scenario('1-5-sonar-de','1-5','ADEJ',[sonar,sonar,sonar,sonar],'1-5-01'),
    carrierEscort('3-1-cvl-escort',escort)
  ];
}
module.exports={routeCases,routeCandidates};
