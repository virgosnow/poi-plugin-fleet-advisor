'use strict';
const {inventory}=require('../../domain/routes/saury');

// Current inventory is not accumulated quest progress and can decrease.
function sauryProgress(goal,state){
  if(goal?.kind!=='sauryInventory'||!Number.isSafeInteger(goal.quantity)||goal.quantity<=0)return null;
  const count=inventory(state),total=goal.quantity;
  return {count,total,known:count!==null,complete:count!==null&&count>=total};
}
module.exports={sauryProgress};
