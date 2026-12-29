'use strict';

// Keep the guide's actual ships. Split the two decks around the surface
// attackers, giving the cruisers first choice of opening and night gear.
// The normal combat fitter allocates individual items, including held slots.
function carrierStrikeOrder(rows,locked=new Map()){
  const decks=rows.filter(r=>[7,11,18].includes(r.stype));
  if(decks.length!==2)return null;
  if([...locked].some(([index,id])=>rows[index]?.id!==id))return null;
  const priority=r=>[5,6].includes(r.stype)?0:[3,4].includes(r.stype)?1:2;
  const surface=rows.filter(r=>!decks.includes(r)).sort((a,b)=>priority(a)-priority(b));
  const pinned=new Set(locked.values());
  const free=[decks[0],...surface,decks[1]].filter(r=>!pinned.has(r.id));
  let i=0;
  return rows.map((row,index)=>locked.has(index)?row:free[i++]);
}
module.exports={carrierStrikeOrder};
