'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const equipment=require('../../src/ui/models/enemy_equipment');
const catalog=require('../../data/sortie/enemy_catalog.json');

test('same-name enemy equipment is identified by its Wiki anchor',()=>{
  const a=equipment.item({name:'16inch三連装砲',wikiAnchor:'i16_three_gun'});
  const b=equipment.item({name:'16inch三連装砲',wikiAnchor:'i16_three_gun2'});
  assert.equal(a.name,b.name);
  assert.deepEqual(a.stats.find(([key])=>key==='火力'),['火力','+20']);
  assert.deepEqual(b.stats.find(([key])=>key==='火力'),['火力','+24']);
  assert.equal(equipment.resolve({name:a.name}),null);
  assert.equal(equipment.resolve({name:a.name,wikiAnchor:'unknown'}),null);
  assert.deepEqual(equipment.item({name:a.name,wikiAnchor:'unknown'}),{name:a.name,icon:null});
});

test('all named enemy catalog equipment references resolve using their recorded anchors',()=>{
  const refs=catalog.enemies.flatMap(enemy=>enemy.equipment||[]).filter(ref=>ref.name);
  assert.ok(refs.length);
  for(const ref of refs){
    const match=equipment.resolve(ref);
    assert.ok(match,`${ref.name} (${ref.wikiAnchor})`);
    assert.equal(match.anchor,ref.wikiAnchor);
    assert.ok(equipment.item(ref).icon,ref.name);
  }
  assert.equal(equipment.resolve({name:'8inch三連装砲'}).anchor,'i8_three_gun');
});
