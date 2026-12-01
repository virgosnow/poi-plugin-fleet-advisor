'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const render=require('../../src/ui/components/saury_point_rates');
const h=(type,props,...children)=>({type,props:props||{},children});
const store=()=>({info:{ships:{1:{api_ship_id:7}},equips:{101:{api_slotitem_id:501}},useitems:{68:{api_count:0}}},
  const:{$ships:{7:{api_stype:1}},$equips:{501:{api_name:'三式水中探信儀',api_type:[0,0,14]}},$useitems:{68:{api_name:'秋刀魚'}}}});
const item=(view,node)=>view.children.find(row=>row?.props?.key===node);
test('point references use recent A/S observations or marked community S-win samples',()=>{
  const s=store(),scheme={ships:[{id:1,slots:[101],ex:-1}]};
  const history={field:{points:[{node:'H',rate:2/3,total:3},{node:'I',rate:null,total:2}]}};
  const view=render(h,{area:'1-5',history,store:s,scheme});
  assert.equal(view.children[0].children[0],'出鱼参考');
  assert.match(item(view,'H').children.join(''),/近期 67%/);
  assert.match(item(view,'H').props['data-tooltip'],/近期 A\/S 胜记录：2\/3 次/);
  assert.match(item(view,'I').children.join(''),/S胜 50%\?/);
  assert.match(item(view,'I').props['data-tooltip'],/渔捞装备 1 件，海防舰与潜水母舰 1 艘/);
  assert.match(item(view,'I').props['data-tooltip'],/未打捞基准未知/);
  scheme.ships[0].slots=[-1];
  assert.match(item(render(h,{area:'1-5',history,store:s,scheme}),'I').props['data-tooltip'],/渔捞装备 0 件/);
  s.info.useitems[68].api_count=99;
  assert.match(item(render(h,{area:'1-5',history,store:s,scheme}),'I').children.join(''),/库存已满/);
  assert.equal(render(h,{area:'1-5',store:s,scheme:{ships:[]}}),null);
});
