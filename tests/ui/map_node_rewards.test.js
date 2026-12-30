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
        const heading=id+' 点 · '+(nodes[id].kind==='airRecon'?'航空侦察':'资源');
        assert.equal(props['data-tooltip'],[heading,...lines].join('\n'),area+id+' '+mapMode);
        assert(props['aria-label'].includes(lines.join('\n')),area+id+' '+mapMode+' aria-label');
      }
    }
  }
});

test('resource tooltips identify the node above each range or fixed quantity',()=>{
  assert.equal(tip('5-2','G'),'G 点 · 资源\n弹药 +20～50');
  assert.equal(tip('1-2','B'),'B 点 · 资源\n弹药 +10～20');
  assert.equal(tip('2-2','F'),'F 点 · 资源\n铝土 +15～35');
  assert.equal(tip('7-3','O'),'O 点 · 资源\n铝土 +40～60');
  assert.equal(tip('2-4','A'),'A 点 · 资源\n高速修复材 +1～2');
  assert.equal(tip('2-4','G'),'G 点 · 资源\n开发资材 +1');
  assert.equal(tip('3-3','H'),'H 点 · 资源\n家具箱（大） +1');
  assert.equal(tip('3-4','K'),'K 点 · 资源\n家具箱（大） +1～2');
  assert.deepEqual(rewardLines('5-6',{id:'E',kind:'transport'}),[]);
  assert.deepEqual(rewardLines('7-4',{id:'O',kind:'battle'}),[]);
});

test('multi-resource nodes show one range per resource in tooltips and cards',()=>{
  assert.equal(tip('1-6','N'),'N 点 · 资源\n燃料 +50～1000\n弹药 +50～500\n钢材 +50～300\n铝土 +50～200');
  for(const id of ['G','H'])assert.equal(tip('6-3',id),id+' 点 · 航空侦察\n弹药 +50～200\n铝土 +30～150\n开发资材 +1～4');
  const tree=draw('7-4',{nodeId:'O',showDetails:true,fixedNodes:true,textOnly:false});
  const card=tree.find(n=>n.props.className==='paa-map-node-popover');
  const rows=tree.find(n=>n.props.className==='paa-map-node-rewards').children;
  assert.deepEqual(rows.map(text),['燃料 +40～200','铝土 +20～120']);
  assert.doesNotMatch(text(card),/无敌舰记录/);
  assert.equal(tip('7-4','O'),'O 点 · 资源\n燃料 +40～200\n铝土 +20～120');
});

test('locale changes update resource names without leaking template keys or bonus text',t=>{
  t.after(()=>setLocale('zh-CN'));
  for(const [language,heading,name] of [['ja-JP','A マス · 資源','ボーキサイト'],['zh-TW','A 點 · 資源','鋁土']]){
    setLocale(language);
    assert.equal(tip('2-2','A'),heading+'\n'+name+' +10～20');
    for(const [area,entries] of Object.entries(rewards))for(const id of Object.keys(entries)){
      const lines=rewardLines(area,{id,kind:getEncounter(area).nodes[id].kind});
      assert.doesNotMatch(lines.join('\n'),/map\.reward|\{|undefined|运输桶|登陆艇/);
    }
  }
});
