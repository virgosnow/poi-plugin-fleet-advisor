'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {classifySnapshot,isSnapshotAllowed,sameIdentity}=require('../../tools/dev/poi-hot-reload.cjs');
const documentIdentity={documentId:123,frameId:'frame'};

test('document identification is independent of the scene and game input guards',()=>{
  for(const observation of [
    {},{valid:true,blocked:false,scene:'home'},
    {scene:'quest'},{scene:'battle',blocked:true},
    {scene:'organization',organization:{phase:'picker'}},
    {scene:'equipment',equipment:{phase:'confirm'}},
    {scene:'supply',supply:{viewMode:1}},
    {valid:false,scene:'unknown',reason:'Port scene unavailable'},
    {valid:false,blocked:true,reason:'Game transition or input guard active'},
    {valid:false,blocked:false,reason:'Home controls hidden or transitioning'},
    {valid:false,blocked:true,reason:'Unrecognized modal covers the game controls'},
    {valid:false,blocked:true,interruption:'expedition-return'},
  ]){
    const value={...documentIdentity,...observation};
    assert.equal(classifySnapshot(value).classification,'identified');
    assert.equal(isSnapshotAllowed(value),true);
  }
});

test('neither a recognized scene nor user confirmation can supply missing document identity',()=>{
  const home={...documentIdentity,version:1,valid:true,blocked:false,scene:'home'};
  for(const value of [null,{},[],{valid:false,blocked:true,reason:'Game renderer unavailable in game frames'},
    ...[undefined,null,'','  ',123].map(frameId=>({...home,frameId})),
    ...[undefined,null,'123',NaN,Infinity,0,-1].map(documentId=>({...home,documentId}))]){
    assert.equal(classifySnapshot(value).classification,'unknown');
    assert.equal(isSnapshotAllowed(value),false);
    assert.equal(isSnapshotAllowed(value,{userConfirmed:true}),false);
  }
});

test('identity requires the same target, URL and reader documentId',()=>{
  const before={id:'webview-1',url:'https://example.test/',frameId:'frame-1',documentId:123};
  assert.equal(sameIdentity(before,{...before}),true);
  for(const other of [null,{}, {...before,id:'webview-2'}, {...before,url:'https://example.test/other'},
    {...before,documentId:124},{...before,frameId:'frame-2'},{...before,frameId:undefined},{...before,documentId:undefined},{...before,documentId:NaN},{...before,id:''}])
    assert.equal(sameIdentity(before,other),false);
  for(const missing of [{},{...before,id:' '},{...before,url:' '},{...before,frameId:''},{...before,documentId:0}])
    assert.equal(sameIdentity(missing,{...missing}),false);
});
