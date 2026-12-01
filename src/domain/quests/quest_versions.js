'use strict';

// Limited quests can retain the same ID and title after their fleet changes.
function questAtDay(quest,day){
  const previous=quest?.fleetHistory?.find(version=>day<=version.endDate&&(!version.startDate||day>=version.startDate));
  return previous?{...quest,fleet:previous.fleet}:quest;
}
module.exports={questAtDay};
