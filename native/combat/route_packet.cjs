'use strict';
const {specialAmmoCost}=require('../../src/domain/combat/special_attacks');
const {decode,baseKeys,MAGIC,ADVANCED,advanced,strideFor}=require('./packet.cjs');
const {UNFLOWN}=require('./base.cjs');
const {advanceMorale}=require('../../src/domain/combat/route_morale');
const {selectStep}=require('./route_reference.cjs');
const {routeBase}=require('./route_base.cjs');
const {materialize}=require('./morale_tables.cjs');
const {journeyBase}=require('./journey_base.cjs');
const {routeMetrics}=require('./route_metrics.cjs');
const {MAX_WORDS}=require('./batch.cjs');
const ROUTE=0x46415031,HEADER=31,STEP=48,WIDE_STEP=109;
const integer=(n,min,max)=>Number.isInteger(n)&&n>=min&&n<=max;
const ammoAfter=(ammo,costs)=>costs?.map(cost=>Math.min(1,Math.max(0,ammo-cost)*2))??null;

// Bound every possible morale, including a positive MVP tie, a missed rank
// bonus and optional pursuit. The cost jumps down at 30, so the post-cost
// value is monotone. Unreachable tiers can share a reachable table.
const tier=(value,combined)=>value<29?0:value<33?1:combined&&value>=50?value<53?3:4:value<53?2:3;
function nextRange([low,high],step,i){
  const preps=[step,...step.alternatives].map(s=>s.prep);
  const after=(value,p,pursuit)=>Math.max(0,value-(p.kind==='nightBattle'?2:
    (value<30?9:3)+(pursuit&&p.includeNight?2:0)));
  return [Math.min(...preps.map(p=>after(low,p,true))),
    Math.min(100,Math.max(...preps.map(p=>after(high,p,false)))+(i===0?17:14))];
}

// Wide routes keep the base table and sorted changed words, not four or five
// copies of every armor and aviation curve. Only strike reads the overlays.
function moralePatches(tables){
  const base=tables[0],index=[tables.length],diff=[];
  for(const table of tables.slice(1)){
    if(table!==base)for(let i=0;i<base.length;i++)if(table[i]!==base[i])diff.push(i,table[i]);
    index.push(tables.length+diff.length);
  }
  const words=new Uint32Array(index.length+diff.length);
  words.set(index);words.set(diff,index.length);return words;
}

// Cache draws, not outcomes. An admission token covers the ordered enemy
// pool and friendly engagement model, but not smoke or the seed sequence.
function drawsFor(step,streams,seed,samples){
  const shared=streams?.shared,token=shared?.nodeTokens?.get(step);
  const cached=token&&shared.draws.get(token);
  if(cached&&cached.smoke===step.smoke&&cached.size===streams.size&&cached.seeds.length===streams.seeds.length&&
     cached.seeds.every((s,i)=>s===streams.seeds[i]))return cached;
  const lookup=new Map(),starts=new Uint32Array(samples);
  for(let i=0;i<samples;i++){
    const choice=streams?selectStep(step,streams.seeds[Math.floor(i/streams.size)],i%streams.size):selectStep(step,seed,i);
    starts[i]=choice.seed;
    const key=[choice.variant,choice.engagement,choice.smokeLevel].join(':');
    let row=lookup.get(key);
    if(!row){row={choice,indices:[]};lookup.set(key,row);}
    row.indices.push(i);
  }
  const ordered=[...lookup.values()].sort(({choice:a},{choice:b})=>
    a.variant-b.variant||a.engagement-b.engagement||a.smokeLevel-b.smokeLevel);
  const result={starts,ordered};
  if(token){
    result.size=streams.size;result.seeds=streams.seeds.slice();result.smoke=step.smoke;
    shared.draws.set(token,result);
  }
  return result;
}

// A fixed path may still draw different enemy formations, smoke levels and
// engagements. A work item selects its table without consulting other trials.
function routePacket(context,seed,samples,reuse,streams,opening){
  const {fleet,path}=context,skip=opening?.skip??0;
  const steps=skip?context.steps.slice(skip):context.steps;
  if(!integer(samples,1,16384)||!Number.isInteger(seed))throw RangeError('Invalid route samples or seed');
  if(streams&&(!integer(streams.size,1,samples)||streams.seeds.length*streams.size!==samples||
    !streams.seeds.every(Number.isSafeInteger)))throw RangeError('Invalid route seed series');
  if(context.branchUncertain||!integer(steps?.length,1,12)||!integer(fleet?.length,1,6)||
    fleet.some(s=>!integer(s.initialHp,0,s.hp)||!integer(s.condition,0,100)))return null;
  // Per-request damage templates avoid repeating armor rolls for every morale
  // tier. Only an explicitly supplied session cache retains whole tables.
  const compiler=reuse?.forRoute?.()??reuse??require('./reuse.cjs').createReuse();
  const slots=new Map(),rows=[],choices=new Uint32Array(steps.length*samples*4);
  const arrival=opening?.states;
  if(opening&&(!integer(skip,1,context.steps.length-1)||context.steps.length>12||
    !(arrival instanceof Uint32Array)||arrival.length!==13*samples))return null;
  let extra=opening?.extra??null,usedPossible=!!extra,total=HEADER+choices.length+(arrival?.length??0);
  const initialHp=fleet.map(s=>s.initialHp);
  const target=steps.findIndex(step=>step.target&&step.id===path.at(-1));
  if(target>=0&&target!==steps.length-1)return null;
  const wide=!!opening||steps.some(step=>[step,...step.alternatives].some(({prep:p})=>
    p.combined||advanced(p)||p.foes.some(s=>s.hp>1023)));
  let ranges=opening?.ranges??fleet.map(ship=>[ship.condition,ship.condition]);
  const boundaries=[];
  for(const [k,step] of steps.entries()){
    const before=ranges;
    ranges=ranges.map((range,i)=>nextRange(range,step,i));
    let nextExtra=extra,canFire=usedPossible;
    const {ordered,starts}=drawsFor(step,streams,seed,samples);
    // Engagement and smoke change the shots, not the prepared enemy or its
    // airbase mapping. Preserve the private node identity across those draws.
    const variants=new Map(),appendices=new Map();
    for(const {choice,indices:positions} of ordered){
      const active=choice.variant?step.alternatives[choice.variant-1]:step,original=active.prep;
      const extended=original.combined||advanced(original);
      if(!variants.has(original))variants.set(original,extended&&original.landBase?
        {...original,landBase:{...original.landBase,routeCounts:true}}:original);
      const p=variants.get(original);
      const levels=p.combined?[20,29,33,50,53]:[20,29,33,53];
      const conditions=levels.map((_,level)=>before.map(([a,b])=>
        levels[Math.max(tier(a,p.combined),Math.min(level,tier(b,p.combined)))]));
      if(p.allies?.length!==fleet.length||p.allies.some((s,i)=>s.id!==fleet[i].id||s.hp!==fleet[i].hp)||
        !Number.isFinite(step.ammo)||!Number.isFinite(step.supplyBefore?.fuel))return null;
      const kind=p.kind==='nightBattle'?1:p.kind==='aerialRaid'?2:0;
      const triple=p.special?.attackKind==='yamatoTriple';
      if(p.special){
        canFire=true;
        const costs=[false,true].map(night=>specialAmmoCost(p.special,fleet.length,p.kind,night));
        if(nextExtra&&JSON.stringify(nextExtra)!==JSON.stringify(costs))return null;
        nextExtra=costs;
      }
      const base=p.landBase?.waves?.length;
      let appendix=appendices.get(p)??new Uint32Array(0);
      if(base&&!appendix.length){
        const indices=[];
        for(const wave of p.landBase.waves)for(const s of wave.slots){
          const id=[wave.rid,s.slotId,s.itemId].join(':');
          if(!slots.has(id))slots.set(id,{index:slots.size,count:s.count});
          const slot=slots.get(id);
          if(slot.count!==s.count||slot.index>=12)return null;
          if(!indices.includes(slot.index))indices.push(slot.index);
        }
        appendix=extended?journeyBase(p,indices):routeBase(p,indices);
        if(!appendix)return null;
        appendices.set(p,appendix);
      }
      const selection=[];
      for(let state=0;state<3;state++){
        const ammoByShip=state&&usedPossible?ammoAfter(step.ammo,extra[state-1]):null;
        if(state&&!ammoByShip){selection.push(selection[0]);continue;}
        const options={initialHp,ammo:Math.min(1,step.ammo*2),ammoByShip,fuel:step.supplyBefore.fuel,
          fuelByShip:step.fuelByShip,engagement:choice.engagement,smokeLevel:choice.smokeLevel};
        // Only the hit and critical words vary by condition. All power,
        // damage and layout offsets come from the first validated table.
        let tables,overlays,recipe;
        if(compiler.compileMorale){
          const token=reuse.incremental?streams?.shared?.nodeTokens?.get(step):undefined;
          const result=compiler.compileMorale(p,options,conditions,token,choice.variant);
          if(!result)return null;
          if(reuse.incremental){
            // FAI2 carries only the live prefix here. Never materialize four
            // copies or concatenate the cached FAC1 rows on the JS side.
            const {block}=result;
            if(!block||!!extended!==(block.version>=ADVANCED))return null;
            total+=5+(wide?block.width+block.overlays.length:4*block.width)+appendix.length;
            if(total>4*MAX_WORDS||rows.length>=512)return null;
            selection.push(rows.length);
            rows.push({k,p,kind,triple,choice,ammoByShip,block,appendix,repeats:result.repeats});
            continue;
          }
          overlays=result.overlays;recipe=result.recipe;
          tables=wide?[result.first]:materialize(result.first,overlays);
        }else{
          // Independent full builds remain the reference for the one-pass compiler.
          const compiled=new Map();
          tables=conditions.map(values=>{
            const key=values.join(':');
            if(!compiled.has(key))compiled.set(key,compiler.compile(p,{...options,conditions:values},!reuse));
            return compiled.get(key);
          });
        }
        const first=tables[0];
        if(!first||!!extended!==(first[1]>=ADVANCED)||tables.some(t=>!t||t.length!==first.length||t[1]!==first[1]))return null;
        if(wide&&!overlays)overlays=moralePatches(tables);
        total+=5+(wide?first.length+overlays.length:tables.length*first.length)+appendix.length;
        // A seed series can use FAK1's bounded expansion space, but never
        // send an oversized uncompressed FAP1 frame to a child.
        if(total>(streams?.paged?4*MAX_WORDS:MAX_WORDS)||rows.length>=512)return null;
        for(const t of tables){t[2]=t.length+1;t[3]=1;}
        selection.push(rows.length);
        rows.push({k,p,kind,triple,choice,ammoByShip,tables,appendix,overlays,recipe});
      }
      for(const i of positions){
        const pos=4*(i*steps.length+k);
        choices[pos]=starts[i];choices[pos+1]=selection[0];choices[pos+2]=selection[1];choices[pos+3]=selection[2];
      }
    }
    usedPossible=canFire;extra=nextExtra;
    if(streams?.capture)boundaries.push({ranges,extra});
  }
  const start=HEADER+rows.length*5;
  const data=new Uint32Array(reuse?.incremental?start+choices.length+(arrival?.length??0):total);
  data.set([ROUTE,opening?3:wide?2:1,total,samples,steps.length,fleet.length,rows.length]);
  data.set(initialHp,7);data.set(fleet.map(s=>s.condition),13);
  for(const slot of slots.values())data[19+slot.index]=slot.count;
  data.set(choices,start);let at=start+choices.length;
  if(arrival){data.set(arrival,at);at+=arrival.length;}
  if(reuse?.incremental){
    const blocks=[];let literal=data.length+rows.length+12;
    for(const [i,row] of rows.entries()){
      const {block,appendix}=row,{width,first,overlays,recipe}=block;
      data.set([at,width,appendix.length,row.kind,Number(row.triple)],HEADER+i*5);
      at+=(wide?width+overlays.length:4*width)+appendix.length;
      literal+=8+first.length+overlays.length+recipe.length+appendix.length;
      blocks.push({block,appendix,repeats:row.repeats});
      delete row.block;delete row.appendix;delete row.repeats;
    }
    if(at!==total)throw Error('Invalid incremental layout');
    return {data,blocks,literal,context,rows,start,target,seed,samples,steps,opening,boundaries};
  }
  for(const [i,row] of rows.entries()){
    data.set([at,row.tables[0].length,row.appendix.length,row.kind,Number(row.triple)],HEADER+i*5);
    const parts=wide?[row.tables[0],row.overlays]:row.tables;
    for(const table of parts){data.set(table,at);at+=table.length;}
    data.set(row.appendix,at);at+=row.appendix.length;
    delete row.tables;delete row.appendix;delete row.overlays;
  }
  // These identities are local only: equal numerical thresholds can still
  // belong to different hulls, supply states or sampled enemy formations.
  const identity={path,allies:fleet.map(ship=>ship.id),bases:[...slots.keys()],
    supply:steps.map(s=>[s.id,s.ammo,s.supplyBefore,s.fuelByShip]),
    variants:rows.map(({k,p,choice:c})=>[k,c.variant,c.engagement,c.smokeLevel,p.foes.map(s=>s.id)])};
  const recipes=reuse?.nativeTables?require('./recipes.cjs').instructions(rows):undefined;
  return {data,context,rows,start,target,seed,samples,identity,steps,opening,boundaries,recipes};
}

// For statistics the consumer reads one journey at a time and never retains
// the working rows. Only the qualification prefix needs full FAC1 detail.
function routeReader(request,words,compact=false,capture){
  const {data,context,rows,start,target,samples,owner=0,steps=context.steps,opening}=request,{fleet,terminalExit}=context;
  const wide=data[1]>=2,full=wide?WIDE_STEP:STEP,meta=full-8;
  if(!!opening!==(data[1]===3)||opening&&!compact)throw Error('Invalid continuation layout');
  const size=compact?compactWords(samples,steps.length,wide):samples*steps.length*full;
  if(!(words instanceof Uint32Array)||words.length!==size)throw Error('Invalid journey output length');
  const initial=fleet.map(s=>s.initialHp),morale=fleet.map(s=>s.condition);
  const preStop=initial.some((v,i)=>v*4<=fleet[i].hp);
  const scratch=steps.map(()=>({result:{status:'estimated',ownHp:[],enemyHp:[],mvpDamage:[]}}));
  const aircraft=rows.map(({p})=>p.landBase?baseKeys(p):null);
  const capacities=new Map();
  for(const {p} of rows)for(const wave of p.landBase?.waves??[])for(const s of wave.slots)
    capacities.set([wave.rid,s.slotId,s.itemId].join(':'),s.count);
  return function read(sample,detail=true){
    const packed=compact&&sample>=DETAIL_SAMPLES,stride=packed?(wide?WIDE_COMPACT:COMPACT_STEP):full;
    const offset=packed?compactWords(sample,steps.length,wide):sample*steps.length*full;
    const history=[],counts={};
    let hp=initial,conditions=morale,special=0,reachedTarget=false,stopped=false;
    if(opening){
      const at=13*sample,state=opening.states;
      special=state[at];
      if(special===3){
        for(let w=offset;w<offset+steps.length*stride;w++)if(words[w])throw Error('Results after retreat');
        return {steps:[],completed:false,stoppedBeforeTarget:true,reachedTarget:false};
      }
      hp=Array.from(state.subarray(at+1,at+1+fleet.length));
      conditions=Array.from(state.subarray(at+7,at+7+fleet.length));
    }
    for(const [k,step] of steps.entries()){
      const i=sample*steps.length+k,at=offset+k*stride,pos=start+i*4,seed=data[pos],id=data[pos+1+special],row=rows[id];
      const tag=packed?words[at+14]:0,reportedSevere=packed?tag>>>27:words[at+30];
      const identity=packed?(tag&0x7ffffff)===(sample|(id<<16)|(special<<25)):
        words[at+meta+6]===id&&words[at+meta+7]===special&&words[at+38]===sample;
      if(!identity||row?.k!==k||reportedSevere>1||words[at+(packed?13:37)]!==seed||
        words[at+(packed?15:39)]!==((MAGIC^(k+1)^(owner<<8))>>>0))throw Error('Invalid journey identity');
      const {p,choice,ammoByShip}=row,rawFlags=words[at+(packed?12:31)],flags=rawFlags&255;
      if(flags>6||(flags&1)&&flags!==1||(flags&4)&&(special||!p.special)||!!(flags&1)!==preStop||
        (flags&2)&&!p.includeNight)throw Error('Invalid journey state');
      if(p.combined||wide&&packed){
        // A wiped enemy can still select a night target without paying pursuit cost.
        const night=words[at+(packed?31:52)];
        if(p.combined&&p.includeNight&&!preStop?night!==1&&night!==2:night!==0)throw Error('Invalid journey night target');
      }
      const entry=scratch[k],result=detail?decode(p,{conditions,specialUsed:!!special},words.subarray(at,at+strideFor(p)),0):entry.result;
      // Compare both packed triples to the exact entry morale (including zero
      // padding), then read HP and MVP directly into the reusable node record.
      if(packed){
        for(let j=0;j<6;j+=3){
          const expected=conditions[j]|(conditions[j+1]<<7)|(conditions[j+2]<<14);
          if(words[at+4+j/3]!==expected)throw Error('Invalid journey state: morale');
        }
        if((words[at]|words[at+1]|words[at+2]|words[at+3])>>>30)throw Error('Invalid journey HP');
      }
      let severe=false,loss=0;
      for(let j=0;j<fleet.length;j++){
        if(!packed&&words[at+meta+j]!==conditions[j])throw Error('Invalid journey state: morale');
        const v=packed?packedHp(words,at,j):words[at+j];
        if(v>hp[j]||(preStop&&v!==hp[j])||(!preStop&&!v))throw Error('Invalid journey HP');
        severe||=v*4<=fleet[j].hp;
        if(!detail){result.ownHp[j]=v;result.mvpDamage[j]=words[at+(packed?6:24)+j];}
      }
      if(severe!==!!reportedSevere)throw Error('Invalid journey HP');
      for(let j=0;j<p.foes.length;j++){
        const v=packed?(wide?words[at+16+j]:packedHp(words,at+2,j)):words[at+(j<6?6+j:40+j-6)],max=p.foes[j].hp;
        if(v>max||(preStop&&v!==max))throw Error('Invalid journey HP');
        if(!detail){result.enemyHp[j]=v;loss+=(max-v)/max;}
      }
      if(!detail){
        result.enemyHp.length=p.foes.length;result.enemyLost=loss/p.foes.length;
        result.stopped=preStop;result.severe=severe;result.followupNight=!!(flags&2);
        entry.id=step.id;entry.variant=choice.variant;entry.initialHp=hp;
      }
      if(aircraft[id]&&!result.stopped){
        const keys=aircraft[id],extended=p.combined||advanced(p);
        const slotStart=at+(p.combined?53:40);
        if(extended&&!packed){
          for(const [j,slot] of p.landBase.enemySlots.entries())
            if(words[slotStart+12+j]>slot.count)throw Error('Invalid enemy aircraft');
        }
        for(const [j,key] of keys.entries()){
          let after;
          if(!extended)after=(rawFlags>>>(8+6*j))&63;
          else{
            after=packed?(words[at+28+(j>>2)]>>>(8*(j%4)))&255:words[slotStart+j];
            if(after&UNFLOWN){
              if(after!==(UNFLOWN|capacities.get(key)))throw Error('Invalid skipped wave');
              continue;
            }
          }
          if(after>(counts[key]??capacities.get(key)))throw Error('Invalid journey aircraft');
          counts[key]=after;
        }
      }
      history.push(detail?{id:step.id,...choice,seed,initialHp:hp,conditions,ammoByShip,result,baseCounts:{...counts}}:entry);
      if(!severe&&k+1<steps.length)conditions=advanceMorale(conditions,p,hp,result);
      if(flags&4)special=row.triple&&result.followupNight?2:1;
      hp=result.ownHp;
      if(capture)capture.record(sample,k,hp,conditions,special,severe);
      if(k===target&&!result.stopped)reachedTarget=true;
      if(result.severe){
        stopped=!(step.id===terminalExit&&k===steps.length-1&&!result.stopped&&hp[0]*4>fleet[0].hp&&hp.every(v=>v>0));
        for(let w=at+stride;w<offset+steps.length*stride;w++)if(words[w])throw Error('Results after retreat');
        break;
      }
    }
    const completed=reachedTarget||!stopped;
    return {steps:history,completed,stoppedBeforeTarget:!completed,reachedTarget};
  };
}
// Keep in sync with route.cl. Qualification length does not move the boundary.
const DETAIL_SAMPLES=64,COMPACT_STEP=16,WIDE_COMPACT=32;
function compactWords(samples,steps,wide=false){
  const full=Math.min(samples,DETAIL_SAMPLES);
  return (full*(wide?WIDE_STEP:STEP)+(samples-full)*(wide?WIDE_COMPACT:COMPACT_STEP))*steps;
}
function packedHp(words,at,j){
  return (words[at+Math.floor(j/3)]>>>(10*(j%3)))&1023;
}
function unpackRoute(request,words){
  const read=routeReader(request,words);
  return Array.from({length:request.samples},(_,i)=>read(i));
}
function summarizeSeries(request,words,size,capture){
  if(!integer(size,1,request.samples)||request.samples%size)throw RangeError('Invalid series width');
  const read=routeReader(request,words,true,capture),probe=[],metrics=[],{opening}=request;
  for(let start=0;start<request.samples;start+=size){
    metrics.push(routeMetrics(request.context,{
      length:size,
      *entries(){
        for(let i=0;i<size;i++){
          const index=start+i,journey=read(index,index<DETAIL_SAMPLES);
          if(index<DETAIL_SAMPLES)probe.push(opening?{...journey,
            steps:opening.probe[index].steps.slice(0,opening.skip).concat(journey.steps)}:journey);
          yield [i,journey];
        }
      }
    },opening?.groups[start/size]));
  }
  return {metrics,probe};
}
function summarizeRoute(request,words,prefix=0,compact=false){
  if(compact&&!integer(prefix,0,DETAIL_SAMPLES))throw RangeError('Invalid compact journey prefix');
  const read=routeReader(request,words,compact),probe=[];
  const metrics=routeMetrics(request.context,{
    length:request.samples,
    *entries(){
      for(let i=0;i<request.samples;i++){
        const journey=read(i,i<prefix);
        if(i<prefix)probe.push(journey);
        yield [i,journey];
      }
    }
  });
  return {metrics,probe};
}
module.exports={ROUTE,STEP,WIDE_STEP,HEADER,DETAIL_SAMPLES,routePacket,unpackRoute,summarizeRoute,summarizeSeries,compactWords};
