'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {BattleEvents}=require('../../src/infrastructure/sync/battle_events');

function fixture(){
  const log=new BattleEvents({now:()=>1000}),store={};
  const send=(api,body={},time,postBody)=>log.observe({path:'/kcsapi/api_req_'+api,body,time,postBody},store);
  const start=()=>send('map/start',{api_no:3},1,'api_deck_id=2&api_maparea_id=6&api_mapinfo_no=5&api_token=secret');
  return {log,store,send,start,items:()=>log.query().items};
}

test('sortie keeps chronological whitelisted summaries and deduplicates results per node',()=>{
  const {log,send,store,start,items}=fixture();
  start();start();send('sortie/battle?ignore=secret',{api_result:0});
  send('sortie/battle',{api_f_nowhps:[30],api_token:'secret'},2);
  send('battle_midnight/battle',{},3);
  store.battle={result:{valid:true,map:65,mapCell:3,time:2,rank:'S',deckInitHp:[30,0],deckHp:[27,0],enemy:'secret'}};
  const result={api_result:1,api_data:{api_win_rank:'S',api_mvp:3,api_get_ship:{api_ship_id:91,api_ship_name:'secret'}}};
  send('sortie/battleresult',result);send('sortie/battleresult',result);
  send('map/next',{api_no:4});send('sortie/ld_airbattle',{},4);send('sortie/battleresult',result);
  for(let i=0;i<2;i++)log.observe({path:'/kcsapi/api_port/port',body:{api_basic:{api_member_id:'secret'}}},store);
  const rows=items();
  assert.deepEqual(rows.map(row=>row.type),['sortie_start','node','day','night','result','node','day','result','return']);
  assert(rows.every((row,i)=>row.runId===1&&row.seq===i+1&&row.area==='6-5'&&row.fleet===2&&!row.partial));
  assert.equal(rows[4].observedAt,'1970-01-01T00:00:01.000Z');assert.equal(rows[4].mvp,3);assert.equal(rows[4].dropShipId,91);
  assert.deepEqual(rows[4].damage,{source:'poi_simulation',ships:[{position:1,before:30,after:27}]});
  assert.equal(rows[6].battleType,'air_raid');assert.equal(rows[7].damage,null);
  assert.doesNotMatch(JSON.stringify(log),/secret|api_token|api_f_nowhps|api_member_id/);
});

test('stale simulated HP on the same node is excluded; distinguish combined and opening night battles',()=>{
  const {start,send,store,items}=fixture();start();
  store.battle={result:{valid:true,map:65,mapCell:3,time:12,rank:'A',deckInitHp:[50],deckHp:[40]}};
  send('combined_battle/sp_midnight',{},21);
  send('combined_battle/battleresult',{api_win_rank:'A',api_mvp:4,api_mvp_combined:2});
  send('map/next',{api_no:5});send('combined_battle/each_battle_water');send('combined_battle/midnight_battle');
  const rows=items();assert.equal(rows[2].battleType,'opening_night');assert.equal(rows[2].partial,false);
  assert.equal(rows[3].escortMvp,2);assert.equal(rows[3].damage,null);
  assert.deepEqual(rows.slice(-2).map(row=>[row.type,row.combined]),[['day',true],['night',true]]);
});

test('practice is separate, no sortie drop or return, other game activity is ignored',()=>{
  const {log,send,items}=fixture();
  send('practice/get_enemyinfo');send('practice/battle',{},10,{api_deck_id:'3'});send('practice/battle',{},10,{api_deck_id:'3'});
  send('practice/midnight_battle');send('practice/battle_result',{api_win_rank:'B',api_get_ship:{api_ship_id:1}});
  log.observe({path:'/kcsapi/api_port/port',body:{}});
  const rows=items();assert.deepEqual(rows.map(row=>row.type),['day','night','result']);
  assert(rows.every(row=>row.mode==='practice'&&row.fleet===3&&row.node===null&&row.area===null));
  assert.equal(rows[2].dropShipId,null);assert.equal(rows[2].rank,'B');
});

test('late attachment does not invent prior phases or use invalid fields',()=>{
  const {store,send,items}=fixture();store.sortie={sortieMapId:65,currentNode:7};
  send('sortie/battleresult',{api_win_rank:'secret',api_mvp:99});
  const [row]=items();assert.equal(items().length,1);assert.equal(row.partial,true);
  assert.equal(row.area,'6-5');assert.equal(row.node,7);assert.equal(row.rank,null);assert.equal(row.mvp,null);
});

test('cursor survives idle polls; explicit gap after retention overflow and reset',()=>{
  const {log,send}=fixture(),empty=log.query();
  assert.deepEqual(log.query({cursor:empty.nextCursor}),empty);
  for(let i=1;i<=5000;i++)send('map/next',{api_no:i});
  assert.equal(log.query({cursor:empty.nextCursor}).truncated,false);
  const boundary=log.query({cursor:empty.nextCursor,limit:3}).nextCursor;
  for(let i=5001;i<=5003;i++)send('map/next',{api_no:i});
  assert.equal(log.query({cursor:boundary}).gap,null);
  const latest=log.query();assert.equal(latest.items.length,20);assert.equal(latest.items[0].seq,4984);
  assert.deepEqual(latest.items.map(row=>row.node),Array.from({length:20},(_,i)=>4984+i));
  assert.equal(latest.truncated,true);assert.equal(latest.gap,null);
  const first=log.query({cursor:empty.nextCursor,limit:100});
  assert.equal(first.gap,'history_truncated');assert.equal(first.items[0].seq,4);assert.equal(first.hasMore,true);
  const next=log.query({cursor:first.nextCursor,limit:1});assert.equal(next.items[0].seq,104);assert.equal(next.gap,null);
  assert.throws(()=>log.query({cursor:'bad'}),{code:'INVALID_CURSOR'});
  assert.throws(()=>log.query({cursor:latest.nextCursor.replace(/:5003$/,':5004')}),{code:'INVALID_CURSOR'});
  for(let i=5004;i<=15031;i++)send('map/next',{api_no:i});
  assert.equal(log.rows.length,5000);
  let cursor=latest.nextCursor,expected=10032;
  do{
    const page=log.query({cursor,limit:93});
    assert.equal(page.gap,expected===10032?'history_truncated':null);
    for(const event of page.items)assert.equal(event.node,expected++);
    cursor=page.nextCursor;
    if(!page.hasMore)break;
    assert.equal(page.items.length,93);
  }while(expected<=15031);
  assert.equal(expected,15032);assert.deepEqual(log.query({cursor}).items,[]);
  assert.throws(()=>log.query({limit:101}),{code:'INVALID_QUERY'});
  log.reset();send('practice/battle');const resumed=log.query({cursor:latest.nextCursor});
  assert.equal(resumed.gap,'session_reset');assert.equal(resumed.truncated,false);assert.deepEqual(resumed.items.map(row=>row.seq),[1]);
});

function legacy(seq){
  const {now,stream}=new BattleEvents(),length=Math.min(seq,500);
  const rows=Array.from({length},(_,i)=>({seq:seq-length+i+1,type:'node',node:seq-length+i+1}));
  return {now,stream,seq,rows,run:null};
}

test('legacy handoff copies the active run and summaries without replaying events or changing the clock',()=>{
  const {log,send,start}=fixture();start();send('sortie/battle',{},42);
  const {now,stream,seq,rows,run}=log,old=Object.freeze({now,stream,seq,rows:Object.freeze(rows),run:Object.freeze(run)});
  const before=log.query(),migrated=BattleEvents.fromLegacy(old);
  assert(migrated instanceof BattleEvents);assert.equal(migrated.now,now);
  assert.notEqual(migrated.run,run);assert.deepEqual(migrated.run,run);
  assert.notEqual(migrated.rows,rows);assert.notEqual(migrated.rows[0],rows[0]);
  assert.deepEqual(migrated.query(),before);
  migrated.observe({path:'/kcsapi/api_req_sortie/battle',body:{},time:42});
  migrated.observe({path:'/kcsapi/api_req_sortie/battleresult',body:{api_win_rank:'S'}},
    {battle:{result:{valid:true,map:65,mapCell:3,time:42,rank:'S',deckInitHp:[30],deckHp:[24]}}});
  const page=migrated.query({cursor:before.nextCursor});
  assert.equal(page.items.length,1);assert.equal(page.gap,null);assert.equal(page.observationErrors,0);
  const [result]=page.items;
  assert.equal(result.seq,seq+1);assert.equal(result.runId,1);assert.equal(result.partial,false);
  assert.equal(result.observedAt,'1970-01-01T00:00:01.000Z');assert.equal(result.damage.ships[0].after,24);
  assert.equal(run.finished,false);assert.deepEqual(log.query(),before);
});

test('legacy history grows densely from the retained suffix and pages across repeated wraps',()=>{
  for(const seq of [0,500,777,10213]){
    const old=legacy(seq),log=BattleEvents.fromLegacy(old),offset=seq-old.rows.length;
    const cursor=n=>`${old.stream}:${n}`;
    assert.deepEqual(log.query().items,old.rows.slice(-20));
    assert.equal(log.query().nextCursor,cursor(seq));
    assert.deepEqual(log.query({cursor:cursor(seq)}).items,[]);
    assert.throws(()=>log.query({cursor:cursor(seq+1)}),{code:'INVALID_CURSOR'});
    for(const added of [0,1,4500,4501,9712]){
      const end=seq+added,first=Math.max(offset,end-5000);
      for(let i=log.seq+1;i<=end;i++)log.observe({path:'/kcsapi/api_req_map/next',body:{api_no:i}});
      assert.equal(log.rows.length,end-first);assert.equal(log.query().truncated,first>0);
      assert.equal(log.query({cursor:cursor(first)}).gap,null);
      if(added){
        const resumed=log.query({cursor:cursor(seq),limit:1});
        assert.equal(resumed.gap,seq<first?'history_truncated':null);
        assert.equal(resumed.items[0].seq,Math.max(first,seq)+1);
      }
      let next=cursor(0),expected=first;
      do{
        const page=log.query({cursor:next,limit:93});
        assert.equal(page.gap,expected===first&&first>0?'history_truncated':null);
        assert.equal(page.items.length,Math.min(93,end-expected));
        for(const row of page.items){assert.equal(row.seq,++expected);assert.equal(row.node,expected);}
        assert.equal(page.nextCursor,cursor(expected));assert.equal(page.hasMore,expected<end);
        next=page.nextCursor;
      }while(expected<end);
    }
    assert.deepEqual(old.rows,legacy(seq).rows);
    log.reset();log.observe({path:'/kcsapi/api_req_practice/battle',body:{}});
    const reset=log.query({cursor:cursor(seq)});
    assert.equal(reset.gap,'session_reset');assert.equal(reset.truncated,false);assert.equal(reset.items[0].seq,1);
  }
});

test('legacy handoff rejects mismatched capacity, holes, sequence errors and invalid fields',()=>{
  const old=legacy(502),rows=old.rows.slice();delete rows[200];
  assert.throws(()=>BattleEvents.fromLegacy(null),/Incompatible legacy battle/);
  for(const patch of [
    {now:0},{stream:1},{stream:'invalid'},{seq:-1},{seq:'502'},{seq:502.5},{seq:2**53},
    {run:[]},{run:false},{run:undefined},{rows:null},{rows:[]},{rows:old.rows.slice(1)},
    {rows:[{seq:2},...old.rows]},{rows},{rows:[null,...old.rows.slice(1)]},
    {rows:[{seq:'3'},...old.rows.slice(1)]},{rows:old.rows.with(300,old.rows[301])},
    {rows:old.rows.with(-1,{seq:503})},{seq:2,rows:[{seq:2}]}
  ])assert.throws(()=>BattleEvents.fromLegacy({...old,...patch}),/Incompatible legacy battle/);
});

test('schema 3 prototype adoption needs no new fields, even for an already wrapped ring',()=>{
  const {log,send}=fixture();
  for(let i=1;i<=5023;i++)send('map/next',{api_no:i});
  const {now,stream,seq,rows,run,observationErrors}=log;
  const adopted=Object.setPrototypeOf({now,stream,seq,rows,run,observationErrors},BattleEvents.prototype);
  assert.deepEqual(adopted.query({limit:50}),log.query({limit:50}));
  const cursor=adopted.query().nextCursor;
  adopted.observe({path:'/kcsapi/api_req_map/next',body:{api_no:5024}});
  assert.deepEqual(adopted.query({cursor}).items.map(row=>row.node),[5024]);
  const page=adopted.query({cursor:`${stream}:23`});
  assert.equal(page.gap,'history_truncated');assert.equal(page.items[0].seq,25);
});
