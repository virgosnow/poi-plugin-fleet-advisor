'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {renderMutedRoutes,cachedMutedRoutes}=require('../../src/ui/maps/muted_route_layer');

test('muted routes are composited from the correct atlas parts and preserve trimmed offsets',async()=>{
  const calls=[],ctx={save(){calls.push(['save']);},restore(){calls.push(['restore']);},beginPath(){},
    rect(...args){calls.push(['rect',...args]);},clip(){},drawImage(...args){calls.push(['draw',...args]);},
    fillRect(...args){calls.push(['fill',...args]);}};
  const canvas={getContext:()=>ctx,toDataURL:()=> 'data:image/png;base64,layer'};
  const map={width:1200,height:720,lines:{a:{x:15,y:20,sprite:{frame:{x:4,y:12,w:30,h:8},
    spriteSourceSize:{x:2,y:3},sourceSize:{w:40,h:15}}},b:{x:70,y:80,sprite:{frame:{x:8,y:110,w:20,h:5},
    spriteSourceSize:{x:0,y:0},sourceSize:{w:20,h:5}}}}};
  const parts=[{image:'a',offsetY:0,height:100},{image:'b',offsetY:100,height:100}];
  const result=await renderMutedRoutes(map,parts,{createElement:()=>canvas},{readImage:async(_,url)=>url});
  assert.equal(result,'data:image/png;base64,layer');assert.equal(canvas.width,1200);assert.equal(canvas.height,720);
  assert.deepEqual(calls.filter(c=>c[0]==='draw'),[
    ['draw','a',4,12,30,8,17,23,30,8],['draw','b',8,10,20,5,70,80,20,5]]);
  assert.deepEqual(calls.filter(c=>c[0]==='rect'),[['rect',15,20,40,15],['rect',70,80,20,5]]);
  assert.equal(ctx.globalCompositeOperation,'source-in');assert.equal(ctx.fillStyle,'rgb(51,69,92)');
});

test('unsupported sprites fail so the original route renderer remains available',async()=>{
  const map={width:20,height:20,lines:{a:{x:0,y:0,sprite:{rotated:true,frame:{x:0,y:0,w:1,h:1},spriteSourceSize:{x:0,y:0},sourceSize:{w:1,h:1}}}}};
  const ctx={},doc={createElement:()=>({getContext:()=>ctx})};
  await assert.rejects(renderMutedRoutes(map,[{image:'a',offsetY:0,height:20}],doc,{readImage:async()=>({})}),/Unsupported map sprite/);
});

test('compositing only includes routes for the selected stage',async()=>{
  const draws=[],sprite={frame:{x:0,y:0,w:1,h:1},spriteSourceSize:{x:0,y:0},sourceSize:{w:1,h:1}};
  const map={width:10,height:10,lines:{early:{x:1,y:0,sprite},late:{x:2,y:0,sprite}}};
  const ctx={save(){},restore(){},beginPath(){},rect(){},clip(){},drawImage(...args){draws.push(args);},fillRect(){}};
  const doc={createElement:()=>({getContext:()=>ctx,toDataURL:()=>'ok'})};
  await renderMutedRoutes(map,[{image:'atlas',offsetY:0,height:10}],doc,{readImage:async()=>({}),lineKeys:new Set(['early'])});
  assert.equal(draws.length,1);assert.equal(draws[0][5],1);
});

test('cached charts isolate unlock, early, late and unfiltered route sprites',async()=>{
  const maps=require('../../data/sortie/maps/index.json').maps;
  for(const [area,stages] of [['5-6',['gauge1','gimmick','gauge2','gauge3']],['7-5',['gauge1','gimmick','gauge3']]]){
    const map=maps[area],parts=map.resources.map((part,i)=>({...part,image:String(i)}));
    const doc={createElement(type){
      if(type==='img')return {set src(value){this.index=Number(value);this.onload();}};
      const draws=[],ctx={save(){},restore(){},beginPath(){},rect(){},clip(){},fillRect(){},
        drawImage(image,x,y){draws.push([image.index,x,y]);}};
      return {getContext:()=>ctx,toDataURL:()=>JSON.stringify(draws)};
    }};
    const load=phase=>cachedMutedRoutes(area,parts,doc,phase);
    const full=JSON.parse(await load());assert.equal(full.length,Object.keys(map.lines).length);
    for(const [i,phase] of stages.entries()){
      const layer=load(phase);assert.equal(load(phase),layer);
      // On these two pinned charts the reviewed phase boundaries coincide
      // with atlas increments. The renderer must not draw a future sprite.
      const expected=full.filter(([part])=>part<=i);
      assert.deepEqual(JSON.parse(await layer),expected,`${area} ${phase}`);
    }
    if(area==='7-5')assert.equal(await load('gauge2'),await load('gimmick'));
  }
});
