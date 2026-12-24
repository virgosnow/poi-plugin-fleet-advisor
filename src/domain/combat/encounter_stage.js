'use strict';
const routeData=require('../../shared/route_data');

// These gauges reset monthly; api_cleared is a historical unlock marker.
const MONTHLY=new Set(['1-5','1-6','2-5','3-5','4-5','5-5','5-6','6-5','7-2','7-3','7-4','7-5']);
// Map info retains a historical api_cleared across monthly resets. Only the
// active gauge's own validated counters establish current pre/final/clear.
// For a multi-gauge map, another gauge must not inherit the active counter.
function encounterStage(store,area,phase){
  if(!/^\d-\d$/.test(area||''))return 'unknown';
  const row=store?.info?.maps?.[Number(area.replace('-',''))];
  if(!row)return 'unknown';
  let phases=[],active=-1;
  try{phases=Object.keys(routeData.getRoute(area).bossPhases||{});}
  catch(_){return 'unknown';}
  if(phases.length){
    const selected=phases.indexOf(phase);active=Number(row.api_gauge_num)-1;
    if(selected<0||!Number.isInteger(active)||active<0||active>=phases.length)return 'unknown';
    // `afterClear` can mean clearing the whole map, not merely an earlier
    // gauge. Active incomplete counters prove only that clear-only variants
    // cannot appear; they do not reveal the selected gauge's final state.
    if(selected!==active){
      const total=row.api_required_defeat_count,done=row.api_defeat_count;
      // In 7-2 and 7-3 the first boss changes when its own gauge is broken,
      // even while the second gauge is still being cleared. Do not apply the
      // first boss's cleared state to unrelated nodes on the same map.
      if(selected<active&&active===1&&['7-2','7-3'].includes(area)&&
        Number(row.api_gauge_type)===1&&Number.isInteger(total)&&total>0&&Number.isInteger(done)&&done>=0&&done<=total)
        return done===total?'after':'priorCleared';
      return Number.isInteger(total)&&total>0&&Number.isInteger(done)&&done>=0&&done<total?'notCleared':'unknown';
    }
  }
  const required=row.api_required_defeat_count,defeated=row.api_defeat_count;
  // poi replaces the whole mapinfo row on clear: both counters disappear.
  // A bare historical flag, a pending sync or a partial pair proves nothing.
  if(area==='5-5'){
    if(row.api_id!==undefined&&row.api_id!==55||row.api_gauge_num!==undefined&&row.api_gauge_num!==1)return 'unknown';
    if(!Object.hasOwn(row,'api_required_defeat_count')&&!Object.hasOwn(row,'api_defeat_count')){
      return row.api_id===55&&row.api_cleared===1&&row.api_gauge_type===1&&row.api_gauge_num===1&&
        store.info.maps[11]?.api_id===11&&store.airbaseSync?.complete===true?'after':'unknown';
    }
    if(required!==5)return 'unknown';
  }
  if(Number.isInteger(required)&&required>0&&Number.isInteger(defeated)&&defeated>=0){
    // Transport points and arrival counters do not imply a last-dance kill.
    if(Number(row.api_gauge_type)!==1)return 'unknown';
    if(defeated>required)return 'unknown';
    if(defeated===required)return 'after';
    return required-defeated===1?'final':'before';
  }
  // Missing one of a pair of counters is not evidence that a gauge is clear.
  if(required!=null||defeated!=null)return 'unknown';
  if(phases.length&&active!==phases.length-1)return 'unknown';
  return row.api_cleared===1&&!MONTHLY.has(area)?'after':'unknown';
}

// Pattern numbers are local to a phase and can repeat. An alias must have a
// unique parent; an unresolved chain must not silently become a zero-air fleet.
function formationPatterns(node){
  return Object.entries(node?.phases||{}).flatMap(([phase,group])=>{
    const rows=group.patterns||[];
    function resolve(row,seen){
      if(!row.sameAsPattern)return row;
      if(seen.has(row))return null;
      seen.add(row);
      const matches=rows.filter(other=>other.pattern===row.sameAsPattern);
      const parent=matches.length===1&&resolve(matches[0],seen);
      if(!parent)return null;
      // An alias copies the fleet, not the parent's stage or HQ restrictions.
      return {...row,enemyShips:row.enemyShips??parent.enemyShips,escortFleet:row.escortFleet??parent.escortFleet,
        formation:row.formation??parent.formation,enemyAirPower:row.enemyAirPower??parent.enemyAirPower,
        enemyAirPowerNote:row.enemyAirPowerNote??parent.enemyAirPowerNote};
    }
    return rows.map(row=>{
      const source=row.sameAsPattern?resolve(row,new Set()):row;
      return source?{...source,phase}:{phase,pattern:row.pattern,evidenceConflict:true};
    });
  });
}

// Apply only manually sourced assertions for the complete ordered main and
// escort fleet. Equal ship IDs alone do not prove stage or aircraft loadout.
const crosscheckEvidence=require('../../../data/sortie/crosscheck_evidence.json');
function applyCrosscheckEvidence(area,node,variants,primaryPatterns){
  const records=crosscheckEvidence.nodes?.[area]?.[node]||[];
  if(!primaryPatterns&&records.some(record=>record.wikiwikiPattern!=null)){
    try{primaryPatterns=Object.values(routeData.getEncounter(area).nodes[node].phases||{}).flatMap(phase=>phase.patterns||[]);}
    catch(_){primaryPatterns=[];}
  }
  const key=row=>{
    const main=row.apiIds,escort=row.escortApiIds||[];
    if(!Array.isArray(main)||!main.length||!Array.isArray(escort)||
      [...main,...escort].some(id=>!Number.isInteger(id)||id<=0))return null;
    return JSON.stringify([main,escort]);
  };
  return (variants||[]).map(row=>{
    const signature=key(row),matches=signature?records.filter(record=>key(record)===signature):[];
    if(matches.length>1)return {...row,evidenceConflict:true};
    if(!matches.length)return row;
    const evidence=matches[0],copy={...row};
    if(evidence.formations&&!evidence.formations.includes(row.formation))return {...copy,evidenceConflict:true};
    if(evidence.wikiwikiPattern!=null){
      const primary=(primaryPatterns||[]).filter(pattern=>pattern.pattern===evidence.wikiwikiPattern&&
        key({apiIds:(pattern.enemyShips||[]).map(ship=>ship.apiId),escortApiIds:(pattern.escortFleet?.enemyShips||[]).map(ship=>ship.apiId)})===signature);
      if(primary.length!==1||evidence.finalForm===true&&primary[0].finalForm!==true||
        evidence.finalForm===false&&primary[0].finalForm===true||
        Number.isFinite(evidence.air)&&primary[0].enemyAirPower!==evidence.air)copy.evidenceConflict=true;
    }
    for(const field of ['finalForm','air'])if(evidence[field]!=null){
      if(row[field]!=null&&row[field]!==evidence[field])copy.evidenceConflict=true;
      else if(row[field]==null)copy[field]=evidence[field];
    }
    return copy;
  });
}

// `finalForm:null` means unlabelled, not provably unavailable in final form.
// Prefer labelled final formations for the displayed flagship but retain
// unlabelled candidates unless the map's post-clear policy proves otherwise.
function filterFormations(area,node,formations,stage,phase){
  const rows=Array.isArray(formations)?formations:[];
  if(stage==='priorCleared')stage=area==='7-2'&&node==='G'||area==='7-3'&&node==='E'?'after':'notCleared';
  if(!['before','final','after','notCleared'].includes(stage))return rows.slice();
  const after=row=>row.availability==='afterClear'||row.phase==='afterClear';
  const before=row=>row.availability==='beforeClear'||row.phase==='beforeClear';
  // A secondary-source formation with no stage annotation cannot inherit a
  // primary row's mutually exclusive stage merely from its list position.
  const unknownSecondary=row=>row.source==='kcwiki'&&row.finalForm==null&&row.availability==null;
  let out=rows.filter(row=>stage==='after'?!before(row):!after(row));
  if(stage==='before')out=out.filter(row=>row.finalForm!==true);
  // 3-5's notes fix E/G/H and the boss to final forms after clearance.
  // F has unlabelled alternatives and a documented low-HQ exception.
  // https://wikiwiki.jp/kancolle/北方海域/3-5
  // https://m.kcwiki.cn/wiki/3-5
  if(area==='3-5'&&['E','G','H','K'].includes(node)&&['final','after'].includes(stage))
    out=out.filter(row=>row.finalForm===true||unknownSecondary(row));
  // 4-5 T explicitly changes to the strengthened flagship on the final
  // battle, and restores its earlier formations after gauge destruction.
  // https://wikiwiki.jp/kancolle/西方海域/4-5
  if(area==='4-5'&&node==='T'&&stage==='final')out=out.filter(row=>row.finalForm===true||unknownSecondary(row));
  // These tables distinguish pre-battle and final-stage boss/raid fleets.
  // 3-5 F has unlabelled alternatives and remains deliberately unfiltered.
  const finalNodes={'5-6':['X','Z'],'7-3':['E','P'],'7-4':['M','P'],'7-5':['K','Q','T']};
  if(stage==='final'&&finalNodes[area]?.includes(node)&&out.some(row=>row.source!=='kcwiki'&&row.finalForm===true))
    out=out.filter(row=>row.finalForm===true||unknownSecondary(row));
  // The third-gauge last battle is accompanied by carriers at J. The source
  // does not prove equivalent availability rules for earlier gauges.
  if(area==='7-5'&&node==='J'&&stage==='final'&&phase==='gauge3')
    out=out.filter(row=>row.source==='kcwiki'||[3,4].includes(row.pattern));
  // 6-5 labels its final-stage fleets at each combat node. During the last
  // gauge battle use those documented fleets; after clear the ordinary
  // variants return. An unrelated secondary variant without stage evidence
  // remains unknown rather than inheriting the primary table's annotation.
  // https://wikiwiki.jp/kancolle/中部海域/6-5
  if(area==='6-5'&&stage==='final'&&out.some(row=>row.source!=='kcwiki'&&row.finalForm===true))
    out=out.filter(row=>row.finalForm===true||unknownSecondary(row));
  if(stage==='after'){
    const explicit=out.filter(after);
    if(explicit.length)out=out.filter(row=>after(row)||unknownSecondary(row));
    // 6-5 explicitly returns to non-final random formations after clear.
    // https://wikiwiki.jp/kancolle/中部海域/6-5
    else if(area==='6-5'||area==='7-3'&&['E','P'].includes(node)||area==='7-4'&&['M','P'].includes(node)||area==='4-5'&&node==='T')out=out.filter(row=>row.finalForm!==true);
  }
  // 5-4's permanent clear has its own documented boss pool.
  if(area==='5-4'&&node==='P'&&stage==='after')
    out=out.filter(row=>row.source==='kcwiki'||[1,2].includes(row.pattern));
  if(stage==='final'||stage==='after'&&area==='3-5')
    out=out.map((row,index)=>({row,index})).sort((a,b)=>Number(b.row.finalForm===true)-Number(a.row.finalForm===true)||a.index-b.index).map(x=>x.row);
  return out;
}

module.exports={encounterStage,formationPatterns,filterFormations,applyCrosscheckEvidence};
