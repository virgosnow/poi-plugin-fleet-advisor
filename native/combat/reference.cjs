'use strict';
const {states,modes}=require('./day.cjs');
const battle=require('../../src/domain/combat/combat_battle');
const {MAGIC,strideFor,stages}=require('./packet.cjs');

// The oracle never consults the native action or damage tables. Fingerprint
// the actual attack order per phase, even on misses and duplicate targets.
function reference(prepared,options,seeds){
  const STRIDE=strideFor(prepared);
  const out=new Uint32Array(seeds.length*STRIDE),plan=battle.scenarioPlan(prepared);
  for(const [i,seed] of seeds.entries()){
    const rng=battle.random(seed),trace=[],offset=i*STRIDE;
    const landBaseState={counts:{}};
    const result=battle.runScenario(prepared,rng,{...options,plan,trace,landBaseState});
    if(result.status!=='estimated')throw Error('No complete JS reference for this node');
    out.set(result.ownHp,offset);out.set(result.enemyHp.slice(0,6),offset+6);
    out.set(result.damageByOwn,offset+12);out.set(result.damageByEnemy.slice(0,6),offset+18);
    if(prepared.combined){
      out.set(result.enemyHp.slice(6),offset+40);out.set(result.damageByEnemy.slice(6),offset+46);
      out[offset+52]=result.nightTarget==='main'?1:result.nightTarget==='escort'?2:0;
    }
    if(result.mvpDamage)out.set(result.mvpDamage,offset+24);
    const fired=result.specialUsed&&!options.specialUsed;
    // Follow-up night determines extra ammunition even without MVP tracking.
    const pursuit=result.followupNight??(prepared.includeNight&&fired&&!result.stopped&&
      battle.runScenario(prepared,battle.random(seed),{...options,plan,conditions:prepared.allies.map(s=>s.condition)}).followupNight);
    out[offset+30]=Number(result.severe);out[offset+31]=Number(!!result.stopped)|(pursuit?2:0)|(fired?4:0);
    const wave=prepared.landBase?.waves?.[0];
    if(wave&&(STRIDE===88||STRIDE===101)){
      const base=prepared.landBase,initial=new Map();
      for(const w of base.waves)for(const s of w.slots)initial.set([w.rid,s.slotId,s.itemId].join(':'),s.count);
      const first=offset+(prepared.combined?53:40);
      let pos=first;
      for(const [key,count] of initial)out[pos++]=landBaseState.counts[key]??(base.routeCounts?32+count:count);
      if(base.enemySlots.length){
        // Reuse JS fire/targeting with the original jet plan. The air-only
        // stop omits the later phases and leaves the RNG at the LBAS boundary.
        const random=battle.random(seed);
        const hp=prepared.ownJet&&!result.stopped?battle.runScenario(
          {...prepared,kind:'aerialRaid',enemyDay:null,landBase:null},random,
          {...options,plan:{...plan,air:{list:[],hasEnemy:false}}}).enemyHp:prepared.foes.map(s=>s.hp);
        const initialSlots=base.enemySlots.filter(s=>hp[s.shipIndex]>0);
        const slots=result.stopped?initialSlots:require('../../src/domain/combat/land_base').simulateWaves(
          base.waves,base.enemyAirPower,prepared.foes,hp,random,
          {...battle,enemySlots:initialSlots,antiAir:base.antiAir,referenceCritical:true,combined:prepared.combined}).enemySlots;
        const remaining=new Map(slots.map(s=>[s.shipIndex*6+s.slotIndex,s.count]));
        out.set(base.enemySlots.map(s=>remaining.get(s.shipIndex*6+s.slotIndex)??0),first+12);
      }
    }else if(wave)for(const [j,slot] of wave.slots.entries()){
      const key=[wave.rid,slot.slotId,slot.itemId].join(':');
      out[offset+31]|=(landBaseState.counts[key]??slot.count)<<(8+6*j);
    }
    out[offset+32]=rng()*2**32;
    for(const attack of trace){
      if(prepared.combined&&!['jet','landBase','airControl'].includes(attack.stage)&&
        !['rocketBarrage','airDefense'].includes(attack.phase)){
        const tag=['openingAsw','openingTorpedo','escortShell','torpedo','mainShell','secondShell','night','air'].indexOf(attack.stage);
        if(tag<0)throw Error('Unknown combined stage '+attack.stage);
        const k=offset+33+[0,1,2,3,2,2,3,0][tag],id=attack.attacker+(attack.side==='own'?0:6);
        out[k]=Math.imul(out[k]^(1+id*16+attack.target+tag*512),16777619);continue;
      }
      const night=attack.stage==='night';
      const second=attack.stage==='secondShell';
      const phase=night?3:second?2:attack.stage==='air'||attack.stage==='jet'||attack.stage==='landBase'||attack.stage==='airControl'?0:attack.stage==='air2'?1:stages.indexOf(attack.stage);
      if(phase<0)throw Error('Unhandled JS attack stage: '+attack.stage);
      const actor=attack.attacker+(attack.side==='own'?0:6),key=offset+33+phase;
      const mark=code=>{out[key]=Math.imul(out[key]^code,16777619);};
      if(attack.stage==='jet')mark(1025+actor*8+attack.target);
      else if(attack.stage==='landBase')mark(4096+attack.base*256+attack.slot*8+attack.target);
      else if(attack.phase==='airControl')mark(768+states.indexOf(attack.state));
      else if(attack.phase==='air'&&attack.side==='own')mark(513+actor*8+attack.target);
      else if(attack.phase==='rocketBarrage')mark(100+attack.attacker*2+Number(attack.active));
      else if(attack.phase==='airDefense'){
        mark(200+attack.attacker*64+attack.enemy*8+attack.slot);
        mark(attack.before*65536+attack.remaining);mark(attack.cutin??0);
      }else mark(1+actor*8+attack.target+(night?(attack.phase==='nightAsw'?256:128):second?512:0)+1024*modes.indexOf(attack.dayMode||''));
    }
    out[offset+37]=seed;out[offset+38]=i;out[offset+39]=MAGIC;
  }
  return out;
}
function assertMatch(expected,actual,scenario,seeds){
  const STRIDE=expected.length/seeds.length;
  if(![40,53,88,101].includes(STRIDE)||expected.length!==actual.length||expected.length!==seeds.length*STRIDE)throw Error('Incomplete comparison');
  for(let i=0;i<expected.length;i++)if(actual[i]!==expected[i]){
    const sample=Math.floor(i/STRIDE),start=sample*STRIDE;
    const p=scenario.prepared;
    const names=p?.kind?.startsWith('aerial')?['air','air2']:p?.includeNight||p?.kind==='nightBattle'?
      [...stages.slice(0,3),'torpedo/night']:stages;
    const stage=names.find((_,j)=>expected[start+33+j]!==actual[start+33+j]);
    throw Error(`${scenario.name}: seed ${seeds[sample]} at sample ${sample}, ${stage||'settlement'} word ${i-start}: expected ${expected[i]}, got ${actual[i]}`);
  }
}
module.exports={reference,assertMatch};
