'use strict';
// Offline numeric projection of combat_bonuses / opening_asw. No UI provenance.
const {createHash}=require('node:crypto');
const blue=require('../../data/combat_bonuses.json'),asw=require('../../data/asw_bonuses.json');
const TAG=0x46415342,VERSION=2,PROJECTION=3,MAX_WORDS=4194304;
const fields=['firePower','torpedo','antiAir','avoid','accuracy','armor','asw'];
const lists=['ids','types','shipId','shipType','shipClass','shipCountry','shipBase','requiresId','requiresType'];
const common=[...lists,'num','remodel','requiresSR'];
const allowed=[new Set([...common,...fields.slice(0,6),'bomber','scout','requiresAR','requiresAccR','requiresIdNum','requiresIdLevel']),
  new Set([...common,'asw'])];
const digest=value=>createHash('sha256').update(value).digest('hex');
function check(ok){if(!ok)throw Error('Invalid score data');}
const integer=(v,min,max)=>Number.isInteger(v)&&v>=min&&v<=max;
const validId=id=>integer(id,1,65535);
const maxShip=Math.min(blue.maxShipId,asw.maxShipId),maxItem=Math.min(blue.maxEquipmentId,asw.maxEquipmentId);
const compiled=new Map();
function ruleset(version){
  if(compiled.has(version))return compiled.get(version);
  const names=version===PROJECTION?[...fields,'bomber']:fields;
  const rules=[],words=[];
  for(const [kind,data] of [blue,asw].entries())for(const r of data.rules){
    // New condition types must be reviewed, not silently ignored. The two
    // source files do NOT have the same definition of a surface radar.
    check(Object.keys(r).every(k=>allowed[kind].has(k))&&!!r.ids!==!!r.types);
    const values=names.map(k=>r[k]??0);
    if(!values.some(Boolean))continue;
    const radar=(r.requiresSR?(kind?8:1):0)|(r.requiresAR?2:0)|(r.requiresAccR?4:0);
    check(!radar||!(radar&(radar-1)));
    const num=r.num??0,star=r.remodel??0,need=r.requiresId?(r.requiresIdNum||1):0,level=r.requiresIdLevel??0;
    check(values.every(v=>integer(v,-100,100))&&integer(num,0,6)&&integer(star,0,10)&&integer(need,0,6)&&integer(level,0,10));
    words.push(...values,num,star,radar,need,level);
    for(const k of lists){
      // Null country entries cannot match an admitted (integer) hull class.
      const list=k==='shipCountry'?r[k]?.filter(x=>x!==null):r[k];
      if(!list){words.push(0);continue;}
      check(Array.isArray(list)&&integer(list.length,1,256)&&list.every(v=>integer(v,0,65535)));
      words.push(list.length,...list);
    }
    rules.push({r,values,num,star,radar,need,level,dynamic:!!(num||need||radar||r.requiresType)});
  }
  check(rules.length<=4096);
  const result={rules,words,signature:digest(JSON.stringify([version,blue,asw]))};
  compiled.set(version,result);return result;
}
function catalog(store,incremental=false){
  const version=incremental?PROJECTION:VERSION;
  const {rules,words,signature}=ruleset(version),groups=[],index=new Map(),parents=new Map(),stats=[];
  const masters=store.const.$ships;
  for(const [key,m] of Object.entries(masters)){
    const next=Number(m?.api_aftershipid);if(!(next>0))continue;
    if(!parents.has(next))parents.set(next,[]);parents.get(next).push(Number(key));
  }
  for(const e of Object.values(store.info.equips)){
    const id=e?.api_slotitem_id,star=e?.api_level;
    if(!integer(id,1,maxItem)||!integer(star,0,10)||index.has(id*11+star))continue;
    const m=store.const.$equips[id],type=m?.api_type?.[2],icon=m?.api_type?.[3];
    if(m?.api_id!==id||!integer(type,1,255)||!integer(icon,0,255))continue;
    const radar=[12,13,93].includes(type);
    if(radar&&![m.api_saku,m.api_tyku,m.api_houm].every(Number.isFinite)||icon===11&&!Number.isFinite(m.api_saku))continue;
    if(m.api_tais!=null&&(!Number.isFinite(m.api_tais)||m.api_tais<0))continue;
    const flags=(radar&&m.api_saku>=5?1:0)|(radar&&m.api_tyku>=2?2:0)|(radar&&m.api_houm>=8?4:0)|(icon===11&&m.api_saku>=5?8:0);
    if(incremental)stats.push(require('./score_projection.cjs').equipmentStats(m,type,star));
    index.set(id*11+star,groups.length);groups.push([id,star,type,flags]);
  }
  const hull=id=>{
    const m=masters[id];
    if(!integer(id,1,maxShip)||m?.api_id!==id||!integer(m.api_stype,1,255)||!integer(m.api_ctype,0,65535)||
      m.api_aftershipid==null||!integer(Number(m.api_aftershipid),0,65535))return null;
    const ancestors=new Set([id]);
    for(const item of ancestors)for(const previous of parents.get(item)||[])ancestors.add(previous);
    if(ancestors.size>256||![...ancestors].every(validId))return null;
    return [id,m.api_stype,m.api_ctype,ancestors.size,...ancestors];
  };
  return {rules,words,groups,index,hull,stats,version,end:incremental?12:7,
    signature:digest(JSON.stringify(incremental?[signature,groups,stats]:[signature,groups]))};
}
function packet(c,hulls){
  const input=[TAG,c.version,0,hulls.length,c.groups.length,c.rules.length];
  for(const row of c.groups)input.push(...row);
  for(const row of c.stats)input.push(...(row||[0,0,0,0,0]));
  for(const h of hulls)input.push(...h);
  const array=Int32Array.from(input.concat(c.words));array[2]=array.length;
  check(array.length<=MAX_WORDS);return array;
}
// Prove the factorization once, before sharing anything. This independent
// rule-major join verifies every constant and every sparse interaction bit,
// not only a probe of a few likely loadouts. No outfit enumeration is needed.
function qualify(c,hulls,data){
  const n=c.groups.length,rows=n*hulls.length,end=c.end,columns=c.version===PROJECTION?8:7;
  check(data[0]===TAG&&data[1]===c.version&&data[2]===data.length&&data[3]===hulls.length&&data[4]===n&&data[5]===c.rules.length);
  const offsets=new Int32Array(rows),cursor=new Int32Array(rows),totals=new Int32Array(rows*columns);
  let pos=6;
  for(let i=0;i<rows;i++){
    offsets[i]=pos;cursor[i]=pos+end+1;pos=data[pos+end];check(pos>=cursor[i]&&pos<=data.length);
  }
  check(pos===data.length);
  const byId=new Map(),byType=new Map(),radars=[[],[],[],[],[],[],[],[],[]];
  for(const [g,[id,,type,flags]] of c.groups.entries()){
    for(const [map,k] of [[byId,id],[byType,type]]){if(!map.has(k))map.set(k,[]);map.get(k).push(g);}
    for(const bit of [1,2,4,8])if(flags&bit)radars[bit].push(g);
  }
  const matches=(map,list)=>list?.flatMap(id=>map.get(id)||[])||[];
  for(const [j,{r,values,dynamic,radar}] of c.rules.entries()){
    const features=new Map(),mark=(i,b)=>features.set(i,(features.get(i)||0)|b);
    for(const i of r.ids?matches(byId,r.ids):matches(byType,r.types))if(c.groups[i][1]>=(r.remodel||0))mark(i,1);
    for(const i of matches(byId,r.requiresId))mark(i,c.groups[i][1]>=(r.requiresIdLevel||0)?72:8);
    for(const i of radars[radar])mark(i,512);
    for(const i of matches(byType,r.requiresType))mark(i,4096);
    if(!features.size)continue;
    for(let h=0;h<hulls.length;h++){
      const hull=hulls[h],[id,type,cls]=hull;
      if(r.shipId&&!r.shipId.includes(id)||r.shipType&&!r.shipType.includes(type)||r.shipClass&&!r.shipClass.includes(cls)||
        r.shipCountry&&!r.shipCountry.includes(cls)||r.shipBase&&!r.shipBase.some(base=>hull.includes(base,4)))continue;
      for(const [i,f] of features){
        const row=h*n+i;
        if(dynamic)check(data[cursor[row]++]===j*32768+f);
        if(!(f&1)||r.num>1||r.requiresId&&(!(f&64)||r.requiresIdNum>1)||radar&&!(f&512)||r.requiresType&&!(f&4096))continue;
        for(let k=0;k<columns;k++)totals[row*columns+k]+=values[k];
      }
    }
  }
  for(let i=0;i<rows;i++){
    check(cursor[i]===data[offsets[i]+end]);
    for(let k=0;k<columns;k++)check(totals[i*columns+k]===data[offsets[i]+k]);
    if(c.version===PROJECTION){
      const raw=c.stats[i%n],at=offsets[i];
      for(let k=0;k<4;k++)check(data[at+8+k]===(raw?.[k]??0)+data[at+[0,1,3,5][k]]);
    }
  }
  return offsets;
}
module.exports={catalog,packet,qualify,VERSION,PROJECTION,MAX_WORDS,digest,check};
