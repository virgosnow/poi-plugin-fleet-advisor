'use strict';
const ground=require('../../src/domain/combat/combat_ground');
const {groundBuilder}=require('./ground_builder.cjs');
const {fallbackHit}=require('../../src/domain/combat/combat_hit');
const {chance}=require('../../src/domain/combat/critical_reference');
const {contactBonuses}=require('./night.cjs');

// Single-fleet daytime factors from combat_battle. Apply formation and
// engagement before the ground cap, not to the final displayed power.
const formationPower={lineAhead:1,doubleLine:.8,diamond:.7,echelon:.75,lineAbreast:.6};
const cutoff=p=>Math.ceil(p*2**32);
const finite=n=>Number.isFinite(n)&&n>=0;
const MAX_DATA=4194304-524288;

// Ground activation is NOT surface nightControl: even veteran doubles test
// at .7. The first surface recipe supplies only the rate; the equipped ground
// mode supplies its own power and hit count. No recipe means no RNG draw.
function activation(actor){
  const mode=actor.nightModes[0],fixed=actor.nightFixed?.term;
  if(!mode||mode.coefficient!=null&&!finite(mode.coefficient))return null;
  if(!mode.coefficient)return .7;
  return finite(fixed)?Math.min(1,(fixed+(actor.index===0?15:0))/mode.coefficient):.4;
}

// t[1] selects the wire format, not the presence of a battleship. Both have
// 6 x 6 rows indexed by attacker and enemy position. v4: [day hit, crit,
// damage offsets x3]. v5 appends [night hit, crit, ordinary offsets x2,
// test (0 absent/1 roll/2 certain), cutoff, hits (3 = DD draw), special offsets x2].
// Each extra own contact variant appends 36 pairs of four damage pointers
// (ordinary healthy/medium, special healthy/medium). It changes power, not
// eligibility, hit rate or activation. Launches and land bases are separate.
function compileGround(t,p,o,plan,damage){
  const v5=t[1]===5,day=p.kind==='battle',night=p.kind==='nightBattle'||p.includeNight;
  if(!v5&&t[1]!==4||!day&&p.kind!=='nightBattle'||p.combined||p.special||
    p.hitModel!=='route'||p.blockingReasonCodes?.length||!p.foes.some(s=>s.installation)||
    p.allies.length>6||p.foes.length>6||p.allies.some(s=>s.submarine||s.installation)||
    p.foes.some((s,i)=>s.submarine||day&&s.aircraft>0&&!['known','partial'].includes(p.enemyAir?.[i]?.status)))return null;
  // Whole-fleet interception and carrier wipeout are compiled by compileDay.
  // Even a v4 destroyer fleet can face aircraft launched from an installation.
  if(!v5&&(night||p.landBase||p.ownJet||plan.air.list.some(s=>s.side==='own')||
    p.allies.some(s=>s.carrier||s.hasAircraft)))return null;
  const formation=day?formationPower[p.ownFormation]*(o.engagement??1):1;
  if(!finite(formation))return null;
  const bonuses=contactBonuses(p.practiceNightContact?.own?.candidates??[]);
  const recipes=p.area==='6-4'&&damage.recipes?.ground?damage.recipes:null;
  const stride=v5?14:5,rows=new Array(36*(stride+4*(bonuses.length-1))).fill(0);
  for(const [id,actor] of p.allies.entries()){
    const ammo=o.ammoByShip?.[id]??o.ammo??1;
    if(!finite(ammo)||ammo>1)return null;
    for(const [j,target] of p.foes.entries()){
      if(!target.installation)continue;
      const reading=actor.ground?.[j];
      const pair=id*6+j,row=stride*pair;
      for(const dark of [false,true]){
        if(dark?!night:!day)continue;
        const part=dark?reading?.night:reading?.day;
        if(part?.eligible===false)continue;
        if(part?.eligible!==true||!part.base||!part.effect||!reading.target?.master||
          !Array.isArray(reading.target.items)||reading.target.items.some(e=>!e?.master))return null;
        const pos=row+(dark?5:0),phase=dark?'night':'shelling';
        const hit=o.smokeLevel?fallbackHit(actor,phase,o.smokeLevel):.75;
        const bonus=!dark&&actor.carrier?plan.proficiency[id]:null;
        if(!finite(hit)||!hit||hit>=1||actor.carrier&&!dark&&(!finite(bonus?.rateBonus)||!finite(bonus.damageBonus)))return null;
        rows[pos]=cutoff(hit);rows[pos+1]=cutoff(chance(phase,hit,bonus?.rateBonus));
        const test=dark&&!part.singleOnly&&actor.nightModes?.length>0;
        if(dark&&part.mode?.id==='mainTorpedoRadar'&&(!test||actor.stype!==2||actor.nightModes[0].id!==part.mode.id))return null;
        if(test){
          const rate=activation(actor);
          if(rate===null||!part.mode)return null;
          const limit=cutoff(rate);
          rows[pos+4]=limit===2**32?2:1;rows[pos+5]=limit>>>0;
        }
        const block=recipes&&groundBuilder(t,recipes,reading,dark,test,bonuses,dark?1:formation,
          target.armor,ammo,bonus?.damageBonus??0,MAX_DATA-t.length-rows.length);
        if(block){
          // Consecutive healthy/medium(/severe) rows, ordinary then special,
          // in scout priority order. FAC1 itself only stores their pointers.
          let ptr=block.offset;
          for(let v=0;v<(dark?bonuses.length:1);v++){
            const start=v?36*stride+4*((v-1)*36+pair):pos+2;
            rows[start]=ptr;rows[start+1]=ptr+block.step;ptr+=2*block.step;
            if(!dark)rows[start+2]=ptr;
            if(test){
              const extra=v?start+2:pos+7;
              rows[pos+6]=block.hits;
              rows[extra]=ptr;rows[extra+1]=ptr+block.step;ptr+=2*block.step;
            }
          }
          continue;
        }
        for(const [tier,factor] of (dark?[1,.7]:[1,.7,.4]).entries()){
          for(const special of test?[false,true]:[false])for(const [variant,nightContact] of (dark?bonuses:[0]).entries()){
            const shot=ground.groundAttackPower(reading,{night:dark,special,nightContact,formation:dark?1:formation,damage:factor});
            if(shot.status!=='known'||!Number.isInteger(shot.hits)||shot.hits<1||shot.hits>(special?2:1)||
              !Number.isInteger(shot.power)||shot.power<0||shot.power>65535)return null;
            const ptr=damage(target,shot.power,ammo,false,0,bonus?.damageBonus??0);
            if(!Number.isInteger(ptr)||ptr<=0||ptr>=t.length||t.length>MAX_DATA)return null;
            if(special)rows[pos+6]=shot.variableHits?3:shot.hits;
            const start=variant?36*stride+4*((variant-1)*36+pair)+(special?2:0):pos+(special?7:2);
            rows[start+tier]=ptr;
          }
        }
      }
    }
  }
  const offset=t.length;
  if(offset+rows.length>MAX_DATA)return null;
  t.push(...rows);
  return offset;
}
module.exports={compileGround};
