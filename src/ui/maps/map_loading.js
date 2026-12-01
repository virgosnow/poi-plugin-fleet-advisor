'use strict';
const mapResources=require('../../host/map_resources');
const manifest=require('../../../data/sortie/maps/index.json');
const {phaseVisibility}=require('./phase_visibility');

module.exports=function createMapLoading(React,{getStore,createCache=()=>mapResources.createPoiMapResources()}){
  let cache;const useMutedRouteLayer=require('./muted_route_layer').createMutedRouteLayer(React);
  return function useMapLoading(area,active,phase){
    const [state,setState]=React.useState(null),[attempt,setAttempt]=React.useState(0);
    const ip=area?getStore()?.info?.server?.ip:undefined;
    React.useEffect(()=>{
      if(!area||!active||state?.area===area&&state.status==='ready')return;
      let alive=true;setState({area,status:'loading'});
      Promise.resolve().then(()=>{
        cache=cache||createCache();return cache.loadMap(manifest.maps[area],ip);
      }).then(result=>{if(alive)setState({area,...result});},error=>{
        if(alive)setState({area,status:'error',message:error.message?.startsWith('海图暂未加载')?error.message:'海图暂未加载，请检查网络后重试'});
      });
      return ()=>{alive=false;};
    },[area,active,ip,attempt]);
    const mutedRoutesImage=useMutedRouteLayer(active?area:null,state,phase);
    return {...(state?.area===area?state:{area,status:'loading'}),mutedRoutesImage,
      mutedRoutesPhase:phaseVisibility(area,phase)?phase:undefined,retry:()=>setAttempt(n=>n+1)};
  };
};
