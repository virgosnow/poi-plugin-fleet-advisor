'use strict';

// Restore the observed hull before applying a proposed equipment set. Callers
// decide whether incomplete bonuses are an acceptable approximation: combat
// ranking can use raw equipment, while expedition requirements must fail closed.
function projectPanel({observed,worn,fitted,field,oldBonus=0,newBonus=0,bonusKnown=true,
  strictEquipment=true,requireKnownBonus=false,requireNonnegativeHull=false,clamp=true}){
  const sum=items=>{
    let value=0;
    for(const item of items){
      if(!item.master&&strictEquipment)return null;
      const part=Number(item.master?.[field]||0);
      if(!Number.isFinite(part))return strictEquipment?null:NaN;
      value+=part;
    }
    return value;
  };
  const before=sum(worn),after=sum(fitted);
  if(!Number.isFinite(observed)||before===null||after===null||requireKnownBonus&&!bonusKnown)
    return {value:null,hull:null,known:false};
  const hull=observed-before-(bonusKnown?oldBonus:0);
  if(requireNonnegativeHull&&hull<0)return {value:null,hull,known:false};
  const value=hull+after+(bonusKnown?newBonus:0);
  return {value:clamp?Math.max(0,value):value,hull,known:bonusKnown};
}
module.exports={projectPanel};
