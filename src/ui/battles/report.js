'use strict';
const t=require('./catalog');
const metrics=['arrival','sVictory','aOrBetter','bossS','flagship'];
const pct=n=>Number.isFinite(n)?`${+(n*100).toFixed(1)}%`:'—';
const value=v=>v??'—';
const yesNo=v=>typeof v==='boolean'?t(v?'yes':'no'):'—';
const name=(masters,id)=>masters?.[id]?.api_name||(id?`#${id}`:'—');
const nodeName=node=>node.node||(node.cell?t('cell',{n:node.cell}):'—');
const smallSample=30;
function time(ms){
  if(!Number.isFinite(ms))return '—';
  const d=new Date(ms),pad=v=>String(v).padStart(2,'0');
  return `${d.getFullYear()}-${pad(d.getMonth()+1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}
function table(h,label,headers,rows){
  return h('div',{className:'paa-battle-scroll'},h('table',{'aria-label':label},
    h('thead',null,h('tr',null,...headers.map(key=>h('th',{key,scope:'col'},t(key))))),
    h('tbody',null,...rows.map((row,i)=>h('tr',{key:i},...row.map((cell,j)=>h('td',{key:j},cell)))))));
}
function validation(h,data){
  const rows=data.calibration||[],small=rows.some(r=>r.count<smallSample);
  return h('section',{className:'paa-battle-validation','aria-label':t('validation')},
    h('div',{className:'paa-battle-meta'},h('strong',null,t('matched',data)),h('span',null,t('rankIgnored')),
      small?h('span',{className:'paa-battle-caution'},t('insufficient',{n:smallSample})):null),
    !rows.length?h('p',{className:'paa-battle-empty'},t('noSamples')):
      table(h,t('validation'),['area','model','metric','band','samples','predicted','actual','bias'],rows.map(r=>[
        value(r.area),value(r.model),t(r.metric),`${r.band*10}–${r.band*10+10}%`,
        h('span',{className:r.count<smallSample?'paa-battle-caution':undefined},r.count),pct(r.predicted),pct(r.actual),
        Number.isFinite(r.bias)?`${r.bias>0?'+':''}${+(100*r.bias).toFixed(1)}`:'—'
      ])));
}
function outcomeLabel(record){
  const {outcome,source,mode,match,partial}=record;
  if(outcome?.eligible)return t('eligible');
  const reason=outcome?.reason||(source==='import'?'import':mode==='practice'?'practice':partial?'partial':match==='none'?'unmatched':null);
  const key=reason==='import'?'legacy':reason==='unmatched'?'none':reason;
  return [t('excluded'),key&&t(key)].filter(Boolean).join(' · ');
}
// Arrival and unconditional victories include non-arrivals. The final two
// metrics only have an observation once the forecast target was reached.
function observed({arrived,rank,flagship}){
  const win=grades=>arrived===false?false:arrived===true&&rank?grades.includes(rank):null;
  const sVictory=win(['S','SS']);
  return {arrival:arrived,sVictory,aOrBetter:win(['S','SS','A']),
    bossS:arrived===true?sVictory:null,flagship:arrived===true?flagship:null};
}
function forecast(h,record){
  const {forecast:f,outcome}=record;
  if(!f)return h('p',{className:'paa-muted'},outcomeLabel(record));
  const actual=observed(outcome||{}),paths=(f.paths||[]).map(p=>Array.isArray(p)?p.join('→'):p).join(' / ');
  return h('section',{className:'paa-battle-comparison'},
    h('div',{className:'paa-battle-meta'},h('strong',null,t('forecast')),h('span',null,time(f.at)),
      h('span',null,value(f.model)),f.target?h('span',null,t('target',{target:f.target})):null,
      f.samples!=null?h('span',null,t('trials',{n:f.samples})):null,h('span',{'data-eligible':!!outcome?.eligible},outcomeLabel(record))),
    paths||f.questCodes?.length?h('p',{className:'paa-muted'},[paths,f.questCodes?.join(' · ')].filter(Boolean).join(' · ')):null,
    table(h,t('forecast'),['metric','forecast','actual'],metrics.map(key=>[t(key),pct(f[key]),yesNo(actual[key])])));
}
function equipment(item,masters){
  if(!item)return '—';
  return name(masters,item.masterId)+(item.stars?` ★${item.stars}`:'')+(item.alv?` +${item.alv}`:'')+(item.planes>0?` [${item.planes}]`:'');
}
function roster(h,ships,masters,label='ships'){
  return h('section',null,h('strong',null,t(label)),
    !ships.length?h('p',{className:'paa-muted'},t('noShips')):h('div',{className:'paa-battle-roster'},...ships.map((s,i)=>
      h('div',{key:i},h('div',{className:'paa-battle-meta'},h('strong',null,`${i+1}. ${name(masters.$ships,s.masterId)}`),
        s.level?h('span',null,`Lv.${s.level}`):null,s.hp!=null?h('span',null,`HP ${s.hp}/${value(s.maxHp)}`):null,
        s.cond!=null?h('span',null,`Cond ${s.cond}`):null),
      h('div',null,[...(s.slots||[]).map(item=>equipment(item,masters.$equips)),...(s.ex?['EX '+equipment(s.ex,masters.$equips)]:[])].join(' · ')||'—')))));
}
function formation(n){
  if(n>=11&&n<=14)return t('combined',{n:n-10});
  const key=[null,'lineAhead','doubleLine','diamond','echelon','lineAbreast','vanguard'][n];
  return key?t(key):value(n);
}
function nodeDetail(h,node,index,ships,masters,practice,expanded,toggle){
  const {formation:form=[],airState,attacks=[],enemyIds=[]}=node;
  const engagement=[null,'parallel','opposite','advantage','disadvantage'][form[2]];
  const air=['parity','supremacy','superiority','denial','loss'][airState];
  const unit=(own,n,friendly=false)=>{
    const side=friendly?'':t(own?'own':'enemy');
    if(!n)return side||'—';
    const id=friendly?null:own?ships[n-1]?.masterId:enemyIds[n-1];
    return `${side}${n}${id?' '+name(masters.$ships,id):''}`;
  };
  const hp=(before=[],after=[])=>before.map((v,i)=>`${i+1}: ${value(v)}→${value(after[i])}`).join(' · ');
  const ownHp=hp(node.hpBefore,node.hpAfter),enemyHp=hp(node.enemyHpBefore,node.enemyHpAfter);
  return h('section',{key:index,className:'paa-battle-node'},
    h('div',{className:'paa-battle-meta'},h('strong',null,practice?t('practice'):nodeName(node)+(node.boss?' · Boss':'')),
      node.rank?h('b',null,node.rank):null,form.length?h('span',null,`${formation(form[0])} / ${formation(form[1])}`):null,
      ...[node.combined&&t(node.enemyCombinedOnly?'enemyCombined':'combinedBattle'),
        node.airBaseWaves&&`${t('landBase')} ×${node.airBaseWaves}`,engagement&&t(engagement),air&&t(air),node.smoke&&`${t('smoke')} ×${node.smoke}`,node.support&&t('support'),
        node.mvp&&`MVP ${unit(true,node.mvp)}`,node.escortMvp&&`MVP ② ${node.escortMvp}`,
        node.exp&&`EXP ${node.exp}`,node.dropShipId&&`${t('drop')} ${name(masters.$ships,node.dropShipId)}`]
        .filter(Boolean).map((label,i)=>h('span',{key:i},label))),
    enemyIds.length?h('p',null,t('enemy')+' · '+enemyIds.map(id=>name(masters.$ships,id)).join(' / ')):null,
    ownHp||enemyHp?h('div',{className:'paa-muted'},ownHp?h('p',null,`${t('own')} HP · ${ownHp}`):null,
      enemyHp?h('p',null,`${t('enemy')} HP · ${enemyHp}`):null,t('hpEstimate')):null,
    attacks.length?h('div',null,h('button',{type:'button',className:'paa-battle-attacks','aria-expanded':expanded,
      onClick:()=>toggle(expanded?null:index)},`${t('attacks')} · ${attacks.length}`),
      expanded?table(h,t('attacks'),['phase','attacker','defender','hit','damage'],attacks.map(a=>{
        const own=a.side==='own',hit=['miss','hit','critical'][a.hit];
        return [t(a.phase)+(a.round?` ${a.round}`:''),unit(own,a.attacker,a.phase==='friendlyNight'),unit(!own,a.target),
          hit?h('span',{'data-hit':a.hit},t(hit)):'—',value(a.damage)];
      })):null):null);
}
function detail(h,record,masters={},expanded,toggle){
  const {ships=[],escortShips=[],nodes=[]}=record;
  const positions=ships.slice();
  if(escortShips.length)escortShips.forEach((ship,i)=>{positions[i+6]=ship;});
  return h('div',{className:'paa-battle-detail'},forecast(h,record),roster(h,ships,masters),
    escortShips.length?roster(h,escortShips,masters,'escort'):null,
    nodes.length?h('section',null,h('strong',null,t('nodes')),...nodes.map((node,i)=>nodeDetail(h,node,i,positions,masters,record.mode==='practice',expanded===i,toggle))):null);
}
module.exports={time,nodeName,detail,validation};
