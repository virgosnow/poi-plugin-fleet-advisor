'use strict';
const {remodelExperience}=require('../domain/fleet/remodel_experience');

// A planning preference only. Reaching a level does not imply the player
// owns the items needed to remodel. Never chase an already unlocked level.
const REMODEL_WINDOW=5;
function remodelCandidate(row){
  const next=Number(row.master.api_aftershipid),target=Number(row.master.api_afterlv);
  const gap=target-row.level;
  if(!Number.isInteger(next)||next<=0||next===Number(row.ship.api_ship_id)||
    !Number.isInteger(target)||target>99||!Number.isInteger(row.level)||row.level<=1||gap<1||gap>REMODEL_WINDOW)return null;
  const xp=remodelExperience(row.master,row.ship);
  return {row,gap,remaining:xp.status==='remaining'?xp.remaining:Infinity};
}
const remodelOrder=(a,b)=>a.gap-b.gap||b.row.level-a.row.level||a.remaining-b.remaining||a.row.id-b.row.id;

// A remodel preference can change one hull of the light fleet. Still allow
// any legal order and outfit for those ships, including a different flagship.
function remodelPriority(baseline,candidates){
  const ids=new Set(baseline.map(s=>s.id));
  const ranks=new Map(candidates.map(({row},i)=>[row.id,candidates.length-i]));
  return ships=>{
    if(ships.length!==baseline.length)return 0;
    const added=ships.filter(s=>!ids.has(s.id));
    if(added.length>1)return 0;
    return Math.max(0,...(added.length?added:ships).map(s=>ranks.get(s.id)||0));
  };
}

// Compare every proposal against the same safety reference. A series of
// pairwise "almost as good" substitutions must not erode the win rate.
function choosePractice(rows,preferredFlagship,priority){
  const known=rows.filter(r=>r.metrics);
  if(!known.length)return null;
  const best=(pool,score)=>pool.reduce((a,b)=>score(b)>score(a)?b:a);
  const top=(pool,score)=>{const value=score(best(pool,score));return pool.filter(r=>score(r)===value);};
  const win=r=>r.metrics.winRate,sa=r=>r.metrics.saRate;
  // All training preferences share the same win and S+A floors.
  const floor=rate=>Math.max(Math.min(.9,rate),rate-.03);
  const minWin=floor(win(best(known,win)));
  let pool=known.filter(r=>win(r)>=minWin);
  const minSa=floor(sa(best(pool,sa)));
  pool=pool.filter(r=>sa(r)>=minSa);
  pool=top(pool,r=>r.targets);
  if(preferredFlagship)pool=top(pool,r=>Number(r.result.scheme.ships[0].id===preferredFlagship));
  pool=top(pool,r=>-r.carriers);
  // Only the closest trainee counts. Filling more slots with high-level
  // ships cannot accumulate extra priority over a lighter training group.
  if(priority)pool=top(pool,r=>priority(r.result.scheme.ships));
  pool=top(pool,r=>Math.round(r.metrics.trainingValue??0));
  // Keep the safest outfits for each possible flagship. If there is no
  // preferred flagship, a tiny difference in the order's simulated win rate
  // should not force a trainee with almost no MVP chance into first place.
  const safest=rows=>top(top(rows,win),sa);
  const flags=new Map();
  for(const row of pool){
    const id=row.result.scheme.ships[0].id;
    if(!flags.has(id))flags.set(id,[]);
    flags.get(id).push(row);
  }
  pool=[...flags.values()].flatMap(safest);
  pool=top(pool,r=>r.metrics.mvpRate);
  pool=safest(pool);
  pool=top(pool,r=>r.metrics.flagshipXp);
  return best(pool,r=>r.metrics.netScore);
}
module.exports={choosePractice,remodelCandidate,remodelOrder,remodelPriority};
