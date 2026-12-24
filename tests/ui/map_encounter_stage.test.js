'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {mapOverview}=require('../../src/application/models/normal_map');
const {previewForMap}=require('../../src/domain/routes/sortie_profile');
const i18n=require('../../src/shared/i18n');
const render=require('../../src/ui/maps/route_preview');
const h=(type,props,...children)=>({type,props:props||{},children:children.flat()});
const all=(tree,match)=>tree?.props?[...(match(tree)?[tree]:[]),...tree.children.flatMap(child=>all(child,match))]:[];
const text=tree=>tree?.props?tree.children.map(text).join(''):String(tree??'');
const byClass=(tree,name)=>all(tree,n=>n.props.className===name)[0];

// Exercise the enlarged map's actual node and tab controls, including re-renders.
function open(profile,id,hqLevel,options={}){
  let nodeId,formationIndex=0;
  const draw=()=>render(h,{profile,hqLevel,nodeId,formationIndex,showDetails:!!nodeId,nodePopup:true,
    compact:true,fixedNodes:true,showPaths:false,idSuffix:'-expanded',onNode:value=>{nodeId=value;},
    onFormationIndex:value=>{formationIndex=value;},enemyPortrait:enemy=>h('img',{id:enemy.apiId}),...options});
  const marker=all(draw(),n=>n.props.role==='button'&&n.props.key===id)[0];assert(marker,profile.area+' '+id);
  marker.props.onClick({stopPropagation(){}});
  const popup=()=>byClass(draw(),'paa-map-node-popover');
  const tabs=tree=>all(tree,n=>n.props.role==='tab');
  return {labels:tabs(popup()).map(text),select(i){
    tabs(popup())[i].props.onClick();const tree=popup();
    assert.deepEqual(tabs(tree).map(n=>n.props['aria-selected']),tabs(tree).map((_,j)=>i===j));
    const label=name=>text(byClass(tree,'paa-map-'+name));
    return {text:text(tree),ships:all(tree,n=>n.type==='img').map(n=>n.props.id),air:label('formation-air'),
      base:label('formation-base-air'),state:label('airstrike-state'),formation:label('enemy-formation'),sample:label('formation-sample')};
  }};
}
function southern(done){
  const row={api_id:55,api_gauge_type:1,api_gauge_num:1,api_cleared:1};
  if(Number.isInteger(done))Object.assign(row,{api_required_defeat_count:5,api_defeat_count:done});
  const store={info:{maps:{11:{api_id:11},55:row}},airbaseSync:{complete:done!=='unknown'}};
  return mapOverview('5-5','boss',undefined,{},store).profile;
}

test('5-5 S preserves wiki pattern numbers and switches ordered fleets, formation counts and air together',()=>{
  for(const [done,total,counts,formations] of [
    [1,1233,[296,192,319,117,309],'复纵阵 8.5% / 轮形阵 15.5%'],
    [4,238,[66,50,54,22,46],'复纵阵 10.5% / 轮形阵 17.2%']]){
    const panel=open(southern(done),'S',112);
    assert.deepEqual(panel.labels,['1','2','3','4','5']);
    for(const [i,count] of counts.entries()){
      const row=panel.select(i);
      assert.equal(row.air,'制空 '+[131,149,251,261,261][i]);
      assert.equal(row.formation,[formations,'轮形阵','轮形阵','复纵阵','单纵阵'][i]);
      assert(row.sample.includes(`（${count}/${total}）`));assert(row.sample.includes(done===4?'斩杀':'削血中'));
      assert.match(row.sample,/110–119/);assert.doesNotMatch(row.text,/击破后|beforeClear|afterClear/);
      if(i===4)assert.deepEqual(row.ships,[1548,1562,1562,1577,1577,1531]);
    }
  }
  for(const done of [5,'synced-clear']){
    const panel=open(southern(done),'S',120);
    assert.deepEqual(panel.labels,['6','7','8']);
    for(const [i,ids] of [[1579,1562,1577,1577,1577,1577],[1565,1528,1562,1577,1577,1533],[1562,1543,1579,1577,1577,1533]].entries()){
      const row=panel.select(i);
      assert.deepEqual(row.ships,ids);assert.equal(row.air,'制空 '+[191,237,191][i]);
      assert.equal(row.formation,i===2?'复纵阵':'轮形阵');
      assert(row.sample.includes(`（${[459,552,632][i]}/1643）`));assert.match(row.sample,/击破后.*Lv\.120$/);
      assert.doesNotMatch(row.text,/击破前|beforeClear|afterClear|斩杀/);
    }
  }
});

test('5-5 P keeps all six fleets, pools pre-clear observations and uses the independent post-clear sample',()=>{
  for(const done of [0,4,5,'unknown']){
    const panel=open(southern(done),'P',112),row=panel.select(1);
    assert.deepEqual(panel.labels,['1','2','3','4','5','6']);
    assert.deepEqual(row.ships,[1561,1529,1591,1577,1577,1577]);assert.equal(row.air,'制空 94');
    assert.equal(panel.select(5).air,'制空 107');
    if(done==='unknown'){
      assert.equal(row.formation,'单纵阵 / 复纵阵');assert.equal(row.sample,'');
    }else if(done===5){
      assert.equal(row.formation,'单纵阵 10.3% / 复纵阵 7.4%');assert.match(row.sample,/17.6%（24\/136）.*击破后/);
    }else{
      assert.equal(row.formation,'单纵阵 8.4% / 复纵阵 5.8%');assert.match(row.sample,/14.2%（110\/775）.*击破前（含斩杀）/);
    }
  }
});

test('uncertain progress or unsupported HQ never invents a frequency; stage labels stay localized',()=>{
  const previous=i18n.getLocale();
  try{
    for(const [locale,unknown,before,after,observed,formation] of [
      ['zh-CN','血条阶段待确认','击破前','击破后','观测占比','复纵阵'],
      ['zh-TW','血條階段待確認','擊破前','擊破後','觀測占比','複縱陣'],
      ['ja-JP','進行状況が不明','ゲージ破壊前','ゲージ破壊後','観測率','複縦陣']]){
      i18n.setLocale(locale);
      const panel=open(southern('unknown'),'S',120);
      assert.deepEqual(panel.labels,['1','2','3','4','5','6','7','8']);
      for(const [i,stage] of [[0,before],[7,after]]){
        const row=panel.select(i);assert(row.text.includes(stage));assert(row.text.includes(unknown));
        assert(row.formation.includes(formation));assert.doesNotMatch(row.text,/KCNav|%|beforeClear|afterClear|map\./);
      }
      const known=open(southern(5),'S',120).select(2);assert(known.sample.includes(observed));assert(known.sample.includes(after));
      const unsupported=open(southern(5),'S',109).select(2);assert(unsupported.text.includes(after));assert.equal(unsupported.sample,'');
    }
  }finally{i18n.setLocale(previous);}
});

test('other gauges retain their own pattern IDs and first-wave air in the rendered panel',()=>{
  const base={id:1,targets:['M'],slots:[],air:{label:'出击制空',value:'330',power:{min:330,max:330}}};
  for(const [encounterStage,labels,air,baseAir,state] of [['final',['3 斩杀'],312,318,'预计空均'],['after',['1','2'],209,215,'预计空优']]){
    const panel=open(previewForMap('6-5',{encounterStage}),'M',120,{airbases:[base]}),row=panel.select(0);
    assert.deepEqual(panel.labels,labels);assert.equal(row.air,'制空 '+air);assert.equal(row.base,'对陆航首波制空 '+baseAir);
    assert.equal(row.state,state);assert.equal(row.ships.length,12);
  }
  const third=open(previewForMap('7-5',{phase:'gauge3',encounterStage:'final'}),'J',120);
  assert.deepEqual(third.labels,['3','4']);assert.equal(third.select(1).air,'制空 69');
  const repeated=open(previewForMap('5-6',{phase:'gauge2'}),'Q1',120);
  assert.deepEqual(repeated.labels,['1','2-1','2-2']);
  assert.equal(repeated.select(1).air,'制空 185');assert.equal(repeated.select(2).air,'制空 216');
});

test('6-4 frequencies follow the highlighted incoming branch, not tab position or an arbitrary first branch',()=>{
  const profile=previewForMap('6-4',{encounterStage:'after'});
  const sample=highlightPaths=>open({...profile,highlightPaths},'N',120).select(0).sample;
  assert.match(sample([['F','N']]),/145\/27572/);assert.match(sample([['I','N']]),/60\/9586/);
  assert.match(sample([['F','N'],['I','N']]),/209\/38365/);
  assert.equal(open(previewForMap('6-4',{encounterStage:'before'}),'N',120).select(0).sample,'');
  assert.equal(open(profile,'G',120).select(0).sample,'','same ship with a conflicting observed formation is not a match');
});
