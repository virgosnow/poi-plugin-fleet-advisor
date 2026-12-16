(async()=>{
  // Evaluate in poi's MAIN renderer. Merely evaluating installs the helper.
  // __hotReload({dryRun:true,sourceRoot:'D:/Game/KancolleAI/poi-plugin-fleet-advisor'})
  // Use the CLI for mutations: it also binds the active instance and document.
  // Never invoke lifecycle hooks directly. Only the host loads and unloads
  // instances; the transaction checks their explicit completion receipts.
  const fs=require('fs'),path=require('path'),crypto=require('crypto');
  const hostRoot=path.dirname(require('url').fileURLToPath(location.href));
  const id='poi-plugin-fleet-advisor';
  const manager=require(path.join(hostRoot,'views/services/plugin-manager/index.js')).default;
  const pause=ms=>new Promise(resolve=>setTimeout(resolve,ms));
  function hostFiber(test) {
    const el=document.querySelector('.poi-tabs-container');
    let root=el?.[Object.keys(el).find(k=>k.startsWith('__reactFiber$'))];
    while(root?.return)root=root.return;
    const walk=fiber=>{
      if(!fiber)return null;
      return test(fiber)?fiber:walk(fiber.child)||walk(fiber.sibling);
    };
    return walk(root?.stateNode?.current||root);
  }
  const panel=()=>document.querySelector('.paa')||hostFiber(f=>f.tag===4&&f.stateNode?.containerInfo?.querySelector?.('.paa'))?.stateNode.containerInfo.querySelector('.paa');
  async function reopenNativeWindow() {
    await pause(100);
    const host=hostFiber(f=>typeof f.memoizedProps?.onOpenWindow==='function');
    const plugin=find();
    if(plugin&&host?.memoizedProps.isWindowMode?.(plugin)){
      host.memoizedProps.onOpenWindow(plugin);
      await pause(400);
      // poi can retain an open-window flag after the old portal unmounts.
      // Focusing that empty window does not recreate the plugin component.
      if(!panel()){
        const staleHost=hostFiber(f=>typeof f.memoizedProps?.onCloseWindow==='function');
        staleHost?.memoizedProps.onCloseWindow(plugin);
        await pause(250);
        hostFiber(f=>typeof f.memoizedProps?.onOpenWindow==='function')?.memoizedProps.onOpenWindow(find());
      }
    }
  }
  const find=()=>window.getStore().plugins.find(p=>p.id===id);
  const digest=v=>crypto.createHash('sha256').update(JSON.stringify(v)).digest('hex');
  const gameState=()=>{
    const info=window.getStore().info;
    return digest({fleets:info.fleets,ships:Object.entries(info.ships).map(([id,s])=>[id,s.api_slot,s.api_slot_ex])});
  };
  async function until(check,message) {
    const end=Date.now()+8000;
    while(Date.now()<end){const result=check();if(result)return result;await pause(50);}
    throw Error(message);
  }
  function mountedType() {
    const el=panel();if(!el)return null;
    let fiber=el[Object.keys(el).find(k=>k.startsWith('__reactFiber$'))];
    while(fiber){if(fiber.type?.name==='FleetAdvisorPanel')return fiber.type;fiber=fiber.return;}
    return null;
  }
  function setValue(el,value,prototype,event) {
    Object.getOwnPropertyDescriptor(prototype,'value').set.call(el,value);
    el.dispatchEvent(new Event(event,{bubbles:true}));
  }
  // Development-only reload preservation. Resolve the committed tree, then map
  // this source's leading useState hooks by name, never by hard-coded indices.
  const statusFields=['sourceFleet','shipDetails'];
  // Capture only live fields, including when reloading an older mounted version
  // that still has the retired JSON editor and local-library state hooks.
  const draftFields=['slots','fleet','area','purpose','target','phase','missionId','goal','incomeUnit','style','choices','excluded','sourceFleet','shipType','shipLock','draftContext','pathIndex','nodeId','mapRoute','autoRouteKey','routeDrafts','landBaseDrafts','includeLandBase','routeRulesOpen','combatDeferredPhase','routePhaseAnchor','shipDetails','attributeDetails','selectedQuests','completedQuests','expeditionCompleted','opponentId','questsOpen','practiceGoal','practiceFormation','trainingShipIds','openOpponents'];
  function workbenchHooks() {
    const el=panel();let root=el?.[Object.keys(el||{}).find(k=>k.startsWith('__reactFiber$'))];
    if(!root)return [];
    while(root.return)root=root.return;
    const found=[];
    const walk=fiber=>{
      if(!fiber)return;
      if(['Workbench','CurrentFleet','PracticePage'].includes(fiber.type?.name)){
        const componentSource=String(fiber.type),source=componentSource.split('React.useRef')[0];
        const names=[...source.matchAll(/\[\s*(\w+)\s*,\s*\w+\s*\]\s*=\s*React\.useState\(/g)].map(m=>m[1]);
        const hooks={};let hook=fiber.memoizedState;
        for(const name of names){
          if(!hook?.queue?.dispatch)throw Error('Workbench state layout changed; reload cancelled to preserve drafts');
          hooks[name]={value:hook.memoizedState,dispatch:hook.queue.dispatch};hook=hook.next;
        }
        if(fiber.type.name==='CurrentFleet'?!hooks.sourceFleet:!Array.isArray(hooks.slots?.value)||!hooks.fleet)throw Error('Cannot identify workbench draft');
        // Older expedition workbenches stored successful completion in a ref.
        // Carry it into the new state field without inferring it from the fleet.
        let legacyExpeditionCompleted;
        if(fiber.memoizedProps.kind==='expedition'&&!hooks.expeditionCompleted){
          const refs=[...componentSource.split('React.useEffect')[0].matchAll(/\b(\w+)\s*=\s*React\.useRef\(/g)].map(m=>m[1]);
          for(const name of refs){if(!hook)break;if(name==='prepared'){legacyExpeditionCompleted=hook.memoizedState?.current===true;break;}hook=hook.next;}
        }
        found.push({kind:fiber.memoizedProps.kind,hooks,legacyExpeditionCompleted});
      }
      walk(fiber.child);walk(fiber.sibling);
    };
    walk(root.stateNode?.current||root);return found;
  }
  function captureWorkbenches() {
    return workbenchHooks().map(({kind,hooks,legacyExpeditionCompleted})=>{
      if(hooks.working?.value)throw Error('Workbench is calculating; wait before updating');
      // These preferences belong to CurrentFleet; older editable workbenches
      // still carried unused copies before the retired editor was removed.
      const values=Object.fromEntries(draftFields.filter(name=>hooks[name]&&(kind==='manual'||!statusFields.includes(name))).map(name=>[name,hooks[name].value]));
      if(kind==='expedition'&&!hooks.expeditionCompleted&&legacyExpeditionCompleted!==undefined)values.expeditionCompleted=legacyExpeditionCompleted;
      return {kind,values:JSON.parse(JSON.stringify(values))};
    });
  }
  function workbenchesRestored(saved){
    const current=captureWorkbenches();
    return saved.every(before=>{
      const after=current.find(w=>w.kind===before.kind);
      if(after?.kind==='manual'&&!Object.hasOwn(after.values,'slots'))return after.values.sourceFleet===(before.values.sourceFleet||1)&&statusFields.filter(name=>Object.hasOwn(before.values,name)).every(name=>JSON.stringify(after.values[name])===JSON.stringify(before.values[name]));
      return after&&Object.entries(before.values).every(([name,value])=>
        before.kind==='practice'&&name==='practiceGoal'&&!Object.hasOwn(after.values,name)||
        JSON.stringify(after.values[name])===JSON.stringify(value));
    })&&current.every(after=>saved.some(before=>before.kind===after.kind)||after.kind==='practice');
  }
  async function restoreDraft(draft,check) {
    await until(()=>panel(),'Updated panel did not mount');
    if(draft?.workbenches?.length){
      // Activate the original page first. Its mount/resume effect can choose a
      // currently idle fleet; run that effect before restoring the user's
      // saved selection, including an expedition fleet already at sea.
      const mode=['自定义 JSON','编成方案'].includes(draft.mode)?'当前舰队':draft.mode;
      const tab=[...panel().querySelectorAll('.paa-tabs button')].find(b=>(b.getAttribute('aria-label')||b.textContent.trim())===mode);
      if(tab)tab.click();
      await pause(200);
      check();
      const current=workbenchHooks();
      for(const saved of draft.workbenches){
        const target=current.find(w=>w.kind===saved.kind);
        if(!target)throw Error('Updated workbench missing: '+saved.kind);
        for(const [name,value] of Object.entries(saved.values)){
          // The former practice goal selector was removed. Its value remains
          // in the backup; the new recommendation has one fixed objective.
          if(saved.kind==='practice'&&name==='practiceGoal'&&!target.hooks[name])continue;
          // The current-fleet page deliberately has no editable draft anymore.
          // Preserve its selection and disclosures while retaining both real drafts.
          if(saved.kind==='manual'&&!target.hooks.slots){
            if(statusFields.includes(name)&&target.hooks[name])target.hooks[name].dispatch(name==='sourceFleet'?value||1:value);
            continue;
          }
          if(!target.hooks[name])throw Error('Updated draft field missing: '+name);
          target.hooks[name].dispatch(value);
        }
        // First deployment of independent map preview: migrate only the
        // visible route selection; never regenerate or replace a fleet draft.
        if(saved.kind==='normal'&&!Object.hasOwn(saved.values,'mapRoute')&&target.hooks.mapRoute){
          const v=saved.values,context=v.draftContext?JSON.parse(v.draftContext):null;
          const choice=(v.choices||[]).find(c=>JSON.stringify(c.row?.scheme?.ships?.map(s=>s.id))===JSON.stringify(v.slots?.filter(Boolean).map(s=>s.id)));
          const route=context?.[1]===v.area?(v.area==='3-5'&&v.target==='boss'?v.style:choice?.row?.profile?.examples?.[0]?.join('>')||''):'';
          target.hooks.mapRoute.dispatch(route);
        }
      }
      await until(()=>{check();return workbenchesRestored(draft.workbenches);},'Workbench drafts were not fully restored');
      return;
    }
    // Nothing captured (user sat on a recommendation tab) — leave the fresh
    // panel on its default tab instead of forcing the editor open.
    if(!draft||!draft.text){
      const tab=[...panel().querySelectorAll('.paa-tabs button')].find(b=>(b.getAttribute('aria-label')||b.textContent.trim())===draft?.mode);
      if(tab)tab.click();
      return;
    }
    // The guided UI keeps the JSON editor on the 手动方案 tab; switch there
    // before restoring the draft (legacy single-editor panels skip this).
    const manual=[...panel().querySelectorAll('.paa-tabs button')]
      .find(b=>['手动方案','自定义 JSON','编成方案','当前舰队'].includes(b.textContent.trim()));
    if(manual)manual.click();
    await until(()=>panel()?.querySelector('textarea'),'Updated panel did not mount');
    const select=panel().querySelector('.paa-workbench:not([hidden]) .paa-wb-apply-controls select')||panel().querySelector('select');
    if(select&&draft.fleet!==undefined)setValue(select,draft.fleet,HTMLSelectElement.prototype,'change');
    await pause(50);
    setValue(panel().querySelector('textarea'),draft.text,HTMLTextAreaElement.prototype,'input');
    await pause(100);
  }
  async function previewSmoke() {
    const state=window.getStore(),root=find().pluginPath,observed=require(path.join(root,'src/host/store')).readStore(window);
    const controller=new (require(path.join(root,'src/application/controller')).Controller)({getStore:()=>observed});
    const docks=new Set((state.info.repairs||[]).map(d=>Number(typeof d==='object'?d.api_ship_id:d)));
    let scheme,plan;
    const available=id=>id>0&&state.info.ships[id]?.api_situation!==2&&!docks.has(Number(id));
    const assigned=new Set(state.info.fleets.flatMap(fleet=>fleet.api_ship));
    for(const [index,fleet] of state.info.fleets.entries()){
      if(Number(fleet.api_mission?.[0])!==0)continue;
      const ships=fleet.api_ship.filter(available);
      // A sole flagship can be in dock. Preview a reserve ship on the idle
      // deck in that case; the controller only builds a plan in memory.
      if(!ships.length){
        const reserve=Object.values(state.info.ships).find(ship=>ship&&available(ship.api_id)&&!assigned.has(ship.api_id));
        if(reserve)ships.push(reserve.api_id);
      }
      if(!ships.length)continue;
      const candidate={fleet:index+1,ships};
      try{const preview=controller.preview('fleet',candidate);scheme=candidate;plan=preview;break;}catch(_){/* Try another idle fleet. */}
    }
    if(!scheme)throw Error('No available idle fleet for read-only preview');
    if(panel().querySelector('.paa-current-status')){
      if(plan.organization.targets.join(',')!==scheme.ships.join(','))throw Error('Read-only fleet preview mismatch');
      const current=workbenchHooks().find(w=>w.kind==='manual'),fleet=current?.hooks.sourceFleet?.value||1;
      const preset=current?.hooks.sourcePreset?.value,ids=(preset!=null?state.info.presets?.api_deck?.[preset]?.api_ship||[]:state.info.fleets[fleet-1]?.api_ship||[]).filter(id=>id>0).slice(0,6);
      await until(()=>panel().querySelectorAll('.paa-current-status .paa-wb-ship').length===ids.length,'Current fleet status did not render');
      return;
    }
    const manual=[...panel().querySelectorAll('.paa-tabs button')]
      .find(b=>['手动方案','自定义 JSON','编成方案','当前舰队'].includes(b.textContent.trim()));
    if(manual)manual.click();
    await until(()=>panel()?.querySelector('textarea'),'Manual JSON editor did not mount for preview smoke');
    const destination=panel().querySelector('.paa-workbench:not([hidden]) .paa-wb-apply-controls select');
    if(destination)setValue(destination,String(scheme.fleet),HTMLSelectElement.prototype,'change');
    await pause(50);
    setValue(panel().querySelector('textarea'),JSON.stringify(scheme),HTMLTextAreaElement.prototype,'input');
    await pause(100);
    const workbench=panel().querySelector('.paa-workbench:not([hidden])');
    if(workbench){
      await until(()=>workbench.querySelectorAll('.paa-wb-ship').length===scheme.ships.length&&
        !workbench.querySelector('.paa-wb-apply')?.disabled,'Continuous JSON preview did not complete');
      return;
    }
    const button=[...panel().querySelectorAll('button')].find(b=>b.textContent.trim()==='预览变更');
    if(!button||button.disabled)throw Error('Unified preview button unavailable');
    button.click();
    await until(()=>panel()?.querySelector('.paa-status')?.dataset.state==='preview','Preview did not complete');
  }

  window.__hotReload=async function(options={}) {
    const {sourceRoot,dryRun=false,bootstrap}=options;
    if(window.__fleetAdvisorUpdateBusy)throw Error('An update is already running');
    const report={ok:false},frozen=new Map();
    const mutating=!dryRun&&bootstrap!=='export-drafts';
    try {
      const old=find(),el=panel();
      if(!old?.enabled||!old.isRead||old.isBroken||!el)throw Error('Open the enabled assistant panel before updating');
      const remote=require('@electron/remote');
      const webview=()=>remote.webContents.fromId(window.getStore('layout.webview.ref').getWebContentsId());
      const wc=webview(),before={id:wc.id,process:wc.getOSProcessId(),url:wc.getURL()};
      const identity=()=>{
        const live=webview();
        if(!live||live.isDestroyed?.()||live.id!==before.id||live.getOSProcessId()!==before.process||live.getURL()!==before.url)
          throw Error('Game webview identity changed');
        if(live.debugger.isAttached())throw Error('Game debugger is occupied; wait for active work to finish');
      };
      const original=require(old.pluginPath);
      const check=mod=>{
        identity();
        const live=find(),root=panel();
        if(!root||!live?.enabled||!live.isRead||live.isBroken||live.pluginPath!==old.pluginPath||
          live.reactClass!==mod.reactClass||mountedType()!==mod.reactClass||require(old.pluginPath)!==mod)
          throw Error('Plugin module, registry and mounted component disagree');
        if(root.querySelector('.paa-workspace[aria-busy=true]')||['running','stopping'].includes(root.querySelector('.paa-status')?.dataset.state))
          throw Error('Assistant is running; wait for it to finish');
      };
      check(original);
      if(mutating){
        if(typeof original.getUnloadCompletion!=='function')throw Error('Plugin cannot confirm unload completion; update refused');
        if(original.updateProtocol?.version!==1)throw Error('Replacement startup maintenance handshake unavailable; update refused');
        if(original.getUpdateGate?.()?.updateGateCoverage!=='complete-v1')throw Error('Incomplete plugin maintenance coverage; update refused');
      }
      if(!sourceRoot)throw Error('Missing source root');
      const tool=name=>require.resolve(path.join(path.resolve(sourceRoot),'tools/dev',name));
      for(const name of ['renderer-update.js','reload-transaction.js','live-update-files.js','bootstrap-drafts.js'])delete require.cache[tool(name)];
      const updater=require(tool('renderer-update.js'));
      if(mutating)window.__fleetAdvisorUpdateBusy=true;
      const ui={check,identity,gameState,store:()=>window.getStore(),
        async document(expected){
          identity();
          const frames=(wc.mainFrame?.framesInSubtree||[]).filter(frame=>{
            try{const url=new URL(frame.url);return ['http:','https:'].includes(url.protocol)&&
              (url.hostname==='kancolle-server.com'||url.hostname.endsWith('.kancolle-server.com'))&&
              ['/kcs2/index.php','/kcs2/index.html'].includes(url.pathname);}
            catch(_){return false;}
          });
          if(frames.length!==1||await frames[0].executeJavaScript('performance.timeOrigin')!==expected)
            throw Error('Game document changed during maintenance');
          identity();
        },
        capture(){
          const tab=panel()?.querySelector('.paa-tabs button[aria-pressed=true]');
          return {mode:tab?.getAttribute('aria-label')||tab?.textContent.trim()||'',workbenches:captureWorkbenches()};
        },
        freeze(){const root=panel();if(!frozen.has(root))frozen.set(root,root===el&&root.inert);root.inert=true;},
        async disable(mod){
          const live=find();
          if(live?.enabled){
            if(live.pluginPath!==old.pluginPath||live.reactClass!==mod.reactClass)throw Error('Refusing to disable an unexpected instance');
            await manager.disablePlugin(live);
          }
          await until(()=>!panel(),'Previous panel did not unmount');
        },
        load(){
          // A failed import can leave cached dependencies even without an
          // enabled instance. Only clear entries in this exact plugin tree.
          const root=path.resolve(old.pluginPath)+path.sep;
          for(const key of Object.keys(require.cache))if(key.startsWith(root))delete require.cache[key];
          return require(old.pluginPath);
        },
        enable:()=>manager.enablePlugin({...old,isBroken:false}),
        async mount(){await reopenNativeWindow();await until(()=>panel(),'New panel did not mount');},
        preview:previewSmoke,restore:restoreDraft,restored:draft=>workbenchesRestored(draft.workbenches)
      };
      return await updater.run({...options,original,old,ui,report});
    }catch(error){report.error=error.message;return report;}
    finally{
      if(report.backup)try{fs.writeFileSync(path.join(report.backup,'result.json'),JSON.stringify(report,null,2),{flag:'wx',mode:0o600});}
      catch(_){report.auditWriteFailed=true;}
      if(report.rollback!==false){
        for(const [root,inert] of frozen)root.inert=inert;
        if(mutating)window.__fleetAdvisorUpdateBusy=false;
      }
    }
  };
  return 'Updater ready. Inspect the plugin and reviewed file digest with dry-run.';
})()
