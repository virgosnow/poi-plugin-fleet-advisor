'use strict';
// Recipes are local to a FAC1 table. Destinations are not part of the
// calculation key: the same attack may move when another ship changes gear.
function recipes(incremental=false){
  const data=[],floats=new Float64Array(3),bits=new Uint32Array(floats.buffer);
  function damage(offset,armor,power,ammo,critical,words){
    floats[0]=armor;floats[1]=power;floats[2]=ammo;
    data.push(words,offset,critical,bits[0],bits[1],bits[2],bits[3],bits[4],bits[5]);
  }
  function surface(slot,offset,payload,flags=0,tiers=1){
    if(!payload.length||payload.length>64||!Number.isInteger(flags)||flags<0||flags>65535||![1,3].includes(tiers))
      throw Error('Invalid attack recipe');
    data.push((tiers===3?0xc0000000:0x80000000)+payload.length,offset,slot,flags);
    for(let i=0;i<payload.length;i++)data.push(payload[i]);
  }
  function block(tag,offset,words,payload){
    if(!Number.isSafeInteger(offset)||offset<1||!Number.isSafeInteger(words)||words<1||words>4096||
      !(payload instanceof Uint32Array)||!payload.length||payload.length>128)throw Error('Invalid curve recipe');
    data.push(tag+payload.length,offset,words);
    for(let i=0;i<payload.length;i++)data.push(payload[i]);
  }
  const result={damage,surface,grouped:true,finish:()=>Uint32Array.from(data)};
  if(incremental){
    result.aviation=block.bind(null,0x20000000);
    result.ground=block.bind(null,0x40000000);
  }
  return result;
}
function instructions(rows){
  const result=new Uint32Array(rows.reduce((n,r)=>n+1+(r.recipe?.length??0),0));
  let at=0;
  for(const row of rows){
    const length=row.recipe?.length??0;
    result[at++]=length;
    if(length)result.set(row.recipe,at);
    at+=length;delete row.recipe;
  }
  return result;
}
module.exports={recipes,instructions};
