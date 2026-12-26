'use strict';
require('../../fixtures/quests/historical');
const test=require('node:test'),assert=require('node:assert/strict');
const event=require('../../fixtures/quests/2026-halloween.json');
const {listRelatedQuests,evaluateFleetRequirements}=require('../../../src/domain/quests/quest_requirements');
const byCode=new Map(event.quests.map(q=>[q.code,q]));
const observed=(code,overrides={})=>{const q=byCode.get(code);return {api_no:q.ids[0],api_title:q.title,api_state:2,...overrides};};
function fixture(ships){
  const state={info:{ships:{}},const:{$ships:{}}};
  const slots=ships.map(([id,name,type=2,ctype=1])=>{
    state.info.ships[id]={api_id:id,api_ship_id:id,api_slot:[],api_slot_ex:0};
    state.const.$ships[id]={api_id:id,api_name:name,api_stype:type,api_ctype:ctype};
    return {id,slots:[],ex:-1};
  });
  return {state,slots};
}
const query=(tasks,mapId='1-3',options={})=>listRelatedQuests({state:{},slots:[],mapId,
  questState:{known:true,tasks},now:Date.parse('2026-10-31T00:00:00+09:00'),...options});

test('festival records separate activity dates, categories, game IDs and sources',()=>{
  assert.equal(event.startDate,'2026-10-14');assert.equal(event.endDate,'2026-11-12');assert.equal(event.timeZone,'Asia/Tokyo');
  assert.equal(event.quests.length,11);assert.equal(event.quests.filter(q=>q.category==='B').length,8);
  assert.equal(event.quests.filter(q=>q.category==='C').length,1);assert.equal(event.quests.filter(q=>q.category==='F').length,2);
  assert.equal(new Set(event.quests.flatMap(q=>q.ids)).size,11);
  assert(event.quests.every(q=>q.requireTitleMatch&&q.source.url&&q.source.idSource));
});

test('only active or available matching event tasks appear on their specified maps',()=>{
  const tasks=event.quests.map(q=>observed(q.code));
  const expected={'2610B1':[['1-3','1-4','2-1'],2],'2610B2':[['1-2','1-5','2-2','2-3'],1],
    '2610B3':[['2-1','2-5','3-1'],2],'2610B4':[['4-2','4-3','4-4'],1],
    '2610B5':[['1-1','1-3'],4],'2610B6':[['1-2','1-4','1-5'],1],
    '2610B7':[['2-1','2-2'],2],'2610B8':[['3-2','3-4','3-5'],1]};
  for(const [code,[maps,count]] of Object.entries(expected)){
    for(const map of maps){const result=query(tasks,map).tasks.find(q=>q.code===code);
      assert(result,`${code} ${map}`);assert.equal(result.goals[0].count,count);assert.equal(result.goals[0].rankMin,'S');}
    assert(!query(tasks,'6-5').tasks.some(q=>q.code===code));
  }
  assert.equal(query([observed('2610B1',{api_state:3})]).tasks.length,1);
  assert.equal(query([observed('2610B1',{api_title:'不同任务'})]).tasks.length,0);
  assert.equal(query([observed('2610B1')],'1-3',{now:Date.parse('2026-10-13T23:59:59+09:00')}).tasks.length,0);
  assert.equal(query([observed('2610B1')],'1-3',{now:Date.parse('2026-10-14T00:00:00+09:00')}).tasks.length,1);
  assert.equal(query([observed('2610C1'),observed('2610F1'),observed('2610F2')]).tasks.length,0);
});

test('pumpkin escort quest retains all map goals and highlights the current map',()=>{
  const task=query([observed('2610B2')],'1-2').tasks[0];
  assert.deepEqual(task.goals.map(goal=>[goal.map,goal.relatedToCurrent]),[['1-2',true],['1-5',false],['2-2',false],['2-3',false]]);
});

test('festival ends after November 12 in Japan for sortie and practice quests',()=>{
  const {resolvePracticeCodes}=require('../../../src/domain/quests/practice_quests');
  const lastMoment=Date.parse('2026-11-12T23:59:59+09:00');
  const expired=Date.parse('2026-11-13T00:00:00+09:00');
  assert.equal(query([observed('2610B1')],'1-3',{now:lastMoment}).tasks.length,1);
  assert.equal(query([observed('2610B1')],'1-3',{now:expired}).tasks.length,0);
  assert.equal(resolvePracticeCodes(['2610C1'],lastMoment)[0].code,'2610C1');
  assert.throws(()=>resolvePracticeCodes(['2610C1'],expired),/任务/);
});

test('flagship and companion counts, named remodels and coastal escort class are evaluated',()=>{
  let f=fixture([[508,'鈴谷航改二',7],[2,'夕立改二'],[3,'村雨改二']]);
  const opening=byCode.get('2610B1');
  assert.equal(evaluateFleetRequirements(opening.fleet,f.state,f.slots,1).status,'met');
  assert.equal(evaluateFleetRequirements(opening.fleet,f.state,f.slots.slice(0,2),1).status,'unmet');
  f=fixture([[1,'非指定舰'],[2,'夕立'],[3,'村雨'],[4,'鈴谷']]);
  assert.equal(evaluateFleetRequirements(opening.fleet,f.state,f.slots,1).status,'unmet');
  f=fixture([[530,'伊504',13],[2,'村雨'],[3,'朧']]);
  assert.equal(evaluateFleetRequirements(byCode.get('2610B4').fleet,f.state,f.slots,1).status,'met');
  f=fixture([[1,'第四号海防艦',1,104],[2,'第二十二号海防艦',1,104],[3,'第三〇号海防艦',1,104],[4,'樫',2]]);
  assert.equal(evaluateFleetRequirements(byCode.get('2610B6').fleet,f.state,f.slots,1).status,'met');
  f=fixture([[1,'迅鯨',20],[2,'朧'],[3,'夕立']]);
  assert.equal(evaluateFleetRequirements(byCode.get('2610B7').fleet,f.state,f.slots,1).status,'unmet');
  f.state.const.$ships[1].api_name='迅鯨改';
  assert.equal(evaluateFleetRequirements(byCode.get('2610B7').fleet,f.state,f.slots,1).status,'met');
});

const christmas=require('../../../data/quests/limited/2026-christmas.json');
const dec18=Date.parse('2026-12-18T00:00:00+09:00');
const christmasTasks=christmas.quests.map(q=>({api_no:q.ids[0],api_title:q.title,api_category:10,api_state:2}));

test('Christmas sorties require matching live titles and link all ten boss objectives from the event start in Japan',()=>{
  const {listOverviewQuests}=require('../../../src/domain/quests/quest_overview');
  const {links}=require('../../../src/ui/components/quest_wiki_links');
  const expected=[
    [962,'2612B1',['1-2','1-3'],4,'A'],
    [963,'2612B2',['2-2','2-3','2-4'],2,'S'],
    [964,'2612B3',['1-5','2-1'],3,'S'],
    [965,'2612B4',['2-5','3-5','4-5'],2,'S']
  ];
  const overview=listOverviewQuests({state:{},questState:{known:true,tasks:christmasTasks},now:dec18}).tasks;
  for(const [id,code,maps,count,rank] of expected){
    const live=christmasTasks.find(item=>item.api_no===id);
    const row=overview.find(task=>task.code===code);
    assert.equal(row.id,id);assert.equal(row.period,'限时单次');
    assert.deepEqual(row.goals.map(g=>[g.kind,g.map,g.count,g.rankMin,g.destinations[0].area,g.destinations[0].target]),
      maps.map(map=>['bossWin',map,count,rank,map,'boss']));
    for(const map of maps){
      const tasks=query(christmasTasks,map,{now:dec18}).tasks;
      assert.deepEqual(tasks.map(task=>task.code),[code]);
      assert.deepEqual(tasks[0].goals.filter(g=>g.relatedToCurrent).map(g=>g.map),[map]);
    }
    assert.deepEqual(query([live],maps[0],{now:dec18-1}).tasks,[]);
    assert.deepEqual(query([{...live,api_title:'别的限时任务'}],maps[0],{now:dec18}).tasks,[]);
    assert.equal(new URL(links(row).japanese).hash,'#id-'+code);
    assert.equal(new URL(links(row).chinese).hash,'#'+code);
    assert.deepEqual(row.rewards.choices.map(group=>group.length),[3,3]);
  }
  assert.deepEqual(overview.find(q=>q.id===964).rewards.choices[0][0],
    {kind:12,id:47,name:'三式水中探信儀',count:2,level:9});
  const last=overview.find(q=>q.id===965);
  assert.deepEqual(last.rewards.resources.map(item=>item.amount),[2026,1225]);
  assert.equal(last.rewards.choices[1][1].id,105);
  assert.equal(last.rewards.choices[1][1].count,4);
});

test('the final Christmas sortie references the existing daily eight-win winter exercise',()=>{
  const {listPracticeQuests}=require('../../../src/domain/quests/practice_quests');
  const questState={known:true,tasks:[{api_no:314,api_title:'冬季大演習',api_state:2,api_category:3}]};
  const [winter]=listPracticeQuests({state:{},questState,now:dec18}).tasks;
  assert.equal(winter.code,'P314');assert.equal(new URL(winter.source.url).hash,'#id-Cs2');
  assert.equal(winter.goals[0].count,8);assert.equal(winter.goals[0].withinDay,true);
  assert.deepEqual(christmas.quests.find(q=>q.code==='2612B4').prerequisites.allOf,['2612B3',winter.code]);
});

test('Christmas fleet totals include the flagship and distinguish required forms, conversions and escort classes',()=>{
  const check=(code,ships)=>{
    const {state,slots}=fixture(ships);
    const quest=christmas.quests.find(q=>q.code===code);
    return evaluateFleetRequirements(quest.fleet,state,slots,1).status;
  };
  const scouts=[[1,'自由舰'],[2,'狭霧改'],[3,'浜波改'],[4,'陽炎改二'],[5,'日枝丸改']];
  assert.equal(check('2612B1',scouts),'met');
  assert.equal(check('2612B1',scouts.slice(0,-1)),'unmet');
  assert.equal(check('2612B2',[[508,'鈴谷航改二',7],[509,'熊野航改二',7]]),'met');
  assert.equal(check('2612B2',[[630,'Gotland andra',3],[668,'矢矧改二乙',3]]),'met');
  assert.equal(check('2612B2',[[1,'利根改二'],[2,'筑摩改二']]),'met');
  assert.equal(check('2612B2',[[1,'那珂改二'],[2,'矢矧改'],[3,'利根改'],[4,'筑摩改'],[5,'熊野丸']]),'unmet');
  assert.equal(check('2612B2',[[1,'自由舰'],[2,'那珂'],[3,'球磨']]),'unmet');
  assert.equal(check('2612B3',[[637,'第四号海防艦',1,104],[2,'福江改',1]]),'met');
  assert.equal(check('2612B3',[[1,'鵜来改',1,117],[2,'朝雲改'],[3,'山雲改']]),'unmet');
  const carriers=[[1061,'Béarn amélioration',11],[2,'翔鶴改二甲',18],[3,'Commandant Teste改',16]];
  assert.equal(check('2612B4',carriers),'met');
  assert.equal(check('2612B4',carriers.slice(0,2)),'unmet');
  assert.equal(check('2612B4',[[4,'自由舰'],...carriers]),'unmet');
});
