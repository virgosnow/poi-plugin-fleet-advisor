'use strict';

const nonempty=value=>typeof value==='string'&&value.trim().length>0;

// A game input guard, modal or unknown scene says nothing about plugin work.
// Only identify the document here; the renderer must still acquire its gate.
function isSnapshotAllowed(snapshot){
  return snapshot!=null&&typeof snapshot==='object'&&!Array.isArray(snapshot)&&
    nonempty(snapshot.frameId)&&Number.isFinite(snapshot.documentId)&&snapshot.documentId>0;
}

function classifySnapshot(snapshot){
  return isSnapshotAllowed(snapshot)
    ?{classification:'identified',reason:'Game document identified'}
    :{classification:'unknown',reason:'Game document identity unavailable'};
}

// CDP can retain the same webview and frame across a document navigation.
// Bind both target fields, frame and performance.timeOrigin; never match gaps.
function sameIdentity(before,after){
  return isSnapshotAllowed(before)&&isSnapshotAllowed(after)&&nonempty(before.id)&&nonempty(before.url)&&
    before.id===after.id&&before.url===after.url&&before.frameId===after.frameId&&before.documentId===after.documentId;
}

module.exports={classifySnapshot,isSnapshotAllowed,sameIdentity};
