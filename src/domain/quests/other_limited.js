'use strict';

// Historical limited tasks, keyed by both game ID and community code. The
// descriptions in the catalog were checked against the seasonal quest table.
const gun=(name,n,type)=>({name,n,selector:{type2Ids:[type]}});
const item=(name,n,state)=>({name,n,selector:{names:[name]},state});
const gear=(name,n,state)=>({kind:'equipment',label:name,quantity:n,selector:{names:[name]},state:{locked:false,...state}});
const use=(name,n)=>({kind:'use-item',label:name,quantity:n});
const resource=(name,n,key)=>({kind:'resource',label:name,quantity:n,resource:key});
const rows={
  159:{code:'SN06',discard:[],costs:[{...gear('九七式艦攻(村田隊)',1),state:{},placement:{role:'secretary'},retained:true}]},
  160:{code:'SN10',discard:[],costs:[]},
  505:{code:'Su01',actions:[['制作饭团（每次消耗米 ×5）',1]],costs:[]},
  506:{code:'Su02',actions:[['制作饭团（每次消耗米 ×5；完成时消耗饭团）',3]],costs:[]},
  507:{code:'Su03',actions:[['制作高级饭团（每次消耗米 ×6、梅干 ×2、海苔 ×3）',1]],costs:[]},
  508:{code:'Su04',actions:[['制作高级饭团（每次消耗米 ×6、梅干 ×2、海苔 ×3）',2]],costs:[]},
  509:{code:'Su05',actions:[['制作茶泡饭（每次消耗米 ×8、梅干 ×3、海苔 ×3、茶 ×4）',1]],costs:[]},
  510:{code:'Su06',actions:[['制作茶泡饭（每次消耗米 ×8、梅干 ×3、海苔 ×3、茶 ×4）',2]],costs:[]},
  511:{code:'Su07',discard:[],costs:[use('お米',12),use('海苔',6)]},
  512:{code:'Su08',actions:[['制作和定食（消耗米 ×9、梅干 ×5、海苔 ×6、茶 ×7、秋刀鱼罐头 ×1）',1],['制作饭团（每次消耗米 ×5；完成时消耗饭团）',3]],costs:[]},
  513:{code:'Su09',discard:[],costs:[use('お米',50),use('梅干',15),use('お茶',10),
    {...gear('12cm30連装噴進砲',1),placement:{role:'secretary',slotIndex:0}},
    {...gear('二式爆雷',1),state:{},placement:{role:'secretary',startSlotIndex:1},retained:true}]},
  640:{code:'SF1',actions:[['任意装备',5,'destory_item']],costs:[]},
  697:{code:'2003LQ2',title:'【春の期間限定任務】下駄履きメカジキの改修',discard:[item('瑞雲',3),item('零式水上偵察機',3),item('13号対空電探改',1)],
    costs:[{...gear('Swordfish(水上機型)',1,{improvement:{exact:10}}),placement:{role:'secretary',slotIndex:0}},resource('弹药',2500,'ammo'),resource('铝土',4000,'bauxite'),use('新型航空兵装資材',1),use('熟練搭乗員',1)]},
  706:{code:'5A03',title:'五周年任務【参：近代化改修】',actions:[['近代化改修',2,'remodel_ship']],costs:[resource('钢材',555,'steel'),resource('铝土',555,'bauxite')]},
  707:{code:'2603G1',actions:[['近代化改修',2,'remodel_ship']],costs:[resource('钢材',303,'steel'),resource('铝土',303,'bauxite')]},
  708:{code:'2603G2',actions:[['近代化改修',2,'remodel_ship']],costs:[resource('钢材',3030,'steel'),resource('铝土',3030,'bauxite')]},
  709:{code:'2603G3',actions:[['近代化改修',3,'remodel_ship']],costs:[use('菱餅',6)],consumptionUnknown:true},
  710:{code:'2103G1',actions:[['近代化改修',1,'remodel_ship']],costs:[use('菱餅',2)]},
  711:{code:'2103G2',actions:[['近代化改修',2,'remodel_ship']],costs:[use('菱餅',5)]},
  712:{code:'2103G3',actions:[['近代化改修',2,'remodel_ship']],costs:[use('菱餅',3),use('开发资材',20),resource('钢材',2400,'steel'),resource('弹药',2400,'ammo')]},
  713:{code:'2103G4',actions:[['近代化改修',2,'remodel_ship']],costs:[use('菱餅',7),use('开发资材',90),resource('燃料',9000,'fuel'),resource('铝土',9000,'bauxite')]},
  720:{code:'2603G4',actions:[['近代化改修',3,'remodel_ship']],costs:[use('开发资材',24)],consumptionUnknown:true},
  1119:{code:'2509F1',discard:[gun('小口径主砲',8,1),gun('中口径主砲',8,2),gun('水上偵察機',8,10)],costs:[gear('20.3cm連装砲',8),gear('九九式艦爆',8),use('家具コイン',1031)]},
  1110:{code:'2511F1',discard:[item('8cm高角砲',4)],costs:[{...gear('戦闘糧食',1,{improvement:{min:6}}),placement:{role:'secretary',slotIndex:0}},use('秋刀魚',8),use('高速建造材',18),use('开发资材',18)],consumptionUnknown:true},
  1121:{code:'2512F1',discard:[gun('小口径主砲',11,1),gun('中口径主砲',11,2),gun('水上偵察機',11,10)],costs:[gear('九六式艦戦',8),gear('九四式爆雷投射機',5),resource('钢材',2025,'steel')]},
  1122:{code:'2412F4',discard:[item('九九式艦爆',9),item('彗星',4)],costs:[{...gear('九九式艦爆',1,{improvement:{min:2}}),placement:{role:'secretary',slotIndex:0}},use('开发资材',24),use('新型航空兵装資材',2),resource('弹药',2024,'ammo')],consumptionUnknown:true},
  1124:{code:'2302F1',discard:[item('九七式艦攻',2)],costs:[{...gear('九七式艦攻(熟練)',1),placement:{role:'secretary',slotIndex:0}},resource('铝土',370,'bauxite'),use('新型航空兵装資材',1),use('开发资材',16),use('熟練搭乗員',1)],consumptionUnknown:true},
  1125:{code:'2302F2',discard:[item('瑞雲',3)],costs:[{...gear('瑞雲改二(六三四空)',1,{improvement:{min:6}}),placement:{role:'secretary',slotIndex:0}},resource('铝土',1634,'bauxite'),use('新型航空兵装資材',4),use('开发资材',72),use('熟練搭乗員',2)],consumptionUnknown:true},
  1126:{code:'2604F2',discard:[gun('中口径主砲',13,2),gun('水上偵察機',13,10),item('35.6cm連装砲',8)],costs:[gear('14cm連装砲',4),resource('铝土',980,'bauxite'),resource('弹药',2800,'ammo')]},
  1135:{code:'2312F3',discard:[],costs:[gear('深山',1,{improvement:{exact:10}}),gear('一式陸攻 二二型甲',1),use('熟練搭乗員',3),use('新型航空兵装資材',2)],consumptionUnknown:true},
  1136:{code:'2604F3',discard:[item('紫電一一型',6),item('Swordfish',2)],costs:[{...gear('零式艦戦21型(熟練)',1,{proficiency:{exact:7}}),state:{proficiency:{exact:7}},placement:{role:'secretary',slotIndex:0,only:true},retained:true},use('开发资材',50),use('工廠資源',2),use('熟練搭乗員',1)],consumptionUnknown:true},
  1144:{code:'2511F2',discard:[item('91式高射装置',5)],costs:[{...gear('10cm連装高角砲改',1,{improvement:{min:7}}),placement:{role:'secretary',slotIndex:0}},use('秋刀魚',20),gear('94式高射装置',1),use('新型砲熕兵装資材',2),use('开发资材',48),use('高速建造材',36)],consumptionUnknown:true},
  1146:{code:'2512F2',discard:[gun('艦上爆撃機',8,7),gun('艦上攻撃機',8,8),gun('魚雷',16,5)],costs:[gear('発煙装置(煙幕)',5),use('家具箱（小）',25),resource('弹药',2025,'ammo')]},
  1147:{code:'2512F3',discard:[gun('大口径主砲',8,3),gun('中口径主砲',16,2),gun('水上偵察機',20,10)],costs:[gear('13号対空電探',8),gear('21号対空電探',4),resource('钢材',2025,'steel')]},
  1149:{code:'2505F1',discard:[gun('中口径主砲',8,2),gun('魚雷',8,5),gun('大口径主砲',4,3)],costs:[use('高速建造材',48)],consumptionUnknown:true},
  1150:{code:'2505F2',discard:[gun('中口径主砲',20,2),gun('大口径主砲',20,3),gun('副砲',10,4),item('零式水上偵察機',10,{proficiency:{exact:7}})],costs:[gear('12.7cm連装高角砲',10)]},
  1156:{code:'2509F2',discard:[gun('艦上爆撃機',12,7),gun('艦上攻撃機',12,8),gun('水上偵察機',12,10)],costs:[use('新型航空兵装資材',2),use('南瓜',5),use('开发资材',80)]},
  1157:{code:'2510F1',discard:[item('九四式爆雷投射機',6),item('三式爆雷投射機',6),item('二式12cm迫撃砲改',6)],costs:[use('南瓜',2),gear('12cm30連装噴進砲',3),use('开发资材',30)]},
  1165:{code:'2604F1',discard:[item('15.2cm単装砲',4)],costs:[use('开发资材',300),resource('燃料',500,'fuel')],consumptionUnknown:true}
};
function limitedRequirements(row){
  const definition=rows[row?.id];if(!definition||(row.code||definition.code)!==definition.code||definition.title&&row.title!==definition.title||row.requirements)return row;
  const objectives=(definition.discard||[]).map((entry,index)=>({id:`limited-${index}`,event:'destory_item',label:entry.name+(entry.state?.proficiency?.exact===7?'（熟练度最大）':''),
    count:{required:entry.n,initial:0},constraints:{op:'predicate',predicate:{kind:'equipment',selector:entry.selector,state:entry.state}}}));
  for(const [label,count,event='food_exchange'] of definition.actions||[])objectives.push({id:`limited-${objectives.length}`,
    event,label,count:{required:count,initial:0},constraints:{op:'all',children:[]}});
  const costs=definition.costs.map(cost=>({...cost,operation:'consume',timing:'quest-completion',
    ...definition.consumptionUnknown?{consumptionUnknown:true}:{}}));
  return {...row,code:row.code||definition.code,requirements:{conditions:{op:'all',children:[]},objectives,costs,unresolved:[]}};
}
module.exports={limitedRequirements,limitedIds:new Set(Object.keys(rows).map(Number))};
