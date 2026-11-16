'use strict';
const perf=require('../shared/performance_trace');
const stages=new Set(['normal','expedition','practice']);
const expectedCodes=new Set(['INVALID_QUERY','INVALID_SCHEME','INVALID_FLEET']);

// No exception text, IDs, or query data are retained. A generic Error can be
// either a rejected candidate or a bug, so keep it explicitly unclassified.
function candidateFailure(stage,error){
  if(!stages.has(stage))return;
  const kind=expectedCodes.has(error?.code)?'constraint':
    error instanceof TypeError||error instanceof ReferenceError||error instanceof SyntaxError?'internal':'unclassified';
  perf.count(`candidate.failure.${stage}.${kind}`);
}
module.exports={candidateFailure};
