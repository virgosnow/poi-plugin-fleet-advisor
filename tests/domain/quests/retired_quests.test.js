'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const events=require('../../../data/quests/limited');
const wiki=require('../../../data/quests/wiki_targets.json').quests;
const {findDefinition}=require('../../../src/domain/quests/quest_requirements');
const {resolvePracticeCodes}=require('../../../src/domain/quests/practice_quests');
const {listOverviewQuests}=require('../../../src/domain/quests/quest_overview');
const {findOtherReference}=require('../../../src/domain/quests/other_catalog');

test('retired event quests have no shipped definitions, reward lookups or wiki anchors',()=>{
  for(const file of ['2026-halloween','2026-saury-preparation','2026-saury']){
    const event=require('../../fixtures/quests/'+file+'.json');
    for(const q of event.quests){
      assert(!events.some(e=>e.quests.some(row=>row.code===q.code)||e.rewards[q.code]));
      assert(!wiki[q.code]);
      const live={api_no:q.ids[0],api_title:q.title,api_state:2,api_category:({B:2,C:3,F:11})[q.category]};
      assert(!findDefinition(live,Date.parse(event.startDate)));
      if(q.category==='C')assert.throws(()=>resolvePracticeCodes([q.code],Date.parse('2026-12-26')));
      const [row]=listOverviewQuests({state:{},questState:{known:true,tasks:[live]},now:Date.parse('2026-12-26')}).tasks;
      assert(!row.code&&!row.progressCode);assert(!row.goals.some(goal=>goal.key));
      assert.equal(row.rewards.fixed.length+row.rewards.choices.length,0);
    }
  }
});
test('previous seasonal imports are not fallback definitions for recycled IDs',()=>{
  for(const [api_no,api_title] of [[1119,'【期間限定】Halloweenの南瓜、食べりゅ?'],[1110,'秋刀魚祭り【拡張任務】秋刀魚で戦闘糧食！']]){
    assert.equal(findOtherReference({api_no,api_title,api_category:11}),null);
  }
  assert(findOtherReference({api_no:611,api_title:'式の準備！(その壱)',api_category:6}));
});
test('Christmas is available through Dec 27 JST and open-ended seaplane quest remains available',()=>{
  const [seaplane,christmas]=['2212B1','2612B1'].map(code=>events.flatMap(e=>e.quests).find(q=>q.code===code));
  const live=q=>({api_no:q.ids[0],api_title:q.title,api_category:2});
  const after=Date.parse('2026-12-28T00:00:00+09:00');
  assert(findDefinition(live(christmas),after-1));assert(!findDefinition(live(christmas),after));
  assert(findDefinition(live(seaplane),after));
});
