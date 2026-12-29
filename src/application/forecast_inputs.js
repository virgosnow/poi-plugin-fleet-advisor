'use strict';

// Port bookkeeping is visible in the ship cards, but simulations start with
// full fuel/ammo. Keep these projections out of search and application checks.
function forecastShip(ship,{practice=false}={}){
  if(!ship)return ship;
  const {api_fuel,api_bull,api_exp,api_locked,api_locked_equip,api_ndock_time,api_ndock_item,...input}=ship;
  // Only single-battle practice can bucket morale. Even a one-point change
  // can cross a threshold after the next battle on a sortie.
  const morale=ship.api_cond;
  if(practice&&Number.isFinite(morale)&&morale>=0)
    input.api_cond=morale<=19?0:morale<29?20:morale<=29?29:morale<33?30:morale<50?33:morale<53?50:53;
  return input;
}

function forecastItem(item){
  if(!item)return item;
  const {api_locked,...input}=item;
  return input;
}

module.exports={forecastShip,forecastItem};
