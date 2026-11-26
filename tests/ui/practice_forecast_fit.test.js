'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {listen}=require('../../src/ui/practice/forecast_fit');

function fixture({spare=180,growth=100,forecastSlack=0,opponentSlack=0}={}){
  let frame,timer,resize,click,removed=0,hasDetail=true;const preference={manual:false,auto:false},calls=[];
  const detail={open:false},forecast={clientHeight:50+forecastSlack,scrollHeight:50+forecastSlack,getBoundingClientRect:()=>({bottom:500,height:50+forecastSlack,width:450}),
    querySelector:()=>hasDetail?detail:null,cloneNode:()=>{const d={open:false};let measuring=false;return {style:{},querySelector:()=>d,
      setAttribute:name=>{if(name==='data-forecast-measure')measuring=true;},
      getBoundingClientRect:()=>({height:50+(d.open?(measuring?growth:growth+300):0)}),remove:()=>removed++};}};
  const opponents={clientHeight:300+opponentSlack,scrollHeight:300+opponentSlack,getBoundingClientRect:()=>({bottom:400,height:300+opponentSlack,width:450}),
    cloneNode:()=>({style:{},querySelector:()=>null,getBoundingClientRect:()=>({height:300}),remove:()=>removed++})},task={getBoundingClientRect:()=>({top:500+12+spare})};
  const win={requestAnimationFrame:fn=>(frame=fn,1),cancelAnimationFrame:()=>{frame=null;},
    setTimeout:fn=>(timer=fn,1),clearTimeout:()=>{timer=null;},getComputedStyle:()=>({rowGap:'12px'}),
    ResizeObserver:class{constructor(fn){resize=fn;}observe(){}disconnect(){}}};
  const node={ownerDocument:{defaultView:win},getClientRects:()=>[{}],hasAttribute:()=>false,appendChild(){},
    querySelector:s=>s==='.paa-practice-forecast-section'?forecast:s==='.paa-practice-opponent-section'?opponents:s===':scope > .paa-quest-section'?task:null,
    addEventListener:(name,fn)=>{click=fn;},removeEventListener(){}};
  const stop=listen(node,preference,value=>{calls.push(value);detail.open=value;});
  return {forecast,opponents,detail,preference,calls,stop,flush:()=>{const fn=frame;frame=null;fn?.();},
    resize:()=>resize(),expire:()=>{const fn=timer;timer=null;fn?.();},setSpare:value=>{spare=value;},
    manual:()=>click({button:0,target:{closest:()=>({})}}),setDetail:value=>{hasDetail=value;},get removed(){return removed;}};
}
test('forecast opens only when it fits without clipping opponents and tasks',()=>{
  const h=fixture();h.flush();assert.deepEqual(h.calls,[true]);assert.equal(h.removed,2);
  h.setSpare(0);h.opponents.scrollHeight=360;h.resize();h.flush();h.expire();assert.deepEqual(h.calls,[true,false]);
  h.resize();h.flush();assert.deepEqual(h.calls,[true,false]);
  h.opponents.scrollHeight=300;h.setSpare(180);h.resize();h.flush();assert.deepEqual(h.calls,[true,false,true]);h.stop();
  const tight=fixture({spare:80});tight.flush();assert.deepEqual(tight.calls,[]);tight.stop();
});
test('forecast opens only when its allocated panel fits the chart',()=>{
  const h=fixture({spare:0,forecastSlack:130,opponentSlack:0});h.flush();assert.deepEqual(h.calls,[true]);h.stop();
  const tight=fixture({spare:0,forecastSlack:50,opponentSlack:100});tight.flush();assert.deepEqual(tight.calls,[]);tight.stop();
});
test('a manual forecast choice is not overridden on resize',()=>{
  const h=fixture();h.flush();assert.equal(h.detail.open,true);h.manual();h.detail.open=false;
  h.resize();h.flush();h.expire();assert.deepEqual(h.calls,[true]);assert.equal(h.preference.manual,true);h.stop();
});
test('forecast data can disappear and later return without locking the automatic state',()=>{
  const h=fixture();h.flush();assert.equal(h.detail.open,true);h.setDetail(false);h.resize();h.flush();
  assert.equal(h.preference.auto,false);h.detail.open=false;h.setDetail(true);h.resize();h.flush();
  assert.deepEqual(h.calls,[true,true]);h.stop();
});
