'use strict';
const {BattleArchive}=require('../persistence/battle_archive');
const {accountKey}=require('../persistence/quest_progress');
const {BattlePrediction}=require('../../application/battle_prediction');
const {BattleRecorder}=require('./battle_recorder');
const {importReports}=require('../persistence/battle_import');

class BattleHistory{
  constructor(directory,{now=Date.now,getCacheLimit,updateGate,onChange=()=>{}}={}){
    this.key=null;this.generation=0;this.closed=false;this.importing=null;this.onChange=onChange;
    this.archive=new BattleArchive(directory,{getCacheLimit,updateGate,onChange});
    this.prediction=new BattlePrediction({now});
    this.recorder=new BattleRecorder({now,forecast:(store,context)=>this.prediction.take(store,context),
      save:(store,record)=>this.save(store,record)});
  }
  resetSession(){
    this.key=null;this.generation++;this.recorder.resetSession();this.prediction.resetSession();
  }
  bind(store){
    if(this.closed)return null;
    const key=accountKey(store);
    if(this.key!==key){this.resetSession();this.key=key;}
    return key;
  }
  observeRequest(detail,store){if(this.bind(store))this.recorder.observeRequest(detail,store);}
  observe(detail,store){if(this.bind(store))this.recorder.observe(detail,store);}
  save(store,record){
    // Bind before yielding. The archive reports failed writes via inspect/onChange;
    // a full disk must not interrupt unrelated observation consumers.
    if(this.key&&this.key===accountKey(store))this.archive.upsert(this.key,record).catch(()=>{});
  }
  import(directory,key,current){
    if(this.importing)return {busy:true};
    const generation=this.generation;
    const valid=()=>!this.closed&&this.key===key&&this.generation===generation&&current();
    this.importing=importReports(directory,this.archive,key,valid).finally(()=>{this.importing=null;this.onChange();});
    this.onChange();return this.importing;
  }
  clear(){
    // Invalidate the importer and any in-flight sortie before enqueuing the
    // delete. Later results cannot upsert the erased snapshot on return.
    this.resetSession();return this.archive.clear();
  }
  async dispose(){
    this.closed=true;this.resetSession();this.recorder.dispose();
    try{await this.importing;}finally{await this.archive.dispose();}
  }
  adopt(){
    const undo=[],revert=()=>{while(undo.length)undo.pop()();};
    try{
      for(const [object,Type] of [[this.archive,BattleArchive],[this.recorder,BattleRecorder],[this.prediction,BattlePrediction]]){
        const previous=Object.getPrototypeOf(object);
        Object.setPrototypeOf(object,Type.prototype);undo.push(()=>Object.setPrototypeOf(object,previous));
      }
      return revert;
    }catch(e){revert();throw e;}
  }
}
module.exports={BattleHistory};
