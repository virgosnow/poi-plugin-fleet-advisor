'use strict';
// Only for tests that replay past quests. Load before the application builds its indexes.
const events=require('../../../data/quests/limited');
for(const name of ['2026-halloween','2026-saury-preparation','2026-saury']){
  events.push({...require('./'+name+'.json'),rewards:require('./'+name+'-rewards.json').quests});
}
Object.assign(require('../../../data/quests/wiki_targets.json').quests,require('./wiki_targets.json'));
