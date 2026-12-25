'use strict';
// The balloon effect is configured per node, not per enemy installation.
// https://wikiwiki.jp/kancolle/阻塞気球
const CONFIRMED=new Set(['3-5:H','4-3:N','4-5:T','6-4:N']);
const INACTIVE=new Set(['7-5:Q']);
const isBalloon=item=>Number(typeof item==='number'?item:item?.instance?.api_slotitem_id??item?.master?.api_id)===513;
function badge(items){
  if(!items?.some(isBalloon))return null;
  return {key:'balloon',label:'气球',state:'conditional',detail:[
    '已装备阻塞气球。',
    '仅在特定节点生效；按装备舰数计，上限 3 艘。',
    '可提高昼炮、开幕航空与基地航空攻击力。'
  ].join('\n\n')};
}
function reading(area,nodeId,kind,projected){
  if(!Array.isArray(projected))return {status:'unknown',ships:null,multiplier:null};
  const ships=projected.filter(target=>Array.isArray(target?.items)&&target.items.some(isBalloon)).length;
  if(!ships)return {status:'inactive',ships:0,multiplier:1};
  if(kind==='aerialRaid'||kind==='nightBattle'||INACTIVE.has(`${area}:${nodeId}`))
    return {status:'inactive',ships,multiplier:1};
  if(!CONFIRMED.has(`${area}:${nodeId}`))return {status:'unknown',ships,multiplier:null};
  return {status:'active',ships,multiplier:1+Math.min(3,ships)*.02};
}
// Power has already passed the phase cap and any phase-specific modifiers.
const postCap=(power,multiplier=1)=>Math.floor(power*multiplier+1e-9);
module.exports={reading,postCap,badge};
