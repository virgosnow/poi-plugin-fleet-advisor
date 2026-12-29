'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const i18n=require('../../src/shared/i18n');
const render=require('../../src/ui/components/combat_balance');
const {compare}=require('../../src/domain/combat/combat_balance');
const h=(type,props,...children)=>({type,props:props||{},children:children.flat()});
const text=node=>node==null?'':typeof node==='string'||typeof node==='number'?String(node):
  typeof node==='object'?(node.children||[]).map(text).join(''):'';

test('battle tier translation does not change the rank, source label or color identifier',()=>{
  const assessment={status:'ready',balance:compare(2,1)},before=JSON.stringify(assessment);
  try{
    i18n.setLocale('ja-JP');let tier=render.renderTier(h,assessment),bar=render(h,assessment);
    assert.equal(tier.props['data-tier'],'明显优势');assert.equal(tier.children[1],'優勢');
    assert.match(bar.props['aria-label'],/勝率や通過率ではありません/);
    assert.equal(bar.children[1].children[0].props.style.width,`${2/3*100}%`);
    i18n.setLocale('zh-TW');tier=render.renderTier(h,assessment);
    assert.equal(tier.props['data-tier'],'明显优势');assert.equal(tier.children[1],'明顯優勢');
    assert.equal(JSON.stringify(assessment),before);
  }finally{i18n.setLocale('zh-CN');}
});

test('battle details translate simulated rates and keep fractional loss and supply values',()=>{
  const assessment={diagnostics:{journeys:{samples:32,stoppedBeforeTarget:5},
    target:{visits:27,sVictories:15,flagshipSunk:18,includeNight:true,flagshipDamage:.4},
    representativePath:['B','D'],branchUncertain:true,
    supplyEstimates:[{strongChance:true,assumedBaseRate:true}],
    nodes:[{id:'B',visits:32,ownHpLoss:.125,enemyHpLoss:.4,severe:5,supplyBefore:{fuel:1,ammo:.8}}]}};
  const before=JSON.stringify(assessment);
  try{
    i18n.setLocale('ja-JP');const ja=text(render.renderDetails(h,assessment));
    for(const value of ['32 回','15.6%','40.0%','12.5%','80%'])assert(ja.includes(value),value);
    assert.match(ja,/到達後S勝率（夜戦含む）55.6%/);
    assert.match(ja,/敵損失大破率B満\/80%/);
    assert.equal(i18n.t('combat.point',{node:'A2'}),'A2');
    const day={diagnostics:{...assessment.diagnostics,target:{visits:27,sVictories:15}}};
    assert.match(text(render.renderDetails(h,day)),/到達後S勝率55.6%/);
    assert.match(ja,/目標マス到達率—/);assert.match(ja,/総資源消費量—/);
    assert.doesNotMatch(ja,/敵旗艦|道中大破撤退/);
    assert.match(ja,/各マスの戦況/);
    assert.doesNotMatch(ja,/10%|30%|B→D|目標戦後の味方大破/);
    i18n.setLocale('zh-TW');const tw=text(render.renderDetails(h,assessment));
    assert.match(tw,/抵達目標點後 S 勝率（含夜戰）55.6%/);assert.match(tw,/目標點抵達率—/);
    assert.match(tw,/綜合資源消耗—/);
    assert.doesNotMatch(tw,/敵旗艦|道中大破撤退/);
    assert.match(tw,/逐點戰況/);
    assert.match(tw,/敵方損失大破率B 點/);
    assert.equal(i18n.t('combat.point',{node:'B'}),'B 點');
    assert.doesNotMatch(tw,/10%|30%|B→D|目標戰後我方大破/);
    assert.equal(JSON.stringify(assessment),before);
  }finally{i18n.setLocale('zh-CN');}
});

test('fleet destination localizes its fallback label but preserves provided labels and values',()=>{
  let index=0;const states=[];
  const React={createElement:h,useEffect(){},useRef(value){const i=index++;return states[i]||(states[i]={current:value});},
    useState(value){const i=index++;if(!(i in states))states[i]=typeof value==='function'?value():value;return [states[i],next=>{states[i]=typeof next==='function'?next(states[i]):next;}];}};
  const Picker=require('../../src/ui/components/fleet_target_picker')(React),calls=[];
  try{
    i18n.setLocale('ja-JP');index=0;let view=Picker({value:2,options:[],onChange:value=>calls.push(value)});
    assert.equal(view.children[1].children[0].props['aria-label'],'編入先艦隊');
    assert.equal(view.children[1].children[0].children[0].children[0],'第2艦隊');
    index=0;view=Picker({value:2,options:[{value:2,label:'ユーザー名'}],onChange:value=>calls.push(value)});
    assert.equal(view.children[1].children[0].children[0].children[0],'ユーザー名');
    assert.deepEqual(calls,[]);
  }finally{i18n.setLocale('zh-CN');}
});
