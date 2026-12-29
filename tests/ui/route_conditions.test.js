'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {setLocale}=require('../../src/shared/i18n');
const {describeCondition}=require('../../src/ui/models/route_conditions');
const {requirementDetails}=require('../../src/domain/routes/route_plans');
const leaf=(expression,text='原始条件')=>({operator:null,expression,text,children:[]});
test('route condition translations preserve nested operators, boundaries and original names',()=>{
 const tree={operator:'all',text:'原始复合条件',children:[
  leaf({count:{stypes:[2],min:2}}),
  {operator:'any',children:[leaf({los:{coefficient:4,gte:63,lt:70}}),
    {operator:'not',children:[leaf({speedAtLeast:'fastPlus'})]}]},
  leaf({shipName:{prefixes:['神風','羽黒']}})
 ]};
 const before=JSON.stringify(tree);
 try{
  setLocale('ja-JP');const ja=describeCondition(tree);
  assert.match(ja,/駆逐艦が2隻以上/);assert.match(ja,/係数 4.*≥ 63.*< 70/);assert.match(ja,/満たさない/);
  assert.match(ja,/高速\+以上/);assert.match(ja,/神風\/羽黒/);
  setLocale('zh-TW');const tw=describeCondition(tree);
  assert.match(tw,/驅逐至少 2 艘/);assert.match(tw,/係數 4.*≥ 63.*< 70/);assert.match(tw,/不滿足/);
  assert.match(tw,/高速\+以上/);assert.match(tw,/神風\/羽黒/);
  setLocale('zh-CN');assert.equal(describeCondition(tree),'原始复合条件');
  assert.equal(JSON.stringify(tree),before);
 }finally{setLocale('zh-CN');}
});
test('5-5 localized guide conditions distinguish cruisers, supply ships and drum carriers',()=>{
 const {recommendedOptions,fleetRequirementAssessment}=require('../../src/domain/routes/route_plans');
 const {formatBlockedRoute}=require('../../src/ui/models/route_warnings');
 const {routeName}=require('../../src/ui/maps/map_localization');
 const options=recommendedOptions('5-5'),pick=id=>options.find(o=>o.id==='5-5-'+id);
 const describe=id=>{
   const o=pick(id);
   return formatBlockedRoute({code:'fleetRequirement',expression:o.fleetRequirement,text:fleetRequirementAssessment({ships:[]},o).description});
 };
 try{
   for(const [locale,cruisers,center,supply,drums] of [
     ['zh-CN',/轻巡\/雷巡\/重巡\/航巡\/练巡 2 艘/,/航战.*轻巡\/雷巡\/练巡 1 艘 或 重巡\/航巡 2 艘/,/补给舰/,/载运输桶舰至少 4 艘/],
     ['zh-TW',/輕巡\/雷巡\/重巡\/航巡\/練巡 2 艘/,/航戰.*輕巡\/雷巡\/練巡 1 艘 或 重巡\/航巡 2 艘/,/補給艦/,/載運輸桶艦至少 4 艘/],
     ['ja-JP',/軽巡\/雷巡\/重巡\/航巡\/練習巡洋艦 2隻/,/航戦.*軽巡\/雷巡\/練習巡洋艦 1隻 または 重巡\/航巡 2隻/,/補給艦/,/ドラム缶搭載艦が4隻以上/]
   ]){
     setLocale(locale);
     assert.match(describe('upper-cruisers'),cruisers);assert.match(describe('surface-center'),center);
     assert.match(describe('supply-center'),supply);assert.equal(routeName(pick('supply-center')),routeName(pick('surface-center')));
     assert.match(describe('05'),drums);assert.doesNotMatch(describe('lower-destroyers'),drums);
     assert.equal(routeName(pick('03')),routeName(pick('surface-center')));
     assert.equal(pick('03').strategy.minimumSpeed,'fastPlus');assert.equal(pick('surface-center').strategy,undefined);
   }
 }finally{setLocale('zh-CN');}
});
test('6-4 distinguishes the two-battleship exception at start from the missing pair at J',()=>{
 const {formatBlockedRoute}=require('../../src/ui/models/route_warnings');
 const {conciseCondition}=require('../../src/ui/models/route_conditions');
 const points=requirementDetails('6-4',[...'MKJN'],null,null,{structured:true});
 const start=points[0].rules[0].conditionTree,j=points.find(p=>p.from==='J').rules[2].conditionTree;
 const pair=start.children.at(-1),before=JSON.stringify(points);
 try{
  for(const [locale,exception,missing] of [
   ['zh-CN',/至少 2 艘.*长门改二和陆奥改二.*除外/,/合计至少 3 艘.*长门改二、陆奥改二至少缺 1 艘/],
   ['zh-TW',/至少 2 艘.*長門改二和陸奧改二.*除外/,/合計至少 3 艘.*長門改二、陸奧改二至少缺 1 艘/],
   ['ja-JP',/2隻以上.*長門改二と陸奥改二.*除く/,/計3隻以上.*長門改二と陸奥改二.*不在/]
  ]){
   setLocale(locale);
   assert.match(conciseCondition(pair),exception);assert.match(describeCondition(start),exception);
   assert.match(conciseCondition(j),missing);
   const warning=formatBlockedRoute({code:'routeBlocked',from:'start',to:'A',text:start.text,
    current:{code:'matched',conditionTree:start,destinations:'M'},requirements:[]});
   assert.match(warning,exception);
  }
  assert.equal(JSON.stringify(points),before);
  const changed=JSON.parse(JSON.stringify(pair));
  changed.children[1].children[0].expression.count.min=4;
  assert.equal(conciseCondition(changed),'');
 }finally{setLocale('zh-CN');}
});
test('unknown conditions and legacy trees remain unknown rather than being invented',()=>{
 try{
  setLocale('ja-JP');assert.equal(describeCondition(leaf({unknown:'尚未确认的条件'})),'未確認の条件');
  assert.equal(describeCondition(leaf({futureKnownRule:{gte:5}},'原有明确条件 ≥ 5')),'原有明确条件 ≥ 5');
  assert.equal(describeCondition({operator:null,text:'外部自由文本',children:[]}),'外部自由文本');
  assert.equal(describeCondition(leaf({speedAtLeast:'unknown-speed'},'未知速力')),'未知速力');
 }finally{setLocale('zh-CN');}
});
test('real route requirements are isolated from rendering and preserve probabilities and evaluation',()=>{
 const paths=['A','D','F','J','N'];
 const original=requirementDetails('2-3',paths,null,null,{structured:true}),before=JSON.stringify(original);
 const rules=original.flatMap(p=>p.rules),leafs=[];
 const visit=n=>{if(!n.operator)leafs.push(n);else n.children.forEach(visit);};
 for(const rule of rules)visit(rule.conditionTree);
 assert(leafs.length>0);assert(rules.some(r=>Number.isFinite(r.chance)),'exercise the real probability rules');
 try{
  setLocale('ja-JP');leafs.forEach(describeCondition);setLocale('zh-TW');leafs.forEach(describeCondition);
  assert.equal(JSON.stringify(original),before,'translations must not mutate any rule or match state');
  const mutable=leafs.find(n=>n.expression&&typeof n.expression==='object');
  if(mutable){mutable.expression.__localizationProbe=true;const fresh=requirementDetails('2-3',paths,null,null,{structured:true});
   assert(!JSON.stringify(fresh).includes('__localizationProbe'),'display data must not expose mutable rule objects');}
 }finally{setLocale('zh-CN');}
});
