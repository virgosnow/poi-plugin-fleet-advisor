'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const T=require('../../src/ui/models/metric_tooltips'),V=require('../../src/ui/models/presentation_model');
const {renderStructured,structuredWidth}=require('../../src/ui/components/tooltip');
const fixture=require('../helpers/workbench_fixture');
const doc={createElement:tag=>({tag,className:'',style:{},children:[],textContent:'',appendChild(child){this.children.push(child);},prepend(child){this.children.unshift(child);}}),
 createTextNode:textContent=>({className:'',children:[],textContent}),
 createElementNS:(_ns,tag)=>({tag,className:'',children:[],setAttribute(name,value){this[name]=value;},appendChild(child){this.children.push(child);}})};
const all=node=>[node,...node.children.flatMap(all)];
const adjustments=tip=>all(tip).filter(n=>n.className==='paa-tooltip-equipment-modifiers');
const visibleText=node=>node.textContent+node.children.map(visibleText).join('');
const legendNode=tip=>all(tip).find(n=>n.className.includes('paa-tooltip-equipment-legend'));
const legendText=tip=>{const legend=legendNode(tip);return legend?visibleText(legend):'';};
const statValue=(tip,label)=>all(tip).find(n=>n.children[0]?.tag==='dt'&&n.children[0].textContent===label)?.children[1];
test('equipment and route metric hover text follows locale without translating game names',()=>{
 const i18n=require('../../src/shared/i18n'),display=require('../../src/ui/i18n/metric_display'),store=fixture();
 store.info.equips[101]={api_id:101,api_slotitem_id:501,api_level:6,api_alv:7};
 store.const.$equips[501]={api_id:501,api_name:'零式水上偵察機',api_type:[0,0,10,10]};
 const item={...V.equipmentItem(store,101,1),gunFitNote:'适重预估'};
 const data=JSON.parse(V.equipmentTooltipProps(item)['data-tooltip-content']);
 const speed=T.speed({valueLabel:'高速',ships:[]},{detail:'C/E/G 点 · 高速+以上'});
 const los=T.los({}, {state:'索敌达标',hint:'门槛 ≥ 29 · G→H · 共 2 处'});
 const render=x=>{const tip=doc.createElement('div');assert(renderStructured(doc,tip,JSON.stringify(x),store));return tip;};
 try{
  i18n.setLocale('ja-JP');let tip=render(data);
  assert.equal(V.equipmentTooltipProps(null)['data-tooltip'],'空きスロット');
  assert.equal(all(tip).find(n=>n.className==='paa-tooltip-heading').textContent,'2 スロット · 零式水上偵察機 ★6');
  assert.equal(all(tip).find(n=>n.className==='paa-aircraft-proficiency').alt,'熟練度 7');
  assert.equal(all(tip).find(n=>n.className.includes('paa-tooltip-notes')).textContent,'能力補正なし');
  assert.deepEqual(display.notes(speed),['C/E/G マス · 高速+以上','編成後に各艦の速力を表示します。']);
  assert.match(display.notes(los)[0],/閾値 ≥ 29 · G→H · 全 2 箇所/);
  assert.equal(display.cell({displayKind:'fleet-air'},{columnKeys:['node']},0,'A（第 2 轮）'),'A（第2回）');
  i18n.setLocale('zh-TW');tip=render(data);
  assert.equal(all(tip).find(n=>n.className==='paa-tooltip-heading').textContent,'第 2 格 · 零式水上偵察機 ★6');
  assert.equal(all(tip).find(n=>n.className==='paa-aircraft-proficiency').alt,'熟練度 7');
  assert.equal(all(tip).find(n=>n.className.includes('paa-tooltip-notes')).textContent,'無屬性加成');
  assert.match(display.notes(los)[0],/門檻 ≥ 29 · G→H · 共 2 處/);
  assert.equal(display.cell({displayKind:'fleet-air'},{columnKeys:['node']},0,'A（第 2 轮）'),'A（第 2 輪）');
 }finally{i18n.setLocale('zh-CN');}
});
test('air tooltip only shows the selected route loss table while keeping headline values',()=>{
 const store=fixture();store.info.equips[101]={api_slotitem_id:501,api_level:10};store.const.$equips[501]={api_name:'测试舰战'};
 const reading={status:'range',min:45,max:48,slots:[{shipId:1,slot:2,itemId:101,planes:[18,18],min:30,max:31},{shipId:2,slot:0,itemId:101,planes:[3,4],min:5,max:6},{shipId:1,slot:0,itemId:101,planes:[3,3],min:10,max:11},{shipId:3,slot:0,min:0,max:0}]};
 const step=(before,after)=>({node:'A',round:1,before,after,required:{superiority:30,supremacy:60}});
 const summary={state:'全程空优',reference:{nodes:[{id:'A',enemyAirPower:20}]},estimate:{paths:[{steps:[step({min:45,max:48},{min:40,max:42})]},{steps:[step({min:43,max:47},{min:39,max:41})]}]}};
 const before=JSON.stringify({reading,summary,store}),result=T.air(store,reading,summary);
 assert.equal(result.sections.length,1);
 assert.deepEqual(result.sections[0].columns,['节点','战前制空','敌方制空','预计结果']);
 assert.deepEqual(result.sections[0].rows,[['A','43–48','20','空优']]);
 assert.match(result.title,/综合制空：45–48/);
 assert.equal(JSON.stringify({reading,summary,store}),before);
 const missing=T.air(store,{status:'unknown',slots:[...reading.slots,{shipId:1,slot:1,itemId:999,unknown:'equipmentMaster'}]},null,{current:true});
 assert.match(missing.title,/综合制空：—/);assert.match(missing.notes[0],/实际搭载/);
 assert.equal(missing.sections.length,0,'current-fleet page has no selected-route loss table');
});

test('route air rows report exact and crossing state thresholds without claiming air supremacy for zero friendly aircraft',()=>{
 const store=fixture(),read=(before,enemy,extra={})=>T.air(store,{status:'range',min:0,max:0,slots:[]},{reference:{nodes:[{id:'A',enemyAirPower:enemy,...extra}]},estimate:{paths:[{steps:[{node:'A',round:1,before,required:{superiority:Math.max(1,Math.ceil((enemy??extra.upperBound)*1.5)),supremacy:Math.max(1,(enemy??extra.upperBound)*3)}}]}]}}).sections[0].rows[0];
 assert.deepEqual(read({min:60,max:60},20),['A','60','20','空确']);
 assert.equal(read({min:59,max:60},20)[3],'空优～空确');
 assert.equal(read({min:29,max:30},20)[3],'空均～空优');
 assert.equal(read({min:10,max:10},20)[3],'空劣');
 assert.equal(read({min:6,max:6},20)[3],'空丧');
 assert.equal(read({min:0,max:0},0)[3],'无制空');
 assert.equal(read({min:1,max:1},0)[3],'空确');
 assert.equal(read({min:60,max:60},null,{upperBound:20})[2],'20（上限）');
 assert.equal(read({min:60,max:60},null)[3],'待确认');
});
test('base-air attrition displays its conservative enemy range and possible results',()=>{
 const summary={reference:{landBase:true,nodes:[{id:'M',enemyAirPower:100}]},estimate:{paths:[{steps:[{
   node:'M',round:1,before:{min:80,max:90},required:{superiority:150,supremacy:300},
   requiredLow:{superiority:1,supremacy:1},enemyAirPowerRange:{min:0,max:100}}]}]}};
 const result=T.air(fixture(),{status:'range',min:80,max:90},summary);
 assert.deepEqual(result.sections[0].rows[0],['M','80–90','0–100','空均～空确']);
 assert(result.notes.some(note=>note.includes('非极限或保证')));
});
test('base-air displayed results use the post-base enemy range rather than its original air power',()=>{
 const step={node:'M',round:1,before:{min:90,max:90},required:{superiority:150,supremacy:300},
   requiredLow:{superiority:75,supremacy:150},enemyAirPowerRange:{min:50,max:60}};
 const summary={reference:{landBase:true,nodes:[{id:'M',enemyAirPower:100}]},estimate:{paths:[{steps:[step]}]}};
 const result=T.air(fixture(),{status:'range',min:90,max:90},summary);
 assert.deepEqual(result.sections[0].rows[0],['M','90','50–60','空优']);
});
test('speed rows preserve uncertain readings and distinguish native and boosted speed',()=>{
 const r=T.speed({valueLabel:'高速',ships:[{name:'甲',label:'高速',baseLabel:'低速',boosted:true,boostEquipment:['新型高温高圧缶 ★7','改良型艦本式タービン']},{name:'乙',label:'高速',boostEquipment:[]},{name:'丙',status:'unknown',label:'高速',reason:'资料缺失'}]},{detail:'D 点 · 高速以上'});
 assert.deepEqual(r.sections[0].rows[0],['旗舰','甲','低速 → 高速','新型高温高圧缶 ★7、改良型艦本式タービン']);
 assert.equal(r.sections[0].rows[2][2],'待确认');assert(r.notes.includes('D 点 · 高速以上'));
});
test('route LoS table uses every node coefficient instead of the current-fleet coefficient four default',()=>{
 const reading={status:'computed',scoresByCoefficient:{1:20,2:45,3:70,4:95}},summary={state:'索敌不足',checks:[{edge:'A→B',coefficient:1,requiredScore:25,score:20},{edge:'C→D',coefficient:2,requiredScore:40,score:45}]};
 assert.deepEqual(T.los(reading,summary).sections[0].rows,[['A→B','1','≥ 25','20.0'],['C→D','2','≥ 40','45.0']]);
 assert.deepEqual(T.los(reading,null,{current:true}).sections[0].rows,[['1','20.0'],['2','45.0'],['3','70.0'],['4','95.0']]);
});
test('equipment card rows, picker items and icon tooltips share signed base stats and improvement identity',()=>{
 const store=fixture();store.info.equips[101]={api_id:101,api_slotitem_id:501,api_level:6,api_alv:7};
 store.const.$equips[501]={api_name:'<测试飞机>',api_type:[0,0,7,7],api_houg:2,api_baku:11,api_houk:-2,api_tyku:0,api_leng:3,api_distance:5};
 const card=V.fleetRows(store,{ships:[{id:1,slots:[101],ex:0}]}).flatMap(s=>s.gearIcons)[0];
 const picker=V.equipmentItem(store,101,0);assert.deepEqual(card,{...picker,blueBonusContext:{shipId:1,slots:[101],ex:0,slot:0,equipmentId:101}});
 const props=V.equipmentTooltipProps(card),data=JSON.parse(props['data-tooltip-content']);
 assert.equal(data.equipmentTypeId,7);assert.match(props['data-tooltip'],/装备类型：舰上爆击机/);
 assert.equal(data.equipmentIcon,card.icon);
 assert.deepEqual(data.notes,[],'ordinary equipment does not repeat a generic explanatory paragraph');
 assert.deepEqual(data.sections[0].rows,[['火力','+2','爆装','+11'],['回避','-2','射程','长'],['航程','5','','']]);
 assert(data.compact);assert.equal(data.kind,'equipment');assert.deepEqual(data.sections[0].numeric,[1,3]);
 const tip=doc.createElement('div');renderStructured(doc,tip,JSON.stringify(data));
 assert.equal(tip.children[1].className,'paa-tooltip-equipment-type');assert.equal(tip.children[1].textContent,'舰上爆击机');
 assert.match(tip.className,/paa-tooltip-equipment/);assert.equal(structuredWidth(data,1200),320);assert.equal(structuredWidth(data,210),194);
 const rendered=all(tip);assert.equal(rendered.filter(n=>n.tag==='dt').length,5);
 const styles=require('../../src/ui/shell/styles');
 assert.match(styles,/\.paa-tooltip-equipment:has\(\.paa-tooltip-equipment-stat\)[^{]*\.paa-tooltip-heading[^{]*\{contain:inline-size\}/,'long names wrap to the stat grid width');
 assert.match(styles,/\.paa-tooltip-equipment-stats\{[^}]*grid-template-columns:repeat\(2,minmax\(0,1fr\)\)/,'both columns have equal widths');
 assert.match(styles,/\.paa-tooltip-equipment-stats\{[^}]*inline-size:max-content/,'plain stats use the width of their content');
 assert.match(styles,/\.paa-tooltip-equipment-stats:has\(>:only-child\)\{grid-template-columns:minmax\(0,1fr\)/,'a single stat occupies one column');
 assert.deepEqual(rendered.filter(n=>n.tag==='svg').map(n=>n['data-stat']),['火力','爆装','回避','射程','航程']);
 assert.equal(rendered.find(n=>n.tag==='img').src,card.icon);
 assert.equal(rendered.filter(n=>n.tag==='dd').length,5);assert(!rendered.some(n=>n.tag==='th'));
 assert.deepEqual(rendered.filter(n=>n.className==='paa-tooltip-equipment-stat').map(n=>n.children.map(c=>[c.tag,c.textContent])),
   [[['dt','火力'],['dd','+2']],[['dt','爆装'],['dd','+11']],[['dt','回避'],['dd','-2']],[['dt','射程'],['dd','长']],[['dt','航程'],['dd','5']]]);
 assert(rendered.some(n=>n.textContent==='-2'&&n.className.includes('is-negative')));
 assert.match(data.title,/★6.*熟练度 7/);assert.match(props['data-tooltip'],/爆装 \+11/);
 const icon=require('../../src/ui/components/equipment_icon')({createElement:(type,props,...children)=>({type,props,children})})({item:card});
 assert.equal(icon.props['data-tooltip-content'],props['data-tooltip-content']);
});

test('equipment icon fallback appears only when its image is unavailable',()=>{
 const React={createElement:(type,props,...children)=>({type,props:props||{},children})};
 const Icon=require('../../src/ui/components/equipment_icon')(React),item={name:'天山',icon:'file:///plane.png'};
 const icon=Icon({item}),fallback=icon.children[0],image=icon.children[1];
 assert.equal(fallback.props.hidden,true);assert.equal(image.props.draggable,false);
 const text={hidden:true},element={style:{display:''},previousElementSibling:text};
 image.props.onError({currentTarget:element});assert.equal(element.style.display,'none');assert.equal(text.hidden,false);
 image.props.onLoad({currentTarget:element});assert.equal(element.style.display,'');assert.equal(text.hidden,true);
 assert.equal(Icon({item:{name:'天山'}}).children[0].props.hidden,false);
 assert.notEqual(Icon({item:{...item,icon:'file:///other.png'}}).children[1].props.key,image.props.key);
});

test('equipment blue bonus uses current ship and complete draft, including synergy and candidate replacement',()=>{
 const {equipmentBlueBonus}=require('../../src/ui/models/equipment_blue_bonus');
 const i18n=require('../../src/shared/i18n'),store=fixture();
 store.info.ships[1].api_ship_id=543;store.info.ships[1].api_slot=[101,102];
 store.const.$ships[543]={api_id:543,api_name:'長波改二',api_ctype:38,api_stype:2,api_aftershipid:'0',api_slot_num:2};
 store.info.equips[101]={api_slotitem_id:267,api_level:0};store.info.equips[102]={api_slotitem_id:28,api_level:0};
 store.const.$equips[267]={api_name:'D型改二',api_type:[0,0,1,1],api_houg:3,api_raig:0,api_houk:0};
 store.const.$equips[28]={api_name:'水上電探',api_type:[0,0,12,11],api_saku:5};
 const entry={id:1,slots:[101,102],ex:-1},item=V.withBlueContext(entry,V.equipmentItem(store,101,0));
 const result=equipmentBlueBonus(store,item.blueBonusContext);
 assert.equal(result.known,true);assert.equal(result.values.find(x=>x.label==='火力').value,6);assert.equal(result.values.find(x=>x.label==='雷装').value,6);
 // The same radar enables the gun synergy, so removing either participant changes the total.
 const radar=V.withBlueContext(entry,V.equipmentItem(store,102,1));
 assert(equipmentBlueBonus(store,radar.blueBonusContext).values.some(x=>x.label==='雷装'&&x.value===6));
 const radarData=V.equipmentTooltipProps(radar)['data-tooltip-content'];
 const radarTip=doc.createElement('div');renderStructured(doc,radarTip,radarData,store);
 assert.deepEqual(all(radarTip).filter(n=>n.tag==='dt').map(n=>n.textContent),['火力','雷装','索敌','回避'],
   'bonus-only attributes appear in their fixed positions before base scouting');
 const preview=V.withBlueContext({...entry,slots:[-1,102]},V.equipmentItem(store,101,0));
 assert.deepEqual(equipmentBlueBonus(store,preview.blueBonusContext).values,result.values);
 const noRadar=V.withBlueContext({...entry,slots:[101,-1]},V.equipmentItem(store,101,0));
 assert.equal(equipmentBlueBonus(store,noRadar.blueBonusContext).values.find(x=>x.label==='火力').value,3);
 assert(!equipmentBlueBonus(store,noRadar.blueBonusContext).values.some(x=>x.label==='雷装'));
 const data=JSON.stringify(JSON.parse(V.equipmentTooltipProps(item)['data-tooltip-content']));
 try{for(const [locale,label,synergy,torpedo] of [['zh-CN','装备加成','含联动','雷装'],['zh-TW','裝備加成','含聯動','雷裝'],['ja-JP','装備ボーナス','組合せ含む','雷装']]){
  i18n.setLocale(locale);const tip=doc.createElement('div');renderStructured(doc,tip,data,store);
  assert.equal(statValue(tip,'火力').textContent,'+9');assert.equal(statValue(tip,torpedo).textContent,'+6');
  assert.match(statValue(tip,'火力').className,/\bis-blue\b/);assert.match(statValue(tip,torpedo).className,/\bis-blue\b/);
  assert.equal(visibleText(statValue(tip,'火力')),'+9（+6）');assert.equal(visibleText(statValue(tip,torpedo)),'+6（+6）');
  assert.equal(statValue(tip,'火力').children[0].ariaLabel,label+'（'+synergy+'） +6');
  assert.equal(legendText(tip),{'zh-CN':'包含装备加成','zh-TW':'包含裝備加成','ja-JP':'装備ボーナスを含む'}[locale]);
  assert(!all(tip).some(n=>n.className.includes('paa-tooltip-notes')));
  assert(all(tip).some(n=>n.className==='paa-tooltip-equipment-ship'&&n.textContent==='長波改二'));
 }}finally{i18n.setLocale('zh-CN');}
 const unknown={...store,const:{...store.const,$equips:{...store.const.$equips,28:{...store.const.$equips[28],api_id:9999}}},
   info:{...store.info,equips:{...store.info.equips,102:{api_slotitem_id:9999,api_level:0}}}};
 unknown.const.$equips[9999]=unknown.const.$equips[28];
 assert.equal(equipmentBlueBonus(unknown,item.blueBonusContext).known,false);
 assert.equal(equipmentBlueBonus(store,null),null);
});

test('blue accuracy and gun fit retain separately identified values in one attribute',()=>{
 const i18n=require('../../src/shared/i18n'),store=fixture();
 store.info.ships[1].api_ship_id=963;store.const.$ships[963]={api_id:963,api_name:'test',api_ctype:1,api_stype:2,api_aftershipid:'0',api_slot_num:2};
 store.info.equips[101]={api_slotitem_id:3,api_level:0};store.const.$equips[3]={api_name:'gun',api_type:[0,0,1,1],api_houg:1,api_houm:0,api_houk:0};
 const item=V.withBlueContext({id:1,slots:[101,-1],ex:-1},V.equipmentItem(store,101,0));
 Object.assign(item,{stats:[['命中','+5（+5）']],statKeys:['accuracy'],gunFit:{known:true,delta:5},gunFitNote:'括号内为昼战适重'});
 const data=V.equipmentTooltipProps(item)['data-tooltip-content'];
 try{for(const [locale,blueLabel,fitLabel]of [
  ['zh-CN','装备','昼战适重'],['zh-TW','裝備','晝戰適重'],['ja-JP','装備','昼砲撃フィット']]){
  i18n.setLocale(locale);const tip=doc.createElement('div');renderStructured(doc,tip,data,store);
  assert.equal(statValue(tip,'命中').textContent,'+6');
  assert.match(statValue(tip,'命中').className,/\bis-mixed-positive\b/);
  const group=statValue(tip,'命中').children[0];
  assert.deepEqual(group.children.map(n=>[n.className,n.textContent]),[['is-fit-positive','（+5'],['is-blue','\u2009+1）']]);
  assert.equal(visibleText(statValue(tip,'命中')),'+6（+5\u2009+1）');
  assert(group.ariaLabel.includes(blueLabel));assert(group.ariaLabel.includes(fitLabel+' +5'));
  assert.equal(legendText(tip),{'zh-CN':'包含适重增益和装备加成','zh-TW':'包含適重增益與裝備加成','ja-JP':'フィット加算と装備ボーナスを含む'}[locale]);
  assert.deepEqual(legendNode(tip).children.filter(n=>n.tag==='span').map(n=>n.className),['is-fit-positive','is-blue']);
  assert(!all(tip).some(n=>n.className.includes('paa-tooltip-notes')));
 }}finally{i18n.setLocale('zh-CN');}
 Object.assign(item,{stats:[['命中','-5（-5）']],gunFit:{known:true,delta:-5},gunFitNote:'括号内为昼战适重（预估）'});
 const penalty=doc.createElement('div');renderStructured(doc,penalty,V.equipmentTooltipProps(item)['data-tooltip-content'],store);
 assert.equal(statValue(penalty,'命中').textContent,'-4');
 assert.match(statValue(penalty,'命中').className,/\bis-mixed-negative\b/);
 assert.equal(visibleText(statValue(penalty,'命中')),'-4（-5\u2009+1）');
 assert.deepEqual(statValue(penalty,'命中').children[0].children.map(n=>n.className),['is-fit-negative','is-blue']);
 assert.equal(legendText(penalty),'包含适重减益和装备加成');
 assert.deepEqual(legendNode(penalty).children.filter(n=>n.tag==='span').map(n=>[n.textContent,n.className]),[['适重减益','is-fit-negative'],['装备加成','is-blue']]);
 assert(!all(penalty).some(n=>n.className.includes('paa-tooltip-notes')&&n.textContent==='适重预估'));
 Object.assign(item,{stats:[['命中','+2（待确认）']],gunFit:{known:false},gunFitNote:'适重待确认'});
 const pending=doc.createElement('div');renderStructured(doc,pending,V.equipmentTooltipProps(item)['data-tooltip-content'],store);
 const accuracy=statValue(pending,'命中');
 assert.equal(accuracy.textContent,'+3');
 assert.equal(visibleText(accuracy),'+3（待确认）（+1）');
 assert.equal(adjustments(accuracy)[0].children[0].className,'is-blue');
});

test('single unmodified guns combine the ship bonus with the marginal daytime fit in the equipped tooltip',()=>{
 for(const [shipId,shipName,shipType,shipClass,gunId,gunName,gunType,base,fit,blue,total] of [
   [553,'伊勢改二',10,2,290,'41cm三連装砲改二',3,5,2,3,10],
   [970,'Gloire改',3,128,536,'15.2cm三連装主砲',2,0,-1,2,1],
 ]){
   const store=fixture(),entry={id:1,slots:[101,-1],ex:-1};
   Object.assign(store.info.ships[1],{api_ship_id:shipId,api_lv:90});
   store.const.$ships[shipId]={api_id:shipId,api_name:shipName,api_stype:shipType,api_ctype:shipClass,api_aftershipid:'0',api_slot_num:2};
   store.info.equips[101]={api_id:101,api_slotitem_id:gunId,api_level:0};
   store.const.$equips[gunId]={api_id:gunId,api_name:gunName,api_type:[1,1,gunType,gunType],api_houm:base};
   const gun=V.withBlueContext(entry,V.withGunFit(store,entry,V.equipmentItem(store,101,0)));
   assert.equal(gun.gunFit.delta,fit);
   const tip=doc.createElement('div');renderStructured(doc,tip,V.equipmentTooltipProps(gun)['data-tooltip-content'],store);
   const value=statValue(tip,'命中'),group=adjustments(value)[0];
   assert.equal(value.textContent,'+'+total);
   assert.equal(group.ariaLabel,'昼战适重 '+(fit>0?'+':'')+fit+' · 装备加成（含联动） +'+blue);
   assert.deepEqual(group.children.map(part=>part.className),[fit>0?'is-fit-positive':'is-fit-negative','is-blue']);
 }
});

test('inline fit modifiers keep their sign without a separate estimate caption in every language',()=>{
 const i18n=require('../../src/shared/i18n');
 try{for(const [locale,label,estimated] of [['zh-CN','昼战适重','适重预估'],['zh-TW','晝戰適重','適重為預估'],['ja-JP','昼砲撃フィット','フィット補正は推定']]){
  i18n.setLocale(locale);
  for(const delta of ['+5','-5']){
   const item={name:'主炮',stats:[['命中',`+1（${delta}）`]],gunFit:{known:true,delta:Number(delta)},gunFitNote:'括号内为昼战适重（预估）'};
   const tip=doc.createElement('div');renderStructured(doc,tip,V.equipmentTooltipProps(item)['data-tooltip-content']);
   assert.equal(visibleText(statValue(tip,'命中')),'+1（'+delta+'）');
   assert.equal(statValue(tip,'命中').children[0].ariaLabel,label+' '+delta);
   assert(!all(tip).some(n=>n.className.includes('paa-tooltip-notes')&&n.textContent===estimated));
  }
  const tip=doc.createElement('div');renderStructured(doc,tip,V.equipmentTooltipProps({name:'主炮',stats:[['火力','+1']]})['data-tooltip-content']);
  assert(!all(tip).some(n=>n.className.includes('paa-tooltip-equipment-adjustments')||n.className.includes('paa-tooltip-notes')));
 }}finally{i18n.setLocale('zh-CN');}
});

test('equipment blue bonus includes anti-submarine equipment bonuses',()=>{
 const {equipmentBlueBonus}=require('../../src/ui/models/equipment_blue_bonus'),store=fixture();
 store.info.ships[1].api_ship_id=894;store.const.$ships[894]={api_id:894,api_name:'test',api_ctype:1,api_stype:2,api_aftershipid:'0',api_slot_num:2};
 store.info.equips[101]={api_slotitem_id:19,api_level:0};store.const.$equips[19]={api_name:'sonar',api_type:[0,0,14,14],api_tais:4};
 const item=V.withBlueContext({id:1,slots:[101,-1],ex:-1},V.equipmentItem(store,101,0));
 assert(equipmentBlueBonus(store,item.blueBonusContext).values.some(row=>row.label==='对潜'&&row.value===1));
});

test('equipment type is localized at render time and missing or new types use safe fallbacks',()=>{
 const i18n=require('../../src/shared/i18n'),types=require('../../src/ui/i18n/equipment_types');
 const data=JSON.parse(V.equipmentTooltipProps({name:'test',equipmentTypeId:7,stats:[['火力','+2']]})['data-tooltip-content']);
 try{
  for(const [locale,expected] of [['zh-CN','舰上爆击机'],['ja-JP','艦上爆撃機'],['zh-TW','艦上爆擊機']]){
   i18n.setLocale(locale);const tip=doc.createElement('div');assert(renderStructured(doc,tip,JSON.stringify(data)));
   assert.equal(tip.children[1].textContent,expected);
  }
  i18n.setLocale('zh-CN');assert.equal(types.label(8),'舰上攻击机');assert.equal(types.label(10),'水上侦察机');
  assert.equal(types.label(null),'待确认');assert.equal(types.label(777,'新種別'),'新種別');
  assert.equal(V.equipmentTooltipProps(null)['data-tooltip'],'空槽');
 }finally{i18n.setLocale('zh-CN');}
});

test('equipment tooltip shows current owned copies across improvements and equipped instances in every locale',()=>{
 const i18n=require('../../src/shared/i18n'),store=fixture();
 store.info.equips={101:{api_slotitem_id:501,api_level:0},102:{api_slotitem_id:501,api_level:10,api_alv:7},103:{api_slotitem_id:502}};
 store.info.ships[1].api_slot=[101,-1];store.const.$equips[501]={api_name:'舰爆',api_type:[0,0,7,7]};
 const item=V.equipmentItem(store,101,0),data=JSON.parse(V.equipmentTooltipProps(item)['data-tooltip-content']);
 assert.equal(data.equipmentMasterId,501);
 try{
  for(const [locale,expected] of [['zh-CN','持有 2 件'],['ja-JP','所持 2 個'],['zh-TW','持有 2 件']]){
   i18n.setLocale(locale);const tip=doc.createElement('div');assert(renderStructured(doc,tip,JSON.stringify(data),store));
   assert.equal(all(tip).find(n=>n.className==='paa-tooltip-equipment-owned').textContent,expected);
  }
  delete store.info.equips[102];const fresh=doc.createElement('div');renderStructured(doc,fresh,JSON.stringify(data),store);
  assert.equal(all(fresh).find(n=>n.className==='paa-tooltip-equipment-owned').textContent,'持有 1 件');
  delete store.info.equips[101];const empty=doc.createElement('div');renderStructured(doc,empty,JSON.stringify(data),store);
  assert.equal(all(empty).find(n=>n.className==='paa-tooltip-equipment-owned').textContent,'持有 0 件');
  const unknown=doc.createElement('div');renderStructured(doc,unknown,JSON.stringify(data),{});
  assert(!all(unknown).some(n=>n.className==='paa-tooltip-equipment-owned'));
 }finally{i18n.setLocale('zh-CN');}
});

test('reward item inventory uses materials or use items and localizes unknown values',()=>{
 const i18n=require('../../src/shared/i18n'),inventory=require('../../src/ui/models/reward_inventory');
 const store={info:{basic:{api_fcoin:123},resources:[1,2,3,4,50,60,70,80],useitems:{59:{api_count:3},57:{api_count:0}}},
   const:{$useitems:{59:{api_name:'給糧艦「伊良湖」'},57:{api_name:'勲章'}}}};
 assert.equal(inventory.rewardItemId({kind:13,id:1},store),1);
 assert.equal(inventory.rewardItemId({name:'开发资材'},store),3);
 assert.equal(inventory.rewardItemId({name:'勋章'},store),57);
 assert.equal(inventory.rewardItemId({name:'給糧艦「伊良湖」'},store),59);
 assert.equal(inventory.rewardItemId({kind:11,id:59},store),null);
 assert.deepEqual([1,2,3,4,31,32,33,34,44,57,59,96].map(id=>inventory.rewardOwnedCount(store,id)),[60,50,70,80,1,2,3,4,123,0,3,0]);
 assert.equal(inventory.rewardOwnedCount({info:{}},59),null);
 assert.equal(inventory.rewardOwnedCount({info:{resources:[]}},1),null);
 assert.equal(inventory.rewardOwnedCount({info:{useitems:{59:{api_count:-1}}}},59),null);
 try{
  for(const [locale,expected,unknown] of [['zh-CN','持有 3 件','持有数量待确认'],['ja-JP','所持 3 個','所持数は要確認'],['zh-TW','持有 3 件','持有數量待確認']]){
   i18n.setLocale(locale);const data=JSON.stringify({kind:'reward-item',title:'伊良湖',rewardItemId:59,sections:[]});
   const tip=doc.createElement('div');renderStructured(doc,tip,data,store);
   assert.equal(all(tip).find(n=>n.className==='paa-tooltip-reward-owned').textContent,expected);
   assert.equal(tip.children.length,1,'item tooltip only shows the owned count');
   const missing=doc.createElement('div');renderStructured(doc,missing,data,{});
   assert.equal(all(missing).find(n=>n.className==='paa-tooltip-reward-owned').textContent,unknown);
  }
 }finally{i18n.setLocale('zh-CN');}
});

test('equipment tooltip stays compact with no stats without affecting other structured tables',()=>{
 const data=JSON.parse(V.equipmentTooltipProps({name:'没有属性',stats:[]})['data-tooltip-content']);
 const tip=doc.createElement('div');assert(renderStructured(doc,tip,JSON.stringify(data)));
 assert.match(tip.className,/paa-tooltip-equipment/);assert.equal(data.notes[0],'无属性加成');
 assert.equal(structuredWidth(data,800),320);
 const equip=count=>({kind:'equipment',sections:[{layout:'equipment-stats',columns:['属性','数值','属性','数值'],rows:Array.from({length:count},(_,i)=>[`属性${i}`,String(i)])}]});
 for(let count=1;count<=8;count++)assert.equal(structuredWidth(equip(count),800),320,'same width ceiling for '+count+' stats');
 assert.equal(structuredWidth(equip(4),320),304);
 assert.equal(structuredWidth({compact:true,sections:[{columns:['a','b','c','d'],rows:[]}]},800),360);
 assert.equal(structuredWidth({sections:[{columns:['a','b','c','d'],rows:[]}]},800),480);
});

test('equipment columns keep equal label tracks and only compress when the values need more space',()=>{
 const {fitEquipmentStats}=require('../../src/ui/components/tooltip');
 function layout(available,natural,tight){
   const classes=new Set(),style=new Map();
   const list={parentElement:{clientWidth:available},classList:classes,
     querySelectorAll:()=>[{offsetWidth:40},{offsetWidth:52}],
     style:{setProperty:(key,value)=>style.set(key,value)},
     get offsetWidth(){return classes.has('is-compact')?tight:natural;}};
   const tip={style:{},querySelectorAll:()=>[list],getBoundingClientRect:()=>({width:available+22})};
   fitEquipmentStats(tip);
   assert.deepEqual([...style],[['--paa-stat-label-width','52px']]);
   return {classes:[...classes],width:tip.style.width};
 }
 assert.deepEqual(layout(200,150,140),{classes:[],width:undefined});
 assert.deepEqual(layout(150,150,140),{classes:[],width:undefined});
 assert.deepEqual(layout(150,160,148),{classes:['is-compact'],width:'172px'});
 assert.deepEqual(layout(150,195,180),{classes:['is-compact','is-constrained'],width:'172px'});
});

test('equipment reserves the sign space for flight range and left aligns the firing range text',()=>{
 const stats=[['航程','7'],['制空','0'],['制空值','128–153'],['火力','+2'],['回避','-2'],['射程','长'],['命中','7（待确认）']];
 const tip=doc.createElement('div');
 renderStructured(doc,tip,V.equipmentTooltipProps({name:'测试装备',stats})['data-tooltip-content']);
 const indented=all(tip).filter(n=>n.tag==='dd'&&n.className.includes('has-sign-space'));
 assert.deepEqual(indented.map(n=>n.textContent),['7']);
 assert(!statValue(tip,'航程').className.includes('is-text'));
 assert(statValue(tip,'射程').className.includes('is-text'));
 assert.equal(statValue(tip,'制空').textContent,'+0');
 assert.equal(statValue(tip,'制空值').textContent,'+128–+153');
 for(const value of ['待计算','待确认','+12']){
   const props=V.equipmentTooltipProps({name:'水上机',airPowerText:value});
   const panel=doc.createElement('div');renderStructured(doc,panel,props['data-tooltip-content']);
   assert.equal(statValue(panel,'制空').textContent,value);
   assert(props['data-tooltip'].endsWith('制空：'+value));
 }
});

test('accuracy totals follow the fit adjustment tone even when the total has the opposite sign',()=>{
 const render=(accuracy,delta,known=true)=>{
   const props=V.equipmentTooltipProps({name:'主炮',stats:[['命中',accuracy],['火力','+3']],gunFit:{known,delta},gunFitNote:known?(delta===0?'适重预估':''):'适重待确认'});
   const tip=doc.createElement('div');assert(renderStructured(doc,tip,props['data-tooltip-content']));return tip;
 };
 const positive=render('-1（+5）',5),negative=render('+1（-5）',-5);
 assert.match(statValue(positive,'命中').className,/is-fit-positive/);assert.equal(statValue(positive,'命中').textContent,'-1');
 assert.equal(visibleText(statValue(positive,'命中')),'-1（+5）');
 assert.match(statValue(negative,'命中').className,/is-fit-negative/);assert.equal(statValue(negative,'命中').textContent,'+1');
 assert.equal(visibleText(statValue(negative,'命中')),'+1（-5）');
 assert.equal(legendText(positive),'包含适重增益');
 assert.equal(legendText(negative),'包含适重减益');
 const zero=render('+3',0);assert.deepEqual(adjustments(zero),[]);assert.equal(statValue(zero,'命中').textContent,'+3');
 assert.equal(legendNode(zero),undefined);
 assert(!all(zero).some(n=>n.className.includes('paa-tooltip-notes')));
 assert.equal(statValue(zero,'命中').className,'paa-tooltip-equipment-value');
 const unknown=render('+3（待确认）',null,false);assert.equal(statValue(unknown,'命中').textContent,'+3');
 assert.equal(visibleText(statValue(unknown,'命中')),'+3（待确认）');
 assert.deepEqual(adjustments(unknown),[]);assert(all(unknown).some(n=>n.textContent==='适重待确认'));
});

test('equipment hover air power belongs to its ship, destination slot and exact equipment instance',()=>{
 const store=fixture();store.info.equips[101]={api_id:101,api_slotitem_id:501,api_level:6,api_alv:7};store.const.$equips[501]={api_name:'测试舰战',api_type:[0,0,6,6],api_tyku:10};
 const item=V.equipmentItem(store,101,2),reading={status:'range',slots:[{shipId:1,slot:2,itemId:101,min:47,max:49},{shipId:2,slot:2,itemId:102,min:80,max:81}]};
 const contextual=V.withAirPower(item,reading,1),props=V.equipmentTooltipProps(contextual),data=JSON.parse(props['data-tooltip-content']);
 assert.deepEqual(data.notes,[]);
 assert.deepEqual(data.sections[0].rows,[['对空','+10','制空','47']]);assert.match(props['data-tooltip'],/制空：\+47$/);assert.equal(item.airPowerText,undefined);
 const tip=doc.createElement('div');renderStructured(doc,tip,props['data-tooltip-content']);
 assert(all(tip).some(n=>n['data-stat']==='制空值'),'the conservative reading retains the aircraft icon');
 assert.equal(V.withAirPower(item,reading,2).airPowerText,'待确认','same slot on another ship does not reuse a different instance');
 assert.equal(V.withAirPower({...item,slot:1},reading,1).airPowerText,'待确认');
 assert.equal(V.withAirPower(item,null,1).airPowerText,'待计算');
 const empty=V.withAirPower(item,{slots:[{shipId:1,slot:2,itemId:101,min:0,max:0}]},1);
 assert.match(V.equipmentTooltipProps(empty)['data-tooltip'],/制空：\+0$/);
 assert.equal(V.withAirPower(item,{slots:[{shipId:1,slot:2,itemId:101,unknown:'proficiency'}]},1).airPowerText,'待确认');
 assert.equal(V.withAirPower({...item,aircraftType:10},reading,1).airPowerText,'0','non-participating reconnaissance planes have no air contribution');
 assert.equal(V.withAirPower({...item,aircraftType:1},reading,1).airPowerText,undefined,'guns do not gain an aircraft-only value');
});
test('Mikuma Kai Ni Toku fighter tooltip shows one air power number and only the blue legend',()=>{
 const store=fixture(),{projectShip,airPower}=require('../../src/domain/fleet/fleet_metrics');
 const entry={id:1,slots:[-1,101,-1,-1],ex:-1};
 store.const.$ships[507]={api_id:507,api_name:'三隈改二特',api_stype:16,api_ctype:9,api_slot_num:4,api_maxeq:[2,3,6,2],api_aftershipid:'502'};
 store.const.$equips[216]={api_id:216,api_name:'二式水戦改(熟練)',api_type:[5,36,45,43],api_tyku:5,api_houk:2};
 Object.assign(store.info.ships[1],{api_ship_id:507,api_slot:entry.slots,api_onslot:[0,3,0,0]});
 store.info.equips[101]={api_id:101,api_slotitem_id:216,api_level:0,api_alv:7};
 const reading=airPower(store,[projectShip(store,entry.id)]);
 assert.deepEqual([reading.min,reading.max],[33,34]);
 const item=V.withBlueContext(entry,V.withAirPower(V.equipmentItem(store,101,1),reading,entry.id));
 const tip=doc.createElement('div');renderStructured(doc,tip,V.equipmentTooltipProps(item)['data-tooltip-content'],store);
 assert.equal(statValue(tip,'制空').textContent,'+33');
 assert.equal(visibleText(statValue(tip,'对空')),'+7（+2）');
 assert.equal(visibleText(statValue(tip,'回避')),'+4（+2）');
 assert.equal(legendText(tip),'包含装备加成');
});

test('structured tooltip renders semantic table headers, numeric columns, totals and escaped text',()=>{
 const tip=doc.createElement('div'),data={title:'<img src=x>',sections:[{title:'贡献',columns:['舰娘','制空'],rows:[['<b>测试舰</b>','10–12']],numeric:[1],footer:['合计','10–12']}],notes:['未计道中损耗。']};
 assert(renderStructured(doc,tip,JSON.stringify(data)));
 const nodes=all(tip);assert.equal(nodes.find(n=>n.tag==='table').children[0].tag,'thead');
 assert.equal(nodes.find(n=>n.tag==='th').scope,'col');assert(nodes.some(n=>n.textContent==='<img src=x>'));
 assert(nodes.some(n=>n.textContent==='<b>测试舰</b>'));assert(nodes.some(n=>n.tag==='tfoot'));assert(!nodes.some(n=>n.tag==='img'||n.innerHTML));
 assert.equal(renderStructured(doc,doc.createElement('div'),'invalid'),false);
});

test('hover tables align identifiers centrally and numbers right without unbalanced paired attribute widths',()=>{
 const inspect=data=>{const tip=doc.createElement('div');renderStructured(doc,tip,JSON.stringify(data));const table=all(tip).find(n=>n.tag==='table');return {head:table.children[0].children[0].children,row:table.children[1].children[0].children};};
 const route=inspect(T.los({scoresByCoefficient:{1:20}},{checks:[{edge:'A→B',coefficient:1,requiredScore:25,score:20}]}));
 for(const [i,align]of ['left','center','right','right'].entries()){assert(route.head[i].className.includes('paa-tooltip-align-'+align));assert(route.row[i].className.includes('paa-tooltip-align-'+align));}
 const gear=inspect({compact:true,sections:[{columns:['属性','数值','属性','数值'],numeric:[1,3],rows:[['火力','+2','制空值','47–49']]}]});
 assert.deepEqual(gear.head.map(c=>c.style.width),['25%','25%','25%','25%']);
 for(const [i,align]of ['left','right','left','right'].entries())assert(gear.row[i].className.includes('paa-tooltip-align-'+align));
 const air=inspect({sections:[{columns:['节点','战前制空','敌方制空','预计结果'],numeric:[1,2],rows:[['A','180–190','100','空优']]}]});
 assert(air.row[0].className.includes('paa-tooltip-align-center'));assert(air.row[3].className.includes('paa-tooltip-align-center'));
});

test('tooltip alignment and fit color use semantic identifiers when labels change language',()=>{
 const reading={status:'range',min:45,max:45},summary={reference:{nodes:[{id:'A',enemyAirPower:20}]},estimate:{paths:[{steps:[{
   node:'A',round:1,before:{min:45,max:45},required:{superiority:30,supremacy:60}
 }]}]}};
 const air=T.air(fixture(),reading,summary);
 air.sections[0].columns=['マス','戦闘前','敵制空','判定'];
 const tip=doc.createElement('div');assert(renderStructured(doc,tip,JSON.stringify(air)));
 const table=all(tip).find(n=>n.tag==='table'),header=table.children[0].children[0].children,row=table.children[1].children[0].children;
 assert.deepEqual(header.map(c=>c.style.width),['18%','28%','28%','26%']);
 for(const [i,align]of ['center','right','right','center'].entries()){
  assert(header[i].className.includes('paa-tooltip-align-'+align));
  assert(row[i].className.includes('paa-tooltip-align-'+align));
 }
 const data=JSON.parse(V.equipmentTooltipProps({name:'主砲',stats:[['命中','-1（+5）'],['火力','+3']],gunFit:{known:true,delta:5}})['data-tooltip-content']);
 const accuracyRow=data.sections[0].statKeys.findIndex(keys=>keys.includes('accuracy'));
 const accuracyColumn=data.sections[0].statKeys[accuracyRow].indexOf('accuracy');
 data.sections[0].rows[accuracyRow][accuracyColumn*2]='命中率';
 const gear=doc.createElement('div');assert(renderStructured(doc,gear,JSON.stringify(data)));
 assert.equal(statValue(gear,'命中率').textContent,'-1');
 assert.equal(visibleText(statValue(gear,'命中率')),'-1（+5）');
});

test('tooltip headers and stat names translate without modifying the data or changing the layout',()=>{
 const {setLocale}=require('../../src/shared/i18n');
 const data={sections:[{columns:['节点','战前制空','敌方制空','预计结果'],columnKeys:['node','friendlyAir','enemyAir','outcome'],
   rows:[['A','45','20','空优']],numeric:[1,2]}]};
 const before=JSON.stringify(data);
 try{
  setLocale('ja-JP');const tip=doc.createElement('div');assert(renderStructured(doc,tip,JSON.stringify(data)));
  const table=all(tip).find(n=>n.tag==='table'),head=table.children[0].children[0].children;
  assert.deepEqual(head.map(c=>c.textContent),['マス','戦闘前制空値','敵制空値','予測結果']);
  assert.deepEqual(head.map(c=>c.style.width),['18%','28%','28%','26%']);
  assert.equal(JSON.stringify(data),before);
 }finally{setLocale('zh-CN');}
});
