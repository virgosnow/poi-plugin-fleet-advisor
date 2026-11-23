'use strict';
const {gameDescription}=require('../../domain/quests/quest_overview');
const {t}=require('../../shared/i18n');

// The overview already normalizes its description; related task providers
// retain the game's markup. Never translate or synthesize missing game text.
function titleTooltip(value,{plain=false,number='',hasBadge=false,focusable=true}={}){
  const description=plain?(typeof value==='string'?value.trim():''):gameDescription(value);
  const tooltip=[description,!hasBadge&&number?t('quest.number',{number}):''].filter(Boolean).join('\n\n');
  return tooltip?{'data-tooltip':tooltip,...focusable?{tabIndex:0}:{},...description?{'data-quest-description':true}:{}}:{};
}
module.exports={titleTooltip};
