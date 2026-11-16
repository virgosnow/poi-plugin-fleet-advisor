'use strict';
const fields=[['火力','api_karyoku'],['雷装','api_raisou'],['对空','api_taiku'],['装甲','api_soukou'],
  ['对潜','api_taisen'],['索敌','api_sakuteki'],['回避','api_kaihi'],['运','api_lucky']];
function stats(ship){
  return fields.map(([label,key])=>{
    const raw=ship?.[key],value=Array.isArray(raw)?raw[0]:raw;
    return {label,value:typeof value==='number'&&Number.isFinite(value)?value:null};
  });
}
module.exports={stats};
