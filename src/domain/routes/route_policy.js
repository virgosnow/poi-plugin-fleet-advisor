'use strict';
// User-selected reference policy: retain source records, use their existing
// numbers, and give a selected unknown random exit a 50% reference chance.
// Missing conditions and player-controlled exits remain separate cases.
// Source notes do not depend on a candidate fleet. Bound by text, not rule
// identity, so source edits and live reloads cannot reuse a stale description.
const noteCache=new Map();
const isPlayerChoice=a=>a?.status==='unknown'&&!a.tentative&&a.choiceKind==='player';
function referenceNote(note=''){
  if(noteCache.has(note))return noteCache.get(note);
  let cleaned=note;
  if(/[?？]/.test(cleaned))cleaned=cleaned.replace(/(\d(?:[\d.%~～/]+)?)[?？]/g,'$1');
  // Avoid quadratic unanchored scans on long imported notes with no sample caveat.
  if(cleaned.includes('样本不足')||cleaned.includes('样本少'))
    cleaned=cleaned.replace(/；?[^；。]*样本(?:不足|少)[^；。]*/g,'');
  cleaned=cleaned.replace(/（幅付きのため未確定）/g,'');
  if(noteCache.size>=512)noteCache.delete(noteCache.keys().next().value);
  noteCache.set(note,cleaned);return cleaned;
}
function effectiveRule(rule){
  if(rule.conditionUnknown)return {...rule,tentative:false,uncertain:true};
  if(rule.choiceKind==='player')return rule;
  return {...rule,tentative:false,uncertain:false,
    ...(rule.assumedTo?{to:rule.assumedTo,choices:undefined}:{}),
    note:referenceNote(rule.note||'')};
}
function referenceWeights(choices,shipCount){
  const weights=choices.map(choice=>({to:choice.to,
    probability:choice.weightByShipCount?.[shipCount]??choice.weight??null}));
  const missing=weights.filter(w=>!Number.isFinite(w.probability));
  if(!missing.length)return {weights};
  // One remaining weight is determined by the explicit numbers, not guessed.
  const known=weights.filter(w=>Number.isFinite(w.probability)).reduce((sum,w)=>sum+w.probability,0);
  if(missing.length===1&&known>=0&&known<=1)missing[0].probability=1-known;
  else if(weights.length===2)for(const weight of missing)weight.probability=.5;
  else return {weights,referencePathProbability:.5};
  return {weights};
}
// A terminal is a valid destination, never a source of further hops.
function isTerminal(map,node,phase){
  return map.deadEnds?.includes(node)||!!phase&&map.deadEnds?.includes(`${node}#${phase}`)||
    map.terminalNodes.includes(node)||map.bossNodes.includes(node);
}
function phasePoints(map,phase){
  if(!phase)return map.branchPoints;
  const scoped=new Set(map.branchPoints.filter(p=>p.phase===phase).map(p=>p.from));
  return map.branchPoints.filter(p=>(p.phase?p.phase===phase:!scoped.has(p.from))&&
    !isTerminal(map,p.from,phase)&&!map.unavailableByPhase?.[phase]?.includes(p.from));
}
// The exits at 5-6 C1 and Q2 depend solely on the approach. Even a
// fleetless preview can resolve them, unlike mixed hull / LoS rules.
function historyExit(map,node,phase,visited){
  const rules=map.machineRules?.[`${node}#${phase}`]??map.machineRules?.[node];
  if(!rules?.[0]?.when?.pathIncludes||!rules.every(r=>r.to&&(r.when===true||r.when.pathIncludes)))return;
  return rules.find(r=>r.when===true||visited.has(r.when.pathIncludes))?.to;
}
module.exports={effectiveRule,referenceWeights,isPlayerChoice,isTerminal,phasePoints,historyExit};
