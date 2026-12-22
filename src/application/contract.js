'use strict';
const {TTL_MS,SHIP_SORTS,EQUIPMENT_SORTS,SHIP_FIELDS,EQUIPMENT_FIELDS}=require('./snapshots');

const positiveId={type:'integer',minimum:1};
const equipmentSpec={oneOf:[positiveId,{type:'integer',const:-1},{type:'string',minLength:1},
  {type:'null'},{type:'object',required:['name'],properties:{name:{type:'string',minLength:1},
    star:{type:'integer',minimum:0,maximum:10},alv:{type:'integer',minimum:0,maximum:7}},additionalProperties:false}]};
const shipObject={type:'object',properties:{id:positiveId,name:{type:'string',minLength:1},
  slots:{type:'array',maxItems:5,items:equipmentSpec},ex:equipmentSpec},
  anyOf:[{required:['id']},{required:['name']}],additionalProperties:false};
const schemeSchema={type:'object',required:['fleet','ships'],properties:{
  fleet:{type:'integer',minimum:1,maximum:4},ships:{type:'array',minItems:1,maxItems:6,
    items:{oneOf:[positiveId,{type:'string',minLength:1},shipObject]}},
  name:{type:'string'},format:{type:'string'},note:{type:'string'}},additionalProperties:false};

function contract(){return {
  version:'2',name:'Fleet Advisor',transport:{type:'streamable-http',endpoint:'/mcp',authentication:'none; connect using the HTTP URL only',
    scope:'127.0.0.1 only; no browser Origin; no stdio or legacy /v1/tool endpoint'},
  schemeSchema,
  example:{fleet:2,ships:[{id:1234,slots:[20101,20102,-1],ex:20103},{id:5678}]},
  semantics:{ships:'COMPLETE target fleet in final order, maximum 6. Not an incremental patch.',
    slots:'Omitted: keep observed equipment. Present: complete normal-slot target; omitted trailing slots are emptied. Zero-based slots, maximum 5.',
    ex:'Omitted: keep expansion equipment. -1/null/empty: remove equipment. Expansion must already be open.',
    id:'Owned INSTANCE IDs for ships and equipment; masterId is a catalog identifier and cannot select an instance.',
    name:'Names allow simplified/traditional matching but can be ambiguous. Prefer instance IDs returned by queries.',
    borrowedEquipment:'A recommendation may identify equipment currently worn by another ship.',
    source:'Use an inline scheme where requested. Optional-source evaluations use the observed fleet when scheme is absent.',
    presets:'Game presets contain ship membership only; query_fleet_status uses their current observed equipment.',
    execution:'MCP exposes no game execution, local scheme storage, or cancellation tools.'},
  workflow:{observe:['fleet_advisor_get_status','fleet_advisor_create_snapshot','fleet_advisor_query_fleets','fleet_advisor_query_fleet_status'],
    quests:['fleet_advisor_query_quests','fleet_advisor_evaluate_quest_fleet'],
    practice:['fleet_advisor_query_practice_opponents','fleet_advisor_recommend_practice_fleet','fleet_advisor_simulate_practice_combat'],
    normal:['fleet_advisor_query_normal_map','fleet_advisor_recommend_normal_fleet','fleet_advisor_recommend_normal_equipment','fleet_advisor_evaluate_normal_route'],
    expedition:['fleet_advisor_query_expeditions','fleet_advisor_recommend_expedition_fleet','fleet_advisor_recommend_expedition_equipment','fleet_advisor_evaluate_expedition']},
  snapshot:{ttlMinutes:Math.round(TTL_MS/60000),renewal:'Sliding on access; maximum 5 retained snapshots. Does not actively refresh the game.',
    consistency:'Tools accepting snapshotId use an immutable account snapshot; create a new snapshot when live data changes.'},
  battleEvents:{tool:'fleet_advisor_query_battle_events',
    paging:'Poll without snapshotId. Optional limit 1..100 (default 20). Latest events oldest first; pass nextCursor as cursor for newer events.',
    retention:'Only while MCP is enabled and the game session is verified. Last 5,000 summaries in memory; no raw data, push, or retention across logins or restarts.',
    result:'status (recording, not_ready or disabled), items, nextCursor, hasMore, gap, boolean truncated and observationErrors (cumulative recording failures in this stream, null when unavailable).',
    gap:'Normally null. session_reset returns the latest page in the new session; history_truncated resumes at the oldest retained event.',
    event:'seq, observedAt (ISO observation time, not animation time), type (sortie_start, node, day, night, result or return), mode (sortie or practice), runId, fleet, area, numeric node, partial. Optional battleType, combined, rank, mvp (1-based), escortMvp, dropShipId and damage (poi simulation).'},
  queries:{sortKeys:{ships:SHIP_SORTS,equipment:EQUIPMENT_SORTS},fieldKeys:{ships:SHIP_FIELDS,equipment:EQUIPMENT_FIELDS},
    paging:'Snapshot inventory queries: limit 1..100, default 50. Keep snapshot/filter/sort/order/fields unchanged with nextCursor.',
    sort:'Default instanceId ascending; ties use instanceId ascending; unknown values sort last.',
    projection:'fields always includes instanceId and name; unavailable fields are null.',
    equipmentOptions:'Grouped legal replacements by masterId/stars/proficiency. One representative instance and available count, not multiple copies of the same ID.'},
  recommendation:{defaults:{normal:{airGoal:'superiority'},expedition:{fleet:2,goal:'great'},practice:{fleet:1,capacity:6}},
    sortieQuests:'recommend_normal_fleet and recommend_normal_equipment accept up to 10 distinct questCodes such as ["B135"]. Use the code field from query_quests for sortie quests related to the requested area. All fleet requirements apply together. Planning does not check acceptance or change quest state.',
    expeditionQuests:'Fleet and equipment recommendations accept expedition questCodes matching the selected mission.',
    practice:'Use query_practice_opponents and recommend_practice_fleet with the same snapshotId and opponentIndex. Practice heldSlots pin positions by default. Training rates are estimated fractions, not live battle results. No refresh or execution.',
    constraints:'fixedShipIds are required hulls, not fixed positions. heldSlots is position-indexed with null holes; pin or keep retains the hull and its position by default. Set holdPosition=false to allow fleet sorting while retaining the hull and its held equipment. keep keys retain exact equipment instances or an empty -1 slot. All other equipment is refitted from empty.',
    filters:'Uses separate persisted sortie, practice and expedition filters. Fixed manual hulls override soft automatic filters but not busy/repair/duplicate/slot/inventory validation. planningOnly is not executable approval.',
    routes:'Use routeKey from query_normal_map. A full stage search automatically attempts an adaptive route if all curated routes fail or the best ordinary Boss S rate is below 20% per departure; adaptive routes are not manually selectable. An explicit non-adaptive routeKey searches only that route. A merged route is one strategy with several physical paths. Different guides with a shared groupKey compete for one default result, not a combined probability. Use its concrete routeKey, not the group identifier, to reproduce the variant.',
    probability:'Route arrival probability excludes retreat/battle outcome. Distinguish selected-path probability from overall Boss probability. Unknown random exits use the data reference policy, not guaranteed arrival.',
    quality:'Bounded heuristics; globalOptimal=false. notFound is not proof that no possible fleet exists.',
    equipment:'recommend_*_equipment preserves supplied hulls/order and returns a complete inline scheme without a game operation.'},
  evaluation:{generic:'evaluate_fleet validates structure, instance/equipment allocation, air-power range, LoS, speed and opening ASW. It does not select map conditions.',
    normal:'evaluate_normal_route with routeKey returns planning/arrival and fleetSummary: route-specific per-node LoS coefficients/thresholds and aircraft-loss air estimates. Never use current-fleet default coefficient 4 to judge another node.',
    air:'Route aircraft losses and proficiency uncertainty are conservative estimates, not combat guarantees. Aircraft supply assumptions accompany returned metrics.',
    expedition:'Dispatch eligibility and estimated great-success probability are separate. income deducts fuel/ammo resupply. Reference catalog income is not candidate income.',
    mechanisms:'query_fleet_status includes speed, combat, special attack, ground attack and expedition badges with structured numeric details when known; unknown conditions stay unknown.',
    forecast:'simulate_practice_combat returns forecast and experience for the supplied fleet. No game operation.',
    limits:['Normal six-ship fleets only; no combined/guerrilla fleets.','Simulation is an estimate with no victory guarantee.','Incomplete mechanism data remains uncertain.']},
  errorShape:{code:'Stable machine-readable code.',message:'Diagnostic text; do not parse it as a code.',details:'Optional structured detail.',
    retryable:'May retry a read-only query or create a new snapshot.',nextAction:'Suggested recovery action or null.'}
};}
module.exports={contract,schemeSchema};
