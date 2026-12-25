'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {readdirSync}=require('node:fs'),path=require('node:path');
const {rewards}=require('../../src/domain/routes/node_rewards');
const {getEncounter}=require('../../src/shared/route_data');
const {previewForMap}=require('../../src/domain/routes/sortie_profile');
const render=require('../../src/ui/maps/route_preview');
const {rewardLines}=require('../../src/ui/maps/node_rewards');
const {setLocale}=require('../../src/shared/i18n');
const h=(type,props,...children)=>({type,props:props||{},children:children.flat()});
const all=tree=>tree?.props?[tree,...tree.children.flatMap(all)]:[];
const text=tree=>tree?.props?tree.children.map(text).join(' '):String(tree??'');
function draw(area,overrides={}){
  return all(render(h,{profile:previewForMap(area),compact:true,nodePopup:true,textOnly:true,showDetails:false,...overrides}));
}
const marker=(tree,id)=>tree.find(n=>n.props.key===id&&n.props['data-kind'])?.props;
const tip=(area,id)=>marker(draw(area),id)['data-tooltip'];

test('every normal map pickup and air recon node has a localized hover range, including off-route nodes',()=>{
  const files=readdirSync(path.join(__dirname,'../../data/sortie/encounters')).filter(name=>/^\d-\d\.json$/.test(name));
  for(const file of files){
    const area=file.slice(0,3),nodes=getEncounter(area).nodes;
    const ids=Object.keys(nodes).filter(id=>['item','resources','airRecon'].includes(nodes[id].kind));
    assert.deepEqual(Object.keys(rewards[area]||{}).sort(),ids.sort(),area);
    if(!ids.length)continue;
    for(const mapMode of ['actual','schematic']){
      const tree=draw(area,{mapMode});
      for(const id of ids){
        const props=marker(tree,id),lines=rewardLines(area,{id,kind:nodes[id].kind});
        assert.match(lines[0],/\+\d+/,area+id);
        for(const attr of ['data-tooltip','aria-label'])assert(props?.[attr]?.includes(lines.join('\n')),area+id+' '+mapMode+' '+attr);
      }
    }
  }
});

test('distinguish roll ranges from bonuses, fixed items and conditional extra items',()=>{
  assert.match(tip('1-2','B'),/弹药 \+10～20 · 基础范围\n每个运输桶 \+2 · 每艘适用登陆艇 \+3/);
  assert.match(tip('2-2','F'),/铝土 \+15～35.*\n.*\+1.5.*向下取整/);
  assert.match(tip('7-3','O'),/铝土 \+40～60.*\n.*\+2.*\+3/);
  assert.match(tip('2-4','A'),/高速修复材 \+1～2\n.*4 件.*有机会/);
  assert.match(tip('2-4','G'),/开发资材 \+1$/);
  assert.match(tip('3-3','H'),/家具箱（大） \+1$/);
  assert.match(tip('3-4','K'),/家具箱（大） \+1～2/);
  assert.deepEqual(rewardLines('5-6',{id:'E',kind:'transport'}),[]);
  assert.deepEqual(rewardLines('7-4',{id:'O',kind:'battle'}),[]);
});

test('finish and reconnaissance separate conditional rewards, and a selected port shows both resources in its card',()=>{
  const finish=tip('1-6','N');
  assert.match(finish,/通关前 · 燃料 \+300～1000/);
  assert.match(finish,/通关当次 · 燃料 \+1000\n通关后 · 燃料 \+50～100/);
  for(const id of ['G','H'])assert.match(tip('6-3',id),/侦察成功.*开发资材 \+1\n大成功.*开发资材 \+2～4\n.*B 胜以上/);
  const card=draw('7-4',{nodeId:'O',showDetails:true,fixedNodes:true,textOnly:false})
    .find(n=>n.props.className==='paa-map-node-popover');
  assert.match(text(card),/燃料 \+40～200.*铝土 \+20～120.*同时获得/);
  assert.doesNotMatch(text(card),/无敌舰记录/);
  assert.match(tip('7-4','O'),/基地航程.*\n燃料 \+40～200/);
});

test('locale changes update resource names and conditions without leaking template keys',t=>{
  t.after(()=>setLocale('zh-CN'));
  for(const [language,name] of [['ja-JP','ボーキサイト'],['zh-TW','鋁土']]){
    setLocale(language);
    assert(tip('2-2','A').includes(name));
    for(const [area,entries] of Object.entries(rewards))for(const id of Object.keys(entries)){
      const lines=rewardLines(area,{id,kind:getEncounter(area).nodes[id].kind});
      assert.doesNotMatch(lines.join('\n'),/map\.reward|\{|undefined|运输桶|登陆艇/);
    }
  }
});
