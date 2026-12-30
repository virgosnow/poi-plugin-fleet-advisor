'use strict';

// A different thread can handle the final comparison. Most visits repeat
// the same fuel, ammo, morale and engagement values. Index the original
// numbers per seed so no fractional modifier is rounded in transit.
const header=7;
function pack(entries,n){
  const codes=new Uint8Array(entries.length*(header+4*n)),indices=new Map();
  let i=0;
  function write(value){
    let index=indices.get(value);
    if(index===undefined){index=indices.size;indices.set(value,index);}
    codes[i++]=index;
  }
  for(const {sample,index,inputs:p} of entries){
    write(sample);write(index);write(p.engagement);
    write(p.ammo);write(p.fuel);write(p.specialUsed);write(p.smokeLevel);
    for(let j=0;j<n;j++){
      write(p.initialHp[j]);write(p.conditions[j]);
      write(p.ammoByShip?.[j]);write(p.fuelByShip?.[j]);
    }
  }
  // An unusual input can always take the full simulation path.
  if(indices.size>256)return null;
  return {codes,values:[...indices.keys()]};
}
function* unpack({codes,values,n}){
  let i=0;
  const read=()=>values[codes[i++]];
  while(i<codes.length){
    const sample=read(),index=read(),engagement=read();
    const ammo=read(),fuel=read(),specialUsed=read(),smokeLevel=read();
    const initialHp=[],conditions=[],ammoByShip=[],fuelByShip=[];
    for(let j=0;j<n;j++){
      initialHp.push(read());conditions.push(read());
      ammoByShip.push(read());fuelByShip.push(read());
    }
    yield {sample,index,inputs:{engagement,initialHp,conditions,ammo,fuel,specialUsed,smokeLevel,
      ammoByShip:ammoByShip[0]===undefined?undefined:ammoByShip,
      fuelByShip:fuelByShip[0]===undefined?undefined:fuelByShip}};
  }
}
module.exports={pack,unpack};
