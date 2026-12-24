'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {withoutClaimed,updateClaimBaselines,withoutFreshClaims}=require('../../src/ui/components/quest_selection');
const quests=require('../../data/quests/requirements.json').quests;
test('only explicit claimed task ids clear preselection, including practice unknowns',()=>{
  const quest=quests.find(q=>q.code==='B1'),selected=['B1','P-unknown-991','P368'];
  assert.equal(withoutClaimed(selected,{known:true,complete:false,tasks:[]}),selected);
  assert.equal(withoutClaimed(selected,{known:false,claimedTaskIds:[quest.ids[0]]}),selected);
  assert.deepEqual(withoutClaimed(selected,{known:true,complete:false,claimedTaskIds:[quest.ids[0],991,368]}),['P-unknown-991','P368']);
  assert.equal(withoutClaimed(selected,{known:true,complete:true,tasks:[{api_no:368}]}),selected);
  assert.deepEqual(withoutClaimed(['B35','Bm7'],{known:true,claimedTaskIds:[267],tasks:[]}),['B35','Bm7']);
  assert.deepEqual(withoutClaimed(['B1'],{known:true,claimedTaskIds:[quest.ids[0]],tasks:[{api_no:quest.ids[0]}]}),['B1']);
  assert.deepEqual(withoutClaimed(['P368'],{known:true,complete:true,tasks:[{api_no:368,api_state:3}]}),['P368']);
  assert.equal(withoutClaimed(['unrecognized'],{known:true,complete:true,tasks:[]})[0],'unrecognized');
});

const stream=(seq,events=[],accountKey='account',sessionId='session')=>({accountKey,sessionId,seq,events});
const state=(claimEvents,tasks=[])=>({known:true,tasks,claimEvents});
const claim=(seq,taskId)=>({seq,taskId});

test('fresh periodic claim clears only the selected generation, not history',()=>{
  const selected=['Bq4'],old=stream(2,[claim(1,862)]);
  const baseline=updateClaimBaselines(null,selected,old);
  assert.equal(withoutFreshClaims(selected,state(old),baseline),selected);
  const fresh=stream(3,[claim(1,862),claim(3,862)]);
  assert.deepEqual(withoutFreshClaims(selected,state(fresh),baseline),[]);
  assert.deepEqual([...baseline], [['Bq4',{accountKey:'account',sessionId:'session',seq:2}]]);
  const cleared=updateClaimBaselines(baseline,[],fresh);
  const reselected=updateClaimBaselines(cleared,selected,fresh);
  assert.equal(withoutFreshClaims(selected,state(fresh),reselected),selected);
  assert.deepEqual(withoutFreshClaims(selected,state(stream(4,[claim(4,862)])),reselected),[]);
});

test('baselines are per selection and preserved through unrelated changes',()=>{
  const first=updateClaimBaselines(null,['Bq4'],stream(1));
  const both=updateClaimBaselines(first,['Bq4','B1'],stream(2));
  assert.equal(first.has('B1'),false);
  assert.equal(both.get('Bq4').seq,1);
  assert.equal(both.get('B1').seq,2);
  const results=withoutFreshClaims(['Bq4','B1'],state(stream(3,[claim(2,862)])),both);
  assert.deepEqual(results,['B1']);
  const remaining=updateClaimBaselines(both,results,stream(3));
  assert.equal(remaining.has('Bq4'),false);
  assert.equal(remaining.get('B1').seq,2);
});

test('unknown baseline, changed account and rolled-back sequence fail closed',()=>{
  const selected=['Bq4'];
  const missing=updateClaimBaselines(null,selected,null);
  const fresh=state(stream(4,[claim(4,862)]));
  assert.equal(withoutFreshClaims(selected,fresh,missing),selected);
  const stillMissing=updateClaimBaselines(missing,selected,stream(3));
  assert.equal(stillMissing.get('Bq4'),null);
  assert.equal(withoutFreshClaims(selected,fresh,stillMissing),selected);
  const baseline=updateClaimBaselines(null,selected,stream(3));
  for(const evidence of [stream(4,[claim(4,862)],'other'),stream(2,[claim(2,862)]),null])
    assert.equal(withoutFreshClaims(selected,state(evidence),baseline),selected);
  assert.deepEqual(withoutFreshClaims(selected,state(stream(1,[claim(1,862)],'account','new-session')),baseline),[]);
  assert.deepEqual(withoutFreshClaims(selected,state(stream(1,[{seq:1,taskId:862,questCode:'Bq4'}],'account','new-session')),baseline),[]);
  assert.equal(withoutFreshClaims(selected,state(stream(1,[{seq:1,taskId:862,questCode:'other'}],'account','new-session')),baseline),selected);
  assert.equal(withoutFreshClaims(selected,{known:false,tasks:[],claimEvents:fresh.claimEvents},baseline),selected);
  assert.equal(withoutFreshClaims(selected,{known:true,claimEvents:fresh.claimEvents},baseline),selected);
});

test('live same-ID rows and ambiguous or unknown identities always take precedence',()=>{
  const selected=['Bq4','B35','Bm7','P-unknown-991','P368','not-a-code'];
  const baseline=updateClaimBaselines(null,selected,stream(0));
  const evidence=stream(4,[claim(1,862),claim(2,267),claim(3,991),claim(4,368)]);
  assert.deepEqual(withoutFreshClaims(selected,state(evidence,[{api_no:862,api_state:1}]),baseline),['Bq4','B35','Bm7','P-unknown-991','not-a-code']);
  assert.deepEqual(withoutFreshClaims(selected,state(evidence),baseline),['B35','Bm7','P-unknown-991','not-a-code']);
  // Bm7 also has an unshared ID, but its title is required to identify it.
  assert.deepEqual(withoutFreshClaims(['Bm7'],state(stream(1,[claim(1,266)])),updateClaimBaselines(null,['Bm7'],stream(0))),['Bm7']);
});

test('a title-verified fresh claim clears only that selection within the same account and session',()=>{
  const selected=['By15','Bq4'],baseline=updateClaimBaselines(null,selected,stream(2));
  const verified={seq:3,taskId:1018,questCode:'By15'};
  const current=state(stream(3,[verified]));
  assert.deepEqual(withoutFreshClaims(selected,current,baseline),['Bq4']);
  for(const event of [{seq:3,taskId:1018},{...verified,questCode:'B205'},{...verified,taskId:999}])
    assert.equal(withoutFreshClaims(selected,state(stream(3,[event])),baseline),selected);
  assert.equal(withoutFreshClaims(selected,state(stream(3,[verified],'other')),baseline),selected);
  assert.equal(withoutFreshClaims(selected,state(stream(3,[verified],'account','new-session')),baseline),selected);
  assert.equal(withoutFreshClaims(selected,state(stream(3,[verified]),[{api_no:1018,api_state:1}]),baseline),selected);
  const reselected=updateClaimBaselines(updateClaimBaselines(baseline,['Bq4'],current.claimEvents),selected,current.claimEvents);
  assert.equal(withoutFreshClaims(selected,current,reselected),selected);
  // Bm7 and B35 share 267: a verified title can disambiguate them, while
  // an identity-less claim or the other title must never clear Bm7.
  const monthly=['Bm7'],mark=updateClaimBaselines(null,monthly,stream(0));
  assert.deepEqual(withoutFreshClaims(monthly,state(stream(1,[{seq:1,taskId:267,questCode:'Bm7'}])),mark),[]);
  assert.equal(withoutFreshClaims(monthly,state(stream(1,[{seq:1,taskId:267,questCode:'B35'}])),mark),monthly);
  assert.equal(withoutFreshClaims(monthly,state(stream(1,[{seq:1,taskId:267}])),mark),monthly);
  // A historical event on a reused ID must not override the known live row.
  assert.equal(withoutFreshClaims(monthly,state(stream(1,[{seq:1,taskId:267,questCode:'Bm7'}]),[{api_no:267,api_state:1}]),mark),monthly);
});

test('invalid event evidence is ignored rather than partially trusted',()=>{
  const selected=['Bq4'],baseline=updateClaimBaselines(null,selected,stream(0));
  for(const events of [[claim(1,862),claim(1,862)],[claim(2,862)],[claim(0,862)],
    [{seq:1,taskId:'862'}],[null],[{seq:1,taskId:862.5}]] ){
    assert.equal(withoutFreshClaims(selected,state(stream(1,events)),baseline),selected);
  }
  assert.equal(withoutFreshClaims(selected,state({...stream(1),events:null}),baseline),selected);
});
