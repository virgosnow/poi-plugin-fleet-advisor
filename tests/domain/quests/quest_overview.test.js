'use strict';
require('../../fixtures/quests/historical');
const test=require('node:test'),assert=require('node:assert/strict');
const {listOverviewQuests,destinations,missionId}=require('../../../src/domain/quests/quest_overview');
const catalog=require('../../../data/quests/requirements.json').quests;
const event=require('../../fixtures/quests/2026-halloween.json');
const byCode=code=>[...catalog,...event.quests].find(quest=>quest.code===code);
const live=(code,state=2)=>{const q=byCode(code);return {api_no:q.ids[0],api_title:q.title,api_state:state};};
const query=tasks=>listOverviewQuests({state:{},questState:{known:true,tasks},now:Date.parse('2026-11-01T00:00:00Z')});

test('B212 displays the second 7-2 Boss node without changing its stored goal key',()=>{
  const definition=byCode('B212'),original=definition.goals.find(goal=>goal.map==='7-2');
  assert.equal(original.node,undefined);
  const task=query([live('B212')]).tasks[0],goal=task.goals.find(item=>item.map==='7-2');
  assert.equal(goal.label,'7-2 M点 Boss S胜 1次');
  assert.equal(goal.key,require('node:crypto').createHash('sha256').update(JSON.stringify(original)).digest('hex'));
  assert.deepEqual(goal.destinations[0],{kind:'normal',area:'7-2',target:'boss',phase:'gauge2',label:'7-2'});
  const display=require('../../../src/ui/i18n/quest_display'),locale=require('../../../src/shared/i18n');
  try{
    locale.setLocale('ja-JP');assert.match(display.structuredGoal(goal),/7-2 M.*S勝利/);
    locale.setLocale('zh-TW');assert.match(display.structuredGoal(goal),/7-2 M.*S勝/);
  }finally{locale.setLocale('zh-CN');}
});

test('By17 provides sortie goals and reviewed rewards; unknown category 10 remains a sortie',()=>{
  const rows=query([{...live('By17'),api_category:10},{api_no:1099,api_title:'未收录任务',api_category:10,api_state:2}]).tasks;
  const task=rows.find(row=>row.code==='By17');
  assert.equal(task.category,'B');assert.equal(task.period,'年常');
  assert.deepEqual(task.goals.map(goal=>goal.map),['1-4','2-1','2-2','2-3']);
  assert.deepEqual(task.rewards.resources.map(row=>row.amount),[300,300,300]);
  assert.deepEqual(task.rewards.choices.map(group=>group.map(row=>[row.name,row.count])),[
    [['弹药',1200],['铝土',1000],['高速修复材',5]],[['开发资材',9],['勋章',1],['新型兵装资材',2]]]);
  assert.equal(rows.find(row=>row.id===1099).category,'B');
});

test('September sorties match live category 10 titles, verified wiki links and typed choice rewards',()=>{
  const targets=require('../../../data/quests/wiki_targets.json').quests;
  const cases=[
    [1050,'By17','2609B1','年常','「第九戦隊」抜錨！前線展開せよッ！'],
    [1051,'By18','2609B2','年常','改装「1YB3H」旗艦、敵中を突破せよ！'],
    [1052,'B217','B217','单次','改装多目的搭載母艦「北上改三」、出撃ッ！']
  ];
  for(const [api_no,code,anchor,period,api_title] of cases){
    const task={api_no,api_title,api_category:10,api_state:2},row=query([task]).tasks[0];
    assert.equal(row.code,code);assert.equal(row.period,period);assert.equal(row.category,'B');
    assert.equal(new URL(row.source.url).hash,`#id-${anchor}`);
    assert.deepEqual(targets[code],{title:api_title,page:'main',anchor:code});
    assert.notEqual(query([{...task,api_title:'別任務'}]).tasks[0].code,code);
  }
  const [yamashiro,kita]=['By18','B217'].map(code=>query([live(code)]).tasks[0]);
  assert.equal(yamashiro.goals.find(g=>g.map==='1-6').destinations[0].target,'N');
  const typed=row=>row.rewards.choices.map(group=>group.map(item=>[item.kind,item.id,item.count,item.level||0]));
  assert.deepEqual(typed(yamashiro),[[[13,33,2500,0],[13,1,12,0],[13,105,1,0]],[[13,104,2,0],[13,75,2,0],[13,57,2,0]]]);
  assert.deepEqual(typed(kita),[[[13,64,1,0],[12,68,4,0],[12,58,1,5]],[[13,57,3,0],[12,494,1,2],[12,364,1,0]]]);
  assert.deepEqual(yamashiro.rewards.resources.map(r=>[r.name,r.amount]),[['燃料',1000],['弹药',1000],['铝土',1000]]);
  assert.deepEqual(kita.rewards.resources.map(r=>[r.name,r.amount]),[['燃料',1300],['弹药',1300],['钢材',1300]]);
});

test('overview includes observed sortie and expedition tasks with real destinations and phases',()=>{
  const result=query([live('B131'),live('Dw2'),live('2610B2'),live('B2',1),live('B2',3)]);
  const task=code=>result.tasks.find(row=>row.code===code);
  assert.equal(result.status,'ready');assert(task('2610B2'));assert.equal(task('B2').state,3);
  assert.deepEqual(task('B131').goals.find(goal=>goal.label.includes('7-2')).destinations[0],
    {kind:'normal',area:'7-2',target:'boss',phase:'gauge2',label:'7-2'});
  assert.deepEqual(task('Dw2').goals[0].destinations.map(item=>item.missionId),[37,38]);
  assert(task('2610B2').goals.some(goal=>goal.destinations.some(destination=>destination.area==='1-2')));
  assert.equal(missionId('A1'),100);assert.equal(missionId('B1'),110);assert.equal(missionId('invalid'),null);
});

test('overview only includes active tasks, including unknown ones, and retains observed progress',()=>{
  const result=query([{...live('B131'),api_progress_flag:1},{...live('Dw2'),api_progress_flag:2},
    {...live('B2',1),api_category:2},{...live('B2',3),api_category:2},
    {api_no:999999,api_category:2,api_title:'未知进行中',api_state:2},
    {api_no:999998,api_category:4,api_title:'未知未受领',api_state:1}]);
  assert.deepEqual(result.tasks.map(row=>row.code).filter(Boolean).sort(),['B131','B2','Dw2']);
  assert.equal(result.tasks.find(row=>row.code==='B131').progressFlag,1);
  assert.equal(result.tasks.find(row=>row.code==='Dw2').progressFlag,2);
  assert(result.tasks.some(row=>row.id===999999));assert(!result.tasks.some(row=>row.id===999998));
  assert.equal(query([live('B2',1),live('B2',3)]).tasks.length,1);
});

test('overview retains the actual game description independently of catalog goals',()=>{
  const raw='【編成】<b>艦隊</b>を編成！<br>出撃 &amp; 勝利 &#x2605;';
  const result=query([{...live('B131'),api_detail:raw},{api_no:999999,api_category:2,api_title:'未知',api_state:2,api_detail:'情報<br>不足'}]);
  assert.equal(result.tasks.find(row=>row.code==='B131').description,'【編成】艦隊を編成！\n出撃 & 勝利 ★');
  assert.equal(result.tasks.find(row=>row.id===999999).description,'情報\n不足');
  assert.equal(query([live('B131')]).tasks[0].description,'');
});

test('overview retains every other active game category without guessing catalog data',()=>{
  const collision=live('B131');
  const input=[
    {api_no:999991,api_category:1,api_title:'编成',api_detail:'編成<br>第一艦隊',api_state:2,api_label_type:2,api_get_material:[10,0,0,0]},
    {api_no:999992,api_category:5,api_title:'补给',api_state:3},
    {api_no:999993,api_category:6,api_title:'未知工厂',api_state:2},
    {api_no:999994,api_category:7,api_title:'改装',api_state:2},
    {api_no:999995,api_category:42,api_title:'新类别',api_state:2},
    {...collision,api_category:1,api_title:'编号重复的编成任务'},
    {api_no:999996,api_category:5,api_title:'可接未接',api_state:1}
  ];
  const rows=query(input).tasks;
  assert.equal(rows.length,6);
  for(const id of [999991,999992,999993,999994,999995,collision.api_no]){
    const row=rows.find(task=>task.id===id);assert(row);assert.equal(row.code,null);
    assert.equal(row.fleetRequirements,null);assert.deepEqual(row.goals[0].destinations,[]);
    assert.equal(row.rewards.reference,false);
  }
  assert.equal(rows.find(row=>row.id===999991).description,'編成\n第一艦隊');
  assert.equal(rows.find(row=>row.id===999991).period,'daily');
  assert.equal(rows.find(row=>row.id===999991).rewards.resources[0].amount,10);
  assert.equal(rows.find(row=>row.id===999992).state,3);
});

test('other reference data requires matching game category, ID and title',()=>{
  const live={api_no:101,api_category:1,api_title:'はじめての「編成」！',api_state:2,api_get_material:[99,0,0,0]};
  const task=query([live]).tasks[0];
  assert.equal(task.code,null);assert.equal(task.otherReference.code,'A1');
  assert.equal(task.otherReference.description,'以2艘以上的阵容编成「舰队」');
  assert.equal(task.otherReference.requirementsSource,'quest-planner-v4');
  assert.equal(task.otherReference.requirements.conditions.predicate.groups[0].min,2);
  assert.equal(task.rewards.reference,true);assert.equal(task.rewards.fixed[0].kind,11);
  assert.deepEqual(task.rewards.resources.map(row=>row.amount),[99]);
  for(const change of [{api_title:'不同任务'},{api_category:5}]){
    const unmatched=query([{...live,...change}]).tasks[0];
    assert.equal(unmatched.otherReference,undefined);assert.equal(unmatched.rewards.reference,false);
  }
  assert.equal(query([{...live,api_state:1}]).tasks.length,0);
});

test('reviewed F143 keeps the flagship, exact discard amounts and uncertain consumption separate',()=>{
  const live={api_no:1170,api_category:6,api_title:'既存装備活用による対空兵装の開発',api_state:2};
  const task=query([live]).tasks[0],reference=task.otherReference;
  assert.equal(reference.code,'F143');assert.equal(reference.requirementsSource,'wiki-reviewed');
  assert.deepEqual(reference.requirements.fleet.flagship,['北上改二','北上改三']);
  assert.deepEqual(reference.requirements.operations.map(row=>row.quantity),[12,8,4]);
  assert.deepEqual(reference.requirements.prepare.map(row=>row.quantity),[36,750,8]);
  assert(reference.requirements.unresolved.length);
  assert.deepEqual(task.rewards.resources.map(row=>row.amount),[300,100]);
  assert.deepEqual(task.rewards.choices.map(group=>group.length),[3,3]);
  assert(task.rewards.choices[1].some(item=>item.rewardType==='capacity'&&item.count===5));
  assert.equal(query([{...live,api_title:'不同任务'}]).tasks[0].otherReference,undefined);
});

test('newer factory category matches F142 and F143 without relaxing ID or title checks',()=>{
  const data=require('../../../data/quests/other.json').entries,ref=data.find(q=>q.id===1164);
  const live={api_no:1164,api_category:11,api_title:ref.title,api_state:2,api_get_material:[0,200,1200,200]};
  const task=query([live]).tasks[0];
  assert.equal(task.category,'F');assert.equal(task.otherReference.code,'F142');assert.equal(task.progressCode,'F142');
  assert.deepEqual(task.goals.map(g=>[g.label,g.count]),[['废弃 三式爆雷投射機',8],['废弃 三式水中探信儀',4],['废弃 12.7cm連装高角砲',8]]);
  assert.deepEqual(task.rewards.choices.map(g=>g.length),[3,3]);
  assert(task.rewards.choices[0].some(x=>x.rewardType==='capacity'&&x.count===8));
  assert.equal(query([{...live,api_title:'不同任务'}]).tasks[0].otherReference,undefined);
  assert.equal(query([{...live,api_category:5}]).tasks[0].otherReference,undefined);
  const newer=query([{api_no:1170,api_category:11,api_title:'既存装備活用による対空兵装の開発',api_state:2}]).tasks[0];
  assert.equal(newer.category,'F');assert.equal(newer.otherReference.code,'F143');
});

test('structured goals have stable identities independent of their position',()=>{
  const first=query([live('B131')]).tasks[0].goals;
  const second=query([live('Dw2'),live('B131')]).tasks.find(row=>row.code==='B131').goals;
  assert(first.every(goal=>/^[a-f0-9]{64}$/.test(goal.key)));
  assert.deepEqual(first.map(goal=>goal.key),second.map(goal=>goal.key));
});

test('game rewards distinguish observed resources, selections and unknown data',()=>{
  const {rewards}=require('../../../src/domain/quests/quest_overview');
  const state={const:{$equips:{35:{api_name:'装备名'}},$useitems:{3:{api_name:'道具名'}}}};
  assert.deepEqual(rewards({api_get_material:[50,0,100,0],api_select_rewards:[[{api_kind:12,api_mst_id:35,api_count:2},{api_kind:13,api_mst_id:3,api_count:1}]]},state),
    {resources:[{name:'燃料',amount:50},{name:'钢材',amount:100}],fixed:[],choices:[[{name:'装备名',count:2,kind:12,id:35},{name:'开发资材',count:1,kind:13,id:3}]],reference:false,choicesFromGame:true,shipBonus:false});
  assert.equal(rewards({},state).resources,null);
  assert.deepEqual(rewards({api_get_material:[0,0,0,0]},state).resources,[]);
  assert.deepEqual(rewards({api_get_material:[1,-1,0,0]},state).resources,null);
  assert.equal(rewards({api_bonus_flag:2},state).shipBonus,true);
});

test('special quest rewards have the same semantic amounts in game choices and the local catalog',()=>{
  const {rewards}=require('../../../src/domain/quests/quest_overview');
  const read=(id,code)=>rewards({api_no:id},{},{code}).choices.flat();
  const cases=[['B170',949,898,'战果',800,'ranking'],['B211',0,902,'装备栏位',2,'capacity'],['B216',1047,904,'装备栏位',4,'capacity'],['B214',0,912,'装备栏位',12,'capacity']];
  const catalog=require('../../../data/quests/rewards.json').quests||require('../../../data/quests/rewards.json');
  for(const [code,fallback,id,name,count,rewardType] of cases){
    const questId=catalog[code]?.id||fallback,local=read(questId,code).find(row=>row.rewardType===rewardType);
    assert.deepEqual(local,{name,count,rewardType},code);
    const actual=rewards({api_select_rewards:[[{api_kind:13,api_mst_id:id,api_count:1}]]},{}).choices[0][0];
    assert.deepEqual(actual,local,code);
  }
  for(const [id,expected] of [[5,{name:'高速建造材',count:3,kind:13,id:2}],
    [50,{name:'应急修理人员',count:3,kind:13,id:50,equipmentMasterId:42,iconType:14}]]){
    const actual=rewards({api_select_rewards:[[{api_kind:13,api_mst_id:id,api_count:3}]]},{}).choices[0][0];
    assert.deepEqual(actual,expected);
  }
  const local=rewards({api_no:catalog.Bd7.id},{},{code:'Bd7'}).fixed;
  assert(local.some(row=>row.name==='高速建造材'&&row.id===2));
  const repair=rewards({api_no:catalog.B11.id},{},{code:'B11'});
  assert([...repair.fixed,...repair.choices.flat()].some(row=>row.equipmentMasterId===42));
});

test('fixed, selectable and limited equipment rewards match task identity; game choices take priority',()=>{
  const state={const:{$equips:{103:{api_name:'固定装备',api_type:[0,0,0,5]},165:{api_name:'选项甲'},178:{api_name:'选项乙'}}}};
  const list=tasks=>listOverviewQuests({state,questState:{known:true,tasks},now:Date.parse('2026-11-01T00:00:00Z')}).tasks;
  const fixed=list([live('B27')])[0].rewards;assert.equal(fixed.fixed[0].name,'固定装备');assert.equal(fixed.fixed[0].iconType,5);assert(fixed.reference);
  const choice=list([live('B88')])[0].rewards;assert.deepEqual(choice.choices[0].map(x=>x.name),['选项甲','选项乙']);assert.equal(choice.choicesFromGame,false);
  const actual=list([{...live('B88'),api_select_rewards:[[{api_kind:12,api_mst_id:103,api_count:2,api_slotitem_level:3}]]}])[0].rewards;
  assert.equal(actual.choicesFromGame,true);assert.deepEqual(actual.choices[0].map(x=>[x.name,x.count,x.level]),[['固定装备',2,3]]);
  const seasonal=list([live('2610B3'),live('2610B4'),live('2610B8')]);
  assert(seasonal.find(t=>t.code==='2610B3').rewards.choices[0].some(x=>x.name==='SKレーダー'&&x.count===4));
  assert(seasonal.find(t=>t.code==='2610B4').rewards.choices[1].some(x=>x.name==='Ro.44水上戦闘機'));
  assert(seasonal.find(t=>t.code==='2610B8').rewards.choices[0].some(x=>x.name==='試製 秋水'));
  const {rewards}=require('../../../src/domain/quests/quest_overview');
  assert.equal(rewards({api_no:999999},state,byCode('B27')).reference,false);
});

test('daily expedition Dd1 includes its verified development material',()=>{
  const {rewards}=require('../../../src/domain/quests/quest_overview');
  const row=rewards({api_no:402,api_get_material:[100,100,100,100]}, {}, {code:'Dd1'});
  assert.equal(row.reference,true);
  assert.deepEqual(row.fixed.map(x=>[x.kind,x.id,x.count]),[[13,3,1]]);
});

test('practice rewards use the community-number mapping while retaining internal task IDs',()=>{
  const rows=query([{...live('P302'),api_category:3},{...live('P345'),api_category:3}]).tasks;
  const weekly=rows.find(row=>row.code==='P302'),annual=rows.find(row=>row.code==='P345');
  assert.equal(weekly.rewards.reference,true);assert(weekly.rewards.fixed.some(item=>item.kind===13&&item.id===3&&item.count===2));
  assert.equal(annual.rewards.reference,true);assert.equal(annual.rewards.choices.length,2);
  assert(annual.rewards.choices[0].some(item=>item.kind===12&&item.id===242));
  assert.equal(annual.rewards.choicesFromGame,false);
});

test('new preparation practices and factory task retain requirements and verified rewards',()=>{
  const event=require('../../fixtures/quests/2026-saury-preparation.json');
  const factory=require('../../../data/quests/factory.json').quests[0];
  const seen=[...event.quests,factory].map(q=>({api_no:q.ids[0],api_title:q.title,api_category:q.category==='C'?3:6,api_state:2,api_get_material:[0,0,0,0]}));
  const result=listOverviewQuests({state:{},questState:{known:true,tasks:seen},now:Date.parse('2026-11-12T12:00:00+09:00')}).tasks;
  assert.deepEqual(result.map(t=>t.code).sort(),['2611C1','2611C2','F144']);
  for(const code of ['2611C1','2611C2']){const row=result.find(t=>t.code===code);assert.equal(row.rewards.choices.length,2);assert.equal(row.goals[0].count,3);}
  const f=result.find(t=>t.code==='F144');assert.equal(f.category,'F');assert.equal(f.rewards.fixed[0].level,10);assert.equal(f.rewards.fixed[0].count,2);
  assert.deepEqual(f.rewards.choices[0].map(item=>[item.name,item.count]),[['装备栏位',6],['61cm四連装(酸素)魚雷後期型',1],['高速建造材',28]]);
  assert.equal(f.rewards.choices[0][0].rewardType,'capacity');
  assert.deepEqual(f.goals.map(g=>g.kind),['factoryEquip','factoryEquip','factoryDiscard','factoryPrepare']);
  assert.deepEqual(f.goals.filter(g=>g.key).map(g=>[g.masterId,g.count,g.otherEvent]),[[14,10,'destory_item']]);
  assert(f.goals.every(g=>g.destinations.length===0));
  const unmatched=listOverviewQuests({state:{},questState:{known:true,tasks:[{...seen[2],api_title:'不同任务'}]}}).tasks[0];
  assert.equal(unmatched.code,null);assert.equal(unmatched.category,'F');assert.equal(unmatched.rewards.reference,false);
});

test('salt-grilled saury practice presents the four A-rank objective and both reward choices',()=>{
  const quest=require('../../fixtures/quests/2026-saury.json').quests.find(q=>q.code==='2611C3');
  const live={api_no:369,api_title:quest.title,api_category:3,api_state:2,api_get_material:[680,680,0,680]};
  const task=listOverviewQuests({state:{},questState:{known:true,tasks:[live]},now:Date.parse('2026-11-30T12:00:00+09:00')}).tasks[0];
  assert.equal(task.code,'2611C3');assert.equal(task.goals[0].count,4);assert.equal(task.goals[0].rankMin,'A');
  assert.equal(task.rewards.reference,true);assert.deepEqual(task.rewards.choices.map(row=>row.length),[3,3]);
  assert(task.rewards.choices[1].some(item=>item.name==='格納庫増設'));
});

test('saury collection rewards include both choices and prefer live game data',()=>{
  const quests=require('../../fixtures/quests/2026-saury.json').quests.filter(q=>/^2611B/.test(q.code));
  const live=quests.map(q=>({api_no:q.ids[0],api_title:q.title,api_category:2,api_state:2}));
  const read=tasks=>listOverviewQuests({state:{},questState:{known:true,tasks},now:Date.parse('2026-12-01T12:00:00+09:00')}).tasks;
  const tasks=read(live),get=code=>tasks.find(task=>task.code===code);
  assert.deepEqual(quests.map(q=>get(q.code).goals[0].quantity),[8,16,27]);
  assert.deepEqual(quests.map(q=>get(q.code).rewards.choices.map(group=>group.length)),[[3,3],[3,3],[3,2]]);
  assert.deepEqual(get('2611B1').rewards.resources,[{name:'燃料',amount:880},{name:'钢材',amount:880}]);
  const b1=get('2611B1').rewards.choices.flat(),b2=get('2611B2').rewards.choices.flat();
  for(const [name,kind,id] of [['补强增设',13,64],['工厂资源',13,104],['昭南',11,895],['明石',11,182]])
    assert(b1.some(item=>item.name===name&&item.kind===kind&&item.id===id),name);
  assert(b2.some(item=>item.name==='Vautour'&&item.kind===11&&item.id===1053));
  assert(get('2611B2').rewards.choices[1].some(item=>item.name==='熟練見張員'&&item.level===5&&item.count===2));
  assert.deepEqual(get('2611B3').rewards.choices[0][2],{name:'试制甲板弹射器',kind:13,id:65,count:1});
  assert(get('2611B3').rewards.choices[1].some(item=>item.name==='二六式大漁旗'));
  const actual=read([{...live[0],api_get_material:[1,2,3,4],api_select_rewards:[[{name:'游戏奖励',count:1}]]}])[0].rewards;
  assert.deepEqual(actual.resources.map(item=>item.amount),[1,2,3,4]);
  assert.equal(actual.choicesFromGame,true);assert.equal(actual.choices[0][0].name,'游戏奖励');
});

test('saury factory tasks identify their titles, consumptions and rewards without inventing progress',()=>{
  const quests=require('../../fixtures/quests/2026-saury.json').quests.filter(q=>q.category==='F');
  const live=quests.map(q=>({api_no:q.ids[0],api_title:q.title,api_category:6,api_state:2}));
  const read=(tasks,now='2026-12-01T12:00:00+09:00')=>listOverviewQuests({state:{},questState:{known:true,tasks},now:Date.parse(now)}).tasks;
  const tasks=read(live),first=tasks.find(t=>t.code==='2611F1'),second=tasks.find(t=>t.code==='2611F2');
  assert(first);assert(second);assert.deepEqual(first.rewards.choices.map(group=>group.length),[2,3]);
  assert(first.goals.some(goal=>goal.label.includes('★4以上')&&goal.label.includes('消耗')));
  assert(first.goals.some(goal=>goal.label.includes('秋刀鱼 ×8')&&goal.label.includes('开发资材 ×32')));
  assert(second.goals.some(goal=>goal.label.includes('★8以上')&&goal.label.includes('秋刀鱼 ×20')));
  assert.equal(second.rewards.fixed[0].name,'震電改二(艦戦型改二)');
  assert(second.rewards.choices[0].some(item=>item.name==='铝土'&&item.count===8800));
  assert(tasks.every(task=>task.goals.every(goal=>goal.known&&!!goal.key===(goal.kind==='factoryDiscard')&&goal.destinations.length===0)));
  assert.deepEqual(tasks.flatMap(task=>task.goals.filter(g=>g.key).map(g=>[g.masterId,g.count])),[[129,4],[21,4]]);
  assert.equal(read([{...live[0],api_title:'其他任务'}])[0].code,null);
  assert(read(live,'2026-11-23T12:00:00+09:00').every(task=>task.code===null));
  const seasonal=read(live.map(row=>({...row,api_category:11})));
  assert.deepEqual(seasonal.map(task=>[task.category,task.code]),[['F','2611F1'],['F','2611F2']]);
  const i18n=require('../../../src/shared/i18n'),display=require('../../../src/ui/i18n/quest_display');
  const previous=i18n.getLocale();
  try{
    for(const locale of ['ja','zh-TW']){
      i18n.setLocale(locale);
      assert.match(display.structuredGoal(first.goals[0]),/★4以上/);
      assert.match(display.structuredGoal(second.goals[1]),/★8以上/);
      assert.match(display.structuredGoal(second.goals[1]),/秋刀魚 ×20/);
    }
  }finally{i18n.setLocale(previous);}
});

test('saury factory flagship alternatives enforce marriage and the first fleet',()=>{
  const {createFleetRequirementEvaluator}=require('../../../src/domain/quests/fleet_requirements');
  const quests=require('../../fixtures/quests/2026-saury.json').quests;
  const first=quests.find(q=>q.code==='2611F1'),second=quests.find(q=>q.code==='2611F2');
  const state={const:{$ships:{1:{api_id:1,api_name:'長波改二'},2:{api_id:2,api_name:'南海改'},3:{api_id:3,api_name:'飛龍改三'}}},
    info:{ships:{1:{api_id:1,api_ship_id:1,api_lv:99},2:{api_id:2,api_ship_id:2,api_lv:1},3:{api_id:3,api_ship_id:3,api_lv:1}}}};
  const check=createFleetRequirementEvaluator(state);
  assert.equal(check(first.fleet,[{id:1}],1).status,'unmet');
  state.info.ships[1].api_lv=100;assert.equal(check(first.fleet,[{id:1}],1).status,'met');
  assert.equal(check(first.fleet,[{id:2}],1).status,'met');
  assert.equal(check(first.fleet,[{id:2}],2).status,'unmet');
  assert.equal(check(second.fleet,[{id:3}],1).status,'met');
});

test('reviewed rewards cover recent sorties, recurring exercises and the live seaplane quest',()=>{
  const rows=query(['B205','B216','B218','By16','P313','P314','P315','P326'].map(code=>live(code))
    .concat({api_no:915,api_title:'【期間限定任務】飛べ！世界の下駄履き機！',api_category:2,api_state:2})).tasks;
  const reward=code=>rows.find(row=>row.code===code).rewards;
  assert(rows.every(row=>row.rewards.reference));
  assert.deepEqual(reward('2212B1').choices.map(group=>group.map(item=>item.id)),[[414,163,194],[304,367,57]]);
  assert.deepEqual(reward('B205').choices.map(group=>group.length),[2,3]);
  assert.equal(reward('B218').choices[1][1].level,10);assert.equal(reward('By16').choices[1][0].level,6);
  assert.deepEqual(reward('P313').fixed.map(item=>item.id),[54,104]);
  assert.deepEqual(reward('P314').fixed.map(item=>item.count),[3,1]);
  assert.deepEqual(reward('P315').fixed.map(item=>item.id),[54,60]);
  assert.deepEqual(reward('P326').choices.map(group=>group.length),[2,3]);
});

test('reference rewards are tied to known quest IDs and retain complete choices',()=>{
  const entries=require('../../../data/quests/rewards.json').quests;
  assert(Object.keys(entries).length>300);
  for(const [code,row] of Object.entries(entries)){
    assert(byCode(code)?.ids.includes(row.id),code);
    for(const group of [row.fixed,...row.choices])for(const item of group){
      assert([11,12,13,14,18].includes(item.kind),code);
      assert(Number.isSafeInteger(item.count)&&item.count>0,code);
      assert(item.kind===18||Number.isSafeInteger(item.id)&&item.id>0,code);
      if(item.level!==undefined)assert(item.level>=1&&item.level<=10,code);
    }
    assert(row.choices.every(group=>group.length),code);
  }
});

test('named equipment rewards scan master data at most once per overview and see in-place updates',()=>{
  let scans=0;const masters=new Proxy({1:{api_name:'SKレーダー',api_type:[0,0,0,5]}},{ownKeys(target){scans++;return Reflect.ownKeys(target);}});
  const state={const:{$equips:masters},questState:{known:true,tasks:[live('2610B3'),live('2610B4'),live('2610B8')]}};
  const read=()=>listOverviewQuests({state,now:Date.parse('2026-11-01T00:00:00Z')}).tasks.find(t=>t.code==='2610B3').rewards.choices[0].find(x=>x.name==='SKレーダー');
  assert.equal(read().iconType,5);assert.equal(scans,1);
  masters[1].api_type[3]=6;assert.equal(read().iconType,6);assert.equal(scans,2);
});

test('combined, generic and unknown objectives retain correct navigation boundaries',()=>{
  const result=query([live('Bd7'),live('B10'),live('B1'),live('D1'),live('B175'),
    {api_no:999999,api_category:2,api_title:'尚未收录',api_detail:'出击<br>目标未知',api_state:2},
    {api_no:999998,api_category:3,api_title:'演习',api_state:2}]);
  const task=code=>result.tasks.find(row=>row.code===code);
  assert.deepEqual(task('Bd7').goals[0].destinations.map(item=>item.area),['2-1','2-2','2-3','2-4','2-5']);
  assert(task('B10').goals[0].destinations[0].area,'enemy-kill objective chooses a documented eligible map');
  assert.equal(task('B1').goals[0].destinations[0].area,null,'any map preserves the workbench destination');
  assert.equal(task('D1').goals[0].destinations[0].missionId,null,'any mission preserves the workbench destination');
  assert.deepEqual(task('B175').goals.find(goal=>goal.label.includes('7-4')).destinations[0],
    {kind:'normal',area:'7-4',target:'O',label:'7-4'});
  const unknown=result.tasks.find(row=>row.id===999999);assert.equal(unknown.code,null);
  assert.equal(unknown.goals[0].label,'目标条件待确认');assert.deepEqual(unknown.goals[0].destinations,[]);
  const unknownPractice=result.tasks.find(row=>row.id===999998);
  assert.equal(unknownPractice.category,'C');assert.equal(unknownPractice.code,null);
  assert.deepEqual(unknownPractice.goals[0].destinations,[]);
  assert.equal(listOverviewQuests({state:{}}).status,'unknown');
});

test('overview describes known fleet conditions without evaluating the current fleet',()=>{
  const result=query([live('B136'),live('Dd1'),{api_no:999999,api_category:2,api_title:'未知',api_state:2}]);
  const constrained=result.tasks.find(row=>row.code==='B136');
  assert(constrained.fleetRequirements.some(rule=>rule.kind==='count'&&rule.positions?.[0]===1&&rule.selector?.name==='海風改二'));
  assert(constrained.fleetRequirements.some(rule=>rule.kind==='count'&&rule.min===2&&rule.selector?.anyOf?.some(ship=>ship.name==='山風')));
  assert.deepEqual(result.tasks.find(row=>row.code==='Dd1').fleetRequirements,[]);
  assert.equal(result.tasks.find(row=>row.id===999999).fleetRequirements,null);
});

test('active practice tasks appear with a safe practice destination and preserve unknown tasks',()=>{
  const result=query([{api_no:371,api_category:3,api_state:2,api_title:'春です！「春雨」、演習しますっ！'},
    {api_no:303,api_category:3,api_state:1,api_title:'未接取'},
    {api_no:999999,api_category:3,api_state:2,api_title:'未知',api_detail:'演習で勝利'}]);
  const task=result.tasks.find(row=>row.id===371);
  assert.equal(task.category,'C');assert.equal(task.code,'P371');assert.equal(task.period,'yearly');
  assert.match(task.goals[0].label,/A胜以上 4次/);
  assert.deepEqual(task.goals[0].destinations,[{kind:'practice',label:'演习'}]);
  assert.match(task.goals[0].key,/^[a-f0-9]{64}$/,'observed practice results use a stable goal identity');
  assert(!result.tasks.some(row=>row.id===303));
  assert.equal(result.tasks.find(row=>row.id===999999).code,null);
});
test('practice multi-stage goals do not misdirect sortie or consumable steps to practice',()=>{
 const result=query([{api_no:317,api_category:3,api_state:2,api_title:'甲型駆逐艦の戦力整備計画'},
   {api_no:318,api_category:3,api_state:2,api_title:'給糧艦「伊良湖」の支援'}]);
 const sortie=result.tasks.find(row=>row.id===317),ration=result.tasks.find(row=>row.id===318);
 assert.equal(sortie.goals[0].destinations[0].kind,'practice');
 assert(sortie.goals.slice(1).every(goal=>goal.known&&goal.destinations.every(destination=>destination.kind==='normal')));
 assert.match(ration.goals[1].label,/战斗粮食/);assert.equal(ration.goals[1].destinations.length,0);
});

test('every structured target maps to a related mission or an actual map path',()=>{
  const {relation}=require('../../../src/domain/quests/quest_requirements');
  const {previewForMap}=require('../../../src/domain/routes/sortie_profile');
  let checked=0;
  for(const quest of [...catalog,...event.quests].filter(row=>['B','D'].includes(row.category)))for(const goal of quest.goals||[]){
    const rows=destinations(goal,quest.category);assert(rows.length,quest.code);
    for(const row of rows){
      checked++;
      if(row.kind==='normal'&&row.area){
        assert.equal(relation(goal,{mapId:row.area}),true,quest.code);
        assert(previewForMap(row.area,{target:row.target,phase:row.phase}).routePaths.length,quest.code);
      }else if(row.kind==='expedition'&&row.missionId!==null)
        assert.equal(relation(goal,{missionId:row.missionId}),true,quest.code);
    }
  }
  assert(checked>=800);
});

test('enemy-kill recommendations target a documented encounter on a real route',()=>{
  const {normalizeName}=require('../../../src/shared/name_matching');
  const targets=require('../../../data/quests/requirements.json').enemyTargets;
  const {previewForMap}=require('../../../src/domain/routes/sortie_profile');
  for(const quest of [...catalog,...event.quests])for(const goal of quest.goals||[]){
    if(goal.kind!=='sinkEnemy')continue;
    const [row]=destinations(goal,quest.category);assert(row,quest.code);
    const map=require(`../../../data/normal_routes/${row.area}.json`);
    const node=row.target==='boss'?map.bossNodes[0]:row.target;
    assert(previewForMap(row.area,{target:row.target}).routePaths.some(path=>path.nodes.includes(node)),quest.code);
    const valid=new Set(targets[row.area][goal.enemyGroup]
      .filter(name=>!(goal.excludedNames||[]).some(excluded=>normalizeName(name).startsWith(normalizeName(excluded))))
      .map(normalizeName));
    const encounter=require(`../../../data/sortie/encounters/${row.area}.json`).nodes[node];
    const patterns=Object.values(encounter.phases).flatMap(phase=>phase.patterns||[]);
    assert(patterns.length,quest.code);
    assert(patterns.every(pattern=>(pattern.enemyShips||[]).some(ship=>valid.has(normalizeName(ship.name)))),quest.code);
  }
  assert.deepEqual(destinations(byCode('Bd5').goals[0],'B')[0],
    {kind:'normal',area:'2-2',target:'B',node:'B',label:'2-2 B点',suggested:true});
  assert.equal(destinations(byCode('Bd4').goals[0],'B')[0].area,'1-4');
  assert.equal(destinations(byCode('Bd8').goals[0],'B')[0].area,'1-5');
});

test('enemy-kill recommendations use an unlocked alternate encounter when the preferred map is locked',()=>{
  const goal=byCode('Bd5').goals[0],state={info:{maps:{11:{api_id:11},21:{api_id:21}}},
    const:{$maps:{21:{api_id:21},22:{api_id:22},42:{api_id:42}}}};
  assert.deepEqual(destinations(goal,'B',state),[
    {kind:'normal',area:'2-1',target:'A',node:'A',label:'2-1 A点',suggested:true}]);
  const task=listOverviewQuests({state,questState:{known:true,tasks:[live('Bd5')]}}).tasks[0];
  assert.deepEqual(task.goals[0].destinations,destinations(goal,'B',state));
  delete state.info.maps[21];
  assert.deepEqual(destinations(goal,'B',state),[],'do not recommend a map known to be locked');
  assert.deepEqual(destinations({...goal,excludedNames:['輸送ワ級']},'B'),[],
    'do not recommend encounters containing only excluded targets');
});

test('active carrier and transport objectives both suggest the shared 2-1 A encounter',()=>{
  const active=query([live('Bd4'),live('Bd5'),live('Bd8')]);
  const row=code=>active.tasks.find(task=>task.code===code).goals[0].destinations[0];
  for(const code of ['Bd4','Bd5'])assert.deepEqual(row(code),
    {kind:'normal',area:'2-1',target:'A',node:'A',label:'2-1 A点',suggested:true});
  assert.equal(row('Bd8').area,'1-5');
  const completed=query([live('Bd4',3),live('Bd5')]);
  assert.equal(completed.tasks.find(task=>task.code==='Bd5').goals[0].destinations[0].area,'2-2',
    'already completed objectives cannot motivate a combined recommendation');
  const locked={info:{maps:{11:{api_id:11},14:{api_id:14},22:{api_id:22}}},
    const:{$maps:{14:{api_id:14},21:{api_id:21},22:{api_id:22}}}};
  const fallback=listOverviewQuests({state:locked,questState:{known:true,tasks:[live('Bd4'),live('Bd5')]}});
  assert.equal(fallback.tasks.find(task=>task.code==='Bd4').goals[0].destinations[0].area,'1-4');
  assert.equal(fallback.tasks.find(task=>task.code==='Bd5').goals[0].destinations[0].area,'2-2');
  assert.equal(destinations(byCode('Bd5').goals[0],'B',{},[{kind:'sinkEnemy',enemyGroup:'carrier',excludedNames:['軽母ヌ級']}])[0].area,'2-2',
    'the combined encounter must satisfy the other objective too');
});

test('factory task splits discard targets without repeating the entire instruction as another goal',()=>{
  const q=require('../../../data/quests/other.json').entries.find(row=>row.id===678);
  const state={questState:{known:true,tasks:[{api_no:q.id,api_title:q.title,api_category:q.category,api_state:2}]}};
  const task=require('../../../src/domain/quests/quest_overview').listOverviewQuests({state}).tasks[0];
  assert.deepEqual(task.goals.map(goal=>[goal.otherEvent,goal.count]),[['destory_item',3],['destory_item',5]]);
});
