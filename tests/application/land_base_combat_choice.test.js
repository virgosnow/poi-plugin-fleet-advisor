'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {createLandBaseCombatSelector}=require('../../src/application/land_base_combat_choice');
const result=(completed,sVictories=0,status='estimated')=>({status,diagnostics:{journeys:{samples:32,completed},
  target:{id:'M',visits:completed,sVictories},nodes:[]}});
const bases=target=>[{rid:1,targets:['M','M']},{rid:2,targets:target}];
const args=()=>({store:require('../helpers/workbench_fixture')(),report:{scheme:{ships:[{id:1}]},route:{area:'6-5'}},option:{key:'x'},proposal:{bases:bases(['B','B']),warnings:['原提示']}});
const paths={optionPaths:()=>[['B','F','I','M']],fleetPaths:()=>[['B','F','I','M']],orderedPathNodes:p=>p[0]};
test('6-4 compares the refilled existing team and prefers its lower setup cost on matched ties',t=>{
 const planner=require('../../src/recommendation/land_base'),setup=require('../helpers/land_base_economy_fixture');
 t.mock.method(planner,'improveSurfacePatrols',(_store,{bases})=>bases);
 t.mock.method(planner,'validatePlan',()=>({valid:true,issues:[]}));
 const localPaths={fleetPaths:()=>[['B','D','C','F','N']],orderedPathNodes:p=>p[0]};
 const run=firstWins=>{
   const {store,bases}=setup(),seen=[];
   const selector=createLandBaseCombatSelector({paths:localPaths,now:()=>0,aircraft:()=>[],prioritize:()=>({changed:false}),
     assess:({landBases})=>{
       const active=landBases.find(b=>b.targets?.length);seen.push(active);
       return {status:'estimated',diagnostics:{journeys:{samples:1024,completed:600},
         target:{id:'N',visits:600,sVictories:active.rid===1?firstWins:350},nodes:[]}};
     }});
   const out=selector({store,report:{valid:true,scheme:{ships:[{id:1}]},route:{area:'6-4'}},
     option:{key:'6-4',arrivalMode:'boss'},proposal:{bases,warnings:['第 2 航空队换装后需完成转场和补给']}});
   return {out,seen,store};
 };
 const close=run(350);assert.equal(close.out.proposal.bases.find(b=>b.targets.length).rid,1);
 assert(close.seen.some(b=>b.rid===1&&b.slots.every(s=>s.assumeResupply)));
 assert(close.out.proposal.warnings.some(s=>s.includes('按补满后比较')));
 assert(!close.out.proposal.warnings.some(s=>s.includes('第 2 航空队换装')));
 assert.deepEqual(close.store.info.airbase[0].api_plane_info.map(s=>s.api_count),[11,11,10,12]);
 assert.equal(run(340).out.proposal.bases.find(b=>b.targets.length).rid,2,'even a small score gain wins');
 assert.equal(run(300).out.proposal.bases.find(b=>b.targets.length).rid,2,'a material combat improvement remains available');
});
test('safe arrivals take priority over Boss S; the best plan is reused',()=>{
 let calls=0,priors=0;
 const selector=createLandBaseCombatSelector({paths,prioritize:(_s,{diagnostics})=>{priors++;assert.equal(diagnostics.journeys.completed,5);return {
   changed:true,bases:bases(['I','F']),alternatives:[bases(['I','I']),bases(['B','I'])],warnings:['换装']};},
   assess:({landBases})=>{calls++;const first=landBases[1].targets.join('');return first==='BB'?result(5,1):first==='IF'?result(3,2):first==='II'?result(9,0):result(8,1);},now:()=>0});
 const input=args(),choice=selector(input);
 assert.deepEqual(choice.proposal.bases[1].targets,['I','I']);assert.deepEqual(choice.proposal.warnings,['原提示','换装']);
 assert.equal(choice.assessment.diagnostics.journeys.completed,9);assert.equal(calls,4);assert.equal(priors,1);
 assert.strictEqual(selector(input),choice);assert.equal(calls,4);
});
test('6-5 assesses only the selected bases with the final budget and reuses the forecast',()=>{
 const calls=[];
 const selector=createLandBaseCombatSelector({paths,finalize:true,now:()=>0,aircraft:()=>[],
   prioritize:()=>({changed:true,bases:bases(['I','I']),warnings:[]}),
   assess:({landBases,samples,adaptive})=>{
     const target=landBases[1].targets.join('');calls.push([target,samples||32,!!adaptive]);
     return {...result(target==='II'?15:4),samples:samples||32};
   }});
 const input=args(),selected=selector(input);
 assert.equal(selected.assessment.samples,1024);
 assert.deepEqual(selected.proposal.bases[1].targets,['I','I']);
 assert.strictEqual(selector(input),selected);
 assert.deepEqual(calls,[['BB',32,false],['II',32,false],['II',1024,true]]);
});
test('6-5 keeps the strike baseline on tied outcomes but can still select a better escorted fit',()=>{
 const {store,report,option,landBases}=require('../helpers/air_support_fixture')();
 const planner=require('../../src/recommendation/land_base');
 for(let id=500;id<508;id++){
   store.const.$equips[id]={...store.const.$equips[113],api_id:id,api_name:`护航${id}`,api_tyku:14};
   store.info.equips[id]={api_id:id,api_slotitem_id:id,api_alv:7,api_level:0};
 }
 for(const team of landBases)team.targetsLocked=true;
 const proposal=planner.recommendLandBases(store,{area:'6-5',bases:landBases,scheme:report.scheme,routeNodes:option.nodes});
 const attacks=bases=>bases.map(team=>planner.inspectSquadron(store,team).slots.filter(slot=>slot.type===47).length);
 for(const benefit of [false,true]){
   const select=createLandBaseCombatSelector({now:()=>0,assess:({landBases})=>{
     const escorted=attacks(landBases).every(n=>n===2||n===3)&&attacks(landBases)[0]===2;
     return result(24,benefit&&escorted?15:10);
   }});
   const choice=select({store,report,option,proposal});
   assert.deepEqual(attacks(choice.proposal.bases),benefit?[2,3]:[3,3]);
   assert.equal(choice.assessment.diagnostics.target.sVictories,benefit?15:10);
   assert.deepEqual(choice.proposal.bases.map(team=>team.targets),[['M','M'],['M','M']]);
 }
});

test('unknown, tied, worse or incomplete results do not displace original',()=>{
 for(const candidate of [result(5,1),result(4,5),result(9,2,'unknown')]){
   let calls=0;const selector=createLandBaseCombatSelector({paths,now:()=>0,prioritize:()=>({changed:true,bases:bases(['I','F'])}),
     assess:()=>++calls===1?result(5,1):candidate});
   assert.deepEqual(selector(args()).proposal.bases[1].targets,['B','B']);
 }
});
test('budget exhaustion leaves original plan instead of picking from incomplete comparisons',()=>{
 let clock=0,calls=0;const selector=createLandBaseCombatSelector({paths,budgetMs:20,now:()=>clock,
   prioritize:()=>({changed:true,bases:bases(['I','F']),alternatives:[bases(['I','I'])]}),
   assess:()=>{calls++;if(calls===2)clock=25;return calls===1?result(5):result(15);}});
 const input=args(),first=selector(input);
 assert.deepEqual(first.proposal.bases[1].targets,['B','B']);assert.equal(calls,2);
 assert(first.proposal.warnings.some(text=>text.includes('超时')));
 clock=0;selector(input);assert(calls>2,'an incomplete comparison must not be cached');
});
test('equal arrival and boss S may prefer a lower worst en-route risk with a clear caveat',()=>{
 const original=result(5),candidate=result(5);original.diagnostics.nodes=[{id:'I',severe:16,visits:24}];
 candidate.diagnostics.nodes=[{id:'I',severe:15,visits:24}];let calls=0;
 const selector=createLandBaseCombatSelector({paths,now:()=>0,prioritize:()=>({changed:true,bases:bases(['B','I'])}),
   assess:()=>++calls===1?original:candidate});
 const chosen=selector(args());assert.deepEqual(chosen.proposal.bases[1].targets,['B','I']);
 assert(chosen.proposal.warnings.some(row=>row.includes('样本有限')));
});
test('in-place account and master updates invalidate a cached comparison',()=>{
 let calls=0;const selector=createLandBaseCombatSelector({paths,now:()=>0,prioritize:()=>({changed:false}),
   assess:()=>{calls++;return result(5);}});
 const input=args();input.store.info.equips[1]={api_slotitem_id:1,level:0};input.store.const.$equips[1]={api_tyku:3};
 selector(input);selector(input);assert.equal(calls,1);
 input.store.info.ships[1].api_nowhp=9;selector(input);assert.equal(calls,2);
 input.store.info.equips[1].level=1;selector(input);assert.equal(calls,3);
 input.store.const.$equips[1].api_tyku=4;selector(input);assert.equal(calls,4);
});
test('risk optimization receives the fleet-checked path, not impossible branches in a merged option',()=>{
 const route=['B','F','I','J','M'];let seen;
 const actual={...paths,optionPaths:()=>[['B','C','D','G','M'],route],fleetPaths:()=>[route]};
 const selector=createLandBaseCombatSelector({paths:actual,now:()=>0,
   assess:()=>result(5),prioritize:(_store,input)=>{seen=input.routeNodes;return {changed:false};}});
 selector(args());assert.deepEqual(seen,route);assert(!seen.includes('C'));assert(!seen.includes('G'));
});
test('selector fingerprint also invalidates the underlying combat cache for in-place HP changes',t=>{
 const planner=require('../../src/recommendation/land_base');t.mock.method(planner,'validatePlan',()=>({valid:true,issues:[]}));
 const {createCombatAssessment}=require('../../src/application/combat_assessment');let calls=0;
 const p={optionPaths:o=>[o.nodes],fleetPaths:()=>[['B','M']]};
 const assess=createCombatAssessment({plans:p,profileForRoute:()=>({status:'known',routePaths:[{nodes:['B','M']}]}),
   evaluate:store=>{calls++;return result(store.info.ships[1].api_nowhp);}});
 const selector=createLandBaseCombatSelector({paths,assess,now:()=>0,prioritize:()=>({changed:false})});
 const input=args();input.option.nodes=['B','M'];input.report.valid=true;input.store.info.ships[1].api_nowhp=5;
 assert.equal(selector(input).assessment.diagnostics.journeys.completed,5);
 input.store.info.ships[1].api_nowhp=6;
 assert.equal(selector(input).assessment.diagnostics.journeys.completed,6);assert.equal(calls,2);
});
test('an incomplete snapshot bypasses the underlying cache for original and candidate',()=>{
 const flags=[];const selector=createLandBaseCombatSelector({paths,now:()=>0,
   prioritize:()=>({changed:true,bases:bases(['I','F'])}),
   assess:args=>{flags.push(args.bypassCache);return result(flags.length===1?5:7);}});
 const input=args();input.store={};selector(input);assert.deepEqual(flags,[true,true]);
});


test('a transient forecast timeout is not cached by the land-base selector',()=>{
 let calls=0;const selector=createLandBaseCombatSelector({paths,now:()=>0,prioritize:()=>({changed:false}),
   assess:()=>++calls===1?{status:'unknown',reasonCode:'timeBudgetExceeded',reasons:['time limit reached']}:result(5)});
 const input=args();assert.equal(selector(input).assessment.status,'unknown');
 assert.equal(selector(input).assessment.status,'estimated');assert.equal(calls,2);
});
test('a transient forecast timeout is not cached by combat assessment',()=>{
 const {createCombatAssessment}=require('../../src/application/combat_assessment');let calls=0;
 const plans={optionPaths:()=>[['B','M']],fleetPaths:()=>[['B','M']]};
 const assess=createCombatAssessment({plans,profileForRoute:()=>({status:'known',routePaths:[{nodes:['B','M']}]}),
   evaluate:()=>++calls===1?{status:'unknown',reasonCode:'timeBudgetExceeded',reasons:['time limit reached']}:result(5)});
 const input={store:require('../helpers/workbench_fixture')(),report:{valid:true,scheme:{ships:[{id:1}]},route:{area:'6-5'}},option:{key:'x'}};
 assert.equal(assess(input).status,'unknown');assert.equal(assess(input).status,'estimated');assert.equal(calls,2);
});


test('overwhelming disadvantage commits a whole squadron to reachable en-route threats even when Boss S falls',()=>{
 const original=result(2,2);original.balance={rank:0};const candidate=result(5,1);candidate.balance={rank:0};
 let calls=0;const selector=createLandBaseCombatSelector({paths,now:()=>0,
   prioritize:()=>({changed:true,bases:bases(['F','I'])}),assess:()=>++calls===1?original:candidate});
 const input=args();input.proposal.bases=bases(['M','M']);const choice=selector(input);
 assert.deepEqual(choice.proposal.bases[1].targets,['F','I']);assert.strictEqual(choice.assessment,candidate);
 assert(choice.proposal.warnings.some(text=>text.includes('支援道中')));
});
test('overwhelming disadvantage keeps a reachable forward plan if its new forecast times out',()=>{
 const original=result(1,0);original.balance={rank:0};let calls=0;
 const selector=createLandBaseCombatSelector({paths,now:()=>0,prioritize:()=>({changed:true,bases:bases(['I','I'])}),
   assess:()=>++calls===1?original:{status:'unknown',reasonCode:'timeBudgetExceeded',reasons:['time limit reached']}});
 const input=args();input.proposal.bases=bases(['M','M']);const choice=selector(input);
 assert.deepEqual(choice.proposal.bases[1].targets,['I','I']);assert.equal(choice.assessment.status,'unknown');
});
test('cannot override locked or unavailable forward support and explains the limitation',()=>{
 const original=result(0);original.balance={rank:0};const selector=createLandBaseCombatSelector({paths,now:()=>0,
   prioritize:()=>({changed:false}),assess:()=>original});
 const input=args();input.proposal.bases=bases(['M','M']);const choice=selector(input);
 assert.deepEqual(choice.proposal.bases[1].targets,['M','M']);assert(choice.proposal.warnings.some(t=>t.includes('未找到可确认的道中')));
});


test('one squadron split gains arrival priority even when Boss S decreases',()=>{
 const original=result(4,3),candidate=result(8,2);original.balance={rank:1};candidate.balance={rank:1};
 const single=t=>[{rid:1,targets:t}];let calls=0;
 const selector=createLandBaseCombatSelector({paths,now:()=>0,prioritize:()=>({changed:true,bases:single(['C','N'])}),
  assess:()=>++calls===1?{...original,diagnostics:{...original.diagnostics,target:{...original.diagnostics.target,id:'N'}}}:
    {...candidate,diagnostics:{...candidate.diagnostics,target:{...candidate.diagnostics.target,id:'N'}}}});
 const input=args();input.report.route.area='6-4';input.proposal.bases=single(['N','N']);
 assert.deepEqual(selector(input).proposal.bases[0].targets,['C','N']);
});
test('when safe arrivals tie, Boss S victory after night combat breaks the tie',()=>{
 let calls=0;const selector=createLandBaseCombatSelector({paths,now:()=>0,prioritize:()=>({changed:true,bases:bases(['F','I'])}),
  assess:()=>++calls===1?result(8,2):result(8,4)});
 const choice=selector(args());assert.deepEqual(choice.proposal.bases[1].targets,['F','I']);
 assert.equal(choice.assessment.diagnostics.target.sVictories,4);
});
test('other Boss maps break equal arrival and S results using sufficiently observed flagship damage',()=>{
 for(const area of ['6-4','6-5']){
  for(const mode of ['comparable','few-visits','unknown','different-visits','branches','non-boss']){
   const original=result(mode==='few-visits'?7:12,2),candidate=result(mode==='few-visits'?7:12,2);
   original.diagnostics.target.flagshipDamage=.2;candidate.diagnostics.target.flagshipDamage=mode==='unknown'?null:.6;
   if(mode==='different-visits'){
     candidate.diagnostics.target.visits--;
     candidate.diagnostics.target.sVictories=1;
   }
   if(mode==='branches')for(const reading of [original,candidate])reading.diagnostics.branches=[
    {path:['A','M'],weight:.5,journeys:{samples:32,completed:12},target:{visits:12,sVictories:2}},
    {path:['B','M'],weight:.5,journeys:{samples:32,completed:12},target:{visits:12,sVictories:2}}];
   const next=bases(['I','I']);
   const selector=createLandBaseCombatSelector({paths,now:()=>0,prioritize:()=>({changed:true,bases:next}),
    assess:({landBases})=>landBases===next?candidate:original});
   const input=args();input.report.route.area=area;input.option.arrivalMode=mode==='non-boss'?'node':'boss';
   const selected=selector(input);
   assert.equal(selected.proposal.bases===next,mode==='comparable',`${area}: ${mode}`);
  }
 }
});
test('aircraft fits are compared for both en-route and boss without changing target waves',()=>{
 const initial=bases(['I','I']),forward=bases(['I','I']),boss=bases(['I','I']);
 initial[0].slots=['boss original'];initial[1].slots=['forward original'];
 forward[0].slots=['boss original'];forward[1].slots=['three attackers'];
 boss[0].slots=['four attackers'];boss[1].slots=['forward original'];
 const seen=[];const selector=createLandBaseCombatSelector({paths,now:()=>0,prioritize:()=>({changed:false}),
  aircraft:(_store,input)=>input.bases===initial?[forward,boss]:[],
  assess:({landBases})=>{seen.push(landBases);return landBases===forward?result(10,1):landBases===boss?result(8,6):result(7,2);}});
 const input=args();input.proposal.bases=initial;const chosen=selector(input);
 assert.equal(seen.length,3);assert.strictEqual(chosen.proposal.bases,forward);
 assert.deepEqual(chosen.proposal.bases.map(b=>b.targets),[['M','M'],['I','I']]);
 assert(chosen.proposal.warnings.some(t=>t.includes('有限战况场景')));
});
test('a second comparison can improve both squadrons without reusing one plane',()=>{
 const initial=bases(['I','I']),forward=bases(['I','I']),both=bases(['I','I']);
 initial[0].slots=[1];initial[1].slots=[2];forward[0].slots=[1];forward[1].slots=[3];both[0].slots=[4];both[1].slots=[3];
 const selector=createLandBaseCombatSelector({paths,now:()=>0,prioritize:()=>({changed:false}),
  aircraft:(_s,{bases:current})=>current===initial?[forward]:current===forward?[both]:[],
  assess:({landBases})=>landBases===both?result(12,3):landBases===forward?result(10,2):result(7,1)});
 const input=args();input.proposal.bases=initial;const chosen=selector(input);
 assert.strictEqual(chosen.proposal.bases,both);assert.equal(chosen.assessment.diagnostics.journeys.completed,12);
});
test('later aircraft exchanges remain eligible after two-team fit alternatives',()=>{
 const initial=bases(['I','I']);
 const candidates=Array.from({length:16},(_,i)=>bases(['I','I']).map((base,index)=>({...base,tag:index?i:undefined})));
 const selector=createLandBaseCombatSelector({paths,now:()=>0,prioritize:()=>({changed:false}),
  aircraft:(_s,{bases:current})=>current===initial?candidates:[],
  assess:({landBases})=>landBases===candidates[15]?result(10,1):result(5,0)});
 const input=args();input.proposal.bases=initial;
 assert.strictEqual(selector(input).proposal.bases,candidates[15]);
});
test('overwhelming disadvantage accepts one forward wave from the only sortie squadron',()=>{
 const initial=result(1,0);initial.balance={rank:0};const next=result(3,0);let calls=0;
 const one=targets=>[{rid:1,targets}];const selector=createLandBaseCombatSelector({paths,now:()=>0,
  prioritize:()=>({changed:true,bases:one(['C','M'])}),assess:()=>++calls===1?initial:next});
 const input=args();input.report.route.area='6-4';input.proposal.bases=one(['M','M']);
 assert.deepEqual(selector(input).proposal.bases[0].targets,['C','M']);
});

test('7-4 prioritizes S per sortie over more arrivals, including rank-zero forecasts',()=>{
 const one=(targets,slots=[])=>[{rid:1,targets,slots}];
 const initial=one(['P','P'],['original']),split=one(['E','P'],['original']),four=one(['P','P'],['four']);
 const readings=new Map([[initial,[25,5]],[split,[29,2]],[four,[24,9]]]);
 const selector=createLandBaseCombatSelector({paths,now:()=>0,
  prioritize:()=>({changed:true,bases:split}),aircraft:(_s,{bases})=>bases===initial?[four]:[],
  assess:({landBases})=>{const [arrival,s]=readings.get(landBases);const r=result(arrival,s);r.balance={rank:0};r.diagnostics.target.id='P';return r;}});
 const input=args();input.report.route.area='7-4';input.proposal.bases=initial;
 const chosen=selector(input);assert.strictEqual(chosen.proposal.bases,four);
 assert.equal(chosen.assessment.diagnostics.target.sVictories,9);
 assert(!chosen.proposal.warnings.some(t=>t.includes('支援道中')));
});

test('7-4 prioritizes flagship sinking per sortie over S and arrivals',()=>{
 const one=slots=>[{rid:1,targets:['P','P'],slots}],initial=one(['fighters']),strike=one(['attackers']);
 const selector=createLandBaseCombatSelector({paths,now:()=>0,prioritize:()=>({changed:false}),
  aircraft:(_s,{bases})=>bases===initial?[strike]:[],
  assess:({landBases})=>{const a=landBases===initial?[28,8,8]:[25,5,14],r=result(a[0],a[1]);
   r.diagnostics.target.id='P';r.diagnostics.target.flagshipSunk=a[2];return r;}});
 const input=args();input.report.route.area='7-4';input.proposal.bases=initial;
 assert.strictEqual(selector(input).proposal.bases,strike);
});

test('7-4 weights flagship sinking by route branch and does not treat missing data as zero',()=>{
 const one=slots=>[{rid:1,targets:['P','P'],slots}],initial=one(['old']),strike=one(['new']);
 let missing=false;
 const selector=createLandBaseCombatSelector({paths,now:()=>0,prioritize:()=>({changed:false}),
  aircraft:(_s,{bases})=>bases===initial?[strike]:[],
  assess:({landBases})=>{const r=result(20,5),better=landBases===strike;r.diagnostics.target.id='P';
   r.diagnostics.target.flagshipSunk=better?12:10;
   r.diagnostics.branches=[{path:['A','P'],weight:.7,journeys:{samples:32,completed:20},target:{visits:20,sVictories:5,flagshipSunk:better?14:10}},
    {path:['B','P'],weight:.3,journeys:{samples:32,completed:20},target:{visits:20,sVictories:5,...(!missing?{flagshipSunk:better?8:10}:{})}}];return r;}});
 const input=args();input.report.route.area='7-4';input.proposal.bases=initial;
 assert.strictEqual(selector(input).proposal.bases,strike);
 missing=true;input.store={};assert.strictEqual(selector(input).proposal.bases,initial);
});

test('7-4 compares a conditional target battle when no scenario reaches Boss',()=>{
 const one=slots=>[{rid:1,targets:['P','P'],slots}],initial=one(['fighters']),strike=one(['four attackers']);
 let conditionalCalls=0;
 const selector=createLandBaseCombatSelector({paths,now:()=>0,prioritize:()=>({changed:false}),
  aircraft:(_s,{bases})=>bases===initial?[strike]:[],assess:({landBases,conditionalTarget})=>{
   const r=result(conditionalTarget?32:0,0);r.diagnostics.target.id='P';
   r.diagnostics.target.flagshipSunk=conditionalTarget?(landBases===strike?8:2):0;
   if(conditionalTarget)conditionalCalls++;return r;}});
 const input=args();input.report.route.area='7-4';input.proposal.bases=initial;
 const chosen=selector(input);assert.strictEqual(chosen.proposal.bases,strike);
 assert.equal(chosen.assessment.diagnostics.journeys.completed,0,'the displayed route forecast remains unchanged');
 assert(conditionalCalls>=2);assert(chosen.proposal.warnings.some(w=>w.includes('到达样本不足')));
});
test('7-4 does not prefer a few arrivals with no kills over a stronger target fit',()=>{
 const initial=[{rid:1,targets:['P','P'],slots:['strike']}],split=[{rid:1,targets:['L','P'],slots:['strike']}];
 const selector=createLandBaseCombatSelector({paths,now:()=>0,prioritize:()=>({changed:true,bases:split}),aircraft:()=>[],
  assess:({landBases,conditionalTarget})=>{const splitPlan=landBases===split,r=result(conditionalTarget?32:splitPlan?3:0,0);
   r.diagnostics.target.id='P';r.diagnostics.target.flagshipSunk=conditionalTarget?(splitPlan?2:8):0;return r;}});
 const input=args();input.report.route.area='7-4';input.proposal.bases=initial;
 assert.strictEqual(selector(input).proposal.bases,initial);
});
test('7-4 compares conditional flagship damage when all flagship kill samples tie',()=>{
 const initial=[{rid:1,targets:['J','P'],slots:['fighter-heavy']}],strike=[{rid:1,targets:['P','P'],slots:['four attackers']}];
 const make=(report,available=true)=>createLandBaseCombatSelector({paths,now:()=>0,prioritize:()=>({changed:false}),
  aircraft:(_s,{bases})=>bases===initial?[strike]:[],assess:({landBases,conditionalTarget})=>{
   const next=landBases===strike,r=result(conditionalTarget?32:next?0:1,0);r.diagnostics.target.id='P';
   r.diagnostics.target.flagshipSunk=0;
   if(conditionalTarget&&available)r.diagnostics.target.flagshipDamage=next?.4:.1;
   return r;}})(report);
 const input=args();input.report.route.area='7-4';input.proposal.bases=initial;
 const chosen=make(input);assert.strictEqual(chosen.proposal.bases,strike);
 assert(chosen.proposal.warnings.some(text=>text.includes('道中损伤')));
 assert.strictEqual(make(input,false).proposal.bases,initial,'unknown damage is not invented or treated as zero');
});
test('7-4 does not overreact to tiny conditional damage differences',()=>{
 const initial=[{rid:1,targets:['J','P'],slots:['one']}],candidate=[{rid:1,targets:['P','P'],slots:['two']}];
 const selector=createLandBaseCombatSelector({paths,now:()=>0,prioritize:()=>({changed:false}),
  aircraft:(_s,{bases})=>bases===initial?[candidate]:[],assess:({landBases,conditionalTarget})=>{
   const next=landBases===candidate,r=result(conditionalTarget?32:next?0:1,0);r.diagnostics.target.id='P';
   r.diagnostics.target.flagshipSunk=0;if(conditionalTarget)r.diagnostics.target.flagshipDamage=next?.409:.4;return r;}});
 const input=args();input.report.route.area='7-4';input.proposal.bases=initial;
 assert.strictEqual(selector(input).proposal.bases,initial);
});
test('7-4 uses matched flagship damage when a lone kill is based on too few boss visits',()=>{
 const initial=[{rid:1,targets:['J','P'],slots:['one']}],candidate=[{rid:1,targets:['P','P'],slots:['two']}];
 const selector=createLandBaseCombatSelector({paths,now:()=>0,prioritize:()=>({changed:false}),
  aircraft:(_s,{bases})=>bases===initial?[candidate]:[],assess:({landBases,conditionalTarget})=>{
   const next=landBases===candidate,r=result(conditionalTarget?32:next?2:3,0);r.diagnostics.target.id='P';
   r.diagnostics.target.flagshipSunk=conditionalTarget?0:next?0:1;
   if(conditionalTarget)r.diagnostics.target.flagshipDamage=next?.4:.1;return r;}});
 const input=args();input.report.route.area='7-4';input.proposal.bases=initial;
 assert.strictEqual(selector(input).proposal.bases,candidate);
});
test('7-4 compares a mixed refit with both concentrated and split boss waves',t=>{
 const planner=require('../../src/recommendation/land_base');t.mock.method(planner,'validatePlan',()=>({valid:true,issues:[]}));
 const initial=[{rid:1,targets:['J','P'],slots:['old']}],mixed=[{rid:1,targets:['J','P'],slots:['mixed']}];
 const selector=createLandBaseCombatSelector({paths,now:()=>0,prioritize:()=>({changed:false}),
  aircraft:(_s,{bases})=>bases===initial?[mixed]:[],assess:({landBases,conditionalTarget})=>{
   const base=landBases[0],r=result(conditionalTarget?32:0,0);r.diagnostics.target.id='P';
   r.diagnostics.target.flagshipSunk=0;
   if(conditionalTarget)r.diagnostics.target.flagshipDamage=base.slots[0]==='mixed'&&base.targets[0]==='P'?.5:.1;
   return r;}});
 const input=args();input.report.route.area='7-4';input.proposal.bases=initial;
 const selected=selector(input).proposal.bases[0];assert.deepEqual(selected.targets,['P','P']);assert.deepEqual(selected.slots,['mixed']);
});

test('7-4 keeps both boss waves when a split raises arrival but lowers S',()=>{
 const one=targets=>[{rid:1,targets}],initial=one(['P','P']),split=one(['E','P']);let calls=0;
 const selector=createLandBaseCombatSelector({paths,now:()=>0,prioritize:()=>({changed:true,bases:split}),
  aircraft:()=>[],assess:()=>{const r=++calls===1?result(25,6):result(29,3);r.balance={rank:0};r.diagnostics.target.id='P';return r;}});
 const input=args();input.report.route.area='7-4';input.proposal.bases=initial;
 assert.strictEqual(selector(input).proposal.bases,initial);
});

test('7-4 second aircraft fit also prefers S over arrivals',()=>{
 const one=slots=>[{rid:1,targets:['P','P'],slots}],initial=one([1]),first=one([2]),second=one([3]);
 const selector=createLandBaseCombatSelector({paths,now:()=>0,prioritize:()=>({changed:false}),
  aircraft:(_s,{bases})=>bases===initial?[first]:bases===first?[second]:[],
  assess:({landBases})=>{const values=landBases===initial?[20,2]:landBases===first?[22,4]:[21,7];
   const r=result(...values);r.diagnostics.target.id='P';return r;}});
 const input=args();input.report.route.area='7-4';input.proposal.bases=initial;
 assert.strictEqual(selector(input).proposal.bases,second);
});

test('7-4 can restore an unlocked split to both boss waves without overriding a target lock',t=>{
 const planner=require('../../src/recommendation/land_base');t.mock.method(planner,'validatePlan',()=>({valid:true,issues:[]}));
 const initial=[{rid:1,targets:['E','P']}];
 const selector=createLandBaseCombatSelector({paths,now:()=>0,prioritize:()=>({changed:false}),aircraft:()=>[],
  assess:({landBases})=>{const r=result(25,landBases[0].targets[0]==='P'?8:3);r.diagnostics.target.id='P';return r;}});
 const input=args();input.report.route.area='7-4';input.proposal.bases=initial;
 assert.deepEqual(selector(input).proposal.bases[0].targets,['P','P']);
 const locked=args();locked.report.route.area='7-4';locked.proposal.bases=[{rid:1,targets:['E','P'],targetsLocked:true}];
 assert.deepEqual(selector(locked).proposal.bases[0].targets,['E','P']);
});

test('active gauges reward kills while cleared gauges reward S',()=>{
  const initial=[{rid:1,targets:['M','M'],slots:['fighters']}],strike=[{rid:1,targets:['M','M'],slots:['attackers']}];
  const selector=createLandBaseCombatSelector({paths,now:()=>0,prioritize:()=>({changed:false}),
    aircraft:(_store,{bases})=>bases===initial?[strike]:[],
    assess:({landBases})=>{const better=landBases===strike,r=result(better?20:25,better?3:4);
      r.diagnostics.target.flagshipSunk=better?12:4;return r;}});
  const input=args();input.option.arrivalMode='boss';input.report.route.targetNodes=['M'];input.proposal.bases=initial;
  for(const stage of ['before','unknown','after','final']){
    input.report.route.encounterStage=stage;
    assert.strictEqual(selector(input).proposal.bases,['before','final'].includes(stage)?strike:initial,stage);
  }
  input.option.arrivalMode='node';assert.strictEqual(selector(input).proposal.bases,initial);
});
