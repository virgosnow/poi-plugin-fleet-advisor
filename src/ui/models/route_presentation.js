'use strict';
const {pathLabel}=require('../../domain/routes/route_plans');
const {t,registerCatalog}=require('../../shared/i18n');
const {arrivalMessage}=require('../maps/map_localization');
registerCatalog('ja',{'各路线到达概率':'各ルートの到達率'});
registerCatalog('zh-TW',{'各路线到达概率':'各路線抵達機率'});

function routeFormula(option){
  const raw=option?.displayPathLabel||option?.strategy?.pathLabel||option?.pathLabel||option?.nodes?.join('→')||'';
  const paths=[...new Map(raw.split(/[；;]/).map(text=>text.trim().split('→')).map(nodes=>[nodes.join('>'),nodes])).values()];
  const exact=pathLabel(paths);
  if(!exact.includes('；')&&exact.length<=36)return exact;
  // Optional detours may share one formula only when every combination exists.
  const longest=paths.reduce((a,b)=>a.length>=b.length?a:b,[]);
  if(new Set(longest).size===longest.length&&paths.every(p=>p.every((n,i)=>longest.includes(n)&&(!i||longest.indexOf(p[i-1])<longest.indexOf(n))))){
    const optional=longest.filter(n=>!paths.every(p=>p.includes(n)));
    if(optional.length<=6&&paths.length===2**optional.length){
      const candidate=longest.map(n=>optional.includes(n)?`(${n})`:n).join('→');
      if(candidate.length<=36)return candidate;
    }
  }
  let prefix=0,suffix=0;const shortest=Math.min(...paths.map(p=>p.length));
  while(prefix<shortest&&paths.every(p=>p[prefix]===paths[0][prefix]))prefix++;
  while(suffix<shortest-prefix&&paths.every(p=>p[p.length-1-suffix]===paths[0][paths[0].length-1-suffix]))suffix++;
  // Show short, unequal approaches to a shared suffix as complete arms.
  // In particular, 5-1 reaches E directly from B, but via D from A.
  if(!prefix&&suffix>=2&&paths.length===2&&paths.every(p=>p.length>suffix&&p.length<=suffix+2)){
    const arms=paths.map(p=>p.slice(0,-suffix).join('→'));
    const label=`(${arms.join(' / ')})→${paths[0].slice(-suffix).join('→')}`;
    if(label.length<=36)return label;
  }
  const alternatives=nodes=>[...new Set(nodes.flatMap(n=>n.split('/')))].sort().join('/');
  const first=prefix?paths[0].slice(0,prefix):[alternatives(paths.map(p=>p[0]))];
  const last=suffix?paths[0].slice(-suffix):[alternatives(paths.map(p=>p.at(-1)))];
  // Ellipsis deliberately leaves the complex middle unspecified. Independent
  // slash groups there would invent impossible cross-branch combinations.
  if(suffix===1&&paths.every(p=>p.length>prefix+2))last.unshift(alternatives(paths.map(p=>p.at(-2))));
  const compact=[...first,'…',...last].join('→');
  return compact.length<=36?compact:[...first.slice(0,2),'…',...last.slice(-2)].join('→');
}

const {withArrivalNotes}=require('../../application/models/route_notes');

function arrivalNote(h,arrival){
  if(!arrival.note)return null;
  const allLines=arrival.noteLines||arrival.note.split('\n').map(text=>({text}));
  const branches=allLines.filter(row=>row.nodes);
  // A non-certain journey also proves another exit, even when that exit does
  // not lead to the target and therefore has no row in the goal-path list.
  const multiple=branches.length>1||arrival.hasOtherBranches||branches.some(row=>Number.isFinite(row.probability)&&row.probability>0&&row.probability<1-1e-9);
  const lines=allLines.filter(row=>row.kind!=='phase'&&
    !(row.kind==='probabilitySummary'&&/^所选合流路线(?:\s|$)/.test(row.text||''))&&
    (multiple||row.playerChoices?.length||/^能动分[歧岐]/.test(row.text||'')));
  if(!lines.length)return null;
  const content=[];
  for(let i=0;i<lines.length;i++){
    const row=lines[i];
    if(!row.nodes){content.push(h('small',{key:i,'data-muted':row.muted||undefined},arrivalMessage(row)));continue;}
    const branches=[];
    for(;;){
      const branch=lines[i];
      branches.push(h('li',{key:branch.nodes.join('>'),className:'paa-wb-arrival-path'},
        h('span',null,branch.nodes.join('→')),h('span',{className:'paa-wb-arrival-chance'},branch.value==='待确认'?t(branch.value):branch.value)));
      if(!lines[i+1]?.nodes)break;
      i++;
    }
    content.push(h('ul',{key:`paths-${i}`,className:'paa-wb-arrival-paths','aria-label':t('各路线到达概率')},...branches));
  }
  return h('div',{className:'paa-wb-arrival-note'},...content);
}
module.exports={routeFormula,withArrivalNotes,arrivalNote};
