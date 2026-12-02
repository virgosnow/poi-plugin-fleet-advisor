'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {withThreatMechanisms}=require('../../src/ui/models/enemy_threat_evidence');
test('threat cards reuse only the assessed enemy at the same node',()=>{
 const reports={target:{mechanismEvidence:[{node:'B',apiId:1562,mechanisms:['开幕雷击']}],enemies:[]},
  enroute:{mechanismEvidence:[{node:'C',apiId:1562,mechanisms:['夜战连击']}],enemies:[]}};
 assert.deepEqual(withThreatMechanisms({apiId:1562,nodes:['B']},reports).mechanisms,['开幕雷击']);
 assert.deepEqual(withThreatMechanisms({apiId:1562,nodes:['C']},reports).mechanisms,['夜战连击']);
 assert.equal(withThreatMechanisms({apiId:1562,nodes:['D']},reports).mechanisms,undefined);
 assert.equal(withThreatMechanisms({apiId:1562,nodes:['B'],identityVerified:false},reports).mechanisms,undefined);
});
test('an already identified attack receives power only from matching model and node evidence',()=>{
 const enemy={apiId:1562,nodes:['P'],mechanisms:['开幕雷击']},attack={mechanism:'开幕雷击',power:143,hits:1};
 const reports={enroute:{mechanismEvidence:[
   {apiId:1562,node:'P',mechanisms:['开幕雷击'],attackPowers:[attack]},
   {apiId:1562,node:'J',mechanisms:['夜战攻击'],attackPowers:[{mechanism:'夜战攻击',power:300,hits:1}]}
 ]}};
 assert.deepEqual(withThreatMechanisms(enemy,reports),{...enemy,attackPowers:[attack]});
});
