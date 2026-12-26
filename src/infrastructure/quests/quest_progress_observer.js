'use strict';
const routeData=require('../../shared/route_data');
const {observedGaugeNumber}=require('../../domain/routes/map_gauge');
const crypto=require('node:crypto');
const {ids:discardIds,countDiscard}=require('../../domain/quests/other_discard');
const {factoryPlacement}=require('../../domain/quests/factory_equipment');
const {findDefinition,taskSnapshot}=require('../../domain/quests/quest_requirements');
const {listOverviewQuests,missionId}=require('../../domain/quests/quest_overview');
const {evaluateFleetRequirements,familyIndex}=require('../../domain/quests/fleet_requirements');
const {accountKey,cycle}=require('../persistence/quest_progress');
const {trackPending,drainPending}=require('../sync/read_scheduler');
const {normalizeName}=require('../../shared/name_matching');
const enemyCatalog=require('../../../data/sortie/enemy_catalog.json');
const enemyTargets=require('../../../data/quests/requirements.json').enemyTargets;
const enemyGroups=Object.fromEntries(['carrier','submarine','transport'].map(group=>[group,
  new Set(Object.values(enemyTargets).flatMap(row=>row[group]||[]).map(normalizeName))]));
const knownEnemies=new Map();
for(const enemy of enemyCatalog.enemies){
  if(!Number.isSafeInteger(enemy.apiId)||enemy.apiId<=0||!String(enemy.apiIdStatus).startsWith('verified'))continue;
  const names=[enemy.name,enemy.kcwikiNameJa,enemy.variantLabel].filter(name=>typeof name==='string'&&name).map(normalizeName);
  const groups=Object.keys(enemyGroups).filter(group=>names.some(name=>enemyGroups[group].has(name)));
  if(groups.length)knownEnemies.set(enemy.apiId,{names,groups});
}
const post=(body,key)=>typeof body==='string'?new URLSearchParams(body).get(key):body?.[key];
const voyageKey=(id,end)=>`${Number(id)}:${Number(end)||0}`;
const ranks={SS:4,S:4,A:3,B:2,C:1,D:0,E:-1};
function sufficient(rank,minimum){return ranks[String(rank).toUpperCase()]!==undefined&&(minimum==='any'||ranks[String(rank).toUpperCase()]>=({win:2,S:4,A:3,B:2,C:1,D:0,E:-1}[minimum]??99));}
function matchesBossLocation(goal,sortie,store){
  if(goal.map&&goal.map!==sortie.map&&goal.map!=='any')return false;
  if(!goal.phase&&!goal.node)return true;
  // The current gauge can be later than the boss being visited. Prefer the
  // observed destination over the gauge, which describes map progress.
  try{
    if(!/^[1-7]-[1-6]$/.test(sortie.map))return false;
    const phases=routeData.getRoute(sortie.map).bossPhases||{};
    const targetPhase=goal.phase||sortie.phase;
    if(!Number.isInteger(targetPhase)||targetPhase<1)return false;
    if(Number.isInteger(sortie.phase)&&!Array.isArray(phases[`gauge${sortie.phase}`]))return false;
    if(goal.phase&&Number.isInteger(sortie.phase)&&sortie.phase<goal.phase)return false;
    const bosses=phases[`gauge${targetPhase}`];
    if(!Array.isArray(bosses)||bosses.length!==1||goal.node&&bosses[0]!==goal.node)return false;
    const route=store?.fcd?.map?.[sortie.map]?.route?.[sortie.node];
    if(Array.isArray(route)&&typeof route[1]==='string'&&route[1]){
      if(route[1]!==bosses[0])return false;
      const matching=Object.entries(phases).filter(([,nodes])=>Array.isArray(nodes)&&nodes.includes(route[1]));
      return matching.length===1||sortie.phase===targetPhase;
    }
    // A numeric boss segment can point to an older boss even after a new
    // gauge unlocks. Without the route map it is ambiguous on these maps.
    const allBosses=new Set(Object.values(phases).flatMap(nodes=>Array.isArray(nodes)?nodes:[]));
    return allBosses.size===1&&sortie.phase===targetPhase&&Number.isInteger(sortie.boss)&&sortie.node===sortie.boss;
  }catch(_){return false;}
}
function observeEnemies(sortie,ids,combined){
  if(combined){sortie.enemyShips=null;return;}
  if(!Array.isArray(ids)||!ids.length||ids.length>7||!ids.every(Number.isSafeInteger))return;
  const ships=ids.filter(id=>id>0);if(!ships.length||ships.length>6)return;
  if(sortie.enemyShips===undefined)sortie.enemyShips=ships;
  else if(JSON.stringify(sortie.enemyShips)!==JSON.stringify(ships))sortie.enemyShips=null;
}
function knownSinks(goal,ships,rank,result){
  if(!Array.isArray(ships)||ranks[String(rank).toUpperCase()]===undefined)return 0;
  const exact=Number.isSafeInteger(result?.api_dests)?result.api_dests:null;
  const allSunk=['S','SS'].includes(String(rank).toUpperCase());
  if(exact!==null&&(exact<0||exact>ships.length||allSunk&&exact!==ships.length))return 0;
  const sunk=exact??(allSunk?ships.length:null);if(sunk===null)return 0;
  const qualifies=id=>{const enemy=knownEnemies.get(id);return !!(enemy?.groups.includes(goal.enemyGroup)&&
    !(goal.excludedNames||[]).some(name=>enemy.names.some(actual=>actual.startsWith(normalizeName(name)))));};
  // A flagship kill can be observed even when the rest of the sunk hulls
  // cannot be identified. Unknown hulls are treated as non-targets, so the
  // result is a lower bound and can never overstate progress.
  const flagship=Number(result?.api_destsf)===1&&sunk>0&&qualifies(ships[0]);
  const remaining=flagship?ships.slice(1):ships;
  const nonTargets=remaining.filter(id=>!qualifies(id)).length;
  return (flagship?1:0)+Math.max(0,sunk-(flagship?1:0)-nonTargets);
}
class QuestProgressObserver {
  constructor({progress,now=()=>Date.now(),onChange=()=>{},updateGate}){
    this.updateGate=updateGate;this.pendingWrites=new Set();this.closed=false;
    this.progress=progress;this.now=now;this.onChange=onChange;this.sortie=null;this.practice=null;this.departures=new Map();this.consumed=new Map();this.otherSeen=new Map();this.pendingDiscards=new Map();this.pendingModernizations=new Map();this.pendingFactoryResets=new Map();this.account=null;
  }
  dispose(){this.closed=true;return drainPending(this.pendingWrites);}
  persist(operation,onlyChanges=false){
    if(this.closed)return;
    const release=(this.updateGate??this.progress.updateGate)?.enter();
    // Capture the actual event now, not after an earlier disk write finishes.
    // Keep notification failures isolated from both the game and subsequent writes.
    void trackPending(this.pendingWrites,async()=>{
      let changed;
      try{changed=await operation();}catch(_){changed=true;}
      if(!onlyChanges||changed)await this.onChange();
    },release).catch(()=>{});
  }
  trimRequests(records){
    if(records.size<=20)return;
    const oldest=records.keys().next().value,age=this.now()-records.get(oldest).at;
    records.delete(oldest);
    if(age>=0&&age<=30000)this.updateGate?.failed?.('request_overflow');
  }
  sync(store){const key=accountKey(store);if(key!==this.account){this.account=key;this.sortie=null;this.practice=null;this.departures.clear();this.consumed.clear();this.otherSeen.clear();this.pendingDiscards.clear();this.pendingModernizations.clear();this.pendingFactoryResets.clear();}return key;}
  resetSession(){this.account=null;this.sortie=null;this.practice=null;this.departures.clear();this.consumed.clear();this.otherSeen.clear();this.pendingDiscards.clear();this.pendingModernizations.clear();this.pendingFactoryResets.clear();}
  // poi retains the active mission ID even when this plugin is enabled after
  // departure. Capture only in-flight voyages; task eligibility is checked
  // when the real result arrives, as tasks can be accepted after departure.
  remember(store){
    if(!this.sync(store))return;
    const active=new Map();
    for(const [index,fleet] of (store?.info?.fleets||[]).entries()){
      const [state,id,end]=fleet?.api_mission||[];
      if(Number(state)>0&&Number.isInteger(Number(id))&&Number(id)>0){
        const deck=index+1,previous=this.departures.get(deck),key=voyageKey(id,end);
        if(this.consumed.get(deck)===key)continue;
        this.consumed.delete(deck);
        if(previous?.key===key){const {missingSince,...stillActive}=previous;active.set(deck,{...stillActive,key});}
        else active.set(deck,{id:Number(id),key});
      }
    }
    // Redux can clear an arriving fleet just before the result event reaches
    // this listener. Keep its last observed voyage briefly so the event can
    // still be paired, without keeping an absent voyage indefinitely.
    for(const [deck,previous] of this.departures)if(!active.has(deck)&&this.consumed.get(deck)!==previous.key){
      const missingSince=previous.missingSince??this.now();
      if(this.now()-missingSince<=5000)active.set(deck,{...previous,missingSince});
    }
    this.departures=active;
  }
  snapshot(store){
    if(!this.account||this.account!==accountKey(store))return null;
    try{return JSON.parse(JSON.stringify({version:1,account:this.account,capturedAt:this.now(),sortie:this.sortie,departures:[...this.departures],consumed:[...this.consumed]}));}
    catch(e){return null;}
  }
  restore(snapshot,store){
    const account=this.sync(store),now=this.now();
    if(!account||snapshot?.version!==1||snapshot.account!==account||!Number.isFinite(snapshot.capturedAt)||
      snapshot.capturedAt>now||now-snapshot.capturedAt>30000)return false;
    if(Array.isArray(snapshot.consumed))for(const entry of snapshot.consumed){
      const deck=Number(entry?.[0]),key=entry?.[1],mission=store?.info?.fleets?.[deck-1]?.api_mission;
      if(Number.isInteger(deck)&&deck>=1&&deck<=4&&Number(mission?.[0])>0&&key===voyageKey(mission[1],mission[2]))this.consumed.set(deck,key);
    }
    // Keep only tasks and goal identities that still match the loaded catalog.
    const prepared=rows=>Array.isArray(rows)?rows.flatMap(row=>{
      const task=row?.task,definition=findDefinition({api_no:task?.id,api_title:task?.title},now);
      if(!definition||definition.code!==task.code||row.period!==cycle(task.period,now)||!Array.isArray(task.goals)||
        definition.goals.length!==task.goals.length)return [];
      const valid=definition.goals.every((goal,i)=>task.goals[i]?.key===crypto.createHash('sha256').update(JSON.stringify(goal)).digest('hex')&&
        task.goals[i].count===Math.max(1,Number(goal.count)||1));
      return valid?[{task,definition,period:row.period}]:[];
    }):[];
    const prior=snapshot.sortie,match=String(prior?.map||'').match(/^(\d+)-(\d+)$/),deck=Number(prior?.deck),live=store?.sortie;
    if(match&&Number.isInteger(deck)&&deck>=1&&deck<=4&&Number(live?.sortieMapId)===Number(match[1])*10+Number(match[2])&&
      Array.isArray(live?.sortieStatus)&&live.sortieStatus[deck-1]===true&&!Number(live.combinedFlag)){
      const node=Number(live.currentNode),boss=Number(live.bossSpot),changed=Number.isInteger(node)&&node>0&&node!==prior.node;
      this.sortie={...prior,deck,prepared:prepared(prior.prepared),
        node:Number.isInteger(node)&&node>0?node:prior.node,boss:Number.isInteger(boss)&&boss>0?boss:prior.boss,
        ...changed?{consumed:false,eventId:null,colorNo:null,nodeSeenAt:snapshot.capturedAt}:{}};
      // poi may have received the result while this plugin was disabled. Only
      // consume its real result when map, node, timestamp and voyage agree.
      const battle=store?.battle?.result;
      if(!this.sortie.consumed&&battle?.valid===true&&battle.combined===false&&
        Number(battle.map)===Number(live.sortieMapId)&&Number(battle.mapCell)===this.sortie.node&&
        Number.isFinite(battle.time)&&Number.isFinite(this.sortie.nodeSeenAt)&&battle.time>=this.sortie.nodeSeenAt&&
        battle.time<=now&&typeof battle.boss==='boolean'&&ranks[battle.rank]!==undefined)
        this.battleResult(store,battle.rank,battle.boss);
    }
    if(Array.isArray(snapshot.departures))for(const entry of snapshot.departures){
      const deck=Number(entry?.[0]),departure=entry?.[1],mission=store?.info?.fleets?.[deck-1]?.api_mission;
      if(Number.isInteger(deck)&&deck>=1&&deck<=4&&Number(mission?.[0])>0&&Number(mission?.[1])===Number(departure?.id)&&
        departure?.key===voyageKey(mission[1],mission[2])&&this.consumed.get(deck)!==departure.key)
        this.departures.set(deck,{id:Number(departure.id),key:voyageKey(mission[1],mission[2]),prepared:prepared(departure.prepared)});
    }
    return true;
  }
  eligible(store,deck){
    const slots=store?.info?.fleets?.[deck-1]?.api_ship;
    if(!Array.isArray(slots)||!slots.some(id=>Number(id)>0))return [];
    const overview=listOverviewQuests({state:store,now:this.now()}).tasks,live=store?.questState?.tasks||[];
    return overview.flatMap(task=>{
      const definition=findDefinition(live.find(row=>Number(row.api_no)===task.id),this.now());
      if(!definition||definition.acceptanceInitialization||definition.completionChecks||
        evaluateFleetRequirements(definition.fleet,store,slots,deck).status!=='met')return [];
      return [{task,definition,period:cycle(task.period,this.now())}];
    });
  }
  record(store,prepared,kind,match){
    this.recordMany(store,prepared,[{kind,match}]);
  }
  battleResult(store,rank,boss,result){
    const s=this.sortie;if(!s||s.consumed||s.node===null)return;s.consumed=true;
    const rules=[
      {kind:'battle',match:goal=>(!goal.bossOnly||boss)&&(goal.map===s.map||goal.map==='any')&&
        sufficient(rank,goal.defeatAllowed===true?'any':goal.rankMin||'win')},
      {kind:'battleWin',match:goal=>!goal.bossOnly&&(goal.map===s.map||goal.map==='any')&&sufficient(rank,goal.rankMin||'win')}
    ];
    if(Array.isArray(s.enemyShips))rules.push({kind:'sinkEnemy',match:goal=>knownSinks(goal,s.enemyShips,rank,result)});
    if(boss)rules.push({kind:'bossWin',allowLocation:true,match:goal=>matchesBossLocation(goal,s,store)&&sufficient(rank,goal.rankMin||'win')},
      {kind:'sortie',match:goal=>goal.anyTargets?.some(target=>target.map===s.map&&!target.phase&&!target.node)&&sufficient(rank,goal.rankMin||'win')});
    // 7-4 has one kill-count gauge. A previously observed final remaining
    // kill plus the server's flagship-sunk flag proves this sortie cleared it.
    if(s.map==='7-4'&&boss&&s.boss===s.node&&ranks[String(rank).toUpperCase()]!==undefined&&
      result?.api_destsf===1&&s.gauge?.type===1&&Number.isSafeInteger(s.gauge.total)&&s.gauge.total>0&&
      Number.isSafeInteger(s.gauge.defeated)&&s.gauge.defeated===s.gauge.total-1)
      rules.push({kind:'mapGaugeClear',match:goal=>goal.map===s.map});
    this.recordMany(store,s.prepared,rules);
  }
  recordMany(store,prepared,rules){
    if(!prepared.length)return;
    const now=this.now(),candidates=[];
    for(const {task,definition,period} of prepared){
      if(period!==cycle(task.period,now))continue;
      definition.goals.forEach((goal,index)=>{
        if(goal.within&&goal.within!=='sameDay'||goal.items)return;
        if(goal.stage>1){
          const prior=task.goals.filter(item=>Number.isInteger(item.stage)&&item.stage<goal.stage);
          if(!prior.length||prior.some(item=>this.progress.get(store,task,item,{observedOnly:true})<item.count))return;
        }
        const rule=rules.find(rule=>goal.kind===rule.kind&&(!(goal.phase||goal.node)||rule.allowLocation===true)&&rule.match(goal));
        if(!rule)return;
        const matched=rule.match(goal),amount=typeof matched==='number'?matched:1;
        const display=task.goals[index];
        if(display?.key&&Number.isSafeInteger(display.count)&&Number.isSafeInteger(amount)&&amount>0)candidates.push({task,display,amount});
      });
    }
    if(!candidates.length)return;
    const snapshot=taskSnapshot(store),active=new Set();
    if(snapshot.known)for(const live of snapshot.tasks){
      if(Number(live?.api_state)!==2)continue;
      const definition=findDefinition(live,now);
      if(definition&&['B','C','D'].includes(definition.category))active.add(`${Number(live.api_no)}:${definition.code}`);
    }
    const updates=candidates.filter(({task})=>active.has(`${task.id}:${task.code}`)).map(({task,display,amount})=>({task,goal:display,amount}));
    if(updates.length)this.persist(()=>this.progress.incrementMany(store,updates),true);
  }
  observeRequest(detail,store){
    if(this.closed)return;
    try{
      if(!this.sync(store))return;
      const path=String(detail?.path||'').split('?')[0];
      if(['/kcsapi/api_req_hensei/change','/kcsapi/api_req_kaisou/slotset','/kcsapi/api_req_kaisou/unsetslot_all','/kcsapi/api_req_kaisou/slot_deprive'].includes(path)){
        this.rememberFactoryReset(path,detail.body,store);return;
      }
      if(path==='/kcsapi/api_req_kaisou/powerup'){
        const target=Number(post(detail.body,'api_id')),materials=discardIds(post(detail.body,'api_id_items'));
        if(!Number.isSafeInteger(target)||target<=0||!materials.length||materials.includes(target))return;
        const snapshot=taskSnapshot(store);if(!snapshot.known)return;
        const type=id=>{const ship=store?.info?.ships?.[id];return Number(store?.const?.$ships?.[ship?.api_ship_id]?.api_stype)||0;};
        const targetType=type(target),materialTypes=materials.map(type);if(!targetType||materialTypes.some(n=>!n))return;
        const targetShip=store?.info?.ships?.[target],targetClass=Number(store?.const?.$ships?.[targetShip?.api_ship_id]?.api_ctype)||0;
        const materialClasses=materials.map(id=>Number(store?.const?.$ships?.[store?.info?.ships?.[id]?.api_ship_id]?.api_ctype)||0);
        const active=new Set(snapshot.tasks.filter(row=>Number(row.api_state)===2).map(row=>Number(row.api_no)));
        const tasks=listOverviewQuests({state:store,now:this.now()}).tasks.filter(task=>task.progressCode&&active.has(task.id));
        const key=`${target}:${materials.slice().sort((a,b)=>a-b).join(',')}`;
        const mochiIds=Object.entries(store?.const?.$useitems||{}).filter(([,row])=>row?.api_name==='菱餅').map(([id])=>Number(id));
        const mochi=mochiIds.length===1&&store?.info?.useitems&&typeof store.info.useitems==='object'?
          Number(store.info.useitems[mochiIds[0]]?.api_count||0):null;
        this.pendingModernizations.set(key,{at:this.now(),account:this.account,targetType,targetClass,materialTypes,materialClasses,mochi,
          resources:Array.isArray(store?.info?.resources)?store.info.resources.slice(0,8):null,tasks});
        this.trimRequests(this.pendingModernizations);return;
      }
      if(path!=='/kcsapi/api_req_kousyou/destroyitem2')return;
      const itemIds=discardIds(post(detail.body,'api_slotitem_ids'));if(!itemIds.length)return;
      const key=itemIds.slice().sort((a,b)=>a-b).join(','),at=this.now();
      this.pendingDiscards.delete(key);
      const snapshot=taskSnapshot(store);if(!snapshot.known)return;
      const active=new Map(snapshot.tasks.filter(row=>Number(row.api_state)===2).map(row=>[Number(row.api_no),row]));
      const tasks=listOverviewQuests({state:store,now:at}).tasks.filter(task=>{
        if(!active.has(task.id)||!task.goals.some(goal=>goal.otherEvent==='destory_item'))return false;
        if(!task.code)return !!task.progressCode;
        const definition=findDefinition(active.get(task.id),at),slots=store?.info?.fleets?.[0]?.api_ship;
        if(definition?.code!==task.code||definition.category!=='F')return false;
        if(definition.fleet?.allOf?.length&&(!Array.isArray(slots)||evaluateFleetRequirements(definition.fleet,store,slots,1).status!=='met'))return false;
        return task.goals.every(goal=>goal.kind!=='factoryEquip'||factoryPlacement(goal,store)?.complete);
      });
      if(!tasks.length)return;
      const items=itemIds.map(id=>{const raw=store?.info?.equips?.[id],master=store?.const?.$equips?.[raw?.api_slotitem_id];
        return raw&&master?{masterId:Number(raw.api_slotitem_id),type:Number(master.api_type?.[2]),name:master.api_name,
          locked:raw.api_locked,improvement:raw.api_level,proficiency:raw.api_alv}:null;});
      // An absent master or stale inventory cannot establish what was discarded.
      if(items.some(item=>!item||item.locked===1||!Number.isSafeInteger(item.masterId)||item.masterId<=0))return;
      const flagId=Number(store?.info?.fleets?.[0]?.api_ship?.[0]),ship=store?.info?.ships?.[flagId];
      const flagship=store?.const?.$ships?.[ship?.api_ship_id]?.api_name||'';
      const masters=store?.const?.$ships||{},findFamily=familyIndex(masters),familyMembers=new Map();
      for(const [key,master] of Object.entries(masters)){
        const id=Number(master?.api_id||key);if(!Number.isSafeInteger(id)||id<=0)continue;
        const family=findFamily(id),members=familyMembers.get(family)||[];members.push(id);familyMembers.set(family,members);
      }
      const fleet=(store?.info?.fleets?.[0]?.api_ship||[]).map(id=>{
        const ship=store?.info?.ships?.[id],master=masters[ship?.api_ship_id];if(!ship||!master)return null;
        const masterId=Number(ship.api_ship_id);
        return {masterId,name:master.api_name,type:Number(master.api_stype),classId:Number(master.api_ctype),level:Number(ship.api_lv),
          family:familyMembers.get(findFamily(masterId))||[],slots:Array.isArray(ship.api_slot)?ship.api_slot.map(itemId=>{
            const item=store?.info?.equips?.[itemId];return item?{id:Number(itemId),masterId:Number(item.api_slotitem_id),name:store?.const?.$equips?.[item.api_slotitem_id]?.api_name,
              improvement:item.api_level,proficiency:item.api_alv,locked:item.api_locked}:null;
          }):null};
      });
      const ships=store?.info?.ships,airbases=store?.info?.airbase,relocations=store?.info?.airbaseRelocations??[];
      let inventory=null;
      if(ships&&typeof ships==='object'&&Object.values(ships).every(ship=>Array.isArray(ship?.api_slot))&&
        Array.isArray(airbases)&&airbases.every(base=>Array.isArray(base?.api_plane_info))&&Array.isArray(relocations)){
        const occupied=new Set([...itemIds,...relocations.map(row=>row.itemId),...Object.values(ships).flatMap(ship=>[...ship.api_slot,ship.api_slot_ex]),
          ...airbases.flatMap(base=>(base.api_plane_info||[]).map(plane=>plane.api_slotid))].map(Number));
        inventory=Object.entries(store.info.equips||{}).flatMap(([id,item])=>item?.api_locked===0&&!occupied.has(Number(id))&&Number(item.api_slotitem_id)>0?
          [{id:Number(id),masterId:Number(item.api_slotitem_id),name:store?.const?.$equips?.[item.api_slotitem_id]?.api_name,
            locked:item.api_locked,improvement:item.api_level,proficiency:item.api_alv}]:[]);
      }
      this.pendingDiscards.set(key,{at,account:this.account,items,inventory,flagship,fleet,resources:Array.isArray(store?.info?.resources)?store.info.resources.slice(0,8):null,
        fcoin:store?.info?.basic?.api_fcoin,useitemNames:Object.fromEntries(Object.entries(store?.const?.$useitems||{}).filter(([,row])=>row?.api_name).map(([id,row])=>[row.api_name,Number(id)])),
        useitems:Object.fromEntries(Object.entries(store?.info?.useitems||{}).map(([id,row])=>[id,{api_count:row?.api_count}])),tasks});
      this.trimRequests(this.pendingDiscards);
    }catch(_){this.updateGate?.failed?.('request_observation');}
  }
  factoryResetKey(path,body){
    const keys=path.endsWith('/change')?['api_id','api_ship_idx','api_ship_id']:
      path.endsWith('/slotset')?['api_id','api_slot_idx','api_item_id']:
      path.endsWith('/slot_deprive')?['api_set_ship','api_set_idx','api_set_slot_kind','api_unset_ship','api_unset_idx','api_unset_slot_kind']:['api_id'];
    const values=keys.map(key=>post(body,key));
    if(values.some(value=>value===null||value===undefined||! /^-?\d+$/.test(String(value))))return null;
    return `${path}:${values.map(Number).join(':')}`;
  }
  rememberFactoryReset(path,body,store){
    const snapshot=taskSnapshot(store),task=snapshot.known&&snapshot.tasks.find(row=>Number(row.api_no)===1137&&[2,3].includes(Number(row.api_state)));
    // F123 is documented to reset progress when its secretary or first-slot
    // equipment is removed. Do not discard the record for unrelated edits.
    if(!task||!require('../../domain/quests/other_catalog').findOtherReference(task))return;
    const flagship=Number(store?.info?.fleets?.[0]?.api_ship?.[0]),ship=store?.info?.ships?.[flagship];
    if(!flagship||!ship)return;
    const id=Number(post(body,'api_id')),slot=Number(post(body,'api_slot_idx')),item=Number(post(body,'api_item_id'));
    let changes=false;
    if(path.endsWith('/change')){
      const index=Number(post(body,'api_ship_idx')),next=Number(post(body,'api_ship_id'));
      changes=id===1&&index===0&&next!==flagship||id!==1&&next===flagship;
    }else if(path.endsWith('/slotset'))changes=id===flagship&&slot===0&&item!==Number(ship.api_slot?.[0]);
    else if(path.endsWith('/slot_deprive'))changes=
      Number(post(body,'api_unset_ship'))===flagship&&Number(post(body,'api_unset_idx'))===0&&Number(post(body,'api_unset_slot_kind'))===0||
      Number(post(body,'api_set_ship'))===flagship&&Number(post(body,'api_set_idx'))===0&&Number(post(body,'api_set_slot_kind'))===0;
    else changes=id===flagship&&Number(ship.api_slot?.[0])>0;
    const key=this.factoryResetKey(path,body);if(!changes||!key)return;
    this.pendingFactoryResets.set(key,{at:this.now(),account:this.account});
    this.trimRequests(this.pendingFactoryResets);
  }
  finishFactoryReset(path,detail,store,success){
    const key=this.factoryResetKey(path,detail?.postBody),pending=key&&this.pendingFactoryResets.get(key);
    if(key)this.pendingFactoryResets.delete(key);
    if(!success||!pending||pending.account!==this.account||this.now()<pending.at||this.now()-pending.at>30000)return;
    this.persist(()=>this.progress.clearTask(store,1137));
  }
  recordDiscard(detail,store){
    const itemIds=discardIds(post(detail?.postBody,'api_slotitem_ids'));if(!itemIds.length)return;
    const key=itemIds.slice().sort((a,b)=>a-b).join(','),snapshot=this.pendingDiscards.get(key);this.pendingDiscards.delete(key);
    if(!snapshot||snapshot.account!==this.account||this.now()<snapshot.at||this.now()-snapshot.at>30000)return;
    const now=this.now();
    const updates=snapshot.tasks.filter(task=>cycle(task.period,snapshot.at)===cycle(task.period,now))
      .flatMap(task=>task.goals.filter(goal=>goal.otherEvent==='destory_item').flatMap(goal=>{
      const amount=countDiscard(task,goal,snapshot);return amount>0?[{task,goal,amount}]:[];
    }));
    if(updates.length)this.persist(()=>this.progress.incrementMany(store,updates),true);
  }
  recordModernization(detail,store,body){
    const target=Number(post(detail?.postBody,'api_id')),materials=discardIds(post(detail?.postBody,'api_id_items'));
    if(!target||!materials.length)return;
    const key=`${target}:${materials.slice().sort((a,b)=>a-b).join(',')}`;
    const snapshot=this.pendingModernizations.get(key);this.pendingModernizations.delete(key);
    if(Number(body?.api_powerup_flag)!==1||!snapshot||snapshot.account!==this.account||this.now()<snapshot.at||this.now()-snapshot.at>30000)return;
    const definitions={705:{target:[11,18],material:[7,11,18],count:5,resources:{2:5500,3:2500}},
      714:{target:[2],material:[2],count:3},715:{target:[2],material:[3],count:3},
      716:{target:[3,4,21],material:[3,4,21],count:3},717:{target:[3,4,21],material:[5,6],count:3},
      718:{targetClass:9,material:[3,4,21],count:3},719:{targetClass:9,material:[5,6],count:4},
      706:{target:[1],material:[2],count:5,resources:{2:555,3:555}},707:{target:[2],material:[3],count:3,resources:{2:303,3:303}},708:{target:[1],material:[2],count:5,resources:{2:3030,3:3030}},
      709:{target:[2],targetClass:12,material:[3],materialClass:[16],count:3,atLeast:true,mochi:6},
      710:{target:[2],materialClass:[28],count:4},711:{target:[2],targetClass:1,materialClass:[12],count:5},
      712:{target:[5,6],material:[3],count:4},713:{target:[11],material:[7],count:5},
      720:{targetClass:38,material:[5,6],count:3,atLeast:true,resources:{6:24}}};
    const updates=snapshot.tasks.flatMap(task=>{
      const rule=definitions[task.id];if(!rule||rule.target&&!rule.target.includes(snapshot.targetType)||rule.targetClass&&rule.targetClass!==snapshot.targetClass||(rule.atLeast?snapshot.materialTypes.length<rule.count:snapshot.materialTypes.length!==rule.count)||
        rule.material&&snapshot.materialTypes.some(type=>!rule.material.includes(type))||rule.materialClass&&snapshot.materialClasses.some(type=>!rule.materialClass.includes(type))||
        rule.mochi!=null&&(!Number.isSafeInteger(snapshot.mochi)||snapshot.mochi<rule.mochi)||Object.entries(rule.resources||{}).some(([i,n])=>
          !Number.isSafeInteger(snapshot.resources?.[i])||snapshot.resources[i]<n))return [];
      return task.goals.filter(goal=>goal.otherEvent==='remodel_ship').map(goal=>({task,goal,amount:1}));
    });
    if(updates.length)this.persist(()=>this.progress.incrementMany(store,updates),true);
  }
  recordOther(store,detail,api,body){
    const ids=key=>{const value=String(post(detail.postBody,key)||'');
      if(!/^\d+(?:,\d+)*$/.test(value))return [];
      const numbers=value.split(',').map(Number);
      return numbers.every(n=>Number.isSafeInteger(n)&&n>0)&&new Set(numbers).size===numbers.length?numbers:[];};
    let event=null,amount=0;
    if(api==='/kcsapi/api_req_nyukyo/start'&&Number(post(detail.postBody,'api_ship_id'))>0){event='repair';amount=1;}
    else if(api==='/kcsapi/api_req_hokyu/charge'&&ids('api_id_items').length){event='supply';amount=1;}
    else if(api==='/kcsapi/api_req_kousyou/createitem'&&Array.isArray(body.api_get_items)&&body.api_get_items.length){event='create_item';amount=body.api_get_items.length;}
    else if(api==='/kcsapi/api_req_kousyou/createship'){event='create_ship';amount=1;}
    else if(api==='/kcsapi/api_req_kousyou/destroyship'&&ids('api_ship_id').length){event='destroy_ship';amount=ids('api_ship_id').length;}
    else if(api==='/kcsapi/api_req_kousyou/remodel_slot'&&Number(body.api_remodel_flag)>0){event='remodel_item';amount=1;}
    else if(api==='/kcsapi/api_req_kaisou/powerup'&&Number(body.api_powerup_flag)===1){event='remodel_ship';amount=1;}
    if(!event||!Number.isSafeInteger(amount)||amount<=0)return;
    // A timestamp supplied by poi identifies duplicate dispatch of the same response.
    if(Number.isFinite(detail.time)){
      const key=`${api}:${detail.time}`;if(this.otherSeen.has(key))return;
      this.otherSeen.set(key,true);if(this.otherSeen.size>100)this.otherSeen.delete(this.otherSeen.keys().next().value);
    }
    const snapshot=taskSnapshot(store);if(!snapshot.known)return;
    const active=new Set(snapshot.tasks.filter(row=>Number(row.api_state)===2).map(row=>Number(row.api_no)));
    const tasks=listOverviewQuests({state:store,now:this.now()}).tasks;
    const updates=tasks.filter(task=>task.progressCode&&active.has(task.id)).flatMap(task=>
      task.goals.filter(goal=>goal.otherTracked&&goal.otherEvent===event).map(goal=>({task,goal,amount})));
    if(updates.length)this.persist(()=>this.progress.incrementMany(store,updates),true);
  }
  observe(detail,store){
    if(this.closed)return;
    try{
      if(!this.sync(store))return;
      const api=String(detail?.path||'').split('?')[0],body=detail?.body?.api_data||detail?.body;
      const success=!!body&&(detail?.body?.api_result==null||Number(detail.body.api_result)===1);
      if(['/kcsapi/api_req_hensei/change','/kcsapi/api_req_kaisou/slotset','/kcsapi/api_req_kaisou/unsetslot_all','/kcsapi/api_req_kaisou/slot_deprive'].includes(api))
        this.finishFactoryReset(api,detail,store,success);
      if(!success){
        if(api==='/kcsapi/api_req_kousyou/destroyitem2'){const ids=discardIds(post(detail?.postBody,'api_slotitem_ids'));this.pendingDiscards.delete(ids.slice().sort((a,b)=>a-b).join(','));}
        if(api==='/kcsapi/api_req_kaisou/powerup'){const target=Number(post(detail?.postBody,'api_id')),ids=discardIds(post(detail?.postBody,'api_id_items'));this.pendingModernizations.delete(`${target}:${ids.slice().sort((a,b)=>a-b).join(',')}`);}return;
      }
      if(api==='/kcsapi/api_req_kousyou/destroyitem2')return this.recordDiscard(detail,store);
      if(api==='/kcsapi/api_req_kaisou/powerup')this.recordModernization(detail,store,body);
      this.recordOther(store,detail,api,body);
      if(api==='/kcsapi/api_get_member/questlist'){
        if(Array.isArray(body.api_list))this.persist(()=>this.progress.reconcile(store,body.api_list));
      }else if(api==='/kcsapi/api_req_quest/clearitemget'){
        const id=Number(post(detail.postBody,'api_quest_id'));if(id>0)this.persist(()=>this.progress.clearTask(store,id));
      }else if(api==='/kcsapi/api_req_practice/battle'){
        const deck=Number(post(detail.postBody,'api_deck_id'));
        this.practice=Number.isInteger(deck)&&deck>=1&&deck<=4?{deck,day:cycle('daily',this.now()),prepared:this.eligible(store,deck)}:null;
      }else if(api==='/kcsapi/api_req_practice/battle_result'){
        const practice=this.practice;this.practice=null;
        if(practice&&practice.day===cycle('daily',this.now())){
          const rank=String(body.api_win_rank||'').toUpperCase();
          this.recordMany(store,practice.prepared,[{kind:'practice',match:goal=>(!goal.stage||goal.stage===1)&&sufficient(rank,goal.rankMin||'any')},
            {kind:'practiceWin',match:goal=>(!goal.stage||goal.stage===1)&&sufficient(rank,goal.rankMin||'win')}]);
        }
      }else if(api==='/kcsapi/api_req_map/start'){
        const deck=Number(post(detail.postBody,'api_deck_id')),area=Number(post(detail.postBody,'api_maparea_id')),map=Number(post(detail.postBody,'api_mapinfo_no'));
        const progress=store?.info?.maps?.[area*10+map],phase=observedGaugeNumber(store,`${area}-${map}`);
        const gauge=progress?{type:progress.api_gauge_type,total:progress.api_required_defeat_count,defeated:progress.api_defeat_count}:null;
        this.sortie=deck>0&&area>0&&map>0?{deck,map:`${area}-${map}`,phase:Number.isInteger(phase)&&phase>0?phase:null,gauge,prepared:this.eligible(store,deck),node:null,boss:null,eventId:null,consumed:false}:null;
        if(this.sortie){this.node(body,store);this.record(store,this.sortie.prepared,'departSortie',goal=>!goal.map||goal.map==='any'||goal.map===this.sortie.map);}
      }else if(api==='/kcsapi/api_req_map/next')this.node(body,store);
      else if(['/kcsapi/api_req_sortie/battle','/kcsapi/api_req_sortie/airbattle','/kcsapi/api_req_sortie/ld_airbattle','/kcsapi/api_req_sortie/night_to_day','/kcsapi/api_req_battle_midnight/sp_midnight','/kcsapi/api_req_combined_battle/ec_battle'].includes(api)&&this.sortie&&this.sortie.node!==null&&!this.sortie.consumed){
        observeEnemies(this.sortie,body.api_ship_ke,Number(store?.sortie?.combinedFlag)>0||Array.isArray(body.api_ship_ke_combined));
      }
      else if(['/kcsapi/api_req_sortie/battleresult','/kcsapi/api_req_combined_battle/battleresult'].includes(api)&&this.sortie&&!this.sortie.consumed){
        const s=this.sortie,combined=Number(store?.sortie?.combinedFlag)>0||Array.isArray(body.api_ship_id_combined);
        // A result's main-fleet IDs alone cannot prove the enemy had no escort.
        // Require an observed non-combined battle packet first.
        if(combined||Array.isArray(s.enemyShips))observeEnemies(s,body.api_ship_id,combined);
        this.battleResult(store,body.api_win_rank,s.boss!==null&&s.node===s.boss||s.eventId===5||s.colorNo===5,body);
      }else if(api==='/kcsapi/api_req_mission/start'){
        const deck=Number(post(detail.postBody,'api_deck_id')),id=Number(post(detail.postBody,'api_mission_id'));
        const mission=store?.info?.fleets?.[deck-1]?.api_mission;
        if(deck>0&&id>0){const end=body.api_complatetime||(Number(mission?.[1])===id?mission?.[2]:0);
          const departure={id,key:voyageKey(id,end),prepared:this.eligible(store,deck)};this.consumed.delete(deck);this.departures.set(deck,departure);
          this.record(store,departure.prepared,'expeditionDepart',goal=>goal.missionId==='any'||missionId(goal.missionId)===id);}
      }else if(api==='/kcsapi/api_req_mission/result'){
        const deck=Number(post(detail.postBody,'api_deck_id'));
        const mission=store?.info?.fleets?.[deck-1]?.api_mission;
        const key=voyageKey(mission?.[1],mission?.[2]);
        const saved=this.departures.get(deck);
        const departure=(saved&&(saved.missingSince==null||this.now()-saved.missingSince<=5000)?saved:null)||
          (Number(mission?.[0])>0&&Number(mission?.[1])>0&&this.consumed.get(deck)!==key?{id:Number(mission[1]),key}:null);
        this.departures.delete(deck);
        if(departure)this.consumed.set(deck,Number(mission?.[1])===departure.id?key:departure.key||voyageKey(departure.id,0));
        const result=Number(body.api_clear_result);
        if(departure&&(result===1||result===2)){
          const previous=new Map((departure.prepared||[]).map(row=>[row.task.id,row.period]));
          // A pre-reset active row is not proof the recurring task was
          // accepted again after its reset. New tasks can still be accepted
          // while the fleet is already at sea.
          const ready=this.eligible(store,deck).filter(row=>!previous.has(row.task.id)||previous.get(row.task.id)===row.period);
          this.record(store,ready,'expeditionReturn',goal=>
            (goal.missionId==='any'||missionId(goal.missionId)===departure.id||goal.anyMissionIds?.some(id=>missionId(id)===departure.id))&&
            (goal.resultMin==='success'||goal.resultMin==='greatSuccess'&&result===2));
        }
      }
      if(api!=='/kcsapi/api_req_mission/start'&&api!=='/kcsapi/api_req_mission/result')this.remember(store);
    }catch(e){this.updateGate?.failed?.('progress_observation');}
  }
  node(body,store){if(!this.sortie)return;const node=Number(body?.api_no),boss=Number(body?.api_bosscell_no),event=Number(body?.api_event_id),color=Number(body?.api_color_no);
    if(Number.isInteger(node)&&node>0&&this.sortie.node===node)return;
    this.sortie.node=Number.isInteger(node)&&node>0?node:null;
    this.sortie.nodeSeenAt=this.now();
    if(Number.isInteger(boss)&&boss>0)this.sortie.boss=boss;
    this.sortie.eventId=Number.isInteger(event)&&event>0?event:null;
    this.sortie.colorNo=Number.isInteger(color)&&color>0?color:null;
    this.sortie.consumed=false;
    this.sortie.enemyShips=undefined;
    if(this.sortie.node!==null){
      const s=this.sortie,isBoss=s.eventId===5||s.colorNo===5||s.boss!==null&&s.node===s.boss;
      const rules=[];
      if(isBoss)rules.push({kind:'bossReach',match:goal=>goal.map===s.map||goal.map==='any'});
      // The only port-coloured node on 1-6 is its destination; on 7-4 it is
      // O. Numeric API cell IDs are route segments, not reliable Wiki letters.
      if(Number(body?.api_color_no)===8){
        if(s.map==='1-6')rules.push({kind:'reachGoal',match:goal=>goal.map===s.map});
        if(s.map==='7-4')rules.push({kind:'reachNode',allowLocation:true,match:goal=>goal.map===s.map&&goal.node==='O'});
      }
      this.recordMany(store,s.prepared,rules);
    }
  }
}
module.exports={QuestProgressObserver,sufficient};
