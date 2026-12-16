'use strict';
const {Session}=require('../execution/session');
const {trackWork}=require('../infrastructure/update_gate');
const {resolvePlan,restoreOrganization}=require('../execution/organize');
const {createFleetPlanner}=require('../domain/fleet/fleet_plan');
const {restoreEquipment}=require('../execution/equipment');
const {enterScreen}=require('../execution/navigation');
const {canFallback,recoverImageScreen}=require('../execution/recognition_fallback');
const {planLandBases,assertExecutable}=require('../domain/fleet/land_base_execution_plan');
const {baseInventory}=require('../domain/fleet/land_base_inventory');
const landBase=require('../execution/land_base');
const {fleetSupplyTargets,supplyFleet}=require('../execution/fleet_supply');
const {createLandBaseRecoveryGuard}=require('../execution/land_base_recovery');

// Returning home is best effort unless the game requires the player to handle
// an expedition return, which must be reported as an interrupted operation.
const ignoreReturnHomeFailure=error=>{if(error?.code==='EXPEDITION_RETURN_REQUIRED')throw error;};

class Controller {
  constructor({getStore,createHost,createObserver,onProgress=()=>{},onDiagnostic=()=>{},updateGate}) {
    this.getStore=getStore;this.createHost=createHost;this.createObserver=createObserver;this.onProgress=onProgress;this.onDiagnostic=onDiagnostic;
    this.updateGate=updateGate;this.pending=new Set();
    this.planner=createFleetPlanner(getStore,{resolveOrganization:resolvePlan});
    this.running=false;this.disposed=false;
  }
  preview(kind,scheme,options={}) {
    const plan=this.planner.preview(kind,scheme);
    if(!options.landBase)return plan;
    if(kind!=='fleet')throw Error('基地方案仅支持舰队应用');
    const base=planLandBases(this.getStore(),options.landBase);
    if(!baseInventory(this.getStore().info))throw Error('基地库存资料不完整');
    assertExecutable(base);
    const fleetItems=new Set(plan.pinned.eq.ships.flatMap(ship=>[...(ship.slots||[]),ship.ex]).filter(id=>Number.isSafeInteger(id)&&id>0));
    if(base.bases.some(row=>row.desired.some(id=>id>0&&fleetItems.has(id))))throw Error('舰队与基地方案重复使用同一装备');
    return {...plan,landBase:base,done:plan.done&&base.changed===0,changed:plan.changed+base.changed};
  }
  // Session deadlines and synchronous stop() can return before their host or
  // observer promises. Keep the original work alive through final settlement.
  watch(promise){
    const task=Promise.resolve(promise);
    const gate=this.updateGate,release=gate&&!gate.closed&&!gate.isHeld?gate.enter('execution'):null;
    this.pending.add(task);
    const done=()=>{this.pending.delete(task);release?.();};
    task.then(done,done);
    return task;
  }
  async run(kind,scheme,options={}){
    return trackWork(this.updateGate,()=>this.execute(kind,scheme,options),'execution',this.pending);
  }
  async execute(kind,scheme,{operationWaitMs=0,recognitionMode='controls',landBase:baseRequest}={}) {
    if(this.running||this.disposed||this.cleanupFailure)throw new Error('Assistant busy or disabled');
    if(!['image','controls'].includes(recognitionMode))throw Error('Unsupported recognition mode');
    this.running=true;this.cancelled=false;this.fallbackUsed=false;this.initialFallback=null;
    const started=performance.now();let success=false;
    try {
      if(kind==='fleet'){
        const result=await this.runFleet(scheme,{operationWaitMs,recognitionMode,landBase:baseRequest});
        if(result.metrics)result.metrics={...result.metrics,startupMs:result.metrics.started-started,totalMs:performance.now()-started};
        success=true;return result;
      }
      const plan=this.preview(kind,scheme);
      if(plan.done){success=true;return {ok:true,done:true,changed:0};}
      const pinned={fleet:plan.fleet,ships:kind==='organization'?plan.targets.map(id=>({id})):
        plan.ships.map(s=>({id:s.shipId,slots:s.want.slots,ex:s.want.ex===0?'empty':s.want.ex}))};
      this.host=this.createHost();
      await this.host.start();
      if(this.cancelled)throw new Error('Run stopped');
      await this.startExecutionObserver(recognitionMode);
      if(this.cancelled)throw new Error('Run stopped');
      const operations=kind==='equipment'?plan.ships.reduce((n,s)=>n+s.ops.length,0):plan.targets.length;
      this.createSession({operationWaitMs,recognitionMode,timeoutMs:Math.max(180000,operations*30000)});
      if(this.initialFallback)await recoverImageScreen(this.session);
      const result=await this.runStage(kind,()=> (kind==='organization'?restoreOrganization:restoreEquipment)(this.session,pinned));
      await this.runStage('return-home',()=>this.returnHomeAndPark()).catch(ignoreReturnHomeFailure);
      success=true;
      return {...result,metrics:{...this.session.metrics,startupMs:this.session.metrics.started-started,totalMs:performance.now()-started}};
    } finally {
      try{
        if(this.session)this.session.stop();
      }finally{
        const cleanup=await Promise.allSettled([
          (async()=>this.host?.dispose())(),!success&&this.releaseObserver()
        ]);
        const failure=cleanup.find(row=>row.status==='rejected');
        this.host=null;this.session=null;this.running=false;
        if(failure){this.cleanupFailure=failure.reason;throw failure.reason;}
      }
    }
  }
  releaseObserver(){
    const observer=this.observer;this.observer=null;
    if(!observer)return;
    return this.watch((async()=>{
      try{await observer.dispose();}catch(error){this.cleanupFailure=error;throw error;}
    })());
  }
  async startObserver(mode){
    if(this.observer&&this.observerMode!==mode)await this.releaseObserver();
    if(this.cancelled||this.disposed)throw Error('Run stopped');
    this.observerMode=mode;
    if(!this.observer)this.observer=this.createObserver(this.host,mode);
    await this.observer.start(this.host);
  }
  fallbackEvent(phase,error){
    this.onProgress({phase:'recognition-fallback',detail:'控件识别不可用，切换图像识别继续'});
    try{this.onDiagnostic({phase:'recognition-fallback',stage:'switch',executionPhase:phase,
      code:error.code,...(error.diagnostics?{diagnostics:error.diagnostics}:{})});}catch(_){}
    return {from:'controls',to:'image',phase,code:error.code,kind:error.diagnostics?.kind};
  }
  async startExecutionObserver(mode){
    try{await this.startObserver(mode);}
    catch(error){
      if(mode!=='controls'||this.cancelled||error.code!=='CONTROL_RECOGNITION_UNAVAILABLE')throw error;
      this.host.check();this.fallbackUsed=true;this.initialFallback=this.fallbackEvent('startup',error);
      await this.startObserver('image');
    }
  }
  createSession({recognitionMode,...options}){
    this.session=new Session(this.host,this.observer,{...options,watch:promise=>this.watch(promise),onProgress:this.onProgress,onDiagnostic:this.onDiagnostic,allowControlFallback:this.observerMode==='controls'});
    Object.assign(this.session.metrics,{recognitionMode,finalRecognitionMode:this.observerMode,
      recognitionFallbacks:this.initialFallback?[this.initialFallback]:[]});
    if(this.initialFallback)this.session.resetImagePicker=true;
  }
  async strictRecovery(action){
    const session=this.session,validate=session.validate;
    session.validate=()=>{validate?.();session.validateRecovery?.();};
    try{session.check();return await action();}
    finally{session.validate=validate;}
  }
  async runStage(phase,execute,{recoverHome,allowImageFallback=true}={}){
    const before=this.session.metrics.confirmedMutations||0;
    const priorRestart=this.session.restartControlStage;
    this.session.restartControlStage=true;
    try{
    try{return await execute();}
    catch(first){
      let error=first;
      if(this.fallbackUsed||!canFallback(this.session,error))throw error;
      // Recheck the old stage's entire expected state before accepting a new
      // checkpoint. Unknown submissions and external changes never authorize
      // a second attempt, even if image recognition could read the screen.
      this.session.check();
      this.session.validateRecovery?.();
      if(this.host.inputBusy||this.host.monitor?.expected||this.host.monitor?.closed)throw error;
      // A control retry restarts the stage from a confirmed home screen, not
      // from a picker whose context and coordinates may no longer be valid.
      this.session.metrics.controlObservationRetries=(this.session.metrics.controlObservationRetries||0)+1;
      this.onProgress({phase:'recognition-retry',returningHome:true,detail:'控件识别失败，返回母港后重试'});
      try{
        this.session.controlRecoveryActive=true;
        await this.strictRecovery(()=>recoverHome?recoverHome():enterScreen(this.session,'home'));
        this.session.check();
        this.session.validateRecovery?.();
      }catch(recoveryError){
        if(!allowImageFallback||!canFallback(this.session,recoveryError)){
          // Preserve the original recognition failure when the guarded
          // recovery itself must stop on a pending local edit.
          if(recoveryError!==first){
            recoveryError.cause=first;
            if(first.stack)recoveryError.stack+='\n原始操作错误：'+first.stack;
          }
          throw recoveryError;
        }
        error=recoveryError;
      }finally{this.session.controlRecoveryActive=false;}
      if(error===first){
        try{
          const completed=(this.session.metrics.confirmedMutations||0)-before;
          const result=await execute();
          return result&&typeof result.changed==='number'?{...result,changed:completed+result.changed}:result;
        }catch(retryError){
          if(!allowImageFallback||!canFallback(this.session,retryError))throw retryError;
          error=retryError;
        }
      }
      this.session.check();
      this.session.validateRecovery?.();
      if(this.host.inputBusy||this.host.monitor?.expected||this.host.monitor?.closed)throw error;
      const completed=(this.session.metrics.confirmedMutations||0)-before;
      if(first.diagnostics&&error!==first){
        const original=first.diagnostics;
        first.diagnostics={...original,controlRetry:{attempts:2,first:original,...(error.diagnostics?{recovery:error.diagnostics}:{})}};
        first.stack+='\nControl retry diagnostics: '+JSON.stringify(first.diagnostics.controlRetry);
        try{this.onDiagnostic({phase:'control-recognition',stage:'retry-timeout',diagnostics:first.diagnostics});}catch(_){}
      }
      this.fallbackUsed=true;
      const event=this.fallbackEvent(phase,first);
      await this.session.bounded(this.startObserver('image'),30000);
      this.session.useImageObserver(this.observer);
      this.session.metrics.finalRecognitionMode='image';
      this.session.metrics.recognitionFallbacks.push(event);
      await this.strictRecovery(()=>recoverImageScreen(this.session));
      this.session.validateRecovery?.();
      // The pinned instance scheme is unchanged. The existing planner skips
      // verified completed positions/slots, including borrowed equipment.
      const result=await execute();
      return result&&typeof result.changed==='number'?{...result,changed:completed+result.changed}:result;
    }
    }finally{this.session.restartControlStage=priorRestart;}
  }
  // Best-effort return to the home port so the next task (or the user)
  // starts from a known place. The run itself already succeeded, so a failed
  // or interrupted return normally does not fail it. Parks the cursor at the top-left
  // corner so no button stays highlighted.
  async returnHomeAndPark() {
    if(!this.session)return;
    this.onProgress({phase:'return-home'});
    await enterScreen(this.session,'home');
    await this.session.input(0,0,undefined,'hover');
  }

  // Resolve every target before the first input. Keep exact ship/equipment
  // IDs across stages, and own resources only in run()'s finally block.
  async runFleet(scheme,{operationWaitMs=0,recognitionMode='controls',landBase:baseRequest}={}) {
    const pinnedBase=baseRequest?structuredClone(baseRequest):null;
    const plan=this.preview('fleet',scheme,{landBase:pinnedBase}), {org,eq}=plan.pinned;
    const stages={organization:{done:true,changed:0},equipment:{done:true,changed:0}};
    const supplyShips=org.ships.map(ship=>ship.id);
    if(plan.done&&fleetSupplyTargets(this.getStore(),plan.fleet,supplyShips).length===0)return {ok:true,done:true,changed:0,stages};
    if(plan.landBase?.changed&&recognitionMode!=='controls')throw Error('基地航空队自动配置需要控件识别，请在游戏中手动配置');
    const baseBefore=plan.landBase?.changed?JSON.stringify([baseInventory(this.getStore().info),this.getStore().info.airbaseRelocations,
      this.getStore().info.airbase?.map(row=>[row.api_area_id,row.api_rid,row.api_action_kind,row.api_name,
        row.api_plane_info?.map(slot=>[slot.api_squadron_id,slot.api_count,slot.api_max_count])])]):null;
    const equipmentSnapshot=JSON.stringify(Object.entries(this.getStore().info.ships).map(([id,s])=>[id,s.api_slot,s.api_slot_ex]));
    this.host=this.createHost();
    await this.host.start();if(this.cancelled)throw new Error('Run stopped');
    await this.startExecutionObserver(recognitionMode);if(this.cancelled)throw new Error('Run stopped');
    if(plan.landBase?.changed&&this.observerMode!=='controls')throw Error('基地航空队控件识别不可用，未开始配置');
    const ops=plan.equipment.ships.reduce((n,s)=>n+s.ops.length,0)+org.ships.length+(plan.landBase?.changed||0);
    this.createSession({operationWaitMs,recognitionMode,timeoutMs:Math.max(180000,ops*30000+30000)});
    if(this.initialFallback)await recoverImageScreen(this.session);
    this.onProgress({phase:'organization-start',fleet:plan.fleet,targets:plan.organization.targets});
    if(!plan.organization.done) {
      stages.organization=await this.runStage('organization',()=>restoreOrganization(this.session,org));
      this.onProgress({phase:'organization-ready',fleet:plan.fleet});
      // Equipment navigation switches directly using the verified native
      // organization side menu, without a home-port round trip.
    }else this.onProgress({phase:'organization-ready',fleet:plan.fleet});
    this.session.check();
    if(JSON.stringify(Object.entries(this.getStore().info.ships).map(([id,s])=>[id,s.api_slot,s.api_slot_ex]))!==equipmentSnapshot)
      throw new Error('Equipment changed during organization stage');
    if(eq.ships.length)stages.equipment=await this.runStage('equipment',()=>restoreEquipment(this.session,eq));
    if(fleetSupplyTargets(this.getStore(),plan.fleet,supplyShips).length){
      if(this.observerMode!=='controls')throw Error('舰队自动补给需要控件识别；请手动补给并核对已应用的编成');
      this.onProgress({phase:'fleet-supply',fleet:plan.fleet});
      stages.supply=await this.runStage('fleet-supply',()=>supplyFleet(this.session,{fleet:plan.fleet,ships:supplyShips}),{allowImageFallback:false});
    }
    if(plan.landBase?.changed){
      if(this.observerMode!=='controls')throw Error('基地航空队需要控件识别；舰队可能已更改，请核对');
      if(JSON.stringify([baseInventory(this.getStore().info),this.getStore().info.airbaseRelocations,
        this.getStore().info.airbase?.map(row=>[row.api_area_id,row.api_rid,row.api_action_kind,row.api_name,
          row.api_plane_info?.map(slot=>[slot.api_squadron_id,slot.api_count,slot.api_max_count])])])!==baseBefore)
        throw Error('基地航空队状态已变化，停止配置；舰队可能已更改，请核对');
      stages.landBase={changed:0};
      let inventory=baseInventory(this.getStore().info),location=null;
      const baseGuard=createLandBaseRecoveryGuard(this.getStore),previousRecovery=this.session.validateRecovery,previousValidate=this.session.validate;
      this.session.validateRecovery=()=>{previousRecovery?.();baseGuard.validate();};
      this.session.validate=()=>{previousValidate?.();if(!this.session.pendingMutation)baseGuard.validate();};
      const recoverBaseHome=async area=>{
        if(this.session.landBaseLocalEditPending)throw Object.assign(new Error('基地行动方式存在未提交改动，请先在游戏中核对'),{code:'LAND_BASE_PENDING_EDIT'});
        await this.session.until('airbase-recovery',{area},reading=>reading.valid,6000);
        await enterScreen(this.session,'home');location=null;
      };
      try{
      const cross=plan.landBase.crossOperations||[],supplyBases=new Set(cross.flatMap(op=>[op.base,op.sourceBase]));
      for(const op of cross){
        let completed=false;
        const result=await this.runStage('land-base',async()=>{
          if(completed)return {ok:true,changed:0};
          this.session.check();
          if(!location)await landBase.enterBase(this.session,op.areaId,op.base);
          else if(location.area!==op.areaId)throw Error('基地海域已变化，停止配置');
          else if(location.open)await landBase.selectBase(this.session,op.areaId,op.base,location.base);
          else await landBase.openBaseFromArea(this.session,op.areaId,op.base);
          location={area:op.areaId,base:op.base,open:true};
          const exchange=await landBase.exchangeBaseAircraft(this.session,{operation:op,verifiedInventory:baseGuard.inventory(),
            onCheckpoint:value=>{baseGuard.checkpoint(value);inventory=value.inventory;completed=true;}});
          return exchange;
        },{allowImageFallback:false,recoverHome:()=>recoverBaseHome(op.areaId)});
        stages.landBase.changed+=result.changed;
      }
      for(const base of plan.landBase.bases.filter(row=>row.operations.length||row.modeChange||row.needsSupply||supplyBases.has(row.rid))){
        this.session.check();
        if(JSON.stringify(baseInventory(this.getStore().info))!==JSON.stringify(inventory))throw Error('基地库存已变化，停止配置');
        const target=pinnedBase.bases.find(row=>row.rid===base.rid);
        this.onProgress({phase:'land-base',base:base.rid});
        const result=await this.runStage('land-base',async()=>{
          if(!location)await landBase.enterBase(this.session,base.areaId,base.rid);
          else if(location.area!==base.areaId)throw Error('基地海域已变化，停止配置');
          else if(location.open)await landBase.selectBase(this.session,base.areaId,base.rid,location.base);
          else await landBase.openBaseFromArea(this.session,base.areaId,base.rid);
          return landBase.configureOpenBase(this.session,{area:pinnedBase.area,base:target,verifiedInventory:baseGuard.inventory(),onCheckpoint:baseGuard.checkpoint,
            supplyAfterExchange:supplyBases.has(base.rid)});
        },{allowImageFallback:false,recoverHome:()=>recoverBaseHome(base.areaId)});
        stages.landBase.changed+=result.changed;
        location={area:base.areaId,base:base.rid,open:result.panelOpen??!base.modeChange};
        const expected=structuredClone(inventory),row=expected.find(item=>item.area===base.areaId&&item.base===base.rid);
        for(const op of base.operations){
          const dest=row.slots.find(slot=>slot.slot===op.slotId);
          if(op.kind==='set'){
            const observed=baseInventory(this.getStore().info)?.find(item=>item.area===base.areaId&&item.base===base.rid)?.slots.find(slot=>slot.slot===op.slotId);
            if(!observed||observed.item!==op.itemId||![1,2].includes(observed.state))throw Error('基地飞机状态未确认');
            dest.item=op.itemId;dest.state=observed.state;
          }
          else if(op.kind==='swap'){
            const source=row.slots.find(slot=>slot.slot===op.sourceSlotId);
            [source.item,dest.item]=[dest.item,source.item];[source.state,dest.state]=[dest.state,source.state];
          }
        }
        inventory=baseInventory(this.getStore().info);
        if(JSON.stringify(inventory)!==JSON.stringify(expected))throw Error('基地库存未按预期更新，请核对后重试');
      }
      if(location?.open){
        const area=location.area;
        await this.runStage('land-base',()=>location?.open?landBase.closeBase(this.session,location.area,location.base):undefined,
          {allowImageFallback:false,recoverHome:()=>recoverBaseHome(area)});
      }
      const observed=this.getStore().info.airbase;
      for(const base of plan.landBase.bases){
        const live=observed.find(row=>row.api_area_id===base.areaId&&row.api_rid===base.rid);
        if(!live||live.api_action_kind!==base.mode||base.desired.some((id,i)=>live.api_plane_info?.find(slot=>slot.api_squadron_id===i+1)?.api_slotid!==id))
          throw Error('基地航空队最终状态不一致，请核对后重试');
      }
      }finally{this.session.validate=previousValidate;this.session.validateRecovery=previousRecovery;}
    }
    await this.runStage('return-home',()=>this.returnHomeAndPark()).catch(ignoreReturnHomeFailure);
    this.onProgress({phase:'fleet-complete',fleet:plan.fleet});
    return {ok:true,done:true,changed:stages.organization.changed+stages.equipment.changed+(stages.supply?.changed||0)+(stages.landBase?.changed||0),stages,metrics:{...this.session.metrics}};
  }

  requestStop(){
    this.cancelled=true;
    // A successful run can be disposing its host while retaining its warm
    // observer. Drop the reference synchronously, but track the actual exit.
    try{if(this.session)this.session.stop();else if(this.host)this.host.cancel();}
    finally{this.releaseObserver();}
  }
  stop(){
    const release=this.updateGate?.enter('execution');
    try{
      this.requestStop();
      // A request already sent to the server cannot be cancelled. Capture
      // the current store for diagnostics; do not report a rollback.
      return {stopped:true,fleets:this.getStore().info.fleets};
    }finally{release?.();}
  }
  async dispose(){
    this.disposed=true;
    try{this.requestStop();}
    finally{while(this.pending.size)await Promise.allSettled([...this.pending]);}
    if(this.cleanupFailure)throw this.cleanupFailure;
  }
}
module.exports={Controller};
