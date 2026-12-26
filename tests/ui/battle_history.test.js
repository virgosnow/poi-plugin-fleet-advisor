'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {setLocale}=require('../../src/shared/i18n');
const {UpdateGate}=require('../../src/infrastructure/update_gate');
const history=require('../../src/ui/battles/history');
const tick=()=>new Promise(resolve=>setImmediate(resolve));
const deferred=()=>{let resolve;return {promise:new Promise(done=>{resolve=done;}),resolve};};
const walk=n=>n&&typeof n==='object'?[n,...n.children.flatMap(walk)]:[];
const text=n=>typeof n==='object'?(n?.children||[]).map(text).join(''):String(n??'');
// Drive committed effects with the host React surface, without mounting poi.
function mount(t,create,options){
  const hooks=[];let cursor,pending,dirty,tree,props={};
  const React={createElement:(type,props,...children)=>({type,props:props||{},children:children.flat()}),
    useRef(initial){return hooks[cursor++]??={current:initial};},
    useState(initial){const i=cursor++;if(!(i in hooks))hooks[i]={value:typeof initial==='function'?initial():initial};
      return [hooks[i].value,value=>{const next=typeof value==='function'?value(hooks[i].value):value;
        if(!Object.is(hooks[i].value,next)){hooks[i].value=next;dirty=true;}}];},
    useEffect(fn,deps){const i=cursor++,old=hooks[i];if(!old||deps.some((d,j)=>!Object.is(d,old.deps[j])))
      pending.push(()=>{old?.cleanup?.();hooks[i]={deps,cleanup:fn()};});}};
  const Page=create(React,options);
  t.after(()=>{for(const hook of hooks)hook?.cleanup?.();});
  return {render(next){props={...props,...next};for(let i=0;i<12;i++){
    cursor=0;pending=[];dirty=false;tree=Page(props);pending.forEach(fn=>fn());if(!dirty)return tree;
  }assert.fail('unstable render');},async settle(){await tick();return this.render();},
  all:()=>walk(tree),find:predicate=>walk(tree).find(predicate),text:()=>text(tree),
  byLabel:label=>walk(tree).find(n=>n.props['aria-label']===label),
  button:label=>walk(tree).find(n=>n.type==='button'&&text(n)===label),
  change(label,value){const field=this.byLabel(label);field.props.onChange(field.type==='input'?{target:{value}}:value);this.render();},
  submit(){this.find(n=>n.type==='form').props.onSubmit({preventDefault(){}});this.render();}};
}
const at=Date.UTC(2026,5,2,12);
const row={id:'a',at,source:'live',mode:'sortie',area:'5-5',fleet:1,rank:'A',match:'manual',nodes:[{node:'K'},{node:'S'}]};
const data={items:[row],total:1,matched:1,eligible:1,calibration:[{area:'5-5',metric:'arrival',model:'v3',band:9,count:4,predicted:.95,actual:.75,bias:-.2}]};
const record={...row,forecast:{at:at-3000,model:'v3',arrival:.85,sVictory:0,aOrBetter:.65,bossS:.45,flagship:1,
  samples:1024,target:'boss',paths:[['K','S']],questCodes:['B103']},outcome:{eligible:true,arrived:true,rank:'A',flagship:false},
  ships:[{masterId:2,level:80,hp:30,maxHp:40,slots:[{masterId:10,stars:3,alv:5,planes:8},null],ex:{masterId:11}}],
  nodes:[{node:'S',boss:true,rank:'A',airState:0,formation:[1,2,1],enemyIds:[8],hpBefore:[30],hpAfter:[12],attacks:[
    {phase:'openingAsw',side:'enemy',attacker:1,target:1,hit:2,damage:18},{phase:'air',side:'own',attacker:null,target:1,hit:0,damage:0}]}]};
function setup(t,overrides={}){
  const listeners=new Set(),queries=[],details=[],imports=[],gate=new UpdateGate();
  const service={updateGate:gate,subscribe(fn){listeners.add(fn);return ()=>listeners.delete(fn);},
    async getBattleHistory(query){queries.push(query);return data;},async getBattleRecord(id){details.push(id);return record;},
    async importBattleHistory(options){imports.push(options);return {added:1,duplicates:2,skipped:3,failed:0};},...overrides};
  const masters={$ships:{2:{api_name:'由良改二'},8:{api_name:'潜水カ級'}},$equips:{10:{api_name:'瑞雲'},11:{api_name:'見張員'}}};
  const ui=mount(t,history,{getController:()=>service,getStore:()=>({const:masters})});
  return {ui,gate,queries,details,imports,listeners,emit:type=>listeners.forEach(fn=>fn({type}))};
}
test('battle navigation and its report icon require opt-in and preserve all four workbenches',t=>{
  let saved={battleHistory:false};const service={getExperimentalSettings:()=>saved,setExperimentalSettings:patch=>(saved={...saved,...patch})};
  const panel=mount(t,require('../../src/ui/shell/panel'),{getController:()=>service,getStore:()=>({}),subscribe:()=>()=>{}});
  panel.render();const keys=()=>panel.all().filter(n=>n.props.kind).map(n=>n.props.key),initial=keys();
  const toggle=()=>panel.byLabel('战报与预测验证开关');
  assert.equal(toggle().props['aria-checked'],'false');assert(!panel.byLabel('战斗记录与验证'));
  assert(!panel.find(n=>n.type?.name==='BattleHistory'));
  toggle().props.onClick();panel.render();assert.equal(toggle().props['aria-checked'],'true');
  const entry=panel.byLabel('战斗记录与验证');assert(walk(entry).some(n=>n.type==='path'&&n.props.d.includes('M14 2v6h6')));
  assert.equal(panel.find(n=>n.props.kind==='normal').props.historyEnabled,true);
  entry.props.onClick();panel.render();toggle().props.onClick();panel.render();
  assert(!panel.byLabel('战斗记录与验证'));assert.deepEqual(keys(),initial);
  assert.equal(panel.find(n=>n.props.kind==='manual').props.hidden,false);
});
test('history is independently reachable and retains all four workbench identities and the hot-reload tab selector',t=>{
  const service={getExperimentalSettings:()=>({battleHistory:true})};const panel=mount(t,require('../../src/ui/shell/panel'),{getController:()=>service,getStore:()=>({}),subscribe:()=>()=>{}});
  panel.render();const pages=()=>panel.all().filter(n=>['CurrentFleet','PracticePage','Workbench'].includes(n.type?.name));
  const keys=()=>pages().map(n=>[n.type,n.props.key]);const original=keys();assert.equal(original.length,4);
  const active=()=>panel.find(n=>n.type?.name==='BattleHistory').props.active;assert.equal(active(),false);
  panel.byLabel('战斗记录与验证').props.onClick();panel.render();
  const tabs=walk(panel.find(n=>n.props.className==='paa-tabs')).filter(n=>n.type==='button'&&n.props['aria-pressed']);
  assert.deepEqual(tabs.map(n=>n.props['aria-label']),['战斗记录与验证']);assert.equal(active(),true);
  assert(!panel.find(n=>n.props.className==='paa-narrow-panes'));assert(pages().every(n=>n.props.hidden));assert.deepEqual(keys(),original);
  panel.button('常规海域').props.onClick();panel.render();assert.equal(active(),false);assert.deepEqual(keys(),original);
  assert.equal(pages().find(n=>!n.props.hidden).props.kind,'normal');
});
test('activation gates reads, ignores unrelated events and rejects late responses without inspecting any hidden records',async t=>{
  const slow=deferred();let reads=0;
  const {ui,listeners,emit,gate,details}=setup(t,{getBattleHistory:()=>++reads===1?slow.promise:Promise.resolve(data)});
  assert.equal(ui.render({active:false}),null);assert.equal(reads,0);assert.equal(listeners.size,0);
  ui.render({active:true});assert.equal(reads,1);assert.equal(listeners.size,1);assert(gate.active);
  emit('questProgress');ui.render();assert.equal(reads,1);
  emit('battleHistory');ui.render();await ui.settle();assert.equal(reads,2);assert.match(ui.text(),/5-5/);
  slow.resolve({items:[],total:0});await ui.settle();assert.match(ui.text(),/5-5/);assert.equal(gate.active,0);
  assert.equal(ui.render({active:false}),null);assert.equal(listeners.size,0);emit('battleHistory');await ui.settle();
  assert.equal(reads,2);assert.deepEqual(details,[]);
  const release=gate.acquire();ui.render({active:true});assert.equal(reads,2);release();
});
test('calendar bounds are local and inclusive, filters apply together and paging resets',async t=>{
  const queries=[];const {ui}=setup(t,{async getBattleHistory(query){queries.push(query);return {...data,total:21};}});
  ui.render({active:true});await ui.settle();assert.deepEqual(queries,[{limit:20,offset:0}]);
  ui.button('下一页').props.onClick();ui.render();await ui.settle();assert.equal(queries.at(-1).offset,20);assert(ui.button('下一页').props.disabled);
  ui.change('开始日期','2026-03-08');ui.change('结束日期','2026-03-07');assert(ui.button('筛选').props.disabled);ui.submit();assert.equal(queries.length,2);
  ui.change('结束日期','2026-03-08');ui.change('海域',' 5-5 ');ui.change('类型','sortie');ui.change('战果','A');ui.change('预测关联','manual');
  assert.equal(queries.length,2);ui.submit();await ui.settle();
  assert.deepEqual(queries.at(-1),{from:+new Date(2026,2,8),to:+new Date(2026,2,9),area:'5-5',mode:'sortie',rank:'A',match:'manual',offset:0,limit:20});
  ui.button('清除筛选').props.onClick();ui.render();await ui.settle();assert.deepEqual(queries.at(-1),queries[0]);
});
test('one detail resolves archived master IDs, both sides and zero values; validation uses server bands and warns on small samples',async t=>{
  const {ui,details,queries}=setup(t);ui.render({active:true});await ui.settle();assert.deepEqual(details,[]);
  const summary=()=>ui.find(n=>n.props.className==='paa-battle-row');summary().props.onClick();ui.render();await ui.settle();
  assert.deepEqual(details,['a']);assert(summary().props['aria-expanded']);assert(!ui.text().includes('先制对潜'));
  ui.button('攻击明细 · 2').props.onClick();ui.render();assert.deepEqual(details,['a']);
  for(const part of ['由良改二','瑞雲 ★3 +5 [8]','EX 見張員','潜水カ級','空均','30→12','先制对潜','敌方1 潜水カ級','暴击','未命中',
    '出击前预测','K→S','B103','85%','每次出击 S 胜0%否','抵达后击沉旗舰100%否'])assert(ui.text().includes(part),part);
  ui.button('预测验证').props.onClick();ui.render();assert.equal(queries.length,1);assert(ui.byLabel('战果').props.disabled);
  for(const part of ['样本少于 30','不按战果筛选','5-5','v3','90–100%','95%','75%','-20'])assert(ui.text().includes(part),part);
  assert(!ui.text().includes('由良改二'));ui.button('战斗记录').props.onClick();ui.render();assert(!summary().props['aria-expanded']);
});
test('missing detail, non-arrival and legacy records never produce fabricated conditional outcomes',async t=>{
  const slow=deferred(),{ui}=setup(t,{async getBattleHistory(){return {...data,total:2,items:[row,{...row,id:'b',source:'import'}]};},
    getBattleRecord:id=>id==='a'?slow.promise:Promise.resolve(null)});
  ui.render({active:true});await ui.settle();assert.match(ui.text(),/导入 · 单节点/);
  const open=i=>{ui.all().filter(n=>n.props.className==='paa-battle-row')[i].props.onClick();ui.render();};
  open(0);open(1);await ui.settle();slow.resolve({...record,outcome:{eligible:true,arrived:false}});await ui.settle();
  assert.match(ui.text(),/详情不可用/);assert(!ui.text().includes('由良改二'));
  open(0);await ui.settle();assert.match(ui.text(),/每次出击 A 胜以上65%否/);assert.match(ui.text(),/抵达后 S 胜45%—/);
});
test('import requires a fresh explicit ownership confirmation and suppresses duplicate starts and hidden refresh',async t=>{
  const slow=deferred(),calls=[];
  const {ui,queries,emit}=setup(t,{importBattleHistory:options=>{calls.push(options);return slow.promise;}});
  ui.render({active:true});await ui.settle();const show=()=>{ui.button('导入 poi 旧战报').props.onClick();ui.render();};
  show();assert.match(ui.text(),/混有其他账号/);assert.match(ui.text(),/不参与验证/);ui.button('取消').props.onClick();ui.render();assert.deepEqual(calls,[]);
  show();const stale=ui.button('确认均属当前账号并导入').props.onClick;
  emit('battleHistory');stale();ui.render();await ui.settle();assert.deepEqual(calls,[]);assert(!ui.button('确认均属当前账号并导入'));
  show();const confirm=ui.button('确认均属当前账号并导入').props.onClick;confirm();confirm();ui.render();assert.deepEqual(calls,[{confirmed:true}]);
  emit('battleHistory');ui.render();assert.equal(queries.length,2);ui.render({active:false});slow.resolve({added:1});await ui.settle();assert.equal(queries.length,2);
});
test('import result and sync state are localized with no raw service exceptions or automatic scan',async t=>{
  t.after(()=>setLocale('zh-CN'));
  for(const [lang,label,confirm,warning,summary] of [['ja-JP','poi の過去の記録を取り込む','すべて現アカウントの記録と確認して取り込む','他のアカウント','追加 1'],
    ['zh-TW','匯入 poi 舊戰報','確認均屬目前帳號並匯入','其他帳號','新增 1']]){
    setLocale(lang);const {ui,imports,queries}=setup(t);ui.render({active:true});await ui.settle();assert.deepEqual(imports,[]);
    ui.button(label).props.onClick();ui.render();assert(ui.text().includes(warning));await ui.button(confirm).props.onClick();ui.render();await ui.settle();
    assert(ui.text().includes(summary));assert(!ui.text().includes('battle.'));assert.equal(queries.length,2);
  }
  setLocale('zh-CN');const {ui}=setup(t,{async getBattleHistory(){throw Error('PRIVATE');}});ui.render({active:true});await ui.settle();
  assert.match(ui.text(),/读写失败/);assert(!ui.text().includes('PRIVATE'));
});
test('real validation projection agrees with SS observations, including when a rank filter excludes all rows',async t=>{
  const {historyPage,describe}=require('../../src/domain/combat/battle_validation');
  const {FINAL}=require('../../src/domain/combat/forecast_samples');
  const sortie={...record,endAt:at+1000,nodes:[{node:'S',boss:true,rank:'SS'}],forecast:{...record.forecast,
    area:'5-5',fleet:1,samples:FINAL,paths:[['S']],targetNodes:['S'],nodes:[{id:'S'}],eligible:true}};
  const {ui}=setup(t,{getBattleHistory:async query=>historyPage([sortie],query),getBattleRecord:async()=>describe(sortie)});
  ui.render({active:true});await ui.settle();ui.find(n=>n.props.className==='paa-battle-row').props.onClick();ui.render();await ui.settle();
  assert.match(ui.text(),/每次出击 S 胜0%是/);assert.match(ui.text(),/抵达后 S 胜45%是/);
  ui.change('战果','A');ui.submit();await ui.settle();assert.match(ui.text(),/没有符合条件/);
  ui.button('预测验证').props.onClick();ui.render();assert.match(ui.text(),/纳入验证 1/);assert.match(ui.text(),/抵达后 S 胜40–50%145%100%/);
});
test('storage capacity warnings retain readable results and replace generic errors; unverified accounts cannot import',async t=>{
  let response={pending:true,items:[]};const {ui,emit}=setup(t,{getBattleHistory:async()=>response});
  ui.render({active:true});await ui.settle();assert.match(ui.text(),/等待账号同步/);assert(ui.button('导入 poi 旧战报').props.disabled);
  response={...data,full:true,error:'PRIVATE'};emit('battleHistory');ui.render();await ui.settle();
  assert.match(ui.text(),/存储空间不足/);assert.match(ui.text(),/5-5/);assert.doesNotMatch(ui.text(),/读写失败|PRIVATE/);
});
