'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const render=require('../../src/ui/components/combat_balance');
const {compare}=require('../../src/domain/combat/combat_balance');
const h=(type,props,...children)=>({type,props:props||{},children:children.flat()});
const text=node=>node==null?'':typeof node==='object'?(node.children||[]).map(text).join(''):String(node);
test('paired Boss S follows the original row, with independent colors in all languages',()=>{
  const i18n=require('../../src/shared/i18n'),original=i18n.getLocale();
  const target={visits:20,sVictories:2,supportedSVictories:15,includeNight:true};
  const view=(mode='balanced',unsupportedArrival)=>render.renderDetails(h,{unsupportedArrival,sortieScore:{mode,outcome:.75},
    diagnostics:{journeys:{samples:32},target}}).children[0].children.filter(r=>r?.props.className==='paa-balance-summary-row');
  try{
    for(const [locale,label] of [['zh-CN','追加决战支援'],['ja-JP','決戦支援を追加'],['zh-TW','追加決戰支援']]){
      i18n.setLocale(locale);
      Object.assign(target,{flagshipSunk:12,supportedFlagshipSunk:17});
      const kill=view('kill');
      assert.equal(kill.length,4);
      assert.match(text(kill[1]),/(旗舰击沉率|旗艦撃沈率|旗艦擊沉率).*60\.0%$/);
      assert.equal(text(kill[2]),'└\t'+label+'85.0%');
      const rows=view();
      assert.equal(rows.length,4);assert.equal(text(rows[2]),'└\t'+label+'75.0%');
      assert.equal(rows[2].children[0].children[0].props['aria-hidden'],true);
      assert.equal(rows[1].children[1].props['data-tone'],'bad');
      assert.equal(rows[2].children[1].props['data-tone'],'accent');
      const both=view('kill',.375);
      assert.equal(both.length,5);
      assert.match(text(both[0]),/37\.5%$/);
      assert.equal(text(both[1]),'└\t'+(locale==='ja-JP'?'道中支援を追加':'追加道中支援')+'62.5%');
      assert.match(text(both[2]),/60\.0%$/);
      assert.equal(text(both[3]),'└\t'+label+'85.0%');
    }
    target.supportedSVictories=0;assert.match(text(view()[2]),/0\.0%$/);
    target.sVictories=14;target.supportedSVictories=18;
    assert.equal(view().length,4);assert.match(text(view()[1]),/70\.0%$/);assert.match(text(view()[2]),/90\.0%$/);
    delete target.supportedSVictories;assert.equal(view().length,3);
  }finally{i18n.setLocale(original);}
});
test('sparkle follows the applicable support row under each metric and uses its own colors',()=>{
  const i18n=require('../../src/shared/i18n'),original=i18n.getLocale();
  const sparkle={condition:55,arrival:.875,supportedFlagshipSunk:.375};
  const view=(road,mode='kill')=>render.renderDetails(h,{unsupportedArrival:road,sparkle,sortieScore:{mode},
    diagnostics:{journeys:{samples:32},target:{visits:16,flagshipSunk:2,supportedFlagshipSunk:4,sVictories:1,supportedSVictories:3}}})
    .children[0].children.filter(r=>r?.props.className==='paa-balance-summary-row');
  try{
    for(const [language,label] of [['zh-CN','刷闪后（士气>54）'],['ja-JP','キラ付け後（cond>54）'],['zh-TW','刷閃後（士氣>54）']]){
      i18n.setLocale(language);
      const rows=view(.25);
      assert.equal(rows.length,7);
      assert.match(text(rows[1]),/^├.*50\.0%$/);
      assert.equal(text(rows[2]),'└\t'+label+'87.5%');
      assert.equal(rows[2].children[1].props['data-tone'],'good');
      assert.match(text(rows[4]),/^├.*25\.0%$/);
      assert.equal(text(rows[5]),'└\t'+label+'37.5%');
      assert.equal(rows[5].children[1].props['data-tone'],'warning');
      assert.equal(text(view()[1]),text(rows[2]));
      assert.equal(view(undefined,'balanced').length,4);
    }
  }finally{i18n.setLocale(original);}
});
test('ready route uses a red blue comparison with the requested label',()=>{
  const v=render(h,{status:'ready',balance:compare(2,1),reasons:['对潜已计入']});
  assert.equal(v.props['data-tier'],'明显优势');assert.equal(v.props['data-tooltip'],undefined);
  const track=v.children[1];assert.equal(track.children[0].props.className,'paa-balance-blue');
  assert.equal(track.children[0].props.style.width,`${2/3*100}%`);
});
test('missing and partial inputs preserve an outline without implying a balance',()=>{
  for(const input of [null,{status:'partial'},{status:'ready',balance:{label:'势均力敌',blueShare:NaN}}]){
    const v=render(h,input);assert.equal(v.props.className,'paa-balance-pending');assert.equal(v.props.role,'status');
    assert.deepEqual([v.children[0].children[0].children[0],v.children[0].children[2].children[0]],['我方','敌方']);
    assert.equal(v.children[1].props.className,'paa-balance-track');assert.equal(v.children[1].props['data-pending'],true);
    assert.equal(v.children[1].props['aria-hidden'],true);assert.equal(v.children[1].children.length,0);
  }
});
test('bounded scenario reference keeps the accessible description without a hover tooltip',()=>{
  const v=render(h,{status:'estimated',balance:compare(2,1),reasons:['连续战损参考']});
  assert.equal(v.props['data-tier'],'明显优势');
  assert.equal(v.props['data-tooltip'],undefined);
  assert.match(v.props['aria-label'],/不代表胜率或通过率/);
});
test('each tier displays its icon and colored text without changing the comparison',()=>{
  for(const label of ['压倒性优势','明显优势','势均力敌','明显劣势','压倒性劣势']){
    const value={status:'estimated',balance:{label,blueShare:.4},reasons:['假设中间搭载']};
    const view=render(h,value),badge=render.renderTier(h,value);
    assert.equal(badge.props.className,'paa-balance-tier');
    assert.equal(badge.props['data-tier'],label);assert.equal(badge.props['data-tooltip'],undefined);
    assert.equal(badge.children[0].type,'svg');
    assert.equal(badge.children[0].props['aria-hidden'],true);
    assert(badge.children[0].children.every(child=>child.type==='path'));
    assert.equal(badge.children[1],label);
    assert.match(badge.props['aria-label'],new RegExp(label));
    assert.match(view.props['aria-label'],new RegExp(label));
    assert.deepEqual(view.children[0].children.map(child=>child.children[0]),['我方','敌方']);
    assert.equal(view.children[1].children[0].props.style.width,'40%');
  }
});
test('header does not retain a stale tier when the assessment is absent, pending or invalid',()=>{
  for(const input of [null,{status:'unselected'},{status:'empty'},{status:'pending'},
    {status:'unknown'},{status:'unreachable'}, {status:'estimated',balance:{label:'势均力敌',blueShare:NaN}}]){
    assert.equal(render.renderTier(h,input),null);
  }
});
test('balance animations honor reduced motion and track remains compact',()=>{
  const styles=require('../../src/ui/workbench/workbench_styles');
  assert.match(styles,/\.paa-balance-pending\{height:31px/);
  assert.match(styles,/\.paa-balance-labels\{[^}]*height:18px/);
  assert.match(styles,/\.paa-balance-track\{height:9px/);
  assert.match(styles,/@media\(prefers-reduced-motion:reduce\)\{\.paa-balance-blue,\.paa-balance-divider\{transition:none\}\}/);
});
test('combat labels, route marks, quest focus and forecast figures share every grade color',()=>{
  const styles=require('../../src/ui/shell/styles');
  const light=styles.match(/\.paa\{\s*--paa-rating-good:[^}]+/)[0];
  const dark=styles.match(/\.bp6-dark,\.bp5-dark,\.bp4-dark,\.bp3-dark,\[data-theme=dark\]\) \.paa\{\s*--paa-rating-good:[^}]+/)[0];
  for(const [tier,tone,day,night] of [
    ['压倒性优势','good','#087c55','#7fd2aa'],['明显优势','accent','#3e69a8','#96c0fe'],
    ['势均力敌','neutral','#626a72','#b6bfc8'],['明显劣势','warning','#8d6d01','#e9b276'],['压倒性劣势','bad','#a62e43','#f7a3a9']
  ]){
    assert(light.includes(`--paa-rating-${tone}:${day}`));
    assert(dark.includes(`--paa-rating-${tone}:${night}`));
    const rule=styles.split('\n').find(line=>line.includes(`[data-tier=${tier}]`)&&line.includes(`[data-tone=${tone}]`));
    for(const component of ['.paa-balance-tier','.paa-balance-summary-row','.paa-quest-focus-value'])
      assert(rule?.includes(component),tier+' '+component);
    assert(rule.endsWith(`{color:var(--paa-rating-${tone})}`));
  }
});
test('unreachable fleet displays its route status above the outline',()=>{
  const v=render(h,{status:'unreachable'});
  assert.equal(v.props.className,'paa-balance-pending');assert.equal(v.children[0].children[1].children[0],'当前编成无法沿此路线到达');
});
test('pending comparison has no hover tooltip',()=>{
  const v=render(h,{status:'unknown',reasons:['敌方对潜资料不足']});
  assert.equal(v.props.className,'paa-balance-pending');
  assert.equal(v.props['data-tooltip'],undefined);assert.equal(v.props.tabIndex,undefined);
});

test('per-node details distinguish simulated losses and unvisited or air raid nodes',()=>{
  const v=render.renderDetails(h,{diagnostics:{nodes:[
    {id:'A',visits:32,ownHpLoss:.125,enemyHpLoss:.4,severe:3,supplyBefore:{fuel:1,ammo:1}},
    {id:'B',kind:'aerialRaid',visits:29,ownHpLoss:.01,enemyHpLoss:null,severe:1,supplyBefore:{fuel:.8,ammo:.8}},
    {id:'C',visits:0,ownHpLoss:null,enemyHpLoss:null,severe:0,supplyBefore:{fuel:null,ammo:.76}},
    {id:'D',visits:1,ownHpLoss:0,enemyHpLoss:0,severe:0,supplyBefore:{fuel:1,ammo:.8}},
    {id:'E',visits:1,ownHpLoss:0,enemyHpLoss:0,severe:0,supplyBefore:{fuel:.9999,ammo:1}} ]}});
  assert.equal(v.children[1].props.className,'paa-balance-summary-head paa-balance-node-head');
  assert.equal(text(v.children[1]),'逐点战况');
  const tableScroll=v.children[2],table=tableScroll.children[0],body=table.children[1];
  assert.equal(tableScroll.props.className,'paa-balance-table-scroll');
  assert.equal(table.type,'table');
  const cellText=cell=>cell.children[0]?.props?.['aria-label']??text(cell);
  assert.deepEqual(body.children.map(row=>row.children.map(cellText)),[
    ['A 点','满 / 满','12.5%','40.0%','9.4%'],['B 点','80% / 80%','1.0%','—','3.4%'],['C 点','— / 76%','—','—','—'],
    ['D 点','满 / 80%','0.0%','0.0%','0.0%'],['E 点','100% / 满','0.0%','0.0%','0.0%']]);
  assert.deepEqual(body.children[1].children[4].children,['3.4%']);
  assert.equal(text(v.children[0]),'','no explanatory paragraphs are shown without summary data');
  assert.equal(table.children[0].children[0].children[4].children[0],'大破率');
  const styles=require('../../src/ui/workbench/workbench_styles');
  assert.match(styles,/\.paa-balance-details table\{[^}]*table-layout:fixed/);
  assert.match(styles,/\.paa-balance-scroll\[data-open=true\] \.paa-balance-table-scroll\{overflow-x:auto/);
  assert.match(styles,/\.paa-balance-details :is\(th,td\)\{[^}]*text-align:right/);
  assert.match(styles,/\.paa-balance-details :is\(th,td\):nth-child\(2\)\{[^}]*text-align:center/);
  assert.match(styles,/\.paa-balance-details \.paa-balance-ratio\{[^}]*grid-template-columns:minmax\(0,1fr\) auto minmax\(0,1fr\)/);
  assert.match(styles,/\.paa-balance-details\{[^}]*font-variant-numeric:tabular-nums/);
  assert.match(styles,/\.paa-balance-details thead\{border-bottom:1px solid/);
  assert.match(styles,/\.paa-balance-details tbody tr\+tr\{border-top:1px solid/);
  assert.match(styles,/\.paa-balance-details\{[^}]*overflow-x:auto/);
});

test('a newly selected stage prompts for explicit completion instead of claiming to be calculating',()=>{
  const v=render(h,{status:'awaitingCompletion'});
  assert.equal(v.props.className,'paa-balance-pending');assert.equal(v.children[0].children[1].children[0],'一键补全后计算');
});

test('route details show the simulation count once and arrival per departure',()=>{
  const v=render.renderDetails(h,{diagnostics:{journeys:{samples:32,completed:0,stoppedBeforeTarget:32},nodes:[]}});
  assert.equal(text(v.children[0]),'模拟结果32 次目标点抵达率0.0%综合资源消耗—');
});
test('1-6 includes terminal escort damage in arrival without a separate summary row',()=>{
  for(const [terminalExit,escortArrivals] of [['B',64],['D',30]]){
    const journeys={samples:500,completed:405,stoppedBeforeTarget:95,terminalExit,escortArrivals};
    const v=render.renderDetails(h,{diagnostics:{journeys,nodes:[]}});
    assert.equal(text(v.children[0]),'模拟结果500 次目标点抵达率81.0%综合资源消耗—');
  }
});
test('enroute heavy damage has one compact section with no list or ship hover tips',()=>{
  const diagnostics={journeys:{samples:32,stoppedBeforeTarget:10},representativePath:['A','C'],branches:[{}],
    enrouteSevere:[{shipId:1,count:4},{shipId:2,count:9},{shipId:3,count:0},{shipId:4,count:33}],nodes:[]};
  const view=render.renderDetails(h,{diagnostics},false,{ships:[{id:1,name:'舰娘甲'},{id:2,name:'舰娘乙'}]});
  const risks=view.children[0].children.find(node=>node?.props?.className==='paa-balance-ship-risks');
  assert.equal(risks.type,'section');
  assert.equal(risks.children[0].props.className,'paa-balance-summary-head');
  assert.deepEqual(risks.children.map(text),['道中各舰大破率','舰娘乙28.1%','舰娘甲12.5%']);
  assert.doesNotMatch(JSON.stringify(risks),/data-tooltip|"title"/);
  assert.equal(view.children[0].children[0].props['data-tooltip'],'参考分支 A→C');
  assert(!text(risks).includes('第 3 舰'));
  const safe=render.renderDetails(h,{diagnostics:{...diagnostics,enrouteSevere:[{shipId:1,count:0}]}});
  assert.doesNotMatch(text(safe),/道中各舰大破率/);
});

test('target summary aligns values, labels night combat and removes explanatory paragraphs',()=>{
  const v=render.renderDetails(h,{diagnostics:{journeys:{samples:32,completed:32,stoppedBeforeTarget:0},
    target:{id:'C',visits:32,sVictories:32,severe:32,includeNight:true,flagshipDamage:.4},
    representativePath:['A','C'],supplyEstimates:[{strongChance:.1,assumedBaseRate:true}],nodes:[]}});
  const summary=v.children[0],rows=summary.children.filter(n=>n?.props?.className==='paa-balance-summary-row');
  assert.deepEqual(rows.map(row=>row.children.map(text)),[
    ['目标点抵达率','100.0%'],['抵达目标点后 S 胜率（含夜战）','100.0%'],['综合资源消耗','—']]);
  assert(!summary.children.some(node=>node?.type==='p'),'supplementary notes are omitted');
  const styles=require('../../src/ui/workbench/workbench_styles');
  assert.match(styles,/\.paa-balance-summary-row\{display:grid;grid-template-columns:minmax\(0,1fr\) max-content/);
  assert.match(styles,/\.paa-balance-summary-row strong\{[^}]*text-align:right/);
  assert.match(styles,/\.paa-balance-details :is\(th,td\):first-child\{[^}]*padding-inline-start:var\(--paa-result-inset\)/);
  assert.match(styles,/\.paa-balance-details :is\(th,td\):last-child\{padding-inline-end:var\(--paa-result-inset\)/);
  for(const row of ['summary-row','ship-row'])
    assert.match(styles,new RegExp('\\.paa-balance-'+row+'\\{[^}]*padding-inline:var\\(--paa-result-inset\\)'));
  const layout=styles+require('../../src/ui/components/panel_layout_styles');
  assert.doesNotMatch(layout,/\.paa-balance-summary(?:-row|-head)?\s*\{[^}]*padding-(?:left|inline-start):/,
    'summary headings and rows keep the same left edge');
  assert.doesNotMatch(layout,/\.paa-balance-summary-row[^{}]*::before/);
  assert.match(styles,/\.paa-balance-details\{[^}]*font-size:13px;line-height:19px/);
  assert.match(styles,/\.paa-balance-samples\{[^}]*font-size:inherit/);
  assert.match(styles,/\.paa-balance-summary\{[^}]*gap:var\(--paa-result-gap\)/);
  assert.match(styles,/\.paa-balance-ship-risks\{[^}]*gap:var\(--paa-result-gap\)/);
});

test('route diversions affect arrival alone and a zero resource bill stays visible',()=>{
  const diagnostics={journeys:{samples:64,completed:48},target:{visits:48,sVictories:12},
    cost:{fuel:0,ammo:0,repairFuel:0,steel:0,buckets:0}};
  const summary=render.renderDetails(h,{diagnostics},false,{routeProbability:.5}).children[0];
  assert.equal(text(summary),'模拟结果64 次目标点抵达率37.5%抵达目标点后 S 胜率25.0%综合资源消耗极低');
});

test('arrival and conditional S share five tones at the displayed rate, and missing results stay uncolored',()=>{
  const tones=(visits,sVictories,branchUncertain=false)=>{
    const diagnostics={journeys:{samples:10000},target:{visits,sVictories},branchUncertain};
    return render.renderDetails(h,{diagnostics}).children[0].children
      .filter(n=>n?.props?.className==='paa-balance-summary-row').map(row=>row.children[1].props['data-tone']);
  };
  for(const [n,tone] of [[0,'bad'],[1994,'bad'],[1999,'warning'],[2000,'warning'],[4000,'neutral'],
    [6000,'accent'],[8000,'good'],[10000,'good']]){
    assert.equal(tones(n,0)[0],tone);
    assert.equal(tones(10000,n)[1],tone);
  }
  assert.deepEqual(tones(0,0),['bad',undefined,undefined]);
  assert.deepEqual(tones(2000,1600,true),[undefined,'good',undefined]);
});

test('resource labels follow the rounded total across all five bands and locales',()=>{
  const i18n=require('../../src/shared/i18n'),original=i18n.getLocale();
  const display=total=>{
    const diagnostics={journeys:{samples:32,completed:32},cost:{fuel:total*32,ammo:0,repairFuel:0,steel:0,buckets:0}};
    const row=render.renderDetails(h,{diagnostics}).children[0].children.filter(Boolean).at(-1);
    return [text(row.children[1]),row.children[1].props['data-tone']];
  };
  try{
    i18n.setLocale('zh-CN');
    for(const [cost,label,tone] of [[249.49,'极低','good'],[249.5,'较低','accent'],[499,'较低','accent'],
      [500,'平衡','neutral'],[899,'平衡','neutral'],[900,'较高','warning'],[1499,'较高','warning'],[1500,'极高','bad']])
      assert.deepEqual(display(cost),[label,tone]);
    i18n.setLocale('ja-JP');assert.deepEqual(display(900),['多め','warning']);
    i18n.setLocale('zh-TW');assert.deepEqual(display(900),['較高','warning']);
  }finally{i18n.setLocale(original);}
});

test('weight adaptive branches before dividing S by visits or rounding cost, ignoring the representative branch',()=>{
  const branch=(samples,weight,visits,sVictories,fuel)=>({journeys:{samples},weight,probability:weight*.8,
    target:{visits,sVictories},cost:{fuel,ammo:0,repairFuel:0,steel:0,buckets:0}});
  const branches=[branch(32,.25,32,32,12800),branch(64,.75,32,0,12848)];
  const diagnostics={...branches[1],branches};
  const display=()=>text(render.renderDetails(h,{diagnostics},false,{routeProbability:.8}).children[0]);
  assert.equal(display(),'模拟结果96 次目标点抵达率50.0%抵达目标点后 S 胜率40.0%综合资源消耗较低');
  delete branches[0].cost;
  assert.match(display(),/综合资源消耗—$/);
});

test('forecast clipping leaves paint room for glyphs without shifting the text columns',()=>{
  const styles=require('../../src/ui/shell/styles');
  const rules=styles.replace(/\/\*[\s\S]*?\*\//g,'').split('}').map(block=>block.split('{').slice(-2));
  const hasRule=(selector,declaration)=>rules.some(([selectors,body])=>body&&
    selectors.split(',').some(part=>part.trim()===selector)&&declaration.test(body));
  for(const selector of ['.paa-wb-threat > .paa-forecast-preview',
    '.paa-wb-threat > .paa-balance-scroll[data-open=true] > .paa-collapse > .paa-collapse-clip',
    '.paa-threat-name','.paa-threat-node']){
    assert.ok(hasRule(selector,/margin-inline:-([1-9]\d*)px;\s*padding-inline:\1px/),selector);
  }
  assert.ok(hasRule('.paa-wb-threat > .paa-balance-scroll[data-open=true]',/margin-inline-start:-([1-9]\d*)px;\s*padding-inline-start:\1px/));
  assert.ok(hasRule('.paa-balance-placeholder-text',/padding-inline:[1-9]\d*px/));
});

test('target rates use arrivals and display plain percentages without count tooltips',()=>{
  const diagnostics={journeys:{samples:1024,stoppedBeforeTarget:541},
    cost:{fuel:102400,ammo:102400,repairFuel:51200,steel:47104,buckets:1024},
    target:{id:'M',visits:483,sVictories:40,flagshipSunk:148,includeNight:true}};
  const v=render.renderDetails(h,{diagnostics});
  const rows=v.children[0].children.filter(n=>n?.props?.className==='paa-balance-summary-row');
  assert.deepEqual(rows.map(text),['目标点抵达率47.2%','抵达目标点后 S 胜率（含夜战）8.3%','综合资源消耗平衡']);
  assert.deepEqual(rows.map(row=>row.children[1].props['data-tone']),['neutral','bad','neutral']);
  assert.doesNotMatch(JSON.stringify(rows),/data-tooltip|"title"/);
  assert.doesNotMatch(text(v),/\d+ \/ \d+/);
});

test('A-or-better uses all departures, and stays hidden with uncertain branches',()=>{
  const diagnostics={journeys:{samples:32,stoppedBeforeTarget:12},target:{visits:20,sVictories:4,aOrBetter:8}};
  assert.match(text(render.renderDetails(h,{diagnostics},true)),/每次出击 Boss A 胜以上概率25.0%/);
  assert.doesNotMatch(text(render.renderDetails(h,{diagnostics})),/A 胜/);
  assert.doesNotMatch(text(render.renderDetails(h,{diagnostics:{...diagnostics,branches:[{}]}},true)),/A 胜/);
});

test('rare events never round to impossible or certain and invalid counts have no rate',()=>{
  const v=render.renderDetails(h,{diagnostics:{journeys:{samples:4096,stoppedBeforeTarget:1},
    target:{visits:4095,sVictories:1,flagshipSunk:4095},nodes:[{id:'A',visits:12,severe:13}]}});
  assert.match(text(v),/S 胜率<0\.1%/);
  assert.match(text(v),/抵达率>99\.9%/);
  assert.equal(text(v.children[2].children[0].children[1].children[0].children[4]),'—');
  const bad=render.renderDetails(h,{diagnostics:{journeys:{samples:0,stoppedBeforeTarget:0},target:{visits:4,sVictories:5,flagshipSunk:-1}}});
  assert.equal(text(bad.children[0]),'');
});

test('target result is not presented as an S failure when no scenario reached it',()=>{
  const v=render.renderDetails(h,{diagnostics:{journeys:{samples:32,stoppedBeforeTarget:32},
    target:{id:'C',visits:0,sVictories:0},nodes:[]}});
  assert.match(text(v.children[0]),/抵达目标点后 S 胜率未抵达目标点/);
  assert.doesNotMatch(text(v.children[0]),/0 \/ 0|S 胜率0|击沉率/);
});
test('branch and supply explanations do not add extra summary text',()=>{
  const view=branchUncertain=>render.renderDetails(h,{diagnostics:{representativePath:['A','C'],branchUncertain,nodes:[]}});
  assert.equal(text(view(false).children[0]),'');
  assert.equal(text(view(true).children[0]),'');
});

test('the forecast uses the objective amount or omits the outcome for safe arrival',()=>{
  const diagnostics={journeys:{samples:100,completed:90},target:{visits:90,sVictories:72},
    cost:{fuel:120000,ammo:0,steel:0,repairFuel:0,buckets:0}};
  const view=sortieScore=>text(render.renderDetails(h,{diagnostics,sortieScore}).children[0]);
  const head='模拟结果100 次目标点抵达率90.0%',tail='综合资源消耗较高';
  assert.equal(view({mode:'arrival'}),head+tail);
  const cargo=sVictoryTP=>render.renderDetails(h,{diagnostics,sortieScore:{mode:'transport',amount:15,sVictoryTP}})
    .children[0].children.filter(row=>row?.props.className==='paa-balance-summary-row').map(row=>row.children.map(text));
  for(const [tp,s,a] of [[41,'41 TP','28 TP'],[90,'90 TP','63 TP'],[0,'0 TP','0 TP'],[undefined,'—','—']]){
    assert.deepEqual(cargo(tp),[['目标点抵达率','90.0%'],['S 胜运输量',s],['A 胜运输量',a],['综合资源消耗','较高']]);
  }
  assert.equal(view({mode:'saury',amount:.958}),head+'期望渔获（尾）0.96'+tail);
  assert.equal(view({mode:'mixed',outcome:.35}),head+'抵达目标点后 S 胜率35.0%'+tail);
});

test('summary labels and missing-target status are localized',()=>{
  const i18n=require('../../src/shared/i18n'),original=i18n.getLocale();
  try{for(const [locale,heading,arrival,cost,missing] of [
    ['zh-CN','模拟结果32 次','目标点抵达率','综合资源消耗','未抵达目标点'],
    ['ja-JP','シミュレーション結果32 回','目標マス到達率','総資源消費量','目標マス未到達'],
    ['zh-TW','模擬結果32 次','目標點抵達率','綜合資源消耗','未抵達目標點']]){
    i18n.setLocale(locale);assert.equal(i18n.t('combat.arrival'),arrival);
    const view=render.renderDetails(h,{diagnostics:{journeys:{samples:32,stoppedBeforeTarget:0}}});
    assert.equal(text(view.children[0].children[0]),heading);
    assert.equal(i18n.t('combat.resourceCost'),cost);assert.equal(i18n.t('combat.targetNotReached'),missing);
  }}finally{i18n.setLocale(original);}
});
