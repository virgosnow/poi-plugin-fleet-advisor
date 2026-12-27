'use strict';
// Register each event and its rewards together. Never infer an end date from the year.
module.exports=[
  {...require('./2022-seaplanes.json'),rewards:require('./2022-seaplanes-rewards.json').quests},
  {...require('./2026-christmas.json'),rewards:require('./2026-christmas-rewards.json').quests},
  {...require('./2026-year-end.json'),rewards:require('./2026-year-end-rewards.json').quests}
];
