'use strict';
// https://wikiwiki.jp/kancolle/入渠#cost
// Round once per ship and resource, after accumulating the whole sortie.
function bill(capacity,lost){
  return {fuel:Math.floor(lost*capacity*32/1000),steel:Math.floor(lost*capacity*6/100)};
}

// Charge only the increase over the pre-sortie dock bill. Unknown current
// HP cannot be treated as full health when comparing repair costs.
function repairTable(fleet,capacity){
  const rows=[];
  for(const ship of fleet){
    const cap=capacity(ship.id),start=ship.initialHp;
    if(ship.hpEstimated||!Number.isInteger(cap)||cap<=0||!Number.isInteger(start)||start<=0||
      !Number.isInteger(ship.hp)||ship.hp<start)return null;
    const prior=bill(cap,ship.hp-start);
    rows.push({cap,hp:ship.hp,start,prior});
  }
  return rows.length?rows:null;
}
function recordRepair(table,hp,total){
  for(let i=0;i<table.length;i++){
    const row=table[i];
    if(hp[i]>=row.start)continue;
    const cost=bill(row.cap,row.hp-Math.max(0,hp[i]));
    total.repairFuel+=cost.fuel-row.prior.fuel;
    total.steel+=cost.steel-row.prior.steel;
    // Player policy: one bucket at medium or heavier damage on return.
    if(row.start*2>row.hp&&hp[i]*2<=row.hp)total.buckets++;
  }
}
module.exports={bill,repairTable,recordRepair};
