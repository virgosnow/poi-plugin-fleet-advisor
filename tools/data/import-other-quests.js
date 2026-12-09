'use strict';
// Import reference facts from local upstream snapshots. A game ID and title
// must both match before an entry can be used in the overview.
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const [lineFile,wikiFile,plannerFile,output=path.resolve(__dirname,'../../data/quests/other.json')]=process.argv.slice(2);
if(!lineFile||!wikiFile||!plannerFile)throw Error('Usage: node tools/data/import-other-quests.js <quest-line.json> <kcwiki.json> <planner.json> [output.json]');
const lineBytes=fs.readFileSync(lineFile),wikiBytes=fs.readFileSync(wikiFile),plannerBytes=fs.readFileSync(plannerFile);
const line=JSON.parse(lineBytes),wiki=JSON.parse(wikiBytes),planner=JSON.parse(plannerBytes);
if(!line?.quests||!Array.isArray(wiki)||planner?.schemaVersion!==4||!Array.isArray(planner.quests))throw Error('Invalid quest source');
const categories={'编成':1,'补给/入渠':5,'工厂':6,'改装':7,'其他':null};
const titleKey=s=>String(s||'').normalize('NFKC').replace(/\s/g,'');
const wikiRows=new Map();
for(const row of wiki)if(Number.isSafeInteger(row.game_id)){
  if(!wikiRows.has(row.game_id))wikiRows.set(row.game_id,[]);
  wikiRows.get(row.game_id).push(row);
}
const plannerRows=new Map(),plannerCategories={composition:1,supply:5,factory:6,modernization:7};
for(const row of planner.quests)if(Number.isSafeInteger(row.id)&&Object.hasOwn(plannerCategories,row.category)){
  if(!plannerRows.has(row.id))plannerRows.set(row.id,[]);
  plannerRows.get(row.id).push(row);
}
function reward(value){
  const kind=value?.api_kind,id=value?.api_mst_id,count=value?.api_count,level=value?.api_slotitem_level;
  if(![11,12,13,14,18].includes(kind)||!Number.isSafeInteger(count)||count<=0||
    kind!==18&&(!Number.isSafeInteger(id)||id<=0)||level!==undefined&&(!Number.isSafeInteger(level)||level<0||level>10))return null;
  return {kind,...id!==undefined?{id}:{},count,...level>0?{level}:{}};
}
const entries=[];
for(const row of Object.values(line.quests)){
  if(!Object.hasOwn(categories,row.category)||!Number.isSafeInteger(row.id)||row.id<=0||
    typeof row.nameJa!=='string'||!row.nameJa.trim())continue;
  const matches=(wikiRows.get(row.id)||[]).filter(q=>titleKey(q.name)===titleKey(row.nameJa)&&
    (categories[row.category]===null||q.category===categories[row.category]));
  const plannerMatches=(plannerRows.get(row.id)||[]).filter(q=>row.wikiId&&q.code===row.wikiId&&
    (categories[row.category]===null||plannerCategories[q.category]===categories[row.category]));
  const planned=plannerMatches.length===1?plannerMatches[0]:null;
  const structured=planned?.requirements||matches.length===1&&matches[0].requirements&&typeof matches[0].requirements==='object'&&matches[0].requirements||null;
  const fixed=Array.isArray(row.fixedReward)?row.fixedReward.map(reward):[];
  const choices=Array.isArray(row.choiceReward)?row.choiceReward.map(group=>Array.isArray(group)?group.map(reward):[null]):[];
  const validRewards=!fixed.includes(null)&&!choices.some(group=>!group.length||group.includes(null));
  const hasRewards=validRewards&&(fixed.length>0||choices.length>0||
    Array.isArray(row.fixedReward)&&Array.isArray(row.choiceReward));
  const resources=Array.isArray(row.resource)&&row.resource.length===4&&row.resource.every(n=>Number.isSafeInteger(n)&&n>=0)?row.resource:null;
  entries.push({id:row.id,title:row.nameJa,category:categories[row.category],...row.wikiId?{code:row.wikiId}:{},
    ...row.period?{period:row.period}:{},...typeof row.desc==='string'&&row.desc.trim()?{description:row.desc.trim()}:{},
    ...structured?{requirements:structured,requirementsSource:planned?'quest-planner-v4':'kcwiki',
      ...planned?.confidence?{confidence:planned.confidence}:{}}:{},...resources?{resources}:{},
    ...hasRewards?{rewards:{fixed,choices}}:{}});
}
entries.sort((a,b)=>a.id-b.id||a.title.localeCompare(b.title));
const hash=bytes=>crypto.createHash('sha256').update(bytes).digest('hex');
const result={schemaVersion:1,sources:[
  {url:'https://github.com/cnxin/poi-plugin-quest-line/blob/master/assets/quests.json',sha256:hash(lineBytes),generatedAt:line.meta?.generatedAt,license:'MIT; see SOURCE_LICENSE'},
  {url:'https://github.com/kcwikizh/kcwiki-quest-data',dataUrl:'https://kcwikizh.github.io/kcwiki-quest-data/data.min.json',sha256:hash(wikiBytes),license:'MIT; see KCWIKI_SOURCE_LICENSE'},
  {url:'https://github.com/AriakeRika/poi-plugin-quest-planner',dataUrl:'https://github.com/AriakeRika/poi-plugin-quest-planner/blob/main/data/quests.json',sha256:hash(plannerBytes),generatedAt:planner.generatedAt,license:'MIT; see PLANNER_SOURCE_LICENSE'}
],entries};
fs.writeFileSync(output,JSON.stringify(result,null,2)+'\n');
console.log(JSON.stringify({entries:entries.length,structured:entries.filter(q=>q.requirements).length,descriptions:entries.filter(q=>q.description).length,rewards:entries.filter(q=>q.rewards).length}));
