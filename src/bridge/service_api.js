'use strict';
const toolValidation=require('./tool_validation');
// Shared bridge API surface: the tool dispatch table and the public error
// mapping live here so http_server (HTTP server) and mcp_http (MCP protocol)
// can both depend on them without a module cycle.
const METHODS=Object.freeze({
  fleet_advisor_get_status:(service)=>service.getStatus(),
  fleet_advisor_get_contract:(service)=>service.getContract(),
  fleet_advisor_create_snapshot:(service)=>service.createSnapshot(),
  fleet_advisor_query_battle_history:(service,args)=>service.queryBattleHistory(args),
  fleet_advisor_query_saury_history:(service,args)=>service.querySauryHistory(args),
  fleet_advisor_query_battle_events:(service,args)=>service.queryBattleEvents(args),
  fleet_advisor_query_useitems:(service,args)=>service.queryUseitems(args),
  fleet_advisor_query_quests:(service,args)=>service.queryQuests(args),
  fleet_advisor_evaluate_quest_fleet:(service,args)=>service.evaluateQuestFleet(args),
  fleet_advisor_query_fleets:(service,args)=>service.queryFleets(args),
  fleet_advisor_query_fleet_presets:(service,args)=>service.queryFleetPresets(args),
  fleet_advisor_query_fleet_status:(service,args)=>service.queryFleetStatus(args),
  fleet_advisor_query_ships:(service,args)=>service.queryShips(args),
  fleet_advisor_query_equipment:(service,args)=>service.queryEquipment(args),
  fleet_advisor_query_equipment_options:(service,args)=>service.queryEquipmentOptions(args),
  fleet_advisor_evaluate_fleet:(service,args)=>service.evaluateFleet(args),
  fleet_advisor_query_practice_opponents:(service,args)=>service.queryPracticeOpponents(args),
  fleet_advisor_simulate_practice_combat:(service,args)=>service.simulatePracticeCombat(args),
  fleet_advisor_recommend_practice_fleet:(service,args)=>service.recommendPracticeOpponent(args),
  fleet_advisor_query_expeditions:(service,args)=>service.listExpeditions(args),
  fleet_advisor_evaluate_expedition:(service,args)=>service.evaluateExpedition(args),
  fleet_advisor_recommend_expedition_fleet:(service,args)=>service.recommendExpeditionFleet({...args,goal:args.goal??'great'}),
  fleet_advisor_recommend_expedition_equipment:(service,args)=>service.recommendExpeditionEquipment({...args,goal:args.goal??'great'}),
  fleet_advisor_query_land_bases:(service,args)=>service.queryLandBases(args),
  fleet_advisor_recommend_land_bases:(service,args)=>service.recommendLandBases(args),
  fleet_advisor_simulate_normal_combat:(service,args)=>service.simulateNormalCombat(args),
  fleet_advisor_query_normal_maps:(service,args)=>service.listNormalMaps(args),
  fleet_advisor_query_normal_map:(service,args)=>service.queryNormalMap(args),
  fleet_advisor_evaluate_normal_route:(service,args)=>service.evaluateNormalRoute(args),
  fleet_advisor_recommend_normal_fleet:(service,args)=>service.recommendNormalWithCombat({...args,airGoal:args.airGoal??'superiority'}),
  fleet_advisor_recommend_normal_equipment:(service,args)=>service.recommendNormalRefit(args)
});
const RETRYABLE=new Set(['PLUGIN_OFFLINE','STORE_NOT_READY','SNAPSHOT_EXPIRED','BUSY']);
const NEXT_ACTION={PLUGIN_OFFLINE:'启动 poi 并启用舰队参谋',STORE_NOT_READY:'等待游戏数据加载后重新建立快照',
  SNAPSHOT_EXPIRED:'重新建立快照',BUSY:'等待当前计算完成',PERMISSION_DENIED:'由用户在插件面板开启 MCP 接入',
  INVALID_SCHEME:'按合同 schemeSchema 修正方案结构'};
const publicError=reason=>{
  const code=reason?.code||'INTERNAL_ERROR';
  return {code,message:reason?.message||'请求失败',details:reason?.details||null,
    retryable:RETRYABLE.has(code),nextAction:NEXT_ACTION[code]||null};
};
function invokeTool(service,name,args){
  toolValidation.validateToolArguments(name,args);
  return METHODS[name](service,args);
}
module.exports={METHODS,publicError,invokeTool};
