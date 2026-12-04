'use strict';
const data=require('../../../data/sortie/enemy_equipment.json');
const byAnchor=new Map(data.equipment.map(row=>[row.anchor,row]));
const byName=new Map();
for(const row of data.equipment){
  const key=row.name.normalize('NFKC').replace(/\s/g,''),matches=byName.get(key)||[];
  matches.push(row);byName.set(key,matches);
}
// Same-name Wiki rows can represent different equipment. Prefer the exact
// anchor and only fall back to a unique name when no anchor was recorded.
function resolve(ref){
  if(ref?.wikiAnchor)return byAnchor.get(ref.wikiAnchor)||null;
  if(typeof ref?.name!=='string')return null;
  const matches=byName.get(ref.name.normalize('NFKC').replace(/\s/g,''));
  return matches?.length===1?matches[0]:null;
}
module.exports={resolve};
