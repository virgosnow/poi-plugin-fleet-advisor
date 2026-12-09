'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),{spawnSync}=require('node:child_process');
test('other quest import keeps structured data only for matching ID, title and category',t=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'fleet-other-quests-'));
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  const line=path.join(dir,'line.json'),wiki=path.join(dir,'wiki.json'),planner=path.join(dir,'planner.json'),out=path.join(dir,'out.json');
  fs.writeFileSync(line,JSON.stringify({meta:{generatedAt:'fixture'},quests:{
    101:{id:101,category:'编成',nameJa:'第一艦隊',wikiId:'A1',desc:'编成舰队',resource:[1,2,3,4],fixedReward:[{api_kind:13,api_mst_id:3,api_count:2}]},
    102:{id:102,category:'工厂',nameJa:'別任務',desc:'另一个任务',fixedReward:null,choiceReward:null},
    103:{id:103,category:'工厂',nameJa:'第三任務',wikiId:'F3'},
    201:{id:201,category:'出击',nameJa:'出撃',desc:'出击'}
  }}));
  fs.writeFileSync(wiki,JSON.stringify([
    {game_id:101,category:1,name:'第一艦隊',requirements:{category:'fleet',groups:[{ship:'艦',amount:2}]}},
    {game_id:102,category:6,name:'同番号的旧任务',requirements:{category:'simple',times:999}},
    {game_id:201,category:2,name:'出撃',requirements:{category:'sortie'}}
  ]));
  fs.writeFileSync(planner,JSON.stringify({schemaVersion:4,quests:[
    {id:102,code:'wrong',category:'factory',requirements:{objectives:[{count:999}]}},
    {id:103,code:'F3',category:'factory',requirements:{objectives:[{count:{required:2}}]},confidence:{overall:'parsed'}}
  ]}));
  const run=spawnSync(process.execPath,[path.resolve(__dirname,'../../../tools/data/import-other-quests.js'),line,wiki,planner,out],{encoding:'utf8'});
  assert.equal(run.status,0,run.stderr);const data=JSON.parse(fs.readFileSync(out,'utf8'));
  assert.deepEqual(data.entries.map(row=>row.id),[101,102,103]);
  assert.deepEqual(data.entries[0].requirements.groups,[{ship:'艦',amount:2}]);
  assert.deepEqual(data.entries[0].rewards.fixed,[{kind:13,id:3,count:2}]);
  assert.equal(data.entries[1].requirements,undefined);assert.equal(data.entries[1].rewards,undefined);
  assert.equal(data.entries[2].requirementsSource,'quest-planner-v4');
  assert.equal(data.entries[2].requirements.objectives[0].count.required,2);
  assert(data.sources.every(source=>/^[a-f0-9]{64}$/.test(source.sha256)));
});
