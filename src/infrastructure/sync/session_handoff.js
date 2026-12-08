'use strict';
const {account,portRelocations}=require('../persistence/basic_data_sync');

// Only in-memory data from this renderer is transferable. The opaque reader
// key binds account, game frame and document; no URL or credentials are saved.
function captureHandoff({reader,quest,basic,pending}){
  const session=reader?.sessionKey,verified=typeof session==='string'&&!!session&&reader.verifiedSessionKey===session;
  // A second reload can precede the new reader's identity check. Relay only
  // the previously verified record that was observed continuously since receipt.
  const carried=pending?.gapSafe&&pending.basic?.relocationsComplete&&(!session||session===pending.sessionKey)
    &&pending.receivedAt>=pending.basic.time&&pending.receivedAt-pending.basic.time<=30000?
    {...pending.basic,time:Date.now()}:null;
  if(!verified&&!carried)return null;
  const fresh=verified?basic?.snapshot():null;
  // A natural port can arrive before the background map reader's first tick.
  if(fresh?.relocationsComplete&&fresh.session===null)fresh.session=session;
  return {version:1,sessionKey:session||pending.sessionKey,quest:verified?quest?.snapshot()??null:null,
    basic:fresh?.relocationsComplete?fresh:carried||fresh||null};
}

function observeHandoff(value,event){
  const snapshot=value?.basic;if(!snapshot)return;
  const api=String(event.detail?.path||'').split('?')[0];
  if(event.type==='game.request'||event.type==='game.response'){
    if(api.startsWith('/kcsapi/api_get_member/'))return;
    if(api==='/kcsapi/api_port/port'){
      if(event.type==='game.request'){snapshot.relocationsComplete=false;return;}
      const body=event.detail?.body,data=body?.api_data??body;
      // While disabled there is no live store owner to bind this response.
      // Accept a new port record only for the account that made the handoff.
      if((body?.api_result==null||body.api_result===1)&&snapshot.key&&
        account({info:{basic:data?.api_basic}})===snapshot.key){
        const rows=portRelocations(data,snapshot.relocations);
        snapshot.relocations=rows;snapshot.relocationsComplete=rows!==null;return;
      }
    }
  }
  // Unknown traffic, aircraft changes, network errors and login transitions
  // cannot establish that a previously available aircraft is still available.
  if(event.type==='game.start')value.basic=null;
  else snapshot.relocationsComplete=false;
}

function watchGap(window,value){
  let closed=false;
  const types=['game.request','game.response','game.start','network.error','network.invalid.result'];
  const mark=event=>observeHandoff(value,event);
  for(const type of types)window.addEventListener(type,mark);
  const stop=()=>{if(closed)return;closed=true;clearTimeout(timer);for(const type of types)window.removeEventListener(type,mark);};
  const timer=setTimeout(stop,30000);
  value.finishGap=()=>{value.gapSafe=!closed&&!!value.basic?.relocationsComplete;
    value.receivedAt=Date.now();stop();delete value.finishGap;};
}

async function restoreHandoff({value,reader,quest,basic,getStore,isCurrent=()=>true}){
  if(value?.version!==1||typeof value.sessionKey!=='string'||!value.sessionKey)return false;
  const store=getStore();
  quest.view(store);
  const revision=quest.revision;
  const context=await reader.context({cached:true});
  if(!isCurrent()||!context.ready||!context.identityVerified||context.sessionKey!==value.sessionKey)return false;
  const current=getStore();
  // view() may itself notice an account or cycle change; always check the
  // resulting revision before restoring any older snapshot.
  quest.view(current);
  // Plugin unload leaves an observation gap. Same account and document prove
  // ownership, not freshness. Keep task rows only as partial information and
  // require a fresh complete read. Practice and other basic data are reread.
  if(!quest.hasComplete(current)&&quest.revision===revision&&value.quest)quest.restore({...value.quest,complete:false},current);
  if(value.gapSafe&&value.basic?.relocationsComplete)basic?.restoreRelocations(value.basic,current,value.sessionKey,value.receivedAt);
  return true;
}
module.exports={captureHandoff,observeHandoff,restoreHandoff,watchGap};
