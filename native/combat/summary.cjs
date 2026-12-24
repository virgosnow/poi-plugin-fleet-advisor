'use strict';
const {specialAmmoCost}=require('../../src/domain/combat/special_attacks');
const {strideFor,SUMMARY_MAGIC}=require('./packet.cjs');
const GROUP=64,WORDS=24;
const width=combined=>combined?30:24;
const size=(count,combined=false)=>Math.ceil(count/GROUP)*width(combined);
const needed=[0,1,1,2,2,3,4];

// FAS1 keeps one raw record per group, never an average of percentages.
// The order tag is a transport check, not a substitute for JS qualification.
function seedTag(seeds,start,end){
  let tag=0;
  for(let i=start;i<end;i++)tag=(tag+Math.imul(seeds[i],2*i+1))>>>0;
  return tag;
}
function summarize(prepared,detail,seeds,options={}){
  const STRIDE=strideFor(prepared),WORDS=width(prepared.combined);
  if(detail.length!==seeds.length*STRIDE)throw Error('Incomplete detail for summary');
  const {allies,foes}=prepared,words=new Uint32Array(size(seeds.length,prepared.combined));
  for(let start=0,k=0;start<seeds.length;start+=GROUP,k+=WORDS){
    const end=Math.min(seeds.length,start+GROUP);
    words[k]=end-start;words[k+21]=seedTag(seeds,start,end);words[k+22]=start;words[k+23]=SUMMARY_MAGIC;
    for(let i=start;i<end;i++){
      const offset=i*STRIDE;
      if(detail[offset+31]&1){words[k+1]++;continue;}
      const own=detail.subarray(offset,offset+allies.length),enemy=Array.from(detail.subarray(offset+6,offset+6+Math.min(6,foes.length)));
      if(foes.length>6)enemy.push(...detail.subarray(offset+40,offset+40+foes.length-6));
      const sunk=enemy.filter(hp=>hp===0).length,alive=!own.includes(0);
      words[k+2]++;
      words[k+3]+=detail[offset+30];
      if(detail[offset+31]&4)words[k+3]+=256+((detail[offset+31]&2)?65536:0);
      words[k+4]+=Number(alive&&sunk===foes.length);
      words[k+5]+=Number(alive&&sunk>=needed[foes.length]);
      words[k+6]+=Number(enemy[0]===0);
      words[k+7]+=Number(!sunk);
      for(let j=0;j<own.length;j++)words[k+8+j]+=(options.initialHp?.[j]??allies[j].initialHp)-own[j];
      for(let j=0;j<enemy.length;j++)words[k+(j<6?14:18)+j]+=foes[j].hp-enemy[j];
      words[k+20]+=Number(own.filter((hp,j)=>hp<=allies[j].hp*.25).length>=3);
    }
  }
  return words;
}
function validateSummary(words,seeds,initial,canFire=false,canPursue=false,foes=6){
  const combined=initial.length===18,WORDS=width(combined);
  if(words.length!==size(seeds.length,combined))throw Error('Incomplete combat summary');
  for(let start=0,k=0;k<words.length;start+=GROUP,k+=WORDS){
    const end=Math.min(seeds.length,start+GROUP);
    const [samples,stopped,visits,packed,s,a,flag,zero]=words.subarray(k,k+8);
    const severe=packed&255,fired=(packed>>>8)&255,pursuit=packed>>>16;
    if((!canFire&&fired)||(!canPursue&&pursuit)||fired>visits||pursuit>fired)throw Error('Invalid special count');
    if(words[k+23]!==SUMMARY_MAGIC||words[k+22]!==start||words[k+21]!==seedTag(seeds,start,end)||
      samples!==end-start||visits+stopped!==samples||severe>visits||words[k+20]>severe||
      (foes<=6?s>a:a!==0)||s>flag||a+zero>visits||flag+zero>visits)throw Error('Invalid combat summary at '+start);
    for(let j=0;j<initial.length;j++)if(words[k+(j<12?8:12)+j]>visits*initial[j])throw Error('Invalid summary damage');
  }
}
function decodeSummary(prepared,words){
  const groups=[],WORDS=width(prepared.combined);
  for(let k=0;k<words.length;k+=WORDS){
    const [samples,stopped,visits,packed,sVictories,aOrBetter,flagshipSunk,zeroSunk]=words.subarray(k,k+8);
    const severe=packed&255;
    const special=prepared.special?{specialActivations:(packed>>>8)&255,specialWithPursuit:packed>>>16}:{};
    if(prepared.special){
      const costs=night=>specialAmmoCost(prepared.special,prepared.allies.length,prepared.kind,night);
      const day=costs(false),night=costs(true);
      const {specialActivations:used,specialWithPursuit:pursued}=special;
      special.specialAmmoCostSum=day?.map((cost,i)=>cost*(used-pursued)+night[i]*pursued)??null;
    }
    groups.push({...special,start:words[k+22],samples,stopped,visits,severe,sVictories,aOrBetter:prepared.foes.length>6?null:aOrBetter,flagshipSunk,zeroSunk,
      ownDamageTaken:Array.from(words.subarray(k+8,k+8+prepared.allies.length)),
      enemyDamageTaken:Array.from({length:prepared.foes.length},(_,j)=>words[k+(j<6?14:18)+j]),threeOrMoreSevere:words[k+20]});
  }
  return groups;
}
module.exports={width,GROUP,WORDS,size,summarize,validateSummary,decodeSummary};
