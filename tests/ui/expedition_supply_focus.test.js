'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const fixture=require('../helpers/workbench_fixture'),W=require('../../src/ui/workbench/workbench_model');
const {Controller}=require('../../src/application/controller');
const i18n=require('../../src/shared/i18n');

// Render the workbench and run its debounced validation against the real controller.
function harness(t){
  const hooks=[],timeouts=[],intervals=[];let index=0,changed=false,pending=[],tree;
  t.mock.method(global,'setTimeout',(fn,ms)=>{const timer={fn,ms,active:true};timeouts.push(timer);return timer;});
  t.mock.method(global,'clearTimeout',timer=>{if(timer)timer.active=false;});
  t.mock.method(global,'setInterval',(fn,ms)=>{const timer={fn,ms,active:true};intervals.push(timer);return timer;});
  t.mock.method(global,'clearInterval',timer=>{if(timer)timer.active=false;});
  const React={createElement:(type,props,...children)=>({type,props:props||{},children:children.flat()}),
    useState(initial){const i=index++;if(!(i in hooks))hooks[i]={value:typeof initial==='function'?initial():initial};return [hooks[i].value,value=>{const next=typeof value==='function'?value(hooks[i].value):value;if(!Object.is(next,hooks[i].value)){hooks[i].value=next;changed=true;}}];},
    useRef(initial){const i=index++;return hooks[i]||(hooks[i]={current:initial});},
    useEffect(fn,deps){const i=index++,previous=hooks[i];if(!previous||deps.some((value,j)=>!Object.is(value,previous.deps[j])))pending.push(()=>{previous?.cleanup?.();hooks[i]={deps,cleanup:fn()};});}};
  const store=fixture();store.info.ships[1].api_fuel=0;
  const controller=new Controller({getStore:()=>store});
  const service={getRecommendationFilters:()=>({}),createSnapshot:()=>({snapshotId:'readonly'}),listExpeditions:()=>({missions:[]}),preview:(...args)=>controller.preview(...args)};
  const Component=require('../../src/ui/workbench/workbench')(React,{getStore:()=>store,getController:()=>service});
  const names=[...String(Component).split('React.useRef')[0].matchAll(/\[\s*(\w+)\s*,\s*\w+\s*\]\s*=\s*React\.useState\(/g)].map(m=>m[1]);
  const render=()=>{for(let turn=0;turn<20;turn++){changed=false;index=0;pending=[];tree=Component({kind:'expedition',busy:false,hidden:false});for(const effect of pending)effect();if(!changed)return tree;}throw Error('Render did not settle');};
  const set=(name,value)=>{const i=names.indexOf(name);assert(i>=0,name);hooks[i].value=value;};
  const get=name=>{const i=names.indexOf(name);assert(i>=0,name);return hooks[i].value;};
  const flush=()=>{const active=timeouts.filter(timer=>timer.active&&timer.ms===80);for(const timer of active){timer.active=false;timer.fn();}render();return active.length;};
  const poll=()=>{const timer=intervals.find(timer=>timer.active&&String(timer.fn).includes('const next=getStore()'));assert(timer,'workbench observation timer');timer.fn();render();};
  t.after(()=>{for(const hook of hooks)hook?.cleanup?.();i18n.setLocale('zh-CN');});
  render();set('slots',[1,2,3,4].map(id=>W.entry(store,id)).concat([null,null]));set('questFocusOpen',true);render();assert.equal(flush(),1);
  return {store,render,set,get,flush,poll,get tree(){return tree;}};
}
const find=(node,predicate)=>node&&typeof node==='object'&&(predicate(node)?node:(node.children||[]).map(child=>find(child,predicate)).find(Boolean));
const focusRow=h=>find(h.tree,n=>n.props['data-quest-focus-key']==='requirements');
function assertFocus(h,value,tone,ready){
  const row=focusRow(h);assert(row,'departure conditions focus row');
  const wrapper=find(h.tree,n=>n.props.className==='paa-quest-focus-rows');assert.equal(wrapper.props['aria-hidden'],false);
  const status=row.children[1];assert.equal(status.props['data-tone'],tone);
  const content=status.children[0],icon=content.children[0];
  assert.equal(content.children[1].children[0],value);
  assert.equal(icon.props.className,'paa-exp-ready-icon');assert.equal(icon.props.stroke,'currentColor');
  assert.equal(icon.props['aria-hidden'],true);
  assert.equal(icon.children[0].type,ready?'circle':'path');
  assert.equal(icon.children[1].props.d,ready?'m5 8 2 2 4-4':'M8 6v4m0 2v.1');
  assert(row.props['aria-label'].includes(value));
}

test('expedition task focus distinguishes supply-only, mixed shortfalls and observed supply in every locale',t=>{
  const h=harness(t),report=()=>h.get('report').expedition;
  const missing=()=>report().checks.filter(check=>check.sat===false);
  assert.equal(report().eligible,false);assert.deepEqual(missing().map(check=>check.type),['resupply']);
  const languages=[['zh-CN','补给后 · 全部满足','全部满足'],['ja-JP','補給後 · すべて達成','すべて達成'],['zh-TW','補給後 · 全部滿足','全部滿足']];
  for(const [locale,supply] of languages){i18n.setLocale(locale);h.render();assertFocus(h,supply,'good',true);}
  i18n.setLocale('zh-CN');
  const slots=h.get('slots').slice();slots[1]=slots[2]=slots[3]=null;h.set('slots',slots);h.render();assert.equal(h.flush(),1);
  assert(missing().some(check=>check.type==='resupply'));assert(missing().some(check=>check.type!=='resupply'));
  const visibleMissing=missing().filter(check=>check.type!=='resupply');
  assertFocus(h,`${visibleMissing.length} 项待调整`,'warning',false);
  h.set('slots',[1,2,3,4].map(id=>W.entry(h.store,id)).concat([null,null]));h.render();assert.equal(h.flush(),1);
  h.store.info.ships[1].api_fuel=h.store.const.$ships[1].api_fuel_max;h.poll();assert.equal(h.flush(),1);
  assert.equal(report().eligible,true);assert.deepEqual(missing(),[]);
  for(const [locale,,ready] of languages){i18n.setLocale(locale);h.render();assertFocus(h,ready,'good',true);}
  const css=require('../../src/ui/components/quest_section_styles');
  assert.match(css,/data-tone=good[^}]*var\(--paa-good\)/);
});

test('unknown departure conditions after a supply shortfall stay pending instead of ready or counted',t=>{
  const h=harness(t),original=h.get('report');
  assert.equal(original.expedition.eligible,false);
  assert.deepEqual(original.expedition.checks.filter(c=>c.sat===false).map(c=>c.type),['resupply']);
  const cases=[['zh-CN','待核对','1 项待调整'],['ja-JP','要確認','1件の調整が必要'],['zh-TW','待核對','1 項待調整']];
  for(const sat of [undefined,null]){
    const unknown={type:'shipCount',left:1,right:2,sat};
    const report={...original,expedition:{...original.expedition,checks:[...original.expedition.checks,unknown]}};
    h.set('report',report);
    for(const [locale,pending] of cases){i18n.setLocale(locale);h.render();assertFocus(h,pending,'warning',false);}
    // Unknowns are not counted even when another non-supply condition actually fails.
    h.set('report',{...report,expedition:{...report.expedition,checks:[...report.expedition.checks,{type:'flagshipLevel',left:1,right:2,sat:false}]}});
    for(const [locale,,oneFailure] of cases){i18n.setLocale(locale);h.render();assertFocus(h,oneFailure,'warning',false);}
  }
});
