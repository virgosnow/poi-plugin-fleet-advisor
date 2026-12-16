'use strict';

const manifest=require('../../../data/sortie/maps/index.json');
const {phaseVisibility}=require('./phase_visibility');
const cache=new Map(),CACHE_LIMIT=8;

function loadImage(doc,src){
  return new Promise((resolve,reject)=>{
    const image=doc.createElement('img');
    const timer=setTimeout(()=>{
      image.onload=image.onerror=null;image.removeAttribute('src');reject(Error('Map image load timed out'));
    },10000);
    image.onload=()=>{clearTimeout(timer);resolve(image);};
    image.onerror=()=>{clearTimeout(timer);reject(Error('Map image unavailable'));};
    image.src=src;
  });
}

// Route sprites are clipped atlas fragments. Their muted SVG filter replaces
// every RGB channel with the same constant while retaining source alpha.
async function renderMutedRoutes(map,parts,doc,{readImage=loadImage,lineKeys}={}){
  if(!map||!parts?.length||!doc?.createElement)throw Error('Map resources unavailable');
  // A failed stage must not finish the layer while sibling decodes are live.
  const loaded=await Promise.allSettled(parts.map(async part=>readImage(doc,part.image)));
  const failure=loaded.find(row=>row.status==='rejected');if(failure)throw failure.reason;
  const images=loaded.map(row=>row.value);
  const canvas=doc.createElement('canvas');canvas.width=map.width;canvas.height=map.height;
  const ctx=canvas.getContext('2d');if(!ctx)throw Error('Map canvas unavailable');
  for(const [key,route] of Object.entries(map.lines)){
    if(lineKeys&&!lineKeys.has(key))continue;
    const sprite=route.sprite,frame=sprite.frame,source=sprite.spriteSourceSize,size=sprite.sourceSize;
    const index=parts.findIndex(part=>frame.y>=part.offsetY&&frame.y+frame.h<=part.offsetY+part.height);
    if(index<0||sprite.rotated)throw Error('Unsupported map sprite');
    ctx.save();ctx.beginPath();ctx.rect(route.x,route.y,size.w,size.h);ctx.clip();
    ctx.drawImage(images[index],frame.x,frame.y-parts[index].offsetY,frame.w,frame.h,
      route.x+source.x,route.y+source.y,frame.w,frame.h);
    ctx.restore();
  }
  ctx.globalCompositeOperation='source-in';ctx.fillStyle='rgb(51,69,92)';ctx.fillRect(0,0,map.width,map.height);
  return canvas.toDataURL('image/png');
}

function cachedMutedRoutes(area,parts,doc,phase){
  const map=manifest.maps[area];if(!map||!parts?.length)return Promise.resolve(null);
  const visibility=phaseVisibility(area,phase),lineKeys=visibility?.lineKeys;
  // Resources have already been verified against these immutable hashes.
  const key=area+':'+(visibility?phase:'all')+':'+map.resources.map(resource=>resource.sha256).join(':');
  if(cache.has(key)){const hit=cache.get(key);cache.delete(key);cache.set(key,hit);return hit;}
  const promise=renderMutedRoutes(map,parts,doc,{lineKeys}).catch(()=>{if(cache.get(key)===promise)cache.delete(key);return null;});
  cache.set(key,promise);if(cache.size>CACHE_LIMIT)cache.delete(cache.keys().next().value);
  return promise;
}

function createMutedRouteLayer(React,work){
  return function useMutedRouteLayer(area,asset,phase){
    const [result,setResult]=React.useState(null);
    React.useEffect(()=>{
      if(!area||asset?.area!==area||asset.status!=='ready'||typeof document==='undefined')return;
      let active=true;
      // Leave the original SVG routes visible while the shared layer is built.
      work(async()=>{
        const image=await cachedMutedRoutes(area,asset.parts,document,phase);
        if(active&&image)setResult({area,phase,parts:asset.parts,image});
      })();
      return()=>{active=false;};
    },[area,asset,phase]);
    return result?.area===area&&result.phase===phase&&result.parts===asset?.parts?result.image:null;
  };
}

module.exports={renderMutedRoutes,cachedMutedRoutes,createMutedRouteLayer};
