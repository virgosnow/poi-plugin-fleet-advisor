'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {previewForMap}=require('../../src/domain/routes/sortie_profile');
const {mixedEscortContext}=require('../../src/recommendation/loadout/mixed_escort_context');
test('mixed escort policy follows the selected route, boss type and gauge',()=>{
  const profile=(area,paths,phase)=>previewForMap(area,{paths:[paths],...(phase?{phase}:{})});
  assert(mixedEscortContext(profile('4-4',['A','E','I','K'])));
  assert(mixedEscortContext(profile('6-5',['B','F','I','J','M'])));
  assert.equal(mixedEscortContext(profile('1-5',['A','D','F','G','J'])),null,'pure submarine objective');
  assert.equal(mixedEscortContext(profile('2-3',['A','D','G','K','N'])),null,'no selected submarine encounter');
  const surface=profile('7-5',['A','B','D','F','G','H','K'],'gauge1');
  const ground=profile('7-5',['A','B','D','F','J','O','Q'],'gauge2');
  assert.equal(mixedEscortContext(surface).ground,false);
  assert.equal(mixedEscortContext(ground).ground,true);
  const noPhaseSubs={...ground,mapPreview:{...ground.mapPreview,nodes:ground.mapPreview.nodes.map(node=>
    ({...node,submarines:{minimum:0,maximum:0}}))}};
  assert.equal(mixedEscortContext(noPhaseSubs),null,'submarines from another stage do not activate the policy');
  const unknown={...surface,mapPreview:{...surface.mapPreview,nodes:surface.mapPreview.nodes.map(node=>
    surface.targetNodes.includes(node.id)?{...node,bossFlagship:null}:node)}};
  assert.equal(mixedEscortContext(unknown),null,'unverified boss identity is not treated as a surface boss');
});
