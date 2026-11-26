'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const i18n=require('../../src/shared/i18n');
require('../../src/ui/i18n/readability');
const {runningTime,remainingText,createExpeditionClock}=require('../../src/ui/expedition/expedition_clock');
const catalog=require('../../src/ui/i18n/expedition_practice');
i18n.registerCatalog('ja',catalog.ja);i18n.registerCatalog('zh-TW',catalog.zhTW);
const text=node=>typeof node==='string'||typeof node==='number'?String(node):(node?.children||[]).map(text).join('');

test('remaining time uses the running fleet and never invents a return',()=>{
  const fleets=[{api_mission:[0,1,0]},{api_mission:[1,5,61000]},{api_mission:[1,5,undefined]}];
  assert.deepEqual(runningTime({runningFleets:[2]},fleets),{number:2,end:61000});
  assert.deepEqual(runningTime({runningFleets:[3]},fleets),{number:3,end:NaN});
  assert.equal(runningTime({runningFleets:[]},fleets),null);
  assert.equal(remainingText(61000,1000),'剩余 00:01:00');
  assert.equal(remainingText(1000,2000),'等待归航');assert.equal(remainingText(NaN,2000),'时间待同步');
  try{i18n.setLocale('ja-JP');assert.equal(remainingText(61000,1000),'残り 00:01:00');
    i18n.setLocale('zh-TW');assert.equal(remainingText(61000,1000),'剩餘 00:01:00');}
  finally{i18n.setLocale('zh-CN');}
});
test('clock updates independently, pauses in hidden regions, and stops at arrival',t=>{
  t.mock.timers.enable({apis:['Date','setInterval'],now:1000});
  let state,effect,hidden=false;
  const React={createElement:(type,props,...children)=>({type,props:props||{},children:children.flat()}),
    useState:initial=>[state??(state=initial()),next=>{state=typeof next==='function'?next(state):next;}],
    useRef:()=>({current:{closest:()=>hidden?{}:null}}),useEffect:fn=>{effect=fn;}};
  const Clock=createExpeditionClock(React),props={running:{number:2,end:4000}};
  const ticking=Clock(props);
  assert.match(text(ticking),/剩余 00:00:03/);
  assert.equal(ticking.children[0].props.className,'paa-exp-countdown-icon');
  assert.equal(ticking.children[1].children[1].props.className,'paa-exp-countdown-value');
  assert.equal(ticking.children[1].children[1].children[0],'00:00:03');
  const compact=Clock({...props,compact:true});assert.equal(compact.children[0],null);
  assert.equal(compact.children[1].children[1].props.className,'paa-exp-countdown-value');
  const stop=effect();t.mock.timers.tick(1000);assert.match(text(Clock(props)),/剩余 00:00:02/);
  hidden=true;t.mock.timers.tick(3000);assert.equal(state,2000,'hidden page must not update');
  hidden=false;t.mock.timers.tick(1000);const arrivedClock=Clock(props);assert.match(text(arrivedClock),/等待归航/);
  assert.equal(typeof arrivedClock.children[1],'string','an arrived fleet does not show highlighted countdown digits');
  t.mock.timers.tick(2000);const arrived=state;t.mock.timers.tick(3000);assert.equal(state,arrived,'finished countdown does not rerender');
  stop();assert.equal(text(Clock({running:null})),'—');
});
