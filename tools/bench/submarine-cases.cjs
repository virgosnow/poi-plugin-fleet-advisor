'use strict';
// No account input. Fleet panels are synthetic, but paths, observed formation
// distributions, ASW readings and aircraft losses come from the route planner.
const {inventory}=require('./benchmark-normal-synthetic.cjs');
const {evaluateNormalRoute}=require('../../src/domain/routes/normal_routes');
const plans=require('../../src/domain/routes/route_plans');
const {profileForRoute}=require('../../src/domain/routes/sortie_profile');
const {evaluateRoute}=require('../../src/domain/combat/route_estimate');
const {prepareBattle}=require('../../src/domain/combat/combat_battle');
const {formationRecords}=require('../../src/domain/combat/combat_encounters');
const pair=x=>[x,x];
const ss=[13,58,58],ssv=[14,58,58],tender=[20,25,25,164],cl=[3,50,50,25,25];
const cv=[11,52,57,22,54],clt=[4,58,58,41];
function fixture(area,guide,fits){
  const store=inventory(file=>require('../../'+file));
  const {info,const:masters}=store,ships=fits.map(([type,...gear],i)=>{
    const id=i+1,sub=type===13||type===14;
    const [hp,armor,fire,torpedo,los,capacity]=({
      13:[18,21,12,89,32,[0,0]],14:[20,23,14,91,39,[2,2]],20:[43,42,29,0,60,[2,3,3]],
      3:[51,73,78,87,74,[0,0,2,2]],4:[44,64,65,136,54,[0,0,0]],11:[83,84,65,0,96,[34,24,12,9]]
    })[type];
    const speed=sub||type===20?5:10,fuel=sub?10:60,ammo=sub?20:60,aa=sub?0:62;
    const slots=gear.map((item,k)=>{
      const key=3000+i*10+k;
      info.equips[key]={api_id:key,api_slotitem_id:item,api_level:0,...(capacity[k]?{api_alv:7}:{})};
      return key;
    });
    masters.$shipTypes[type]??={api_equip_type:Object.fromEntries((type===13?[5]:type===14?[5,11,45]:[10,45]).map(t=>[t,1]))};
    Object.assign(masters.$ships[id],{api_name:`合成${type}型${id}改`,api_stype:type,api_ctype:0,api_soku:speed,
      api_leng:sub?1:2,api_slot_num:gear.length,api_maxeq:capacity.slice(),api_fuel_max:fuel,api_bull_max:ammo,
      api_houg:pair(fire),api_raig:pair(torpedo),api_tyku:pair(aa),api_souk:pair(armor)});
    Object.assign(info.ships[id],{api_cond:[53,19,28,32,49,54][i],api_lv:98,api_soku:speed,api_fuel:fuel,api_bull:ammo,
      api_maxhp:hp,api_nowhp:hp,api_slot:slots.slice(),api_onslot:capacity.slice(),api_soukou:pair(armor),
      api_karyoku:pair(fire),api_raisou:pair(torpedo),api_taisen:pair(type===3||type===4?72:0),
      api_taiku:pair(aa),api_sakuteki:pair(los),api_kaihi:pair(sub?52:76),api_lucky:pair(30)});
    // Panel stats for currently worn equipment, as in a normal store.
    for(const [key,stat] of [['karyoku','houg'],['raisou','raig'],['taisen','tais'],['taiku','tyku'],['sakuteki','saku']])
      info.ships[id]['api_'+key][0]+=gear.reduce((sum,g)=>sum+masters.$equips[g]['api_'+stat],0);
    return {id,slots,ex:-1};
  });
  const scheme={fleet:1,ships},route=evaluateNormalRoute(store,{area,scheme});
  const option=plans.recommendedOptions(area).find(o=>o.id===guide);
  if(!plans.fleetRequirementAssessment(route,option).eligible)throw Error(`${guide}: invalid fleet`);
  // The 2-3 path is conditional; no claim about the chance of reaching it.
  const paths=plans.fleetPaths(route,option).filter(nodes=>nodes.join('')===option.nodes.join(''));
  if(paths.length!==1)throw Error(`${guide}: path not reachable`);
  const profile=profileForRoute(area,route,paths);
  return {name:guide,store,scheme,profile:{...profile,selectedPathsVerified:true},options:{route}};
}
function submarineRoutes(){
  return [fixture('2-3','2-3-submarines',[ss,ssv,ss,ssv,ss,ssv]),
    fixture('6-1','6-1-06',[tender,cv,cl,ss,ssv,ss]),
    fixture('6-1','6-1-01',[tender,ss,[14,26,58],ss,ssv,cl]),
    fixture('6-1','6-1-07',[cv,cl,clt,ss,ssv,ss]),
    fixture('6-1','6-1-05',[tender,cl,clt,ss,ssv,ss])];
}
function submarineContexts(){
  return submarineRoutes().map(({name,store,scheme,profile,options})=>{
    const series={runs:new Map(),includeThreats:false},seed=0x9e3779b1;
    const js=evaluateRoute(store,scheme,profile,{...options,seed,now:()=>0,samples:64,recordNodeVictories:true},series);
    if(js.status!=='estimated'||!series.runs.has(profile))throw Error(`${name}: ${js.reasons?.join('; ')}`);
    return {name,js,seed,context:series.runs.get(profile)};
  });
}
function submarineCases(routes=submarineContexts()){
  const rows=routes.flatMap(({name,context})=>context.steps.map(({id,prep,alternatives})=>({
    name:`${name}-${id}`,prepared:alternatives[0]?.prep??prep,
    options:{conditions:[19,19,20,29,33,53],fuelByShip:[1,.5,.2,.9,.8,.4],ammoByShip:[1,.5,.3,.9,.8,.4],engagement:.8}
  })));
  const formation=formationRecords(require('../../data/sortie/encounters/2-3.json').nodes.F).formations.at(-1);
  // Same real destroyer reading, but start at night to distinguish a full
  // depth attack from the follow-up's scratch-only object.
  const prepared=prepareBattle(routes[0].context.fleet,formation.ships,{kind:'nightBattle',hitModel:'route',
    area:'2-3',nodeId:'F',enemyFormation:formation.formation[0]});
  rows.push({name:'2-3-opening-night-reference',prepared,options:{conditions:[19,19,53,29,31,49]}});
  return rows;
}
module.exports={submarineCases,submarineContexts,submarineRoutes};
