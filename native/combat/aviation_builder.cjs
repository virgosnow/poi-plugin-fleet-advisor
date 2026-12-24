'use strict';
const {plane}=require('../../src/domain/combat/critical_reference');
const {reconAttackMultiplier,surfaceAttack}=require('../../src/domain/combat/land_base');
const MAX_DATA=4194304-524288;
const uint=(x,max)=>Number.isInteger(x)&&x>=0&&x<=max;
const reconValues=[1,1.125,1.15];
// Shared with aviation_builder.hpp: damage kinds 1..4 (enemy) and 5..7
// (base) are followed by the three different pointer-table layouts.
const AIR=8,BASE_V4=9,BASE_V5=10;

// The AR bank precedes the section, as in ordinary FAC1. Each curve is one
// contiguous run of [target][survivors][AR]. A shorter slot can use the same
// prefix, and different proficiency ranks share their entire normal bank.
// Only the much smaller pointer descriptors contain frame-local addresses.
function bank(t,damage,targets,layout,kind){
  const curves=new Map(),slots=[],references=[];
  let total=0;
  function curve(mode,stats,count){
    const key=stats*8+mode;
    let row=curves.get(key);
    if(!row){row={mode,stats,count:0};curves.set(key,row);}
    if(count>row.count){total+=(count-row.count)*targets.length*3;row.count=count;}
    return row;
  }
  function append(data,count,low,high){
    const words=count*layout.length*2;
    if(!words)return;
    slots.push({at:data.length,count,low,high,words});
    data.length+=words;
  }
  function finish(data){
    const offset=t.length+total;
    if(offset+data.length>MAX_DATA)return null;
    for(const row of curves.values()){
      if(!row.count)continue;
      const words=row.count*targets.length*3;
      row.offset=t.length;
      t.length+=words;t.fill(0,row.offset);
      damage.recipes.aviation(row.offset,words,Uint32Array.of(row.mode,row.count,row.stats,...targets));
    }
    if(kind===AIR)damage.morale?.place(data,offset);
    let from=0;
    for(const {at,count,low,high,words} of slots){
      for(;from<at;from++)t.push(data[from]);
      references.length=0;
      const ptr=(row,index)=>index<0?0:row.offset+3*row.count*index;
      if(kind===AIR){
        // Air: [count][power mode][ally]. Both modes of a bomber alias.
        for(const row of [low,high])for(const i of layout)references.push(ptr(row,i));
      }else{
        // Base: [count][foe][low normal/critical, high normal/critical].
        for(const i of layout)references.push(ptr(low,i),ptr(high,i));
      }
      damage.recipes.aviation(t.length,words,Uint32Array.of(kind,count,...references));
      t.length+=words;t.fill(0,offset+at);
      from+=words;
    }
    for(;from<data.length;from++)t.push(data[from]);
    return offset;
  }
  return {curve,append,finish,get words(){return total;}};
}

// Preflight the complete section before reserving any holes. Leave enough
// space for the bounded non-attack curves, slot metadata and pointer tables.
function eligible(t,damage,targets){
  return typeof damage.recipes?.aviation==='function'&&uint(t[7],t.length-1)&&t[t[7]]===0x53435231&&
    t.length+65536<=MAX_DATA&&targets.every(s=>uint(s.armor,512));
}
function airBuilder(t,damage,allies,list){
  if(!eligible(t,damage,allies))return null;
  const targets=[...new Set(allies.map(s=>s.armor))],layout=allies.map(s=>targets.indexOf(s.armor));
  const rows=bank(t,damage,targets,layout,AIR),slots=[];
  for(const {p} of list){
    const {aircraftType:type,planesMax:n,aircraftStat:stat}=p;
    if(!uint(stat,64)||stat<3||n>64)return null;
    const low=rows.curve(type===8?2:type===57?4:1,stat,n);
    slots.push([n,low,type===8?rows.curve(3,stat,n):low]);
  }
  if(!rows.words||rows.words>4096)return null;
  let index=0;
  return {append:data=>rows.append(data,...slots[index++]),finish:rows.finish};
}

function baseBuilder(t,damage,foes,groups,rules){
  if(!eligible(t,damage,foes)||foes.some(s=>s.submarine))return null;
  const targets=[],layout=[];
  let ground=false,surface=false;
  for(const [i,s] of foes.entries()){
    if(s.installation)ground=true;else surface=true;
    const rule=rules?.[i];
    for(const factor of rule?[rule.low,rule.high]:[1]){
      const tenths=factor*10;
      if(!uint(tenths,35)||tenths<4)return null;
      const descriptor=s.armor|(s.installation?1024:0)|(tenths<<11);
      let id=targets.indexOf(descriptor);
      if(id<0)id=targets.push(descriptor)-1;
      layout.push(id);
    }
    if(rules&&!rule)layout.push(-1); // V4 has only two pointers per target.
  }
  const rows=bank(t,damage,targets,layout,rules?BASE_V5:BASE_V4),slots=new Map();
  for(const {wave} of groups){
    const recon=reconValues.indexOf(wave.reconAttackMultiplier??reconAttackMultiplier(wave.slots));
    if(recon<0)return null;
    for(const s of wave.slots){
      if(!s.count)continue;
      if(!surfaceAttack.has(s.type)){
        if(s.asw>=7)return null; // ASW-only slots still have padded pointer rows.
        continue;
      }
      const mode=s.type===47?5:s.type===53?6:7;
      const land=ground?(s.type===8?0:s.fire):0;
      const ship=surface?(s.type===8||mode!==7?s.torpedo:s.fire):0;
      if(!uint(land,64)||!uint(ship,64)||ground&&!land||surface&&!ship)return null;
      const stats=ship|(land<<7)|(s.stars<<14)|(recon<<18);
      const bonus=Math.round(plane(s.rank).damageBonus*100);
      slots.set(s,[s.count,rows.curve(mode,stats,s.count),rows.curve(mode,stats|(bonus<<20),s.count)]);
    }
  }
  if(!rows.words||rows.words>6144)return null;
  return {append(data,s){const slot=slots.get(s);if(slot)rows.append(data,...slot);},finish:rows.finish};
}
module.exports={airBuilder,baseBuilder};
