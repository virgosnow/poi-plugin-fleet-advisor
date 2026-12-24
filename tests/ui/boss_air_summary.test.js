'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {fleetSummary}=require('../../src/application/models/normal_map');
const {bossAir}=require('../../src/application/models/boss_air');
const {air}=require('../../src/ui/models/metric_tooltips');
const display=require('../../src/ui/i18n/metric_display'),i18n=require('../../src/shared/i18n');
function read(area,path,power,stage='after',max=power){
  const airPower={status:'range',min:power,max,slots:[{aircraftType:45,planes:[1,1],
    effectiveAntiAir:[power,max],proficiencyBonus:[0,0]}]};
  return fleetSummary({metrics:{airPower}},{area,target:'boss',encounterStage:stage},[...path]).air;
}

test('partial enemy coverage and uncertain arrival power use the same short Boss label',()=>{
  const result=read('5-5','BKPS',315);
  assert.equal(result.state,'Boss 可能空优');assert.equal(result.stateCode,'bossPartial');
  assert.equal(result.uncertain,true);assert.equal(result.reference.superiority,356);
  for(const stage of ['before','final','after','unknown'])assert.equal(read('5-5','BKPS',315,stage).state,'Boss 可能空优');
  const insufficient=read('5-5','S',286);
  assert.equal(insufficient.state,'Boss 制空不足');assert(insufficient.bad);
  assert.match(insufficient.compactHint,/S 点 · 空优 356/);
  assert.equal(read('5-5','S',286,'after',287).state,'Boss 可能空优');
  assert.equal(read('5-5','S',356).state,'全程空优');
  assert.equal(read('5-3','DGIOKEQ',71).state,'Boss 可能空优');
  assert.equal(read('5-3','DGIOKEQ',140).state,'全程空优');
});

test('only boss air states do not turn en-route shortages into full superiority',()=>{
  const air=read('7-4','ABEJLP',230);
  assert.equal(air.state,'Boss 空优');assert.equal(air.stateCode,'bossSuperiority');
  assert(air.estimate.margins.superiority.min<0);
  assert.equal(read('7-4','ABEJLP',305).state,'Boss 空确');
  const p=read('5-5','S',280),profile={area:'5-5'};
  const alt=read('5-5','S',356).estimate.paths[0];
  const merged={...p.estimate,paths:[...p.estimate.paths,alt]};
  assert.equal(bossAir(profile,{...p.reference,paths:[['P','S'],['O','S']]},merged).state,'Boss 可能空优');
  assert.equal(bossAir({...profile,target:'P'},p.reference,p.estimate),null);
  assert.equal(bossAir(profile,p.reference,{...p.estimate,status:'unknown'}),null);
});

test('training and resource targets retain route-wide and named endpoint readings',()=>{
  const readTarget=(area,target,path,power)=>{
    const airPower={status:'range',min:power,max:power,slots:[{aircraftType:45,planes:[1,1],
      effectiveAntiAir:[power,power],proficiencyBonus:[0,0]}]};
    return fleetSummary({route:{target},metrics:{airPower}},{area,encounterStage:'after'},[...path]).air;
  };
  assert.equal(readTarget('5-2','C','BC',10).state,'C 点制空不足');
  assert.equal(readTarget('5-2','C','BC',315).state,'全程空优');
  assert.equal(readTarget('5-2','C','BC',1200).state,'全程空确');
  assert.equal(readTarget('1-6','N','AEGFBN',10).state,'道中制空不足');
  const resource=readTarget('2-1','R2','CEH',10);
  assert.equal(resource.state,'H 点制空不足');assert.match(resource.detail,/抵达终点/);
  assert.doesNotMatch(resource.detail,/抵达 Boss/);
  assert.equal(readTarget('5-5','P','BKPSP',10).state,'P 点制空不足');
});

test('Boss and non-Boss air warnings localize on both the card and the cached tooltip',()=>{
  const previous=i18n.getLocale(),states=['Boss 制空不足','道中制空不足','C 点制空不足','Q1 点空优临界','Boss 空优','Boss 空确'];
  try{
    for(const [locale,expected] of [['zh-CN',states],
      ['zh-TW',['Boss 制空不足','道中制空不足','C 點制空不足','Q1 點空優臨界','Boss 空優','Boss 空確']],
      ['ja-JP',['ボス制空値不足','道中制空値不足','Cマス制空値不足','Q1マス航空優勢の境界','ボス航空優勢以上','ボス制空権確保']]]){
      i18n.setLocale(locale);
      for(const [i,state] of states.entries()){
        assert.equal(display.airState(state),expected[i]);
        assert(display.title(air({},null,{state})).includes(expected[i]));
      }
    }
  }finally{i18n.setLocale(previous);}
});

test('the localized air tooltip omits odds and sample counts',()=>{
  const result=read('5-5','BKPS',315),tip=air({},null,result),previous=i18n.getLocale();
  try{
    for(const [locale,label] of [['zh-CN','Boss 可能空优'],['zh-TW','Boss 可能空優'],['ja-JP','ボス優勢の可能性あり']]){
      i18n.setLocale(locale);
      assert(display.title(tip).includes(label));assert.doesNotMatch(display.title(tip)+display.notes(tip).join(''),/%|KCNav/);
    }
  }finally{i18n.setLocale(previous);}
});
