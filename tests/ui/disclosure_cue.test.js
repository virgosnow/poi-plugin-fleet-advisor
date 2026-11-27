'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const cue=require('../../src/ui/components/disclosure_cue');
const h=(type,props,...children)=>({type,props:props||{},children:children.flat()});
test('section disclosure cue uses only an arrow and leaves the parent as the accessible control',()=>{
 const node=cue(h);assert.equal(node.props['aria-hidden'],true);
 assert.equal(node.children.length,1);assert.equal(node.children[0].type,'svg');
});
