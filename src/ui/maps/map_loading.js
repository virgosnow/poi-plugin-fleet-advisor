'use strict';
const mapResources=require('../../host/map_resources');
const manifest=require('../../../data/sortie/maps/index.json');
const {phaseVisibility}=require('./phase_visibility');

const {createUiWork,isUpdatePaused}=require('../update_work');
module.exports=function createMapLoading(React,{getStore,getController,createCache=mapResources.createPoiMapResources}){
  const work=createUiWork(getController,'map_load');
  let cache,cacheGate;const useMutedRouteLayer=require('./muted_route_layer').createMutedRouteLayer(React,work);
  return function useMapLoading(area,active,phase){
    const service=getController?.(),gate=service?.updateGate;
    active=active&&!isUpdatePaused(service);
    const [state,setState]=React.useState(null),[attempt,setAttempt]=React.useState(0);
    const ip=area&&active?getStore()?.info?.server?.ip:undefined;
    React.useEffect(()=>{
      if(!area||!active||state?.area===area&&state.status==='ready')return;
      let alive=true;
      work(async()=>{
        setState({area,status:'loading'});
        try{
          if(!cache||cacheGate!==gate){cache=createCache({updateGate:gate});cacheGate=gate;}
          const result=await cache.loadMap(manifest.maps[area],ip);
          if(alive)setState({area,...result});
        }catch(error){
          if(alive&&error.code!=='BUSY')setState({area,status:'error',message:error.message?.startsWith('海图暂未加载')?error.message:'海图暂未加载，请检查网络后重试'});
        }
      })();
      return ()=>{alive=false;};
    },[area,active,ip,attempt,gate]);
    const mutedRoutesImage=useMutedRouteLayer(active?area:null,state,phase);
    return {...(state?.area===area?state:{area,status:'loading'}),mutedRoutesImage,
      mutedRoutesPhase:phaseVisibility(area,phase)?phase:undefined,retry:()=>setAttempt(n=>n+1)};
  };
};
