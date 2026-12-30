'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {guideSeeds,specialFleetSeeds}=require('../../src/recommendation/strategies');
const {hasDuplicateShipFamily,idsKey}=require('../../src/recommendation/context');

function context(types,fixed=[]){
  const roster=types.map((stype,i)=>({id:i+1,stype,power:100-i,level:90-i,
    master:{api_stype:stype,api_name:`ship${i}`},ship:{api_ship_id:i+1,api_karyoku:[90-i]}}));
  return {roster,fixed,byId:new Map(roster.map(row=>[row.id,row]))};
}
const counts=(seeds,type)=>seeds.map(rows=>rows.filter(row=>row.stype===type).length).sort((a,b)=>a-b);
function check(ctx,templates,limit=2){
  const seeds=guideSeeds(ctx,{templates},limit);
  assert.equal(new Set(seeds.map(idsKey)).size,seeds.length);
  for(const rows of seeds){
    assert.deepEqual(rows.slice(0,ctx.fixed.length).map(row=>row.id),ctx.fixed);
    assert(!hasDuplicateShipFamily(rows));
  }
  return seeds;
}

test('named presets still seed a lower-ranked carrier without replacing a fixed ship or using an excluded one',()=>{
  const guide=require('../../data/normal_route_guides.json').maps['5-2'].routes.find(r=>r.id==='5-2-shouhou');
  const ctx=context([7,3,3,3,5,6,7],[2]);
  ctx.byId.get(7).name='祥鳳改';
  const seeds=guideSeeds(ctx,guide,1);
  assert(seeds.some(rows=>rows.some(row=>row.id===7)));
  assert(seeds.every(rows=>rows[0].id===2&&!hasDuplicateShipFamily(rows)));
  assert.deepEqual(ctx.fixed,[2]);
  for(const restricted of [{...ctx,fixed:[1]},{...ctx,roster:ctx.roster.slice(0,-1)}]){
    const alternatives=guideSeeds(restricted,guide,1);
    assert(alternatives.length);
    assert(alternatives.every(rows=>!rows.some(row=>row.id===7)));
  }
});

test('single, double and larger CA/CAV groups fill each count once in either ranking direction',()=>{
  for(const n of [1,2,3,5])for(const strong of [5,6]){
    const ctx=context([2,...Array(n).fill(strong),...Array(n).fill(11-strong)]);
    const template=[[2],...Array(n).fill([5,6])];
    const seeds=check(ctx,[template]);
    assert.deepEqual(counts(seeds,6),Array.from({length:n+1},(_,i)=>i));
    assert(seeds[0].slice(1).every(row=>row.stype===strong));
    assert(seeds.every(rows=>rows[0].id===1));
  }
});

test('original sorter and template seeds precede supplements, including both explicit 4-5 CAV pairs',()=>{
  for(const escort of [2,3]){
    const ctx=context([8,11,11,5,5,escort,6,6,5]);
    ctx.byId.get(9).ship.api_karyoku=[150];
    const template=pair=>[[8,9],[11,18],[11,18],pair,pair,[escort]];
    const seeds=check(ctx,[template([6]),template([5,6])]);
    assert.deepEqual(seeds.map(idsKey),['1,2,3,7,8,6','1,2,3,4,5,6','1,2,3,9,4,6','1,2,3,4,7,6']);
  }
});

test('fixed cruisers consume slots and exclude their other remodels; no CAV means no invented pair',()=>{
  const ctx=context([5,6,6,5,5,2],[6,1]);
  ctx.byId.get(1).master.api_yomi=ctx.byId.get(2).master.api_yomi='same';
  const slots=[[2],[5,6],[5,6],[5,6]];
  assert.deepEqual(check(ctx,[slots]).map(idsKey),['6,1,3,4','6,1,4,5']);
  assert.deepEqual(check(context([2,5,5,5]),[slots]).map(idsKey),['1,2,3,4']);
  assert.deepEqual(check(context([2,5,5]),[slots]),[]);
  assert.deepEqual(check(context([2,5,6,6],[4,3,1,2]),[slots]).map(idsKey),['4,3,1,2']);
});

test('CLT/CA/CAV coverage is marginal, not a product, even when CLTs outrank both heavy types',()=>{
  const ctx=context([4,4,4,5,5,5,6,6,6]);
  const seeds=check(ctx,[[[4,5,6],[4,5,6],[4,5,6]]]);
  for(const type of [4,5,6])assert.deepEqual([...new Set(counts(seeds,type))],[0,1,2,3]);
  assert(seeds.length<=7);
  assert.deepEqual(check(context([4,5]),[[[4,5,6]]]).map(idsKey),['1','2']);
});

test('CL cruiser groups cover every allowed subset and group reordered slots without a product',()=>{
  const options=[4,5,6,21];
  for(let mask=1;mask<16;mask++){
    const types=[3,...options.filter((_,i)=>mask&(1<<i))];
    const slots=[[9],types,[...types].reverse()];
    for(const ranking of [types,[...types].reverse()]){
      const seeds=check(context([9,...ranking.flatMap(type=>[type,type])]),[slots]);
      assert.equal(idsKey(seeds[0]),'1,2,3');
      assert(seeds.every(rows=>rows[0].id===1));
      for(const type of types)assert.deepEqual([...new Set(counts(seeds,type))],[0,1,2]);
      assert(seeds.length<=1+2*(types.length-1));
    }
  }
});

test('wide supplements follow all ranked seeds and skip counts covered by explicit templates',()=>{
  const ctx=context([5,3,6,4,21]);
  ctx.byId.get(4).ship.api_karyoku=[150];
  const seeds=check(ctx,[[[3,4,5,6,21]],[[21]]]);
  assert.deepEqual(seeds.map(idsKey),['1','4','5','3','2']);
});

test('fixed CL consumes a wide slot and excludes its other remodels',()=>{
  const ctx=context([3,4,5,6,21,3,2],[7,1]);
  ctx.byId.get(1).master.api_yomi=ctx.byId.get(2).master.api_yomi='same';
  const slots=[[3,4,5,6,21],[2],[3,4,5,6,21]];
  const seeds=check(ctx,[slots]);
  assert.deepEqual(seeds.map(rows=>rows[2].id).sort(),[3,4,5,6]);
});

test('unrelated free slots and other cruiser sets do not expand',()=>{
  for(const slot of [[2,3,4,5,6],[3,5,6,7],[3,16,21],[4,5],[4,6],[5,6,21],[4,5,6,21]])
    assert.deepEqual(check(context(slot),[[slot]]).map(idsKey),['1']);
});

test('overlapping cruiser groups expand independently without moving other roles',()=>{
  const ctx=context([4,5,5,5,6,6,6,3,2]);
  const strict=[[5],[6],[3,5,6],[3,4,5,6],[2,3,4,5,6]];
  const wide=check(ctx,[strict],1).map(idsKey);
  assert.equal(wide[0],'2,5,3,1,4');
  assert.deepEqual(wide.slice(1).sort(),['2,5,3,6,4','2,5,3,8,4','2,5,6,1,4','2,5,8,1,4']);
  const mixed=[[5,6],[2],[4,5,6],[5,6]];
  const seeds=check(ctx,[mixed]);
  assert.equal(seeds.length,5);
  for(const rows of seeds){
    assert.equal(rows[1].stype,2);
    assert(rows[2].stype===4||rows[0].stype===5&&rows[3].stype===5);
  }
});

test('special-attack candidates respect locked positions and keep later original templates first',()=>{
  const ctx=context([9,5,5,6,6,2,2,3,11]);
  ctx.byId.get(1).master.api_name='Nelson改';
  const policies=[{templates:[[[9],[5,6],[5,6],[2],[2],[11]],[[9],[5,6],[3],[2],[2],[11]]]}];
  const held=[null,{id:9,pin:true},null,null,null,{id:7,keep:{0:true}}];
  const seeds=specialFleetSeeds(ctx,policies,held,false);
  assert.equal(seeds.length,5);
  assert(seeds[1].some(row=>row.stype===3));
  for(const rows of seeds)assert.deepEqual([rows[0].id,rows[1].id,rows[5].id],[1,9,7]);
  assert.deepEqual(specialFleetSeeds(ctx,policies,[{id:9,pin:true}],false),[]);
});
