'use strict';
const isSauryTask=task=>task?.goals?.some(goal=>goal.kind==='sauryInventory')||['2611C2','2611C3'].includes(task?.code)||/秋刀魚|秋刀鱼/.test(task?.title||'');
module.exports={isSauryTask};
