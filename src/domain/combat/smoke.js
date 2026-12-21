'use strict';
// https://wikiwiki.jp/kancolle/発煙装置(煙幕)#SmokeScreen
// Pg (2023-10-26) for activation, Pm (2024-03-12) for conditional sizes.
// Keep this leaf independent of fleet projection, badges and route simulation.
function generator(master){
  const name=master?.api_name;
  if(!name?.startsWith('発煙装置'))return 0;
  const compact=name.normalize('NFKC').replace(/\s/g,'');
  return compact==='発煙装置(煙幕)'?1:compact==='発煙装置改(煙幕)'?2:0;
}
function isSmoke(master){return generator(master)>0;}
function profile(store,projected){
  if(!Array.isArray(projected)||projected.length<4)return null;
  const flag=projected[0],raw=(flag?.ship??store?.info?.ships?.[flag?.id])?.api_lucky;
  const luck=Array.isArray(raw)?raw[0]:raw;
  if(!Number.isFinite(luck)||luck<0)return null;
  let n=0,tenths=0;
  for(const target of projected){
    if(!Array.isArray(target?.items))return null;
    for(const item of target.items){
      if(!item?.master?.api_name)return null;
      const value=generator(item.master);if(!value)continue;
      const stars=item.instance?.api_level;
      if(!Number.isInteger(stars)||stars<0||stars>10)return null;
      n+=value;tenths+=stars*(value===2?5:3);
    }
  }
  if(!n)return null;
  const root=Math.sqrt(luck),k=Math.ceil(root+tenths/10);
  // 1 - clamp(3.2 - .2k - n), in fifths to avoid spurious failures at 100%.
  const fifths=Math.max(0,Math.min(5,k+5*n-11));
  const pm=offset=>Math.min(100,3*Math.ceil(5*n+1.5*root+tenths/10-offset)+1);
  // A triple from n=2 at high improvement is unconfirmed; do not award it.
  const triple=n>=3?pm(15):0,double=n>=3?Math.min(30,100-triple):n===2?pm(5):0;
  return {rate:fifths/5,layers:[100-double-triple,double,triple].map(p=>p*fifths/500)};
}
function roll(reading,rng){
  if(!reading?.rate)return 0;
  const x=rng();if(x>=reading.rate)return 0;
  const [single,double,triple]=reading.layers;
  if(x<single)return 1;
  return triple>0&&x>=single+double?3:2;
}
module.exports={isSmoke,profile,roll};
