'use strict';
const {t,getLocale,registerCatalog}=require('../../shared/i18n');
const catalog=require('../i18n/maps'),routeNames=require('../i18n/route_names.json');
const enemyNamesTW=require('../i18n/enemy_names_zh_tw.json');
const enemyFamilyTW=require('../i18n/enemy_family_zh_tw.json');
const enemiesById=new Map(require('../../../data/sortie/enemy_catalog.json').enemies.map(row=>[Number(row.apiId),row]));
registerCatalog('zh-CN',catalog.zhCN);registerCatalog('ja',catalog.ja);registerCatalog('zh-TW',catalog.zhTW);

// Stable route key plus source name avoids mislabelling an adaptively renamed
// fixed path or a route changed after the review catalog was prepared.
function routeName(option){
  if(!option)return '';
  if(option.saury)return t('秋刀鱼')+' · '+routeName({key:option.baseKey,name:option.baseName});
  // The route title stays fixed when a different template wins or a fleet
  // resolves a fork. The path beside it still reflects the actual fleet.
  if(option.pickerName)return t(option.pickerName);
  const item=routeNames[option.key],name=option.name||'';
  if(item&&item.source===name){
    const locale=getLocale();
    return locale==='ja-JP'?item.ja:locale==='zh-TW'?item.zhTW:item.zhCN||name;
  }
  return t(name);
}
function routeComposition(option){
  const item=routeNames[option?.key];
  if(!item?.composition||item.source!==option.name||option.pickerName||option.saury)return '';
  return item.composition[getLocale()==='ja-JP'?'ja':getLocale()==='zh-TW'?'zhTW':'zhCN']||'';
}
function arrivalMessage(row){
  if(row.playerChoices?.length){
    const choices=row.playerChoices.map(({from,to})=>t('{from} 点选 {to}',{from,to}));
    return t('能动分歧：{choices}',{choices:choices.join(getLocale()==='ja-JP'?'、':'，')});
  }
  return row.pathChance?t('所选路线 {chance}',{chance:row.pathChance}):t(row.text);
}
function phaseLabel(label){
  const match=/^第\s*(\d+)\s*阶段$/.exec(String(label||''));
  return match?t('map.phase',{number:match[1]}):t(label||'推荐路线');
}
function airState(value){
  if(value==='制空待确认'||value==='无航空战')return t(value);
  const match=/^预计(无航空战|空确|空优|空均|空劣|丧失)(?:～(空确|空优|空均|空劣|丧失))?$/.exec(String(value||''));
  if(!match)return value;
  return t('map.predictedAir',{state:t(match[1])+(match[2]?'～'+t(match[2]):'')});
}
const formations={単縦:'lineAhead',複縦:'doubleLine',輪形:'diamond',梯形:'echelon',単横:'lineAbreast',警戒:'vanguard'};
const share=(count,total)=>`${(100*count/total).toFixed(1)}%`;
function enemyFormation(row,sample){
  return row.formation.map((name,i)=>{
    const label=formations[name]?t(`map.formation.${formations[name]}`):name;
    return sample?.counts.length>1?`${label} ${share(sample.counts[i],sample.total)}`:label;
  }).join(' / ');
}
function observedShare({count,total,range,stage}){
  const [low,high]=range.split('-');
  return t('map.observedShare',{stage:t(`map.stage.${stage}`),range:low===high?low:`${low}–${high}`,share:share(count,total),count,total});
}
function patternLabel(row,rows){
  const duplicates=rows.filter(other=>other.pattern===row.pattern);
  const suffix=duplicates.length>1?`-${duplicates.indexOf(row)+1}`:'';
  return `${row.pattern}${suffix}${row.finalForm===true?t(' 斩杀'):''}`;
}
// The top-level rows describe only the representative path, not every branch.
function nodeOrders(combat,paths){
  const {nodes,branches,representativePath}=combat.diagnostics||{};
  const readings=branches?.length?branches:[{path:representativePath||combat.path||(paths.length===1?paths[0]:null),formations:nodes}];
  const byNode=new Map(),ownFormations=new Map(),smokeHints=new Map();
  for(const {path,formations} of readings){
    if(!Array.isArray(path)||!Array.isArray(formations))continue;
    const source=path.join('→');
    if(!paths.some(p=>p.join('→')===source))continue;
    for(const {id,ownFormation,kind,smoke} of formations){
      const key=`map.formation.${ownFormation}`;
      if(!path.includes(id)||!Object.hasOwn(catalog.zhCN,key))continue;
      if(!byNode.has(id))byNode.set(id,new Map());
      // A prepared raid-only forecast can still give formation advice, never smoke.
      byNode.get(id).set(source,{formation:t(key),smoke:combat.status==='estimated'&&kind!=='unknown'?smokeHint(smoke):null});
    }
  }
  for(const [id,choices] of byNode){
    const count=paths.filter(path=>path.includes(id)).length;
    const shared=rows=>rows.length===count&&new Set(rows).size===1;
    const names=[...choices.values()].map(row=>row.formation);
    const formation=shared(names)?names[0]:[...choices].map(([path,row])=>`${row.formation}（${path}）`).join('／');
    ownFormations.set(id,t('map.ownFormation',{formation}));
    const smoke=[...choices].filter(([,row])=>row.smoke);
    if(smoke.length)smokeHints.set(id,shared(smoke.map(([,row])=>row.smoke))?smoke[0][1].smoke:
      smoke.map(([path,row])=>`${path}：${row.smoke}`).join('\n'));
  }
  return {ownFormations,smokeHints};
}
function ownFormations(combat,paths){return nodeOrders(combat,paths).ownFormations;}
function smokeHint(smoke){
  const {rate,layers}=smoke||{};
  if(!(rate>0)||!Array.isArray(layers)||layers.length!==3||![rate,...layers].every(p=>Number.isFinite(p)&&p>=0&&p<=1)||
    Math.abs(layers[0]+layers[1]+layers[2]-rate)>1e-8)return null;
  const [total,one,two,three]=[rate,...layers].map(p=>`${Math.round(p*1000)/10}%`);
  return t('map.smoke',{rate:total,one,two,three});
}
function enemyName(enemy){
  const original=enemy?.name||'',id=Number(enemy?.apiId),entry=enemiesById.get(id);
  if(!entry||enemy?.identityVerified===false)return original;
  // A family aggregates distinct variants; the representative portrait's ID
  // must not turn the label into that individual variant's name.
  if(enemy?.familyKey)return getLocale()==='ja-JP'?enemy.familyKey:
    getLocale()==='zh-TW'?(enemyFamilyTW[original]||original):original;
  return getLocale()==='ja-JP'?(entry.kcwikiNameJa||entry.name||original):
    getLocale()==='zh-TW'?(enemyNamesTW[String(id)]||original):original;
}
function airbaseName(base){return base?.nameIsFallback?t('map.airbaseName',{number:base.id}):base?.name||'';}
module.exports={routeName,routeComposition,arrivalMessage,phaseLabel,airState,ownFormations,nodeOrders,enemyName,airbaseName,
  enemyFormation,observedShare,patternLabel};
