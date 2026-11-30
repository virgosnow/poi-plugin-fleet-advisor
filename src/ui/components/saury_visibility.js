'use strict';
const isSauryTask=task=>task?.goals?.some(goal=>goal.kind==='sauryInventory')||task?.code==='2611C2'||/秋刀魚|秋刀鱼/.test(task?.title||'');
module.exports={isSauryTask};
