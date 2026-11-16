'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {PerformanceTrace}=require('../../src/shared/performance_trace');
const {candidateFailure}=require('../../src/recommendation/candidate_diagnostics');
test('candidate failures use fixed, privacy-safe categories in optional diagnostics',()=>{
  const trace=new PerformanceTrace({level:'stages'});
  trace.run(()=>{
    candidateFailure('normal',Object.assign(Error('private player details'),{code:'INVALID_QUERY'}));
    candidateFailure('practice',new TypeError('private equipment details'));
    candidateFailure('expedition',Object.assign(Error('private'),{code:'PRIVATE_ACCOUNT'}));
    candidateFailure('private stage',new Error('private'));
  });
  assert.deepEqual(trace.snapshot().counters,{'candidate.failure.normal.constraint':1,
    'candidate.failure.practice.internal':1,'candidate.failure.expedition.unclassified':1});
});
