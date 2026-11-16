'use strict';
function withArrivalNotes(result,noteLines){
  const branches=noteLines.filter(row=>row.nodes);
  if(branches.length===1&&Number.isFinite(branches[0].probability)&&branches[0].probability>=1-1e-9)
    noteLines=noteLines.filter(row=>!row.nodes&&row.kind!=='probabilitySummary');
  return {...result,noteLines,note:noteLines.map(row=>row.nodes?`${row.nodes.join('→')} ${row.value}`:row.text).join('\n')};
}

module.exports={withArrivalNotes};
