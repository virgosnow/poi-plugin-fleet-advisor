'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {render}=require('../../src/ui/components/enemy_threat_card');
const h=(type,props,...children)=>({type,props:props||{},children:children.flat()});
const text=node=>node==null?'':typeof node==='object'?(node.children||[]).map(text).join(' '):String(node);
const all=(node,predicate)=>!node||typeof node!=='object'?[]:[...(predicate(node)?[node]:[]),...(node.children||[]).flatMap(child=>all(child,predicate))];

test('detailed threat card shows the documented enemy equipment, stats and assessed mechanisms',()=>{
  const enemy={apiId:1509,name:'重巡RI级',nodes:['F'],mechanisms:['炮击','雷击','炮击']};
  const icon=()=>null,view=render(h,{enemy,store:{const:{$equips:{}}},portrait:h('img',{alt:''}),EquipmentIcon:icon});
  const body=text(view);assert.match(body,/耐久 58/);assert.match(body,/火力 32 \/ 40/);
  assert.match(body,/8inch三連装砲/);assert.match(body,/21inch魚雷前期型/);
  assert.deepEqual(all(view,node=>node.props.className==='paa-wb-mechanism').map(text),['炮击','雷击']);
  assert.equal(all(view,node=>node.type===icon).length,3);
});

test('unknown identities do not borrow equipment, stats or mechanism claims from a catalog ID',()=>{
  const enemy={apiId:1509,identityVerified:false,name:'未知敌舰',nodes:['A'],mechanisms:['炮击']};
  const view=render(h,{enemy,store:{},portrait:null,EquipmentIcon:()=>null});
  assert.match(text(view),/敌舰资料待确认/);assert.match(text(view),/装备资料待确认/);assert.match(text(view),/机制待确认/);
  assert.doesNotMatch(text(view),/8inch|58|炮击/);
});

test('a multi-variant family is identified as a representative rather than a certain encounter',()=>{
  const view=render(h,{enemy:{apiId:1509,name:'重巡RI级',nodes:['F'],variantCount:2},store:{},portrait:null,EquipmentIcon:()=>null});
  assert.match(text(view),/代表型号/);
});
