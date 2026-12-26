'use strict';
const {createUiWork,isUpdatePaused}=require('../update_work');
const t=require('./catalog');
const {time,nodeName,detail,validation}=require('./report');
const limit=20,empty={from:'',to:'',area:'',mode:'',rank:'',match:''};
// Date controls are local calendar dates. Advance the day, not 24 hours, at DST boundaries.
function queryFor(filters){
  const {from,to,area,mode,rank,match}=filters;
  const query={limit,offset:0};
  if(from)query.from=new Date(from+'T00:00:00').getTime();
  if(to){const d=new Date(to+'T00:00:00');query.to=d.setDate(d.getDate()+1);}
  if(area.trim())query.area=area.trim();
  if(mode)query.mode=mode;
  if(rank)query.rank=rank;
  if(match)query.match=match;
  return query;
}
function filtersForm(h,Dropdown,DatePicker,filters,setFilters,apply,checking){
  const invalid=!!(filters.from&&filters.to&&filters.to<filters.from);
  const field=(key,options)=>{
    const props={'aria-label':t(key),value:filters[key],onChange:value=>setFilters({...filters,[key]:value})};
    return h('div',{key,className:'paa-battle-field'},t(key),options?
      h(Dropdown,{...props,disabled:key==='rank'&&checking,options:[['',t('all')],...options.map(v=>[v,key==='rank'?v:t(v)])]}):
      key==='area'?h('input',{...props,type:'text',maxLength:12,placeholder:'5-5',onChange:e=>props.onChange(e.target.value)}):
        h(DatePicker,props));
  };
  return h('form',{className:'paa-battle-filters',onSubmit:e=>{e.preventDefault();if(!invalid)apply(filters);}},
    field('from'),field('to'),field('area'),field('mode',['sortie','practice']),field('rank',['S','A','B','C','D','E']),
    field('match',['manual','applied','changed','none']),h('button',{type:'submit',disabled:invalid},t('apply')),
    h('button',{type:'button',onClick:()=>{setFilters(empty);apply(empty);}},t('reset')),
    invalid?h('span',{className:'paa-error',role:'alert'},t('dateError')):null);
}
function summary(h,row,expanded,onClick){
  const path=row.mode==='sortie'?row.nodes?.map(nodeName).join('→'):null;
  return h('button',{type:'button',className:'paa-battle-row','aria-expanded':expanded,onClick},
    h('svg',{viewBox:'0 0 16 16',width:14,height:14,fill:'none',stroke:'currentColor',strokeWidth:1.6,'aria-hidden':true},h('path',{d:'m6 3 5 5-5 5'})),
    h('time',null,time(row.at)),h('strong',null,row.area||t(row.mode)),
    h('span',{className:'paa-battle-path'},[row.fleet&&t('fleet',{n:row.fleet}),path].filter(Boolean).join(' · ')),
    h('span',{className:'paa-battle-origin','data-match':row.match},row.source==='import'?t('legacy'):
      [row.partial&&t('partial'),row.mode==='sortie'&&t(row.match||'none')].filter(Boolean).join(' · ')),
    h('b',{'data-rank':row.rank},row.rank||'—'));
}
module.exports=function createBattleHistory(React,{getController,getStore}){
  const Dropdown=require('../components/dropdown')(React),DatePicker=require('./date_picker')(React);
  const h=React.createElement,work=createUiWork(getController);
  return function BattleHistory({active}){
    const [filters,setFilters]=React.useState(empty),[query,setQuery]=React.useState(()=>queryFor(empty));
    const [checking,setChecking]=React.useState(false),[data,setData]=React.useState(null);
    const [selected,select]=React.useState(null),[record,setRecord]=React.useState(null);
    const [expanded,setExpanded]=React.useState(null);
    const [confirm,setConfirm]=React.useState(null),[notice,setNotice]=React.useState(null);
    const importing=React.useRef(false),live=React.useRef(false),service=active?getController():null;
    const confirmation=React.useRef(null);
    const requestImport=value=>{confirmation.current=value?{}:null;setConfirm(confirmation.current);};
    const refresh=()=>setQuery(prev=>({...prev}));
    const available=()=>live.current&&service===getController()&&!isUpdatePaused(service);
    React.useEffect(()=>{
      if(!service||isUpdatePaused(service))return;
      live.current=true;
      const off=service.subscribe?.(event=>{
        if(event?.type!=='battleHistory'||!available())return;
        requestImport(false);
        if(!importing.current)refresh();
      });
      return ()=>{live.current=false;off?.();};
    },[service]);
    React.useEffect(()=>{
      setData(null);select(null);requestImport(false);
      if(!active){setNotice(null);return;}
      if(!service){setData({error:true});return;}
      let current=true;
      work(async()=>{
        try{
          const result=await service.getBattleHistory(query);
          if(!current||!available())return;
          if(result&&!result.error&&!result.pending&&query.offset>0&&query.offset>=result.total){
            setQuery({...query,offset:Math.max(0,Math.ceil(result.total/limit)-1)*limit});return;
          }
          setData(result||{error:true});
        }catch(_){if(current&&available())setData({error:true});}
      })();
      return ()=>{current=false;};
    },[active,service,query]);
    React.useEffect(()=>{
      setRecord(null);setExpanded(null);
      if(!service||!selected||checking)return;
      let current=true;
      work(async()=>{
        let result;
        try{result=await service.getBattleRecord(selected);}catch(_){/* Replaced or expired record. */}
        if(current&&available())setRecord(result?.id===selected?result:false);
      })();
      return ()=>{current=false;};
    },[service,selected,checking]);
    if(!active)return null;
    const busy=notice?.pending||data?.importing;
    const runImport=work(async()=>{
      if(!confirm||confirmation.current!==confirm||!available()||busy||importing.current||data?.pending)return;
      importing.current=true;requestImport(false);setNotice({pending:true});
      let result;
      try{result=await service.importBattleHistory({confirmed:true});}catch(_){result={error:true};}
      finally{importing.current=false;}
      if(available()){setNotice(result||{error:true});refresh();}
    });
    const missing=!data||data.pending||data.busy||!data.items;
    const total=data?.total||0,page=1+query.offset/limit,pages=Math.max(1,Math.ceil(total/limit));
    const button=(label,onClick,props)=>h('button',{type:'button',onClick,...props},t(label));
    const toggle=value=>{select(null);setChecking(value);};
    return h('section',{className:'paa-battles','aria-label':t('title')},
      h('div',{className:'paa-card paa-battle-controls'},
        h('div',{className:'paa-battle-toolbar'},
          h('div',{role:'group','aria-label':t('title')},button('list',()=>toggle(false),{'aria-pressed':!checking}),
            button('validation',()=>toggle(true),{'aria-pressed':checking})),
          button('refresh',refresh,{disabled:!data||busy}),
          button(busy?'importing':'import',()=>requestImport(true),{disabled:!service||missing||busy||!!confirm})),
        confirm?h('div',{className:'paa-battle-confirm',role:'alert'},h('p',null,t('warning')),
          button('cancel',()=>requestImport(false)),button('confirm',runImport)):null,
        notice&&!notice.pending?h('p',{className:notice.error||notice.failed?'paa-error':'paa-muted',role:'status'},
          notice.busy?t('busy'):[notice.error&&t('importError'),notice.added!=null&&t('imported',notice)].filter(Boolean).join(' ')):null,
        filtersForm(h,Dropdown,DatePicker,filters,setFilters,value=>setQuery(queryFor(value)),checking)),
      data?.full||data?.error?h('p',{role:'alert',className:'paa-error'},t(data.full?'full':'failed')):null,
      missing?(data?.full||data?.error?null:h('p',{className:'paa-battle-empty',role:'status'},t(data?.busy?'busy':data?.pending?'pending':'loading'))):
      h('div',{className:'paa-card paa-battle-results'},checking?validation(h,data):
        h('div',null,h('div',{className:'paa-battle-paging'},h('strong',{role:'status'},t('count',{n:total})),
          button('previous',()=>setQuery({...query,offset:query.offset-limit}),{disabled:page<=1}),
          h('span',null,`${page} / ${pages}`),button('next',()=>setQuery({...query,offset:query.offset+limit}),{disabled:page>=pages})),
          !total?h('p',{className:'paa-battle-empty'},t(Object.keys(empty).some(k=>query[k]!=null)?'noMatch':'empty')):null,
          ...data.items.map(row=>{
            const open=selected===row.id;
            return h('article',{key:row.id},summary(h,row,open,()=>select(open?null:row.id)),open?
              record?.id===row.id?detail(h,record,getStore()?.const,expanded,setExpanded):h('p',{className:'paa-battle-empty',role:'status'},t(record===false?'missing':'loading')):null);
          }))));
  };
};
