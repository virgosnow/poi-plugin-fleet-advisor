'use strict';
// Quest use-item IDs differ from slot-item IDs. These consumables appear in
// both master tables, but poi tracks each copy in the equipment inventory.
const equipmentRewards={
  50:{equipmentMasterId:42,iconType:14,name:'应急修理人员'},
  51:{equipmentMasterId:43,iconType:14,name:'应急修理女神'},
  66:{equipmentMasterId:145,iconType:34,name:'戦闘糧食'},
  67:{equipmentMasterId:146,iconType:35,name:'洋上補給'},
  69:{equipmentMasterId:150,iconType:34,name:'秋刀魚の缶詰'},
  76:{equipmentMasterId:241,iconType:34,name:'戦闘糧食(特別なおにぎり)'}
};
// Reviewed literal reward names. Resolve before localization, including
// catalogs that do not supply a kind or ID. Never match by partial name.
const names={
  1:['高速修复材','高速修復材'],2:['高速建造材'],3:['开发资材','開發資材','開発資材'],4:['改修资材','改修資材'],
  10:['家具箱（小）'],11:['家具箱（中）'],12:['家具箱（大）'],
  31:['燃料'],32:['弹药','彈藥','弾薬'],33:['钢材','鋼材'],34:['铝土','鋁土','ボーキサイト'],
  44:['家具币','家具幣','家具コイン'],49:['船坞开放钥匙','ドック開放キー'],
  50:['应急修理人员','應急修理人員','応急修理要員'],51:['应急修理女神','應急修理女神','応急修理女神'],
  52:['特制家具职人','特製家具職人','特注家具職人'],54:['间宫','間宮','給糧艦「間宮」'],
  55:['文件一式与戒指','書類一式＆指輪'],57:['勋章','勲章','勳章'],58:['改装设计图','改裝設計圖','改装設計図'],
  59:['伊良湖','給糧艦「伊良湖」'],60:['礼物箱','禮物箱','プレゼント箱'],62:['菱饼','菱餅'],
  63:['司令部人员','司令部人員','司令部要員'],64:['补强增设','補強增設','補強増設'],
  65:['试制甲板弹射器','試製甲板彈射器','試製甲板カタパルト'],66:['战斗粮食','戦闘糧食'],67:['洋上补给','洋上補給'],
  68:['秋刀鱼','秋刀魚'],69:['秋刀鱼罐头','秋刀魚の缶詰'],70:['熟练搭乘员','熟練搭乘員','熟練搭乗員'],
  71:['喷式引擎','ネ式引擎','ネ式エンジン'],73:['设营队','設營隊','設営隊'],
  74:['新型航空机设计图','新型航空機設計圖','新型航空機設計図'],
  75:['新型炮熕兵装资材','新型火炮兵装资材','新型砲熕兵裝資材','新型砲熕兵装資材'],
  76:['戦闘糧食(特別なおにぎり)'],77:['新型航空兵装资材','新型航空兵裝資材','新型航空兵装資材'],
  78:['战斗详报','戦闘詳報','戰鬥詳報'],91:['紧急修理资材','緊急修理資材'],
  92:['新型喷进装备开发资材','新型噴進裝備開發資材','新型噴進装備開発資材'],
  94:['新型兵装资材','新型兵裝資材','新型兵装資材'],95:['潜水舰补给物资','潛水艦補給物資','潜水艦補給物資'],
  96:['南瓜'],100:['海外舰最新技术','海外艦最新技術'],101:['夜间熟练搭乘员','夜間熟練搭乘員','夜間熟練搭乗員'],
  102:['航空特别增加食','航空特別増加食'],104:['工厂资源','工廠資源'],105:['格纳库扩充','格纳库增设','格納庫增設','格納庫増設']
};
const aliases=new Map(Object.entries(names).flatMap(([id,labels])=>labels.map(label=>[label,Number(id)])));
function rewardItemId(item,store){
  if(item?.rewardType)return null;
  if(item?.kind!=null){const id=Number(item.id);return Number(item.kind)===13&&Number.isSafeInteger(id)&&id>0?id:null;}
  const name=typeof item?.name==='string'?item.name.trim():'';
  if(!name)return null;
  if(aliases.has(name))return aliases.get(name);
  // A duplicate master name cannot identify an inventory entry.
  const matches=Object.entries(store?.const?.$useitems||{}).filter(([,value])=>value?.api_name===name)
    .map(([key])=>Number(key)).filter(id=>Number.isSafeInteger(id)&&id>0);
  return matches.length===1?matches[0]:null;
}
module.exports={rewardItemId,equipmentRewards};
