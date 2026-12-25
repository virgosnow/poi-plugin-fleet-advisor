'use strict';

// Gross rewards per visit, not route net income. Regular nodes roll a base
// amount before equipment bonuses. Capped nodes list the base and hard cap.
// See docs/DATA_SOURCES.md for the gain tables and map-specific exceptions.
const base=(resource,min,max,drum=2,landing=3)=>({resource,min,max,drum,landing,base:true});
const bauxite=(min,max)=>base('bauxite',min,max,1.5,2);
const capped=(resource,min,max,drum,landing)=>({resource,min,max,drum,landing});
const item=(resource,extra)=>({resource,min:1,max:extra?2:1,extra});
const recon={groups:[
  {label:'success',drops:[['ammo',50,80],['bauxite',30,50],['development',1]]},
  {label:'great',drops:[['ammo',100,200],['bauxite',80,150],['development',2,4]]}
],note:'recon'};
const finish={groups:[
  {label:'before',drops:[['fuel',300,1000],['ammo',300,500],['steel',100,300],['bauxite',100,200]]},
  {label:'clear',drops:[['fuel',1000]]},
  {label:'after',drops:[['fuel',50,100],['ammo',50,100],['steel',50,100],['bauxite',50]]}
],note:'one'};
const rewards={
  '1-2':{B:base('ammo',10,20)},
  '1-3':{D:base('fuel',10,20),G:base('fuel',10,30)},
  '1-4':{C:base('steel',10,20),E:base('ammo',10,20),G:bauxite(10,20)},
  '1-6':{G:capped('ammo',20,40),M:capped('fuel',40,80),N:finish},
  '2-1':{B:base('steel',10,30),E:item('burner')},
  '2-2':{A:bauxite(10,20),F:bauxite(15,35),J:item('burner')},
  '2-3':{D:base('fuel',15,45),G:base('ammo',15,45),H:base('ammo',20,40),I:base('fuel',15,45)},
  '2-4':{A:item('bucket','bucketBonus'),D:base('fuel',25,60),G:item('development'),N:base('ammo',20,60)},
  '2-5':{M:capped('fuel',50,150,10,5),N:capped('steel',50,150,5,10)},
  '3-1':{A:base('ammo',35,140)},
  '3-2':{B:base('ammo',50,150),I:item('smallBox','boxBonus')},
  '3-3':{D:item('mediumBox'),H:item('largeBox')},
  '3-4':{E:bauxite(25,150),K:item('largeBox','boxBonus'),O:item('mediumBox','boxBonus')},
  '3-5':{J:capped('ammo',50,150,10)},
  '4-1':{B:base('fuel',40,120)},
  '4-2':{J:bauxite(40,60),K:base('steel',20,80)},
  '4-3':{B:base('fuel',30,90),J:bauxite(50,100)},
  '4-4':{C:base('fuel',60,150),J:base('steel',40,105)},
  '5-1':{C:base('steel',25,50),H:base('ammo',40,80)},
  '5-2':{G:base('ammo',20,50),J:bauxite(40,80)},
  '5-3':{F:base('ammo',60,80),H:base('steel',50,80)},
  '5-4':{I:capped('ammo',60,180,10,15)},
  '5-5':{E:capped('fuel',40,180,15,10)},
  '6-3':{G:recon,H:recon},
  '7-1':{E:base('fuel',10,20),I:base('fuel',30,50)},
  '7-2':{K:base('fuel',25,40)},
  // 7-3 O uses the non-bauxite bonus rates.
  '7-3':{H:base('fuel',30,50),O:base('bauxite',40,60)},
  '7-4':{O:{both:[capped('fuel',40,200,8,7),capped('bauxite',20,120,6,10)]}}
};
module.exports={rewards};
