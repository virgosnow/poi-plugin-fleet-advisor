'use strict';
const {t}=require('../../shared/i18n');
const {outcomes}=require('../../domain/routes/air_recon');
const labels={failure:'失败',success:'成功',mixed:'成功或大成功',great:'大成功',noPlanes:'无可用侦察机',unknown:'—'};
const nodeLabel=row=>t(row.optional?'{node} 点（途经时）':'{node} 点',{node:row.node});
const displayScore=value=>Number.isFinite(value)?(Math.floor(value*100)/100).toFixed(2):'—';

function summary(h,reading){
  if(!reading)return null;
  return h('div',{className:'paa-recon-summary'},
    h('span',null,t('出击前侦察分'), ' ',h('b',null,displayScore(reading.score))),
    ...reading.nodes.map(row=>h('span',{key:row.node,'data-result':row.result},nodeLabel(row),' ',h('b',null,t(labels[row.result])))));
}
function range(limits,index){
  if(index===0)return 'x < '+limits[0];
  if(index===limits.length)return 'x ≥ '+limits[index-1];
  return limits[index-1]+' ≤ x < '+limits[index];
}
function details(h,reading,resourceSummary){
  if(!reading)return null;
  return h('div',{className:'paa-recon-details',role:'group','aria-label':t('航空侦察分歧')},
    h('h4',{className:'paa-wb-route-group-title'},t('航空侦察分歧')),
    h('table',{'aria-label':t('航空侦察分歧')},
      h('thead',null,h('tr',null,h('th',{scope:'col'},t('侦察结果')),...reading.nodes.map(row=>h('th',{key:row.node,scope:'col'},nodeLabel(row))))),
      h('tbody',null,...outcomes.map((outcome,i)=>h('tr',{key:outcome},
        h('th',{scope:'row'},t(labels[outcome])),...reading.nodes.map(row=>{
          const active=row.result===outcome;
          return h('td',{key:row.node,'data-current':active||undefined,'aria-current':active?'true':undefined},
            active?h('span',{'aria-label':t('按配装估算命中')},'≈ '):null,range(row.limits,i));
        }))))),
    h('small',{className:'paa-muted'},t('x 为到点时的侦察分，当前按出击前搭载估算。')),
    resourceSummary);
}
module.exports={summary,details};
