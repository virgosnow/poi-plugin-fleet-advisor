'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {audit,checkFormation,checkObservations}=require('../../../tools/data/audit-air');
const {getEncounter}=require('../../../src/shared/route_data');
const {formationPatterns}=require('../../../src/domain/combat/encounter_stage');

test('shipped enemy aircraft agree with all normal route stages and observed fleet sequences',()=>{
  const report=audit();
  assert.deepEqual(report.errors,[]);
  assert.equal(report.maps,37);assert(report.nodes>=300&&report.formations>=1258);
  assert(report.ships>=131&&report.baseFormations>=159&&report.observations>=139);
  // Full stage paths after correcting terminal exits and approach-dependent forks.
  assert.equal(report.paths,377);assert.equal(report.pathChecks,4*report.paths);
  for(const id of [1971,1974,2061])assert(report.estimated.includes(id));
});

test('audit catches internally consistent wrong air lines, unresolved slots, and incorrect independent base notes',()=>{
  const p=formationPatterns(getEncounter('7-4').nodes.P).find(r=>r.pattern===5);
  const errors=[];
  assert.deepEqual(checkFormation(p,'7-4 P#5',errors),{power:136,base:137});
  assert.deepEqual(errors,[]);
  checkFormation({...p,enemyAirPower:154,airSuperiority:231,airSupremacy:462},'7-4 P#5',errors);
  assert.match(errors.join('\n'),/7-4 P#5.*2061.*154.*136/);
  assert(errors.some(s=>s.includes('204/408')));
  const combined=formationPatterns(getEncounter('6-5').nodes.M)[0];
  const issues=[];
  checkFormation({...combined,enemyAirPowerNote:'基地航空隊に対しては209'},'6-5 M#1',issues);
  checkFormation({...combined,escortFleet:{enemyShips:[{apiId:-1}]}},'6-5 M#1',issues);
  assert(issues.some(s=>s.includes('215')));assert(issues.some(s=>s.includes('分槽缺失')));
});

test('audit distinguishes a missing carrier air value from a verified no-combat-plane fleet',()=>{
  const errors=[],row=formationPatterns(getEncounter('6-4').nodes.H)[0];
  checkFormation({...row,enemyAirPower:null,airSuperiority:null,airSupremacy:null},'6-4 H#1',errors);
  assert.match(errors[0],/6-4 H#1.*缺失.*24/);
  const scout=formationPatterns(getEncounter('7-4').nodes.J)[0],problems=[];
  assert.deepEqual(checkFormation(scout,'7-4 J#1',problems),{power:0,base:2});
  assert.deepEqual(problems,[]);
});

test('nested observed groups require the complete ordered fleet and its own power',()=>{
  const patterns=formationPatterns(getEncounter('6-4').nodes.K),report={errors:[],observations:0};
  const row={ids:[1618,1543,1527,1554,1576,1576],airPower:132,count:1};
  checkObservations({rows:[row],incoming:{M:{rows:[{...row,airPower:126}],strata:[{
    minHqLevel:112,maxHqLevel:112,rows:[{...row,ids:row.ids.slice().reverse()}]}]}}},'6-4 K',patterns,report);
  assert.equal(report.observations,3);assert.equal(report.errors.length,2);
  assert.match(report.errors[0],/via M.*126/);assert.match(report.errors[1],/112.*未收录/);
});
