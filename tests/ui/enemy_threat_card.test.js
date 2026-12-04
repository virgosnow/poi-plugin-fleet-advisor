'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {render,compact}=require('../../src/ui/components/enemy_threat_card');
const h=(type,props,...children)=>({type,props:props||{},children:children.flat()});
const text=node=>node==null?'':typeof node==='object'?(node.children||[]).map(text).join(' '):String(node);
const all=(node,predicate)=>!node||typeof node!=='object'?[]:[...(predicate(node)?[node]:[]),...(node.children||[]).flatMap(child=>all(child,predicate))];

test('detailed threat card shows documented equipment and stats without badges for routine attacks',()=>{
  const enemy={apiId:1509,name:'重巡RI级',nodes:['F'],mechanisms:['炮击','雷击','航空炮击','夜战攻击','对潜攻击']};
  const icon=()=>null,view=render(h,{enemy,store:{const:{$equips:{}}},portrait:h('img',{alt:''}),EquipmentIcon:icon});
  const body=text(view);assert.match(body,/耐久 58/);assert.match(body,/火力 40/);
  assert.doesNotMatch(body,/32 \/ 40|8inch三連装砲|21inch魚雷前期型/);
  const badges=all(view,node=>node.props.className==='paa-wb-mechanism');
  assert.deepEqual(badges.map(node=>text(node).trim()),['夜战主鱼 CI']);
  assert.deepEqual(JSON.parse(badges[0].props['data-tooltip-content']).attacks,[{label:'主炮＋鱼雷',power:96,hits:2}]);
  assert.doesNotMatch(body,/机制待确认/);
  const statBox=all(view,node=>node.props.className==='paa-enemy-detail-stat-box')[0];
  assert.deepEqual(statBox.children.map(node=>node.type),['dl']);
  assert.equal(all(statBox,node=>node.type==='dd').length,5);
  const footer=all(view,node=>node.props.className==='paa-enemy-detail-footer')[0];
  assert.deepEqual(footer.children.map(node=>node.props.className),['paa-enemy-detail-mechanisms','paa-enemy-detail-equipment']);
  const items=all(view,node=>node.type===icon).map(node=>node.props.item);
  assert.equal(items.length,3);
  assert.equal(items[0].name,'8inch三連装砲');
  assert.ok(items[0].icon);
  assert.deepEqual(items[0].stats,[['火力','+8'],['对空','+2'],['射程','中']]);
  const EquipmentIcon=require('../../src/ui/components/equipment_icon')({createElement:h});
  const tooltip=EquipmentIcon({item:items[0]});
  const content=JSON.parse(tooltip.props['data-tooltip-content']);
  assert.equal(content.kind,'equipment');
  assert.equal(content.title,'8inch三連装砲');
  assert.deepEqual(content.sections[0].rows,[['火力','+8','对空','+2'],['射程','中','','']]);
  assert.match(tooltip.props['aria-label'],/火力 \+8/);
});

test('verified daytime special attacks are conditional and never invented for other contexts',()=>{
  const card=(apiId,nodeKinds,identityVerified=true)=>render(h,{enemy:{apiId,identityVerified,nodes:['A']},nodeKinds,EquipmentIcon:()=>null});
  const spotting=all(card(1527,['battle']),node=>node.props.className==='paa-wb-mechanism'&&text(node).includes('昼战弹着'));
  assert.equal(spotting.length,1);assert.match(text(spotting[0]),/昼战弹着/);
  assert.match(spotting[0].props['data-tooltip'],/制空、载机及损伤/);
  const tooltip=JSON.parse(spotting[0].props['data-tooltip-content']);
  assert.equal(tooltip.kind,'mechanism');assert.equal(tooltip.layout,'modes');
  assert.deepEqual(tooltip.attacks,[{label:'昼战连击',power:100,hits:2}]);
  const doc={createElement:()=>({className:'',style:{},children:[],textContent:'',appendChild(child){this.children.push(child);}})};
  const tip=doc.createElement();
  assert(require('../../src/ui/components/tooltip').renderStructured(doc,tip,spotting[0].props['data-tooltip-content']));
  const values=node=>[node.textContent,...node.children.flatMap(values)];
  assert(values(tip).includes('攻击力'));assert(values(tip).includes('100 × 2击'));
  assert.deepEqual(all(card(1618,['battle']),node=>node.props.className==='paa-wb-mechanism'&&text(node).includes('空母CI'))
    .flatMap(node=>JSON.parse(node.props['data-tooltip-content']).attacks),
    [{label:'FBA',power:238,hits:1},{label:'BA',power:219,hits:1}]);
  assert.match(text(card(1618,['battle'])),/空母CI/);
  assert.doesNotMatch(text(card(1512,['battle'])),/空母CI/);
  assert.doesNotMatch(text(card(1527,['nightBattle'])),/昼战弹着/);
  assert.doesNotMatch(text(card(1527,['aerialCombat'])),/昼战弹着/);
  assert.doesNotMatch(text(card(1527,['battle'],false)),/昼战弹着/);
});

test('carrier firepower displays the Wiki reference value and explains its meaning',()=>{
  const view=render(h,{enemy:{apiId:1510,name:'轻母NU级'},store:{},portrait:null,EquipmentIcon:()=>null});
  assert.match(text(view),/火力 65/);
  assert.doesNotMatch(text(view),/0 \/ 65/);
  const fire=all(view,node=>node.type==='dd'&&node.props['data-tooltip']);
  assert.equal(fire.length,1);
  assert.match(fire[0].props['data-tooltip'],/昼战炮击火力参考/);
});

test('unknown identities do not borrow equipment, stats or mechanism claims from a catalog ID',()=>{
  const enemy={apiId:1509,identityVerified:false,name:'未知敌舰',nodes:['A'],mechanisms:['炮击']};
  const view=render(h,{enemy,store:{},portrait:null,EquipmentIcon:()=>null});
  assert.match(text(view),/敌舰资料待确认/);assert.match(text(view),/装备资料待确认/);assert.match(text(view),/机制待确认/);
  assert.doesNotMatch(text(view),/8inch|58|炮击/);
});

test('names preserve full text and explain a grouped model on hover in either card size',()=>{
  const {getLocale,setLocale}=require('../../src/shared/i18n'),previous=getLocale();
  try{
    for(const [locale,family,model] of [['zh-CN','重巡RI级','重巡RI级 flagship'],['zh-TW','重巡RI級','重巡RI級 flagship'],['ja-JP','重巡リ級','重巡リ級flagship']]){
      setLocale(locale);
      for(const card of [compact,render]){
        const title=(variantCount,identityVerified=true)=>all(card(h,{enemy:{apiId:1527,nodes:['F'],variantCount,identityVerified},
          displayName:family,EquipmentIcon:()=>null}),node=>node.props.className==='paa-threat-name')[0];
        const grouped=title(2),single=title(1),unknown=title(2,false);
        assert.equal(text(grouped),family);assert.equal(grouped.props.tabIndex,0);
        const [fullName,detail]=grouped.props['data-tooltip'].split('\n');
        assert.equal(fullName,family);assert.ok(detail.includes('2')&&detail.includes(model));
        assert.equal(grouped.props['data-tooltip-overflow'],undefined);
        for(const node of [single,unknown]){
          assert.equal(node.props['data-tooltip'],family);assert.equal(node.props['data-tooltip-overflow'],true);
        }
      }
    }
  }finally{setLocale(previous);}
});

test('assessed opening and night specials keep their attack power and appear once',()=>{
  const enemy={apiId:1562,nodes:['P'],mechanisms:['开幕雷击','雷击','夜战攻击','夜战连击','开幕雷击'],
    attackPowers:[{mechanism:'开幕雷击',power:143,hits:1}]};
  const badges=all(render(h,{enemy,EquipmentIcon:()=>null}),node=>node.props.className==='paa-wb-mechanism');
  assert.deepEqual(badges.map(node=>text(node).trim()),['开幕雷击','夜战连击']);
  assert.equal(JSON.parse(badges[0].props['data-tooltip-content']).attacks[0].power,143);
});

test('the concrete Ri model controls its title, night badge and hover power even with an older report',()=>{
  const badges=card=>all(card,node=>node.props.className==='paa-wb-mechanism');
  for(const [apiId,name,label,power] of [[1509,'重巡RI级','夜战主鱼 CI',96],[1522,'重巡RI级 elite','夜战连击',133]]){
    const enemy={apiId,familyKey:'重巡リ級',name:'重巡RI级',nodes:['A'],variantCount:2,
      mechanisms:['夜战连击','夜战主鱼 CI'],attackPowers:[{mechanism:label,power:1,hits:1}]};
    const card=kinds=>render(h,{enemy,displayName:'重巡RI级',nodeKinds:kinds,EquipmentIcon:()=>null});
    const view=card(['nightBattle']);
    assert.equal(text(all(view,node=>node.type==='strong')[0]),name);
    const rows=badges(view);assert.deepEqual(rows.map(node=>text(node).trim()),[label]);
    assert.equal(rows[0].children[0].props['data-equipment-icon'],apiId===1509?5:2);
    const tip=JSON.parse(rows[0].props['data-tooltip-content']);
    assert.equal(tip.attacks.length,1);assert.equal(tip.attacks[0].hits,2);assert.equal(tip.attacks[0].power,power);
    assert.ok(tip.notes[0].includes('水面目标'));assert.ok(rows[0].props['aria-label'].includes(power+' × 2击'));
    assert.ok(badges(card(['battle'])).some(node=>text(node).includes(label)));
    assert.equal(badges(card(['aerialRaid'])).length,0);
  }
});

test('before fleet assessment, opening aircraft, opening torpedoes and night attacks follow model and node',()=>{
  const badges=(apiId,nodeKinds,identityVerified=true)=>all(render(h,{enemy:{apiId,identityVerified,nodes:['A']},nodeKinds,EquipmentIcon:()=>null}),
    node=>node.props.className==='paa-wb-mechanism');
  const re=badges(1562,['battle']),powers=Object.fromEntries(re.map(node=>[text(node).trim(),JSON.parse(node.props['data-tooltip-content']).attacks]));
  assert.equal(powers['开幕航空'][0].slot,3);assert.equal(powers['开幕雷击'][0].power,143);
  assert.deepEqual(powers['夜战连击'],[{label:'双炮连击',power:354,hits:2}]);
  assert.deepEqual(badges(1562,['aerialRaid']).map(node=>text(node).trim()),['开幕航空']);
  assert.deepEqual(badges(1530,['asw']).map(node=>text(node).trim()),['夜战鱼雷 CI']);
  assert.equal(badges(1501,['battle']).length,0);
  assert.equal(badges(1562,['battle'],false).length,0);
});
