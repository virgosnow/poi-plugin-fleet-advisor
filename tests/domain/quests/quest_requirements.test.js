'use strict';

const test=require('node:test');
const assert=require('node:assert/strict');
const DATA=require('../../../data/quests/requirements.json');
const {listRelatedQuests,countRelatedQuests,evaluateFleetRequirements}=require('../../../src/domain/quests/quest_requirements');
const byCode=new Map(DATA.quests.map(q=>[q.code,q]));
function task(code,state=2,overrides={}){
  const quest=byCode.get(code);return {api_no:quest.ids[0],api_state:state,api_title:quest.title,...overrides};
}
function fixture(){
  const state={info:{ships:{},equips:{},resources:[1000,1000,6000,2000]},const:{$ships:{},$equips:{}}};
  const add=(id,masterId,name,type,extra={})=>{
    state.const.$ships[masterId]={api_id:masterId,api_name:name,api_stype:type,api_ctype:1,api_soku:10,...extra};
    state.info.ships[id]={api_id:id,api_ship_id:masterId,api_lv:80,api_soku:10,api_slot:[],api_slot_ex:0};
    return {id,slots:[],ex:-1};
  };
  return {state,add};
}
const query=(state,slots,codes,options={})=>listRelatedQuests({state,slots,mapId:'1-5',deckId:1,questState:{known:true,tasks:codes.map(code=>task(code))},...options});

test('related quest count matches full results without reading fleet or equipment',()=>{
  const {state}=fixture(),questState={known:true,tasks:[task('B48',1),task('Bd8',2),task('Bw1',2),task('B5',3),task('Bd8',2)]};
  for(const mapId of ['1-1','1-5','2-3','99-9']){
    const expected=listRelatedQuests({state,mapId,questState}).tasks.length;
    const noFleet={questState};Object.defineProperty(noFleet,'const',{get(){throw Error('must not inspect fleet masters');}});
    Object.defineProperty(noFleet,'info',{get(){throw Error('must not inspect fleet state');}});
    assert.deepEqual(countRelatedQuests({state:noFleet,mapId,questState}),{status:'ready',count:expected});
  }
  assert.deepEqual(countRelatedQuests({questState:{known:false,tasks:[]},mapId:'1-5'}),{status:'unknown',count:null});
});
const codeList=answer=>answer.tasks.map(task=>task.code);

test('B212 related quest shows the second 7-2 Boss while retaining its progress identity',()=>{
  const {state}=fixture(),original=byCode.get('B212').goals.find(goal=>goal.map==='7-2');
  const goal=query(state,[],['B212'],{mapId:'7-2'}).tasks[0].goals.find(row=>row.map==='7-2');
  assert.equal(goal.label,'7-2 M点 Boss S胜 1次');
  assert.equal(goal.key,require('node:crypto').createHash('sha256').update(JSON.stringify(original)).digest('hex'));
  assert.equal(original.node,undefined);
});

test('2212B1 is offered only for a live matching task and checks the seaplane tender and two escorts',()=>{
  const {state,add}=fixture(),q=require('../../../data/quests/limited/2022-seaplanes.json').quests[0];
  const av=add(1,1,'水母',16),dd=add(2,2,'駆逐',2),de=add(3,3,'海防',1);
  const task={api_no:915,api_category:2,api_title:q.title,api_state:2};
  const read=(slots,mapId='2-3',live=task)=>query(state,slots,[],{mapId,questState:{known:true,tasks:[live]}}).tasks;
  for(const area of ['1-4','2-3','2-4'])assert.equal(read([av,dd,de],area)[0].status,'met');
  assert.equal(read([dd,av,de])[0].status,'unmet');assert.equal(read([av,dd])[0].status,'unmet');
  assert.deepEqual(read([av,dd,de],'2-5'),[]);assert.deepEqual(read([],undefined,{...task,api_title:'別任務'}),[]);
});

test('By17 accepts either specified flagship, requires both ships and two destroyers',()=>{
  const {state,add}=fixture(),q=byCode.get('By17');
  const kita2=add(1,119,'北上改二',3),kita3=add(2,1071,'北上改三',3),oi=add(3,118,'大井改二',3);
  const dd1=add(4,401,'驱逐一',2),dd2=add(5,402,'驱逐二',2),other=add(6,403,'其他舰',3);
  const evaluate=ships=>evaluateFleetRequirements(q.fleet,state,ships,1).status;
  for(const ships of [[kita2,oi,dd1,dd2],[kita3,oi,dd1,dd2],[oi,kita2,dd1,dd2],[oi,kita3,dd1,dd2]])assert.equal(evaluate(ships),'met');
  for(const ships of [[other,kita2,oi,dd1,dd2],[kita2,dd1,dd2],[oi,dd1,dd2],[kita2,oi,dd1]])assert.equal(evaluate(ships),'unmet');
  assert.deepEqual(q.goals.map(g=>[g.map,g.rankMin,g.count]),[['1-4','S',1],['2-1','S',1],['2-2','S',1],['2-3','S',1]]);
});

test('By18 needs 山城改二補, one and two escorts from separate groups, and arrival rather than a battle on 1-6',()=>{
  const {state,add}=fixture(),q=byCode.get('By18');
  const flagship=add(1,749,'山城改二補',10),earlier=add(2,412,'山城改二',10,{api_aftershipid:749});
  const fuso=add(3,26,'扶桑',9),shigure=add(4,43,'時雨',2),mogami=add(5,70,'最上',5),michishio=add(6,97,'満潮',2);
  const asagumo=add(7,413,'朝雲',2),yamagumo=add(8,414,'山雲',2);
  const evaluate=slots=>evaluateFleetRequirements(q.fleet,state,slots,1).status;
  for(const slots of [[flagship,fuso,mogami,michishio],[flagship,asagumo,yamagumo,shigure]])assert.equal(evaluate(slots),'met');
  for(const slots of [[earlier,fuso,mogami,michishio],[fuso,flagship,mogami,michishio],[flagship,mogami,michishio,asagumo],
    [flagship,fuso,shigure,mogami]])assert.equal(evaluate(slots),'unmet');
  assert.deepEqual(q.goals.filter(g=>g.map!=='1-6'),['1-5','2-3','2-5','4-3'].map(map=>({kind:'bossWin',map,count:1,rankMin:'A'})));
  assert.deepEqual(q.goals.find(g=>g.map==='1-6'),{kind:'reachGoal',map:'1-6',count:1});
});

test('B217 requires 北上改三 as flagship and two specified escorts for two S wins per map',()=>{
  const {state,add}=fixture(),q=byCode.get('B217');
  const flagship=add(1,1071,'北上改三',3),earlier=add(2,119,'北上改二',4,{api_aftershipid:1071});
  const ushio=add(3,16,'潮',2),kashi=add(4,993,'樫',2),other=add(5,43,'時雨',2);
  const evaluate=slots=>evaluateFleetRequirements(q.fleet,state,slots,1).status;
  assert.equal(evaluate([flagship,ushio,kashi]),'met');
  for(const slots of [[earlier,ushio,kashi],[ushio,flagship,kashi],[flagship,ushio,other]])assert.equal(evaluate(slots),'unmet');
  assert.deepEqual(q.goals,['1-3','2-4','4-5'].map(map=>({kind:'bossWin',map,count:2,rankMin:'S'})));
});

test('B106 requires the exact Saratoga Mk.II flagship and one 6-5 boss S win',()=>{
  const {state,add}=fixture(),quest=byCode.get('B106');
  const mk2=add(1,545,'Saratoga Mk.II',11,{api_aftershipid:550});
  const mod2=add(2,550,'Saratoga Mk.II Mod.2',18);
  const escort=add(3,600,'其他舰',2);
  const evaluate=(slots,deck=1)=>evaluateFleetRequirements(quest.fleet,state,slots,deck);
  assert.deepEqual(quest.goals,[{kind:'bossWin',map:'6-5',count:1,rankMin:'S'}]);
  assert.equal(evaluate([mk2,escort]).status,'met');
  assert.equal(evaluate([mod2,escort]).status,'unmet');
  assert.equal(evaluate([escort,mk2]).status,'unmet');
  assert.equal(evaluate([mk2,escort],2).status,'unmet');
  assert.equal(evaluate([mk2]).checks.some(check=>check.label.includes('不得编入')),false);
  delete state.const.$ships[545];
  assert.equal(evaluate([mk2]).status,'unknown');
});

test('specific remodels distinguish Fletcher, Taigei and Tanyang from their other forms',()=>{
  const {state,add}=fixture();
  const mod2=add(1,628,'Fletcher改 Mod.2',2,{api_aftershipid:629});
  const mk2=add(2,629,'Fletcher Mk.II',2);
  const foreign=[396,397,433].map((id,i)=>add(10+i,id,`foreign${i}`,2));
  const status=(code,slots)=>evaluateFleetRequirements(byCode.get(code).fleet,state,slots,1).status;
  assert.equal(status('B148',[mod2,...foreign.slice(0,2)]),'met');
  assert.equal(status('B148',[mk2,...foreign.slice(0,2)]),'unmet');
  assert.equal(status('B149',[mk2,...foreign.slice(0,2)]),'met');
  assert.equal(status('B149',[mod2,...foreign.slice(0,2)]),'unmet');
  assert.equal(status('B150',[...foreign,mk2]),'met');
  assert.equal(status('B150',[...foreign,mod2]),'unmet');
  const taigei=add(20,184,'大鯨',20,{api_aftershipid:185}),ryuho=add(21,185,'龍鳳',7);
  const subs=[add(22,400,'潜水舰一',13),add(23,401,'潜水舰二',13)];
  assert.equal(status('B156',[taigei,...subs]),'met');
  assert.equal(status('B156',[ryuho,...subs]),'unmet');
  const tanyang=add(30,651,'丹陽',2,{api_aftershipid:656}),yukikaze=add(31,656,'雪風改二',2);
  const escorts=[add(32,410,'驱逐一',2),add(33,411,'驱逐二',2),add(34,412,'驱逐三',2)];
  const oyodo=add(35,183,'大淀',3,{api_ctype:52});
  assert.equal(status('B159',[tanyang,...escorts]),'met');
  assert.equal(status('B159',[yukikaze,...escorts]),'unmet');
  assert.equal(status('B159',[oyodo,yukikaze,...escorts]),'met','reported successful Yukikaze Kai Ni escort must not be prohibited');
  const snow=add(36,228,'雪風改',2,{api_aftershipid:651});
  assert.equal(status('B159',[oyodo,snow,...escorts]),'unknown','unconfirmed escort reports are not certain failures');
  assert.equal(status('B159',[tanyang,oyodo,...escorts]),'unknown');
  const labels=evaluateFleetRequirements(byCode.get('B159').fleet,state,[oyodo,snow,...escorts],1).checks.map(check=>check.label).join(' ');
  assert.match(labels,/限制待确认/);
  assert.doesNotMatch(labels,/不得编入/);
});

test('reviewed fleet rules retain alternate compositions and unrestricted positions',()=>{
  const {state,add}=fixture();
  const ships=Array.from({length:6},(_,i)=>add(i+1,100+i,`海防${i}`,1));
  const destroyers=Array.from({length:4},(_,i)=>add(i+11,200+i,`驱逐${i}`,2));
  const tenders=Array.from({length:2},(_,i)=>add(i+21,300+i,`水母${i}`,16));
  const status=(code,fleet)=>evaluateFleetRequirements(byCode.get(code).fleet,state,fleet,1).status;
  assert.equal(status('B191',ships.slice(0,3)),'met');
  assert.equal(status('B191',destroyers),'met');
  assert.equal(status('B191',tenders),'met');
  assert.equal(status('B191',[...ships.slice(0,2),...destroyers.slice(0,3),tenders[0]]),'unmet');
  const battleship=add(31,401,'战舰',9),aviationBattleship=add(32,402,'航战',10);
  const cruiser=add(33,403,'轻巡',3),cav=add(34,404,'航巡',6);
  const heavy=Array.from({length:3},(_,i)=>add(40+i,410+i,`重巡${i}`,5));
  assert.equal(status('B8',[battleship,aviationBattleship]),'met');
  assert.equal(status('B97',[cruiser,...destroyers.slice(0,2),battleship]),'met');
  assert.equal(status('By4',[...heavy,destroyers[0],cav]),'met');
  const cvl=add(50,450,'轻母',7),cv=add(51,451,'正规空母',11),bb2=add(52,452,'战舰二',9);
  assert.equal(status('B32',[battleship,bb2,cvl]),'met');
  assert.equal(status('B32',[battleship,bb2,cvl,cv]),'unmet');
});

test('reviewed quest counts, fleet sizes and positions match their descriptions',()=>{
  const {state,add}=fixture();
  const sixth=['暁','響','雷','電'].map((name,i)=>add(i+1,500+i,name,2));
  const extra=add(10,600,'其他驱逐',2);
  const status=(code,fleet)=>evaluateFleetRequirements(byCode.get(code).fleet,state,fleet,1).status;
  assert.equal(byCode.get('B10').goals[0].count,1);
  assert.deepEqual(byCode.get('B139').goals.map(g=>[g.map,g.rankMin,g.count]),[['4-5','A',2],['6-4','A',2]]);
  assert.equal(status('B12',sixth),'met');
  assert.equal(status('B12',[...sixth,extra]),'unmet');
  const flagship=add(20,566,'陽炎改二',2,{api_ctype:30});
  const escorts=[add(21,610,'阳炎一',2,{api_ctype:30}),add(22,611,'夕云一',2,{api_ctype:38})];
  const others=[add(23,612,'其他一',3),add(24,613,'其他二',3),add(25,614,'其他三',3)];
  assert.equal(status('B117',[flagship,...escorts,...others]),'met');
  assert.equal(status('B117',[flagship,...escorts,...others.slice(0,2)]),'unmet');
  const {ruleLabel}=require('../../../src/domain/quests/fleet_requirements');
  assert.match(ruleLabel(byCode.get('B102').fleet.allOf.find(r=>r.positions?.length===2)),/^第1、2舰：/);
  assert.equal((ruleLabel(byCode.get('B117').fleet.allOf[1]).match(/等级≥75/g)||[]).length,1);
});

test('observed completed, active and available quests are listed; never infer unlocks',()=>{
  const {state,add}=fixture(),slots=[add(1,100,'舰娘',2)];
  const answer=query(state,slots,[],{questState:{known:true,tasks:[task('B48',1),task('Bd1',2),task('Bd2',3),task('B50',0),{api_no:999999,api_state:2,api_title:'未知任务'}]}});
  assert.deepEqual(codeList(answer),['Bd2','Bd1','B48']);
  assert.deepEqual(answer.tasks.map(q=>q.state),[3,2,1]);
});

test('unknown and empty observed quest snapshots have distinct meanings',()=>{
  assert.deepEqual(listRelatedQuests({state:{},mapId:'1-5'}),{status:'unknown',tasks:[]});
  assert.deepEqual(listRelatedQuests({questState:{known:true,tasks:[]},mapId:'1-5'}),{status:'ready',tasks:[]});
  assert.deepEqual(listRelatedQuests({state:{info:{quests:{activeQuests:{},records:{}}}},mapId:'1-5'}),{status:'unknown',tasks:[]});
});

test('quest snapshot precedence does not resurrect stale state',()=>{
  const {state}=fixture();state.info.quests=[task('B48')];state.questState={known:true,tasks:[task('Bd1')]};
  assert.deepEqual(codeList(listRelatedQuests({state,mapId:'1-5'})),['Bd1']);
  assert.deepEqual(listRelatedQuests({state,mapId:'1-5',questState:{known:false,tasks:[]}}),{status:'unknown',tasks:[]});
});

test('1-5 links several related quests and excludes targets on other maps',()=>{
  const {state,add}=fixture(),slots=[add(1,100,'舰娘',2)];
  const answer=query(state,slots,['B48','Bd8','Bw1','B5']);
  assert.deepEqual(new Set(codeList(answer)),new Set(['B48','Bd8','Bw1']));
  assert.equal(answer.tasks.find(q=>q.code==='B48').goals[0].label,'1-5 Boss A胜以上 4次');
  assert.equal(answer.tasks.find(q=>q.code==='B48').status,'met');
});

test('empty draft cannot report unrestricted fleet requirements as met',()=>{
  const {state}=fixture();const answer=query(state,[],['B48','Bw1']);
  assert.ok(answer.tasks.every(q=>q.status==='unknown'));
  assert.ok(answer.tasks.every(q=>q.checks.some(c=>c.label==='请先选择舰娘')));
});

test('generic sink tasks only appear where matching enemy types exist',()=>{
  const {state,add}=fixture(),slots=[add(1,100,'舰娘',2)];
  assert.deepEqual(codeList(query(state,slots,['Bd4','Bd5','Bd8'],{mapId:'1-1'})),[]);
  // 1-5 has carrier fleets on off-course nodes as well as the ASW route.
  assert.deepEqual(codeList(query(state,slots,['Bd4','Bd5','Bd8'])),['Bd4','Bd8']);
  assert.ok(codeList(query(state,slots,['Bd4','Bd5','Bd8'],{mapId:'2-3'})).includes('Bd5'));
  const missing=query(state,slots,['Bd8'],{mapId:'99-9'}).tasks[0];
  assert.equal(missing.status,'unknown');
});

test('map-group cumulative goals associate each allowed map, without claiming remaining counts',()=>{
  const {state,add}=fixture(),slots=[add(1,100,'舰娘',2)];
  assert.equal(query(state,slots,['Bd7'],{mapId:'2-5'}).tasks.length,1);
  assert.equal(query(state,slots,['Bd7'],{mapId:'1-5'}).tasks.length,0);
  assert.match(query(state,slots,['Bd7'],{mapId:'2-5'}).tasks[0].goals[0].label,/合计B胜以上 5次/);
});

test('multi-map quest keeps every goal and marks the selected map',()=>{
  const {state,add}=fixture(),slots=[add(1,100,'舰娘',2)];
  const quest=query(state,slots,['B209'],{mapId:'2-3'}).tasks[0];
  assert.equal(quest.goals.length,4);
  assert.deepEqual(quest.goals.map(goal=>[goal.map,goal.relatedToCurrent]),[['1-6',false],['2-2',false],['2-3',true],['2-4',false]]);
  assert.match(quest.goals.find(goal=>goal.relatedToCurrent).label,/2-3/);
});

test('B119 requires Ise Kai Ni once as flagship and at least two escort destroyers',()=>{
  const {state,add}=fixture();
  const ise=add(1,553,'伊勢改二',10),dd1=add(2,201,'驱逐一',2),dd2=add(3,202,'驱逐二',2);
  const dd3=add(4,203,'驱逐三',2),cruiser=add(5,204,'轻巡',3);
  const evaluate=ships=>query(state,ships,['B119'],{mapId:'6-5'}).tasks[0];
  const valid=evaluate([ise,dd1,dd2]);
  assert.equal(valid.status,'met');
  assert.deepEqual(valid.checks.map(c=>[c.label,c.actual]),[['旗舰：伊勢改二 ≥1艘',1],['随伴：驱逐 ≥2艘',2]]);
  assert.deepEqual(valid.fleetRequirements,valid.checks.map(c=>c.rule));
  assert.equal(evaluate([ise,cruiser,dd1,dd2,dd3]).status,'met');
  assert.equal(evaluate([cruiser,ise,dd1,dd2]).status,'unmet');
  assert.equal(evaluate([ise,dd1]).status,'unmet');
  assert.equal(evaluate([dd1,ise,dd2]).checks[1].actual,1);
});

test('B195 accepts Salmon or Scamp only as flagship',()=>{
  const {state,add}=fixture();
  const salmon=add(1,891,'Salmon',13),scamp=add(2,299,'Scamp',13),other=add(3,101,'驱逐',2);
  const evaluate=ships=>query(state,ships,['B195'],{mapId:'1-2'}).tasks[0].status;
  assert.equal(evaluate([salmon,other]),'met');
  assert.equal(evaluate([scamp,other]),'met');
  assert.equal(evaluate([other,salmon]),'unmet');
  assert.equal(evaluate([other,scamp]),'unmet');
});

test('B6 and B9 do not duplicate logically implied fleet requirements',()=>{
  const {describeFleetRequirements}=require('../../../src/domain/quests/fleet_requirements');
  for(const code of ['B6','B9']){
    const counts=describeFleetRequirements(byCode.get(code).fleet).filter(r=>r.kind==='count');
    const selected=counts.filter(r=>r.selector.kind==='shipType'&&
      (code==='B6'?r.selector.stypeIds.includes(3):r.selector.stypeIds.includes(11)));
    assert.equal(selected.length,1,code);
  }
});

test('B58 and B204 display escort counts without including their flagship',()=>{
  const {state,add}=fixture();
  const kasumi=add(1,464,'霞改二',2),dd=add(2,201,'驱逐',2);
  const hayashimo=add(3,409,'早霜',2),akishimo=add(4,625,'秋霜',2);
  for(const [code,ships] of [['B58',[kasumi,dd]],['B204',[hayashimo,akishimo]]]){
    const result=evaluateFleetRequirements(byCode.get(code).fleet,state,ships,1);
    const escort=result.checks.find(c=>c.rule?.positions?.length===5);
    assert.equal(escort.actual,1,code);
    assert.equal(escort.status,'unmet',code);
    assert.equal(result.status,'unmet',code);
  }
});

test('escort counts exclude the flagship for battleship and mixed escort requirements',()=>{
  const {state,add}=fixture();
  const battleship1=add(1,101,'战舰一',9),battleship2=add(2,102,'战舰二',9);
  const dd1=add(3,103,'驱逐一',2),dd2=add(4,104,'驱逐二',2),dd3=add(5,105,'驱逐三',2);
  const battleship=ships=>evaluateFleetRequirements(byCode.get('B88').fleet,state,ships,1);
  const missing=battleship([battleship1]);
  assert.equal(missing.status,'unmet');
  assert.equal(missing.checks.find(c=>c.label==='随伴：高速战舰／战舰／航战／舰种12 ≥1艘').actual,0);
  assert.equal(battleship([battleship1,battleship2]).status,'met');
  for(const code of ['By6','By7']){
    const evaluate=ships=>evaluateFleetRequirements(byCode.get(code).fleet,state,ships,1);
    const short=evaluate([dd1,dd2,dd3]);
    assert.equal(short.status,'unmet',code);
    assert.equal(short.checks.find(c=>c.rule?.positions?.length===5).actual,2,code);
    assert.equal(evaluate([dd1,dd2,dd3,add(code==='By6'?6:7,code==='By6'?106:107,'海防',1)]).status,'met',code);
  }
});

test('B211 counts landing and supply ships together alongside two coastal defense ships',()=>{
  const {state,add}=fixture();
  const l1=add(1,101,'扬陆一',17),l2=add(2,102,'扬陆二',17),
    s1=add(3,103,'补给一',22),s2=add(4,104,'补给二',22),
    d1=add(5,105,'海防一',1),d2=add(6,106,'海防二',1);
  for(const transports of [[l1,l2],[l1,s1],[s1,s2]]){
    const result=query(state,[...transports,d1,d2],['B211'],{mapId:'1-3'}).tasks[0];
    assert.equal(result.status,'met');
    assert(result.checks.some(check=>check.label.includes('扬陆舰／补给舰')&&check.status==='met'));
    assert(!result.checks.some(check=>check.label==='补给舰 ≥1艘'));
  }
  assert.equal(query(state,[l1,d1,d2],['B211'],{mapId:'1-3'}).tasks[0].status,'unmet');
  assert.equal(query(state,[l1,l2,d1],['B211'],{mapId:'1-3'}).tasks[0].status,'unmet');
});

test('other mixed-ship requirements count compatible types together',()=>{
  const {state,add}=fixture();
  const bv1=add(1,101,'航战一',10),bv2=add(2,102,'航战二',10),
    s1=add(3,103,'补给一',22),s2=add(4,104,'补给二',22),
    l1=add(5,105,'扬陆一',17),d1=add(6,106,'海防一',1),
    d2=add(7,107,'海防二',1),d3=add(8,108,'海防三',1),
    dd1=add(9,109,'驱逐一',2),dd2=add(10,110,'驱逐二',2);
  const evaluate=(code,slots)=>evaluateFleetRequirements(byCode.get(code).fleet,state,slots,1).status;
  for(const ships of [[bv1,bv2],[bv1,s1],[s1,s2]])assert.equal(evaluate('Bq3',ships),'met');
  for(const ships of [[s1,s2],[s1,l1],[l1,d1],[d1,d2]])assert.equal(evaluate('P336',ships),'met');
  assert.equal(evaluate('P336',[s1]),'unmet');
  assert.equal(evaluate('B201',[d1,d2,d3]),'met');
  assert.equal(evaluate('B201',[d1,d2,dd1,dd2]),'met');
  assert.equal(evaluate('B201',[d1,dd1,dd2]),'unmet');
});

test('explicit ship missing is unmet; ordinary same-name remodels are accepted',()=>{
  const {state,add}=fixture();
  const slots=[add(1,999,'古鷹改二',5),add(2,998,'加古改二',5),add(3,61,'青葉',5),
    add(4,69,'鳥海',5),add(5,51,'天龍',3),add(6,100,'駆逐艦',2)];
  const q=byCode.get('B11');
  assert.equal(evaluateFleetRequirements(q.fleet,state,slots,1).status,'met');
  assert.equal(evaluateFleetRequirements(q.fleet,state,slots.slice(0,3),1).status,'unmet');
});

test('Bq13 accepts 由良改二偵 alone as escort and still requires the correct flagship or two named destroyers',()=>{
  const {state,add}=fixture(),fleet=byCode.get('Bq13').fleet;
  const flag=add(1,623,'夕張改二特',3),yura=add(2,750,'由良改二偵',3);
  const original=add(3,488,'由良改二',3,{api_aftershipid:750}),early=add(4,310,'由良改',3,{api_aftershipid:488});
  const yayoi=add(5,416,'弥生改',2),mochi=add(6,255,'望月改',2),other=add(7,145,'時雨改二',2);
  const check=(...slots)=>evaluateFleetRequirements(fleet,state,slots,1).status;
  assert.equal(check(flag,yura),'met');
  assert.equal(check(flag,original),'met');
  assert.equal(check(flag,other,yura),'met');
  assert.equal(check(flag,yayoi,mochi),'met');
  assert.equal(check(flag,other,yayoi),'unmet');
  assert.notEqual(check(flag,early),'met');
  assert.notEqual(check(yura,flag),'met');
});

test('ordinary remodel suffixes preserve minimum stages without relaxing exact or branch requirements',()=>{
  const {state,add}=fixture();
  const check=(name,slot,extra={})=>evaluateFleetRequirements({allOf:[{kind:'count',min:1,
    selector:{kind:'ship',name,...extra}}]},state,[slot],1).status;
  for(const [i,[base,form]] of [['由良改二','偵'],['青葉改','偵'],['長波改二','補'],['伊58改','哨'],
    ['嵐改','襲'],['吹雪改三','護(六式)'],['加賀改二','護'],['鳳翔改二','戦']].entries()){
    const slot=add(i+1,1000+i,base+form,2);
    assert.equal(check(base,slot),'met',base+form);
    assert.equal(check(base.split('改')[0],slot),'met',base+form);
    assert.equal(check(base,slot,{masterIds:[999],exactMasterIds:true}),'unmet');
  }
  assert.equal(check('由良改二偵',add(10,488,'由良改二',3)),'unmet');
  assert.equal(check('由良改二特',{id:1}),'unmet');
  assert.equal(check('青葉改二',{id:2}),'unmet');
  assert.equal(check('由良改二',add(11,999,'由良改二未知',3)),'unmet');
});

test('renamed remodel requires explicit permission; same-family relation alone is unknown',()=>{
  const {state,add}=fixture();
  const hibiki=add(1,35,'響',2,{api_aftershipid:'147'}),verny=add(2,147,'Верный',2);
  const fleet={allOf:[{kind:'count',selector:{kind:'ship',name:'響',masterIds:[35]},min:1}]};
  assert.equal(evaluateFleetRequirements(fleet,state,[verny],1).status,'unknown');
  const allowed={allOf:[{kind:'count',selector:{kind:'ship',name:'響',masterIds:[35,147]},min:1}]};
  assert.equal(evaluateFleetRequirements(allowed,state,[verny],1).status,'met');
  assert.equal(evaluateFleetRequirements(fleet,state,[hibiki],1).status,'met');
});

test('minimum remodel form is not satisfied by an unremodelled hull',()=>{
  const {state,add}=fixture();const base=add(1,34,'暁',2),kai=add(2,437,'暁改二',2);
  const fleet={allOf:[{kind:'count',selector:{kind:'ship',name:'暁改二',masterIds:[437]},min:1}]};
  assert.equal(evaluateFleetRequirements(fleet,state,[base],1).status,'unmet');
  assert.equal(evaluateFleetRequirements(fleet,state,[kai],1).status,'met');
  const lesser={allOf:[{kind:'count',selector:{kind:'ship',name:'暁改',masterIds:[234]},min:1}]};
  assert.equal(evaluateFleetRequirements(lesser,state,[kai],1).status,'met');
  assert.equal(evaluateFleetRequirements(lesser,state,[base],1).status,'unmet');
});

test('distinct roles cannot reuse flagship as a companion',()=>{
  const {state,add}=fixture();const ship=add(1,1,'舰娘',2);
  const role={kind:'count',selector:{kind:'shipType',stypeIds:[2]},min:1};
  const fleet={distinctCompositionGroups:true,allOf:[{...role,positions:[1]},role]};
  assert.equal(evaluateFleetRequirements(fleet,state,[ship],1).status,'unmet');
  assert.equal(evaluateFleetRequirements(fleet,state,[ship,add(2,2,'其他舰',2)],1).status,'met');
});

test('By14 counts only escort sea-defense ships and prohibits other hull types',()=>{
  const {state,add}=fixture(),q=byCode.get('By14');
  const ukuru=add(1,1,'稲木改二',1,{api_ctype:117}),a=add(2,2,'択捉改',1),b=add(3,3,'松輪改',1),c=add(4,4,'国後改',1),d=add(5,5,'占守改',1),dd=add(6,6,'吹雪改',2);
  for(const ships of [[ukuru,a],[ukuru,a,b],[ukuru,a,b,c]])assert.equal(evaluateFleetRequirements(q.fleet,state,ships,1).status,'met');
  for(const ships of [[ukuru],[ukuru,a,b,dd],[ukuru,a,b,c,d],[a,ukuru,b,c]])assert.equal(evaluateFleetRequirements(q.fleet,state,ships,1).status,'unmet');
});

test('other capped flagship tasks count the flagship in fleet totals',()=>{
  const {state,add}=fixture(),cl=add(1,1,'軽巡甲',3),cl2=add(2,2,'軽巡乙',3),cl3=add(3,3,'軽巡丙',3),
    dd=[4,5,6].map(id=>add(id,id,`駆逐${id}`,2));
  assert.equal(evaluateFleetRequirements(byCode.get('B30').fleet,state,[cl,...dd],1).status,'met');
  assert.equal(evaluateFleetRequirements(byCode.get('B30').fleet,state,[cl,cl2,cl3,...dd],1).status,'unmet');
  assert.equal(evaluateFleetRequirements(byCode.get('Bm3').fleet,state,[cl,...dd],1).status,'met');
  assert.equal(evaluateFleetRequirements(byCode.get('Bm3').fleet,state,[cl,cl2,cl3,...dd],1).status,'met');
});

test('fleet-total predicates can share a flagship, unlike distinct composition roles',()=>{
  const {state,add}=fixture();const ship=add(1,1,'舰娘',2);
  const role={kind:'count',selector:{kind:'shipType',stypeIds:[2]},min:1,scope:'fleetTotal'};
  assert.equal(evaluateFleetRequirements({distinctCompositionGroups:true,allOf:[{...role,positions:[1]},role]},state,[ship],1).status,'met');
});

test('second-ship positions and deck selection are independent; empty position remains empty',()=>{
  const {state,add}=fixture();const first=add(1,1,'第一',2),second=add(2,2,'第二',3);
  const fleet={fleetIndex:1,allOf:[{kind:'count',selector:{kind:'shipType',stypeIds:[3]},min:1,positions:[2]}]};
  assert.equal(evaluateFleetRequirements(fleet,state,[first,second],1).status,'met');
  assert.equal(evaluateFleetRequirements(fleet,state,[second,first],1).status,'unmet');
  assert.equal(evaluateFleetRequirements(fleet,state,[first,null,second],1).status,'unmet');
  assert.equal(evaluateFleetRequirements(fleet,state,[first,second],2).status,'unmet');
});

test('whole-composition alternatives must match one entire branch',()=>{
  const {state,add}=fixture();const a=add(1,1,'甲',2),b=add(2,2,'乙',3),c=add(3,3,'丙',5),d=add(4,4,'丁',7);
  const role=id=>({kind:'count',selector:{kind:'ship',masterIds:[id],name:String(id)},min:1});
  const fleet={distinctCompositionGroups:true,allOf:[{anyOf:[{allOf:[role(1),role(2)]},{allOf:[role(3),role(4)]}]}]};
  assert.equal(evaluateFleetRequirements(fleet,state,[a,b],1).status,'met');
  assert.equal(evaluateFleetRequirements(fleet,state,[a,d],1).status,'unmet');
  assert.equal(evaluateFleetRequirements(fleet,state,[c,d],1).status,'met');
});

test('counts include negatives, max counts, class, nationality, level and exclusions',()=>{
  const {state,add}=fixture();const a=add(1,1,'甲改二',3,{api_ctype:30}),b=add(2,2,'乙',2);
  const fleet={allOf:[{kind:'count',selector:{allOf:[{kind:'shipClass',ctypeIds:[30],name:'陽炎型'},{kind:'country',code:'JP',masterIds:[1]},{kind:'level',min:50},{kind:'remodelName',contains:'改二'},{kind:'shipTypeExclusion',stypeIds:[6]}]},min:1},
    {kind:'count',selector:{not:{kind:'shipType',stypeIds:[3]}},min:1,max:1},
    {kind:'forbiddenCount',selector:{kind:'shipType',stypeIds:[2]},equal:5}]};
  assert.equal(evaluateFleetRequirements(fleet,state,[a,b],1).status,'met');
  state.info.ships[1].api_lv=40;
  assert.equal(evaluateFleetRequirements(fleet,state,[a,b],1).status,'unmet');
});

test('reused evaluator observes new slots, rule values and changed ship data',()=>{
  const {state,add}=fixture(),a=add(1,1,'甲',2),b=add(2,2,'乙',3);
  const rule={kind:'count',selector:{kind:'shipType',stypeIds:[2]},min:1};
  const fleet={allOf:[rule]},evaluate=require('../../../src/domain/quests/fleet_requirements').createFleetRequirementEvaluator(state);
  assert.equal(evaluate(fleet,[a],1).status,'met');
  assert.equal(evaluate(fleet,[b],1).status,'unmet');
  state.const.$ships[2].api_stype=2;
  assert.equal(evaluate(fleet,[b],1).status,'met');
  rule.min=2;
  assert.equal(evaluate(fleet,[b],1).status,'unmet');
  assert.equal(evaluate(fleet,[a,b],1).status,'met');
});

test('duplicate hull instances/remodel families do not satisfy unique-family rules',()=>{
  const {state,add}=fixture();const a=add(1,1,'甲',2,{api_aftershipid:'2'}),b=add(2,2,'甲改',2);
  assert.equal(evaluateFleetRequirements({uniqueShipFamilies:true,allOf:[]},state,[a,b],1).status,'unmet');
});

test('unknown selectors and missing ship masters never silently pass',()=>{
  const {state,add}=fixture();const slot=add(1,1,'甲',2);
  assert.equal(evaluateFleetRequirements({allOf:[{kind:'count',selector:{kind:'futureCondition'},min:1}]},state,[slot],1).status,'unknown');
  delete state.const.$ships[1];
  assert.equal(evaluateFleetRequirements({allOf:[{kind:'count',selector:{kind:'shipType',stypeIds:[2]},min:1}]},state,[slot],1).status,'unknown');
  assert.equal(evaluateFleetRequirements({allOf:[{kind:'newRule'}]},state,[slot],1).status,'unknown');
});

test('speed requirement uses current candidate equipment/known speed',()=>{
  const {state,add}=fixture();const slot=add(1,1,'甲',2);
  const fleet={allOf:[{kind:'count',selector:{kind:'speed',min:10},min:1}]};
  assert.equal(evaluateFleetRequirements(fleet,state,[slot],1).status,'met');
});

test('expedition tasks include generic success goals and match wiki IDs to game IDs',()=>{
  const {state,add}=fixture(),slots=[add(1,1,'甲',2)];
  const answer=query(state,slots,['Dd1','D25','D5'],{mapId:undefined,missionId:100,deckId:2});
  assert.deepEqual(new Set(codeList(answer)),new Set(['Dd1','D25']));
  assert.match(answer.tasks.find(q=>q.code==='D25').goals[0].label,/A1号远征成功 1次/);
  assert.equal(answer.tasks.find(q=>q.code==='D25').status,'met');
});

test('expedition related count matches full results without accessing fleet or equipment',()=>{
  const {state}=fixture(),questState={known:true,tasks:[task('Dd1'),task('D25'),task('Dw3')]};
  for(const missionId of [30,37,38,100]){
    const expected=listRelatedQuests({state,missionId,questState}).tasks.length,noFleet={questState};
    Object.defineProperty(noFleet,'const',{get(){throw Error('must not inspect fleet masters');}});
    Object.defineProperty(noFleet,'info',{get(){throw Error('must not inspect fleet state');}});
    assert.deepEqual(countRelatedQuests({state:noFleet,missionId,questState}),{status:'ready',count:expected});
  }
});

test('resource requirements report missing resources, never silently met',()=>{
  const {state,add}=fixture(),slots=[add(1,1,'甲',2)];
  state.info.resources=[1000,1000,799,100];
  const low=query(state,slots,['D25'],{missionId:'A1'}).tasks[0];
  assert.equal(low.status,'unmet');assert.equal(low.checks.find(c=>c.required===800).actual,799);
  delete state.info.resources;
  assert.equal(query(state,slots,['D25'],{missionId:'A1'}).tasks[0].status,'unknown');
});

test('shared expedition goal associates either option, count is approved additional requirement',()=>{
  const {state,add}=fixture(),slots=[add(1,1,'甲',2)];
  const quest=query(state,slots,['Dw3'],{missionId:38}).tasks[0];
  assert.match(quest.goals[0].label,/37／38号远征合计成功 6次/);
  assert.equal(query(state,slots,['Dw3'],{missionId:36}).tasks.length,0);
});

test('Bm7 mapping conflicts require exact normalized title, for both numeric candidates',()=>{
  const {state,add}=fixture(),slots=[add(1,1,'甲',2)];
  for(const id of [266,267]){
    const live=task('Bm7',2,{api_no:id});
    assert.equal(query(state,slots,[],{mapId:'2-5',questState:{known:true,tasks:[live]}}).tasks.length,1);
    assert.equal(query(state,slots,[],{mapId:'2-5',questState:{known:true,tasks:[{...live,api_title:'别的任务'}]}}).tasks.length,0);
  }
});

test('B205 and By15 use distinct verified game IDs and reject mismatched titles',()=>{
  const {state,add}=fixture(),slots=[add(1,1,'甲',2)];
  for(const [code,id,other] of [['B205',1019,'By15'],['By15',1018,'B205']]){
    const q=byCode.get(code),mapId=q.goals.find(g=>g.map&&g.map!=='any').map;
    assert.deepEqual(q.ids,[id]);assert.equal(q.requireTitleMatch,true);
    const match=title=>query(state,slots,[],{mapId,questState:{known:true,tasks:[{api_no:id,api_title:title,api_state:2}]}});
    assert.deepEqual(codeList(match(q.title.replaceAll('!','！'))),[code]);
    assert.deepEqual(codeList(match(byCode.get(other).title)),[]);
  }
});

test('imported scope and provenance are complete without raw page content',()=>{
  assert.equal(DATA.quests.length,380);
  assert.equal(DATA.quests.filter(q=>q.category==='B').length,275);
  assert.equal(DATA.quests.filter(q=>q.category==='C').length,62);
  assert.equal(DATA.quests.filter(q=>q.category==='D').length,43);
  assert.ok(DATA.source.sources.every(source=>source.url&&source.sha256));
  assert.ok(DATA.quests.every(q=>q.source.url&&q.fleet&&q.goals.length));
  assert.ok(DATA.quests.every(q=>!q.rawText&&!q.contentHtml&&!q.detailText&&!q.sourceFile));
});

test('B99 displays both eligible second ships and keeps minimum and exact remodels separate',()=>{
  const {state,add}=fixture(),flag=add(1,541,'長門改二',9);
  const early=add(2,2,'陸奥',9,{api_aftershipid:276}),kai=add(3,276,'陸奥改',9,{api_aftershipid:573}),kai2=add(4,573,'陸奥改二',9);
  const display=require('../../../src/ui/i18n/quest_display');
  const read=second=>query(state,[flag,second],['B99'],{mapId:'4-5'}).tasks[0];
  for(const ship of [kai,kai2]){
    const row=read(ship).checks.find(c=>c.rule?.positions?.[0]===2);
    assert.equal(row.status,'met');
    assert.equal(row.label,'第2舰：陸奥改／陸奥改二 ≥1艘');
    assert.equal(display.fleetRule(row.rule,state.const.$ships),row.label);
  }
  assert.notEqual(read(early).status,'met');
  const only={kind:'count',selector:{kind:'ship',name:'陸奥改',masterIds:[276],exactMasterIds:true},min:1};
  assert.doesNotMatch(display.fleetRule(only,state.const.$ships),/改二/);
  assert.equal(evaluateFleetRequirements({allOf:[only]},state,[kai2],1).status,'unmet');
});

test('reviewed nonstandard successors satisfy only their own named roles',()=>{
  const {state,add}=fixture(),status=(code,slots)=>evaluateFleetRequirements(byCode.get(code).fleet,state,slots,1).status;
  const ship=(id,name,type=2)=>add(id,id,name,type);
  const sixth=[ship(437,'暁改二'),ship(147,'Верный'),ship(36,'雷'),ship(37,'電')];
  for(const code of ['B12','B42','B45'])assert.equal(status(code,sixth),'met',code);
  assert.equal(status('B217',[ship(1071,'北上改三',4),sixth[1],ship(1041,'花月')]),'met');
  assert.equal(status('B47',[ship(200,'阿武隈改二',3),sixth[1],ship(133,'夕雲'),ship(135,'長波'),ship(132,'秋雲'),ship(50,'島風')]),'met');
  assert.equal(status('B187',[ship(707,'Gambier Bay Mk.II',7),ship(562,'Johnston'),ship(920,'Samuel B.Roberts Mk.II')]),'met');
  const cvl=ship(508,'鈴谷航改二',7);
  assert.equal(status('B216',[ship(1034,'涼波改二'),cvl,ship(69,'鳥海',5)]),'met');
  assert.notEqual(status('B95',[cvl]),'met');
  const dan=ship(651,'丹陽');
  assert.equal(status('P347',[dan,...sixth.slice(1)]),'met');
  assert.notEqual(status('P347',[...sixth.slice(1),dan]),'met');
  assert.equal(status('P368',[dan,ship(181,'天津風')]),'met');
});

test('factory secretary selectors cover later stages but not a different conversion branch',()=>{
  const entries=require('../../../data/quests/other.json').entries;
  const {otherFleet}=require('../../../src/domain/quests/other_fleet');
  const cases=[
    [554,'日向改二',['F58']],[961,'時雨改三',['F78','F103']],
    [750,'由良改二偵',['F101','F111','Fy10','F126']],[751,'川内改二偵',['F111']],
    [744,'朝霜改二補',['F121']],[1035,'吹雪改三',['F130']],[1040,'吹雪改三護(六式)',['F130']],
    [646,'加賀改二護',['F91']],[698,'加賀改二',['F91'],false],[599,'赤城改二戊',['F91'],false]
  ];
  for(const [id,name,codes,accept=true] of cases){
    const {state,add}=fixture();add(1,id,name,2);state.info.fleets=[{api_ship:[1]}];
    for(const code of codes){
      const reference=entries.find(q=>q.code===code);
      const {checks}=otherFleet({...reference,category:'F'},state);
      const flag=checks.find(c=>c.rule?.positions?.[0]===1);
      assert.equal(flag.status,accept?'met':'unmet',code+' '+name);
    }
  }
});

test('name-only minimum stages stop at conversion loops and deduplicate alternatives',()=>{
  const {state,add}=fixture();
  add(1,488,'由良改二',3,{api_aftershipid:750});
  add(2,750,'由良改二偵',3,{api_aftershipid:488});
  const {fleetRule}=require('../../../src/ui/i18n/quest_display');
  const options=['由良改二','由良改二偵'].map(name=>({kind:'ship',name}));
  for(const selector of [options[0],{anyOf:options}]){
    assert.equal(fleetRule({kind:'count',min:1,selector},state.const.$ships),'由良改二／由良改二偵 ≥1艘');
  }
});
