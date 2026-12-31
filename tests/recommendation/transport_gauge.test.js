'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const fixture=require('../helpers/workbench_fixture');
const {recommendNormalFleet,recommendNormalEquipment}=require('../../src/recommendation/normal');
const {guideReady,guidePolicy}=require('../../src/recommendation/strategies');
const {availableEquipment}=require('../../src/recommendation/loadout/loadout_policy');
const {equipmentForFleet}=require('../../src/recommendation/loadout/equipment_borrowing');
const cargo=require('../../src/recommendation/loadout/transport_gauge');
function setup(){
  const store=fixture(),{ships,equips}=store.info,{$ships,$shipTypes,$equips}=store.const;
  const add=(mid,name,type,n,stats={})=>{
    $equips[mid]={api_id:mid,api_name:name,api_type:[0,0,type,type],...stats};
    for(let i=0;i<n;i++)equips[mid*100+i]={api_id:mid*100+i,api_slotitem_id:mid,api_level:0};
  };
  add(1,'小口径主砲',1,10,{api_houg:5});
  add(2,'大型主砲',3,6,{api_houg:20});
  add(12,'電探',12,6,{api_saku:8});
  add(14,'ソナー',14,6,{api_tais:12});
  add(68,'大発動艇',24,4);
  add(75,'ドラム缶(輸送用)',30,8);
  $shipTypes[2]={api_equip_type:{1:1,12:1,14:1,30:1}};
  $shipTypes[10]={api_equip_type:{3:1,12:1}};
  store.const.$equipShip[3]={api_equip_type:{1:null,12:null,14:null,30:null,24:null}};
  for(const id of [1,2,3,4,5,6]){
    const bb=id<3;
    Object.assign($ships[id],{api_slot_num:3,api_stype:bb?10:2,api_maxeq:[0,0,0],
      api_houg:[115,120],api_raig:[0,85],api_ctype:id,api_aftershipid:'0',api_taik:[70,80],api_leng:bb?3:1});
    Object.assign(ships[id],{api_slot:[-1,-1,-1],api_onslot:[0,0,0],api_nowhp:70,api_maxhp:70,
      api_kyouka:[0,0,0,0],api_cond:70,api_lv:99,api_sakuteki:[65,70],api_taisen:[90,100],api_taiku:[75,80],api_karyoku:[bb?135:95,140],
      api_raisou:[bb?0:85,90],api_soukou:[115,120],api_kaihi:[95,100],api_lucky:[20,50],api_leng:bb?3:1});
  }
  delete ships[7];delete ships[8];
  const enemy=require('../helpers/air_support_fixture')().store.const.$equips;
  for(const m of Object.values(enemy))if(m.api_id>=1501)$equips[m.api_id]=m;
  return store;
}

const profile={encounterStage:'before',routePaths:[{nodes:['A','U','Z']}]};
const ship=(id,slots)=>({id,slots,ex:-1});
const base=(...ships)=>({profile,scheme:{fleet:1,ships}});
const args={area:'5-6',target:'boss',fleet:1,phase:'gauge1',routeKey:'guide:5-6-04'};
const items=row=>row.scheme.ships.flatMap(s=>s.slots);

test('unloading is keyed by the active transport destination, not a map ID or an explicit quest',()=>{
  const map={gauges:[{mechanism:'transport',bossNode:'Z'},{mechanism:'bossSunk',bossNode:'B'}],nodes:{U:{kind:'transport'}}};
  const goal={rank:'S',destination:'Z'};
  assert(cargo.applies(map,goal,profile));
  for(const change of [{destination:'B'},{code:'B99'},{rank:'A'}])assert(!cargo.applies(map,{...goal,...change},profile));
  assert(!cargo.applies(map,goal,{...profile,encounterStage:'after'}));
  assert(!cargo.applies(map,goal,{...profile,routePaths:[{nodes:['A','Z']}]}));
});

test('finished transports use ordinary S ranking even with uncleared enemies',()=>{
  for(const [num,type,done,total] of [[1,3,280,280],[2,1,1,2],[3,1,1,3]]){
    const store=setup();
    store.info.maps={56:{api_id:56,api_gauge_num:num,api_gauge_type:type,api_defeat_count:done,api_required_defeat_count:total,api_cleared:0}};
    const row=recommendNormalFleet(store,args).recommendations[0];
    assert.equal(row.questPlan.progress.mode,'balanced');
    assert.equal(row.questPlan.progress.transportPoints,undefined);
    assert(!row.questPlan.comparisons.some(c=>c.name==='transport'));
    for(const fit of [row,recommendNormalEquipment(store,{...args,scheme:row.scheme})])
      assert(!items(fit).some(id=>id>=6800));
  }
});

test('a displaced drum is reusable immediately but a failed swap never frees it',()=>{
  const store=setup(),row=base(ship(3,[100,7500,1400]),ship(4,[101,102,1401]));
  const pool=availableEquipment(store).filter(i=>[6800,7500].includes(i.id));
  assert.deepEqual(items(cargo.fits(store,row,pool,[],scheme=>({scheme})).at(-1).row),[100,6800,1400,101,7500,1401]);
  assert.deepEqual(cargo.fits(store,row,pool,[],scheme=>scheme.ships[0].slots[1]===7500?{scheme}:null),[]);
  assert.equal(cargo.alternatives(store,row,pool).length,1);
});

test('cargo loading skips a failed radar swap and respects locked, empty and occupied slots',()=>{
  const store=setup(),stock=availableEquipment(store),row=base(ship(3,[100,101,1400]),ship(4,[102,103,1200]),ship(5,[104,105,-1]));
  const before=structuredClone(row),held=[{id:3,keep:{1:true}},{id:5,keep:{2:true}}];
  const fits=cargo.fits(store,row,stock,held,scheme=>scheme.ships[1].slots[2]===1200?{scheme}:null);
  assert.deepEqual(row,before);
  assert.equal(fits.length,3);
  const last=fits.at(-1).row;
  assert.deepEqual(last.scheme.ships[0].slots,[6800,101,1400]);
  assert.equal(last.scheme.ships[2].slots[2],-1);
  assert.equal(last.scheme.ships[1].slots[2],1200);
  assert.equal(new Set(items(last)).size,items(last).length);
  assert.equal(items(last).filter(i=>i>=7500).length,2);
});

test('the extra fleet and its landing craft honor the actual borrowing pool',()=>{
  const store=setup(),stock=availableEquipment(store).filter(i=>i.id===6800).map(i=>({...i,sourceShipId:6}));
  const a=base(ship(4,[102,103,-1])),b=base(ship(3,[100,101,-1]));
  const automaticFilters={borrowIdleShips:false,borrowFleetShips:false};
  assert.equal(cargo.alternate(store,a,[a,b],stock,{automaticFilters},()=>true),null);
  assert.equal(cargo.alternate(store,a,[a,b],stock,{},()=>true),b);
  assert.equal(cargo.alternate(store,a,[a,b],stock,{},()=>false),null);
  assert.deepEqual(cargo.fits(store,b,equipmentForFleet(stock,b.scheme.ships,automaticFilters),[],scheme=>({scheme})),[]);
  const pair=base(...b.scheme.ships,ship(6,[104,105,-1]));
  const allowed=equipmentForFleet(stock,pair.scheme.ships,automaticFilters);
  assert.deepEqual(items(cargo.fits(store,pair,allowed,[],scheme=>({scheme}))[0].row),[100,101,6800,104,105,-1]);
});

test('large stocks do not multiply trials and PT craft are preferred when available',()=>{
  const store=setup(),row=base(...[3,4,5,6].map(id=>ship(id,[-1,-1,-1])));
  row.profile={...profile,mapPreview:{nodes:[{id:'A',enemies:[{apiId:1638}]}]}};
  store.const.$equips[409]={api_id:409,api_type:[0,0,24,24]};
  store.info.equips[998]={api_id:998,api_slotitem_id:409,api_level:0};
  store.info.equips[999]={api_id:999,api_slotitem_id:409,api_level:10};
  for(let id=7510;id<7610;id++)store.info.equips[id]={api_id:id,api_slotitem_id:75};
  let calls=0;
  const fits=cargo.fits(store,row,availableEquipment(store),[],scheme=>{calls++;return {scheme};});
  assert.equal(calls,12);assert.equal(fits.length,5);
  assert.equal(items(fits[0].row)[0],999);
  assert.equal(new Set(items(fits.at(-1).row)).size,12);
  assert(items(fits.at(-1).row).every(id=>id>0));
});

test('PT pilots require the selected path, legal spares and unlocked slots',()=>{
  const {variants}=require('../../src/recommendation/loadout/pt_fitting');
  const store=setup(),row=base(ship(3,[100,101,1200]));
  for(const [id,type] of [[129,39],[409,24],[21,21]]){
    store.const.$equips[id]={api_id:id,api_type:[0,0,type,type]};
    store.info.equips[id*100]={api_id:id*100,api_slotitem_id:id};
    store.const.$equipShip[3].api_equip_type[type]=null;
  }
  const stock=availableEquipment(store),run=holds=>variants(store,row,stock,holds);
  row.profile={...profile,mapPreview:{nodes:[{id:'B',enemies:[{apiId:1638}]}]}};
  assert.deepEqual(run(),[]);
  row.profile.mapPreview.nodes[0].id='A';
  const fits=run();
  assert.equal(fits.length,3);
  assert(fits.some(s=>s.ships[0].slots.includes(40900)));
  assert(fits.some(s=>s.ships[0].slots.includes(12900)&&s.ships[0].slots.includes(2100)));
  assert.deepEqual(run([{id:3,keep:{2:true}}]),[]);
  assert.deepEqual(variants(store,row,stock.filter(i=>![12900,40900].includes(i.id))),[]);
  store.info.ships[3].api_slot_ex=-1;store.const.$exslotEquips=[39];
  assert.equal(run([{id:3,keep:{2:true}}])[0].ships[0].ex,12900);
  assert.deepEqual(run([{id:3,keep:{2:true,ex:true}}]),[]);
  assert.deepEqual(items(row),[100,101,1200]);
});

test('5-6 sends a PT specialist to the same final simulation as ordinary and transport outfits',()=>{
  const store=setup();
  for(const [id,type] of [[129,39],[409,24],[21,21]]){
    store.const.$equips[id]={api_id:id,api_type:[0,0,type,type],api_name:'gear'+id,api_saku:8};
    store.info.equips[id*100]={api_id:id*100,api_slotitem_id:id,api_level:0};
    store.const.$equipShip[3].api_equip_type[type]=null;
    if(type!==24)store.const.$shipTypes[2].api_equip_type[type]=1;
  }
  const row=recommendNormalFleet(store,args).recommendations[0];
  const pt=row.questPlan.comparisons.find(c=>c.name==='pt');
  assert.equal(pt.samples,row.questPlan.samples);
  assert(pt.ships.some(s=>s.slots.includes(2100)&&s.slots.includes(12900)));
  assert(row.questPlan.comparisons.every(c=>c.progress.tpReference===row.questPlan.progress.tpReference));
});

test('Amagiri swaps only improve actual light neighbors and respect pinned positions',()=>{
  const {variants}=require('../../src/recommendation/loadout/pt_fitting');
  const store=setup(),row=base(...[3,4,5].map(id=>ship(id,[-1,-1,-1])));
  store.const.$ships[3].api_name='天霧改二丁';
  row.profile={...profile,mapPreview:{nodes:[{id:'A',enemies:[{apiId:1639}]}]}};
  assert.deepEqual(variants(store,row,[]),[]);
  assert.deepEqual(variants(store,row,[],[],new Map([[0,3]])),[]);
  assert.deepEqual(variants(store,row,[],[],new Map())[0].ships.map(s=>s.id),[4,3,5]);
});

test('only an actual cargo destroyer may trade its second weapon during final guide checks',()=>{
  const store=setup(),entry=ship(3,[100,6800,1400]);
  const check=transport=>guideReady(guidePolicy('5-6','boss','gauge1'),'5-6','gauge1',store,
    {ships:[entry]},[{id:3,stype:2}],{}, {status:'known',counts:{surface:{maximum:1}}},{transport});
  assert(!check(false));assert(check(true));
  entry.slots[1]=1200;assert(!check(true));
  entry.slots[0]=7500;assert(!check(true));
});

test('5-6 automatic and fixed-hull recommendations compare actual cargo with the combat baseline',()=>{
  const store=setup(),win=recommendNormalFleet(store,args).recommendations[0];
  const initial=win.questPlan.comparisons.find(c=>c.name==='search');
  assert(win.questPlan.comparisons.some(c=>c.name==='transport'&&c.samples===initial.samples));
  assert(win.questPlan.progress.transportPoints>initial.progress.transportPoints);
  const refit=recommendNormalEquipment(store,{...args,scheme:win.scheme});
  assert.deepEqual(refit.scheme.ships.map(s=>s.id),win.scheme.ships.map(s=>s.id));
  for(const row of [win,refit]){
    const ids=items(row);
    assert(ids.some(i=>store.info.equips[i]?.api_slotitem_id===68));
    assert(ids.some(i=>store.info.equips[i]?.api_slotitem_id===75));
    assert.equal(ids.filter(i=>store.info.equips[i]?.api_slotitem_id===14).length,2);
  }
});

test('an explicit air supremacy goal also considers cargo without changing the guide',()=>{
  const win=recommendNormalFleet(setup(),{...args,airGoal:'supremacy'}).recommendations[0];
  assert.equal(win.routeKey,args.routeKey);
  assert(items(win).some(id=>id>=6800&&id<6804));
  assert.equal(win.route.probability,1);
});

test('without eligible cargo the original Boss contest stays available',()=>{
  const store=setup();
  for(const [id,item] of Object.entries(store.info.equips))
    if([68,75].includes(item.api_slotitem_id))delete store.info.equips[id];
  const win=recommendNormalFleet(store,args).recommendations[0];
  assert(win.questPlan.comparisons.some(c=>c.name==='search'));
  assert(!win.questPlan.comparisons.some(c=>c.name==='transport'));
  assert(win.questPlan.progress.transportPoints>0);
});
