'use strict';
// Extract ASW facts, or visible combat/evasion facts with --combat. No upstream evaluator.
// Input files are retained outside the package for reproducible source review.
const fs=require('fs'),path=require('path'),crypto=require('crypto');
const combat=process.argv.includes('--combat');
const staged=path.resolve(process.argv[2]||'../tmp/asw-bonus');
const table=fs.readFileSync(path.join(staged,'bonusData.ts'),'utf8');
const hash=crypto.createHash('sha256').update(table).digest('hex');
if(hash!=='244e09b1bfa6e8a51a5af106fa7999dbf5a3b3c7bdcbb0dfacccb7deba894fad')throw Error('Unexpected bonusData.ts revision');
// The upstream table now contains plain numeric literals, including countries.
// Quote its keys and remove trailing commas without evaluating TypeScript.
const literal=table.split('export const bonusData: Bonuses[] = ')[1]?.trim().replace(/;$/,'');
if(!literal)throw Error('Unrecognized source table');
const rows=JSON.parse(literal.replace(/(\w+):/g,'"$1":').replace(/,\s*(?=[\]}])/g,''));
const stats=combat?['firePower','torpedo','bomber','scout','antiAir','avoid','accuracy','armor']:['asw'];
const rules=rows.flatMap(({ids,types,bonuses})=>bonuses.filter(b=>stats.some(k=>b.bonus[k]!==undefined)).map(({bonus,...conditions})=>({...(ids?{ids}:{}),...(types?{types}:{}),...conditions,...Object.fromEntries(stats.filter(k=>bonus[k]!==undefined).map(k=>[k,bonus[k]]))})));
const supported=new Set(['ids','types','shipId','shipType','shipBase','shipClass','shipCountry','remodel','num','requiresId','requiresType','requiresSR',...stats,
  ...(combat?['requiresAR','requiresAccR','requiresIdNum','requiresIdLevel','requiresId2','requiresIdLevel2']:[])]);
for(const r of rules)for(const k of Object.keys(r))if(!supported.has(k))throw Error('Unsupported equipment bonus condition: '+k);
const data={source:{repository:'https://github.com/noro6/kc-web',commit:'b3cd08f8a2bfb7d340ba8c8a2c1bedb3d513fb08',
  path:'src/classes/item/bonusData.ts',retrieved:'2026-12-27',sha256:hash,
  scope:combat?'Firepower, torpedo, bomber, scouting, anti-air, evasion, accuracy and armor visible bonus facts; conditions retained; not improvement damage or hidden fit bonuses':
    'ASW numerical bonus facts, including improvement and combination conditions; not damage improvement multipliers'},
  maxEquipmentId:Math.max(...rows.flatMap(r=>r.ids||[])),
  maxShipId:Math.max(...rows.flatMap(r=>r.bonuses.flatMap(b=>b.shipId||[]))),rules};
fs.writeFileSync(path.join(__dirname,combat?'../../data/combat_bonuses.json':'../../data/asw_bonuses.json'),JSON.stringify(data,null,2)+'\n');
console.log({rules:rules.length,maxEquipmentId:data.maxEquipmentId,fields:[...new Set(rules.flatMap(Object.keys))]});
