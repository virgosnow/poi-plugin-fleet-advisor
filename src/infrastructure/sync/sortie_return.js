'use strict';
const SETTLE_MS=2000;
// Observe the game's own responses; a normal port refresh or login is not a
// sortie return. The sequence survives hidden workbench pages in this session.
class SortieReturnObserver{
  constructor({now=()=>Date.now()}={}){this.account=null;this.active=false;this.revision=0;this.awaitingIdle=false;this.returnAt=null;this.now=now;}
  reset(){this.account=null;this.active=false;this.awaitingIdle=false;this.returnAt=null;}
  settling(){return this.returnAt!=null&&this.now()-this.returnAt<SETTLE_MS;}
  observe(event,store){
    const account=store?.info?.basic?.api_member_id??null;
    if(this.account!==null&&account!==null&&this.account!==account)this.reset();
    if(account!==null)this.account=account;
    const path=String(event?.path||'').split('?')[0];
    const result=event?.body?.api_result;
    if(result!==undefined&&Number(result)!==1)return;
    if(/\/api_req_map\/start$/.test(path)){this.active=true;this.awaitingIdle=false;return;}
    if(/\/api_port\/port$/.test(path)){
      if(this.active){
        this.active=false;this.awaitingIdle=true;this.revision++;this.returnAt=this.now();
      }
      return;
    }
    const statuses=store?.sortie?.sortieStatus;
    if(Array.isArray(statuses)){
      if(!statuses.some(Boolean))this.awaitingIdle=false;
      else if(!this.awaitingIdle)this.active=true;
    }
  }
}
module.exports={SortieReturnObserver};
