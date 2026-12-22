'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {BattleRecorder,historicalRecord}=require('../../src/infrastructure/sync/battle_recorder');

const path=api=>api==='port'?'/kcsapi/api_port/port':'/kcsapi/api_req_'+api;
const posted='api_maparea_id=6&api_mapinfo_no=5&api_deck_id=1&api_token=secret';
const item={api_id:33,api_slotitem_id:19,api_level:6,api_alv:7,api_name:'secret'};
const ship={api_id:11,api_ship_id:5,api_lv:100,api_nowhp:33,api_maxhp:35,api_cond:62,api_fuel:31,api_bull:32,
  api_slot:[33,-1],api_onslot:[8,0],api_slot_ex:34,api_member_id:'secret',api_token:'secret'};
const shell={api_at_list:[0,0],api_at_eflag:[0,1],api_df_list:[[0,0],[0]],api_damage:[[2.9,3],[9]],
  api_cl_list:[[1,2],[1]],api_sp_list:[2,0],extra:'secret'};
const day={api_deck_id:1,api_ship_ke:[1501],api_ship_lv:[45],api_e_nowhps:[40],api_e_maxhps:[40],api_f_nowhps:[33],
  api_f_maxhps:[35],api_smoke_type:2,api_search:[1,3],api_formation:[1,2,3],api_hougeki1:shell,api_enemy_info:{api_deck_name:'secret'}};
const result={api_win_rank:'S',api_mvp:1,api_get_ship:{api_ship_id:70,api_ship_name:'secret'},api_get_ship_exp:[-1,350],
  api_get_exp:42,api_get_base_exp:25,api_enemy_info:{api_user_id:606060,api_deck_name:'secret'}};
function fixture(options={}){
  const store={info:{basic:{api_member_id:606060},ships:{11:structuredClone(ship)},equips:{33:item,34:{...item,api_id:34}},
    fleets:[{api_ship:[11,-1],api_name:'secret'},{api_ship:[]}]}};
  const saved=[];
  const recorder=new BattleRecorder({now:()=>9000,save:(state,record)=>{assert.equal(state,store);saved.push(record);},...options});
  const request=(body=posted,time=1,api='map/start')=>recorder.observeRequest({path:path(api),body,time},store);
  const send=(api,body={},time,postBody)=>recorder.observe({path:path(api),body,time,postBody},store);
  const start=(time=2)=>send('map/start',{api_no:3,api_bosscell_no:13},time,posted);
  return {recorder,request,send,start,saved,store};
}
function safe(...objects){
  assert.doesNotMatch(JSON.stringify(objects),/secret|606060|api_|poi_path|postBody|opponent|nickname/);
}
function imported(extra={}){
  return {type:'Boss',time:3,map:[6,5,13],desc:'secret',fleet:{main:[{...ship,poi_slot:[item,null],poi_slot_ex:{...item,api_id:34}}]},
    packet:[{poi_path:path('sortie/battle'),poi_time:4,...day},{poi_path:path('sortie/battleresult'),poi_time:6,...result}],...extra};
}

test('request freezes prediction and fleet; node results checkpoint a detached route until port',()=>{
  const calls=[],forecast={target:'M',runs:[12]};
  const {request,start,store,send,saved,recorder}=fixture({forecast:(state,args)=>{
    assert.equal(state,store);calls.push(args);return {match:'manual',reason:'exact',forecast};
  }});
  request();request();safe(recorder);assert.equal(saved.length,0);
  store.info.ships[11].api_nowhp=5;forecast.runs[0]=99;
  start();start();send('map/next',{api_no:13,api_event_id:5},3);send('map/next',{api_no:13},3);
  send('sortie/battle?token=secret',{api_result:1,api_data:day},4);send('sortie/battle',day,4);
  send('battle_midnight/battle',{api_hougeki:shell},5);
  store.battle={result:{time:4,valid:true,map:65,mapCell:13,rank:'S',deckHp:[15],enemyHp:[0],enemy:'secret'}};
  send('sortie/battleresult',result,6);send('sortie/battleresult',result,7);
  assert.deepEqual(calls,[{area:'6-5',fleet:1,at:1}]);assert.equal(saved.length,1);
  const [checkpoint]=saved,[travel,boss]=checkpoint.nodes;
  assert.equal(checkpoint.source,'live');assert.equal(checkpoint.partial,true);assert.equal(checkpoint.at,1);
  assert.deepEqual([checkpoint.match,checkpoint.reason,checkpoint.forecast.runs],['manual','exact',[12]]);
  assert.equal(checkpoint.ships[0].hp,33);assert.equal(checkpoint.ships[0].slots[1],null);
  assert.deepEqual(checkpoint.ships[0].slots[0],{id:33,masterId:19,stars:6,alv:7,planes:8});
  assert.equal(checkpoint.ships[0].ex.id,34);assert.equal(travel.rank,null);assert.deepEqual(travel.phases,[]);
  assert.deepEqual([boss.boss,boss.eventId,boss.bossCell,boss.cell,boss.node,boss.at,boss.endAt],[true,5,13,13,'M',4,6]);
  assert.deepEqual(boss.phases,['day','night']);assert.equal(boss.attacks.length,6);assert.equal(boss.smoke,2);
  assert.deepEqual(boss.formation,[1,2,3]);assert.deepEqual(boss.hpAfter,[15]);assert.deepEqual(boss.enemyHpAfter,[0]);
  assert.equal(boss.hpSource,'poi_simulation');assert.equal(boss.enemyHpSource,'poi_simulation');
  assert.equal(boss.rank,'S');assert.equal(boss.mvp,1);assert.equal(boss.dropShipId,70);assert.deepEqual(boss.shipExp,[350]);
  assert.equal(boss.fingerprint,historicalRecord(imported()).nodes[0].fingerprint);
  boss.rank='D';checkpoint.forecast.runs[0]=0;
  send('map/next',{api_no:5},8);send('sortie/battleresult',result,6); // delayed duplicate
  send('sortie/ld_airbattle',day,9);send('sortie/battleresult',result,10);
  send('port',{api_basic:{api_member_id:606060},api_ship:[{...ship,api_id:606060},{...ship,api_nowhp:19}]},11);
  send('port',{},12);send('sortie/battleresult',result,13);
  assert.equal(checkpoint.nodes.length,2);assert.equal(saved.length,3);
  assert.deepEqual(saved.map(r=>r.partial),[true,true,false]);assert(saved.every(r=>r.id===checkpoint.id));
  const final=saved.at(-1);assert.equal(final.nodes[1].rank,'S');assert.equal(final.forecast.runs[0],12);
  assert.equal(final.nodes[2].hpSource,'damage_estimate');assert.equal(final.endAt,11);assert.equal(final.responseOnly,false);
  assert.deepEqual(final.returnShips,[{id:11,hp:19,cond:62,fuel:31,ammo:32,planes:[8,0]}]);safe(recorder,saved);
});

test('failed starts discard pending data; response-only matching uses start time, never a later result',()=>{
  const cutoffs=[],f=fixture({forecast:(_,args)=>{cutoffs.push(args.at);return {match:'applied',forecast:{target:'M'}};}});
  f.request();f.send('map/start',{api_result:0,api_data:{api_no:4}},2);assert.equal(f.saved.length,0);
  f.start(10);f.send('port',{},11);
  f.send('map/start',{api_no:3},undefined,posted);f.send('port');
  f.request(posted,20);f.send('map/start',{api_no:1,api_maparea_id:1,api_mapinfo_no:2},21,{api_deck_id:1});f.send('port');
  assert.deepEqual(cutoffs,[1,10,20]);assert.deepEqual(f.saved.map(r=>r.match),['applied','none','none']);
  assert.equal(f.saved[2].area,'1-2');assert.equal(f.saved[2].forecast,null);
  const late=fixture({forecast:()=>({match:'manual',forecast:{at:50}})});
  late.start(40);late.send('port',{},55);assert.equal(late.saved[0].match,'none');assert.equal(late.saved[0].forecast,null);
});

test('old and list-item torpedoes, ASW, raids, jet, land bases and gun support preserve attribution',()=>{
  const f=fixture();f.start();
  const air={api_stage1:{api_f_count:21,api_e_count:22,api_f_lostcount:1,api_e_lostcount:3,api_disp_seiku:0,api_touch_plane:[-1,23]},
    api_stage2:{api_air_fire:{api_kind:4,api_idx:0}},api_stage3:{api_edam:[2],api_ecl_flag:[1],api_ebak_flag:[1],api_fdam:[0],api_frai_flag:[1]}};
  const opening={api_frai_list_items:[[0,0],null],api_fydam_list_items:[[2,4],null],api_fcl_list_items:[[1,2],null],
    api_erai_list_items:[[0]],api_eydam_list_items:[[0]],api_ecl_list_items:[[0]]};
  const closing={api_frai:[0,-1],api_fydam:[2,0],api_fcl:[1,0],api_erai:[0],api_eydam:[2],api_ecl:[1]};
  f.send('sortie/airbattle',{...day,api_kouku:air,api_kouku2:air,api_injection_kouku:air,api_air_base_attack:[air,air],
    api_support_flag:2,api_support_info:{api_support_hourai:{api_damage:[3],api_cl_list:[1]}},
    api_opening_taisen:shell,api_opening_atack:opening,api_raigeki:closing},3);
  f.send('sortie/battleresult',result,4);
  const [node]=f.saved[0].nodes,select=phase=>node.attacks.filter(a=>a.phase===phase);
  assert.equal(node.airState,0);assert.equal(node.airBaseWaves,2);assert.equal(node.support,2);
  assert.deepEqual(node.aircraft[0].stage1,{own:21,enemy:22,ownLost:1,enemyLost:3});assert.equal(node.aircraft[0].ship,1);
  assert.deepEqual(select('air').map(a=>a.hit),[2,0,2,0]);assert.equal(select('support')[0].attacker,null);
  assert.deepEqual(select('openingTorpedo').map(a=>[a.side,a.attacker,a.target,a.hit,a.damage]),
    [['own',1,1,1,2],['own',1,1,2,4],['enemy',1,1,0,0]]);
  assert.deepEqual(select('torpedo').map(a=>a.damage),[2,2]);assert.deepEqual(select('openingAsw').map(a=>a.damage),[2,3,9]);
  assert.deepEqual(node.hpAfter,[13]);assert.deepEqual(node.enemyHpAfter,[9]);assert.equal(node.hpSource,'damage_estimate');
  safe(f.recorder,f.saved);
});

test('opening night, combined escorts and night-to-day preserve order, support and escort MVP',()=>{
  const f=fixture();f.store.sortie={combinedFlag:2};f.store.info.fleets[1].api_ship=[11];f.start();
  f.send('combined_battle/sp_midnight',{...day,api_ship_ke_combined:[1731],api_f_nowhps_combined:[10],api_e_nowhps_combined:[12],
    api_hougeki1:null,api_active_deck:[2,2],api_hougeki:shell,api_n_support_flag:1,
    api_n_support_info:{api_support_airatack:{api_stage3:{api_edam:[2]}}}},3);
  f.send('combined_battle/battleresult',{...result,api_mvp_combined:2,api_get_ship_exp_combined:[-1,15]},4);
  f.send('map/next',{api_no:4});f.send('combined_battle/ec_night_to_day',{api_n_hougeki1:shell,api_hougeki2:shell},5);
  f.send('combined_battle/battleresult',result,6);f.send('port');
  const run=f.saved.at(-1),[one,two]=run.nodes;
  assert.equal(run.escortShips.length,1);assert.equal(run.partial,false);assert.equal(one.support,1);
  assert.equal(one.combined,true);assert.equal(one.escortMvp,2);assert.deepEqual(one.escortExp,[15]);
  assert.equal(one.attacks[0].phase,'supportAir');assert.deepEqual(one.enemyIds,[1501,1731]);
  assert.equal(one.attacks[1].target,7);assert.equal(one.attacks[1].attacker,7);
  assert.deepEqual(two.phases,['night_to_day']);assert.deepEqual(two.attacks.map(a=>a.phase),['night','night','night','shelling','shelling','shelling']);
});

test('practice is independent, final on result, never identifies opponents or records sortie drops',()=>{
  const f=fixture({forecast:()=>assert.fail('practice must not consume sortie predictions')});
  f.request({api_deck_id:1,api_enemy_id:606060},1,'practice/battle');
  f.send('practice/battle',{...day,api_nickname:'secret'},2);f.send('practice/battle',day,2);
  f.send('practice/midnight_battle',{api_hougeki:shell},3);f.send('practice/battle_result',result,4);
  f.send('practice/battle_result',result,4);f.send('port');assert.equal(f.saved.length,1);
  const [run]=f.saved;assert.equal(run.partial,false);assert.equal(run.mode,'practice');assert.equal(run.area,null);
  assert.equal(run.nodes[0].cell,null);assert.equal(run.nodes[0].dropShipId,null);assert.equal(run.nodes[0].rank,'S');safe(f.saved,f.recorder);
});

test('interruptions are partial, session changes and disposal discard without reissuing writes',()=>{
  const f=fixture();f.start();f.send('sortie/battle',day,3);f.start(4);assert.equal(f.saved.length,1);
  assert.equal(f.saved[0].partial,true);assert.equal(f.saved[0].nodes[0].rank,null);
  f.send('sortie/battle',day,5);f.send('sortie/battleresult',result,6);assert.notEqual(f.saved[0].id,f.saved[1].id);
  f.recorder.resetSession();f.send('port');f.request();f.recorder.resetSession();f.send('port');
  f.start();f.send('battle_midnight/battle',{},9);f.recorder.dispose();f.send('port');f.start(20);f.send('port');
  assert.equal(f.saved.length,2);
  const broken=fixture({save:()=>{throw Error('save failed');}});broken.start();
  assert.throws(()=>broken.send('sortie/battleresult',result),/save failed/);assert.doesNotThrow(()=>broken.send('port'));
});

test('late attachment, invalid ranks and missing phases are not promoted into complete battles',()=>{
  const f=fixture();f.store.sortie={sortieMapId:'65',currentNode:3,sortieStatus:[true]};
  f.send('sortie/battleresult',{api_win_rank:'secret',api_mvp:606060});f.send('port');
  const run=f.saved.at(-1);assert.equal(run.area,'6-5');assert.equal(run.partial,true);assert.equal(run.nodes[0].rank,null);
  assert.equal(run.nodes[0].fingerprint,null);assert.equal(run.nodes[0].mvp,null);safe(f.saved);
});

test('failed, unrelated or malformed observations cannot add attacks or complete skipped battle cells',()=>{
  const f=fixture();f.send('map/start',{api_no:1,api_event_id:4},1,posted);
  f.send('sortie/battle',{api_result:0,api_data:day},2);f.send('sortie/battle',{api_result:1,api_data:null},3);
  f.send('practice/get_enemyinfo',{api_nickname:'secret'});f.send('map/next',{api_no:4,api_event_id:5},4);
  f.send('sortie/ld_shooting',{...day,api_hougeki1:{...shell,api_damage:[['secret',4],[Infinity]],api_si_list:[['secret',3]]},
    api_air_base_attack:[{api_squadron_plane:[{api_mst_id:17,api_count:6,api_name:'secret'}]}]},5);
  f.send('sortie/battleresult',result,6);f.send('port',{},7);
  const final=f.saved.at(-1),[skipped,node]=final.nodes;
  assert.equal(final.partial,true);assert.equal(final.responseOnly,true);assert.deepEqual(skipped.phases,[]);
  assert.equal(node.attacks.length,1);assert.deepEqual(node.attacks[0].items,[null,3]);
  assert.deepEqual(node.aircraft[0].squadrons,[{masterId:17,planes:6}]);safe(f.saved,f.recorder);
});

test('normal cell tables are disjoint, cover all bosses, and resolve alternate 5-5 segments consistently',()=>{
  const saury=require('../../data/saury_cell_routes.json'),extra=require('../../data/battle_cell_routes.json');
  const tables={...saury,...extra};assert.equal(Object.keys(tables).length,37);
  assert(Object.keys(extra).every(area=>!Object.hasOwn(saury,area)));
  for(const [area,table] of Object.entries(tables)){
    const {bossNodes}=require(`../../data/normal_routes/${area}.json`);
    assert(bossNodes.every(node=>Object.values(table).includes(node)),area);
  }
  const f=fixture();f.send('map/start',{api_no:20,api_bosscell_no:28},1,{api_maparea_id:5,api_mapinfo_no:5,api_deck_id:1});
  f.send('map/next',{api_no:27},2);f.send('map/next',{api_no:28},3);f.send('sortie/battle',day,4);f.send('sortie/battleresult',result,6);
  assert.deepEqual(f.saved[0].nodes.map(n=>[n.node,n.boss]),[['H',false],['P',false],['S',true]]);
  for(const cell of [16,26,27])assert.equal(historicalRecord(imported({type:'Normal',map:[5,5,cell]})).nodes[0].node,'P');
  for(const cell of [19,28])assert.equal(historicalRecord(imported({map:[5,5,cell]})).nodes[0].node,'S');
  assert.equal(historicalRecord(imported({map:[45,1,1]})).nodes[0].node,null);
});

test('battle-detail imports use the first battle timestamp, deterministic identity, and no raw fields',()=>{
  const input=imported();input.packet.unshift({poi_path:path('practice/get_enemyinfo'),poi_time:1,api_nickname:'secret'});
  const record=historicalRecord(input);assert.deepEqual(record,historicalRecord(input));assert.equal(record.source,'import');
  assert.equal(record.match,'none');assert.equal(record.forecast,null);assert.equal(record.fleet,1);assert.equal(record.at,4);
  assert.equal(record.endAt,6);assert.equal(record.nodes[0].boss,true);assert.equal(record.ships[0].slots[0].planes,8);
  assert.equal(record.ships[0].ex.id,34);assert.deepEqual(record.nodes[0].hpAfter,[24]);safe(record);
  for(const type of ['Practice','Pratice']){
    const practice=historicalRecord(imported({type,map:[],desc:'secret',packet:[{poi_path:path('practice/battle'),...day},
      {poi_path:path('practice/battle_result'),...result}]}));
    assert.equal(practice.mode,'practice');assert.equal(practice.area,null);assert.equal(practice.nodes[0].dropShipId,null);safe(practice);
  }
  for(const value of [null,{},imported({map:[]}),imported({packet:[]}),imported({packet:[null]}),imported({type:'secret'}),
    imported({packet:[{poi_path:path('sortie/battleresult'),...result}]}),imported({packet:[{poi_path:path('sortie/battle'),...day}]})])
    assert.equal(historicalRecord(value),null);
});
