'use strict';
const {MAX_WORDS}=require('./batch.cjs');

// Structured clone does not preserve identity across messages. Keep a private
// ordered dictionary on both ends of one port. Never reuse another lane's ID.
function nodePort(){
  const known=new WeakMap(),rows=new Map();
  let last=0,total=0;
  function add(block){
    if(!(block?.first instanceof Uint32Array)||!(block.recipe instanceof Uint32Array)||
      !(block.overlays instanceof Uint32Array)||!Number.isSafeInteger(block.width)||block.width<68||
      !block.first.length||block.first.length>block.width||last===0xffffffff)throw Error('Invalid shared node');
    const words=block.width+block.overlays.length+block.recipe.length;
    if(words>MAX_WORDS)throw Error('Shared node exceeds budget');
    while(rows.size>=512||words+total>MAX_WORDS){
      const id=last-rows.size+1,prior=rows.get(id);
      rows.delete(id);known.delete(prior.block);total-=prior.words;
    }
    rows.set(++last,{block,words});known.set(block,last);total+=words;
  }
  function encode(entry){
    if(!entry.blocks)return entry;
    const blocks=entry.blocks.map(({block,repeats,appendix})=>{
      const id=known.get(block);
      if(id)return {id,repeats,appendix};
      add(block);return {id:last,block,repeats,appendix};
    });
    return {...entry,blocks};
  }
  function decode(entry){
    if(!entry.blocks)return entry;
    if(entry.blocks.length!==entry.data[6]||entry.blocks.length>512)throw Error('Invalid shared node count');
    const blocks=entry.blocks.map(({id,block,repeats,appendix},i)=>{
      if(block){
        if(id!==last+1)throw Error('Unexpected shared node generation');
        add(block);
      }else block=rows.get(id)?.block;
      if(!block||block.width!==entry.data[32+5*i]||!(appendix instanceof Uint32Array)||
        appendix.length!==entry.data[33+5*i])throw Error('Missing shared node');
      return {block,repeats,appendix};
    });
    return {...entry,blocks};
  }
  return {encode,decode};
}
module.exports={nodePort};
