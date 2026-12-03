'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const tooltip=require('../../src/ui/components/saury_point_tooltip');

test('fishing hover shows one rounded rate and qualifies small samples and depletion',()=>{
  const point={node:'J',kind:'local',rate:2/3,total:3};
  assert.equal(tooltip(point),'J 点 · 秋刀鱼打捞点\n近期出鱼率约 67%（2/3）');
  assert.equal(tooltip({...point,rate:0,possiblyDepleted:true}),'J 点 · 秋刀鱼打捞点\n近期出鱼率约 0%（0/3）\n疑似枯竭');
  assert.equal(tooltip({...point,kind:'community',total:12}),'J 点 · 秋刀鱼打捞点\nS 胜出鱼率约 67% · 样本较少');
  assert.equal(tooltip({...point,kind:'community',total:30}),'J 点 · 秋刀鱼打捞点\nS 胜出鱼率约 67%');
  assert.equal(tooltip({node:'J',kind:'unknown',rate:null}),'J 点 · 秋刀鱼打捞点\n数据不足');
  assert.equal(tooltip(point,true),'J 点 · 秋刀鱼打捞点\n秋刀鱼库存已满，无法继续获得');
});
