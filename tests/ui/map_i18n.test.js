'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const i18n=require('../../src/shared/i18n');
const localized=require('../../src/ui/maps/map_localization');
const picker=require('../../src/ui/components/route_picker');
const preview=require('../../src/ui/maps/route_preview');
const formations=require('../../src/ui/maps/node_formations');
const routes=require('../../src/domain/routes/route_plans');
const {previewForMap}=require('../../src/domain/routes/sortie_profile');
const h=(type,props,...children)=>({type,props:props||{},children:children.flat()});
const text=node=>node==null?'':typeof node==='string'||typeof node==='number'?String(node):
  typeof node==='object'?(node.children||[]).map(text).join(''):'';

test('route names follow stable route keys and do not change grouping, paths, or adaptive names',()=>{
  const options=routes.recommendedOptions('1-4'),original=JSON.stringify(options);
  const option=options.find(row=>row.key==='guide:1-4-01'),order=picker.routeGroups(options).flatMap(row=>row.options.map(x=>x.key));
  assert(option);
  try{
    i18n.setLocale('ja-JP');assert.equal(localized.routeName(option),'中・潜水母艦編成');
    assert.equal(localized.phaseLabel('第 2 阶段'),'第 2 段階');
    assert.deepEqual(picker.routeGroups(options).flatMap(row=>row.options.map(x=>x.key)),order);
    const renamed={...options.find(o=>!o.groupKey&&!o.fallback),name:'上路直达洗地流'};
    assert.equal(localized.routeName(renamed),'上・直行・開幕航空攻撃重視','a changed name must not reuse the old preset translation');
    i18n.setLocale('zh-TW');assert.equal(localized.routeName(option),'中路潛水母艦流');
    assert.equal(localized.phaseLabel('第 2 阶段'),'第 2 階段');
    assert.equal(JSON.stringify(options),original);
  }finally{i18n.setLocale('zh-CN');}
});

test('each main stage keeps one distinct picker name per group when its winner or path changes',()=>{
  const {maps}=require('../../data/normal_route_guides.json'),translations=require('../../src/ui/i18n/maps');
  try{
    for(const [locale,field] of [['zh-CN',null],['zh-TW','zhTW'],['ja-JP','ja']]){
      i18n.setLocale(locale);
      for(const [scope,entry] of Object.entries(maps)){
        if(entry.target!=='boss'&&scope!=='1-6')continue;
        const options=routes.recommendedOptions(scope.split(':')[0],entry.target,entry.phase||undefined)
          .filter(o=>!o.fallback&&!o.saury);
        const groups=routes.groupOptions(options),labels=new Set();
        for(const group of groups){
          const first=group[0],title=localized.routeName(first);
          assert(!labels.has(title),locale+' '+scope+' '+title);labels.add(title);
          if(group.length>1||first.fixedPathNames){
            assert(first.pickerName,first.key);
            if(field)assert.equal(title,translations[field][first.pickerName],first.key);
          }
          for(const member of group){
            assert.equal(localized.routeName(member),title,member.key);
            for(const name of Object.values(member.fixedPathNames||{}))
              assert.equal(localized.routeName({...member,name}),title,member.key);
            if(member.id==='5-1-heavy-ca-fast'||member.id==='5-5-03')assert.equal(title,localized.routeName(group[0]));
            else if(member.strategy?.minimumSpeed==='fastPlus')assert.match(title,/高速＋/,member.key);
            if(member.strategy?.minimumSpeed==='fastest')assert.match(title,/最速/,member.key);
          }
        }
      }
    }
  }finally{i18n.setLocale('zh-CN');}
});

test('all route variants have distinct localized names in their stage and keep exact speed tiers',()=>{
  const {maps}=require('../../data/normal_route_guides.json'),names=require('../../src/ui/i18n/route_names.json');
  const entries=Object.entries(maps),guides=entries.flatMap(([,entry])=>entry.routes);
  assert.deepEqual(Object.keys(names).sort(),guides.map(o=>o.key).sort());
  try{
    for(const [locale,field] of [['zh-CN','zhCN'],['zh-TW','zhTW'],['ja-JP','ja']]){
      i18n.setLocale(locale);
      let count=0;
      for(const [scope,entry] of entries){
        const labels=entry.routes.map(option=>{
          const name=names[option.key],actual=localized.routeName(option);
          assert.equal(name.source,option.name,option.key);
          assert.equal(actual,locale==='zh-CN'?name.zhCN||name.source:name[field],option.key);
          assert(actual?.trim(),option.key);
          if(option.strategy?.minimumSpeed==='fastPlus')assert.match(actual,/高速＋/,option.key);
          if(option.strategy?.minimumSpeed==='fastest')assert.match(actual,/最速/,option.key);
          return actual;
        });
        assert.equal(new Set(labels).size,labels.length,`${locale}: ${scope}`);
        if(entry.target==='boss'||scope==='1-6')count+=picker.routeGroups(entry.routes)[0].options.length;
      }
      assert.equal(count,137);
      const label=key=>localized.routeName(guides.find(o=>o.key==='guide:'+key));
      assert.equal(label('5-1-upper-bb-cl'),{'zh-CN':'上路双战双轻巡流','zh-TW':'上路雙戰雙輕巡流','ja-JP':'上・戦艦2隻＋軽巡2隻'}[locale]);
      assert.doesNotMatch(label('5-1-heavy-ca'),/高速＋/);
      assert.match(label('5-1-heavy-ca-fast'),/重巡[级級].*高速＋/);
      for(const key of ['5-1-upper-ca','7-5-02','7-5-07','7-5-12','7-5-13'])assert.match(label(key),/重巡[级級]/,key);
      assert.match(label('7-5-13'),/双重巡级|雙重巡級|重巡級2隻/);
      assert.match(label('2-4-resource-both'),/或|または/);
      assert.match(label('2-4-resource-nails'),/G/);
      if(locale==='ja-JP'){
        assert.equal(label('2-1-dual-aviation-battleships'),'空母・輸送艦狩り（航戦編成）');
        assert.equal(label('2-1-dual-carriers'),'空母・輸送艦狩り（空母編成）');
      }
    }
  }finally{i18n.setLocale('zh-CN');}
});

test('own formations translate all five choices and qualify conflicting or incomplete branch readings',()=>{
  const paths=[['A','C','D','G','M'],['A','C','E','H','G','M']];
  const rows=[['A','lineAhead'],['C','echelon'],['D','doubleLine'],['G','diamond'],['M','lineAhead']]
    .map(([id,ownFormation])=>({id,ownFormation}));
  const branches=[{path:paths[0],formations:rows},{path:paths[1],formations:[
    {id:'E',ownFormation:'lineAbreast'},{id:'G',ownFormation:'diamond'},{id:'C',ownFormation:'doubleLine'}]}];
  const combat={diagnostics:{nodes:rows,branches}};
  try{
    for(const [locale,prefix,names] of [
      ['zh-CN','我方推荐阵形：',['单纵阵','复纵阵','轮形阵','梯形阵','单横阵']],
      ['zh-TW','我方推薦陣形：',['單縱陣','複縱陣','輪形陣','梯形陣','單橫陣']],
      ['ja-JP','自艦隊の推奨陣形：',['単縦陣','複縦陣','輪形陣','梯形陣','単横陣']]]){
      i18n.setLocale(locale);
      const labels=localized.ownFormations(combat,paths);
      assert.equal(labels.get('E'),prefix+names[4]);assert.equal(labels.get('D'),prefix+names[1]);
      assert.equal(labels.get('G'),prefix+names[2]);
      assert.equal(labels.get('C'),`${prefix}${names[3]}（A→C→D→G→M）／${names[1]}（A→C→E→H→G→M）`);
      assert.equal(labels.get('M'),`${prefix}${names[0]}（A→C→D→G→M）`);
    }
    const single=localized.ownFormations({path:paths[0],diagnostics:{nodes:[{id:'C',formation:'lineAhead'},
      {id:'M',ownFormation:'unknown'},{id:'E',ownFormation:'diamond'}]}},paths);
    assert.equal(single.size,0,'no comparison flags, unsupported values, or nodes outside the forecast path');
    assert.equal(localized.ownFormations({path:paths[1],diagnostics:{nodes:rows}},[paths[0]]).size,0);
  }finally{i18n.setLocale('zh-CN');}
});

test('smoke uses absolute layer rates, qualifies branch-only orders and never borrows representative smoke',()=>{
  const paths=[['A','B','D','E'],['A','C','D','E']],smoke={rate:.805,layers:[.4,.305,.1]};
  const row=(id,reading)=>({id,kind:'battle',ownFormation:'lineAhead',smoke:reading});
  const branches=paths.map((path,i)=>({path,formations:[row('A',smoke),row('D',i?undefined:smoke),
    row('E',i?{rate:.805,layers:[0,.805,0]}:smoke)]}));
  const combat={status:'estimated',diagnostics:{nodes:[row('B',smoke)],representativePath:paths[0],branches}};
  try{
    for(const [locale,hint] of [
      ['zh-CN','建议施放烟幕 · 发动率 80.5%\n一层 40% · 二层 30.5% · 三层 10%'],
      ['zh-TW','建議施放煙幕 · 發動率 80.5%\n一層 40% · 二層 30.5% · 三層 10%'],
      ['ja-JP','煙幕展開を推奨 · 発動率 80.5%\n一重 40% · 二重 30.5% · 三重 10%']]){
      i18n.setLocale(locale);
      const {ownFormations,smokeHints}=localized.nodeOrders(combat,paths);
      assert.equal(smokeHints.get('A'),hint);assert(!smokeHints.has('B'));
      assert.equal(smokeHints.get('D'),'A→B→D→E：'+hint);
      assert(smokeHints.get('E').startsWith('A→B→D→E：'+hint+'\nA→C→D→E：'));
      assert.match(smokeHints.get('E'),/0% · .+ 80.5% · .+ 0%$/);
      assert.doesNotMatch(ownFormations.get('D'),/→/,'smoke differences do not split identical formations');
      assert(!localized.nodeOrders(combat,[paths[1]]).smokeHints.has('D'));
    }
  }finally{i18n.setLocale('zh-CN');}
  const single=(entry,status='estimated')=>localized.nodeOrders({status,path:paths[0],diagnostics:{nodes:[entry]}},paths).smokeHints;
  assert.match(single(row('A',smoke)).get('A'),/^A→B→D→E：/);
  assert.match(single(row('B',{rate:1,layers:[.1,.2,.7]})).get('B'),/发动率 100%/);
  for(const entry of [row('C',smoke),{...row('B',smoke),ownFormation:'unknown'},{...row('B',smoke),kind:'unknown'},
    ...[undefined,null,{rate:0,layers:[0,0,0]},{rate:.7,layers:[.3,.2]}, {rate:.7,layers:[.4,.4,.4]}, {rate:.7,layers:[.7,-.1,.1]},
      {rate:.7,layers:[.7,NaN,0]},{rate:70,layers:[10,20,40]}].map(value=>row('B',value))])assert.equal(single(entry).size,0);
  assert.equal(single(row('B',smoke),'unknown').size,0);
});

test('map translation retains combat values, source paths, and game enemy identities',()=>{
  const profile=previewForMap('1-4'),before=JSON.stringify(profile),source=formations.nodeFormations('1-4','H');
  const air=formations.landBaseAirState({power:{min:100,max:100}},{landBaseAirPower:60});
  try{
    i18n.setLocale('ja-JP');
    const tree=preview(h,{profile,nodeId:'H',showDetails:true,compact:true,nodePopup:true,enemyPortrait:()=>null});
    assert.match(text(tree),/敵編成/);
    assert.equal(localized.airState(air),'推定航空優勢');
    const enemy=source[0].ships.find(row=>row.apiId);
    assert(enemy);assert.notEqual(localized.enemyName(enemy),enemy.name);
    assert.equal(localized.enemyName({apiId:999999,name:'待确认'}),'待确认','unknown game names must not be translated as UI text');
    assert.equal(localized.enemyName({apiId:1587,name:'北方栖姬',familyKey:'北方棲姫'}),'北方棲姫','aggregated families must not become an individual variant');
    assert.equal(localized.airbaseName({id:1,name:'第 1 航空队',nameIsFallback:true}),'第1航空隊');
    assert.equal(localized.airbaseName({id:1,name:'第 1 航空队',nameIsFallback:false}),'第 1 航空队','game-provided names must remain unchanged');
    i18n.setLocale('zh-TW');assert.equal(localized.airState(air),'預計空優');
    assert.equal(formations.landBaseAirState({power:{min:100,max:100}},{landBaseAirPower:60}),air);
    assert.deepEqual(formations.nodeFormations('1-4','H'),source);
    assert.equal(JSON.stringify(profile),before);
  }finally{i18n.setLocale('zh-CN');}
});
