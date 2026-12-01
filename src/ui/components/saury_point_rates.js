'use strict';
const {t}=require('../../shared/i18n');
const {points}=require('../../domain/routes/saury_rate_reference');
const {category}=require('../../recommendation/saury_farming');
const {inventory}=require('../../domain/routes/saury');

module.exports=function sauryPointRates(h,{area,history,store,scheme}){
  const fleet=scheme?.ships||[];
  if(!fleet.length)return null;
  let equipment=0,ships=0,unknown=false;
  for(const row of fleet){
    const ship=store?.info?.ships?.[row.id],master=store?.const?.$ships?.[ship?.api_ship_id];
    if(!master)unknown=true;
    else if([1,20].includes(Number(master.api_stype)))ships++;
    for(const id of [...(row.slots||[]),row.ex])if(id>0){
      const item=store?.info?.equips?.[id],itemMaster=store?.const?.$equips?.[item?.api_slotitem_id];
      if(!itemMaster)unknown=true;else if(category(itemMaster))equipment++;
    }
  }
  const current=inventory(store),full=current!==null&&current>=99;
  const basis=t('当前草稿：渔捞装备 {equipment} 件，海防舰与潜水母舰 {ships} 艘',{equipment,ships});
  const caveat=t('舰娘、装备的具体倍率及未打捞基准未知；这些数值不能代表当前编成的实际掉率。');
  return h('div',{className:'paa-saury-point-rates',role:'group','aria-label':t('各点出鱼参考')},
    h('span',{className:'paa-saury-point-rates-label'},t('出鱼参考')),
    ...points(area,history?.field,history?.error).map(point=>{
      const label=point.kind==='local'?t('近期'):point.kind==='community'?t('S胜'):t('未知');
      const value=point.rate===null?'—':`${Math.round(point.rate*100)}%${point.kind==='community'&&point.total<30?'?':''}`;
      const detail=point.kind==='local'?t('近期 A/S 胜记录：{drops}/{total} 次',{drops:Math.round(point.rate*point.total),total:point.total}):
        point.kind==='community'?t('S 胜统计：{drops}/{total} 次，2026-12-01',{drops:point.drops,total:point.total}):t('数据不足');
      const tip=[t('{node} 点',{node:point.node}),detail,basis,unknown?t('部分舰娘或装备资料未同步'):null,caveat,
        point.possiblyDepleted?t('最近 3 次未出鱼，疑似枯竭'):null,full?t('秋刀鱼库存已满，无法继续获得'):null].filter(Boolean).join('\n');
      return h('span',{key:point.node,className:'paa-saury-point-rate',tabIndex:0,'data-tooltip':tip,'aria-label':tip},
        h('strong',null,point.node),` ${label} ${full?t('库存已满'):value}`);
    }));
};
