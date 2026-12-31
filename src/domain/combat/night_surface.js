'use strict';
const pt=require('./pt_boats');
const {evadeTerm}=require('./combat_hit');

// https://wikiwiki.jp/kancolle/夜戦 and /命中と回避について
// Calculate once per projected outfit. Do not reuse daytime gun fit at night.
function equipment(items,hull){
  let accuracy=0,light=false,largeLight=false,flare=false;
  for(const {master,type,instance} of items){
    const hit=Number(master?.api_houm??0),stars=Number(instance?.api_level??0);
    const coefficient=[14,15,17,21,27,28,40].includes(type)?0:
      [12,13,93].includes(type)&&hit>=3?1.6:1.3;
    accuracy+=hit+coefficient*Math.sqrt(stars);
    light||=type===29||type===42;
    largeLight||=type===42;
    flare||=type===33;
  }
  // Non-stacking reference, best documented for the No.3 gun.
  const cruiser=[5,6].includes(hull?.api_stype)||hull?.api_name==='三隈改二特';
  const heavyGun=cruiser&&items.some(e=>/^(?:試製)?20\.3cm(?:\([234]号\))?連装砲$/.test(
    (e.master?.api_name||'').replace(/\s/g,'').normalize('NFKC')));
  return {accuracy,light,largeLight,flare,...(heavyGun?{gunHit:10}:{})};
}

// One roll per surviving bearer, no stacking of identical effects.
// https://wikiwiki.jp/kancolle/照明弾
function illuminate(ships,hp,rng){
  let bearer=-1,rerolls=0,flare=false;
  for(let i=0;i<ships.length;i++){
    const info=ships[i].nightGear;
    if(info?.light&&hp[i]>1&&(info.largeLight?2:1)>rerolls){
      bearer=i;rerolls=info.largeLight?2:1;
    }
    if(info?.flare&&hp[i]>4&&!flare)flare=rng()<.71;
  }
  return rerolls||flare?{light:bearer>=0,bearer,rerolls,flare}:null;
}
// Wiki 探照灯: one active bearer, large first then fleet order. Redraw
// before flagship cover, from the same eligible surface targets only.
function selectTarget(indices,count,rng,lights){
  let chosen=indices[Math.min(count-1,Math.floor(rng()*count))];
  if(count<2||!lights?.light||chosen===lights.bearer)return chosen;
  const index=indices.indexOf(lights.bearer);
  if(index<0||index>=count)return chosen;
  for(let n=0;n<lights.rerolls&&chosen!==lights.bearer;n++)
    chosen=indices[Math.min(count-1,Math.floor(rng()*count))];
  return chosen;
}
function ciBonus(own,enemy){
  return (own?.light?7:0)+(own?.flare?4:0)-(enemy?.light?5:0)-(enemy?.flare?10:0);
}

function activationRate(actor,mode,hp,bonus){
  const term=actor.nightFixed?.term;
  if(!mode.coefficient)return actor.doubleAttackRate??.7;
  if(!Number.isFinite(term))return .4;
  return (term+(actor.index===0?15:0)+(bonus!==null&&hp<=actor.hp*.5?18:0)+(bonus??0))/mode.coefficient;
}
// A failed DD-specific roll can still fall through to a standard recipe.
function chooseMode(actor,hp,rng,bonus=0){
  // Null keeps non-sortie projections on their original single recipe.
  for(const mode of actor.nightModes){
    if(rng()<activationRate(actor,mode,hp,bonus))return mode;
    if(bonus===null)break;
  }
  return null;
}
const formation={lineAhead:1,doubleLine:.9,diamond:.7,echelon:.9,lineAbreast:.8};
function nightTerm(level,luck,accuracy,from,condition,contact,lights,mode,carrier=false,antiPT=null){
  const scout=contact>=9?1.2:contact>=7?1.15:contact>=5?1.1:1;
  const base=Math.floor((69+(lights?.flare?5:0))*scout+2*Math.sqrt(level)+1.5*Math.sqrt(luck)+accuracy+(antiPT?.aim??0));
  const morale=condition<29?.5:condition<33?.8:condition>=53?1.2:1;
  // Carrier CI accuracy is unresolved. Keep the base night term only.
  const multiplier=carrier?1:mode==='torpedoDouble'?1.65:mode==='doubleAttack'?1.1:mode?1.2:1;
  const term=base*(formation[from]??1)*morale*multiplier;
  return (antiPT?term:Math.floor(term))+(lights?.light?7:0);
}
function hit(attacker,target,from,to,condition,contact,lights,mode,lit=false){
  if(target.submarine)return null;
  const {level,luck,nightGear}=attacker;
  const avoid=evadeTerm(target.evasion??target.referenceEvasion??target.nightEvasion,target.luck,to,1,'night',lit);
  if(avoid===null||![level,luck,condition,nightGear?.accuracy,formation[from]].every(Number.isFinite))return null;
  const gear=target.pt?attacker.antiPT:null;
  const adjusted=nightTerm(level,luck,nightGear.accuracy,from,condition,contact,lights,mode,attacker.carrier,gear)+(nightGear.gunHit||0)+(attacker.battleship?attacker.accuracy?.fit||0:0);
  const term=gear?pt.hitTerm(adjusted,gear,'night'):adjusted;
  return (Math.min(96,Math.max(10,term-avoid))+1)/100;
}
module.exports={nightTerm,equipment,illuminate,selectTarget,ciBonus,activationRate,chooseMode,hit};
